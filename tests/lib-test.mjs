// Uji modul filter, deteksi slot frame, dan ZIP (tanpa browser).
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { identityHald, lutFromHald, applyLut, builtinLut, BUILTIN_FILTERS } from '../lib/filters.js';
import { detectSlots, coverRect } from '../lib/frames.js';
import { makeZip } from '../lib/zip.js';

let failures = 0;
const check = (c, m) => {
  console.log(c ? '  ok   ' : '  GAGAL', m);
  if (!c) failures++;
};

console.log('== Filter');
{
  const lut = lutFromHald(identityHald(8));
  check(lut.size === 64, 'HALD level 8 → kubus 64');
  const img = { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4) };
  for (let i = 0; i < img.data.length; i++) img.data[i] = (i * 37) % 256;
  const before = Uint8ClampedArray.from(img.data);
  applyLut(img, lut);
  let maxDiff = 0;
  for (let i = 0; i < before.length; i++) if (i % 4 !== 3) maxDiff = Math.max(maxDiff, Math.abs(before[i] - img.data[i]));
  check(maxDiff <= 1, `LUT identitas tidak mengubah warna (selisih maks ${maxDiff})`);

  for (const f of BUILTIN_FILTERS.filter((x) => x.fn)) {
    const l = builtinLut(f.id);
    const ok = l && l.data.every((v) => v >= 0 && v <= 1 && Number.isFinite(v));
    check(ok, `filter ${f.name}: nilai valid`);
  }
  const mono = builtinLut('mono-noir');
  const px = { width: 1, height: 1, data: new Uint8ClampedArray([200, 40, 90, 255]) };
  applyLut(px, mono);
  check(px.data[0] === px.data[1] && px.data[1] === px.data[2], 'Mono Noir menghasilkan abu-abu');
  const warm = builtinLut('warm-film');
  const grey = { width: 1, height: 1, data: new Uint8ClampedArray([128, 128, 128, 255]) };
  applyLut(grey, warm);
  check(grey.data[0] > grey.data[2], 'Warm Film membuat abu-abu lebih hangat (R > B)');
  const t0 = performance.now();
  const big = { width: 1500, height: 1000, data: new Uint8ClampedArray(1500 * 1000 * 4).fill(120) };
  applyLut(big, warm);
  console.log(`  info  1,5 MP difilter dalam ${Math.round(performance.now() - t0)} ms (Node, CPU server)`);
}

console.log('== Deteksi slot frame');
{
  const W = 1200, H = 1800;
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  const holes = [
    { x: 600 + 30, y: 60, w: 520, h: 600 },
    { x: 60, y: 60, w: 500, h: 600 },
    { x: 60, y: 720, w: 500, h: 600 },
    { x: 630, y: 720, w: 520, h: 600 },
  ];
  for (const h of holes) for (let y = h.y; y < h.y + h.h; y++) for (let x = h.x; x < h.x + h.w; x++) data[(y * W + x) * 4 + 3] = 0;
  // noda transparan kecil yang harus diabaikan
  for (let y = 1700; y < 1710; y++) for (let x = 100; x < 110; x++) data[(y * W + x) * 4 + 3] = 0;
  const slots = detectSlots({ width: W, height: H, data });
  check(slots.length === 4, `4 slot terdeteksi (dapat ${slots.length})`);
  const near = (a, b) => Math.abs(a - b) <= 8;
  check(near(slots[0].x, 60) && near(slots[0].y, 60), 'slot 1 = kiri atas');
  check(near(slots[1].x, 630) && near(slots[1].y, 60), 'slot 2 = kanan atas');
  check(near(slots[2].x, 60) && near(slots[2].y, 720), 'slot 3 = kiri bawah');
  check(near(slots[3].w, 520) && near(slots[3].h, 600), 'ukuran slot 4 tepat');
  const c = coverRect(6000, 4000, { w: 500, h: 600 });
  check(Math.abs(c.sw / c.sh - 500 / 600) < 1e-9 && c.sy === 0, 'potong cover menjaga rasio slot');
}

console.log('== ZIP');
{
  const a = new TextEncoder().encode('halo photobooth');
  const b = new Uint8Array(70000).map((_, i) => (i * 7) & 255);
  const zip = makeZip([{ name: 'foto-1.txt', bytes: a }, { name: 'foto-2.bin', bytes: b }]);
  writeFileSync('/tmp/uji.zip', zip);
  const out = execFileSync('python3', ['-c', "import zipfile;z=zipfile.ZipFile('/tmp/uji.zip');print(z.testzip());print(len(z.read('foto-2.bin')))"]).toString().trim().split('\n');
  check(out[0] === 'None', 'ZIP valid (CRC cocok)');
  check(out[1] === '70000', 'isi file utuh');
}

console.log(failures ? `\n${failures} pemeriksaan GAGAL` : '\nSemua pemeriksaan lolos');
process.exit(failures ? 1 : 0);
