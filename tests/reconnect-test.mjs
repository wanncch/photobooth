// Uji sambung ulang otomatis kamera booth (kabel dicabut-colok, kamera tidak merespons).
import { MockCamera } from './mock-camera.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok  ', msg);
  else {
    failures++;
    console.log('  GAGAL', msg);
  }
}

class FakeUsb extends EventTarget {
  constructor() {
    super();
    this.devices = [];
    this.picker = 0;
  }
  async getDevices() {
    return [...this.devices];
  }
  async requestDevice() {
    this.picker++;
    throw Object.assign(new Error('tidak dipilih'), { name: 'NotFoundError' });
  }
  fire(type, device) {
    const e = new Event(type);
    e.device = device;
    this.dispatchEvent(e);
  }
  plug(d) {
    this.devices.push(d);
    this.fire('connect', d);
  }
  unplug(d) {
    this.devices = this.devices.filter((x) => x !== d);
    d.close();
    this.fire('disconnect', d);
  }
}

const usb = new FakeUsb();
Object.defineProperty(globalThis, 'navigator', { value: { usb }, configurable: true, writable: true });
const { BoothCamera } = await import('../booth/camera.js');

const logs = [];
const cam = new BoothCamera({ log: (m) => logs.push(m) });
cam.plugDelay = 50;
cam.retryBase = 100;
const states = [];
cam.addEventListener('status', (e) => states.push(e.detail.state));

async function until(fn, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(25);
  }
  return false;
}

console.log('\n== Kamera dicolok → tersambung sendiri');
const a = new MockCamera();
usb.plug(a);
check(await until(() => cam.ready), 'tersambung tanpa tombol, status: ' + cam.statusText);
check(usb.picker === 0, 'pemilih perangkat tidak muncul');

console.log('\n== Kabel dicabut lalu dicolok lagi');
usb.unplug(a);
check(await until(() => cam.state === 'error'), 'status terputus: ' + cam.statusText);
await sleep(400); // pencoba ulang jalan beberapa kali tanpa perangkat, tidak boleh error
check(cam.state === 'error', 'tetap menunggu selama kabel belum dicolok');
const b = new MockCamera();
usb.plug(b);
check(await until(() => cam.ready && cam.usb === b), 'tersambung lagi ke kamera yang baru dicolok');

console.log('\n== Tombol Sambungkan memakai kamera yang sudah diizinkan');
await cam.disconnectByOperator();
await cam.connectKnownOrPick();
check(cam.ready && usb.picker === 0, 'langsung tersambung tanpa pemilih perangkat');

console.log('\n== Kamera tidak merespons → dicoba ulang sendiri sampai pulih');
usb.unplug(b);
await until(() => cam.state === 'error');
const c = new MockCamera();
let fails = 4;
const realOpen = c.open.bind(c);
c.open = async () => {
  if (fails-- > 0) throw new Error('kamera belum siap');
  return realOpen();
};
usb.plug(c);
check(await until(() => cam.ready && cam.usb === c, 20000), `pulih sendiri setelah gagal (${logs.filter((l) => l.startsWith('Mencoba menyambung ulang')).length}× coba ulang otomatis)`);

console.log('\n== Diputus operator / mode demo → tidak menyambung sendiri');
await cam.disconnectByOperator();
usb.unplug(c);
const d = new MockCamera();
usb.plug(d);
await sleep(500);
check(cam.state === 'off', 'tetap terputus setelah operator memutus');
cam.useDemo();
usb.unplug(d);
usb.plug(new MockCamera());
await sleep(500);
check(cam.mode === 'demo' && cam.ready, 'mode demo tidak direbut kamera USB');

await cam.disconnectByOperator();
if (process.env.VERBOSE) console.log(logs.map((l) => '    | ' + l).join('\n'));
console.log(failures ? `\n${failures} pemeriksaan GAGAL` : '\nSemua pemeriksaan sambung ulang lolos');
process.exit(failures ? 1 : 0);
