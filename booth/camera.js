// camera.js — kamera untuk booth: Sony lewat USB (teruji di ZV-E10), kamera bawaan tablet/HP
// (lewat Chrome: getUserMedia + ImageCapture), atau kamera demo.
// Event: 'status' (detail: {state, text}), 'photo' (detail: {blob, name, source}).

import { PtpDevice, TimeoutError, sleep } from '../lib/ptp.js';
import { SonyCamera, SONY, isPending } from '../lib/sony.js';
import { describeSettings, settingDef, demoProps, describeProp } from '../lib/camera-settings.js';

const RC_ACCESS_DENIED = 0x200f;

export class BoothCamera extends EventTarget {
  constructor({ log = console.log } = {}) {
    super();
    this.log = log;
    this.mode = 'none'; // 'usb' | 'browser' | 'demo' | 'none'
    this.browser = null; // { stream, track, video, ic, opts }
    this.fallback = false; // kamera tablet dipakai sementara karena Sony bermasalah
    this.state = 'off'; // 'off' | 'connecting' | 'ok' | 'error'
    this.usb = null;
    this.ptp = null;
    this.cam = null;
    this.busy = false; // sedang jepret/unduh
    this.lv = null; // { canvas, running, paused, inFrame }
    this.watchTimer = null;
    this.recovering = false;
    this.retryTimer = null;
    this.retryN = 0;
    this.retryBase = 5000;
    this.plugDelay = 1500; // kamera butuh jeda sebentar setelah dicolok sebelum mau diajak bicara
    if (typeof navigator !== 'undefined' && 'usb' in navigator) {
      navigator.usb.addEventListener('disconnect', (e) => {
        if (e.device === this.usb) {
          this.log('Kamera terputus (kabel dicabut / kamera mati)');
          this._teardown('Kamera terputus · colok lagi kabelnya');
        }
      });
      // Kabel dicolok lagi / kamera dinyalakan lagi → sambung sendiri tanpa operator.
      navigator.usb.addEventListener('connect', (e) => this._onPlug(e.device));
    }
  }

  /** Sambung otomatis saat kamera Sony yang sudah pernah diizinkan muncul lagi. */
  async _onPlug(device) {
    if (!device || device.vendorId !== SONY.VENDOR_ID) return;
    if (this.mode === 'demo' || this.manualOff) return;
    // Kamera tablet yang dipilih operator tidak direbut. Cadangan sementara diganti lagi ke Sony,
    // tapi tidak di tengah live view (pelanggan sedang berpose).
    if (this.mode === 'browser' && (!this.fallback || (this.lv && this.lv.running))) return;
    if (this.mode !== 'browser' && (this.state === 'ok' || this.state === 'connecting')) return;
    this.log('Kamera terdeteksi lagi, menyambung otomatis…');
    this._clearRetry();
    await sleep(this.plugDelay);
    if (this.mode === 'usb' && (this.state === 'ok' || this.state === 'connecting')) return;
    if (this.mode === 'demo' || this.manualOff || (this.mode === 'browser' && this.lv && this.lv.running)) return;
    await this.connectUsb(device).catch((e) => this.log('Sambung otomatis gagal: ' + e.message));
  }

  /** Selama kamera USB bermasalah, coba sambung ulang sendiri dengan jeda makin panjang (maks. 30 dtk). */
  _armRetry() {
    if (this.mode === 'browser' && !this.manualOff && !this.retryTimer) {
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        if (this.mode !== 'browser' || this.state === 'ok' || this.state === 'connecting') return;
        if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return this._armRetry();
        this.retryN++;
        this.connectBrowser(this.browser?.opts || {}).catch(() => {});
      }, Math.min(30000, this.retryBase * 2 ** Math.min(this.retryN, 3)));
      return;
    }
    if (this.mode !== 'usb' || this.manualOff || this.retryTimer) return;
    const wait = Math.min(30000, this.retryBase * 2 ** Math.min(this.retryN, 3));
    this.retryTimer = setTimeout(async () => {
      this.retryTimer = null;
      if (this.mode !== 'usb' || this.manualOff || this.state === 'ok' || this.state === 'connecting' || this.recovering) return;
      this.retryN++;
      const d = await this.knownDevice().catch(() => null);
      if (!d) return this._armRetry(); // kabel belum dicolok; event 'connect' juga akan membangunkan kita
      this.log(`Mencoba menyambung ulang kamera (ke-${this.retryN})`);
      await this.connectUsb(d).catch(() => {});
    }, wait);
  }

  _clearRetry() {
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  get ready() {
    return this.state === 'ok';
  }

  _set(state, text) {
    this.state = state;
    this.statusText = text;
    if (state === 'ok') {
      this.retryN = 0;
      this._clearRetry();
    }
    this.dispatchEvent(new CustomEvent('status', { detail: { state, text } }));
    if (state === 'error') this._armRetry();
  }

  // ---------- sambung ----------
  async knownDevice() {
    if (!('usb' in navigator)) return null;
    const list = await navigator.usb.getDevices();
    return list.find((d) => d.vendorId === SONY.VENDOR_ID) || null;
  }

  /** Sambung kamera yang sudah pernah diizinkan; baru tampilkan pemilih perangkat kalau belum ada. */
  async connectKnownOrPick() {
    const d = await this.knownDevice();
    if (d) return this.connectUsb(d);
    return this.pickAndConnect();
  }

  async pickAndConnect() {
    if (!('usb' in navigator)) throw new Error('Browser ini tidak mendukung WebUSB. Pakai Google Chrome.');
    const d = await navigator.usb.requestDevice({ filters: [{ vendorId: SONY.VENDOR_ID }, { classCode: 6 }] });
    return this.connectUsb(d);
  }

  async connectUsb(device) {
    if (this.state === 'connecting') return;
    await this.disconnect();
    this.manualOff = false;
    this.fallback = false;
    this.mode = 'usb';
    this.usb = device;
    this._set('connecting', 'Menyambung kamera…');
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await this._open();
        this._afterConnected();
        return;
      } catch (e) {
        this.log(`Sambung percobaan ${attempt} gagal: ${e.message}`);
        if (this.ptp && !this.ptp.closed) await this.ptp.classReset();
        if (attempt === 2 && device.reset) {
          try {
            await device.reset();
          } catch {
            if (this.ptp) await this.ptp.close().catch(() => {});
            this.ptp = null;
          }
        }
        await sleep(800 * attempt);
      }
    }
    await this._closeUsb();
    this._set('error', 'Kamera gagal tersambung');
    throw new Error('Kamera gagal tersambung. Cabut kabel, matikan lalu nyalakan kamera, coba lagi.');
  }

  async _open() {
    if (!this.ptp || this.ptp.usb !== this.usb || this.ptp.closed) {
      this.ptp = new PtpDevice(this.usb, { log: this.log });
    }
    this.cam = new SonyCamera(this.ptp, this.log);
    await this.cam.connect();
    const dest = await this.cam.ensureSaveToHost().catch(() => null);
    if (dest != null && !(dest & 0x01)) this.log('PERINGATAN: tujuan simpan masih Kamera saja');
  }

  _afterConnected() {
    const model = (this.cam.info && this.cam.info.model) || this.usb.productName || 'Kamera';
    this._set('ok', model);
    this._startWatcher();
    if (this.lv && this.lv.running) this._lvLoop();
  }

  useDemo() {
    this.disconnect();
    this._clearRetry();
    this.fallback = false;
    this.mode = 'demo';
    this._set('ok', 'Kamera demo');
  }

  /** Operator memutus kamera dari panel admin: jangan sambung sendiri sampai disambungkan lagi. */
  async disconnectByOperator() {
    this.manualOff = true;
    this._clearRetry();
    await this.disconnect();
  }

  async disconnect() {
    this._clearRetry();
    this._stopWatcher();
    if (this.mode === 'usb') await this._closeUsb();
    this._closeBrowser();
    this.usb = null;
    this.mode = 'none';
    this._set('off', 'Kamera belum tersambung');
  }

  async _closeUsb() {
    this._stopWatcher();
    if (this.ptp) await this.ptp.close().catch(() => {});
    this.ptp = null;
    this.cam = null;
  }

  async _teardown(text) {
    await this._closeUsb();
    this._set('error', text);
  }

  async recover(why) {
    if (this.mode !== 'usb' || this.recovering || !this.usb) return;
    this.recovering = true;
    this._stopWatcher();
    this._set('connecting', 'Menyambung ulang kamera…');
    this.log(`Pemulihan kamera (${why})`);
    try {
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          if (this.ptp && !this.ptp.closed) await this.ptp.classReset();
          await sleep(700 * attempt);
          await this._open();
          this.recovering = false;
          this._afterConnected();
          return true;
        } catch (e) {
          this.log(`Pulih percobaan ${attempt} gagal: ${e.message}`);
          if (attempt === 2 && this.usb.reset) await this.usb.reset().catch(() => {});
        }
      }
      await this._closeUsb();
      this._set('error', 'Kamera tidak merespons');
      return false;
    } finally {
      this.recovering = false;
    }
  }

  // ---------- kamera tablet / HP (lewat Chrome) ----------
  get hasBrowserCamera() {
    return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  }

  /**
   * Buka kamera bawaan perangkat. opts.facing: 'user' (depan) | 'environment' (belakang);
   * opts.fallback: true kalau dipakai sementara menggantikan Sony.
   */
  async connectBrowser(opts = {}) {
    if (!this.hasBrowserCamera) throw new Error('Browser ini tidak bisa membuka kamera. Pakai Google Chrome.');
    if (this.state === 'connecting' && this.mode === 'browser') return;
    const facing = opts.facing === 'environment' ? 'environment' : 'user';
    const fallback = !!opts.fallback;
    await this.disconnect();
    this.manualOff = false;
    this.fallback = fallback;
    this.mode = 'browser';
    this._set('connecting', 'Membuka kamera tablet…');
    try {
      // Pratinjau 4:3 supaya bingkainya sama dengan foto diam kamera tablet.
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: facing }, width: { ideal: 1440 }, height: { ideal: 1080 }, aspectRatio: { ideal: 4 / 3 } },
      });
      const track = stream.getVideoTracks()[0];
      const video = document.createElement('video');
      Object.assign(video, { muted: true, playsInline: true, autoplay: true });
      video.setAttribute('playsinline', '');
      video.srcObject = stream;
      await video.play().catch(() => {});
      await new Promise((r) => (video.readyState >= 2 ? r() : video.addEventListener('loadeddata', r, { once: true })));
      const ic = typeof ImageCapture !== 'undefined' ? new ImageCapture(track) : null;
      let caps = null;
      if (ic) caps = await ic.getPhotoCapabilities().catch(() => null);
      this.browser = { stream, track, video, ic, caps, opts: { facing, fallback }, n: this.browser?.n || 0 };
      track.addEventListener('ended', () => {
        if (this.browser?.track !== track) return;
        this.log('Kamera tablet berhenti (dipakai aplikasi lain / izin dicabut)');
        this._closeBrowser();
        this._set('error', 'Kamera tablet terputus');
      });
      const st = track.getSettings ? track.getSettings() : {};
      const photo = caps?.imageWidth?.max ? `${caps.imageWidth.max}×${caps.imageHeight.max}` : `${video.videoWidth}×${video.videoHeight}`;
      this.log(`Kamera tablet: ${track.label || '?'} · pratinjau ${st.width || video.videoWidth}×${st.height || video.videoHeight} · foto ${photo}${ic ? '' : ' (tanpa ImageCapture, pakai bingkai video)'}`);
      this._set('ok', (facing === 'user' ? 'Kamera depan tablet' : 'Kamera belakang tablet') + (fallback ? ' (cadangan)' : ''));
      if (this.lv && this.lv.running) this._videoLoop();
    } catch (e) {
      this._closeBrowser();
      const msg =
        e.name === 'NotAllowedError' ? 'Izin kamera ditolak. Buka ikon gembok di Chrome → Izin → Kamera → Izinkan.'
        : e.name === 'NotFoundError' || e.name === 'OverconstrainedError' ? 'Kamera tablet tidak ditemukan'
        : e.name === 'NotReadableError' ? 'Kamera tablet sedang dipakai aplikasi lain. Tutup aplikasi itu dulu.'
        : e.message;
      this.log('Kamera tablet gagal: ' + (e.name || '') + ' ' + e.message);
      this._set('error', 'Kamera tablet gagal dibuka');
      throw new Error(msg);
    }
  }

  _closeBrowser() {
    const b = this.browser;
    if (!b || !b.stream) return;
    b.stream.getTracks().forEach((t) => t.stop());
    b.video.srcObject = null;
    this.browser = { opts: b.opts, n: b.n };
  }

  browserInfo() {
    const b = this.browser;
    if (this.mode !== 'browser' || !b?.track) return null;
    const st = b.track.getSettings ? b.track.getSettings() : {};
    return {
      label: b.track.label || 'Kamera',
      preview: `${st.width || b.video.videoWidth}×${st.height || b.video.videoHeight}`,
      photo: b.caps?.imageWidth?.max ? `${b.caps.imageWidth.max}×${b.caps.imageHeight.max}` : `${b.video.videoWidth}×${b.video.videoHeight}`,
      fullRes: !!b.ic,
    };
  }

  async _browserPhoto() {
    const b = this.browser;
    if (!b?.track || b.track.readyState !== 'live') throw new Error('Kamera tablet belum siap');
    let blob = null;
    if (b.ic) {
      try {
        const opt = {};
        if (b.caps?.fillLightMode?.includes?.('off')) opt.fillLightMode = 'off';
        blob = await Promise.race([b.ic.takePhoto(opt), sleep(8000).then(() => null)]);
      } catch (e) {
        this.log('Foto penuh gagal, pakai bingkai video: ' + e.message);
      }
    }
    if (!blob || blob.size < 1000) {
      const v = b.video;
      const c = document.createElement('canvas');
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext('2d').drawImage(v, 0, 0);
      return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
    }
    if (blob.type === 'image/jpeg') return blob;
    // beberapa perangkat memberi PNG: jadikan JPEG supaya nama & ukuran file konsisten
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = bmp.width;
    c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    bmp.close && bmp.close();
    return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
  }

  // ---------- setelan kamera (panel admin) ----------
  async readSettings() {
    if (this.mode === 'demo') {
      this._demoProps = this._demoProps || demoProps();
      return describeSettings(this._demoProps);
    }
    if (this.mode !== 'usb' || !this.ready || !this.cam) return [];
    return describeSettings(await this.cam.readProps());
  }

  /** Daftar semua properti mentah, untuk Diagnostik. */
  async rawPropsText() {
    if (this.mode === 'browser') {
      const t = this.browser?.track;
      if (!t) return '';
      const caps = t.getCapabilities ? t.getCapabilities() : {};
      return JSON.stringify({ label: t.label, settings: t.getSettings ? t.getSettings() : {}, capabilities: caps, photo: this.browser.caps || null }, null, 1);
    }
    const list = this.mode === 'demo' ? [...(this._demoProps || demoProps()).values()] : this.mode === 'usb' && this.cam ? await this.cam.dumpProps() : [];
    return list.map(describeProp).join('\n');
  }

  /**
   * Pasang nilai setelan. Coba langsung (SetControlDeviceA); kalau kamera tidak mau,
   * geser selangkah demi selangkah (SetControlDeviceB) sambil membaca ulang nilainya.
   */
  async changeSetting(key, target) {
    const def = settingDef(key);
    if (!def) throw new Error('Setelan tidak dikenal');
    if (this.mode === 'demo') {
      const p = (this._demoProps = this._demoProps || demoProps()).get(def.code);
      if (p) p.value = target;
      this.log(`Demo: ${def.label} → ${def.fmt(target)}`);
      return;
    }
    if (this.mode === 'browser') throw new Error('Setelan ini khusus kamera Sony');
    if (!this.ready || !this.cam) throw new Error('Kamera belum siap');
    if (this.busy) throw new Error('Kamera sedang memotret, coba lagi sebentar');
    const read = async () => (await this.cam.readProps()).get(def.code);
    let p = await read();
    if (!p) throw new Error('Kamera tidak punya setelan ini');
    if (p.value === target) return;
    this.log(`${def.label}: ${def.fmt(p.value)} → ${def.fmt(target)}`);
    await this.cam.setProp(def.code, target, p.type);
    for (let i = 0; i < 4; i++) {
      await sleep(150);
      p = await read();
      if (p.value === target) return;
    }
    if (!def.order) throw new Error('Kamera menolak perubahan ini');
    let up = def.order(target) > def.order(p.value);
    let flipped = false;
    let stuck = 0;
    for (let i = 0; i < 40; i++) {
      const before = p.value;
      await this.cam.stepProp(def.code, up);
      for (let k = 0; k < 5; k++) {
        await sleep(120);
        p = await read();
        if (p.value !== before) break;
      }
      if (p.value === target) return;
      if (p.value === before) {
        if (++stuck >= 2) throw new Error('Kamera tidak mengizinkan perubahan ini di mode sekarang');
        continue;
      }
      stuck = 0;
      const away = Math.abs(def.order(target) - def.order(p.value)) > Math.abs(def.order(target) - def.order(before));
      if (away) {
        if (flipped) throw new Error('Nilai itu tidak bisa dipasang');
        up = !up;
        flipped = true;
      }
    }
    throw new Error('Nilai itu tidak tercapai');
  }

  // ---------- live view ----------
  startLiveView(canvas) {
    this.lv = { canvas, ctx: canvas.getContext('2d'), running: true, paused: false, inFrame: false, frames: 0 };
    if (this.mode === 'demo') this._demoLoop();
    else if (this.mode === 'browser') this._videoLoop();
    else if (this.ready) this._lvLoop();
  }

  stopLiveView() {
    if (this.lv) this.lv.running = false;
    this.lv = null;
  }

  async _pauseLv() {
    if (!this.lv) return;
    this.lv.paused = true;
    const end = performance.now() + 8000;
    while (this.lv && this.lv.inFrame && performance.now() < end) await sleep(15);
  }

  _resumeLv() {
    if (this.lv) this.lv.paused = false;
  }

  /** Tunggu loop live view sumber sebelumnya berhenti (saat ganti Sony ↔ tablet). */
  async _lvFree(lv) {
    for (let i = 0; lv.looping && i < 150; i++) await sleep(20);
    return !lv.looping;
  }

  async _lvLoop() {
    const lv = this.lv;
    if (!lv || !(await this._lvFree(lv))) return;
    lv.looping = true;
    try {
      while (lv.running && this.lv === lv && this.mode === 'usb' && this.ready) {
        if (lv.paused) {
          await sleep(30);
          continue;
        }
        lv.inFrame = true;
        try {
          const f = await this.cam.liveViewFrame();
          if (f.jpeg) {
            const bmp = await createImageBitmap(new Blob([f.jpeg], { type: 'image/jpeg' }));
            drawCover(lv.ctx, lv.canvas, bmp);
            bmp.close && bmp.close();
            lv.frames++;
          } else {
            lv.inFrame = false;
            await sleep(f.code === RC_ACCESS_DENIED ? 30 : 150);
          }
        } catch (e) {
          lv.inFrame = false;
          this.log('Live view error: ' + e.message);
          if (e instanceof TimeoutError) {
            lv.looping = false;
            this.recover('live view macet');
            return;
          }
          await sleep(400);
        }
        lv.inFrame = false;
      }
    } finally {
      lv.looping = false;
    }
  }

  async _videoLoop() {
    const lv = this.lv;
    if (!lv || !(await this._lvFree(lv))) return;
    lv.looping = true;
    try {
      while (lv.running && this.lv === lv && this.mode === 'browser') {
        const v = this.browser?.video;
        if (!lv.paused && v && v.videoWidth && this.ready) {
          drawCover(lv.ctx, lv.canvas, v);
          lv.frames++;
        }
        await new Promise((r) => requestAnimationFrame(r));
      }
    } finally {
      lv.looping = false;
    }
  }

  async _demoLoop() {
    const lv = this.lv;
    const t0 = performance.now();
    while (lv.running && this.lv === lv && this.mode === 'demo') {
      if (!lv.paused) drawDemo(lv.ctx, lv.canvas, (performance.now() - t0) / 1000);
      await new Promise((r) => requestAnimationFrame(r));
    }
  }

  // ---------- jepret ----------
  async shoot({ afMs = 500 } = {}) {
    if (!this.ready) throw new Error('Kamera belum siap');
    if (this.busy) throw new Error('Kamera sedang sibuk');
    this.busy = true;
    try {
      if (this.mode === 'browser') {
        const t = performance.now();
        const blob = await this._browserPhoto();
        const n = ++this.browser.n;
        this.log(`Foto tablet #${n} · ${(blob.size / 1048576).toFixed(1)} MB · ${Math.round(performance.now() - t)} ms`);
        return { blob, name: `TAB${String(n).padStart(4, '0')}.JPG` };
      }
      if (this.mode === 'demo') {
        await sleep(600);
        const blob = await demoPhoto(++this._demoN || (this._demoN = 1));
        return { blob, name: `DEMO${String(this._demoN).padStart(4, '0')}.JPG` };
      }
      await this._pauseLv();
      await this.cam.shoot({ afMs });
      // Normalnya foto tiba ±2,5 dtk. Jangan buat pelanggan menunggu lama kalau jepretan gagal;
      // foto yang telat tetap diambil oleh pemantau tombol fisik.
      const ok = await this.cam.waitForImage({ timeout: 6000 });
      if (!ok) throw new Error('Foto tidak datang dari kamera');
      const res = await this.cam.downloadPending();
      this.log(`Foto ${res.info.filename} · ${(res.bytes.length / 1048576).toFixed(1)} MB · ${Math.round(res.ms)} ms`);
      return { blob: new Blob([res.bytes], { type: 'image/jpeg' }), name: res.info.filename };
    } catch (e) {
      if (e instanceof TimeoutError) this.recover('jepret macet');
      throw e;
    } finally {
      this._resumeLv();
      this.busy = false;
    }
  }

  // Foto dari tombol fisik kamera diambil otomatis.
  _startWatcher() {
    this._stopWatcher();
    this.watchTimer = setInterval(() => this._checkPending(), 2000);
  }
  _stopWatcher() {
    clearInterval(this.watchTimer);
    this.watchTimer = null;
  }
  async _checkPending() {
    if (this.busy || this.checking || !this.ready || this.mode !== 'usb') return;
    this.checking = true;
    try {
      const v = await this.cam.pendingCount();
      if (isPending(v) && !this.busy) {
        this.busy = true;
        try {
          await this._pauseLv();
          const res = await this.cam.downloadPending();
          this.dispatchEvent(new CustomEvent('photo', { detail: { blob: new Blob([res.bytes], { type: 'image/jpeg' }), name: res.info.filename, source: 'tombol fisik' } }));
        } finally {
          this._resumeLv();
          this.busy = false;
        }
      }
    } catch (e) {
      this.log('Cek foto gagal: ' + e.message);
      if (e instanceof TimeoutError) this.recover('cek foto macet');
    } finally {
      this.checking = false;
    }
  }
}

// ---------- gambar ----------
function drawCover(ctx, canvas, src) {
  const cw = canvas.width, ch = canvas.height;
  const sw = src.videoWidth || src.width, sh = src.videoHeight || src.height;
  const s = Math.max(cw / sw, ch / sh);
  const w = sw * s, h = sh * s;
  ctx.drawImage(src, (cw - w) / 2, (ch - h) / 2, w, h);
}

function drawDemo(ctx, canvas, t) {
  const w = canvas.width, h = canvas.height;
  ctx.fillStyle = '#2C2740';
  ctx.fillRect(0, 0, w, h);
  const blobs = [['#FF8CC6', 0.3, 0.45, 0.22], ['#7CC7FF', 0.62, 0.4, 0.26], ['#C8F560', 0.5, 0.75, 0.18]];
  blobs.forEach(([c, x, y, r], i) => {
    ctx.beginPath();
    ctx.arc(w * (x + 0.05 * Math.sin(t * 0.9 + i * 2)), h * (y + 0.05 * Math.cos(t * 0.7 + i)), Math.min(w, h) * r, 0, Math.PI * 2);
    ctx.fillStyle = c;
    ctx.globalAlpha = 0.55;
    ctx.fill();
    ctx.globalAlpha = 1;
  });
  ctx.fillStyle = 'rgba(255,255,255,.9)';
  ctx.font = `800 ${Math.round(h * 0.07)}px "Bricolage Grotesque", sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('KAMERA DEMO', w / 2, h * 0.16);
}

async function demoPhoto(n) {
  const c = document.createElement('canvas');
  c.width = 3000;
  c.height = 2000;
  const ctx = c.getContext('2d');
  const hues = ['#FF8CC6', '#7CC7FF', '#C8F560', '#FFD23F', '#CDBBFF'];
  ctx.fillStyle = hues[n % hues.length];
  ctx.fillRect(0, 0, 3000, 2000);
  ctx.fillStyle = 'rgba(22,19,31,.18)';
  ctx.beginPath();
  ctx.arc(1200, 900, 260, 0, Math.PI * 2);
  ctx.arc(1800, 860, 280, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(850, 1250, 700, 750);
  ctx.fillRect(1450, 1200, 720, 800);
  ctx.fillStyle = '#16131F';
  ctx.font = '800 220px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`#${n}`, 1500, 420);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
}
