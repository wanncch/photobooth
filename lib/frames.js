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

// ---------- frame bawaan (digambar di canvas 1200×1800, ukuran 4R 300 dpi) ----------

const INK = '#16131F';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function star(ctx, cx, cy, r, fill) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.quadraticCurveTo(cx + r * 0.08, cy - r * 0.08, cx + r, cy);
  ctx.quadraticCurveTo(cx + r * 0.08, cy + r * 0.08, cx, cy + r);
  ctx.quadraticCurveTo(cx - r * 0.08, cy + r * 0.08, cx - r, cy);
  ctx.quadraticCurveTo(cx - r * 0.08, cy - r * 0.08, cx, cy - r);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

function punch(ctx, slots, radius) {
  for (const s of slots) {
    ctx.save();
    roundRect(ctx, s.x, s.y, s.w, s.h, radius);
    ctx.lineWidth = 10;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.clip();
    ctx.clearRect(s.x - 10, s.y - 10, s.w + 20, s.h + 20);
    ctx.restore();
  }
}

function footer(ctx, x, y, w, h, { title, subtitle, bg }) {
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let size = Math.round(h * 0.42);
  ctx.font = `800 ${size}px "Bricolage Grotesque", "Plus Jakarta Sans", sans-serif`;
  while (ctx.measureText(title).width > w * 0.9 && size > 18) {
    size -= 2;
    ctx.font = `800 ${size}px "Bricolage Grotesque", "Plus Jakarta Sans", sans-serif`;
  }
  ctx.fillText(title, x + w / 2, y + h * 0.42);
  if (subtitle) {
    ctx.font = `700 ${Math.round(h * 0.17)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = bg === INK ? '#FFFFFF' : '#4A4560';
    ctx.fillText(subtitle, x + w / 2, y + h * 0.8);
  }
}

export const BUILTIN_FRAMES = [
  {
    id: 'grid4',
    name: 'Grid 4 foto',
    photoCount: 4,
    draw(ctx, t) {
      const W = 1200, H = 1800, m = 64, g = 36;
      ctx.fillStyle = '#EDE7FF';
      ctx.fillRect(0, 0, W, H);
      const sw = (W - 2 * m - g) / 2, sh = 640;
      const slots = [];
      for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) slots.push({ x: m + c * (sw + g), y: m + r * (sh + g), w: sw, h: sh, photo: r * 2 + c });
      punch(ctx, slots, 28);
      star(ctx, W - 92, H - 300, 46, '#FFD23F');
      star(ctx, 96, H - 140, 30, '#FF5CA8');
      footer(ctx, m, m + 2 * sh + g + 30, W - 2 * m, H - (m + 2 * sh + g + 30) - m, { title: t.title, subtitle: t.subtitle });
      return slots;
    },
  },
  {
    id: 'strip4',
    name: 'Strip 4 foto (2 strip)',
    photoCount: 4,
    draw(ctx, t) {
      const W = 1200, H = 1800, half = 600, m = 44, g = 26;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#FF8CC6';
      ctx.fillRect(0, 0, half, H);
      ctx.fillStyle = '#C8F560';
      ctx.fillRect(half, 0, half, H);
      const sw = half - 2 * m, sh = 330;
      const slots = [];
      for (let k = 0; k < 2; k++) {
        for (let i = 0; i < 4; i++) slots.push({ x: k * half + m, y: m + i * (sh + g), w: sw, h: sh, photo: i });
      }
      punch(ctx, slots, 18);
      const fy = m + 4 * sh + 3 * g + 20;
      for (let k = 0; k < 2; k++) footer(ctx, k * half + m, fy, sw, H - fy - 24, { title: t.title, subtitle: t.subtitle });
      ctx.setLineDash([12, 12]);
      ctx.strokeStyle = 'rgba(22,19,31,.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(half, 0);
      ctx.lineTo(half, H);
      ctx.stroke();
      ctx.setLineDash([]);
      return slots;
    },
  },
  {
    id: 'single',
    name: '1 foto besar',
    photoCount: 1,
    draw(ctx, t) {
      const W = 1200, H = 1800, m = 70;
      ctx.fillStyle = '#FFD23F';
      ctx.fillRect(0, 0, W, H);
      const slots = [{ x: m, y: m, w: W - 2 * m, h: 1380, photo: 0 }];
      punch(ctx, slots, 34);
      star(ctx, W - 110, 1380 + m + 40, 44, '#FF5CA8');
      footer(ctx, m, 1380 + m + 40, W - 2 * m, H - (1380 + m + 40) - 50, { title: t.title, subtitle: t.subtitle });
      return slots;
    },
  },
  {
    id: 'trio',
    name: '3 foto',
    photoCount: 3,
    draw(ctx, t) {
      const W = 1200, H = 1800, m = 64, g = 34;
      ctx.fillStyle = '#7CC7FF';
      ctx.fillRect(0, 0, W, H);
      const bw = W - 2 * m, sw = (bw - g) / 2;
      const slots = [
        { x: m, y: m, w: bw, h: 820, photo: 0 },
        { x: m, y: m + 820 + g, w: sw, h: 520, photo: 1 },
        { x: m + sw + g, y: m + 820 + g, w: sw, h: 520, photo: 2 },
      ];
      punch(ctx, slots, 28);
      star(ctx, 110, H - 170, 38, '#FFD23F');
      const fy = m + 820 + g + 520 + 30;
      footer(ctx, m, fy, bw, H - fy - m, { title: t.title, subtitle: t.subtitle });
      return slots;
    },
  },
];

// Hitung posisi "cover": foto memenuhi slot, bagian lebih dipotong rata tengah.
export function coverRect(srcW, srcH, dst) {
  const s = Math.max(dst.w / srcW, dst.h / srcH);
  const w = dst.w / s;
  const h = dst.h / s;
  return { sx: (srcW - w) / 2, sy: (srcH - h) / 2, sw: w, sh: h };
}
