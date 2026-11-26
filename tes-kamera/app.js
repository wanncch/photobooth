// app.js — halaman Tes Kamera: sambung, live view, jepret, unduh, dan pulih otomatis.

import { PtpDevice, TimeoutError, rcName, hex, sleep } from '../lib/ptp.js';
import { SonyCamera, SONY, isPending } from '../lib/sony.js';

const $ = (id) => document.getElementById(id);
const el = {
  status: $('status'), statusDot: $('statusDot'), statusText: $('statusText'),
  connect: $('connectBtn'), known: $('knownBtn'), reconnect: $('reconnectBtn'), disconnect: $('disconnectBtn'),
  lvToggle: $('lvToggle'), watch: $('watchPhysical'), mirror: $('mirror'), useCountdown: $('useCountdown'), afMs: $('afMs'),
  shoot: $('shootBtn'), stage: $('stage'), canvas: $('lv'), empty: $('empty'), fps: $('fps'),
  countdown: $('countdown'), countNum: $('countNum'), flash: $('flash'),
  progress: $('progress'), progressBar: $('progressBar'),
  shots: $('shots'), noShots: $('noShots'), log: $('log'), copyLog: $('copyLogBtn'), toast: $('toast'),
};
const ctx = el.canvas.getContext('2d');

// ---------- log ----------
const logLines = [];
const t0 = performance.now();
function log(msg) {
  const s = ((performance.now() - t0) / 1000).toFixed(1).padStart(6, ' ');
  const line = `[${s}s] ${msg}`;
  logLines.push(line);
  if (logLines.length > 1000) logLines.shift();
  el.log.textContent = logLines.join('\n');
  el.log.scrollTop = el.log.scrollHeight;
  console.log(line);
}
el.copyLog.addEventListener('click', async () => {
  const text = `Tes Kamera · ${navigator.userAgent}\n` + logLines.join('\n');
  try {
    await navigator.clipboard.writeText(text);
    toast('Log disalin. Tempel ke chat.');
  } catch {
    const r = document.createRange();
    r.selectNodeContents(el.log);
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(r);
    toast('Tekan lama lalu Salin.');
  }
});

let toastTimer;
function toast(msg, ms = 3500) {
  el.toast.textContent = msg;
  el.toast.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.toast.style.display = 'none'), ms);
}

function setStatus(kind, text) {
  el.statusDot.className = 'dot' + (kind ? ' ' + kind : '');
  el.statusText.textContent = text;
}

// ---------- state ----------
let usbDevice = null;
let ptp = null;
let cam = null;
let connected = false;
let lvRunning = false;
let lvPaused = false;
let lvInFrame = false;
let capturing = false;
let checking = false;
let recovering = false;
let connecting = false;
let watchTimer = null;
let eventWaiters = [];

function updateButtons() {
  el.connect.disabled = connected || recovering || connecting;
  el.known.disabled = connected || recovering || connecting;
  el.reconnect.disabled = !usbDevice || recovering;
  el.disconnect.disabled = !connected;
  el.shoot.disabled = !connected || capturing || recovering;
}

// ---------- WebUSB ----------
if (!('usb' in navigator)) {
  setStatus('err', 'Browser ini tidak mendukung WebUSB');
  log('WebUSB tidak tersedia. Buka halaman ini di Google Chrome (Android/PC).');
  el.connect.disabled = true;
} else {
  navigator.usb.addEventListener('disconnect', (e) => {
    if (e.device === usbDevice) {
      log('Kabel kamera dicabut / kamera mati');
      teardown('Kamera terputus');
    }
  });
  navigator.usb.addEventListener('connect', (e) => {
    log(`Perangkat USB tercolok: ${e.device.productName || hex(e.device.vendorId)}`);
    showKnown();
  });
  showKnown();
}

async function showKnown() {
  if (!navigator.usb) return;
  const list = await navigator.usb.getDevices();
  const sony = list.find((d) => d.vendorId === SONY.VENDOR_ID);
  if (sony && !connected) {
    el.known.textContent = `Sambung ke ${sony.productName || 'kamera Sony'}`;
    el.known.hidden = false;
    el.known.onclick = () => start(sony);
  } else {
    el.known.hidden = true;
  }
}

el.connect.addEventListener('click', async () => {
  try {
    const d = await navigator.usb.requestDevice({ filters: [{ vendorId: SONY.VENDOR_ID }, { classCode: 6 }] });
    await start(d);
  } catch (e) {
    if (e.name !== 'NotFoundError') log('Pilih perangkat gagal: ' + e.message);
  }
});
el.reconnect.addEventListener('click', () => recover('ditekan manual'));
$('diagBtn').addEventListener('click', diagnose);

// Catat info kamera dan semua properti ke log, untuk dianalisis.
async function diagnose() {
  if (!connected || !cam) return toast('Sambungkan kamera dulu');
  const was = lvPaused;
  await pauseLiveView();
  try {
    const i = cam.info;
    log(`== DIAGNOSTIK: ${i.manufacturer} ${i.model} fw ${i.deviceVersion}, vendor ext ${hex(i.vendorExtId)}`);
    log('Operasi: ' + i.operations.map((x) => hex(x)).join(' '));
    log('Event: ' + i.events.map((x) => hex(x)).join(' '));
    const props = await cam.dumpProps();
    log(`Properti (${props.length}, format ${cam.propVariant}):`);
    const parts = props.map((p) => `${hex(p.code)}=${Array.isArray(p.value) ? '[' + p.value.length + ']' : typeof p.value === 'string' ? JSON.stringify(p.value) : hex(p.value)}${p.enabled ? '' : '(off)'}`);
    for (let k = 0; k < parts.length; k += 6) log('  ' + parts.slice(k, k + 6).join('  '));
    log(`Event "foto baru" (0xC201): ${eventCount} · event "sudah memotret" (0xC206): ${capturedCount} · live view belum siap: ${lvNotReady}x`);
    log('== DIAGNOSTIK selesai');
    toast('Diagnostik masuk ke log. Tekan Salin log.');
  } catch (e) {
    log('Diagnostik gagal: ' + e.message);
  } finally {
    lvPaused = was;
  }
}
el.disconnect.addEventListener('click', () => teardown('Diputuskan'));

// Menyambung dengan 3 percobaan: biasa, lalu reset PTP, lalu reset USB penuh.
async function start(device) {
  if (connecting || connected) return;
  connecting = true;
  usbDevice = device;
  setStatus('busy', 'Menyambung…');
  updateButtons();
  try {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await openCamera();
        connecting = false;
        afterConnected();
        return;
      } catch (e) {
        log(`Percobaan sambung ${attempt} gagal: ${e.message}`);
        if (attempt === 3) throw e;
        setStatus('busy', `Menyambung… (coba lagi ${attempt + 1}/3)`);
        if (ptp && !ptp.closed) await ptp.classReset();
        if (attempt === 2 && usbDevice.reset) {
          try {
            await usbDevice.reset();
            log('Reset USB penuh dilakukan');
          } catch (er) {
            log('Reset USB penuh gagal: ' + er.message);
            if (ptp) await ptp.close().catch(() => {});
            ptp = null;
          }
        }
        await sleep(800 * attempt);
      }
    }
  } catch (e) {
    log('GAGAL tersambung: ' + e.message);
    setStatus('err', 'Gagal tersambung');
    toast('Gagal tersambung. Cabut kabel, matikan lalu nyalakan kamera, coba lagi.', 6000);
    await closeQuietly();
  } finally {
    connecting = false;
    updateButtons();
  }
}

async function openCamera() {
  if (!ptp || ptp.usb !== usbDevice || ptp.closed) {
    ptp = new PtpDevice(usbDevice, { log });
    ptp.onEvent = onCameraEvent;
  }
  cam = new SonyCamera(ptp, log);
  await cam.connect();
  try {
    const dest = await cam.ensureSaveToHost();
    if (dest != null && !(dest & 0x01)) {
      toast('Kamera menolak mengubah tujuan simpan. Atur Still Img. Save Dest. = PC+Camera di menu kamera.', 8000);
    }
  } catch (e) {
    log('Cek tujuan simpan gagal: ' + e.message);
  }
}

function afterConnected() {
  connected = true;
  const name = cam.info ? cam.info.model : usbDevice.productName;
  setStatus('ok', `Tersambung · ${name}`);
  el.known.hidden = true;
  updateButtons();
  requestWakeLock();
  if (el.lvToggle.checked) startLiveView();
  startWatcher();
}

async function closeQuietly() {
  stopLiveView();
  stopWatcher();
  connected = false;
  if (ptp) await ptp.close().catch(() => {});
}

async function teardown(reason) {
  await closeQuietly();
  setStatus('', reason);
  el.empty.hidden = false;
  el.fps.hidden = true;
  updateButtons();
  showKnown();
}

// Pulih tanpa cabut kabel: reset PTP, buka sesi lagi. Kalau gagal 3x, minta bantuan manusia.
async function recover(why) {
  if (recovering || !usbDevice) return;
  recovering = true;
  connected = false;
  updateButtons();
  stopLiveView();
  stopWatcher();
  setStatus('busy', 'Menyambung ulang…');
  log(`Pemulihan dimulai (${why})`);
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      if (ptp && !ptp.closed) await ptp.classReset();
      await sleep(700 * attempt);
      await openCamera();
      log(`Pulih pada percobaan ${attempt}`);
      recovering = false;
      afterConnected();
      toast('Kamera tersambung lagi');
      return;
    } catch (e) {
      log(`Percobaan ${attempt} gagal: ${e.message}`);
      if (attempt === 2 && usbDevice.reset) {
        try {
          await usbDevice.reset();
          log('Reset USB penuh dilakukan');
        } catch (er) {
          log('Reset USB penuh gagal: ' + er.message);
        }
      }
    }
  }
  recovering = false;
  await closeQuietly();
  setStatus('err', 'Kamera tidak merespons');
  toast('Kamera tidak merespons. Cabut kabel, matikan lalu nyalakan kamera, lalu tekan Sambungkan.', 8000);
  updateButtons();
}

// ---------- event kamera ----------
let eventCount = 0;
let capturedCount = 0;
let lvNotReady = 0;
const RC_ACCESS_DENIED = 0x200f;
function onCameraEvent(ev) {
  const p = ev.params.map((x) => hex(x, 8)).join(' ');
  if (ev.code === SONY.EV_CAPTURED) {
    capturedCount++;
    log('Event: kamera melapor sudah memotret (0xC206)');
    return;
  }
  if (ev.code === SONY.EV_OBJECT_ADDED) {
    eventCount++;
    log(`Event: foto baru di kamera (${p})`);
    eventWaiters.forEach((w) => w());
    eventWaiters = [];
    if (!capturing && el.watch.checked) checkPending('event kamera');
  } else if (ev.code !== SONY.EV_PROPERTY_CHANGED) {
    log(`Event ${hex(ev.code)} ${p}`);
  }
}
const waitEvent = () => new Promise((r) => eventWaiters.push(r));

// ---------- live view ----------
function startLiveView() {
  if (lvRunning || !connected) return;
  lvRunning = true;
  el.empty.hidden = true;
  el.fps.hidden = false;
  lvLoop();
}
function stopLiveView() {
  lvRunning = false;
}
el.lvToggle.addEventListener('change', () => (el.lvToggle.checked ? startLiveView() : stopLiveView()));
el.mirror.addEventListener('change', () => el.stage.classList.toggle('mirror', el.mirror.checked));

async function lvLoop() {
  let frames = 0;
  let fpsT = performance.now();
  let misses = 0;
  while (lvRunning && connected) {
    if (lvPaused) {
      await sleep(40);
      continue;
    }
    lvInFrame = true;
    try {
      const f = await cam.liveViewFrame();
      if (f.jpeg) {
        await drawJpeg(f.jpeg);
        frames++;
        misses = 0;
      } else {
        misses++;
        // AccessDenied di live view artinya "frame baru belum ada": normal, cukup tunggu sebentar.
        if (f.code === RC_ACCESS_DENIED) {
          lvNotReady++;
          lvInFrame = false;
          await sleep(30);
          continue;
        }
        if (misses === 1 || misses % 20 === 0) log(`Live view belum siap (${rcName(f.code)})`);
        await sleep(150);
      }
    } catch (e) {
      lvInFrame = false;
      log('Live view error: ' + e.message);
      if (e instanceof TimeoutError) {
        recover('live view macet');
        return;
      }
      await sleep(400);
    }
    lvInFrame = false;
    const now = performance.now();
    if (now - fpsT > 1000) {
      el.fps.textContent = `${Math.round((frames * 1000) / (now - fpsT))} fps`;
      frames = 0;
      fpsT = now;
    }
  }
  lvInFrame = false;
}

async function drawJpeg(bytes) {
  const blob = new Blob([bytes], { type: 'image/jpeg' });
  const bmp = await createImageBitmap(blob);
  if (el.canvas.width !== bmp.width || el.canvas.height !== bmp.height) {
    el.canvas.width = bmp.width;
    el.canvas.height = bmp.height;
  }
  ctx.drawImage(bmp, 0, 0);
  bmp.close && bmp.close();
}

async function pauseLiveView() {
  lvPaused = true;
  const tEnd = performance.now() + 8000;
  while (lvInFrame && performance.now() < tEnd) await sleep(20);
}

// ---------- jepret ----------
el.shoot.addEventListener('click', shootFlow);

async function shootFlow() {
  if (capturing || !connected) return;
  capturing = true;
  updateButtons();
  const tStart = performance.now();
  try {
    if (el.useCountdown.checked) {
      el.countdown.style.display = 'flex';
      for (const n of [3, 2, 1]) {
        el.countNum.textContent = n;
        await sleep(1000);
      }
      el.countdown.style.display = 'none';
    }
    await pauseLiveView();
    const tShot = performance.now();
    flash();
    const evBefore = eventCount;
    const capBefore = capturedCount;
    await cam.shoot({ afMs: Number(el.afMs.value) });
    log(`Rana dilepas (${ms(tShot)})`);
    const ready = await cam.waitForImage({ timeout: 15000, wake: waitEvent, sawEvent: () => eventCount > evBefore });
    if (eventCount === evBefore) log('Tidak ada event "foto baru" (0xC201) dari kamera selama menunggu');
    if (!ready) {
      if (capturedCount > capBefore) {
        throw new Error('Kamera sudah memotret, tapi fotonya tidak dikirim ke tablet. Ubah Still Img. Save Dest. ke PC+Camera.');
      }
      throw new Error('Kamera tidak melapor sudah memotret. Cek mode foto (bukan video) dan Focus Mode = MF.');
    }
    log(`Foto siap di kamera (${ms(tShot)} setelah jepret)`);
    await downloadAll(tShot);
  } catch (e) {
    log('JEPRET GAGAL: ' + e.message);
    toast(e.message, 7000);
    if (e instanceof TimeoutError) {
      capturing = false;
      lvPaused = false;
      recover('jepret macet');
      return;
    }
  } finally {
    el.countdown.style.display = 'none';
    lvPaused = false;
    capturing = false;
    updateButtons();
    log(`Siklus jepret selesai (${ms(tStart)} termasuk hitung mundur)`);
  }
}

async function downloadAll(tShot) {
  for (let i = 0; i < 4; i++) {
    showProgress(0);
    const res = await cam.downloadPending({ onProgress: (got, total) => showProgress(got / total) });
    hideProgress();
    log(`Terunduh: ${res.info.filename || 'foto'} · ${(res.bytes.length / 1048576).toFixed(2)} MB · ${Math.round(res.ms)} ms`);
    addShot(res, tShot);
    const more = await cam.pendingCount().catch(() => null);
    if (!isPending(more)) break;
    log('Masih ada foto menunggu, unduh lagi');
  }
}

function flash() {
  el.flash.style.transition = 'none';
  el.flash.style.opacity = '0.9';
  requestAnimationFrame(() => {
    el.flash.style.transition = 'opacity .35s';
    el.flash.style.opacity = '0';
  });
}

function showProgress(f) {
  el.progress.style.display = 'block';
  el.progressBar.style.width = `${Math.round(f * 100)}%`;
}
function hideProgress() {
  el.progress.style.display = 'none';
}

let shotNo = 0;
function addShot(res, tShot) {
  shotNo++;
  el.noShots.hidden = true;
  const blob = new Blob([res.bytes], { type: 'image/jpeg' });
  const url = URL.createObjectURL(blob);
  const name = res.info.filename || `foto-${shotNo}.jpg`;
  const box = document.createElement('div');
  box.className = 'shot';
  const img = document.createElement('img');
  img.src = url;
  img.alt = name;
  const meta = document.createElement('div');
  meta.className = 'meta';
  const total = tShot ? `${ms(tShot)} dari jepret sampai tampil` : 'dari tombol fisik';
  meta.innerHTML = `<b></b><br>${(res.bytes.length / 1048576).toFixed(2)} MB${res.info.width ? ` · ${res.info.width}×${res.info.height}` : ''}<br>${total}<br>`;
  meta.querySelector('b').textContent = name;
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.textContent = 'Simpan';
  meta.appendChild(a);
  box.append(img, meta);
  el.shots.prepend(box);
}

const ms = (t) => `${Math.round(performance.now() - t)} ms`;

// ---------- foto dari tombol fisik ----------
function startWatcher() {
  stopWatcher();
  watchTimer = setInterval(() => {
    if (el.watch.checked) checkPending('cek berkala');
  }, 2000);
}
function stopWatcher() {
  clearInterval(watchTimer);
  watchTimer = null;
}

async function checkPending(why) {
  if (checking || capturing || recovering || !connected) return;
  checking = true;
  let mine = false;
  try {
    const v = await cam.pendingCount();
    // Kalau tombol Jepret ditekan selama pengecekan, biarkan alur jepret yang mengunduh.
    if (isPending(v) && !capturing) {
      log(`Ada foto dari tombol fisik (${why}), mengunduh…`);
      capturing = true;
      mine = true;
      updateButtons();
      await pauseLiveView();
      await downloadAll(null);
    }
  } catch (e) {
    log('Cek foto gagal: ' + e.message);
    if (e instanceof TimeoutError) {
      if (mine) {
        capturing = false;
        lvPaused = false;
      }
      checking = false;
      recover('cek foto macet');
      return;
    }
  } finally {
    if (mine && !recovering) {
      capturing = false;
      lvPaused = false;
      updateButtons();
    }
    checking = false;
  }
}

// ---------- layar tetap menyala & tutup dengan rapi ----------
let wakeLock = null;
async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => (wakeLock = null));
    }
  } catch {
    /* abaikan */
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && connected) requestWakeLock();
});
window.addEventListener('pagehide', () => {
  if (ptp) ptp.close();
});

updateButtons();
log('Halaman siap. Colok kamera, lalu tekan "Sambungkan kamera".');
