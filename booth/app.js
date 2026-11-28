// app.js — alur booth: sambut → paket → frame → bayar (mode uji) → sesi foto → pilih foto & filter → cetak/unduh.

import { BoothCamera } from './camera.js';
import { loadSettings, saveSettings, putAsset, deleteAsset, listAssets, camSource } from './store.js';
import { BUILTIN_FRAMES, FRAME_CATEGORIES } from '../lib/frames.js';
import { BUILTIN_FILTERS, builtinLut, lutFromHald, identityHald, applyLut } from '../lib/filters.js';
import { prepareFrame, composite, gradeToBlob, canvasToBlob, makeCanvas } from '../lib/compose.js';
import { makeZip } from '../lib/zip.js';
import { drawQr } from '../lib/qr.js';
import { BoothServer, newGalleryCode, priceNumber } from '../lib/server.js';
import { QrisCheckout } from './qris.js';
import { UploadQueue } from './uploader.js';
import { initAdmin } from './admin.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const S = loadSettings();
const server = new BoothServer(() => S);
const rupiah = (n) => 'Rp ' + Number(n).toLocaleString('id-ID');
/** Harga tampil: angka diformat Rupiah, teks lain apa adanya. */
const priceLabel = (p) => (priceNumber(p) ? rupiah(priceNumber(p)) : String(p || ''));

// ---------- log & toast ----------
const logLines = [];
function log(m) {
  const t = new Date().toTimeString().slice(0, 8);
  logLines.push(`[${t}] ${m}`);
  if (logLines.length > 400) logLines.shift();
  const el = $('#opLog');
  if (el) {
    el.textContent = logLines.join('\n');
    el.scrollTop = el.scrollHeight;
  }
  console.log(m);
}
let toastT;
function toast(msg, ms = 4000) {
  const el = $('#toast');
  el.textContent = msg;
  el.style.display = 'block';
  clearTimeout(toastT);
  toastT = setTimeout(() => (el.style.display = 'none'), ms);
}

// ---------- state ----------
const state = {
  screen: 'welcome',
  pkg: null,
  frameId: 'grid4',
  frame: null,
  shots: [], // { blob, name, thumbBmp, thumbUrl, mid }
  selected: [],
  filterId: 'asli',
  shooting: false,
  auto: false,
  ending: false,
  finalBlob: null,
  finalUrl: null,
};
const frameCache = new Map();
const lutCache = new Map();

// ---------- kamera ----------
const camera = new BoothCamera({ log });
window.booth = { state, camera, settings: S }; // untuk cek lewat konsol
camera.addEventListener('status', (e) => renderCamStatus(e.detail));
camera.addEventListener('photo', (e) => {
  if (state.screen === 'session' && !state.ending) {
    startClock(); // foto dari tombol fisik kamera juga memulai waktu
    addShot(e.detail.blob, e.detail.name);
  }
});
function renderCamStatus({ state: st, text }) {
  for (const [dot, txt] of [['#camDot', '#camText'], ['#opCamDot', '#opCamText']]) {
    $(dot).className = 'dot ' + st;
    $(txt).textContent = st === 'ok' ? `Kamera siap · ${text}` : text;
  }
  $('#camWarn').style.display = state.screen === 'session' && st !== 'ok' ? 'flex' : 'none';
  const canFallback = camSource(S) === 'sony' && S.tabletFallback !== false && camera.hasBrowserCamera && camera.mode !== 'browser' && st !== 'connecting';
  const help = canFallback ? 'Panggil operator, atau pakai kamera tablet dulu.' : st === 'error' ? 'Cek kabel atau panggil operator ya.' : 'Panggil operator ya.';
  $('#camWarnText').innerHTML = st === 'connecting' ? 'Menyambung kamera…<br>Tunggu sebentar ya.' : (st === 'error' ? 'Kamera terputus.' : 'Kamera belum tersambung.') + '<br>' + help;
  $('#warnConnect').hidden = st === 'connecting' || camera.mode === 'browser';
  $('#warnTablet').hidden = !canFallback;
  if (st !== 'ok') stopAuto();
  renderSessionControls();
}
async function autoConnect() {
  const src = camSource(S);
  if (src === 'demo') return camera.useDemo();
  try {
    if (src === 'tablet') return await camera.connectBrowser({ facing: S.tabletCam });
    const d = await camera.knownDevice();
    if (d) await camera.connectUsb(d);
  } catch (e) {
    log('Sambung otomatis gagal: ' + e.message);
  }
}

/** Sony bermasalah di tengah sesi → pakai kamera tablet sementara (kembali ke Sony di layar sambut). */
async function useTabletFallback() {
  try {
    await camera.connectBrowser({ facing: S.tabletCam, fallback: true });
    toast('Pakai kamera tablet dulu ya. Foto berikutnya diambil dari tablet.', 4000);
  } catch (e) {
    toast(e.message, 6000);
  }
}

// ---------- navigasi ----------
const STEP_NAMES = ['Paket', 'Frame', 'Bayar', 'Foto', 'Edit', 'Selesai'];
function renderSteps() {
  for (const el of $$('.steps')) {
    const now = Number(el.dataset.step);
    el.innerHTML = STEP_NAMES.map((n, i) => {
      const k = i + 1;
      const cls = k < now ? 'done' : k === now ? 'now' : '';
      return `<span class="pill ${cls}">${k < now ? '✓' : k} ${n}</span>`;
    }).join('');
  }
}
function bindTexts() {
  for (const el of $$('[data-bind="boothName"]')) el.textContent = S.boothName || 'PHOTOBOOTH';
}
const enter = {};
const leave = {};
async function go(id) {
  if (leave[state.screen]) await leave[state.screen]();
  for (const s of $$('.screen')) s.classList.toggle('active', s.id === id);
  state.screen = id;
  if (enter[id]) await enter[id]();
}
for (const b of $$('[data-go]')) b.addEventListener('click', () => go(b.dataset.go));

// ---------- 1. sambut ----------
$('#startBtn').addEventListener('click', () => {
  if (S.fullscreen && !document.fullscreenElement && document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().catch(() => {});
  }
  resetSession();
  go('package');
});
// Kamera tablet yang dipakai sebagai cadangan dikembalikan ke Sony begitu sesi selesai (kalau Sony ada).
enter.welcome = async () => {
  if (camera.mode === 'browser' && camera.fallback && camSource(S) === 'sony') {
    const d = await camera.knownDevice().catch(() => null);
    if (d) {
      log('Sesi selesai: kembali ke kamera Sony');
      camera.connectUsb(d).catch((e) => log('Kembali ke Sony gagal: ' + e.message));
    }
  }
};
$('#gearBtn').addEventListener('click', () => go('adminPin'));
$('#camPill').addEventListener('click', () => go('adminPin'));

// ---------- 2. paket ----------
enter.package = () => {
  const box = $('#packages');
  box.innerHTML = '';
  S.packages.forEach((p, i) => {
    const b = document.createElement('button');
    b.className = 'card package' + (i === 1 ? ' hot' : '');
    b.innerHTML = `
      ${p.badge ? `<span class="badge disp"></span>` : ''}
      <div class="row" style="gap: 20px"><span class="num disp">${Number(p.minutes)}</span>
        <div style="display: flex; flex-direction: column; gap: 10px"><b class="disp" style="font-size: 34px">menit</b><span class="pill" style="font-size: 20px; font-weight: 800" data-price></span></div></div>
      <ul><li>${Number(p.minutes)} menit foto + pilih filter</li><li>${Number(p.prints)} lembar cetak 4R</li><li>Semua foto bisa diunduh</li></ul>
      <span class="btn ${i === 1 ? 'lime' : ''} cta">Pilih ${Number(p.minutes)} menit</span>`;
    b.querySelector('[data-price]').textContent = priceLabel(p.price);
    if (p.badge) b.querySelector('.badge').textContent = p.badge;
    b.addEventListener('click', () => {
      state.pkg = p;
      go('frame');
    });
    box.appendChild(b);
  });
};

// ---------- 3. frame ----------
function frameTexts() {
  const d = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  const booth = S.boothName || 'PHOTOBOOTH';
  return { title: S.eventName || booth, subtitle: S.eventName ? `${d} · ${booth}` : d, event: S.eventName || '', booth, date: d };
}
async function getFrame(def) {
  const key = def.id + '|' + JSON.stringify(frameTexts());
  if (!frameCache.has(key)) frameCache.set(key, await prepareFrame(def, frameTexts()));
  return frameCache.get(key);
}
async function allFrameDefs({ includeHidden = false } = {}) {
  const uploads = await listAssets('frame').catch(() => []);
  const hidden = new Set(S.hiddenFrames || []);
  const deleted = new Set(S.deletedFrames || []);
  const builtins = BUILTIN_FRAMES.filter((f) => !deleted.has(f.id) && (includeHidden || !hidden.has(f.id))).map((f) => ({ id: f.id, name: f.name, kind: 'builtin', cats: f.cats }));
  const ups = uploads.filter((a) => includeHidden || !hidden.has(a.id));
  return [...ups.map((a) => ({ id: a.id, name: a.name, kind: 'upload', blob: a.blob, cats: ['upload'] })), ...builtins];
}
let frameCat = 'all';
function drawInto(canvas, src, maxW, maxH) {
  const s = Math.min(maxW / src.width, maxH / src.height);
  canvas.width = Math.round(src.width * s);
  canvas.height = Math.round(src.height * s);
  canvas.getContext('2d').drawImage(src, 0, 0, canvas.width, canvas.height);
}
enter.frame = async () => {
  const defs = await allFrameDefs();
  if (!defs.length) return toast('Semua frame disembunyikan. Aktifkan lagi di panel admin.');
  if (!defs.find((d) => d.id === state.frameId)) state.frameId = defs[0].id;
  const cats = [...FRAME_CATEGORIES.filter((c) => c.id === 'all' || defs.some((d) => d.cats.includes(c.id)))];
  if (defs.some((d) => d.kind === 'upload')) cats.splice(1, 0, { id: 'upload', name: 'Unggahan' });
  if (!cats.find((c) => c.id === frameCat)) frameCat = 'all';
  const chips = $('#frameCats');
  chips.innerHTML = '';
  for (const c of cats) {
    const b = Object.assign(document.createElement('button'), { className: 'chip' + (c.id === frameCat ? ' sel' : ''), textContent: c.name });
    b.addEventListener('click', () => {
      frameCat = c.id;
      enter.frame();
    });
    chips.appendChild(b);
  }
  const list = $('#frameList');
  list.innerHTML = '';
  for (const def of defs.filter((d) => frameCat === 'all' || d.cats.includes(frameCat))) {
    const fr = await getFrame(def);
    const b = document.createElement('button');
    b.className = 'frame-item' + (def.id === state.frameId ? ' sel' : '');
    const c = document.createElement('canvas');
    drawInto(c, composite(fr, [], null, { scale: 0.15 }), 180, 270);
    const lbl = Object.assign(document.createElement('span'), { className: 'lbl', textContent: def.name });
    lbl.appendChild(Object.assign(document.createElement('small'), { textContent: `${fr.photoCount} foto` }));
    b.append(c, lbl);
    b.addEventListener('click', async () => {
      state.frameId = def.id;
      $$('.frame-item').forEach((x) => x.classList.toggle('sel', x === b));
      await showFramePreview();
    });
    list.appendChild(b);
  }
  await showFramePreview();
};
async function showFramePreview() {
  const def = (await allFrameDefs({ includeHidden: true })).find((d) => d.id === state.frameId);
  state.frame = await getFrame(def);
  drawInto($('#framePreview'), composite(state.frame, [], null, { scale: 0.4 }), 480, 720);
  $('#frameSummary').textContent = `${state.pkg.minutes} menit · ${state.frame.name}`;
}
$('#toPayBtn').addEventListener('click', () => go('pay'));

// ---------- 4. bayar ----------
// Mode QRIS: tagihan dibuat di server (Midtrans), tablet mengecek status tiap 3 detik.
const useQris = () => S.payMode === 'qris' && server.ready;
const payQris = new QrisCheckout({
  server,
  log,
  toast,
  active: () => state.screen === 'pay',
  el: { frame: $('#payQrFrame'), canvas: $('#payQr'), img: $('#payQrImg'), msg: $('#payQrMsg'), timer: $('#payTimer'), status: $('#payStatus'), retry: $('#payRetryBtn'), sandbox: $('#paySandbox'), simBtn: $('#paySimBtn') },
  onPaid: (orderId) => {
    state.payment = { orderId, amount: priceNumber(state.pkg.price) };
    payQris.status('Pembayaran diterima! Siap-siap foto ya', 'okay');
    setTimeout(() => {
      if (state.screen === 'pay') go('session');
    }, 1500);
  },
});
enter.pay = async () => {
  $('#sumPackage').textContent = `${state.pkg.minutes} menit`;
  $('#sumFrame').textContent = state.frame.name;
  $('#sumPrints').textContent = `${state.pkg.prints} lembar 4R`;
  $('#sumPrice').textContent = priceLabel(state.pkg.price);
  state.payment = null;
  const qris = useQris();
  $('#payTest').hidden = qris;
  $('#payQris').hidden = !qris;
  if (S.payMode === 'qris' && !server.ready) log('Mode QRIS dipilih tapi URL/kode server belum diisi: memakai mode uji');
  const amount = priceNumber(state.pkg.price);
  $('#payAmount').textContent = amount ? rupiah(amount) : '';
  if (qris) await payQris.start({ amount, item: `Photobooth ${state.pkg.minutes} menit`, itemId: state.pkg.id });
};
leave.pay = () => payQris.close();
$('#skipPayBtn').addEventListener('click', () => go('session'));

// ---------- 5. sesi foto ----------
// Satu jam sesi: mulai saat jepretan pertama, terus jalan sampai layar edit selesai.
// Saat sesi foto, jam berhenti kalau kamera terputus supaya pelanggan tidak rugi waktu.
const clock = { left: 0, started: false, int: null, last: 0, warned: new Set(), up: false };
function fmt(sec) {
  const r = Math.max(0, Math.ceil(sec));
  return `${String(Math.floor(r / 60)).padStart(2, '0')}:${String(r % 60).padStart(2, '0')}`;
}
function startClock() {
  if (clock.started) return;
  clock.started = true;
  clock.last = performance.now();
  renderClock();
}
function runClockLoop() {
  clearInterval(clock.int);
  clock.last = performance.now();
  clock.int = setInterval(tickClock, 250);
}
function stopClockLoop() {
  clearInterval(clock.int);
  clock.int = null;
}
function tickClock() {
  const now = performance.now();
  const dt = (now - clock.last) / 1000;
  clock.last = now;
  const running = clock.started && !clock.up && (state.screen === 'edit' || (state.screen === 'session' && camera.ready));
  if (running) clock.left -= dt;
  renderClock();
  if (running && clock.left <= 0) timeUp();
}
function renderClock() {
  const t = fmt(clock.left);
  const low = clock.started && clock.left <= 60;
  $('#timerText').textContent = t;
  $('#timerLabel').textContent = clock.started ? 'sisa waktu' : 'mulai saat jepret pertama';
  $('#timer').classList.toggle('low', low);
  $('#editTimer').textContent = t;
  $('#editTimerPill').classList.toggle('low', low);
  if (!clock.started) return;
  const r = Math.ceil(clock.left);
  if (r <= 120 && r > 60 && !clock.warned.has(120) && state.screen === 'session' && clock.left < state.pkg.minutes * 60 - 30) {
    clock.warned.add(120);
    toast('Sisa 2 menit. Sisakan waktu buat pilih foto & filter ya', 4000);
  }
  if (r <= 60 && !clock.warned.has(60)) {
    clock.warned.add(60);
    toast(state.screen === 'edit' ? '1 menit lagi! Foto otomatis dicetak saat waktu habis' : '1 menit lagi!', 3500);
  }
}
async function timeUp() {
  if (clock.up) return;
  clock.up = true;
  const fromSession = state.screen === 'session';
  if (fromSession) {
    toast('Waktu habis! Fotomu langsung diproses', 3500);
    stopAuto();
    hideOverlays();
    state.ending = true;
    $('#shutterBtn').disabled = true;
    await waitCameraIdle(); // tunggu foto terakhir selesai diunduh
  }
  if (!state.shots.length) {
    toast('Waktu habis dan belum ada foto yang tersimpan', 5000);
    resetSession();
    return go('welcome');
  }
  if (fromSession) {
    // belum sempat memilih: pakai foto-foto terakhir (pose biasanya makin luwes), urut sesuai waktu jepret
    const n = state.frame.photoCount;
    const first = Math.max(0, state.shots.length - n);
    state.selected = state.shots.slice(first).map((_, i) => first + i);
  }
  toDone();
}

// Layar tablet dijaga tetap menyala selama booth terbuka: kalau layar mati, Android bisa ikut
// mematikan USB dan kamera terputus. Kunci layar dilepas browser saat tab disembunyikan,
// jadi diminta lagi setiap booth terlihat atau disentuh.
let wakeLock = null;
async function keepAwake() {
  if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  if (wakeLock && !wakeLock.released) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
  } catch {
    /* ditolak (mis. mode hemat baterai): coba lagi di sentuhan berikutnya */
  }
}
document.addEventListener('visibilitychange', keepAwake);
document.addEventListener('pointerdown', keepAwake, { passive: true });
keepAwake();

enter.session = async () => {
  if (!clock.started) clock.left = state.pkg.minutes * 60;
  state.ending = false;
  state.auto = false;
  hideOverlays();
  hideFail();
  $('#live').classList.toggle('mirror', !!S.mirror);
  renderShotsRail();
  renderCamStatus({ state: camera.state, text: camera.statusText || '' });
  camera.startLiveView($('#lvCanvas'));
  keepAwake();
  renderClock();
  runClockLoop();
};
leave.session = () => {
  stopAuto();
  cd.cancel?.();
  commitUndo();
  hideOverlays();
  camera.stopLiveView();
};
$('#shutterBtn').addEventListener('click', () => shootFlow());
$('#endSessionBtn').addEventListener('click', () => endSession());
$('#warnTablet').addEventListener('click', useTabletFallback);
$('#warnConnect').addEventListener('click', async () => {
  try {
    if (camSource(S) === 'tablet') return await camera.connectBrowser({ facing: S.tabletCam });
    await camera.connectKnownOrPick();
  } catch (e) {
    if (e.name !== 'NotFoundError') toast(e.message);
  }
});
$('#autoBtn').addEventListener('click', toggleAuto);

/** Batas foto per putaran (minimal sebanyak slot frame yang dipilih). */
const maxShots = () => Math.max(Number(S.maxShots) || 6, state.frame?.photoCount || 1);
const countdownSec = () => Math.max(0, Number(S.countdown) || 0);
const cd = { cancel: null };

/** Hitung mundur yang bisa dibatalkan. Hasil: true kalau selesai, false kalau dibatalkan. */
function countdown(n, label) {
  return new Promise((resolve) => {
    const wrap = $('#countWrap');
    $('#countLabel').textContent = label;
    let i = n;
    let timer = null;
    const finish = (ok) => {
      clearTimeout(timer);
      cd.cancel = null;
      wrap.hidden = true;
      resolve(ok);
    };
    cd.cancel = () => finish(false);
    const step = () => {
      if (i <= 0) return finish(true);
      $('#countEl').textContent = i;
      wrap.hidden = false;
      i--;
      timer = setTimeout(step, 1000);
    };
    step();
  });
}

/** Satu jepretan: hitung mundur → jepret → tambah ke daftar. Hasil: true kalau foto masuk. */
async function shootFlow({ auto = false } = {}) {
  if (state.shooting || !camera.ready || state.ending) return false;
  if (state.shots.length >= maxShots()) {
    showSix();
    return false;
  }
  startClock(); // waktu paket mulai berjalan di tekanan shutter pertama
  state.shooting = true;
  hideFail();
  renderSessionControls();
  try {
    const label = auto ? `Foto otomatis ke-${state.shots.length + 1} dari ${maxShots()}` : 'Siap-siap pose!';
    if (!(await countdown(countdownSec(), label))) return false;
    if (state.screen !== 'session' || state.ending) return false;
    flash();
    const shot = await camera.shoot({ afMs: Number(S.afMs) || 0 });
    await addShot(shot.blob, shot.name);
    return true;
  } catch (e) {
    log('Jepret gagal: ' + e.message);
    showFail(e);
    return false;
  } finally {
    state.shooting = false;
    renderSessionControls();
  }
}

// ---- timer otomatis: hitung mundur 5 → jepret → ulang, sampai batas foto ----
async function toggleAuto() {
  if (state.auto) return stopAuto();
  if (state.shots.length >= maxShots()) return showSix();
  if (!camera.ready || state.ending) return;
  state.auto = true;
  renderSessionControls();
  log('Timer otomatis nyala');
  while (state.auto && state.screen === 'session' && !state.ending && state.shots.length < maxShots()) {
    if (state.shooting) {
      await sleep(200);
      continue;
    }
    await shootFlow({ auto: true });
    if (!camera.ready) break;
    if (state.auto) await sleep(600); // jeda singkat sebelum hitung mundur berikutnya
  }
  state.auto = false;
  renderSessionControls();
}
function stopAuto() {
  if (!state.auto) return;
  state.auto = false;
  cd.cancel?.(); // hentikan hitung mundur yang sedang jalan (foto belum dijepret)
  log('Timer otomatis mati');
  renderSessionControls();
}
function renderSessionControls() {
  const n = state.shots.length;
  const max = maxShots();
  const ab = $('#autoBtn');
  ab.setAttribute('aria-pressed', String(!!state.auto));
  ab.disabled = !camera.ready && !state.auto;
  $('#autoSub').textContent = state.auto ? `Nyala · tiap ${countdownSec()} detik` : 'Mati';
  $('#shutterBtn').disabled = !camera.ready || state.shooting || !!state.auto || state.ending;
  $('#shutterHint').textContent = state.auto
    ? `Jepret sendiri tiap ${countdownSec()} detik sampai ${max} foto. Matikan kapan aja.`
    : `Ketuk tombol pink buat jepret 1 foto${countdownSec() ? ` (hitung mundur ${countdownSec()})` : ''}`;
  $('#retakeBtn').disabled = !n || state.shooting;
  $('#slots').classList.toggle('busy', state.shooting || !!state.auto);
  $('#endSessionBtn').disabled = !n || state.ending;
}

// ---- jepretan gagal ----
let failT = null;
function showFail(e) {
  const late = /tidak datang|Timeout|waktu/i.test(e.message);
  $('#failMsg').textContent = late
    ? 'Kamera belum dapat fokus atau belum siap. Tombol udah bisa dipencet lagi, fotonya nggak dihitung.'
    : 'Ada gangguan sebentar. Tombol udah bisa dipencet lagi, fotonya nggak dihitung.';
  $('#failBox').hidden = false;
  clearTimeout(failT);
  failT = setTimeout(hideFail, 6000);
}
function hideFail() {
  clearTimeout(failT);
  $('#failBox').hidden = true;
}

// ---- hapus satu foto (bisa dibatalkan 4 detik) ----
const undo = { item: null, timer: null };
function deleteShot(i) {
  if (state.shooting || state.auto) return toast('Tunggu jepretan selesai, atau matikan timer otomatis dulu');
  commitUndo();
  const [shot] = state.shots.splice(i, 1);
  state.selected = state.selected.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x));
  undo.item = { shot, i };
  $('#undoText').textContent = `Foto ${i + 1} dihapus`;
  $('#undoBox').hidden = false;
  undo.timer = setTimeout(commitUndo, 4000);
  log(`Foto ${i + 1} dihapus`);
  renderShotsRail();
}
function commitUndo() {
  clearTimeout(undo.timer);
  $('#undoBox').hidden = true;
  if (undo.item) freeShot(undo.item.shot);
  undo.item = null;
}
$('#undoBtn').addEventListener('click', () => {
  clearTimeout(undo.timer);
  $('#undoBox').hidden = true;
  const it = undo.item;
  undo.item = null;
  if (!it) return;
  if (state.shots.length >= maxShots()) {
    freeShot(it.shot);
    return toast('Jatah foto sudah penuh');
  }
  state.shots.splice(it.i, 0, it.shot);
  state.selected = state.selected.map((x) => (x >= it.i ? x + 1 : x));
  renderShotsRail();
});
function freeShot(s) {
  URL.revokeObjectURL(s.thumbUrl);
  s.thumbBmp?.close?.();
  s.mid?.close?.();
}

// ---- ulangi dari awal ----
function clearShots() {
  commitUndo();
  for (const sh of state.shots) freeShot(sh);
  state.shots = [];
  state.selected = [];
  renderShotsRail();
}
$('#retakeBtn').addEventListener('click', () => {
  stopAuto();
  $('#confirmText').textContent = `${state.shots.length} foto akan dihapus. Sisa waktu tetap jalan, jadi langsung pose lagi ya.`;
  $('#confirmOverlay').hidden = false;
});
$('#confirmNo').addEventListener('click', () => ($('#confirmOverlay').hidden = true));
$('#confirmYes').addEventListener('click', () => {
  $('#confirmOverlay').hidden = true;
  clearShots();
  log('Sesi diulang dari awal');
});

// ---- pop up saat jatah foto penuh ----
function showSix() {
  if (state.screen !== 'session' || state.ending) return;
  stopAuto();
  const max = maxShots();
  $('#sixTitle').textContent = `${max} foto udah lengkap!`;
  $('#sixText').textContent = clock.started ? `Sisa waktu masih ${fmt(clock.left)}. Kalau ada yang kurang sreg, ulang aja.` : 'Kalau ada yang kurang sreg, ulang aja.';
  $('#sixThumbs').innerHTML = '';
  $('#sixThumbs').style.gridTemplateColumns = `repeat(${Math.min(max, 6)}, minmax(0, 1fr))`;
  for (const sh of state.shots) $('#sixThumbs').appendChild(Object.assign(document.createElement('img'), { src: sh.thumbUrl, alt: '' }));
  $('#sixOverlay').hidden = false;
}
const hideOverlays = () => ($('#sixOverlay').hidden = $('#confirmOverlay').hidden = true);
$('#sixRetake').addEventListener('click', () => {
  hideOverlays();
  clearShots();
  log('Sesi diulang dari awal');
});
$('#sixNext').addEventListener('click', () => {
  hideOverlays();
  endSession();
});
$('#sixClose').addEventListener('click', hideOverlays);
$('#backToSessionBtn').addEventListener('click', () => go('session'));

function flash() {
  const f = $('#flashEl');
  f.style.transition = 'none';
  f.style.opacity = '0.95';
  requestAnimationFrame(() => {
    f.style.transition = 'opacity .4s';
    f.style.opacity = '0';
  });
}
async function addShot(blob, name) {
  if (state.shots.length >= maxShots()) {
    log(`Foto ${name} diabaikan: jatah ${maxShots()} foto sudah penuh`);
    toast(`Sudah ${maxShots()} foto. Hapus dulu kalau mau ganti.`);
    return;
  }
  try {
    const thumbBmp = await createImageBitmap(blob, { resizeWidth: 480, resizeQuality: 'medium' });
    const c = makeCanvas(thumbBmp.width, thumbBmp.height);
    c.getContext('2d').drawImage(thumbBmp, 0, 0);
    const thumbUrl = URL.createObjectURL(await canvasToBlob(c, 0.8));
    state.shots.push({ blob, name, thumbBmp, thumbUrl, mid: null });
    renderShotsRail();
    if (state.shots.length >= maxShots()) setTimeout(showSix, 600);
  } catch (e) {
    log('Foto tidak bisa dibaca: ' + e.message);
  }
}
function renderShotsRail() {
  const max = maxShots();
  $('#shotCount').textContent = `${state.shots.length}/${max}`;
  $('#maxNote').textContent = `maks. ${max}`;
  const box = $('#slots');
  box.innerHTML = '';
  for (let i = 0; i < max; i++) {
    const sh = state.shots[i];
    const el = document.createElement('div');
    if (sh) {
      el.className = 'slot full';
      el.innerHTML = `<img alt=""><span class="num">${i + 1}</span><button class="del" aria-label="Hapus foto ${i + 1}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#16131F" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;
      el.querySelector('img').src = sh.thumbUrl;
      el.querySelector('.del').addEventListener('click', () => deleteShot(i));
    } else {
      el.className = 'slot empty disp';
      el.textContent = i + 1;
    }
    box.appendChild(el);
  }
  renderSessionControls();
}
async function waitCameraIdle() {
  const end = performance.now() + 15000;
  while ((state.shooting || camera.busy) && performance.now() < end) await sleep(100);
}
async function endSession() {
  if (state.ending) return;
  stopAuto();
  state.ending = true;
  renderSessionControls();
  await waitCameraIdle();
  if (state.screen === 'session' && !clock.up) go('edit');
}

// ---------- 6. pilih foto & filter ----------
async function lutFor(id) {
  if (id === 'asli') return null;
  if (lutCache.has(id)) return lutCache.get(id);
  let lut = builtinLut(id);
  if (!lut) {
    const a = (await listAssets('filter')).find((x) => x.id === id);
    if (a) lut = await haldBlobToLut(a.blob);
  }
  lutCache.set(id, lut);
  return lut;
}
async function haldBlobToLut(blob) {
  const bmp = await createImageBitmap(blob);
  const c = makeCanvas(bmp.width, bmp.height);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  return lutFromHald(ctx.getImageData(0, 0, c.width, c.height));
}
async function allFilters() {
  const ups = await listAssets('filter').catch(() => []);
  const hidden = new Set(S.hiddenFilters || []);
  return [...BUILTIN_FILTERS.map((f) => ({ id: f.id, name: f.name })), ...ups.map((a) => ({ id: a.id, name: a.name }))].filter((f) => f.id === 'asli' || !hidden.has(f.id));
}
enter.edit = async () => {
  const need = state.frame.photoCount;
  const valid = state.selected.length === Math.min(need, state.shots.length) && state.selected.every((i) => i < state.shots.length);
  if (!valid) state.selected = state.shots.slice(0, need).map((_, i) => i);
  $('#pickTitle').textContent = `Pilih ${need} foto`;
  if (!state.shots.length) toast('Belum ada foto di sesi ini');
  await renderFilters();
  renderShotsGrid();
  await renderEditPreview();
  startClock(); // kalau sesi diakhiri tanpa jepret sama sekali
  renderClock();
  if (!clock.int) runClockLoop();
};

async function renderFilters() {
  const box = $('#filters');
  box.innerHTML = '';
  const base = state.shots[state.selected[0] ?? 0]?.thumbBmp;
  for (const f of await allFilters()) {
    const b = document.createElement('button');
    b.className = 'filter' + (f.id === state.filterId ? ' sel' : '');
    const c = makeCanvas(120, 120);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (base) {
      const s = Math.max(120 / base.width, 120 / base.height);
      ctx.drawImage(base, (120 - base.width * s) / 2, (120 - base.height * s) / 2, base.width * s, base.height * s);
      const lut = await lutFor(f.id);
      if (lut) {
        const img = ctx.getImageData(0, 0, 120, 120);
        applyLut(img, lut);
        ctx.putImageData(img, 0, 0);
      }
    } else {
      ctx.fillStyle = '#CDBBFF';
      ctx.fillRect(0, 0, 120, 120);
    }
    b.append(c, Object.assign(document.createElement('span'), { textContent: f.name }));
    b.addEventListener('click', async () => {
      state.filterId = f.id;
      $$('.filter').forEach((x) => x.classList.toggle('sel', x === b));
      await renderEditPreview();
    });
    box.appendChild(b);
  }
}
function renderShotsGrid() {
  const box = $('#shots');
  box.innerHTML = '';
  state.shots.forEach((s, i) => {
    const b = document.createElement('button');
    const pos = state.selected.indexOf(i);
    b.className = 'shot' + (pos >= 0 ? ' sel' : '');
    b.innerHTML = `<img src="${s.thumbUrl}" alt="Foto ${i + 1}">${pos >= 0 ? `<span class="n">${pos + 1}</span>` : ''}`;
    b.addEventListener('click', async () => {
      const at = state.selected.indexOf(i);
      if (at >= 0) state.selected.splice(at, 1);
      else if (state.selected.length < state.frame.photoCount) state.selected.push(i);
      else return toast(`Maksimal ${state.frame.photoCount} foto. Lepas salah satu dulu.`);
      renderShotsGrid();
      await renderEditPreview();
    });
    box.appendChild(b);
  });
  $('#pickCount').textContent = `${state.selected.length} / ${state.frame.photoCount} dipilih`;
}
async function renderEditPreview() {
  const photos = state.selected.map((i) => state.shots[i].thumbBmp);
  const lut = await lutFor(state.filterId);
  drawInto($('#editPreview'), composite(state.frame, photos, lut, { scale: 0.4 }), 480, 720);
}
$('#toDoneBtn').addEventListener('click', toDone);
function toDone() {
  if (state.screen === 'done') return;
  // isi slot kosong dengan foto lain secara otomatis
  for (let i = 0; i < state.shots.length && state.selected.length < state.frame.photoCount; i++) {
    if (!state.selected.includes(i)) state.selected.push(i);
  }
  go('done');
}

// ---------- 7. selesai ----------
async function midBitmap(shot) {
  if (!shot.mid) {
    const landscape = shot.thumbBmp.width >= shot.thumbBmp.height;
    shot.mid = await createImageBitmap(shot.blob, landscape ? { resizeWidth: 1800, resizeQuality: 'high' } : { resizeHeight: 1800, resizeQuality: 'high' });
  }
  return shot.mid;
}
let doneInt = null;
let doneLeft = 0;
enter.done = async () => {
  $('#extraPrintBtn').hidden = !extraUnit();
  $('#extraPriceLbl').textContent = rupiah(extraUnit());
  $('#extraPrintBtn').disabled = true;
  stopClockLoop();
  $('#doneTimerPill').style.visibility = 'hidden';
  $('#printCount').textContent = state.pkg.prints;
  for (const id of ['#printBtn', '#dlFramedBtn', '#dlZipBtn']) $(id).disabled = true;
  const lut = await lutFor(state.filterId);
  const photos = [];
  for (const i of state.selected) photos.push(await midBitmap(state.shots[i]));
  const full = composite(state.frame, photos, lut);
  state.finalBlob = await canvasToBlob(full, 0.93);
  if (state.finalUrl) URL.revokeObjectURL(state.finalUrl);
  state.finalUrl = URL.createObjectURL(state.finalBlob);
  drawInto($('#finalPreview'), full, 480, 720);
  for (const id of ['#printBtn', '#dlFramedBtn', '#dlZipBtn', '#extraPrintBtn']) $(id).disabled = false;
  startGalleryUpload(lut);
  // foto siap: beri waktu singkat untuk cetak/unduh, lalu kembali ke awal
  doneLeft = Number(S.doneSeconds) || 120;
  const pill = $('#doneTimerPill');
  const show = () => ($('#doneTimer').textContent = fmt(doneLeft));
  show();
  pill.style.visibility = 'visible';
  clearInterval(doneInt);
  doneInt = setInterval(() => {
    if (state.zipping || extra.open) return; // tunggu ZIP selesai / pelanggan sedang tambah cetak
    doneLeft--;
    show();
    pill.classList.toggle('low', doneLeft <= 20);
    if (doneLeft <= 0) finish();
  }, 1000);
};
leave.done = () => {
  clearInterval(doneInt);
  closeExtra();
};

// ---------- tambah cetak (bayar QRIS per lembar) ----------
const EXTRA_MAX = 10;
const extra = { open: false, qty: 1 };
const extraUnit = () => Math.max(0, Number(S.extraPrintPrice) || 0);
const extraQris = new QrisCheckout({
  server,
  log,
  toast,
  active: () => extra.open && state.screen === 'done',
  el: { frame: $('#extraQrFrame'), canvas: $('#extraQr'), img: $('#extraQrImg'), msg: $('#extraQrMsg'), timer: $('#extraTimer'), status: $('#extraStatus'), retry: $('#extraRetry'), sandbox: $('#extraSandbox'), simBtn: $('#extraSim') },
  onPaid: () => {
    const n = extra.qty;
    extraQris.status(`Pembayaran diterima! Mencetak ${n} lembar…`, 'okay');
    setTimeout(() => {
      closeExtra();
      printCopies(n);
      log(`Cetak tambahan ${n} lembar (lunas)`);
    }, 1200);
  },
});
function renderExtra() {
  const unit = extraUnit();
  $('#extraUnit').textContent = rupiah(unit);
  $('#extraQty').textContent = extra.qty;
  $('#extraTotal').textContent = rupiah(unit * extra.qty);
  $('#extraMinus').disabled = extra.qty <= 1;
  $('#extraPlus').disabled = extra.qty >= EXTRA_MAX;
  $('#extraConfirm').textContent = useQris() ? 'Bayar pakai QRIS →' : 'Cetak sekarang (mode uji)';
}
function openExtra() {
  if (!state.finalUrl || !extraUnit()) return;
  extra.open = true;
  extra.qty = 1;
  $('#extraChoose').hidden = false;
  $('#extraPay').hidden = true;
  $('#extraOverlay').hidden = false;
  renderExtra();
}
function closeExtra() {
  extraQris.close();
  $('#extraOverlay').hidden = true;
  if (extra.open) doneLeft = Math.max(doneLeft, 30); // beri waktu ambil cetakan
  extra.open = false;
}
$('#extraPrintBtn').addEventListener('click', openExtra);
$('#extraMinus').addEventListener('click', () => {
  extra.qty = Math.max(1, extra.qty - 1);
  renderExtra();
});
$('#extraPlus').addEventListener('click', () => {
  extra.qty = Math.min(EXTRA_MAX, extra.qty + 1);
  renderExtra();
});
$('#extraCancel').addEventListener('click', closeExtra);
$('#extraBack').addEventListener('click', closeExtra);
$('#extraConfirm').addEventListener('click', () => {
  const n = extra.qty;
  if (!useQris()) {
    closeExtra();
    printCopies(n);
    log(`Cetak tambahan ${n} lembar (mode uji, tanpa bayar)`);
    return;
  }
  $('#extraChoose').hidden = true;
  $('#extraPay').hidden = false;
  $('#extraPayAmount').textContent = rupiah(extraUnit() * n);
  extraQris.start({ amount: extraUnit() * n, item: `Cetak tambahan ${n} lembar`, itemId: 'cetak' });
});

// ---------- unggah ke Google Drive + QR galeri ----------
const uploads = new UploadQueue(server, log);
uploads.addEventListener('progress', (e) => {
  renderUploadInfo();
  if (e.detail.code === state.galleryCode) renderUploadStatus();
});
function startGalleryUpload(lut) {
  const card = $('#qrCard');
  state.galleryCode = null;
  if (!server.ready) {
    card.hidden = true;
    $('#doneNote').textContent = 'Cetak atau unduh langsung di tablet ini.';
    return;
  }
  const code = newGalleryCode();
  state.galleryCode = code;
  const shots = state.shots.map((s) => ({ blob: s.blob, landscape: s.thumbBmp.width >= s.thumbBmp.height }));
  const total = 1 + shots.length;
  const meta = { booth: S.boothName || '', event: S.eventName || '', orderId: state.payment?.orderId || '', pkg: `${state.pkg.minutes} menit` };
  uploads.add({ code, total, meta, name: '00-foto-berframe.jpg', blob: state.finalBlob });
  shots.forEach((sh, i) =>
    uploads.add({
      code,
      total,
      meta,
      name: `foto-${String(i + 1).padStart(2, '0')}.jpg`,
      make: async () => {
        const bmp = await createImageBitmap(sh.blob, sh.landscape ? { resizeWidth: 3000, resizeQuality: 'high' } : { resizeHeight: 3000, resizeQuality: 'high' });
        try {
          return await gradeToBlob(bmp, lut, { maxEdge: 3000 });
        } finally {
          bmp.close();
        }
      },
    }),
  );
  drawQr($('#galleryQr'), server.galleryLink(code), { px: 480 });
  card.hidden = false;
  $('#doneNote').textContent = 'Scan QR untuk unduh semua foto di HP, atau cetak dan unduh di tablet ini.';
  log(`Galeri ${code}: ${total} file masuk antrean unggah`);
  renderUploadStatus();
}
function renderUploadStatus() {
  const el = $('#uploadStatus');
  const p = uploads.progress(state.galleryCode);
  const total = p.done + p.left;
  if (!p.left) {
    el.textContent = `✓ ${p.done} foto sudah di galeri`;
    el.className = 'upstat okay';
  } else {
    el.textContent = `Mengunggah ${p.done}/${total} foto…`;
    el.className = 'upstat';
  }
}
function renderUploadInfo() {
  const el = $('#opUploadInfo');
  if (el) el.textContent = `${uploads.pending} file`;
}
window.addEventListener('beforeunload', (e) => {
  if (uploads.pending) {
    e.preventDefault();
    e.returnValue = '';
  }
});
function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 4000);
}
/** Cetak n lembar foto berframe (satu halaman 4R per lembar). */
function printCopies(n) {
  const area = $('#printArea');
  area.innerHTML = '';
  for (let i = 0; i < n; i++) {
    const img = document.createElement('img');
    img.src = state.finalUrl;
    area.appendChild(img);
  }
  toast(`Mencetak ${n} lembar…`);
  setTimeout(() => window.print(), 300);
}
$('#printBtn').addEventListener('click', () => printCopies(Number(state.pkg.prints) || 1));
$('#dlFramedBtn').addEventListener('click', () => download(state.finalBlob, `photobooth-${stamp()}-frame.jpg`));
$('#dlZipBtn').addEventListener('click', async () => {
  const btn = $('#dlZipBtn');
  const bar = $('#zipProgress');
  btn.disabled = true;
  bar.style.display = 'block';
  state.zipping = true;
  try {
    const lut = await lutFor(state.filterId);
    const files = [{ name: `photobooth-${stamp()}-frame.jpg`, bytes: new Uint8Array(await state.finalBlob.arrayBuffer()) }];
    for (let i = 0; i < state.shots.length; i++) {
      const s = state.shots[i];
      const landscape = s.thumbBmp.width >= s.thumbBmp.height;
      const bmp = await createImageBitmap(s.blob, landscape ? { resizeWidth: 3000, resizeQuality: 'high' } : { resizeHeight: 3000, resizeQuality: 'high' });
      const out = await gradeToBlob(bmp, lut, { maxEdge: 3000 });
      bmp.close();
      files.push({ name: `foto-${String(i + 1).padStart(2, '0')}.jpg`, bytes: new Uint8Array(await out.arrayBuffer()) });
      bar.firstElementChild.style.width = `${Math.round(((i + 1) / state.shots.length) * 100)}%`;
    }
    download(new Blob([makeZip(files)], { type: 'application/zip' }), `photobooth-${stamp()}.zip`);
  } catch (e) {
    log('ZIP gagal: ' + e.message);
    toast('Gagal membuat ZIP: ' + e.message);
  } finally {
    state.zipping = false;
    btn.disabled = false;
    setTimeout(() => (bar.style.display = 'none'), 1500);
  }
});
$('#finishBtn').addEventListener('click', finish);
function finish() {
  resetSession();
  go('welcome');
}
function resetSession() {
  stopClockLoop();
  Object.assign(clock, { left: 0, started: false, up: false, warned: new Set() });
  commitUndo();
  for (const s of state.shots) freeShot(s);
  state.shots = [];
  state.selected = [];
  state.filterId = 'asli';
  state.finalBlob = null;
  state.zipping = false;
  state.payment = null;
  state.galleryCode = null;
}

// ---------- bisa dipasang sebagai aplikasi (PWA) ----------
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((e) => log('Service worker gagal: ' + e.message));
}

// ---------- panel admin (PIN) ----------
initAdmin({
  $,
  $$,
  S,
  saveSettings,
  go,
  enter,
  leave,
  camera,
  server,
  log,
  toast,
  makeCanvas,
  download,
  renderUploadInfo,
  rupiah,
  bindTexts,
  screen: () => state.screen,
  logText: () => logLines.join('\n'),
  assets: {
    list: (t) => listAssets(t).catch(() => []),
    remove: (id) => deleteAsset(id),
    async rename(id, type, name) {
      const a = (await listAssets(type)).find((x) => x.id === id);
      if (a) await putAsset({ ...a, name });
    },
  },
  frames: {
    get: (def) => getFrame(def),
    clearCache: () => frameCache.clear(),
    drawThumb: (canvas, fr) => drawInto(canvas, composite(fr, [], null, { scale: 0.12 }), 140, 210),
    async addUpload(file) {
      const fr = await prepareFrame({ id: 'tmp', name: file.name, kind: 'upload', blob: file }, frameTexts());
      if (!fr.photoCount) throw new Error('tidak ada area transparan untuk foto');
      await putAsset({ id: 'frame-' + Date.now() + Math.random().toString(16).slice(2, 6), type: 'frame', name: file.name.replace(/\.png$/i, ''), blob: file, created: Date.now() });
      return fr.photoCount;
    },
  },
  filters: {
    lut: (id) => lutFor(id),
    forget: (id) => lutCache.delete(id),
    async addUpload(file) {
      await haldBlobToLut(file);
      await putAsset({ id: 'filter-' + Date.now() + Math.random().toString(16).slice(2, 6), type: 'filter', name: file.name.replace(/\.(png|jpe?g)$/i, ''), blob: file, created: Date.now() });
    },
  },
});

// ---------- mulai ----------
renderSteps();
bindTexts();
renderCamStatus({ state: 'off', text: 'Kamera belum tersambung' });
window.addEventListener('pagehide', () => camera.disconnect());
autoConnect();
log('Booth siap');
