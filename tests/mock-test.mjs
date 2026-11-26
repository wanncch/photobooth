// Uji driver PTP/Sony dengan kamera tiruan (tanpa hardware).
import { PtpDevice, TimeoutError, OC, hex } from '../tes-kamera/ptp.js';
import { SonyCamera, SONY } from '../tes-kamera/sony.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok  ', msg);
  else {
    failures++;
    console.log('  GAGAL', msg);
  }
}

class W {
  constructor() { this.a = []; }
  u8(x) { this.a.push(x & 255); return this; }
  u16(x) { this.a.push(x & 255, (x >> 8) & 255); return this; }
  u32(x) { for (let i = 0; i < 4; i++) this.a.push((x >>> (8 * i)) & 255); return this; }
  u64(x) { return this.u32(x).u32(0); }
  str(s) {
    if (!s) return this.u8(0);
    this.u8(s.length + 1);
    for (const c of s) this.u16(c.charCodeAt(0));
    return this.u16(0);
  }
  arr16(xs) { this.u32(xs.length); xs.forEach((x) => this.u16(x)); return this; }
  bytes() { return new Uint8Array(this.a); }
}

function container(type, code, tid, payload = new Uint8Array(0), params = []) {
  const w = new W().u32(12 + params.length * 4 + payload.length).u16(type).u16(code).u32(tid);
  params.forEach((p) => w.u32(p));
  const head = w.bytes();
  const out = new Uint8Array(head.length + payload.length);
  out.set(head);
  out.set(payload, head.length);
  return out;
}

function fakeJpeg(size, seed = 7) {
  const b = new Uint8Array(size);
  for (let i = 0; i < size; i++) b[i] = (i * seed) & 0x7f; // tanpa 0xFF di tengah
  b[0] = 0xff; b[1] = 0xd8; b[size - 2] = 0xff; b[size - 1] = 0xd9;
  return b;
}

class MockCamera {
  constructor({ variant = 'v1', staleOnce = false, hangLiveViewOnce = false, maxIn = 16384, reportPending = true, cameraOnly = false, pendingStyle = 'flag', lockSaveDest = false, emptyInfoTimes = 0 } = {}) {
    Object.assign(this, { variant, staleOnce, hangLiveViewOnce, maxIn, reportPending, pendingStyle, lockSaveDest, emptyInfoTimes });
    this.saveDest = cameraOnly ? 0x10 : 0x11;
    this.opened = false;
    this.session = false;
    this.pending = 0;
    this.s2 = 0;
    this.inQueue = [];
    this.inWaiters = [];
    this.evQueue = [];
    this.evWaiters = [];
    this.pendingCmd = null;
    this.productName = 'ZV-E10';
    this.vendorId = 0x054c;
    this.photo = fakeJpeg(300 * 1024 + 7);
    this.configuration = null;
    this.ifaces = [{
      interfaceNumber: 0,
      claimed: false,
      alternates: [{
        alternateSetting: 0,
        interfaceClass: 6,
        endpoints: [
          { endpointNumber: 1, direction: 'in', type: 'bulk', packetSize: 512 },
          { endpointNumber: 2, direction: 'out', type: 'bulk', packetSize: 512 },
          { endpointNumber: 3, direction: 'in', type: 'interrupt', packetSize: 64 },
        ],
      }],
    }];
  }
  async open() { this.opened = true; }
  async selectConfiguration() { this.configuration = { interfaces: this.ifaces }; }
  async claimInterface() { this.ifaces[0].claimed = true; }
  async releaseInterface() { this.ifaces[0].claimed = false; }
  async selectAlternateInterface() {}
  async clearHalt() {}
  async reset() {}
  async close() {
    this.opened = false;
    this.inWaiters.splice(0).forEach((w) => w.rej(new Error('device closed')));
    this.evWaiters.splice(0).forEach((w) => w.rej(new Error('device closed')));
  }
  async controlTransferOut(setup) {
    if (setup.request === 0x66) {
      this.session = false;
      this.inQueue = [];
      this.pendingCmd = null;
    }
    return { status: 'ok' };
  }
  async controlTransferIn(setup) {
    if (setup.request === 0x67) return { status: 'ok', data: new DataView(new Uint8Array([4, 0, 0x01, 0x20]).buffer) };
    return { status: 'stall' };
  }
  pushIn(bytes) {
    this.inQueue.push({ b: bytes, o: 0 });
    if (bytes.length > 0 && bytes.length % 512 === 0) this.inQueue.push({ b: new Uint8Array(0), o: 0 });
    this.flushIn();
  }
  flushIn() {
    while (this.inWaiters.length && this.inQueue.length) {
      const w = this.inWaiters.shift();
      const item = this.inQueue[0];
      const n = Math.min(w.len, this.maxIn, item.b.length - item.o);
      const slice = item.b.slice(item.o, item.o + n);
      item.o += n;
      if (item.o >= item.b.length) this.inQueue.shift();
      w.res({ status: 'ok', data: new DataView(slice.buffer) });
    }
  }
  pushEvent(code, params) {
    const c = container(4, code, 0, new Uint8Array(0), params);
    const w = this.evWaiters.shift();
    if (w) w.res({ status: 'ok', data: new DataView(c.buffer) });
    else this.evQueue.push(c);
  }
  transferIn(ep, len) {
    return new Promise((res, rej) => {
      if (ep === 3) {
        const c = this.evQueue.shift();
        if (c) res({ status: 'ok', data: new DataView(c.buffer) });
        else this.evWaiters.push({ res, rej });
        return;
      }
      this.inWaiters.push({ res, rej, len });
      this.flushIn();
    });
  }
  async transferOut(ep, bytes) {
    if (bytes.length === 0) return { status: 'ok', bytesWritten: 0 };
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const type = v.getUint16(4, true), code = v.getUint16(6, true), tid = v.getUint32(8, true);
    const params = [];
    for (let i = 12; i + 4 <= bytes.length; i += 4) params.push(v.getUint32(i, true));
    if (type === 1) {
      if (code === OC.SonySetControlDeviceB || code === OC.SonySetControlDeviceA) {
        this.pendingCmd = { code, tid, params };
        return { status: 'ok', bytesWritten: bytes.length };
      }
      setTimeout(() => this.handle(code, tid, params, null), 2);
    } else if (type === 2 && this.pendingCmd) {
      const c = this.pendingCmd;
      this.pendingCmd = null;
      setTimeout(() => this.handle(c.code, c.tid, c.params, bytes.subarray(12)), 2);
    }
    return { status: 'ok', bytesWritten: bytes.length };
  }
  ok(code, tid) { this.pushIn(container(3, 0x2001, tid)); }
  resp(rc, tid) { this.pushIn(container(3, rc, tid)); }
  data(code, tid, payload) { this.pushIn(container(2, code, tid, payload)); }
  props() {
    const w = new W().u64(5);
    // 0xD222: tujuan simpan, u8 enum
    w.u16(0xd222).u16(2).u8(1).u8(1).u8(0x11).u8(this.saveDest).u8(2).u16(3).u8(0x01).u8(0x11).u8(0x10);
    if (this.variant === 'v2') w.u16(3).u8(0x01).u8(0x11).u8(0x10);
    // 0x5007 aperture: u16 enum
    w.u16(0x5007).u16(4).u8(1).u8(1).u16(280).u16(400).u8(2).u16(3).u16(280).u16(400).u16(560);
    if (this.variant === 'v2') w.u16(2).u16(280).u16(400);
    // 0xD20D: string, tanpa form
    w.u16(0xd20d).u16(0xffff).u8(0).u8(1).str('').str('ZV').u8(0);
    // 0xD215: object in memory
    if (this.reportPending) w.u16(0xd215).u16(4).u8(0).u8(1).u16(0).u16(this.pending ? (this.pendingStyle === 'count' ? this.pending : 0x8000 + this.pending) : 0).u8(0);
    else w.u16(0xd216).u16(4).u8(0).u8(1).u16(0).u16(0).u8(0);
    // 0x500E: range i32
    w.u16(0x500e).u16(5).u8(1).u8(1).u32(0).u32(5).u8(1).u32(0).u32(10).u32(1);
    return w.bytes();
  }
  handle(code, tid, params, dataOut) {
    switch (code) {
      case OC.GetDeviceInfo: {
        const w = new W().u16(100).u32(0x11).u16(100).str('').u16(0)
          .arr16([0x1001, 0x1002, 0x1003, 0x1008, 0x1009, 0x9201, 0x9202, 0x9207, 0x9209])
          .arr16([0xc201, 0xc202, 0xc203]).arr16([]).arr16([]).arr16([0x3801])
          .str('Sony Corporation').str('ZV-E10').str('2.00').str('0123456789');
        this.data(code, tid, w.bytes());
        return this.ok(code, tid);
      }
      case OC.OpenSession:
        if (this.session) return this.resp(0x201e, tid);
        this.session = true;
        return this.ok(code, tid);
      case OC.CloseSession:
        this.session = false;
        return this.ok(code, tid);
      case OC.SonySDIOConnect:
        this.data(code, tid, new Uint8Array(8));
        return this.ok(code, tid);
      case OC.SonyGetExtDeviceInfo:
        if (params[0] !== 0xc8) return this.resp(0x2002, tid);
        this.data(code, tid, new W().u16(0xc8).arr16([0xd215]).arr16([0xd2c1, 0xd2c2]).bytes());
        return this.ok(code, tid);
      case OC.SonyGetAllDevicePropData:
        this.data(code, tid, this.props());
        return this.ok(code, tid);
      case OC.SonySetControlDeviceA: {
        if (params[0] === 0xd222 && !this.lockSaveDest) this.saveDest = dataOut[0];
        return this.ok(code, tid);
      }
      case OC.SonySetControlDeviceB: {
        const val = new DataView(dataOut.buffer, dataOut.byteOffset, 2).getUint16(0, true);
        if (params[0] === SONY.FULL_PRESS && val === 2) this.s2 = 2;
        if (params[0] === SONY.FULL_PRESS && val === 1 && this.s2 === 2) {
          this.s2 = 1;
          setTimeout(() => this.pushEvent(0xc206, [0]), 80);
          if (this.saveDest & 0x01) {
            setTimeout(() => {
              this.pending++;
              this.pushEvent(0xc201, [SONY.CAPTURE_HANDLE]);
            }, 300);
          }
        }
        return this.ok(code, tid);
      }
      case OC.GetObjectInfo:
        if (params[0] !== SONY.CAPTURE_HANDLE || !this.pending) return this.resp(0x2009, tid);
        if (this.emptyInfoTimes > 0) {
          this.emptyInfoTimes--;
          this.data(code, tid, new Uint8Array(0)); // seperti ZV-E10: OK tapi info masih kosong
          return this.ok(code, tid);
        }
        if (this.staleOnce) {
          this.staleOnce = false;
          this.pushIn(new Uint8Array([1, 2, 3, 4, 5])); // sampah pendek
          this.pushIn(container(3, 0x2001, 999)); // respons dengan tid salah
        }
        {
          const w = new W().u32(0x10001).u16(0x3801).u16(0).u32(this.photo.length).u16(0).u32(0).u32(0).u32(0)
            .u32(6000).u32(4000).u32(24).u32(0).u16(0).u32(0).u32(0).str('DSC00001.JPG');
          this.data(code, tid, w.bytes());
        }
        return this.ok(code, tid);
      case OC.GetObject:
        if (params[0] === SONY.LIVEVIEW_HANDLE) {
          if (this.hangLiveViewOnce) {
            this.hangLiveViewOnce = false;
            return; // diam saja: tidak ada balasan
          }
          const jpg = fakeJpeg(40000, 3);
          const off = 136;
          const buf = new Uint8Array(off + jpg.length + 50);
          const v = new DataView(buf.buffer);
          v.setUint32(0, off, true);
          v.setUint32(4, jpg.length, true);
          buf.set(jpg, off);
          this.data(code, tid, buf);
          return this.ok(code, tid);
        }
        if (params[0] === SONY.CAPTURE_HANDLE && this.pending) {
          this.pending--;
          this.data(code, tid, this.photo);
          return this.ok(code, tid);
        }
        return this.resp(0x2009, tid);
      default:
        return this.resp(0x2005, tid);
    }
  }
}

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
