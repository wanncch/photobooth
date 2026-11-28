// compose.js — menggabungkan foto + filter + frame di canvas (khusus browser).

import { applyLut } from './filters.js';
import { BUILTIN_FRAMES, FRAME_FONTS, detectSlots, coverRect } from './frames.js';

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// Siapkan frame: { id, name, w, h, slots, photoCount, overlay(canvas) }
export async function prepareFrame(def, texts) {
  if (def.kind === 'upload') {
    const bmp = await createImageBitmap(def.blob);
    const c = makeCanvas(bmp.width, bmp.height);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0);
    const slots = detectSlots(ctx.getImageData(0, 0, c.width, c.height));
    return { id: def.id, name: def.name, w: c.width, h: c.height, slots, photoCount: slots.length, overlay: c };
  }
  const b = BUILTIN_FRAMES.find((f) => f.id === def.id);
  if (document.fonts) await Promise.all(FRAME_FONTS.map((f) => document.fonts.load(f).catch(() => {})));
  const c = makeCanvas(1200, 1800);
  const ctx = c.getContext('2d');
  const slots = b.draw(ctx, texts);
  return { id: b.id, name: b.name, w: 1200, h: 1800, slots, photoCount: b.photoCount, overlay: c };
}

// Gambar satu foto ke dalam slot (cover), filter diterapkan di ukuran slot agar cepat.
function drawIntoSlot(ctx, bmp, slot, lut) {
  const w = Math.round(slot.w), h = Math.round(slot.h);
  const off = makeCanvas(w, h);
  const octx = off.getContext('2d', { willReadFrequently: !!lut });
  const r = coverRect(bmp.width, bmp.height, { w, h });
  octx.drawImage(bmp, r.sx, r.sy, r.sw, r.sh, 0, 0, w, h);
  if (lut) {
    const img = octx.getImageData(0, 0, w, h);
    applyLut(img, lut);
    octx.putImageData(img, 0, 0);
  }
  if (slot.rot) {
    // slot miring: gambar diputar di titik tengahnya, sedikit dilebihkan supaya tepinya tidak berceleh
    ctx.save();
    ctx.translate(slot.x + slot.w / 2, slot.y + slot.h / 2);
    ctx.rotate(slot.rot);
    ctx.drawImage(off, -w / 2 - 3, -h / 2 - 3, w + 6, h + 6);
    ctx.restore();
  } else ctx.drawImage(off, slot.x, slot.y);
}

function placeholder(ctx, slot, n) {
  ctx.save();
  if (slot.rot) {
    ctx.translate(slot.x + slot.w / 2, slot.y + slot.h / 2);
    ctx.rotate(slot.rot);
    ctx.translate(-(slot.x + slot.w / 2), -(slot.y + slot.h / 2));
  }
  ctx.fillStyle = '#D9D2F2';
  ctx.fillRect(slot.x - 3, slot.y - 3, slot.w + 6, slot.h + 6);
  ctx.fillStyle = '#6B6582';
  ctx.font = `800 ${Math.round(Math.min(slot.w, slot.h) * 0.22)}px "Bricolage Grotesque", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(n), slot.x + slot.w / 2, slot.y + slot.h / 2);
  ctx.restore();
}

// photos: array ImageBitmap (indeks = nomor foto di frame). Mengembalikan canvas hasil.
export function composite(frame, photos, lut, { scale = 1 } = {}) {
  const c = makeCanvas(Math.round(frame.w * scale), Math.round(frame.h * scale));
  const ctx = c.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, frame.w, frame.h);
  for (const s of frame.slots) {
    const bmp = photos[s.photo];
    const slot = scale === 1 ? s : { ...s };
    if (bmp) {
      if (scale === 1) drawIntoSlot(ctx, bmp, slot, lut);
      else {
        // pratinjau: gambar di resolusi kecil supaya cepat
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        drawIntoSlot(ctx, bmp, { ...s, x: s.x * scale, y: s.y * scale, w: s.w * scale, h: s.h * scale }, lut);
        ctx.restore();
      }
    } else placeholder(ctx, s, s.photo + 1);
  }
  ctx.drawImage(frame.overlay, 0, 0, frame.w, frame.h);
  return c;
}

// Foto per lembar yang sudah difilter, sisi terpanjang maksimal maxEdge.
export async function gradeToBlob(bmp, lut, { maxEdge = 3000, quality = 0.92 } = {}) {
  const s = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * s), h = Math.round(bmp.height * s);
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: !!lut });
  ctx.drawImage(bmp, 0, 0, w, h);
  if (lut) {
    // diproses per pita supaya tablet tidak tersendat
    const band = 256;
    for (let y = 0; y < h; y += band) {
      const bh = Math.min(band, h - y);
      const img = ctx.getImageData(0, y, w, bh);
      applyLut(img, lut);
      ctx.putImageData(img, 0, y);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  return canvasToBlob(c, quality);
}

export function canvasToBlob(c, quality = 0.92) {
  return new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
}

export async function thumbBitmap(bmp, maxEdge = 360) {
  const s = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
  return createImageBitmap(bmp, { resizeWidth: Math.round(bmp.width * s), resizeHeight: Math.round(bmp.height * s), resizeQuality: 'medium' });
}
