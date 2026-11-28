// camera.js — kamera untuk booth: Sony lewat USB (teruji di ZV-E10) atau kamera demo.
// Event: 'status' (detail: {state, text}), 'photo' (detail: {blob, name, source}).

import { PtpDevice, TimeoutError, sleep } from '../lib/ptp.js';
import { SonyCamera, SONY, isPending } from '../lib/sony.js';
import { describeSettings, settingDef, demoProps, describeProp } from '../lib/camera-settings.js';

const RC_ACCESS_DENIED = 0x200f;

export class BoothCamera extends EventTarget {
  constructor({ log = console.log } = {}) {
    super();
    this.log = log;
    this.mode = 'none'; // 'usb' | 'demo' | 'none'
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
    if (this.state === 'ok' || this.state === 'connecting') return;
    this.log('Kamera terdeteksi lagi, menyambung otomatis…');
    this._clearRetry();
    await sleep(this.plugDelay);
    if (this.state === 'ok' || this.state === 'connecting' || this.mode === 'demo' || this.manualOff) return;
    await this.connectUsb(device).catch((e) => this.log('Sambung otomatis gagal: ' + e.message));
  }

  /** Selama kamera USB bermasalah, coba sambung ulang sendiri dengan jeda makin panjang (maks. 30 dtk). */
  _armRetry() {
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

  async _lvLoop() {
    const lv = this.lv;
    if (!lv || lv.looping) return;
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
  const s = Math.max(cw / src.width, ch / src.height);
  const w = src.width * s, h = src.height * s;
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
