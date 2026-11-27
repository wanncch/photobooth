// Uji setelan kamera: format nilai, urutan pilihan, dan cara mengubah (langsung lalu bertahap).
import assert from 'node:assert/strict';
import { describeSettings, neighbor, demoProps } from '../lib/camera-settings.js';
import { BoothCamera } from '../booth/camera.js';

const list = describeSettings(demoProps());
const get = (k) => list.find((s) => s.key === k);
assert.equal(get('mode').display, 'M · Manual');
assert.equal(get('mode').settable, false);
assert.equal(get('fnumber').display, 'f/4.0');
assert.equal(get('shutter').display, '1/125');
assert.deepEqual(get('shutter').options.slice(0, 2).map((o) => o.label), ['1/4000', '1/2000']);
assert.equal(get('iso').options[0].label, 'Auto');
assert.equal(get('ev').display, '+0.3');
assert.equal(neighbor(get('fnumber'), -1), 350);
assert.equal(neighbor({ value: 1, options: [{ value: 1 }] }, 1), null);
console.log('  ✓ format & urutan setelan');

// kamera tiruan: menolak SetControlDeviceA, hanya bisa digeser; arah 0x01 justru MENURUNKAN indeks
function fakeCam({ acceptAbsolute = false, inverted = true, frozen = false } = {}) {
  const opts = [180, 200, 280, 350, 400, 450, 500, 560];
  let idx = 4;
  const calls = [];
  return {
    calls,
    get value() { return opts[idx]; },
    readProps: async () => new Map([[0x5007, { code: 0x5007, type: 4, getSet: 1, enabled: 1, value: opts[idx], options: opts }]]),
    setProp: async (code, v) => { calls.push(['A', v]); if (acceptAbsolute && opts.includes(v)) idx = opts.indexOf(v); return { ok: true }; },
    stepProp: async (code, up) => { calls.push(['B', up]); if (!frozen) idx = Math.max(0, Math.min(opts.length - 1, idx + ((up !== inverted) ? 1 : -1))); return { ok: true }; },
  };
}
async function run(cam, target) {
  const bc = new BoothCamera({ log: () => {} });
  Object.assign(bc, { mode: 'usb', state: 'ok', cam });
  return bc.changeSetting('fnumber', target);
}
{
  const cam = fakeCam({ acceptAbsolute: true });
  await run(cam, 560);
  assert.equal(cam.value, 560);
  assert.equal(cam.calls.filter((c) => c[0] === 'B').length, 0);
  console.log('  ✓ langsung (SetControlDeviceA) kalau kamera mau');
}
{
  const cam = fakeCam({ inverted: true });
  await run(cam, 560);
  assert.equal(cam.value, 560);
  const cam2 = fakeCam({ inverted: false });
  await run(cam2, 200);
  assert.equal(cam2.value, 200);
  console.log('  ✓ bertahap (SetControlDeviceB), arah dikoreksi sendiri');
}
{
  const cam = fakeCam({ frozen: true });
  await assert.rejects(run(cam, 560), /tidak mengizinkan/);
  console.log('  ✓ kamera menolak → pesan jelas, tidak berputar terus');
}
console.log('Semua pemeriksaan setelan kamera lolos');
