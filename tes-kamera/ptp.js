// ptp.js — PTP (Picture Transfer Protocol) lewat WebUSB, tanpa library tambahan.
// Dipakai untuk mengontrol kamera mirrorless (Sony mode PC Remote) langsung dari browser.

export const OC = {
  GetDeviceInfo: 0x1001,
  OpenSession: 0x1002,
  CloseSession: 0x1003,
  GetObjectInfo: 0x1008,
  GetObject: 0x1009,
  SonySDIOConnect: 0x9201,
  SonyGetExtDeviceInfo: 0x9202,
  SonySetControlDeviceA: 0x9205,
  SonySetControlDeviceB: 0x9207,
  SonyGetAllDevicePropData: 0x9209,
};

export const RC = {
  OK: 0x2001,
  GeneralError: 0x2002,
  SessionNotOpen: 0x2003,
  InvalidTransactionID: 0x2004,
  OperationNotSupported: 0x2005,
  InvalidObjectHandle: 0x2009,
  AccessDenied: 0x200F,
  DeviceBusy: 0x2019,
  SessionAlreadyOpen: 0x201E,
};

const RC_NAME = Object.fromEntries(Object.entries(RC).map(([k, v]) => [v, k]));

export const CT = { COMMAND: 1, DATA: 2, RESPONSE: 3, EVENT: 4 };

// Sebagian HP/tablet Android menolak pembacaan bulk di atas 16 KB.
export const DEFAULT_CHUNK = 16384;

export const hex = (n, w = 4) => '0x' + (n >>> 0).toString(16).toUpperCase().padStart(w, '0');
export const rcName = (c) => (c == null ? '?' : RC_NAME[c] || hex(c));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class TimeoutError extends Error {
  constructor(msg) {
    super(msg);
    this.name = 'TimeoutError';
  }
}

export function withTimeout(promise, ms, what) {
  let t;
  const timer = new Promise((_, rej) => {
    t = setTimeout(() => rej(new TimeoutError(`${what}: tidak ada balasan dalam ${ms} ms`)), ms);
  });
  return Promise.race([promise, timer]).finally(() => clearTimeout(t));
}

// Pembaca data biner little-endian dengan cek batas.
export class Reader {
  constructor(bytes) {
    this.b = bytes;
    this.v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.o = 0;
  }
  get left() {
    return this.b.length - this.o;
  }
  need(n) {
    if (this.o + n > this.b.length) throw new RangeError(`data terpotong di offset ${this.o} (+${n})`);
  }
  u8() { this.need(1); return this.v.getUint8(this.o++); }
  i8() { this.need(1); return this.v.getInt8(this.o++); }
  u16() { this.need(2); const x = this.v.getUint16(this.o, true); this.o += 2; return x; }
  i16() { this.need(2); const x = this.v.getInt16(this.o, true); this.o += 2; return x; }
  u32() { this.need(4); const x = this.v.getUint32(this.o, true); this.o += 4; return x; }
  i32() { this.need(4); const x = this.v.getInt32(this.o, true); this.o += 4; return x; }
  u64() { const lo = this.u32(); const hi = this.u32(); return hi * 0x100000000 + lo; }
  skip(n) { this.need(n); this.o += n; }
  str() {
    const n = this.u8();
    if (n === 0) return '';
    this.need(n * 2);
    let s = '';
    for (let i = 0; i < n; i++) {
      const c = this.v.getUint16(this.o + i * 2, true);
      if (c !== 0) s += String.fromCharCode(c);
    }
    this.o += n * 2;
    return s;
  }
  arr16() {
    const n = this.u32();
    if (n > 100000) throw new RangeError('array terlalu panjang');
    const a = [];
    for (let i = 0; i < n; i++) a.push(this.u16());
    return a;
  }
  // Nilai menurut kode tipe data PTP.
  value(type) {
    switch (type) {
      case 0x0001: return this.i8();
      case 0x0002: return this.u8();
      case 0x0003: return this.i16();
      case 0x0004: return this.u16();
      case 0x0005: return this.i32();
      case 0x0006: return this.u32();
      case 0x0007:
      case 0x0008: return this.u64();
      case 0x0009:
      case 0x000A: this.skip(16); return 0;
      case 0xFFFF: return this.str();
      default:
        if (type & 0x4000) {
          const n = this.u32();
          if (n > 100000) throw new RangeError('array terlalu panjang');
          const a = [];
          for (let i = 0; i < n; i++) a.push(this.value(type & 0x3FFF));
          return a;
        }
        throw new RangeError(`tipe data tidak dikenal ${hex(type)}`);
    }
  }
}

export function parseDeviceInfo(bytes) {
  const r = new Reader(bytes);
  const info = {};
  info.standardVersion = r.u16();
  info.vendorExtId = r.u32();
  info.vendorExtVersion = r.u16();
  info.vendorExtDesc = r.str();
  info.functionalMode = r.u16();
  info.operations = r.arr16();
  info.events = r.arr16();
  info.deviceProps = r.arr16();
  info.captureFormats = r.arr16();
  info.imageFormats = r.arr16();
  info.manufacturer = r.str();
  info.model = r.str();
  info.deviceVersion = r.str();
  info.serial = r.str();
  return info;
}

export function parseObjectInfo(bytes) {
  const r = new Reader(bytes);
  const o = {};
  o.storageId = r.u32();
  o.format = r.u16();
  o.protection = r.u16();
  o.size = r.u32();
  o.thumbFormat = r.u16();
  o.thumbSize = r.u32();
  o.thumbW = r.u32();
  o.thumbH = r.u32();
  o.width = r.u32();
  o.height = r.u32();
  o.bitDepth = r.u32();
  o.parent = r.u32();
  o.assocType = r.u16();
  o.assocDesc = r.u32();
  o.sequence = r.u32();
  o.filename = r.str();
  return o;
}

export class PtpDevice {
  constructor(usb, { log = () => {}, chunk = DEFAULT_CHUNK } = {}) {
    this.usb = usb;
    this.log = log;
    this.chunk = chunk;
    this.tid = 0;
    this.queue = Promise.resolve();
    this.inflight = null; // pembacaan bulk IN yang belum diambil (tidak bisa dibatalkan di WebUSB)
    this.closed = false;
    this.onEvent = null;
    this.eventLoopRunning = false;
  }

  async open() {
    const d = this.usb;
    if (!d.opened) await d.open();
    if (!d.configuration) await d.selectConfiguration(1);
    let found = null;
    for (const iface of d.configuration.interfaces) {
      for (const alt of iface.alternates) {
        if (alt.interfaceClass === 6) {
          found = { iface, alt };
          break;
        }
      }
      if (found) break;
    }
    if (!found) {
      throw new Error('Kamera tidak membuka mode kontrol (PTP). Pastikan PC Remote = On dan metode sambung = USB.');
    }
    this.ifaceNum = found.iface.interfaceNumber;
    if (!found.iface.claimed) await d.claimInterface(this.ifaceNum);
    if (found.alt.alternateSetting) await d.selectAlternateInterface(this.ifaceNum, found.alt.alternateSetting);
    for (const ep of found.alt.endpoints) {
      if (ep.type === 'bulk' && ep.direction === 'in') this.epIn = ep.endpointNumber;
      else if (ep.type === 'bulk' && ep.direction === 'out') {
        this.epOut = ep.endpointNumber;
        this.packetOut = ep.packetSize || 512;
      } else if (ep.type === 'interrupt' && ep.direction === 'in') this.epInt = ep.endpointNumber;
    }
    if (this.epIn == null || this.epOut == null) throw new Error('Endpoint USB kamera tidak lengkap');
    this.closed = false;
    this.log(`USB siap: interface ${this.ifaceNum}, IN ${this.epIn}, OUT ${this.epOut}, event ${this.epInt ?? '-'}`);
  }

  // PTP class request 0x66: membatalkan transaksi yang menggantung dan menutup sesi di kamera.
  async classReset() {
    try {
      await withTimeout(
        this.usb.controlTransferOut({ requestType: 'class', recipient: 'interface', request: 0x66, value: 0, index: this.ifaceNum }),
        2000,
        'Device Reset',
      );
      this.log('PTP Device Reset terkirim');
    } catch (e) {
      this.log('PTP Device Reset gagal: ' + e.message);
    }
    for (const [dir, ep] of [['in', this.epIn], ['out', this.epOut]]) {
      try {
        await this.usb.clearHalt(dir, ep);
      } catch {
        /* abaikan */
      }
    }
    this.tid = 0;
  }

  // PTP class request 0x67: status kamera (0x2001 = siap, 0x2019 = sibuk).
  async deviceStatus() {
    try {
      const r = await withTimeout(
        this.usb.controlTransferIn({ requestType: 'class', recipient: 'interface', request: 0x67, value: 0, index: this.ifaceNum }, 64),
        2000,
        'Get Device Status',
      );
      if (r.status === 'ok' && r.data && r.data.byteLength >= 4) return r.data.getUint16(2, true);
    } catch (e) {
      this.log('Get Device Status gagal: ' + e.message);
    }
    return null;
  }

  // Semua transaksi diantrekan: kamera hanya bisa melayani satu perintah pada satu waktu.
  transaction(op, params = [], opts = {}) {
    const run = () => this._transaction(op, params, opts);
    const p = this.queue.then(run, run);
    this.queue = p.then(() => {}, () => {});
    return p;
  }

  async _transaction(op, params, { dataOut = null, timeout = 5000, onProgress = null } = {}) {
    if (this.closed) throw new Error('Koneksi kamera sudah ditutup');
    let tid;
    if (op === OC.OpenSession) {
      tid = 0;
      this.tid = 0;
    } else {
      tid = ++this.tid;
    }
    const cmd = new Uint8Array(12 + 4 * params.length);
    const v = new DataView(cmd.buffer);
    v.setUint32(0, cmd.length, true);
    v.setUint16(4, CT.COMMAND, true);
    v.setUint16(6, op, true);
    v.setUint32(8, tid, true);
    params.forEach((p, i) => v.setUint32(12 + 4 * i, p >>> 0, true));
    await this._out(cmd, timeout);

    if (dataOut) {
      const body = dataOut instanceof Uint8Array ? dataOut : new Uint8Array(dataOut);
      const pkt = new Uint8Array(12 + body.length);
      const dv = new DataView(pkt.buffer);
      dv.setUint32(0, pkt.length, true);
      dv.setUint16(4, CT.DATA, true);
      dv.setUint16(6, op, true);
      dv.setUint32(8, tid, true);
      pkt.set(body, 12);
      await this._out(pkt, timeout);
      if (pkt.length % this.packetOut === 0) await this._out(new Uint8Array(0), timeout);
    }

    let data = null;
    for (;;) {
      const c = await this._readContainer(timeout, onProgress);
      if (c.type === CT.EVENT) {
        if (this.onEvent) this.onEvent({ code: c.code, params: paramsOf(c.payload) });
        continue;
      }
      if (c.tid !== tid) {
        this.log(`membuang paket lama (tid ${c.tid}, seharusnya ${tid})`);
        continue;
      }
      if (c.type === CT.DATA) {
        data = c.payload;
        continue;
      }
      return { code: c.code, ok: c.code === RC.OK, params: paramsOf(c.payload), data };
    }
  }

  async _out(bytes, timeout) {
    const r = await withTimeout(this.usb.transferOut(this.epOut, bytes), timeout, 'Kirim perintah');
    if (r.status === 'stall') {
      await this.usb.clearHalt('out', this.epOut).catch(() => {});
      throw new Error('Kamera menolak perintah (stall)');
    }
  }

  // Pembacaan WebUSB tidak bisa dibatalkan. Kalau waktu habis, pembacaan yang sama
  // dipakai lagi oleh pemanggil berikutnya supaya tidak ada data yang hilang.
  _in(timeout) {
    if (!this.inflight) this.inflight = this.usb.transferIn(this.epIn, this.chunk);
    const p = this.inflight;
    return withTimeout(p, timeout, 'Baca data kamera').then(
      (r) => {
        if (this.inflight === p) this.inflight = null;
        if (r.status === 'stall') {
          this.usb.clearHalt('in', this.epIn).catch(() => {});
          throw new Error('Kamera menghentikan pengiriman (stall)');
        }
        if (r.status === 'babble') throw new Error('Data USB berlebih (babble)');
        const d = r.data;
        return d ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(0);
      },
      (e) => {
        if (!(e instanceof TimeoutError) && this.inflight === p) this.inflight = null;
        throw e;
      },
    );
  }

  async _readContainer(timeout, onProgress) {
    for (;;) {
      const first = await this._in(timeout);
      if (first.length === 0) continue; // paket kosong penutup (ZLP)
      if (first.length < 12) {
        this.log(`membuang ${first.length} byte nyasar`);
        continue;
      }
      const hv = new DataView(first.buffer, first.byteOffset, first.byteLength);
      const len = hv.getUint32(0, true);
      const type = hv.getUint16(4, true);
      const code = hv.getUint16(6, true);
      const tid = hv.getUint32(8, true);
      if (len < 12 || len > 256 * 1024 * 1024 || type < CT.DATA || type > CT.EVENT) {
        this.log(`membuang ${first.length} byte yang tidak dikenali`);
        continue;
      }
      const out = new Uint8Array(len);
      let got = Math.min(first.length, len);
      out.set(first.subarray(0, got), 0);
      while (got < len) {
        const more = await this._in(timeout);
        const n = Math.min(more.length, len - got);
        out.set(more.subarray(0, n), got);
        got += n;
        if (onProgress && type === CT.DATA) onProgress(got - 12, len - 12);
      }
      return { len, type, code, tid, payload: out.subarray(12) };
    }
  }

  // Event kamera (mis. 0xC201 "ada foto baru") lewat endpoint interrupt.
  startEvents() {
    if (this.epInt == null || this.eventLoopRunning) return;
    this.eventLoopRunning = true;
    const loop = async () => {
      while (!this.closed) {
        try {
          const r = await this.usb.transferIn(this.epInt, 64);
          if (r.status !== 'ok' || !r.data || r.data.byteLength < 12) continue;
          const d = r.data;
          const bytes = new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
          const ev = { code: d.getUint16(6, true), params: paramsOf(bytes.subarray(12)) };
          if (this.onEvent) this.onEvent(ev);
        } catch (e) {
          if (!this.closed) this.log('pemantau event berhenti: ' + e.message);
          break;
        }
      }
      this.eventLoopRunning = false;
    };
    loop();
  }

  async close() {
    if (this.closed) return;
    try {
      await withTimeout(this.transaction(OC.CloseSession, [], { timeout: 1500 }), 2000, 'Tutup sesi');
    } catch {
      /* abaikan */
    }
    this.closed = true;
    try {
      await this.usb.releaseInterface(this.ifaceNum);
    } catch {
      /* abaikan */
    }
    try {
      await this.usb.close();
    } catch {
      /* abaikan */
    }
  }
}

function paramsOf(payload) {
  const out = [];
  const v = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  for (let i = 0; i + 4 <= payload.byteLength; i += 4) out.push(v.getUint32(i, true));
  return out;
}
