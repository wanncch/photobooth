// sony.js — perintah khusus kamera Sony (mode PC Remote) di atas PTP.
// Urutan dan kode mengikuti protokol yang dipakai libgphoto2 dan aplikasi tether lain.

import { OC, RC, Reader, hex, rcName, sleep, parseDeviceInfo, parseObjectInfo } from './ptp.js';

export const SONY = {
  VENDOR_ID: 0x054c,
  HALF_PRESS: 0xd2c1, // S1: fokus
  FULL_PRESS: 0xd2c2, // S2: jepret
  OBJECT_IN_MEMORY: 0xd215, // jumlah foto menunggu di buffer (ZV-E10: 1; kamera lain: 0x8001)
  SAVE_DEST: 0xd222, // tujuan simpan foto: 0x01 PC saja, 0x11 PC+kamera, 0x10 kamera saja
  CAPTURE_HANDLE: 0xffffc001,
  LIVEVIEW_HANDLE: 0xffffc002,
  EV_OBJECT_ADDED: 0xc201,
  EV_OBJECT_REMOVED: 0xc202,
  EV_PROPERTY_CHANGED: 0xc203,
  EV_CAPTURED: 0xc206, // SDIE_CapturedEvent: kamera melapor sudah memotret
};

export const SAVE_DEST_NAME = { 0x01: 'PC saja', 0x11: 'PC+Kamera', 0x10: 'Kamera saja' };

// 0x8001 dan 1 sama-sama berarti "ada 1 foto menunggu"; 0 dan 0x8000 berarti kosong.
export const isPending = (v) => typeof v === 'number' && (v & 0x7fff) > 0;

// Data properti 0x9209: u64 jumlah, lalu per properti:
// kode u16, tipe u16, getSet u8, isEnabled u8, nilai default, nilai sekarang, form u8 (+ isi form).
// Varian 'v2' dipakai kamera Sony yang lebih baru: daftar pilihan (enum) muncul dua kali.
export function parseSonyProps(bytes, variant = 'v1') {
  const r = new Reader(bytes);
  const count = r.u64();
  if (count > 4000) throw new RangeError('jumlah properti tidak wajar: ' + count);
  const map = new Map();
  for (let i = 0; i < count; i++) {
    const code = r.u16();
    const type = r.u16();
    const getSet = r.u8();
    const enabled = r.u8();
    r.value(type); // default
    const value = r.value(type);
    const form = r.u8();
    let options = null;
    let range = null;
    if (form === 1) {
      range = { min: r.value(type), max: r.value(type), step: r.value(type) };
    } else if (form === 2) {
      const n = r.u16();
      const all = [];
      for (let k = 0; k < n; k++) all.push(r.value(type));
      options = all;
      if (variant === 'v2') {
        // daftar kedua = nilai yang boleh dipasang saat ini
        const n2 = r.u16();
        const settable = [];
        for (let k = 0; k < n2; k++) settable.push(r.value(type));
        if (settable.length) options = settable;
      }
    } else if (form !== 0) {
      throw new RangeError(`form ${form} tidak dikenal pada ${hex(code)}`);
    }
    map.set(code, { code, type, getSet, enabled, value, options, range });
  }
  return { map, leftover: r.left };
}

// Ambil JPEG dari data live view (0xFFFFC002).
export function extractLiveViewJpeg(b) {
  if (b.length >= 8) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const off = v.getUint32(0, true);
    const size = v.getUint32(4, true);
    if (off + size <= b.length && size > 4 && b[off] === 0xff && b[off + 1] === 0xd8) {
      return b.subarray(off, off + size);
    }
  }
  let s = -1;
  for (let i = 0; i + 1 < b.length; i++) {
    if (b[i] === 0xff && b[i + 1] === 0xd8) {
      s = i;
      break;
    }
  }
  if (s < 0) return null;
  let e = b.length;
  for (let i = b.length - 2; i > s; i--) {
    if (b[i] === 0xff && b[i + 1] === 0xd9) {
      e = i + 2;
      break;
    }
  }
  return b.subarray(s, e);
}

export class SonyCamera {
  constructor(ptp, log = () => {}) {
    this.ptp = ptp;
    this.log = log;
    this.info = null;
    this.propVariant = null;
    this.noPendingProp = false;
  }

  async connect() {
    const { ptp, log } = this;
    await ptp.open();

    const st = await ptp.deviceStatus();
    log('Status awal kamera: ' + rcName(st));
    if (st !== RC.OK) {
      await ptp.classReset();
      await sleep(500);
    }

    let r = await ptp.transaction(OC.GetDeviceInfo, [], { timeout: 6000 });
    if (!r.ok || !r.data) throw new Error('Kamera tidak menjawab info perangkat: ' + rcName(r.code));
    this.info = parseDeviceInfo(r.data);
    log(`Kamera: ${this.info.manufacturer} ${this.info.model} (firmware ${this.info.deviceVersion})`);
    if (!this.info.operations.includes(OC.SonySDIOConnect)) {
      log('PERINGATAN: perintah PC Remote Sony tidak tersedia. Cek MENU → Jaringan → Fungsi PC Remote → PC Remote = On.');
    }

    r = await ptp.transaction(OC.OpenSession, [1], { timeout: 6000 });
    if (r.code === RC.SessionAlreadyOpen) {
      log('Sesi lama masih terbuka, ditutup dulu');
      await ptp.transaction(OC.CloseSession, [], { timeout: 4000 }).catch(() => {});
      r = await ptp.transaction(OC.OpenSession, [1], { timeout: 6000 });
    }
    if (!r.ok) throw new Error('Gagal membuka sesi: ' + rcName(r.code));
    log('Sesi terbuka');

    await this.sdio(1);
    await this.sdio(2);
    r = await ptp.transaction(OC.SonyGetExtDeviceInfo, [0xc8], { timeout: 6000 });
    if (!r.ok) {
      log('0x9202 (0xC8) ditolak: ' + rcName(r.code) + ', coba 0x12C');
      r = await ptp.transaction(OC.SonyGetExtDeviceInfo, [0x12c], { timeout: 6000 });
    }
    log('Info ekstensi Sony: ' + rcName(r.code));
    await this.sdio(3);

    ptp.startEvents();

    try {
      const pending = await this.pendingCount();
      log('Properti terbaca. Foto menunggu: ' + (pending == null ? 'tidak diketahui' : hex(pending)));
    } catch (e) {
      log('Belum bisa membaca properti: ' + e.message);
    }
  }

  async sdio(phase) {
    const r = await this.ptp.transaction(OC.SonySDIOConnect, [phase, 0, 0], { timeout: 6000 });
    this.log(`Handshake Sony tahap ${phase}: ${rcName(r.code)}`);
    if (!r.ok) throw new Error(`Handshake Sony tahap ${phase} ditolak (${rcName(r.code)}). Cek PC Remote = On.`);
    await sleep(phase === 3 ? 300 : 100);
  }

  async readProps() {
    const r = await this.ptp.transaction(OC.SonyGetAllDevicePropData, [], { timeout: 8000 });
    if (!r.ok || !r.data) throw new Error('Baca properti gagal: ' + rcName(r.code));
    const variants = this.propVariant ? [this.propVariant] : ['v1', 'v2'];
    let lenient = null;
    for (const v of variants) {
      try {
        const res = parseSonyProps(r.data, v);
        if (res.leftover === 0 || this.propVariant) {
          if (!this.propVariant) this.log('Format properti Sony: ' + v);
          this.propVariant = v;
          return res.map;
        }
        lenient = lenient || res;
      } catch {
        /* coba varian berikutnya */
      }
    }
    if (lenient) return lenient.map;
    throw new Error('Format properti Sony tidak dikenali');
  }

  // Jumlah foto menunggu (nilai 0xD215). null jika kamera tidak melaporkannya.
  async pendingCount() {
    if (this.noPendingProp) return null;
    const m = await this.readProps();
    const p = m.get(SONY.OBJECT_IN_MEMORY);
    if (!p) {
      this.noPendingProp = true;
      this.log('Kamera tidak melaporkan 0xD215, pakai cara cadangan');
      return null;
    }
    return p.value;
  }

  async press(code, value) {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setUint16(0, value, true);
    const r = await this.ptp.transaction(OC.SonySetControlDeviceB, [code], { dataOut: b, timeout: 5000 });
    const name = code === SONY.HALF_PRESS ? 'setengah tekan' : code === SONY.FULL_PRESS ? 'tekan penuh' : hex(code);
    this.log(`Rana ${name} ${value === 2 ? 'ditekan' : 'dilepas'}: ${rcName(r.code)}`);
    return r;
  }

  // Ubah setelan kamera (SetControlDeviceA). Ukuran nilai mengikuti tipe data properti.
  async setProp(code, value, type) {
    const size = type === 1 || type === 2 ? 1 : type === 3 || type === 4 ? 2 : 4;
    const b = new Uint8Array(size);
    const v = new DataView(b.buffer);
    if (size === 1) v.setUint8(0, value);
    else if (size === 2) v.setUint16(0, value, true);
    else v.setUint32(0, value, true);
    const r = await this.ptp.transaction(OC.SonySetControlDeviceA, [code], { dataOut: b, timeout: 5000 });
    this.log(`Ubah ${hex(code)} ke ${hex(value, 2)}: ${rcName(r.code)}`);
    return r;
  }

  // Geser setelan satu langkah (SetControlDeviceB, 1 byte: 0x01 naik, 0xFF turun).
  async stepProp(code, up) {
    const b = new Uint8Array([up ? 0x01 : 0xff]);
    const r = await this.ptp.transaction(OC.SonySetControlDeviceB, [code], { dataOut: b, timeout: 5000 });
    this.log(`Geser ${hex(code)} ${up ? '+1' : '-1'}: ${rcName(r.code)}`);
    return r;
  }

  async getSaveDest() {
    const p = (await this.readProps()).get(SONY.SAVE_DEST);
    return p || null;
  }

  // Pastikan foto dikirim ke tablet (PC+Kamera). Mengembalikan nilai akhir 0xD222.
  async ensureSaveToHost() {
    const p = await this.getSaveDest();
    if (!p) {
      this.log('Kamera tidak melaporkan tujuan simpan (0xD222)');
      return null;
    }
    this.log(`Tujuan simpan foto (0xD222): ${SAVE_DEST_NAME[p.value] || hex(p.value, 2)}`);
    if (p.value & 0x01) return p.value;
    await this.setProp(SONY.SAVE_DEST, 0x11, p.type);
    await sleep(300);
    const after = await this.getSaveDest();
    const v = after ? after.value : null;
    this.log(`Tujuan simpan sekarang: ${v == null ? '?' : SAVE_DEST_NAME[v] || hex(v, 2)}`);
    return v;
  }

  // Semua properti kamera (untuk diagnosis).
  async dumpProps() {
    const m = await this.readProps();
    return [...m.values()].sort((a, b) => a.code - b.code);
  }

  // Setengah tekan (fokus), tekan penuh (jepret), lalu lepas. Sama seperti jari di tombol rana.
  async shoot({ afMs = 500 } = {}) {
    await this.press(SONY.HALF_PRESS, 2);
    await sleep(afMs);
    await this.press(SONY.FULL_PRESS, 2);
    await sleep(150);
    await this.press(SONY.FULL_PRESS, 1);
    await this.press(SONY.HALF_PRESS, 1);
  }

  async hasPendingFallback() {
    const r = await this.ptp.transaction(OC.GetObjectInfo, [SONY.CAPTURE_HANDLE], { timeout: 8000 });
    if (!r.ok || !r.data) {
      if (r.code !== this._lastFallbackCode) this.log('GetObjectInfo(0xFFFFC001): ' + rcName(r.code));
      this._lastFallbackCode = r.code;
      return false;
    }
    try {
      const info = parseObjectInfo(r.data);
      this.log(`GetObjectInfo(0xFFFFC001): ${info.filename || '-'} · ${info.size} byte`);
      return info.size > 0;
    } catch {
      return false;
    }
  }

  // Tunggu sampai foto siap di buffer kamera, dengan batas waktu (tidak pernah menunggu selamanya).
  // Nilai 0xD215 dan hasil cara cadangan dicatat supaya penyebab kegagalan terlihat di log.
  async waitForImage({ timeout = 15000, wake = null, sawEvent = () => false } = {}) {
    const t0 = performance.now();
    let last;
    let n = 0;
    while (performance.now() - t0 < timeout) {
      n++;
      const v = await this.pendingCount().catch((e) => {
        this.log('Cek foto (0x9209) gagal: ' + e.message);
        return undefined;
      });
      if (v !== last) {
        this.log(`0xD215 = ${v == null ? String(v) : hex(v)} (${Math.round(performance.now() - t0)} ms)`);
        last = v;
      }
      if (isPending(v)) return true;
      // Cara cadangan: kalau 0xD215 tidak bisa dipercaya, atau kamera sudah mengirim event foto baru.
      if (v == null || (sawEvent() && n % 3 === 0) || n % 8 === 0) {
        if (await this.hasPendingFallback()) {
          this.log('Foto ditemukan lewat GetObjectInfo (cara cadangan)');
          return true;
        }
      }
      await (wake ? Promise.race([sleep(400), wake()]) : sleep(400));
    }
    return false;
  }

  // ZV-E10: tepat setelah 0xD215 berubah, info foto kadang masih kosong. Coba ulang sebentar.
  async downloadPending({ onProgress, retries = 15 } = {}) {
    let info = null;
    let lastCode = null;
    for (let i = 0; i <= retries && !info; i++) {
      if (i) await sleep(150);
      const r = await this.ptp.transaction(OC.GetObjectInfo, [SONY.CAPTURE_HANDLE], { timeout: 20000 });
      lastCode = r.code;
      if (r.ok && r.data && r.data.length >= 52) {
        try {
          const oi = parseObjectInfo(r.data);
          if (oi.size > 0) info = oi;
        } catch {
          /* belum lengkap, coba lagi */
        }
      }
      if (!info && i === 0) this.log(`Info foto belum lengkap (${rcName(r.code)}, ${r.data ? r.data.length : 0} byte), menunggu sebentar…`);
    }
    if (!info) throw new Error('Info foto tidak kunjung siap (' + rcName(lastCode) + ')');
    const t0 = performance.now();
    let r = await this.ptp.transaction(OC.GetObject, [SONY.CAPTURE_HANDLE], { timeout: 20000, onProgress });
    if (!r.ok || !r.data || r.data.length === 0) {
      this.log('Unduh pertama gagal (' + rcName(r.code) + '), coba sekali lagi');
      await sleep(300);
      r = await this.ptp.transaction(OC.GetObject, [SONY.CAPTURE_HANDLE], { timeout: 20000, onProgress });
    }
    if (!r.ok || !r.data || r.data.length === 0) throw new Error('Unduh foto gagal: ' + rcName(r.code));
    return { info, bytes: r.data, ms: performance.now() - t0 };
  }

  async liveViewFrame() {
    const r = await this.ptp.transaction(OC.GetObject, [SONY.LIVEVIEW_HANDLE], { timeout: 6000 });
    if (!r.ok || !r.data) return { code: r.code, jpeg: null };
    return { code: r.code, jpeg: extractLiveViewJpeg(r.data) };
  }
}
