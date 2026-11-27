// camera-settings.js — setelan kamera Sony yang bisa diatur dari panel admin.
// Kode properti mengikuti protokol PTP Sony (PC Remote). Nilai mentah ditampilkan
// dalam bentuk yang mudah dibaca, dan diurutkan supaya tombol −/+ terasa wajar.

const hex = (v) => '0x' + (Number(v) >>> 0).toString(16).toUpperCase();
const int16 = (v) => (v > 0x7fff ? v - 0x10000 : v);

const MODE = { 1: 'M · Manual', 2: 'P · Program', 3: 'A · Prioritas aperture', 4: 'S · Prioritas shutter', 0x8000: 'Auto', 0x8001: 'Auto cerdas', 0x8015: 'Video' };
const WB = { 2: 'Auto', 4: 'Siang', 0x8011: 'Teduh', 0x8010: 'Mendung', 6: 'Lampu', 0x8001: 'Neon hangat', 0x8002: 'Neon putih', 0x8003: 'Neon siang', 0x8004: 'Neon terang', 7: 'Flash', 0x8012: 'Suhu warna', 0x8020: 'Custom', 0x8021: 'Custom 1', 0x8022: 'Custom 2', 0x8023: 'Custom 3', 0x8030: 'Bawah air' };
const FOCUS = { 1: 'MF', 2: 'AF-S', 0x8004: 'AF-C', 0x8005: 'AF-A', 0x8006: 'DMF' };
const SIZE = { 1: 'L', 2: 'M', 3: 'S' };

function shutterSeconds(v) {
  if (!v) return Infinity; // BULB
  const hi = v >>> 16, lo = v & 0xffff;
  return lo ? hi / lo : Infinity;
}
function fmtShutter(v) {
  if (!v) return 'BULB';
  const hi = v >>> 16, lo = v & 0xffff;
  if (!lo) return hex(v);
  if (hi === 1 && lo > 1) return `1/${lo}`;
  const s = hi / lo;
  return `${Number.isInteger(s) ? s : s.toFixed(1)}"`;
}
function fmtF(v) {
  const f = v / 100;
  return 'f/' + (f >= 10 ? Math.round(f) : f.toFixed(1));
}
function fmtIso(v) {
  const n = v & 0xffffff;
  return n === 0xffffff ? 'Auto' : String(n);
}
function fmtEv(v) {
  const n = int16(v) / 1000;
  return (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n).toFixed(1);
}

export const CAMERA_SETTINGS = [
  { key: 'mode', code: 0x500e, label: 'Mode', kind: 'readonly', fmt: (v) => MODE[v] || hex(v), note: 'Diganti lewat menu kamera' },
  { key: 'fnumber', code: 0x5007, label: 'Aperture', kind: 'step', fmt: fmtF, order: (v) => v, note: 'Makin kecil angkanya, latar makin blur' },
  { key: 'shutter', code: 0xd20d, label: 'Shutter speed', kind: 'step', fmt: fmtShutter, order: shutterSeconds, note: 'Minimal 1/125 biar tidak goyang' },
  { key: 'iso', code: 0xd21e, label: 'ISO', kind: 'step', fmt: fmtIso, order: (v) => ((v & 0xffffff) === 0xffffff ? -1 : v & 0xffffff), note: 'Naikkan kalau ruangan gelap' },
  { key: 'ev', code: 0x5010, label: 'Kompensasi eksposur', kind: 'step', fmt: fmtEv, order: (v) => int16(v), note: 'Terang-gelap keseluruhan' },
  { key: 'wb', code: 0x5005, label: 'White balance', kind: 'chips', fmt: (v) => WB[v] || hex(v), known: (v) => v in WB },
  { key: 'focus', code: 0x500a, label: 'Fokus', kind: 'chips', fmt: (v) => FOCUS[v] || hex(v), known: (v) => v in FOCUS },
  { key: 'size', code: 0xd203, label: 'Ukuran foto', kind: 'chips', fmt: (v) => SIZE[v] || hex(v), known: (v) => v in SIZE, note: 'M lebih cepat dikirim ke tablet' },
];

/**
 * Ubah peta properti kamera menjadi daftar setelan siap tampil.
 * @param {Map<number, {value:number, options?:number[]|null, getSet:number, enabled:number}>} props
 */
export function describeSettings(props) {
  const out = [];
  for (const def of CAMERA_SETTINGS) {
    const p = props.get(def.code);
    if (!p) continue;
    let options = (p.options || []).filter((v, i, a) => a.indexOf(v) === i);
    if (def.known) options = options.filter(def.known);
    if (def.order) options = options.slice().sort((a, b) => def.order(a) - def.order(b));
    if (options.length && !options.includes(p.value)) options.push(p.value);
    out.push({
      key: def.key,
      code: def.code,
      label: def.label,
      kind: def.kind,
      note: def.note || '',
      value: p.value,
      display: def.fmt(p.value),
      settable: def.kind !== 'readonly' && p.getSet === 1 && p.enabled === 1,
      options: options.map((v) => ({ value: v, label: def.fmt(v) })),
    });
  }
  return out;
}

/** Tetangga di daftar pilihan (untuk tombol −/+). null kalau sudah di ujung atau daftar kosong. */
export function neighbor(setting, dir) {
  const i = setting.options.findIndex((o) => o.value === setting.value);
  if (i < 0) return null;
  return setting.options[i + dir]?.value ?? null;
}

export const settingDef = (key) => CAMERA_SETTINGS.find((d) => d.key === key);

/** Properti tiruan untuk kamera demo (mode M), supaya panel admin bisa dicoba tanpa kamera. */
export function demoProps() {
  const P = (code, value, options) => [code, { code, value, options, getSet: 1, enabled: 1 }];
  const sh = (hi, lo) => ((hi << 16) | lo) >>> 0;
  return new Map([
    [0x500e, { code: 0x500e, value: 1, options: [1, 2, 3, 4], getSet: 0, enabled: 2 }],
    P(0x5007, 400, [180, 200, 280, 350, 400, 450, 500, 560, 630, 710, 800, 1100, 1600]),
    P(0xd20d, sh(1, 125), [sh(1, 4000), sh(1, 2000), sh(1, 1000), sh(1, 500), sh(1, 250), sh(1, 200), sh(1, 160), sh(1, 125), sh(1, 100), sh(1, 80), sh(1, 60), sh(1, 30), sh(10, 10), sh(20, 10)]),
    P(0xd21e, 400, [0xffffff, 100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000, 1250, 1600, 3200, 6400]),
    P(0x5010, 300 & 0xffff, [-2000, -1700, -1300, -1000, -700, -300, 0, 300, 700, 1000, 1300, 1700, 2000].map((v) => v & 0xffff)),
    P(0x5005, 2, [2, 4, 0x8011, 0x8010, 6, 0x8001, 0x8002, 7, 0x8012]),
    P(0x500a, 2, [1, 2, 0x8004, 0x8006]),
    P(0xd203, 2, [1, 2, 3]),
  ]);
}

export const describeProp = (p) => {
  const def = CAMERA_SETTINGS.find((d) => d.code === p.code);
  const v = def ? def.fmt(p.value) : hex(p.value);
  return `${hex(p.code)}${def ? ' ' + def.label : ''} = ${v} (getSet ${p.getSet}, aktif ${p.enabled}${p.options ? `, ${p.options.length} pilihan` : ''})`;
};
