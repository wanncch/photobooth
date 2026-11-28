// frame-kit.js — alat gambar bersama untuk frame bawaan (kanvas 4R potret 1200×1800 px).

export const W = 1200, H = 1800, INK = '#16131F';

export function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
export function bg(ctx, c) {
  ctx.fillStyle = c;
  ctx.fillRect(0, 0, W, H);
}
// Lubangi slot: garis tepi (setengah lebarnya terlihat), lalu isi slot dibuat transparan.
// Slot boleh miring (s.rot, radian, berputar di titik tengahnya) dan berbentuk 'rect' (sudut membulat) atau 'arch' (atas melengkung).
export function slotPath(ctx, s, r, shape = 'rect') {
  if (shape === 'arch') {
    const rad = s.w / 2;
    ctx.beginPath();
    ctx.moveTo(s.x, s.y + s.h);
    ctx.lineTo(s.x, s.y + rad);
    ctx.arc(s.x + rad, s.y + rad, rad, Math.PI, 0);
    ctx.lineTo(s.x + s.w, s.y + s.h);
    ctx.closePath();
  } else rr(ctx, s.x, s.y, s.w, s.h, r);
}
export function punch(ctx, slots, { r = 24, stroke = INK, width = 10, shape = 'rect' } = {}) {
  for (const s of slots) {
    ctx.save();
    if (s.rot) {
      ctx.translate(s.x + s.w / 2, s.y + s.h / 2);
      ctx.rotate(s.rot);
      ctx.translate(-(s.x + s.w / 2), -(s.y + s.h / 2));
    }
    slotPath(ctx, s, r, shape);
    if (width) {
      ctx.lineWidth = width;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
    ctx.clip();
    const m = Math.max(s.w, s.h);
    ctx.clearRect(s.x - m, s.y - m, s.w + 2 * m, s.h + 2 * m);
    ctx.restore();
  }
}
export function text(ctx, str, x, y, maxW, { size = 60, family = 'Bricolage Grotesque', weight = 800, color = INK, align = 'center', spacing = 0, min = 18 } = {}) {
  if (!str) return;
  ctx.save();
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
  let s = size;
  const set = () => (ctx.font = `${weight} ${s}px "${family}", "Plus Jakarta Sans", sans-serif`);
  set();
  while (ctx.measureText(str).width > maxW && s > min) {
    s -= 2;
    set();
  }
  ctx.fillText(str, x, y);
  ctx.restore();
}
export function star(ctx, cx, cy, r, fill, stroke = INK, lw = 3) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.quadraticCurveTo(cx + r * 0.1, cy - r * 0.1, cx + r, cy);
  ctx.quadraticCurveTo(cx + r * 0.1, cy + r * 0.1, cx, cy + r);
  ctx.quadraticCurveTo(cx - r * 0.1, cy + r * 0.1, cx - r, cy);
  ctx.quadraticCurveTo(cx - r * 0.1, cy - r * 0.1, cx, cy - r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.lineWidth = lw;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}
export function heart(ctx, cx, cy, s, fill) {
  ctx.beginPath();
  ctx.moveTo(cx, cy + s * 0.35);
  ctx.bezierCurveTo(cx - s, cy - s * 0.25, cx - s * 0.45, cy - s, cx, cy - s * 0.45);
  ctx.bezierCurveTo(cx + s * 0.45, cy - s, cx + s, cy - s * 0.25, cx, cy + s * 0.35);
  ctx.fillStyle = fill;
  ctx.fill();
}
export function rng(seed) {
  let x = seed >>> 0 || 1;
  return () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296);
}
export function confetti(ctx, seed, n, colors) {
  const rand = rng(seed);
  for (let i = 0; i < n; i++) {
    const x = rand() * W, y = rand() * H, c = colors[(rand() * colors.length) | 0], k = rand();
    ctx.fillStyle = c;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rand() * Math.PI);
    if (k < 0.45) ctx.fillRect(-12, -5, 24, 10);
    else if (k < 0.8) {
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, Math.PI * 2);
      ctx.fill();
    } else star(ctx, 0, 0, 14, c, null);
    ctx.restore();
  }
}
export function grid(x, y, w, h, cols, rows, gap) {
  const sw = (w - gap * (cols - 1)) / cols, sh = (h - gap * (rows - 1)) / rows;
  const out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push({ x: x + c * (sw + gap), y: y + r * (sh + gap), w: sw, h: sh, photo: r * cols + c });
  return out;
}
// Dua strip identik berdampingan di kertas 4R (dipotong jadi dua setelah dicetak).
export function twoStrips(n, { mx, top, sh, gap }) {
  const out = [];
  for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) out.push({ x: k * 600 + mx, y: top + i * (sh + gap), w: 600 - 2 * mx, h: sh, photo: i });
  return out;
}
export function cutLine(ctx, color) {
  ctx.save();
  ctx.setLineDash([14, 12]);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(600, 0);
  ctx.lineTo(600, H);
  ctx.stroke();
  ctx.restore();
}

