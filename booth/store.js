// store.js — pengaturan (localStorage) dan aset unggahan: frame & filter (IndexedDB).

const KEY = 'photobooth.settings.v1';

export const DEFAULTS = {
  boothName: 'PHOTOBOOTH',
  eventName: '',
  packages: [
    { id: 'p7', minutes: 7, price: 'Rp [harga]', prints: 1, badge: '' },
    { id: 'p10', minutes: 10, price: 'Rp [harga]', prints: 2, badge: 'Favorit grup' },
  ],
  countdown: 5,
  maxShots: 6,
  afMs: 500,
  mirror: true,
  doneSeconds: 120,
  extraPrintPrice: 5000,
  demoCamera: false,
  camSource: '', // 'sony' | 'tablet' | 'demo' (kosong = ikut demoCamera, untuk setelan lama)
  tabletCam: 'user', // kamera tablet: 'user' (depan) | 'environment' (belakang)
  tabletFallback: true, // tombol "Pakai kamera tablet" saat Sony terputus di tengah sesi
  fullscreen: true,
  hiddenFrames: [],
  serverUrl: '',
  serverKey: '',
  payMode: 'test',
  hiddenFilters: [],
  deletedFrames: [],
  autoLock: true,
  pinHash: '',
  pinSalt: '',
};

/** Sumber kamera yang dipilih operator. */
export const camSource = (s) => (['sony', 'tablet', 'demo'].includes(s.camSource) ? s.camSource : s.demoCamera ? 'demo' : 'sony');

export function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    // v2: hitung mundur bawaan jadi 5 detik (dulu 3)
    if (!s.v2) {
      if (s.countdown === 3) s.countdown = 5;
      s.v2 = true;
    }
    return { ...DEFAULTS, ...s, packages: s.packages && s.packages.length === 2 ? s.packages : DEFAULTS.packages };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export function saveSettings(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* penyimpanan penuh / mode privat */
  }
}

// ---------- IndexedDB ----------
let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('photobooth', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('assets', { keyPath: 'id' });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return dbp;
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('assets', mode);
    const st = t.objectStore('assets');
    const req = fn(st);
    t.oncomplete = () => res(req && req.result);
    t.onerror = () => rej(t.error);
  });
}

// aset: { id, type: 'frame' | 'filter', name, blob, created }
export const putAsset = (a) => tx('readwrite', (st) => st.put(a));
export const deleteAsset = (id) => tx('readwrite', (st) => st.delete(id));
export const listAssets = async (type) => {
  const all = (await tx('readonly', (st) => st.getAll())) || [];
  return all.filter((a) => a.type === type).sort((a, b) => a.created - b.created);
};
