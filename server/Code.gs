/**
 * Server Photobooth — Google Apps Script (gratis, pakai akun Google sendiri).
 *
 * Tugasnya:
 *  1. Membuat tagihan QRIS di Midtrans dan mengecek statusnya (Server Key disimpan di sini, bukan di tablet).
 *  2. Menyimpan foto tiap sesi ke Google Drive dalam folder sendiri yang bisa dibuka lewat link.
 *  3. Memberi daftar foto untuk halaman galeri pelanggan.
 *  4. Menghapus folder sesi secara otomatis setelah 3 hari.
 *  5. Mencatat transaksi dan sesi di Google Sheet ini (tab "Transaksi" dan "Sesi").
 *
 * Isi di Project Settings → Script Properties:
 *  - MIDTRANS_SERVER_KEY : Server Key Midtrans. Kunci Sandbox berawalan "SB-Mid-server-".
 *  - KODE_BOOTH          : kode rahasia bebas (mis. 8 huruf/angka). Isi kode yang sama di panel operator booth.
 *
 * Lalu jalankan fungsi setup() sekali, dan Deploy → New deployment → Web app
 * (Execute as: Me, Who has access: Anyone).
 */

var HAPUS_SETELAH_JAM = 72; // 3 hari
var NAMA_FOLDER_UTAMA = 'Photobooth - Galeri';

// ---------------------------------------------------------------- web app

function doPost(e) {
  var req = {};
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'Permintaan tidak valid' });
  }
  return handle_(req);
}

function doGet(e) {
  return handle_((e && e.parameter) || {});
}

function handle_(req) {
  try {
    var out = route_(req) || {};
    out.ok = true;
    return json_(out);
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
}

function route_(req) {
  switch (req.action) {
    case 'list':
      return listGallery_(req.code); // publik: cukup tahu kode sesi yang acak
    case 'ping':
      requireKey_(req);
      return { sandbox: isSandbox_(), hasMidtransKey: !!prop_('MIDTRANS_SERVER_KEY'), folderUrl: rootFolder_().getUrl(), sheetUrl: sheetUrl_() };
    case 'stats':
      requireKey_(req);
      return stats_();
    case 'charge':
      requireKey_(req);
      return charge_(req);
    case 'status':
      requireKey_(req);
      return status_(req.orderId);
    case 'cancel':
      requireKey_(req);
      return cancel_(req.orderId);
    case 'upload':
      requireKey_(req);
      return upload_(req);
    default:
      throw new Error('Aksi tidak dikenal');
  }
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function prop_(k) {
  return PropertiesService.getScriptProperties().getProperty(k) || '';
}

function requireKey_(req) {
  var key = prop_('KODE_BOOTH');
  if (!key) throw new Error('KODE_BOOTH belum diisi di Script Properties');
  if (String(req.key || '') !== key) throw new Error('Kode booth salah');
}

// ---------------------------------------------------------------- Midtrans

function isSandbox_() {
  return /^SB-/.test(prop_('MIDTRANS_SERVER_KEY'));
}

function midtrans_(method, path, body) {
  var serverKey = prop_('MIDTRANS_SERVER_KEY');
  if (!serverKey) throw new Error('MIDTRANS_SERVER_KEY belum diisi di Script Properties');
  var base = isSandbox_() ? 'https://api.sandbox.midtrans.com' : 'https://api.midtrans.com';
  var opt = {
    method: method,
    muteHttpExceptions: true,
    headers: { Authorization: 'Basic ' + Utilities.base64Encode(serverKey + ':'), Accept: 'application/json' },
  };
  if (body) {
    opt.contentType = 'application/json';
    opt.payload = JSON.stringify(body);
  }
  var res = UrlFetchApp.fetch(base + path, opt);
  try {
    return JSON.parse(res.getContentText());
  } catch (err) {
    throw new Error('Balasan Midtrans tidak terbaca (HTTP ' + res.getResponseCode() + ')');
  }
}

function checkOrderId_(id) {
  if (!/^[A-Za-z0-9\-_.~]{6,50}$/.test(String(id || ''))) throw new Error('Order ID tidak valid');
  return String(id);
}

function charge_(req) {
  var orderId = checkOrderId_(req.orderId);
  var amount = Math.round(Number(req.amount));
  if (!(amount >= 1)) throw new Error('Nominal tidak valid');
  var item = String(req.item || 'Photobooth').slice(0, 50);
  var r = midtrans_('post', '/v2/charge', {
    payment_type: 'qris',
    transaction_details: { order_id: orderId, gross_amount: amount },
    item_details: [{ id: String(req.itemId || 'paket').slice(0, 50), price: amount, quantity: 1, name: item }],
    qris: { acquirer: 'gopay' },
  });
  if (!/^2/.test(String(r.status_code))) {
    throw new Error('Midtrans menolak: ' + (r.status_message || (r.error_messages || []).join('; ') || r.status_code));
  }
  var qrUrl = '';
  (r.actions || []).forEach(function (a) {
    if (a.name === 'generate-qr-code' && !qrUrl) qrUrl = a.url;
  });
  logTx_(orderId, item, amount, r.transaction_status || 'pending');
  return {
    orderId: orderId,
    status: r.transaction_status || 'pending',
    qrString: r.qr_string || '',
    qrUrl: qrUrl,
    sandbox: isSandbox_(),
  };
}

function status_(orderId) {
  orderId = checkOrderId_(orderId);
  var r = midtrans_('get', '/v2/' + encodeURIComponent(orderId) + '/status');
  var st = r.transaction_status || (String(r.status_code) === '404' ? 'not_found' : 'unknown');
  if (st !== 'pending' && st !== 'unknown') updateTx_(orderId, st);
  return { orderId: orderId, status: st };
}

function cancel_(orderId) {
  orderId = checkOrderId_(orderId);
  var r = midtrans_('post', '/v2/' + encodeURIComponent(orderId) + '/cancel');
  var st = r.transaction_status || 'cancel';
  updateTx_(orderId, st);
  return { orderId: orderId, status: st };
}

// ---------------------------------------------------------------- Drive

function rootFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('FOLDER_ID');
  if (id) {
    try {
      var f = DriveApp.getFolderById(id);
      if (!f.isTrashed()) return f;
    } catch (err) {
      /* folder hilang: buat ulang */
    }
  }
  var folder = DriveApp.createFolder(NAMA_FOLDER_UTAMA);
  props.setProperty('FOLDER_ID', folder.getId());
  return folder;
}

function checkCode_(code) {
  if (!/^[a-z0-9]{10,32}$/.test(String(code || ''))) throw new Error('Kode sesi tidak valid');
  return String(code);
}

function findSession_(code) {
  var it = rootFolder_().getFoldersByName(code);
  return it.hasNext() ? it.next() : null;
}

function readMeta_(folder) {
  try {
    return JSON.parse(folder.getDescription() || '{}');
  } catch (err) {
    return {};
  }
}

function upload_(req) {
  var code = checkCode_(req.code);
  var name = String(req.name || '');
  if (!/^[A-Za-z0-9._\-]{1,80}$/.test(name)) throw new Error('Nama file tidak valid');
  if (!req.data) throw new Error('File kosong');

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var folder;
  try {
    folder = findSession_(code);
    if (!folder) {
      folder = rootFolder_().createFolder(code);
      try {
        folder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      } catch (err) {
        /* kebijakan akun melarang berbagi link: file tetap tersimpan */
      }
      var meta = {
        total: Number(req.total) || 0,
        booth: String(req.booth || '').slice(0, 60),
        event: String(req.event || '').slice(0, 80),
        orderId: String(req.orderId || '').slice(0, 50),
        pkg: String(req.pkg || '').slice(0, 40),
      };
      folder.setDescription(JSON.stringify(meta));
      logSession_(code, meta, folder.getUrl());
    }
  } finally {
    lock.releaseLock();
  }

  // unggah ulang (karena koneksi putus) tidak membuat file ganda
  var same = folder.getFilesByName(name);
  if (same.hasNext()) return { id: same.next().getId(), duplicate: true };

  var bytes = Utilities.base64Decode(String(req.data));
  var file = folder.createFile(Utilities.newBlob(bytes, String(req.mime || 'image/jpeg'), name));
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {
    /* abaikan */
  }
  return { id: file.getId() };
}

function listGallery_(code) {
  code = checkCode_(code);
  var folder = findSession_(code);
  if (!folder) return { found: false };
  var meta = readMeta_(folder);
  var files = [];
  var it = folder.getFiles();
  while (it.hasNext()) {
    var f = it.next();
    files.push({ id: f.getId(), name: f.getName(), size: f.getSize(), mime: f.getMimeType() });
  }
  files.sort(function (a, b) {
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
  var created = folder.getDateCreated().getTime();
  return {
    found: true,
    folderId: folder.getId(),
    total: meta.total || files.length,
    booth: meta.booth || '',
    event: meta.event || '',
    created: created,
    expires: created + HAPUS_SETELAH_JAM * 3600 * 1000,
    files: files,
  };
}

/** Dijalankan pemicu (trigger) tiap jam: hapus folder sesi yang umurnya lebih dari 3 hari. */
function bersihkan() {
  var batas = Date.now() - HAPUS_SETELAH_JAM * 3600 * 1000;
  var it = rootFolder_().getFolders();
  var n = 0;
  while (it.hasNext()) {
    var f = it.next();
    if (f.getDateCreated().getTime() >= batas) continue;
    try {
      // hapus permanen (tidak menyita kuota di Sampah) jika layanan Drive API diaktifkan
      if (typeof Drive !== 'undefined' && Drive.Files && Drive.Files.remove) Drive.Files.remove(f.getId());
      else f.setTrashed(true);
    } catch (err) {
      f.setTrashed(true);
    }
    n++;
  }
  Logger.log('Folder sesi dihapus: ' + n);
  return n;
}

// ---------------------------------------------------------------- Google Sheet

function sheet_(name, header) {
  var ss = null;
  try {
    ss = SpreadsheetApp.getActiveSpreadsheet();
  } catch (err) {
    ss = null;
  }
  if (!ss) return null; // skrip tidak menempel di Google Sheet: lewati pencatatan
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(header);
    sh.setFrozenRows(1);
  }
  return sh;
}

function txSheet_() {
  return sheet_('Transaksi', ['Waktu', 'Order ID', 'Paket', 'Nominal', 'Status', 'Mode', 'Diperbarui']);
}

function logTx_(orderId, item, amount, st) {
  var sh = txSheet_();
  if (!sh) return;
  sh.appendRow([new Date(), orderId, item, amount, st, isSandbox_() ? 'Sandbox' : 'Live', new Date()]);
}

function updateTx_(orderId, st) {
  var sh = txSheet_();
  if (!sh) return;
  var cell = sh.createTextFinder(orderId).matchEntireCell(true).findNext();
  if (!cell) return;
  var row = cell.getRow();
  if (sh.getRange(row, 5).getValue() === st) return;
  sh.getRange(row, 5).setValue(st);
  sh.getRange(row, 7).setValue(new Date());
}

function logSession_(code, meta, url) {
  var sh = sheet_('Sesi', ['Waktu', 'Kode galeri', 'Order ID', 'Paket', 'Jumlah file', 'Folder']);
  if (!sh) return;
  sh.appendRow([new Date(), code, meta.orderId, meta.pkg, meta.total, url]);
}

function sheetUrl_() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    return ss ? ss.getUrl() : '';
  } catch (err) {
    return '';
  }
}

/** Ringkasan hari ini untuk panel admin: jumlah dan total transaksi lunas (mode yang sedang dipakai). */
function stats_() {
  var sh = txSheet_();
  var out = { paidCount: 0, paidSum: 0, sandbox: isSandbox_(), sheetUrl: sheetUrl_(), folderUrl: rootFolder_().getUrl() };
  if (!sh) return out;
  var tz = Session.getScriptTimeZone();
  var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var mode = isSandbox_() ? 'Sandbox' : 'Live';
  var rows = sh.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!(r[0] instanceof Date) || Utilities.formatDate(r[0], tz, 'yyyy-MM-dd') !== today) continue;
    if (r[5] !== mode || (r[4] !== 'settlement' && r[4] !== 'capture')) continue;
    out.paidCount++;
    out.paidSum += Number(r[3]) || 0;
  }
  return out;
}

// ---------------------------------------------------------------- setup

/** Jalankan sekali dari editor: membuat folder, tab Sheet, dan pemicu hapus otomatis tiap jam. */
function setup() {
  var folder = rootFolder_();
  txSheet_();
  sheet_('Sesi', ['Waktu', 'Kode galeri', 'Order ID', 'Paket', 'Jumlah file', 'Folder']);
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'bersihkan') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('bersihkan').timeBased().everyHours(1).create();
  var cek = [
    'Folder galeri: ' + folder.getUrl(),
    'Pemicu hapus otomatis: tiap jam, folder > ' + HAPUS_SETELAH_JAM + ' jam dihapus',
    'MIDTRANS_SERVER_KEY: ' + (prop_('MIDTRANS_SERVER_KEY') ? (isSandbox_() ? 'terisi (Sandbox)' : 'terisi (Production)') : 'BELUM DIISI'),
    'KODE_BOOTH: ' + (prop_('KODE_BOOTH') ? 'terisi' : 'BELUM DIISI'),
    'Drive API (hapus permanen): ' + (typeof Drive !== 'undefined' ? 'aktif' : 'belum aktif, folder lama masuk Sampah'),
  ];
  Logger.log(cek.join('\n'));
  return cek;
}
