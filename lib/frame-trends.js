// frame-trends.js — frame bawaan bergaya kekinian (riset tren photobox & self-photo studio 2025–2026):
// strip 4-cut ala Korea, coquette/pita, film vintage, kotak catur, tiket bioskop, gingham, groovy 70-an,
// Y2K, komik, scrapbook, koran, sampul majalah, instax, polaroid miring, dan tema musiman.
// Semua desain orisinal (tanpa logo/karakter berlisensi). Kanvas 4R potret 1200×1800 px.

import { W, H, INK, rr, bg, punch, text, star, heart, rng, grid, twoStrips, cutLine } from './frame-kit.js';

const SANS = 'Plus Jakarta Sans', DISP = 'Bricolage Grotesque', SCRIPT = 'Great Vibes', SERIF = 'Playfair Display';

// ---------- hiasan ----------
function bow(ctx, cx, cy, s, fill, line) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2, s * 0.07);
  ctx.strokeStyle = line;
  ctx.fillStyle = fill;
  // pita menjuntai
  for (const d of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(d * s * 0.08, s * 0.05);
    ctx.quadraticCurveTo(d * s * 0.35, s * 0.6, d * s * 0.55, s * 1.05);
    ctx.lineTo(d * s * 0.32, s * 0.95);
    ctx.quadraticCurveTo(d * s * 0.2, s * 0.5, d * s * 0.02, s * 0.12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  // simpul kiri-kanan
  for (const d of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(d * s * 0.3, -s * 0.55, d * s * 0.95, -s * 0.45, d * s * 0.8, 0);
    ctx.bezierCurveTo(d * s * 0.95, s * 0.4, d * s * 0.3, s * 0.45, 0, 0);
    ctx.fill();
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.ellipse(0, 0, s * 0.16, s * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
function sparkle(ctx, cx, cy, r, fill) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.quadraticCurveTo(cx, cy, cx + r, cy);
  ctx.quadraticCurveTo(cx, cy, cx, cy + r);
  ctx.quadraticCurveTo(cx, cy, cx - r, cy);
  ctx.quadraticCurveTo(cx, cy, cx, cy - r);
  ctx.fillStyle = fill;
  ctx.fill();
}
function snowflake(ctx, cx, cy, r, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, r * 0.12);
  ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -r);
    ctx.moveTo(0, -r * 0.55);
    ctx.lineTo(-r * 0.25, -r * 0.8);
    ctx.moveTo(0, -r * 0.55);
    ctx.lineTo(r * 0.25, -r * 0.8);
    ctx.stroke();
  }
  ctx.restore();
}
function butterfly(ctx, cx, cy, s, fill, line, rot = 0) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.fillStyle = fill;
  ctx.strokeStyle = line;
  ctx.lineWidth = Math.max(2, s * 0.06);
  for (const d of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(d * s * 0.2, -s * 0.9, d * s * 1.1, -s * 0.8, d * s * 0.9, -s * 0.15);
    ctx.bezierCurveTo(d * s * 0.85, 0, d * s * 0.4, 0, 0, 0);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(d * s * 0.6, s * 0.05, d * s * 0.8, s * 0.6, d * s * 0.35, s * 0.65);
    ctx.bezierCurveTo(d * s * 0.15, s * 0.65, 0, s * 0.3, 0, 0);
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = line;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.1, s * 0.07, s * 0.45, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
function daisy(ctx, cx, cy, r, petal = '#FFFFFF', center = '#FFD23F', line = INK) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineWidth = Math.max(2, r * 0.08);
  ctx.strokeStyle = line;
  ctx.fillStyle = petal;
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4);
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.62, r * 0.26, r * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.32, 0, Math.PI * 2);
  ctx.fillStyle = center;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
function tape(ctx, cx, cy, w, h, rot, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.fillStyle = color;
  ctx.beginPath();
  const z = 8;
  ctx.moveTo(-w / 2, -h / 2);
  ctx.lineTo(w / 2, -h / 2);
  for (let y = -h / 2; y < h / 2; y += z) ctx.lineTo(w / 2 + (((y + h / 2) / z) % 2 ? 0 : -6), y + z);
  ctx.lineTo(-w / 2, h / 2);
  for (let y = h / 2; y > -h / 2; y -= z) ctx.lineTo(-w / 2 + (((h / 2 - y) / z) % 2 ? 0 : 6), y - z);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
function burst(ctx, cx, cy, r1, r2, n, fill, line) {
  ctx.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = (Math.PI * i) / n - Math.PI / 2;
    const r = i % 2 ? r2 : r1;
    ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = line;
  ctx.stroke();
}
function firework(ctx, cx, cy, r, color, seed) {
  const rand = rng(seed);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineWidth = 5;
  const n = 16;
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * 2 * i) / n + rand() * 0.1;
    const r0 = r * 0.35, r1 = r * (0.8 + rand() * 0.2);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * (r1 + 12), cy + Math.sin(a) * (r1 + 12), 5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
function crescent(ctx, cx, cy, r, color) {
  // bulan sabit: lingkaran penuh, dikurangi lingkaran yang digeser (lewat clip, tanpa menghapus latar)
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.arc(cx + r * 0.42, cy - r * 0.18, r * 0.86, 0, Math.PI * 2);
  ctx.clip('evenodd');
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
function ketupat(ctx, cx, cy, s, fill, line) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = fill;
  ctx.fillRect(-s / 2, -s / 2, s, s);
  ctx.strokeStyle = line;
  ctx.lineWidth = 3;
  ctx.strokeRect(-s / 2, -s / 2, s, s);
  ctx.beginPath();
  for (let i = 1; i < 4; i++) {
    ctx.moveTo(-s / 2 + (s * i) / 4, -s / 2);
    ctx.lineTo(-s / 2 + (s * i) / 4, s / 2);
    ctx.moveTo(-s / 2, -s / 2 + (s * i) / 4);
    ctx.lineTo(s / 2, -s / 2 + (s * i) / 4);
  }
  ctx.stroke();
  ctx.restore();
}
function mortarboard(ctx, cx, cy, s, fill, tassel) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.35);
  ctx.lineTo(s, 0);
  ctx.lineTo(0, s * 0.35);
  ctx.lineTo(-s, 0);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-s * 0.55, s * 0.2);
  ctx.lineTo(-s * 0.55, s * 0.6);
  ctx.quadraticCurveTo(0, s * 0.85, s * 0.55, s * 0.6);
  ctx.lineTo(s * 0.55, s * 0.2);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = tassel;
  ctx.lineWidth = s * 0.05;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(s * 0.75, s * 0.1);
  ctx.lineTo(s * 0.75, s * 0.55);
  ctx.stroke();
  ctx.fillStyle = tassel;
  ctx.fillRect(s * 0.7, s * 0.5, s * 0.1, s * 0.22);
  ctx.restore();
}
function checker(ctx, size, a, b) {
  for (let y = 0; y < H; y += size) for (let x = 0; x < W; x += size) {
    ctx.fillStyle = ((x + y) / size) % 2 ? a : b;
    ctx.fillRect(x, y, size, size);
  }
}
function gingham(ctx, base, stripe, size) {
  bg(ctx, base);
  ctx.fillStyle = stripe;
  for (let x = 0; x < W; x += size * 2) ctx.fillRect(x, 0, size, H);
  for (let y = 0; y < H; y += size * 2) ctx.fillRect(0, y, W, size);
}
function halftone(ctx, color, step, rmax) {
  ctx.fillStyle = color;
  for (let y = 0; y < H + step; y += step) for (let x = 0; x < W + step; x += step) {
    const k = (x + y) / (W + H);
    const r = rmax * (0.25 + 0.75 * k);
    ctx.beginPath();
    ctx.arc(x + ((y / step) % 2 ? step / 2 : 0), y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}
function wavyBand(ctx, y, amp, len, thick, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, y);
  for (let x = 0; x <= W; x += 10) ctx.lineTo(x, y + Math.sin((x / len) * Math.PI * 2) * amp);
  for (let x = W; x >= 0; x -= 10) ctx.lineTo(x, y + thick + Math.sin((x / len) * Math.PI * 2) * amp);
  ctx.closePath();
  ctx.fill();
}
function scallopEdge(ctx, x, y0, y1, r, color, side) {
  ctx.fillStyle = color;
  for (let y = y0; y < y1; y += r * 2) {
    ctx.beginPath();
    ctx.arc(x, y + r, r, side < 0 ? -Math.PI / 2 : Math.PI / 2, side < 0 ? Math.PI / 2 : -Math.PI / 2, side > 0);
    ctx.fill();
  }
}
/** Kartu foto miring (polaroid/instax): mengembalikan slot miring di dalam kartu. */
function tiltCard(ctx, { cx, cy, cw, ch, rot, pad, padBottom, fill = '#FFFFFF', shadow = 'rgba(22,19,31,.22)', photo }) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.fillStyle = shadow;
  ctx.fillRect(-cw / 2 + 14, -ch / 2 + 16, cw, ch);
  ctx.fillStyle = fill;
  ctx.fillRect(-cw / 2, -ch / 2, cw, ch);
  ctx.restore();
  const pw = cw - pad * 2, ph = ch - pad - padBottom;
  const ox = 0, oy = -ch / 2 + pad + ph / 2; // pusat foto relatif pusat kartu
  const px = cx + ox * Math.cos(rot) - oy * Math.sin(rot);
  const py = cy + ox * Math.sin(rot) + oy * Math.cos(rot);
  return { x: px - pw / 2, y: py - ph / 2, w: pw, h: ph, rot, photo };
}
/** Titik di kartu miring (untuk menaruh teks di pinggir bawah). */
function onCard(cx, cy, rot, dx, dy) {
  return [cx + dx * Math.cos(rot) - dy * Math.sin(rot), cy + dx * Math.sin(rot) + dy * Math.cos(rot)];
}
function rotText(ctx, str, x, y, rot, maxW, opt) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  text(ctx, str, 0, 0, maxW, opt);
  ctx.restore();
}
const upper = (s) => (s || '').toUpperCase();
const nextYear = () => {
  const d = new Date();
  return d.getMonth() >= 9 ? d.getFullYear() + 1 : d.getFullYear();
};

// ---------- koleksi ----------
export const TREND_FRAMES = [
  {
    id: 'seoul4',
    name: 'Seoul 4-Cut',
    cats: ['strip', 'tren'],
    photoCount: 4,
    draw(ctx, t) {
      bg(ctx, '#121212');
      const slots = twoStrips(4, { mx: 46, top: 60, sh: 340, gap: 22 });
      punch(ctx, slots, { r: 14, width: 0 });
      for (const k of [0, 1]) {
        const cx = k * 600 + 300;
        heart(ctx, cx, 1545, 22, '#FF8CC6');
        text(ctx, upper(t.event || t.booth), cx, 1610, 480, { size: 34, color: '#FFFFFF', spacing: 8 });
        text(ctx, t.date, cx, 1665, 480, { size: 22, family: SANS, weight: 600, color: '#9A9A9A', spacing: 3 });
        text(ctx, t.event ? upper(t.booth) : 'LIFE · LOVE · LAUGH', cx, 1735, 480, { size: 18, family: SANS, weight: 700, color: '#6E6E6E', spacing: 6 });
      }
      cutLine(ctx, 'rgba(255,255,255,.25)');
      return slots;
    },
  },
  {
    id: 'coquette',
    name: 'Pita Coquette',
    cats: ['strip', 'tren'],
    photoCount: 4,
    draw(ctx, t) {
      bg(ctx, '#FFF1F4');
      for (const k of [0, 1]) {
        scallopEdge(ctx, k * 600, 0, H, 18, '#F7C3D2', 1);
        scallopEdge(ctx, k * 600 + 600, 0, H, 18, '#F7C3D2', -1);
      }
      const slots = twoStrips(4, { mx: 64, top: 160, sh: 300, gap: 40 });
      punch(ctx, slots, { r: 22, stroke: '#E8799A', width: 6 });
      for (const k of [0, 1]) {
        const cx = k * 600 + 300;
        bow(ctx, cx, 78, 70, '#F49AB6', '#C2557A');
        for (let i = 0; i < 3; i++) bow(ctx, k * 600 + (i % 2 ? 540 : 60), 160 + 300 + 20 + i * 340, 26, '#FFFFFF', '#E8799A');
        text(ctx, t.event || t.booth, cx, 1575, 470, { size: 74, family: SCRIPT, weight: 400, color: '#C2557A' });
        text(ctx, t.date, cx, 1660, 470, { size: 24, family: SERIF, weight: 600, color: '#A2607A', spacing: 2 });
        heart(ctx, cx - 120, 1720, 14, '#F49AB6');
        heart(ctx, cx, 1724, 18, '#E8799A');
        heart(ctx, cx + 120, 1720, 14, '#F49AB6');
      }
      cutLine(ctx, 'rgba(194,85,122,.35)');
      return slots;
    },
  },
  {
    id: 'film-vintage',
    name: 'Film Vintage',
    cats: ['strip', 'tren'],
    photoCount: 3,
    draw(ctx, t) {
      bg(ctx, '#B4521C');
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, 'rgba(60,20,5,.25)');
      g.addColorStop(1, 'rgba(255,170,90,.18)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      for (const k of [0, 1]) {
        ctx.fillStyle = '#F6E9D5';
        for (let y = 24; y < H - 20; y += 58) {
          rr(ctx, k * 600 + 18, y, 26, 34, 6);
          ctx.fill();
          rr(ctx, k * 600 + 556, y, 26, 34, 6);
          ctx.fill();
        }
      }
      const slots = twoStrips(3, { mx: 72, top: 96, sh: 410, gap: 72 });
      punch(ctx, slots, { r: 4, width: 0 });
      for (const k of [0, 1]) {
        const cx = k * 600 + 300;
        for (let i = 0; i < 3; i++) {
          const y = 96 + i * 482 + 410 + 36;
          text(ctx, `▸ ${12 + i}A`, cx - 150, y, 200, { size: 24, family: SANS, weight: 800, color: '#FFC98A', spacing: 2 });
          text(ctx, `FILM 400 · ${12 + i}`, cx + 110, y, 240, { size: 20, family: SANS, weight: 700, color: '#FFC98A', spacing: 4 });
        }
        text(ctx, upper(t.event || t.booth), cx, 1600, 440, { size: 44, color: '#F6E9D5', spacing: 6 });
        text(ctx, t.date, cx, 1670, 440, { size: 24, family: SANS, weight: 700, color: '#FFC98A', spacing: 3 });
      }
      cutLine(ctx, 'rgba(246,233,213,.4)');
      return slots;
    },
  },
  {
    id: 'checker',
    name: 'Kotak Catur',
    cats: ['strip', 'tren'],
    photoCount: 3,
    draw(ctx, t) {
      checker(ctx, 60, '#CDBBFF', '#FFFFFF');
      const slots = twoStrips(3, { mx: 60, top: 80, sh: 420, gap: 44 });
      punch(ctx, slots, { r: 20, stroke: INK, width: 8 });
      for (const k of [0, 1]) {
        const cx = k * 600 + 300;
        ctx.fillStyle = '#FFFFFF';
        rr(ctx, cx - 230, 1500, 460, 200, 30);
        ctx.fill();
        ctx.lineWidth = 6;
        ctx.strokeStyle = INK;
        ctx.stroke();
        star(ctx, cx - 210, 1505, 28, '#FFD23F');
        star(ctx, cx + 212, 1690, 22, '#FF8CC6');
        text(ctx, upper(t.event || t.booth), cx, 1572, 400, { size: 46, color: INK, spacing: 2 });
        text(ctx, t.date, cx, 1640, 400, { size: 24, family: SANS, weight: 700, color: '#4A4560' });
      }
      cutLine(ctx, 'rgba(22,19,31,.4)');
      return slots;
    },
  },
  {
    id: 'ticket',
    name: 'Tiket Bioskop',
    cats: ['strip', 'tren'],
    photoCount: 3,
    draw(ctx, t) {
      bg(ctx, '#8E1B2E');
      ctx.fillStyle = 'rgba(0,0,0,.12)';
      for (let x = 0; x < W; x += 40) ctx.fillRect(x, 0, 20, H);
      const slots = [];
      for (const k of [0, 1]) {
        for (let i = 0; i < 3; i++) {
          const x = k * 600 + 40, y = 60 + i * 466, w = 520, h = 442;
          ctx.fillStyle = '#F5E9D3';
          rr(ctx, x, y, w, h, 18);
          ctx.fill();
          ctx.fillStyle = '#8E1B2E';
          for (const nx of [x, x + w]) {
            ctx.beginPath();
            ctx.arc(nx, y + 352, 22, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.save();
          ctx.setLineDash([10, 9]);
          ctx.strokeStyle = '#B9A88A';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(x + 30, y + 352);
          ctx.lineTo(x + w - 30, y + 352);
          ctx.stroke();
          ctx.restore();
          slots.push({ x: x + 22, y: y + 22, w: w - 44, h: 304, photo: i });
          text(ctx, 'ADMIT ONE', x + 130, y + 398, 220, { size: 26, color: '#8E1B2E', spacing: 4 });
          text(ctx, `ROW ${'ABC'[i]} · SEAT ${String(i + 7).padStart(2, '0')}`, x + 380, y + 398, 230, { size: 20, family: SANS, weight: 700, color: '#6B5A45', spacing: 2 });
        }
        const cx = k * 600 + 300;
        text(ctx, 'NOW SHOWING', cx, 1505, 460, { size: 22, family: SANS, weight: 800, color: '#FFD9A0', spacing: 8 });
        text(ctx, upper(t.event || t.booth), cx, 1580, 480, { size: 52, color: '#F5E9D3', spacing: 3 });
        text(ctx, t.date, cx, 1650, 460, { size: 24, family: SANS, weight: 700, color: '#FFD9A0', spacing: 3 });
        for (let j = 0; j < 7; j++) star(ctx, cx - 150 + j * 50, 1720, 9, '#FFD9A0', null);
      }
      punch(ctx, slots, { r: 10, width: 0 });
      cutLine(ctx, 'rgba(245,233,211,.4)');
      return slots;
    },
  },
  {
    id: 'gingham',
    name: 'Piknik Gingham',
    cats: ['strip', 'tren'],
    photoCount: 4,
    draw(ctx, t) {
      gingham(ctx, '#FFFFFF', 'rgba(110,170,235,.42)', 40);
      const slots = twoStrips(4, { mx: 62, top: 90, sh: 320, gap: 38 });
      punch(ctx, slots, { r: 10, stroke: '#FFFFFF', width: 22 });
      for (const k of [0, 1]) {
        const cx = k * 600 + 300;
        ctx.fillStyle = '#FFFFFF';
        rr(ctx, cx - 220, 1505, 440, 210, 28);
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.strokeStyle = '#3E6FA8';
        ctx.stroke();
        daisy(ctx, cx - 205, 1515, 40, '#FFFFFF', '#FFD23F', '#3E6FA8');
        daisy(ctx, cx + 210, 1700, 30, '#FFFFFF', '#FF8CC6', '#3E6FA8');
        text(ctx, t.event || t.booth, cx, 1585, 380, { size: 64, family: SCRIPT, weight: 400, color: '#2F5D93' });
        text(ctx, t.date, cx, 1660, 380, { size: 24, family: SANS, weight: 700, color: '#3E6FA8', spacing: 2 });
      }
      cutLine(ctx, 'rgba(62,111,168,.4)');
      return slots;
    },
  },
  {
    id: 'groovy',
    name: 'Groovy 70-an',
    cats: ['strip', 'tren'],
    photoCount: 3,
    draw(ctx, t) {
      bg(ctx, '#F2B134');
      const bands = ['#E2672A', '#7A3E1D', '#F6E6C8', '#E2672A'];
      for (let i = 0; i < 16; i++) wavyBand(ctx, -40 + i * 120, 34, 600, 52, bands[i % 4]);
      const slots = twoStrips(3, { mx: 64, top: 80, sh: 410, gap: 46 });
      punch(ctx, slots, { r: 70, stroke: '#7A3E1D', width: 12 });
      for (const k of [0, 1]) {
        const cx = k * 600 + 300;
        ctx.fillStyle = '#F6E6C8';
        rr(ctx, cx - 240, 1460, 480, 270, 135);
        ctx.fill();
        ctx.lineWidth = 8;
        ctx.strokeStyle = '#7A3E1D';
        ctx.stroke();
        daisy(ctx, cx - 228, 1470, 46, '#FFFFFF', '#E2672A', '#7A3E1D');
        text(ctx, t.event || t.booth, cx, 1570, 400, { size: 54, color: '#7A3E1D' });
        text(ctx, 'peace · love · photos', cx, 1630, 400, { size: 24, family: SANS, weight: 700, color: '#E2672A' });
        text(ctx, t.date, cx, 1680, 400, { size: 22, family: SANS, weight: 700, color: '#7A3E1D', spacing: 2 });
      }
      cutLine(ctx, 'rgba(122,62,29,.5)');
      return slots;
    },
  },
  {
    id: 'y2k',
    name: 'Y2K Glitter',
    cats: ['grid', 'tren'],
    photoCount: 4,
    draw(ctx, t) {
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#C9B8FF');
      g.addColorStop(0.5, '#FFB8E1');
      g.addColorStop(1, '#B8E6FF');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      const rand = rng(2002);
      for (let i = 0; i < 46; i++) sparkle(ctx, rand() * W, rand() * H, 8 + rand() * 26, 'rgba(255,255,255,.85)');
      const slots = grid(90, 250, 1020, 1200, 2, 2, 40);
      punch(ctx, slots, { r: 44, stroke: '#FFFFFF', width: 16 });
      butterfly(ctx, 120, 230, 70, '#E9E4FF', INK, -0.3);
      butterfly(ctx, 1090, 1470, 60, '#FFE0F2', INK, 0.35);
      const title = t.event || t.booth;
      ctx.save();
      const tg = ctx.createLinearGradient(0, 70, 0, 190);
      tg.addColorStop(0, '#FFFFFF');
      tg.addColorStop(0.5, '#B9B4D6');
      tg.addColorStop(1, '#FFFFFF');
      ctx.lineJoin = 'round';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      let s = 112;
      ctx.font = `800 ${s}px "${DISP}", sans-serif`;
      while (ctx.measureText(title).width > 900 && s > 40) ctx.font = `800 ${(s -= 4)}px "${DISP}", sans-serif`;
      ctx.lineWidth = 16;
      ctx.strokeStyle = INK;
      ctx.strokeText(title, W / 2, 135);
      ctx.fillStyle = tg;
      ctx.fillText(title, W / 2, 135);
      ctx.restore();
      sparkle(ctx, 1060, 90, 46, '#FFFFFF');
      sparkle(ctx, 150, 1560, 40, '#FFFFFF');
      text(ctx, 'XOXO · ' + t.date, W / 2, 1600, 900, { size: 34, family: SANS, weight: 800, color: INK, spacing: 4 });
      text(ctx, t.event ? upper(t.booth) : '', W / 2, 1680, 900, { size: 24, family: SANS, weight: 700, color: '#5B4F86', spacing: 6 });
      return slots;
    },
  },
  {
    id: 'komik',
    name: 'Komik Pop',
    cats: ['grid', 'tren'],
    photoCount: 3,
    draw(ctx, t) {
      bg(ctx, '#FFD23F');
      halftone(ctx, 'rgba(255,92,168,.55)', 34, 9);
      const slots = [
        { x: 60, y: 230, w: 1080, h: 680, photo: 0 },
        { x: 60, y: 950, w: 520, h: 600, photo: 1 },
        { x: 620, y: 950, w: 520, h: 600, photo: 2 },
      ];
      punch(ctx, slots, { r: 4, stroke: INK, width: 16 });
      ctx.fillStyle = '#FFFFFF';
      rr(ctx, 60, 60, 1080, 130, 8);
      ctx.fill();
      ctx.lineWidth = 8;
      ctx.strokeStyle = INK;
      ctx.stroke();
      text(ctx, upper(t.event || t.booth) + ' COMICS', 600, 128, 1000, { size: 70, color: INK, spacing: 2 });
      burst(ctx, 1040, 300, 120, 80, 14, '#FF5CA8', INK);
      text(ctx, 'WOW!', 1040, 300, 150, { size: 54, color: '#FFFFFF' });
      // balon kata
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.ellipse(250, 990, 150, 70, 0, 0, Math.PI * 2);
      ctx.moveTo(300, 1050);
      ctx.lineTo(340, 1110);
      ctx.lineTo(240, 1055);
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.stroke();
      text(ctx, 'CHEESE!', 250, 990, 240, { size: 46, color: INK });
      ctx.fillStyle = '#FFFFFF';
      rr(ctx, 620, 1600, 520, 110, 6);
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.stroke();
      text(ctx, 'EDISI ' + upper(t.date), 880, 1655, 480, { size: 30, color: INK, spacing: 2 });
      text(ctx, 'BERSAMBUNG...', 330, 1655, 520, { size: 40, color: INK, spacing: 2 });
      return slots;
    },
  },
  {
    id: 'scrapbook',
    name: 'Scrapbook',
    cats: ['grid', 'tren'],
    photoCount: 3,
    draw(ctx, t) {
      bg(ctx, '#D8B98E');
      const rand = rng(77);
      for (let i = 0; i < 2600; i++) {
        ctx.fillStyle = rand() < 0.5 ? 'rgba(120,80,40,.10)' : 'rgba(255,255,255,.10)';
        ctx.fillRect(rand() * W, rand() * H, 2 + rand() * 3, 2 + rand() * 3);
      }
      ctx.fillStyle = '#F4EBDD';
      ctx.save();
      ctx.translate(600, 900);
      ctx.rotate(0.02);
      ctx.fillRect(-520, -820, 1040, 1520);
      ctx.restore();
      const slots = [
        tiltCard(ctx, { cx: 600, cy: 470, cw: 960, ch: 680, rot: -0.03, pad: 26, padBottom: 26, photo: 0 }),
        tiltCard(ctx, { cx: 340, cy: 1150, cw: 520, ch: 560, rot: 0.06, pad: 22, padBottom: 22, photo: 1 }),
        tiltCard(ctx, { cx: 880, cy: 1180, cw: 480, ch: 520, rot: -0.07, pad: 22, padBottom: 22, photo: 2 }),
      ];
      punch(ctx, slots, { r: 2, width: 0 });
      tape(ctx, 200, 150, 200, 56, -0.5, 'rgba(255,140,198,.75)');
      tape(ctx, 1010, 150, 200, 56, 0.45, 'rgba(124,199,255,.75)');
      tape(ctx, 340, 880, 180, 52, 0.08, 'rgba(200,245,96,.8)');
      tape(ctx, 880, 930, 180, 52, -0.12, 'rgba(255,210,63,.85)');
      for (const [x, y, r] of [[120, 820, 26], [1090, 840, 22], [600, 1500, 18], [1080, 1480, 30]]) star(ctx, x, y, r, '#FFFFFF', '#5A3E22', 3);
      heart(ctx, 160, 1480, 30, '#E8799A');
      ctx.fillStyle = '#FFFFFF';
      ctx.save();
      ctx.translate(600, 1620);
      ctx.rotate(-0.02);
      ctx.fillRect(-380, -80, 760, 170);
      ctx.restore();
      tape(ctx, 600, 1540, 160, 44, 0.03, 'rgba(255,140,198,.6)');
      rotText(ctx, t.event || t.booth, 600, 1605, -0.02, 700, { size: 82, family: SCRIPT, weight: 400, color: '#5A3E22' });
      rotText(ctx, t.date, 600, 1675, -0.02, 700, { size: 26, family: SANS, weight: 700, color: '#8A6A48', spacing: 3 });
      return slots;
    },
  },
  {
    id: 'koran',
    name: 'Koran Pagi',
    cats: ['besar', 'tren'],
    photoCount: 3,
    draw(ctx, t) {
      bg(ctx, '#F2EEE3');
      const ink = '#1B1A17';
      text(ctx, 'HARIAN ' + upper(t.booth), W / 2, 120, 1080, { size: 100, family: SERIF, weight: 700, color: ink });
      ctx.fillStyle = ink;
      ctx.fillRect(60, 190, 1080, 6);
      ctx.fillRect(60, 202, 1080, 2);
      text(ctx, 'EDISI KHUSUS', 70, 232, 300, { size: 20, family: SANS, weight: 800, color: ink, align: 'left', spacing: 3 });
      text(ctx, upper(t.date), W / 2, 232, 400, { size: 20, family: SANS, weight: 800, color: ink, spacing: 3 });
      text(ctx, 'HARGA: SATU SENYUM', 1130, 232, 320, { size: 20, family: SANS, weight: 800, color: ink, align: 'right', spacing: 3 });
      ctx.fillRect(60, 258, 1080, 2);
      const head = t.event ? `${upper(t.event)} JADI SOROTAN!` : 'MOMEN SERU TERCIPTA DI SINI!';
      text(ctx, head, W / 2, 330, 1080, { size: 70, family: SERIF, weight: 700, color: ink });
      const slots = [
        { x: 60, y: 400, w: 1080, h: 640, photo: 0 },
        { x: 60, y: 1110, w: 525, h: 360, photo: 1 },
        { x: 615, y: 1110, w: 525, h: 360, photo: 2 },
      ];
      punch(ctx, slots, { r: 0, stroke: ink, width: 4 });
      text(ctx, 'Foto: kru booth di lokasi kejadian.', 60, 1072, 700, { size: 20, family: SERIF, weight: 600, color: '#4B4840', align: 'left' });
      // kolom berita tiruan
      const cols = [60, 430, 800];
      const heads = ['Senyum Massal Terjadi', 'Pose Andalan Terungkap', 'Cuaca Hari Ini: Ceria'];
      cols.forEach((x, i) => {
        text(ctx, heads[i], x, 1520, 340, { size: 26, family: SERIF, weight: 700, color: ink, align: 'left' });
        const rand = rng(10 + i);
        ctx.fillStyle = '#B7B1A2';
        for (let j = 0; j < 7; j++) ctx.fillRect(x, 1555 + j * 28, 340 * (j === 6 ? 0.5 : 0.82 + rand() * 0.18), 10);
      });
      ctx.fillStyle = ink;
      ctx.fillRect(415, 1500, 2, 240);
      ctx.fillRect(785, 1500, 2, 240);
      return slots;
    },
  },
  {
    id: 'majalah',
    name: 'Sampul Majalah',
    cats: ['besar', 'tren'],
    photoCount: 1,
    draw(ctx, t) {
      const slots = [{ x: 0, y: 0, w: W, h: H, photo: 0 }];
      const top = ctx.createLinearGradient(0, 0, 0, 520);
      top.addColorStop(0, 'rgba(0,0,0,.45)');
      top.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = top;
      ctx.fillRect(0, 0, W, 520);
      const bot = ctx.createLinearGradient(0, 1200, 0, H);
      bot.addColorStop(0, 'rgba(0,0,0,0)');
      bot.addColorStop(1, 'rgba(0,0,0,.6)');
      ctx.fillStyle = bot;
      ctx.fillRect(0, 1200, W, 600);
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.35)';
      ctx.shadowBlur = 18;
      text(ctx, 'MOMENTS', W / 2, 190, 1100, { size: 250, family: SERIF, weight: 700, color: '#FFFFFF', spacing: 10 });
      text(ctx, 'VOL. 01  ·  ' + upper(t.date), W / 2, 335, 1000, { size: 26, family: SANS, weight: 800, color: '#FFFFFF', spacing: 8 });
      const lines = [
        [t.event || t.booth, 64, SERIF, 700],
        ['Cerita di balik senyum hari ini', 34, SANS, 700],
        ['10 pose andalan biar makin kece', 34, SANS, 700],
        ['SPESIAL: KAMU!', 52, DISP, 800],
      ];
      let y = 1380;
      for (const [s, size, fam, w] of lines) {
        text(ctx, s, 70, y, 760, { size, family: fam, weight: w, color: '#FFFFFF', align: 'left' });
        y += size + 34;
      }
      ctx.restore();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(950, 1560, 190, 170);
      ctx.fillStyle = INK;
      const rand = rng(5);
      for (let x = 966; x < 1124; ) {
        const w = 2 + ((rand() * 5) | 0);
        ctx.fillRect(x, 1576, w, 108);
        x += w + 2 + ((rand() * 4) | 0);
      }
      text(ctx, upper(t.booth).slice(0, 14), 1045, 1708, 170, { size: 16, family: SANS, weight: 800, color: INK, spacing: 2 });
      return slots;
    },
  },
  {
    id: 'instax-duo',
    name: 'Instax Duo',
    cats: ['besar', 'tren'],
    photoCount: 2,
    draw(ctx, t) {
      bg(ctx, '#BFE3F5');
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      for (let y = 30; y < H; y += 80) for (let x = (y / 80) % 2 ? 70 : 30; x < W; x += 80) {
        ctx.beginPath();
        ctx.arc(x, y, 9, 0, Math.PI * 2);
        ctx.fill();
      }
      const cards = [
        { cx: 340, cy: 760, rot: -0.07 },
        { cx: 860, cy: 1000, rot: 0.06 },
      ];
      const slots = cards.map((c, i) => tiltCard(ctx, { cx: c.cx, cy: c.cy, cw: 500, ch: 800, rot: c.rot, pad: 36, padBottom: 170, photo: i }));
      punch(ctx, slots, { r: 2, width: 0 });
      cards.forEach((c, i) => {
        tape(ctx, ...onCard(c.cx, c.cy, c.rot, 0, -400), 170, 48, c.rot + (i ? -0.2 : 0.15), i ? 'rgba(255,140,198,.8)' : 'rgba(200,245,96,.85)');
        const [x, y] = onCard(c.cx, c.cy, c.rot, 0, 315);
        rotText(ctx, i ? t.date : t.event || t.booth, x, y, c.rot, 420, i ? { size: 30, family: SANS, weight: 700, color: '#3B6E8F' } : { size: 64, family: SCRIPT, weight: 400, color: '#2C4F67' });
      });
      heart(ctx, 1010, 360, 46, '#FF8CC6');
      star(ctx, 160, 1420, 40, '#FFD23F');
      sparkle(ctx, 1080, 1620, 34, '#FFFFFF');
      text(ctx, 'best day ever', 300, 1600, 500, { size: 80, family: SCRIPT, weight: 400, color: '#2C4F67' });
      text(ctx, t.event ? upper(t.booth) : '', 300, 1690, 500, { size: 22, family: SANS, weight: 800, color: '#3B6E8F', spacing: 6 });
      return slots;
    },
  },
  {
    id: 'polaroid-tilt',
    name: 'Polaroid Miring',
    cats: ['besar', 'tren'],
    photoCount: 1,
    draw(ctx, t) {
      bg(ctx, '#FFD6E5');
      ctx.strokeStyle = 'rgba(232,121,154,.35)';
      ctx.lineWidth = 3;
      for (let y = 60; y < H; y += 60) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
      const c = { cx: 600, cy: 830, rot: -0.045 };
      const slots = [tiltCard(ctx, { cx: c.cx, cy: c.cy, cw: 960, ch: 1200, rot: c.rot, pad: 56, padBottom: 250, photo: 0 })];
      punch(ctx, slots, { r: 2, width: 0 });
      tape(ctx, ...onCard(c.cx, c.cy, c.rot, -380, -590), 220, 60, -0.6, 'rgba(255,210,63,.85)');
      tape(ctx, ...onCard(c.cx, c.cy, c.rot, 380, -590), 220, 60, 0.55, 'rgba(124,199,255,.85)');
      const [x, y] = onCard(c.cx, c.cy, c.rot, 0, 470);
      rotText(ctx, t.event || t.booth, x, y, c.rot, 820, { size: 104, family: SCRIPT, weight: 400, color: '#3A2F3F' });
      rotText(ctx, t.date, ...onCard(c.cx, c.cy, c.rot, 0, 555), c.rot, 820, { size: 28, family: SANS, weight: 700, color: '#8A7A8F', spacing: 3 });
      for (const [hx, hy, s] of [[130, 1580, 40], [1060, 1520, 52], [960, 1690, 30]]) heart(ctx, hx, hy, s, '#E8799A');
      star(ctx, 300, 1690, 34, '#FFFFFF', '#E8799A');
      text(ctx, t.event ? upper(t.booth) : 'XOXO', 600, 1640, 500, { size: 30, family: SANS, weight: 800, color: '#C2557A', spacing: 10 });
      return slots;
    },
  },
  {
    id: 'natal',
    name: 'Natal Ceria',
    cats: ['strip', 'acara'],
    photoCount: 4,
    draw(ctx, t) {
      bg(ctx, '#1F5E3B');
      const rand = rng(1225);
      for (let i = 0; i < 70; i++) snowflake(ctx, rand() * W, rand() * H, 8 + rand() * 18, 'rgba(255,255,255,.35)');
      const slots = twoStrips(4, { mx: 56, top: 130, sh: 320, gap: 34 });
      punch(ctx, slots, { r: 16, stroke: '#F4F1EA', width: 12 });
      for (const k of [0, 1]) {
        const cx = k * 600 + 300;
        ctx.strokeStyle = '#E8C66A';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(k * 600 + 30, 40);
        ctx.quadraticCurveTo(cx, 110, k * 600 + 570, 40);
        ctx.stroke();
        const cols = ['#D7263D', '#E8C66A', '#FFFFFF', '#D7263D', '#E8C66A'];
        cols.forEach((c, i) => {
          const x = k * 600 + 90 + i * 105;
          const y = 40 + 70 * (1 - Math.pow((x - cx) / 270, 2)) - 4;
          ctx.fillStyle = c;
          ctx.beginPath();
          ctx.arc(x, y + 20, 18, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#E8C66A';
          ctx.fillRect(x - 6, y - 2, 12, 8);
        });
        text(ctx, 'Merry Christmas', cx, 1600, 500, { size: 80, family: SCRIPT, weight: 400, color: '#F4F1EA' });
        text(ctx, upper(t.event || t.booth), cx, 1675, 480, { size: 26, family: SANS, weight: 800, color: '#E8C66A', spacing: 6 });
        text(ctx, t.date, cx, 1725, 480, { size: 20, family: SANS, weight: 600, color: '#CFE3D5', spacing: 2 });
      }
      cutLine(ctx, 'rgba(244,241,234,.35)');
      return slots;
    },
  },
  {
    id: 'tahun-baru',
    name: 'Tahun Baru',
    cats: ['grid', 'acara'],
    photoCount: 4,
    draw(ctx, t) {
      bg(ctx, '#14183A');
      firework(ctx, 170, 170, 130, '#E8C66A', 1);
      firework(ctx, 1040, 230, 110, '#FF8CC6', 2);
      firework(ctx, 1080, 1600, 120, '#7CC7FF', 3);
      const rand = rng(31);
      for (let i = 0; i < 40; i++) sparkle(ctx, rand() * W, rand() * H, 4 + rand() * 10, 'rgba(232,198,106,.7)');
      text(ctx, 'HAPPY NEW YEAR', W / 2, 110, 900, { size: 56, color: '#E8C66A', spacing: 12 });
      text(ctx, String(nextYear()), W / 2, 230, 900, { size: 150, color: '#FFFFFF', spacing: 6 });
      const slots = grid(90, 360, 1020, 1080, 2, 2, 36);
      punch(ctx, slots, { r: 20, stroke: '#E8C66A', width: 8 });
      text(ctx, t.event || t.booth, W / 2, 1560, 900, { size: 84, family: SCRIPT, weight: 400, color: '#E8C66A' });
      text(ctx, t.date, W / 2, 1660, 900, { size: 26, family: SANS, weight: 700, color: '#C9CCE8', spacing: 4 });
      return slots;
    },
  },
  {
    id: 'wisuda',
    name: 'Wisuda',
    cats: ['acara'],
    photoCount: 3,
    draw(ctx, t) {
      bg(ctx, '#1D2B53');
      const gold = '#D9B45B';
      ctx.strokeStyle = gold;
      ctx.lineWidth = 4;
      ctx.strokeRect(36, 36, W - 72, H - 72);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(50, 50, W - 100, H - 100);
      const slots = [{ x: 90, y: 110, w: 1020, h: 700, photo: 0 }, ...grid(90, 850, 1020, 500, 2, 1, 36).map((s, i) => ({ ...s, photo: i + 1 }))];
      punch(ctx, slots, { r: 8, stroke: gold, width: 6 });
      mortarboard(ctx, W / 2, 1405, 54, gold, '#F4EBD0');
      for (const d of [-1, 1]) {
        ctx.fillStyle = gold;
        ctx.fillRect(W / 2 + d * 90 - (d < 0 ? 220 : 0), 1418, 220, 3);
        sparkle(ctx, W / 2 + d * 340, 1419, 16, gold);
      }
      text(ctx, 'Selamat Wisuda', W / 2, 1540, 900, { size: 104, family: SCRIPT, weight: 400, color: gold });
      text(ctx, t.event || t.booth, W / 2, 1645, 900, { size: 34, family: SERIF, weight: 600, color: '#FFFFFF', spacing: 2 });
      text(ctx, t.date, W / 2, 1705, 900, { size: 22, family: SANS, weight: 700, color: '#AEB8D6', spacing: 4 });
      return slots;
    },
  },
  {
    id: 'lebaran',
    name: 'Hari Raya',
    cats: ['grid', 'acara'],
    photoCount: 4,
    draw(ctx, t) {
      bg(ctx, '#0F5C4B');
      const gold = '#E2C16E';
      ctx.strokeStyle = 'rgba(226,193,110,.16)';
      ctx.lineWidth = 2;
      for (let y = 0; y < H; y += 100) for (let x = (y / 100) % 2 ? 50 : 0; x < W; x += 100) {
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (Math.PI / 4) * i;
          const r = i % 2 ? 18 : 34;
          ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.stroke();
      }
      crescent(ctx, 600, 130, 70, gold);
      star(ctx, 650, 105, 18, gold, null);
      for (const [x, len] of [[140, 120], [260, 70], [940, 70], [1060, 120]]) {
        ctx.strokeStyle = gold;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, len);
        ctx.stroke();
        ketupat(ctx, x, len + 28, 40, '#E9D79A', '#2E7D5B');
      }
      const slots = grid(100, 290, 1000, 1110, 2, 2, 40);
      punch(ctx, slots, { r: 0, stroke: gold, width: 8, shape: 'arch' });
      text(ctx, 'Selamat Hari Raya', W / 2, 1520, 1000, { size: 96, family: SCRIPT, weight: 400, color: gold });
      text(ctx, 'Mohon Maaf Lahir & Batin', W / 2, 1615, 900, { size: 32, family: SERIF, weight: 600, color: '#F4EBD0', spacing: 2 });
      text(ctx, (t.event ? t.event + ' · ' : '') + t.date, W / 2, 1690, 1000, { size: 24, family: SANS, weight: 700, color: '#BFD9CF', spacing: 3 });
      return slots;
    },
  },
];
