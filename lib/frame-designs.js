// frame-designs.js — koleksi frame bawaan (4R potret 1200×1800 px, 300 dpi).
// Setiap frame menggambar latar + hiasan, lalu "melubangi" slot foto (transparan), lalu teks.
// Teks: t = { title, subtitle, event, booth, date }.

const W = 1200, H = 1800, INK = '#16131F';

export const FRAME_CATEGORIES = [
  { id: 'all', name: 'Semua' },
  { id: 'grid', name: 'Grid' },
  { id: 'strip', name: 'Strip' },
  { id: 'besar', name: 'Foto besar' },
  { id: 'acara', name: 'Wedding & acara' },
];

export const FRAME_FONTS = ['800 60px "Bricolage Grotesque"', '700 30px "Plus Jakarta Sans"', '400 80px "Great Vibes"', '600 30px "Playfair Display"'];

// ---------- alat gambar ----------
function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function bg(ctx, c) {
  ctx.fillStyle = c;
  ctx.fillRect(0, 0, W, H);
}
// Lubangi slot: garis tepi (setengah lebarnya terlihat), lalu isi slot dibuat transparan.
function punch(ctx, slots, { r = 24, stroke = INK, width = 10 } = {}) {
  for (const s of slots) {
    ctx.save();
    rr(ctx, s.x, s.y, s.w, s.h, r);
    if (width) {
      ctx.lineWidth = width;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
    ctx.clip();
    ctx.clearRect(s.x - 20, s.y - 20, s.w + 40, s.h + 40);
    ctx.restore();
  }
}
function text(ctx, str, x, y, maxW, { size = 60, family = 'Bricolage Grotesque', weight = 800, color = INK, align = 'center', spacing = 0, min = 18 } = {}) {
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
function star(ctx, cx, cy, r, fill, stroke = INK, lw = 3) {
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
function heart(ctx, cx, cy, s, fill) {
  ctx.beginPath();
  ctx.moveTo(cx, cy + s * 0.35);
  ctx.bezierCurveTo(cx - s, cy - s * 0.25, cx - s * 0.45, cy - s, cx, cy - s * 0.45);
  ctx.bezierCurveTo(cx + s * 0.45, cy - s, cx + s, cy - s * 0.25, cx, cy + s * 0.35);
  ctx.fillStyle = fill;
  ctx.fill();
}
function rng(seed) {
  let x = seed >>> 0 || 1;
  return () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296);
}
function confetti(ctx, seed, n, colors) {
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
function grid(x, y, w, h, cols, rows, gap) {
  const sw = (w - gap * (cols - 1)) / cols, sh = (h - gap * (rows - 1)) / rows;
  const out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push({ x: x + c * (sw + gap), y: y + r * (sh + gap), w: sw, h: sh, photo: r * cols + c });
  return out;
}
// Dua strip identik berdampingan di kertas 4R (dipotong jadi dua setelah dicetak).
function twoStrips(n, { mx, top, sh, gap }) {
  const out = [];
  for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) out.push({ x: k * 600 + mx, y: top + i * (sh + gap), w: 600 - 2 * mx, h: sh, photo: i });
  return out;
}
function cutLine(ctx, color) {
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

// ---------- koleksi ----------
export const BUILTIN_FRAMES = [
  {
    id: 'grid4',
    name: 'Pop Grid',
    cats: ['grid'],
    photoCount: 4,
    draw(ctx, t) {
      bg(ctx, '#EDE7FF');
      const slots = grid(64, 64, W - 128, 1316, 2, 2, 36);
      star(ctx, W - 92, 1520, 46, '#FFD23F');
      star(ctx, 96, 1660, 30, '#FF5CA8');
      punch(ctx, slots, { r: 28 });
      text(ctx, t.title, W / 2, 1540, W - 280, { size: 96 });
      text(ctx, t.subtitle, W / 2, 1650, W - 280, { size: 34, family: 'Plus Jakarta Sans', weight: 700, color: '#4A4560' });
      return slots;
    },
  },
  {
    id: 'strip4',
    name: 'Pop Strip',
    cats: ['strip'],
    photoCount: 4,
    draw(ctx, t) {
      bg(ctx, '#FF8CC6');
      ctx.fillStyle = '#C8F560';
      ctx.fillRect(600, 0, 600, H);
      const slots = twoStrips(4, { mx: 44, top: 44, sh: 330, gap: 26 });
      punch(ctx, slots, { r: 18 });
      for (const k of [0, 1]) {
        text(ctx, t.title, k * 600 + 300, 1560, 470, { size: 64 });
        text(ctx, t.date, k * 600 + 300, 1650, 470, { size: 28, family: 'Plus Jakarta Sans', weight: 700, color: '#4A4560' });
        star(ctx, k * 600 + 540, 1720, 22, '#FFD23F');
      }
      cutLine(ctx, 'rgba(22,19,31,.35)');
      return slots;
    },
  },
  {
    id: 'single',
    name: 'Pop Besar',
    cats: ['besar'],
    photoCount: 1,
    draw(ctx, t) {
      bg(ctx, '#FFD23F');
      const slots = [{ x: 70, y: 70, w: W - 140, h: 1380, photo: 0 }];
      star(ctx, W - 110, 1560, 44, '#FF5CA8');
      star(ctx, 120, 1690, 26, '#7CC7FF');
      punch(ctx, slots, { r: 34 });
      text(ctx, t.title, W / 2, 1570, W - 320, { size: 96 });
      text(ctx, t.subtitle, W / 2, 1680, W - 320, { size: 34, family: 'Plus Jakarta Sans', weight: 700, color: '#4A4560' });
      return slots;
    },
  },
  {
    id: 'trio',
    name: 'Pop Trio',
    cats: ['grid'],
    photoCount: 3,
    draw(ctx, t) {
      bg(ctx, '#7CC7FF');
      const slots = [{ x: 64, y: 64, w: W - 128, h: 820, photo: 0 }, ...grid(64, 918, W - 128, 520, 2, 1, 34).map((s, i) => ({ ...s, photo: i + 1 }))];
      star(ctx, 110, 1630, 38, '#FFD23F');
      punch(ctx, slots, { r: 28 });
      text(ctx, t.title, W / 2, 1560, W - 300, { size: 92 });
      text(ctx, t.subtitle, W / 2, 1665, W - 300, { size: 32, family: 'Plus Jakarta Sans', weight: 700, color: INK });
      return slots;
    },
  },
  {
    id: 'grid6',
    name: 'Pop Grid 6',
    cats: ['grid'],
    photoCount: 6,
    draw(ctx, t) {
      bg(ctx, '#C8F560');
      const slots = grid(60, 60, W - 120, 1440, 2, 3, 30);
      star(ctx, W - 96, 1600, 40, '#FF5CA8');
      star(ctx, 92, 1700, 26, '#7CC7FF');
      punch(ctx, slots, { r: 24 });
      text(ctx, t.title, W / 2, 1600, W - 300, { size: 84 });
      text(ctx, t.subtitle, W / 2, 1700, W - 300, { size: 30, family: 'Plus Jakarta Sans', weight: 700, color: '#2E3A10' });
      return slots;
    },
  },
  {
    id: 'film',
    name: 'Film Klasik',
    cats: ['strip'],
    photoCount: 4,
    draw(ctx, t) {
      bg(ctx, '#111014');
      ctx.fillStyle = '#F4F1EA';
      for (const k of [0, 1]) {
        for (let y = 26; y < H - 30; y += 62) {
          rr(ctx, k * 600 + 18, y, 24, 34, 6);
          ctx.fill();
          rr(ctx, k * 600 + 558, y, 24, 34, 6);
          ctx.fill();
        }
      }
      const slots = twoStrips(4, { mx: 70, top: 80, sh: 330, gap: 30 });
      punch(ctx, slots, { r: 6, width: 0 });
      for (const k of [0, 1]) {
        text(ctx, (t.title || '').toUpperCase(), k * 600 + 300, 1580, 440, { size: 46, color: '#F4F1EA', spacing: 6 });
        text(ctx, t.date, k * 600 + 300, 1660, 440, { size: 26, family: 'Plus Jakarta Sans', weight: 700, color: '#C8F560', spacing: 2 });
      }
      cutLine(ctx, 'rgba(244,241,234,.35)');
      return slots;
    },
  },
  {
    id: 'polaroid',
    name: 'Polaroid',
    cats: ['besar'],
    photoCount: 1,
    draw(ctx, t) {
      bg(ctx, '#EFE6D8');
      ctx.fillStyle = 'rgba(22,19,31,.18)';
      ctx.fillRect(126, 136, 980, 1440);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(110, 120, 980, 1440);
      const slots = [{ x: 160, y: 170, w: 880, h: 1060, photo: 0 }];
      punch(ctx, slots, { r: 0, width: 0 });
      text(ctx, t.event || t.booth, W / 2, 1360, 820, { size: 120, family: 'Great Vibes', weight: 400, color: '#2A2530' });
      text(ctx, t.date, W / 2, 1480, 820, { size: 30, family: 'Plus Jakarta Sans', weight: 600, color: '#8A8090', spacing: 3 });
      text(ctx, t.event ? t.booth : '', W / 2, 1680, 820, { size: 28, family: 'Plus Jakarta Sans', weight: 700, color: '#8A8090', spacing: 6 });
      ctx.save();
      ctx.translate(W / 2, 150);
      ctx.rotate(-0.06);
      ctx.fillStyle = 'rgba(255,210,63,.78)';
      ctx.fillRect(-120, -26, 240, 56);
      ctx.restore();
      return slots;
    },
  },
  {
    id: 'minimal',
    name: 'Minimal Putih',
    cats: ['grid'],
    photoCount: 4,
    draw(ctx, t) {
      bg(ctx, '#FFFFFF');
      const slots = grid(90, 90, W - 180, 1370, 2, 2, 40);
      punch(ctx, slots, { r: 0, width: 4, stroke: '#16131F' });
      ctx.fillStyle = INK;
      ctx.fillRect(W / 2 - 60, 1540, 120, 3);
      text(ctx, (t.title || '').toUpperCase(), W / 2, 1610, W - 260, { size: 52, family: 'Plus Jakarta Sans', weight: 800, spacing: 10 });
      text(ctx, t.subtitle, W / 2, 1690, W - 260, { size: 28, family: 'Plus Jakarta Sans', weight: 600, color: '#77727F', spacing: 3 });
      return slots;
    },
  },
  {
    id: 'wedding',
    name: 'Wedding Elegan',
    cats: ['acara'],
    photoCount: 3,
    draw(ctx, t) {
      const gold = '#B08D57';
      bg(ctx, '#F7F1E8');
      ctx.strokeStyle = gold;
      ctx.lineWidth = 3;
      ctx.strokeRect(36, 36, W - 72, H - 72);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(52, 52, W - 104, H - 104);
      const slots = [{ x: 110, y: 120, w: 980, h: 720, photo: 0 }, ...grid(110, 872, 980, 520, 2, 1, 36).map((s, i) => ({ ...s, photo: i + 1 }))];
      punch(ctx, slots, { r: 6, width: 6, stroke: gold });
      text(ctx, t.event || 'Our Wedding', W / 2, 1530, W - 260, { size: 120, family: 'Great Vibes', weight: 400, color: '#7A5C30' });
      ctx.fillStyle = gold;
      ctx.fillRect(W / 2 - 180, 1622, 130, 2);
      ctx.fillRect(W / 2 + 50, 1622, 130, 2);
      ctx.save();
      ctx.translate(W / 2, 1623);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-7, -7, 14, 14);
      ctx.restore();
      text(ctx, (t.date || '').toUpperCase(), W / 2, 1675, W - 300, { size: 26, family: 'Playfair Display', weight: 600, color: '#7A5C30', spacing: 5 });
      return slots;
    },
  },
  {
    id: 'wedding-strip',
    name: 'Wedding Strip',
    cats: ['strip', 'acara'],
    photoCount: 3,
    draw(ctx, t) {
      const gold = '#B08D57';
      bg(ctx, '#F7F1E8');
      ctx.strokeStyle = gold;
      for (const k of [0, 1]) {
        ctx.lineWidth = 2;
        ctx.strokeRect(k * 600 + 26, 26, 548, H - 52);
      }
      const slots = twoStrips(3, { mx: 60, top: 70, sh: 400, gap: 28 });
      punch(ctx, slots, { r: 4, width: 5, stroke: gold });
      for (const k of [0, 1]) {
        text(ctx, t.event || 'Our Wedding', k * 600 + 300, 1470, 480, { size: 92, family: 'Great Vibes', weight: 400, color: '#7A5C30' });
        text(ctx, (t.date || '').toUpperCase(), k * 600 + 300, 1600, 470, { size: 22, family: 'Playfair Display', weight: 600, color: '#7A5C30', spacing: 4 });
        heart(ctx, k * 600 + 300, 1690, 22, gold);
      }
      cutLine(ctx, 'rgba(176,141,87,.5)');
      return slots;
    },
  },
  {
    id: 'korea',
    name: 'Pastel Korea',
    cats: ['grid', 'acara'],
    photoCount: 4,
    draw(ctx, t) {
      bg(ctx, '#FFE4EF');
      const rand = rng(7);
      for (let i = 0; i < 46; i++) {
        const x = rand() * W, y = rand() * H, c = ['#FFB3D1', '#B9DCFF', '#FFF0A6', '#D9C9FF'][i % 4];
        if (i % 2) heart(ctx, x, y, 16 + rand() * 12, c);
        else star(ctx, x, y, 12 + rand() * 10, c, null);
      }
      const slots = grid(80, 80, W - 160, 1360, 2, 2, 40);
      punch(ctx, slots, { r: 40, width: 22, stroke: '#FFFFFF' });
      text(ctx, t.title, W / 2, 1580, W - 300, { size: 88, color: '#E0408F' });
      text(ctx, t.subtitle, W / 2, 1680, W - 300, { size: 30, family: 'Plus Jakarta Sans', weight: 700, color: '#8C6E8C' });
      heart(ctx, 170, 1585, 26, '#FF8CC6');
      heart(ctx, W - 170, 1585, 26, '#FF8CC6');
      return slots;
    },
  },
  {
    id: 'retro',
    name: 'Retro Gelap',
    cats: ['grid'],
    photoCount: 4,
    draw(ctx, t) {
      bg(ctx, '#16131F');
      const slots = grid(70, 110, W - 140, 1320, 2, 2, 40);
      star(ctx, W - 100, 1610, 40, '#C8F560', null);
      star(ctx, 96, 1700, 24, '#FF5CA8', null);
      punch(ctx, slots, { r: 22, width: 12, stroke: '#FF5CA8' });
      ctx.fillStyle = '#FF3B3B';
      ctx.beginPath();
      ctx.arc(92, 62, 12, 0, Math.PI * 2);
      ctx.fill();
      text(ctx, 'REC', 150, 63, 120, { size: 30, family: 'Plus Jakarta Sans', weight: 800, color: '#FFFFFF', align: 'center', spacing: 3 });
      text(ctx, t.date, W - 80, 63, 500, { size: 28, family: 'Plus Jakarta Sans', weight: 700, color: '#C8F560', align: 'right' });
      text(ctx, t.title, W / 2, 1580, W - 300, { size: 92, color: '#C8F560' });
      text(ctx, t.event ? t.booth : '', W / 2, 1680, W - 300, { size: 30, family: 'Plus Jakarta Sans', weight: 700, color: '#FFFFFF', spacing: 3 });
      return slots;
    },
  },
  {
    id: 'birthday',
    name: 'Ulang Tahun',
    cats: ['acara'],
    photoCount: 3,
    draw(ctx, t) {
      bg(ctx, '#FFF6E5');
      confetti(ctx, 11, 140, ['#FF5CA8', '#7CC7FF', '#C8F560', '#FFD23F', '#B58CFF']);
      const slots = [{ x: 70, y: 70, w: W - 140, h: 800, photo: 0 }, ...grid(70, 904, W - 140, 540, 2, 1, 34).map((s, i) => ({ ...s, photo: i + 1 }))];
      punch(ctx, slots, { r: 28, width: 10 });
      ctx.fillStyle = '#FFF6E5';
      rr(ctx, 120, 1500, W - 240, 230, 40);
      ctx.fill();
      text(ctx, t.event || 'Happy Birthday!', W / 2, 1580, W - 300, { size: 92, color: '#E0408F' });
      text(ctx, t.date, W / 2, 1680, W - 300, { size: 30, family: 'Plus Jakarta Sans', weight: 700, color: INK });
      return slots;
    },
  },
];
