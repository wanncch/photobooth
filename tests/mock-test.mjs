// Uji driver PTP/Sony dengan kamera tiruan (tanpa hardware).
import { PtpDevice, TimeoutError, OC, hex } from '../lib/ptp.js';
import { SonyCamera, SONY } from '../lib/sony.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok  ', msg);
  else {
    failures++;
    console.log('  GAGAL', msg);
  }
}

import { MockCamera } from './mock-camera.mjs';

async function scenario(name, opts, fn) {
  console.log(`\n== ${name}`);
  const mock = new MockCamera(opts);
  const logs = [];
  const ptp = new PtpDevice(mock, { log: (m) => logs.push(m) });
  const cam = new SonyCamera(ptp, (m) => logs.push(m));
  ptp.onEvent = (ev) => logs.push('EVENT ' + hex(ev.code));
  try {
    await fn({ mock, ptp, cam, logs });
  } catch (e) {
    failures++;
    console.log('  GAGAL (exception)', e.stack);
  }
  if (process.env.VERBOSE) console.log(logs.map((l) => '    | ' + l).join('\n'));
  await ptp.close();
}

await scenario('Sambung, live view, jepret, unduh (format v1)', {}, async ({ mock, cam, logs }) => {
  await cam.connect();
  check(cam.info.model === 'ZV-E10', 'model terbaca: ' + cam.info.model);
  check(cam.propVariant === 'v1', 'format properti v1 terdeteksi');
  const lv = await cam.liveViewFrame();
  check(lv.jpeg && lv.jpeg.length === 40000 && lv.jpeg[0] === 0xff && lv.jpeg[1] === 0xd8, 'frame live view diambil dari header Sony');
  const t = performance.now();
  await cam.shoot({ afMs: 50 });
  const ready = await cam.waitForImage({ timeout: 5000 });
  check(ready, `foto siap setelah ${Math.round(performance.now() - t)} ms`);
  const res = await cam.downloadPending();
  check(res.bytes.length === mock.photo.length, `ukuran foto cocok (${res.bytes.length} byte)`);
  check(res.bytes.every((b, i) => b === mock.photo[i]), 'isi foto identik byte per byte');
  check(res.info.filename === 'DSC00001.JPG' && res.info.width === 6000, 'info foto terbaca');
  check((await cam.pendingCount()) === 0, 'buffer kamera kosong setelah unduh');
  check(logs.some((l) => l.includes('EVENT 0xC201')), 'event foto baru (0xC201) diterima');
});

await scenario('Format properti v2 (daftar pilihan ganda)', { variant: 'v2' }, async ({ cam }) => {
  await cam.connect();
  check(cam.propVariant === 'v2', 'format properti v2 terdeteksi otomatis');
  check((await cam.pendingCount()) === 0, '0xD215 terbaca di format v2');
});

await scenario('Foto dari tombol fisik', {}, async ({ mock, cam }) => {
  await cam.connect();
  mock.pending = 1; // seolah tombol fisik ditekan
  const v = await cam.pendingCount();
  check(v > 0x8000, 'foto menunggu terdeteksi: ' + hex(v));
  const res = await cam.downloadPending();
  check(res.bytes.length === mock.photo.length, 'foto dari tombol fisik terunduh');
});

await scenario('Paket nyasar dan tid salah dibuang', { staleOnce: true }, async ({ mock, cam, logs }) => {
  await cam.connect();
  mock.pending = 1;
  const res = await cam.downloadPending();
  check(res.bytes.length === mock.photo.length, 'unduh tetap benar meski ada paket sampah');
  check(logs.some((l) => l.includes('membuang paket lama')), 'paket dengan tid salah dibuang');
  check(logs.some((l) => l.includes('nyasar')), 'potongan data pendek dibuang');
});

await scenario('Kamera tanpa 0xD215 (cara cadangan)', { reportPending: false }, async ({ mock, cam }) => {
  await cam.connect();
  await cam.shoot({ afMs: 20 });
  const ready = await cam.waitForImage({ timeout: 5000 });
  check(ready, 'foto terdeteksi lewat GetObjectInfo');
  const res = await cam.downloadPending();
  check(res.bytes.length === mock.photo.length, 'foto terunduh lewat cara cadangan');
});

await scenario('Live view macet lalu pulih tanpa cabut kabel', { hangLiveViewOnce: true }, async ({ mock, ptp, cam }) => {
  await cam.connect();
  let timedOut = false;
  const orig = cam.liveViewFrame.bind(cam);
  // timeout dipersingkat agar tes cepat
  try {
    await ptp.transaction(OC.GetObject, [SONY.LIVEVIEW_HANDLE], { timeout: 400 });
  } catch (e) {
    timedOut = e instanceof TimeoutError;
  }
  check(timedOut, 'macet terdeteksi sebagai timeout (tidak menunggu selamanya)');
  await ptp.classReset();
  await cam.connect();
  const lv = await orig();
  check(lv.jpeg && lv.jpeg.length === 40000, 'live view jalan lagi setelah reset');
  await cam.shoot({ afMs: 20 });
  check(await cam.waitForImage({ timeout: 5000 }), 'jepret jalan lagi setelah pulih');
  const res = await cam.downloadPending();
  check(res.bytes.length === mock.photo.length, 'unduh jalan lagi setelah pulih');
});

await scenario('Pembacaan dibatasi 512 byte per transfer', { maxIn: 512 }, async ({ mock, cam }) => {
  await cam.connect();
  mock.pending = 1;
  const res = await cam.downloadPending();
  check(res.bytes.length === mock.photo.length, 'foto utuh walau dibaca potongan kecil');
});

await scenario('Foto hanya disimpan di kamera (Camera Only)', { cameraOnly: true }, async ({ cam, logs }) => {
  await cam.connect();
  await cam.shoot({ afMs: 20 });
  const ready = await cam.waitForImage({ timeout: 2000 });
  check(ready === false, 'menyerah setelah batas waktu, tidak macet');
  check(logs.some((l) => l.includes('EVENT 0xC206')), 'event 0xC206 (sudah memotret) diterima');
  check(logs.some((l) => l.startsWith('0xD215 = 0x0000')), 'nilai 0xD215 tercatat di log');
});

await scenario('Tujuan simpan Kamera saja diubah otomatis ke PC+Kamera', { cameraOnly: true }, async ({ mock, cam }) => {
  await cam.connect();
  const v = await cam.ensureSaveToHost();
  check(v === 0x11 && mock.saveDest === 0x11, 'tujuan simpan sekarang PC+Kamera');
  await cam.shoot({ afMs: 20 });
  check(await cam.waitForImage({ timeout: 5000 }), 'foto datang setelah tujuan simpan diubah');
  const res = await cam.downloadPending();
  check(res.bytes.length === mock.photo.length, 'foto terunduh');
});

await scenario('0xD215 berupa jumlah biasa (1, bukan 0x8001)', { pendingStyle: 'count' }, async ({ mock, cam }) => {
  await cam.connect();
  await cam.shoot({ afMs: 20 });
  check(await cam.waitForImage({ timeout: 5000 }), 'nilai 1 dikenali sebagai foto menunggu');
  const res = await cam.downloadPending();
  check(res.bytes.length === mock.photo.length, 'foto terunduh');
});

await scenario('Info foto kosong sesaat setelah jepret (perilaku ZV-E10)', { pendingStyle: 'count', emptyInfoTimes: 3 }, async ({ mock, cam, logs }) => {
  await cam.connect();
  await cam.shoot({ afMs: 20 });
  check(await cam.waitForImage({ timeout: 5000 }), 'foto terdeteksi');
  const res = await cam.downloadPending();
  check(res.bytes.length === mock.photo.length, 'foto tetap terunduh setelah info kosong 3x');
  check(logs.some((l) => l.includes('belum lengkap')), 'percobaan ulang tercatat di log');
});

console.log(failures ? `\n${failures} pemeriksaan GAGAL` : '\nSemua pemeriksaan lolos');
process.exit(failures ? 1 : 0);
