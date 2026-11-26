// filters.js — filter warna berbasis LUT 3D.
// Filter bawaan dibuat dari rumus; filter dari Lightroom masuk lewat gambar HALD.

const clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const mix = (a, b, t) => a + (b - a) * t;
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
// Kurva kontras halus berbentuk S: k = 1 tanpa perubahan, k = 2 kontras maksimal.
function contrast(x, k) {
  x = clamp(x);
  const s = x * x * (3 - 2 * x);
  return clamp(x + (s - x) * clamp(k - 1));
}
function sat(r, g, b, s) {
  const l = luma(r, g, b);
  return [l + (r - l) * s, l + (g - l) * s, l + (b - l) * s];
}

// LUT: { size, data: Float32Array(size^3 * 3) }, urutan indeks r tercepat, lalu g, lalu b.
export function bakeLut(fn, size = 17) {
  const data = new Float32Array(size * size * size * 3);
  let i = 0;
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const out = fn(r / (size - 1), g / (size - 1), b / (size - 1));
        data[i++] = clamp(out[0]);
        data[i++] = clamp(out[1]);
        data[i++] = clamp(out[2]);
      }
    }
  }
  return { size, data };
}

export const BUILTIN_FILTERS = [
  { id: 'asli', name: 'Asli', fn: null },
  {
    id: 'warm-film',
    name: 'Warm Film',
    fn: (r, g, b) => {
      [r, g, b] = sat(r, g, b, 0.9);
      r = r * 1.06 + 0.02;
      g = g * 1.01 + 0.01;
      b = b * 0.9 + 0.03; // bayangan sedikit terangkat (efek film)
      return [mix(0.06, 0.97, contrast(r, 1.12)), mix(0.05, 0.95, contrast(g, 1.1)), mix(0.06, 0.9, contrast(b, 1.08))];
    },
  },
  {
    id: 'mono-noir',
    name: 'Mono Noir',
    fn: (r, g, b) => {
      const l = contrast(clamp(luma(r, g, b) * 1.03), 1.35);
      return [l, l, l];
    },
  },
  {
    id: 'pastel',
    name: 'Pastel',
    fn: (r, g, b) => {
      [r, g, b] = sat(r, g, b, 0.75);
      return [mix(0.14, 1, r * 1.02), mix(0.1, 0.97, g), mix(0.14, 0.99, b * 1.03)];
    },
  },
  {
    id: 'pop',
    name: 'Kontras Pop',
    fn: (r, g, b) => {
      [r, g, b] = sat(r, g, b, 1.3);
      return [contrast(r, 1.3), contrast(g, 1.3), contrast(b, 1.3)];
    },
  },
  {
    id: 'fresh',
    name: 'Fresh',
    fn: (r, g, b) => {
      [r, g, b] = sat(r, g, b, 1.08);
      const l = luma(r, g, b);
      const shadow = 1 - l;
      return [clamp(r * 0.97 + 0.03), clamp(g * 1.02 + 0.03 * shadow), clamp(b * 1.05 + 0.05 * shadow)];
    },
  },
];

export function builtinLut(id) {
  const f = BUILTIN_FILTERS.find((x) => x.id === id);
  if (!f || !f.fn) return null;
  if (!f._lut) f._lut = bakeLut(f.fn, 17);
  return f._lut;
}

// Gambar HALD level L: lebar = tinggi = L^3, ukuran kubus N = L^2.
// Cara membuat: pasang preset Lightroom ke gambar HALD identitas, lalu ekspor PNG.
export function lutFromHald({ width, height, data }) {
  if (width !== height) throw new Error('Gambar HALD harus persegi');
  const level = Math.round(Math.cbrt(width));
  if (level * level * level !== width) throw new Error(`Ukuran ${width}×${height} bukan HALD yang sah`);
  const size = level * level;
  const out = new Float32Array(size * size * size * 3);
  const n = size * size * size;
  for (let i = 0; i < n; i++) {
    out[i * 3] = data[i * 4] / 255;
    out[i * 3 + 1] = data[i * 4 + 1] / 255;
    out[i * 3 + 2] = data[i * 4 + 2] / 255;
  }
  return { size, data: out };
}

// Gambar HALD identitas (untuk diunduh operator, lalu diberi preset di Lightroom).
export function identityHald(level = 8) {
  const size = level * level;
  const w = level * level * level;
  const px = new Uint8ClampedArray(w * w * 4);
  let i = 0;
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        px[i * 4] = Math.round((r / (size - 1)) * 255);
        px[i * 4 + 1] = Math.round((g / (size - 1)) * 255);
        px[i * 4 + 2] = Math.round((b / (size - 1)) * 255);
        px[i * 4 + 3] = 255;
        i++;
      }
    }
  }
  return { width: w, height: w, data: px };
}

// Terapkan LUT ke ImageData (di tempat) dengan interpolasi trilinear.
export function applyLut(img, lut, strength = 1) {
  if (!lut) return img;
  const { size, data: L } = lut;
  const px = img.data;
  const m = size - 1;
  const s1 = size;
  const s2 = size * size;
  const k = strength;
  for (let p = 0; p < px.length; p += 4) {
    const fr = (px[p] / 255) * m;
    const fg = (px[p + 1] / 255) * m;
    const fb = (px[p + 2] / 255) * m;
    const r0 = fr | 0, g0 = fg | 0, b0 = fb | 0;
    const r1 = r0 < m ? r0 + 1 : m, g1 = g0 < m ? g0 + 1 : m, b1 = b0 < m ? b0 + 1 : m;
    const dr = fr - r0, dg = fg - g0, db = fb - b0;
    const i000 = (b0 * s2 + g0 * s1 + r0) * 3, i100 = (b0 * s2 + g0 * s1 + r1) * 3;
    const i010 = (b0 * s2 + g1 * s1 + r0) * 3, i110 = (b0 * s2 + g1 * s1 + r1) * 3;
    const i001 = (b1 * s2 + g0 * s1 + r0) * 3, i101 = (b1 * s2 + g0 * s1 + r1) * 3;
    const i011 = (b1 * s2 + g1 * s1 + r0) * 3, i111 = (b1 * s2 + g1 * s1 + r1) * 3;
    for (let c = 0; c < 3; c++) {
      const c00 = L[i000 + c] + (L[i100 + c] - L[i000 + c]) * dr;
      const c10 = L[i010 + c] + (L[i110 + c] - L[i010 + c]) * dr;
      const c01 = L[i001 + c] + (L[i101 + c] - L[i001 + c]) * dr;
      const c11 = L[i011 + c] + (L[i111 + c] - L[i011 + c]) * dr;
      const c0 = c00 + (c10 - c00) * dg;
      const c1 = c01 + (c11 - c01) * dg;
      const v = (c0 + (c1 - c0) * db) * 255;
      px[p + c] = k === 1 ? v : px[p + c] + (v - px[p + c]) * k;
    }
  }
  return img;
}
