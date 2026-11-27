// Uji server/Code.gs di Node dengan tiruan layanan Google Apps Script dan Midtrans.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const code = readFileSync(new URL('../server/Code.gs', import.meta.url), 'utf8');

function makeEnv({ props = {}, bound = true } = {}) {
  let idSeq = 0;
  const nid = (p) => `${p}${++idSeq}`;
  const store = { ...props };
  const now = { t: Date.now() };
  const calls = [];
  const items = new Map(); // id → folder/file

  const iter = (arr) => {
    let i = 0;
    return { hasNext: () => i < arr.length, next: () => arr[i++] };
  };
  function mkFile(parent, blob) {
    const f = {
      _id: nid('file'), _name: blob._name, _bytes: blob._bytes, _mime: blob._mime, _sharing: null, _parent: parent,
      getId() { return this._id; }, getName() { return this._name; }, getSize() { return this._bytes.length; },
      getMimeType() { return this._mime; }, setSharing(a, p) { this._sharing = [a, p]; },
    };
    items.set(f._id, f);
    return f;
  }
  function mkFolder(name, parent) {
    const f = {
      _id: nid('folder'), _name: name, _created: new Date(now.t), _desc: '', _trashed: false, _children: [], _files: [], _parent: parent, _sharing: null,
      getId() { return this._id; }, getName() { return this._name; }, getUrl() { return 'https://drive.google.com/drive/folders/' + this._id; },
      isTrashed() { return this._trashed; }, setTrashed(v) { this._trashed = v; }, getDateCreated() { return this._created; },
      setDescription(d) { this._desc = d; }, getDescription() { return this._desc; }, setSharing(a, p) { this._sharing = [a, p]; },
      createFolder(n) { const c = mkFolder(n, this); this._children.push(c); return c; },
      getFoldersByName(n) { return iter(this._children.filter((c) => c._name === n && !c._trashed)); },
      getFolders() { return iter(this._children.filter((c) => !c._trashed)); },
      createFile(blob) { const c = mkFile(this, blob); this._files.push(c); return c; },
      getFilesByName(n) { return iter(this._files.filter((c) => c._name === n)); },
      getFiles() { return iter(this._files); },
    };
    items.set(f._id, f);
    return f;
  }
  const rootFolders = [];
  const sheets = new Map();
  function mkSheet(name) {
    const rows = [];
    return {
      rows,
      appendRow(r) { rows.push([...r]); }, setFrozenRows() {},
      createTextFinder(t) {
        return { matchEntireCell() { return this; }, findNext() { const i = rows.findIndex((r) => r.includes(t)); return i < 0 ? null : { getRow: () => i + 1 }; } };
      },
      getRange(r, c) { return { getValue: () => rows[r - 1][c - 1], setValue: (v) => (rows[r - 1][c - 1] = v) }; },
      getDataRange() { return { getValues: () => rows.map((r) => [...r]) }; },
    };
  }
  const midtrans = { orders: new Map(), fail: null };
  const ctx = {
    console,
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => store[k] ?? null, setProperty: (k, v) => (store[k] = v) }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ body: s, setMimeType() { return this; } }) },
    Utilities: {
      base64Encode: (s) => Buffer.from(s).toString('base64'),
      base64Decode: (s) => [...Buffer.from(s, 'base64')],
      newBlob: (bytes, mime, name) => ({ _bytes: bytes, _mime: mime, _name: name }),
      formatDate: (d, tz, f) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10),
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Logger: { log: () => {} },
    Session: { getScriptTimeZone: () => 'Asia/Jakarta' },
    DriveApp: {
      Access: { ANYONE_WITH_LINK: 'ANYONE_WITH_LINK' }, Permission: { VIEW: 'VIEW' },
      createFolder(n) { const f = mkFolder(n, null); rootFolders.push(f); return f; },
      getFolderById(id) { const f = items.get(id); if (!f) throw new Error('not found'); return f; },
    },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => (bound ? { getUrl: () => 'https://docs.google.com/spreadsheets/d/SHEET', getSheetByName: (n) => sheets.get(n) || null, insertSheet: (n) => { const s = mkSheet(n); sheets.set(n, s); return s; } } : null),
    },
    ScriptApp: {
      _triggers: [],
      getProjectTriggers() { return this._triggers; },
      deleteTrigger(t) { this._triggers = this._triggers.filter((x) => x !== t); },
      newTrigger(fn) {
        const self = this;
        return { timeBased: () => ({ everyHours: (h) => ({ create: () => self._triggers.push({ fn, h, getHandlerFunction: () => fn }) }) }) };
      },
    },
    UrlFetchApp: {
      fetch(url, opt) {
        calls.push({ url, opt });
        const auth = opt.headers.Authorization;
        const ok = auth === 'Basic ' + Buffer.from(store.MIDTRANS_SERVER_KEY + ':').toString('base64');
        const reply = (code, obj) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(obj) });
        if (!ok) return reply(401, { status_code: '401', status_message: 'Unauthorized' });
        const m = url.match(/\/v2\/(charge|([^/]+)\/(status|cancel))$/);
        if (m[1] === 'charge') {
          const b = JSON.parse(opt.payload);
          if (midtrans.orders.has(b.transaction_details.order_id)) return reply(406, { status_code: '406', status_message: 'order_id has already been taken' });
          midtrans.orders.set(b.transaction_details.order_id, 'pending');
          return reply(201, {
            status_code: '201', status_message: 'QRIS transaction is created', order_id: b.transaction_details.order_id, transaction_status: 'pending',
            qr_string: '00020101021226...', actions: [{ name: 'generate-qr-code', method: 'GET', url: 'https://api.sandbox.midtrans.com/v2/qris/abc/qr-code' }, { name: 'generate-qr-code-v2', url: 'x' }],
          });
        }
        const id = decodeURIComponent(m[2]);
        if (!midtrans.orders.has(id)) return reply(404, { status_code: '404', status_message: "Transaction doesn't exist." });
        if (m[3] === 'cancel') midtrans.orders.set(id, 'cancel');
        return reply(200, { status_code: '200', order_id: id, transaction_status: midtrans.orders.get(id) });
      },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  const post = (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).body);
  const get = (params) => JSON.parse(ctx.doGet({ parameter: params }).body);
  return { ctx, post, get, store, calls, midtrans, sheets, now, rootFolders };
}

let n = 0;
const ok = (name) => console.log(`  ✓ ${name}`, ++n);

// ---- kunci & properti ----
{
  const e = makeEnv({ props: {} });
  assert.match(e.post({ action: 'ping', key: 'x' }).error, /KODE_BOOTH belum diisi/);
  const e2 = makeEnv({ props: { KODE_BOOTH: 'rahasia1' } });
  assert.match(e2.post({ action: 'ping', key: 'salah' }).error, /Kode booth salah/);
  const p = e2.post({ action: 'ping', key: 'rahasia1' });
  assert.equal(p.ok, true);
  assert.equal(p.hasMidtransKey, false);
  assert.match(e2.post({ action: 'charge', key: 'rahasia1', orderId: 'PB-261127-1', amount: 35000 }).error, /MIDTRANS_SERVER_KEY belum diisi/);
  assert.match(e2.post({ action: 'apa' }).error, /Aksi tidak dikenal/);
  assert.match(JSON.parse(e2.ctx.doPost({ postData: { contents: '{rusak' } }).body).error, /tidak valid/);
  ok('kunci booth & properti wajib');
}

// ---- pembayaran ----
{
  const e = makeEnv({ props: { KODE_BOOTH: 'k123', MIDTRANS_SERVER_KEY: 'SB-Mid-server-abc' } });
  const k = { key: 'k123' };
  const c = e.post({ ...k, action: 'charge', orderId: 'PB261127-171500-a1', amount: '35000', item: 'Photobooth 10 menit', itemId: 'p10' });
  assert.equal(c.ok, true, c.error);
  assert.equal(c.sandbox, true);
  assert.equal(c.qrUrl, 'https://api.sandbox.midtrans.com/v2/qris/abc/qr-code');
  assert.equal(c.status, 'pending');
  const req = e.calls[0];
  assert.equal(req.url, 'https://api.sandbox.midtrans.com/v2/charge');
  const body = JSON.parse(req.opt.payload);
  assert.equal(body.payment_type, 'qris');
  assert.equal(body.transaction_details.gross_amount, 35000);
  assert.equal(body.item_details[0].price, 35000);
  assert.equal(e.sheets.get('Transaksi').rows[1][4], 'pending');
  assert.equal(e.post({ ...k, action: 'status', orderId: 'PB261127-171500-a1' }).status, 'pending');
  e.midtrans.orders.set('PB261127-171500-a1', 'settlement');
  assert.equal(e.post({ ...k, action: 'status', orderId: 'PB261127-171500-a1' }).status, 'settlement');
  assert.equal(e.sheets.get('Transaksi').rows[1][4], 'settlement');
  assert.equal(e.post({ ...k, action: 'status', orderId: 'TIDAKADA1' }).status, 'not_found');
  assert.match(e.post({ ...k, action: 'charge', orderId: 'PB261127-171500-a1', amount: 35000 }).error, /Midtrans menolak/);
  assert.match(e.post({ ...k, action: 'charge', orderId: 'PB261127-x', amount: 0 }).error, /Nominal/);
  assert.match(e.post({ ...k, action: 'charge', orderId: 'a b', amount: 10 }).error, /Order ID/);
  e.post({ ...k, action: 'charge', orderId: 'PB-batal-0001', amount: 5000 });
  assert.equal(e.post({ ...k, action: 'cancel', orderId: 'PB-batal-0001' }).status, 'cancel');
  assert.equal(e.sheets.get('Transaksi').rows[2][4], 'cancel');
  ok('QRIS: buat tagihan, cek status, batal, catat di Sheet');

  // statistik hari ini: hanya yang lunas & mode yang sama
  e.post({ ...k, action: 'charge', orderId: 'PB-lunas-0002', amount: 50000 });
  e.midtrans.orders.set('PB-lunas-0002', 'settlement');
  e.post({ ...k, action: 'status', orderId: 'PB-lunas-0002' });
  const kemarin = e.sheets.get('Transaksi').rows;
  kemarin.push([new Date(Date.now() - 2 * 86400e3), 'PB-lama', 'x', 99999, 'settlement', 'Sandbox', new Date()]);
  const st = e.post({ ...k, action: 'stats' });
  assert.equal(st.ok, true, st.error);
  assert.equal(st.paidCount, 2);
  assert.equal(st.paidSum, 85000);
  assert.equal(st.sheetUrl, 'https://docs.google.com/spreadsheets/d/SHEET');
  assert.match(e.post({ key: 'salah', action: 'stats' }).error, /Kode booth salah/);
  assert.equal(e.post({ ...k, action: 'ping' }).sheetUrl, 'https://docs.google.com/spreadsheets/d/SHEET');
  ok('statistik transaksi lunas hari ini');

  const live = makeEnv({ props: { KODE_BOOTH: 'k', MIDTRANS_SERVER_KEY: 'Mid-server-xyz' } });
  live.post({ key: 'k', action: 'charge', orderId: 'PB-live-0001', amount: 1000 });
  assert.equal(live.calls[0].url, 'https://api.midtrans.com/v2/charge');
  ok('kunci production → endpoint live');
}

// ---- unggah & galeri & hapus otomatis ----
{
  const e = makeEnv({ props: { KODE_BOOTH: 'k', MIDTRANS_SERVER_KEY: 'SB-Mid-server-abc' } });
  const code = 'mihk2x9qabcd1234';
  const data = Buffer.from('JPEGDATA').toString('base64');
  assert.deepEqual(e.get({ action: 'list', code }), { found: false, ok: true });
  const u1 = e.post({ key: 'k', action: 'upload', code, name: '00-foto-berframe.jpg', mime: 'image/jpeg', data, total: 3, booth: 'HASBI BOOTH', orderId: 'PB1234567', pkg: '10 menit' });
  assert.equal(u1.ok, true, u1.error);
  e.post({ key: 'k', action: 'upload', code, name: 'foto-02.jpg', data });
  e.post({ key: 'k', action: 'upload', code, name: 'foto-01.jpg', data });
  const dup = e.post({ key: 'k', action: 'upload', code, name: 'foto-01.jpg', data });
  assert.equal(dup.duplicate, true);
  const g = e.get({ action: 'list', code });
  assert.equal(g.found, true);
  assert.equal(g.total, 3);
  assert.equal(g.booth, 'HASBI BOOTH');
  assert.deepEqual(g.files.map((f) => f.name), ['00-foto-berframe.jpg', 'foto-01.jpg', 'foto-02.jpg']);
  assert.equal(g.files[0].size, 8);
  assert.equal(g.expires - g.created, 72 * 3600 * 1000);
  assert.equal(e.rootFolders.length, 1);
  const sess = e.rootFolders[0]._children[0];
  assert.equal(sess._sharing[0], 'ANYONE_WITH_LINK');
  assert.equal(sess._files[0]._sharing[0], 'ANYONE_WITH_LINK');
  assert.equal(e.sheets.get('Sesi').rows.length, 2);
  assert.match(e.post({ key: 'k', action: 'upload', code: 'A/../x', name: 'a.jpg', data }).error, /Kode sesi/);
  assert.match(e.post({ key: 'k', action: 'upload', code, name: '../a.jpg', data }).error, /Nama file/);
  assert.match(e.post({ key: 'salah', action: 'upload', code, name: 'a.jpg', data }).error, /Kode booth salah/);
  assert.match(e.get({ action: 'list', code: 'ABC' }).error, /Kode sesi/);
  ok('unggah ke folder sesi, galeri terurut, tidak dobel, input dijaga');

  // folder lama (> 72 jam) dihapus, yang baru tidak
  sess._created = new Date(Date.now() - 73 * 3600 * 1000);
  e.post({ key: 'k', action: 'upload', code: 'baru0000000001', name: 'x.jpg', data });
  assert.equal(e.ctx.bersihkan(), 1);
  assert.equal(sess._trashed, true);
  assert.equal(e.get({ action: 'list', code }).found, false);
  assert.equal(e.get({ action: 'list', code: 'baru0000000001' }).found, true);
  ok('hapus otomatis setelah 3 hari');

  // dengan layanan Drive API: hapus permanen
  const removed = [];
  e.ctx.Drive = { Files: { remove: (id) => removed.push(id) } };
  e.rootFolders[0]._children[1]._created = new Date(0);
  assert.equal(e.ctx.bersihkan(), 1);
  assert.equal(removed.length, 1);
  ok('hapus permanen jika Drive API aktif');
}

// ---- setup & skrip tanpa Sheet ----
{
  const e = makeEnv({ props: { KODE_BOOTH: 'k', MIDTRANS_SERVER_KEY: 'SB-Mid-server-abc' } });
  const r = e.ctx.setup();
  e.ctx.setup();
  assert.equal(e.ctx.ScriptApp._triggers.length, 1);
  assert.equal(e.ctx.ScriptApp._triggers[0].h, 1);
  assert.ok(e.sheets.has('Transaksi') && e.sheets.has('Sesi'));
  assert.match(r.join('\n'), /Sandbox/);
  const loose = makeEnv({ props: { KODE_BOOTH: 'k', MIDTRANS_SERVER_KEY: 'SB-Mid-server-abc' }, bound: false });
  assert.equal(loose.post({ key: 'k', action: 'charge', orderId: 'PB-tanpa-sheet', amount: 100 }).ok, true);
  ok('setup idempoten; tetap jalan tanpa Google Sheet');
}

console.log('Semua pemeriksaan server lolos');
