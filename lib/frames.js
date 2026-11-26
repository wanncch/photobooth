// frames.js — frame foto: deteksi slot dari PNG transparan (Canva) dan frame contoh bawaan.

// Cari area transparan (lubang foto) di ImageData. Mengembalikan kotak-kotak slot,
// diurutkan baris demi baris (atas ke bawah, kiri ke kanan).
export function detectSlots({ width, height, data }, { alphaMax = 24, minAreaRatio = 0.015, step = 4 } = {}) {
  const gw = Math.ceil(width / step);
  const gh = Math.ceil(height / step);
  const grid = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) {
    const y = Math.min(height - 1, gy * step + (step >> 1));
    for (let gx = 0; gx < gw; gx++) {
      const x = Math.min(width - 1, gx * step + (step >> 1));
      if (data[(y * width + x) * 4 + 3] <= alphaMax) grid[gy * gw + gx] = 1;
    }
  }
  const seen = new Uint8Array(gw * gh);
  const slots = [];
  const stack = [];
  for (let start = 0; start < grid.length; start++) {
    if (!grid[start] || seen[start]) continue;
    let minX = gw, minY = gh, maxX = 0, maxY = 0, count = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop();
      const x = i % gw, y = (i / gw) | 0;
      count++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      const nb = [x > 0 ? i - 1 : -1, x < gw - 1 ? i + 1 : -1, y > 0 ? i - gw : -1, y < gh - 1 ? i + gw : -1];
      for (const j of nb) {
        if (j >= 0 && grid[j] && !seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    if (count / (gw * gh) < minAreaRatio) continue;
    slots.push({
      x: minX * step,
      y: minY * step,
      w: Math.min(width, (maxX + 1) * step) - minX * step,
      h: Math.min(height, (maxY + 1) * step) - minY * step,
    });
  }
  const rowTol = height * 0.05;
  slots.sort((a, b) => (Math.abs(a.y - b.y) > rowTol ? a.y - b.y : a.x - b.x));
  return slots.map((s, i) => ({ ...s, photo: i }));
}

// Frame bawaan ada di frame-designs.js
export { BUILTIN_FRAMES, FRAME_CATEGORIES, FRAME_FONTS } from './frame-designs.js';

// Hitung posisi "cover": foto memenuhi slot, bagian lebih dipotong rata tengah.
export function coverRect(srcW, srcH, dst) {
  const s = Math.max(dst.w / srcW, dst.h / srcH);
  const w = dst.w / s;
  const h = dst.h / s;
  return { sx: (srcW - w) / 2, sy: (srcH - h) / 2, sw: w, sh: h };
}
