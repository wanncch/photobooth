// admin.js — panel admin berpassword (PIN 6 angka): paket & sesi, frame, filter, kamera, server, keamanan.

import { BUILTIN_FRAMES } from '../lib/frames.js';
import { BUILTIN_FILTERS, identityHald, applyLut } from '../lib/filters.js';
import { neighbor } from '../lib/camera-settings.js';
import { camSource } from './store.js';

const LOCK_KEY = 'photobooth.pinlock';
const IDLE_MS = 2 * 60 * 1000;
const MAX_TRIES = 5;

export function initAdmin(ctx) {
  const { $, $$, S, saveSettings, go, enter, leave, camera, server, log, logText, toast, assets, frames, filters, makeCanvas, download, renderUploadInfo, rupiah } = ctx;
  const save = () => saveSettings(S);

  // ===================================================== PIN
  const pin = { entry: '', first: null, mode: 'login', taps: 0, tapT: null };
  const lockUntil = () => Number(localStorage.getItem(LOCK_KEY) || 0);

  async function hashPin(p, salt) {
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${p}`));
    return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  async function setPin(p) {
    const salt = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
    S.pinSalt = salt;
    S.pinHash = await hashPin(p, salt);
    save();
  }
  const checkPin = async (p) => !!S.pinHash && (await hashPin(p, S.pinSalt)) === S.pinHash;

  function pinText() {
    const t = {
      login: ['Panel admin', 'Masukkan PIN 6 angka'],
      create: ['Buat PIN admin', 'Pertama kali: buat PIN 6 angka'],
      confirm: ['Ulangi PIN', 'Ketik sekali lagi PIN yang sama'],
    }[pin.mode];
    $('#pinTitle').textContent = t[0];
    $('#pinSub').textContent = t[1];
  }
  function renderDots() {
    $('#pinDots').innerHTML = Array.from({ length: 6 }, (_, i) => `<i class="${i < pin.entry.length ? 'on' : ''}"></i>`).join('');
    const go = $('#keyGo');
    if (go) go.disabled = pin.entry.length !== 6;
  }
  function pinError(msg) {
    $('#pinErr').textContent = msg;
    const d = $('#pinDots');
    d.classList.remove('shake');
    void d.offsetWidth;
    d.classList.add('shake');
  }
  function buildKeypad() {
    const kp = $('#keypad');
    kp.innerHTML = '';
    const add = (label, cls, fn, id) => {
      const b = Object.assign(document.createElement('button'), { textContent: label, className: cls || '' });
      if (id) b.id = id;
      b.addEventListener('click', fn);
      kp.appendChild(b);
    };
    for (const d of '123456789') add(d, '', () => press(d));
    add('Hapus', 'small', () => {
      pin.entry = pin.entry.slice(0, -1);
      renderDots();
    });
    add('0', '', () => press('0'));
    add(pin.mode === 'login' ? 'Masuk' : 'Lanjut', 'go', submit, 'keyGo');
  }
  function press(d) {
    if (pin.entry.length >= 6) return;
    $('#pinErr').textContent = '';
    pin.entry += d;
    renderDots();
    if (pin.entry.length === 6) setTimeout(submit, 120);
  }
  async function submit() {
    if (pin.entry.length !== 6) return;
    const p = pin.entry;
    pin.entry = '';
    renderDots();
    if (pin.mode === 'create') {
      pin.first = p;
      pin.mode = 'confirm';
      pinText();
      return;
    }
    if (pin.mode === 'confirm') {
      if (p !== pin.first) {
        pin.mode = 'create';
        pinText();
        return pinError('PIN tidak sama. Ulangi dari awal ya.');
      }
      await setPin(p);
      log('PIN admin dibuat');
      return openAdmin();
    }
    const wait = lockUntil() - Date.now();
    if (wait > 0) return pinError(`Terkunci, coba lagi ${Math.ceil(wait / 1000)} detik lagi`);
    if (await checkPin(p)) {
      S.pinTries = 0;
      save();
      return openAdmin();
    }
    S.pinTries = (S.pinTries || 0) + 1;
    if (S.pinTries >= MAX_TRIES) {
      S.pinTries = 0;
      localStorage.setItem(LOCK_KEY, String(Date.now() + 60000));
      pinError('Salah 5 kali. Panel terkunci 1 menit.');
    } else pinError(`PIN salah. Sisa ${MAX_TRIES - S.pinTries} percobaan.`);
    save();
  }
  enter.adminPin = () => {
    pin.entry = '';
    pin.first = null;
    pin.mode = S.pinHash ? 'login' : 'create';
    $('#pinErr').textContent = '';
    $('#pinReset').hidden = true;
    $('#keypad').hidden = false;
    pinText();
    buildKeypad();
    renderDots();
  };
  // Lupa PIN: ketuk ikon gembok 5 kali → reset pakai Kode booth
  $('#pinLock').addEventListener('click', () => {
    clearTimeout(pin.tapT);
    pin.taps++;
    pin.tapT = setTimeout(() => (pin.taps = 0), 2500);
    if (pin.taps >= 5 && S.pinHash) {
      pin.taps = 0;
      $('#pinReset').hidden = false;
      $('#keypad').hidden = true;
      $('#resetMsg').textContent = S.serverKey ? '' : 'Kode booth belum pernah diisi di tablet ini. Satu-satunya cara: hapus data situs di setelan Chrome (semua setelan ikut terhapus).';
      $('#resetCode').value = '';
    }
  });
  $('#resetCancel').addEventListener('click', () => enter.adminPin());
  $('#resetGo').addEventListener('click', () => {
    const code = $('#resetCode').value.trim();
    if (!S.serverKey || code !== S.serverKey) {
      $('#resetMsg').textContent = 'Kode booth tidak cocok.';
      return;
    }
    S.pinHash = S.pinSalt = '';
    save();
    log('PIN admin direset dengan Kode booth');
    enter.adminPin();
  });

  // ===================================================== panel
  const TABS = {
    paket: ['Paket & sesi', 'Harga, durasi, dan aturan sesi foto. Perubahan tersimpan otomatis.'],
    frame: ['Frame', 'Pilih frame yang muncul untuk pelanggan, atau tambah frame dari Canva.'],
    filter: ['Filter', 'Filter yang bisa dipilih pelanggan di layar edit.'],
    kamera: ['Kamera', 'Atur kamera langsung dari tablet. Setelan tersimpan di kamera.'],
    server: ['Server & QRIS', 'Sambungan ke Google Apps Script untuk pembayaran dan galeri online.'],
    keamanan: ['Keamanan', 'PIN untuk membuka panel ini dari layar sambut.'],
  };
  let tab = 'paket';
  let idleT = null;
  let lastTouch = Date.now();

  function openAdmin() {
    go('admin');
  }
  enter.admin = async () => {
    lastTouch = Date.now();
    bindFields();
    renderPayPill();
    renderUploadInfo();
    clearInterval(idleT);
    idleT = setInterval(() => {
      if (S.autoLock !== false && Date.now() - lastTouch > IDLE_MS) {
        log('Panel admin terkunci otomatis');
        go('welcome');
      }
    }, 5000);
    await showTab(tab);
    log('Panel admin dibuka');
  };
  leave.admin = () => {
    clearInterval(idleT);
    stopAdminLv();
    frames.clearCache();
    ctx.bindTexts();
  };
  for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, () => (lastTouch = Date.now()), true);
  $('#adLock').addEventListener('click', () => go('welcome'));
  for (const b of $$('.navbtn')) b.addEventListener('click', () => showTab(b.dataset.tab));

  async function showTab(id) {
    if (tab === 'kamera' && id !== 'kamera') stopAdminLv();
    tab = id;
    for (const b of $$('.navbtn')) b.classList.toggle('sel', b.dataset.tab === id);
    for (const t of $$('.tab')) t.classList.toggle('show', t.dataset.tab === id);
    $('#adTitle').textContent = TABS[id][0];
    $('#adSub').textContent = TABS[id][1];
    $('.admain').scrollTop = 0;
    if (id === 'frame') await renderFrames();
    if (id === 'filter') await renderFilterList();
    if (id === 'kamera') enterCamTab();
    if (id === 'server') loadStats();
  }

  // ---------- kolom isian, stepper, sakelar ----------
  function bindFields() {
    for (const el of $$('#admin [data-set]')) el.value = S[el.dataset.set] ?? '';
    for (const el of $$('#admin [data-pkg]')) {
      const [i, k] = el.dataset.pkg.split('.');
      el.value = S.packages[Number(i)][k] ?? '';
    }
    for (const el of $$('#admin .stepper')) renderStepper(el);
    for (const el of $$('#admin .toggle')) renderToggle(el);
    for (const b of $$('#paySeg button')) b.classList.toggle('sel', b.dataset.pay === (S.payMode || 'test'));
  }
  for (const el of $$('#admin [data-set]')) {
    el.addEventListener('change', () => {
      S[el.dataset.set] = el.value.trim();
      save();
      renderPayPill();
    });
  }
  for (const el of $$('#admin [data-pkg]')) {
    el.addEventListener('change', () => {
      const [i, k] = el.dataset.pkg.split('.');
      S.packages[Number(i)][k] = el.type === 'number' ? Number(el.value) : el.value.trim();
      save();
    });
  }
  function stepRow(label, note, valueText, onMinus, onPlus, { minusOff = false, plusOff = false, off = false } = {}) {
    const row = document.createElement('div');
    row.className = 'srow' + (off ? ' off' : '');
    row.innerHTML = `<div class="sl"><b></b><small></small></div><button class="sbtn" aria-label="Kurangi">−</button><span class="sval disp"></span><button class="sbtn" aria-label="Tambah">+</button>`;
    row.querySelector('b').textContent = label;
    row.querySelector('small').textContent = note;
    row.querySelector('.sval').textContent = valueText;
    const [m, p] = row.querySelectorAll('.sbtn');
    m.setAttribute('aria-label', `Kurangi ${label}`);
    p.setAttribute('aria-label', `Tambah ${label}`);
    m.disabled = off || minusOff;
    p.disabled = off || plusOff;
    m.addEventListener('click', onMinus);
    p.addEventListener('click', onPlus);
    return row;
  }
  function renderStepper(el) {
    const k = el.dataset.step;
    const min = Number(el.dataset.min), max = Number(el.dataset.max), inc = Number(el.dataset.inc);
    const v = Number(S[k]);
    const set = (nv) => {
      S[k] = Math.min(max, Math.max(min, nv));
      save();
      renderStepper(el);
    };
    const shown = el.dataset.fmt === 'rupiah' ? (v ? rupiah(v) : 'Mati') : `${v}${el.dataset.unit}`;
    el.replaceChildren(stepRow(el.dataset.label, el.dataset.note, shown, () => set(v - inc), () => set(v + inc), { minusOff: v <= min, plusOff: v >= max }));
  }
  function switchBtn(on, label, onChange) {
    const b = document.createElement('button');
    b.className = 'sw';
    b.setAttribute('role', 'switch');
    b.setAttribute('aria-checked', String(on));
    b.setAttribute('aria-label', label);
    b.innerHTML = '<i></i>';
    b.addEventListener('click', () => onChange(b.getAttribute('aria-checked') !== 'true'));
    return b;
  }
  function renderToggle(el) {
    const k = el.dataset.toggle;
    const on = k === 'autoLock' ? S[k] !== false : !!S[k];
    const row = document.createElement('div');
    row.className = 'srow';
    row.innerHTML = '<div class="sl"><b></b><small></small></div>';
    row.querySelector('b').textContent = el.dataset.label;
    row.querySelector('small').textContent = el.dataset.note || '';
    row.appendChild(
      switchBtn(on, el.dataset.label, (nv) => {
        S[k] = nv;
        save();
        renderToggle(el);
      }),
    );
    el.replaceChildren(row);
  }

  // ---------- frame ----------
  function miniBtn(label, onClick) {
    const b = Object.assign(document.createElement('button'), { className: 'mini', textContent: label });
    b.addEventListener('click', onClick);
    return b;
  }
  /** Ganti nama di tempat: judul diganti kolom isian + tombol Simpan. */
  function inlineRename(holder, nameEl, current, onSave) {
    const box = document.createElement('div');
    box.className = 'rename';
    const input = Object.assign(document.createElement('input'), { value: current, maxLength: 40 });
    input.setAttribute('aria-label', 'Nama baru');
    const ok = miniBtn('Simpan', async () => {
      const v = input.value.trim();
      if (!v) return input.focus();
      ok.disabled = true;
      await onSave(v);
    });
    const cancel = miniBtn('Batal', () => box.replaceWith(nameEl));
    input.addEventListener('keydown', (e) => e.key === 'Enter' && ok.click());
    box.append(input, ok, cancel);
    nameEl.replaceWith(box);
    input.focus();
    input.select();
  }
  async function renderFrames() {
    const grid = $('#frameGrid');
    grid.innerHTML = '';
    const hidden = new Set(S.hiddenFrames || []);
    const deleted = new Set(S.deletedFrames || []);
    const ups = await assets.list('frame');
    const defs = [
      ...ups.map((a) => ({ id: a.id, name: a.name, kind: 'upload', blob: a.blob })),
      ...BUILTIN_FRAMES.filter((f) => !deleted.has(f.id)).map((f) => ({ id: f.id, name: f.name, kind: 'builtin' })),
    ];
    const bar = $('#frameRestore');
    bar.hidden = !deleted.size;
    $('#frameRestoreText').textContent = `${deleted.size} frame bawaan sudah dihapus dari daftar.`;
    $('#frameCount').textContent = `${defs.length} frame · ${defs.filter((d) => !hidden.has(d.id)).length} tampil untuk pelanggan`;
    for (const def of defs) {
      const card = document.createElement('div');
      const on = !hidden.has(def.id);
      card.className = 'fcard' + (on ? '' : ' hidden');
      const c = document.createElement('canvas');
      let count = '';
      try {
        const fr = await frames.get(def);
        frames.drawThumb(c, fr);
        count = `${fr.photoCount} foto`;
      } catch (e) {
        count = 'gagal dibaca';
      }
      const name = Object.assign(document.createElement('b'), { textContent: def.name });
      const meta = Object.assign(document.createElement('small'), { textContent: count });
      meta.style.cssText = 'font-size: 12px; font-weight: 600; color: var(--muted)';
      const row = document.createElement('div');
      row.className = 'row';
      row.appendChild(
        switchBtn(on, `Tampilkan ${def.name}`, (nv) => {
          const h = new Set(S.hiddenFrames || []);
          nv ? h.delete(def.id) : h.add(def.id);
          S.hiddenFrames = [...h];
          save();
          renderFrames();
        }),
      );
      card.append(c, name, meta);
      const acts = document.createElement('div');
      acts.className = 'row';
      if (def.kind === 'upload') {
        card.appendChild(Object.assign(document.createElement('span'), { className: 'tag', textContent: 'Unggahan' }));
        acts.appendChild(
          miniBtn('Ubah nama', () =>
            inlineRename(card, name, def.name, async (v) => {
              await assets.rename(def.id, 'frame', v);
              renderFrames();
            }),
          ),
        );
      }
      const del = miniBtn('Hapus', async () => {
        if (!confirmTwice(del)) return;
        if (def.kind === 'upload') await assets.remove(def.id);
        else {
          S.deletedFrames = [...new Set([...(S.deletedFrames || []), def.id])];
          S.hiddenFrames = (S.hiddenFrames || []).filter((x) => x !== def.id);
          save();
        }
        log(`Frame "${def.name}" dihapus`);
        renderFrames();
      });
      acts.appendChild(del);
      card.append(row, acts);
      grid.appendChild(card);
    }
  }
  $('#frameRestoreBtn').addEventListener('click', () => {
    S.deletedFrames = [];
    save();
    log('Semua frame bawaan dipulihkan');
    renderFrames();
  });
  /** Tombol hapus perlu diketuk dua kali (tanpa dialog browser). */
  function confirmTwice(btn) {
    if (btn.dataset.armed) return true;
    btn.dataset.armed = '1';
    const old = btn.textContent;
    btn.textContent = 'Yakin?';
    setTimeout(() => {
      delete btn.dataset.armed;
      btn.textContent = old;
    }, 3000);
    return false;
  }
  $('#frameUpload').addEventListener('change', async (e) => {
    for (const file of e.target.files) {
      try {
        const n = await frames.addUpload(file);
        toast(`Frame "${file.name}" ditambahkan · ${n} slot foto`);
      } catch (err) {
        toast(`${file.name}: ${err.message}`, 6000);
      }
    }
    e.target.value = '';
    renderFrames();
  });

  // ---------- filter ----------
  let sample = null;
  function sampleImage() {
    if (sample) return sample;
    const c = makeCanvas(64, 64);
    const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 64, 64);
    gr.addColorStop(0, '#E9A27B');
    gr.addColorStop(0.5, '#7FB7D9');
    gr.addColorStop(1, '#F4D35E');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#5B7F4A';
    g.fillRect(0, 40, 64, 24);
    sample = g.getImageData(0, 0, 64, 64);
    return sample;
  }
  async function renderFilterList() {
    const box = $('#filterList');
    box.innerHTML = '';
    const hidden = new Set(S.hiddenFilters || []);
    const ups = await assets.list('filter');
    const list = [...BUILTIN_FILTERS.map((f) => ({ id: f.id, name: f.name, up: false })), ...ups.map((a) => ({ id: a.id, name: a.name, up: true }))];
    for (const f of list) {
      const on = f.id === 'asli' || !hidden.has(f.id);
      const row = document.createElement('div');
      row.className = 'frow' + (on ? '' : ' hidden');
      const img = new ImageData(new Uint8ClampedArray(sampleImage().data), 64, 64);
      const lut = await filters.lut(f.id).catch(() => null);
      if (lut) applyLut(img, lut);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      canvas.getContext('2d').putImageData(img, 0, 0);
      const fn = document.createElement('div');
      fn.className = 'fn';
      fn.appendChild(Object.assign(document.createElement('span'), { textContent: f.name }));
      if (f.up) fn.appendChild(Object.assign(document.createElement('span'), { className: 'pill', textContent: 'dari Lightroom', style: 'font-size: 12px; padding: 4px 10px; background: var(--sun)' }));
      if (f.id === 'asli') fn.appendChild(Object.assign(document.createElement('small'), { textContent: 'selalu ada', style: 'font-weight: 600; color: var(--muted)' }));
      row.append(canvas, fn);
      if (f.up) {
        const nameEl = fn.firstChild;
        const ren = miniBtn('Ubah nama', () =>
          inlineRename(fn, nameEl, f.name, async (v) => {
            await assets.rename(f.id, 'filter', v);
            renderFilterList();
          }),
        );
        const del = miniBtn('Hapus', async () => {
          if (!confirmTwice(del)) return;
          await assets.remove(f.id);
          filters.forget(f.id);
          S.hiddenFilters = (S.hiddenFilters || []).filter((x) => x !== f.id);
          save();
          log(`Filter "${f.name}" dihapus`);
          renderFilterList();
        });
        for (const b of [ren, del]) b.style.minHeight = '44px';
        row.append(ren, del);
      }
      if (f.id !== 'asli') {
        row.appendChild(
          switchBtn(on, `Tampilkan filter ${f.name}`, (nv) => {
            const h = new Set(S.hiddenFilters || []);
            nv ? h.delete(f.id) : h.add(f.id);
            S.hiddenFilters = [...h];
            save();
            renderFilterList();
          }),
        );
      }
      box.appendChild(row);
    }
  }
  $('#filterUpload').addEventListener('change', async (e) => {
    for (const file of e.target.files) {
      try {
        await filters.addUpload(file);
        toast(`Filter "${file.name}" ditambahkan`);
      } catch (err) {
        toast(`${file.name}: ${err.message}`, 6000);
      }
    }
    e.target.value = '';
    renderFilterList();
  });
  $('#haldDl').addEventListener('click', async () => {
    const h = identityHald(8);
    const c = makeCanvas(h.width, h.height);
    c.getContext('2d').putImageData(new ImageData(h.data, h.width, h.height), 0, 0);
    const blob = c.convertToBlob ? await c.convertToBlob({ type: 'image/png' }) : await new Promise((r) => c.toBlob(r, 'image/png'));
    download(blob, 'hald-identitas-512.png');
  });

  // ---------- kamera ----------
  let lvOn = false;
  function enterCamTab() {
    renderCamSource();
    startAdminLv();
    renderCamSettings();
  }
  function startAdminLv() {
    if (!camera.ready) return;
    camera.startLiveView($('#adminLv'));
    lvOn = true;
    $('#adminLv').style.transform = S.mirror ? 'scaleX(-1)' : '';
  }
  function stopAdminLv() {
    if (lvOn) camera.stopLiveView();
    lvOn = false;
  }
  camera.addEventListener('status', (e) => {
    if (state() !== 'admin' || tab !== 'kamera') return;
    if (e.detail.state === 'ok') startAdminLv();
    renderCamSettings();
  });
  const state = () => ctx.screen();

  async function renderCamSettings() {
    const box = $('#camSettings');
    const info = camera.browserInfo && camera.browserInfo();
    if (info) {
      box.innerHTML = '';
      const div = Object.assign(document.createElement('div'), { className: 'empty' });
      div.innerHTML = `<b></b><br>Pratinjau ${info.preview} · foto ${info.photo}${info.fullRes ? '' : ' (dari video)'}<br>Fokus, cahaya, dan warna diatur otomatis oleh tablet. Pastikan lampunya terang.`;
      div.querySelector('b').textContent = info.label;
      box.appendChild(div);
      return;
    }
    if (!camera.ready) {
      box.innerHTML = '<div class="empty">Sambungkan kamera dulu untuk melihat setelannya.</div>';
      return;
    }
    let list;
    try {
      list = await camera.readSettings();
    } catch (e) {
      box.innerHTML = '';
      box.appendChild(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'Gagal membaca setelan: ' + e.message }));
      return;
    }
    box.innerHTML = '';
    if (!list.length) {
      box.innerHTML = '<div class="empty">Kamera ini belum melaporkan setelan yang dikenal. Tekan Diagnostik lalu kirim hasilnya.</div>';
      return;
    }
    for (const st of list) box.appendChild(settingRow(st));
  }
  function settingRow(st) {
    const note = st.settable ? st.note : st.kind === 'readonly' ? st.note : 'Tidak bisa diubah di mode ini';
    if (st.kind === 'step') {
      const prev = neighbor(st, -1), next = neighbor(st, 1);
      const noList = !st.options.length;
      return stepRow(st.label, note, st.display, () => apply(st, prev), () => apply(st, next), {
        off: !st.settable,
        minusOff: !noList && prev === null,
        plusOff: !noList && next === null,
      });
    }
    const row = document.createElement('div');
    row.className = 'srow' + (st.settable || st.kind === 'readonly' ? '' : ' off');
    row.innerHTML = '<div class="sl slw"><b></b><small></small></div>';
    row.querySelector('b').textContent = st.label;
    row.querySelector('small').textContent = note;
    if (st.kind === 'readonly') {
      row.appendChild(Object.assign(document.createElement('span'), { className: 'pill', textContent: st.display, style: 'background: var(--lime)' }));
      return row;
    }
    row.classList.add('stack');
    const chips = document.createElement('div');
    chips.className = 'chips';
    const opts = st.options.length ? st.options : [{ value: st.value, label: st.display }];
    for (const o of opts) {
      const b = Object.assign(document.createElement('button'), { className: 'chip' + (o.value === st.value ? ' sel' : ''), textContent: o.label });
      b.setAttribute('aria-pressed', String(o.value === st.value));
      b.disabled = !st.settable;
      b.addEventListener('click', () => apply(st, o.value));
      chips.appendChild(b);
    }
    row.appendChild(chips);
    return row;
  }
  let applying = false;
  async function apply(st, target) {
    if (applying || target === null || target === undefined) return;
    applying = true;
    $('#camSettings').style.opacity = '.6';
    try {
      await camera.changeSetting(st.key, target);
    } catch (e) {
      log(`${st.label}: ${e.message}`);
      toast(`${st.label}: ${e.message}`, 5000);
    } finally {
      applying = false;
      $('#camSettings').style.opacity = '';
      renderCamSettings();
    }
  }
  $('#camReload').addEventListener('click', renderCamSettings);
  $('#camDiag').addEventListener('click', async () => {
    try {
      const txt = await camera.rawPropsText();
      log('Diagnostik properti kamera:\n' + (txt || '(kosong)'));
      await navigator.clipboard.writeText(txt).catch(() => {});
      toast('Daftar setelan kamera masuk ke log dan tersalin');
    } catch (e) {
      toast('Diagnostik gagal: ' + e.message);
    }
  });
  $('#copyLog').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(logText());
      toast('Log tersalin');
    } catch {
      toast('Tidak bisa menyalin. Tekan lama log lalu pilih Salin.');
    }
  });
  // Sumber kamera: Sony USB, kamera tablet (depan/belakang), atau demo.
  function renderCamSource() {
    const src = camSource(S);
    for (const b of $$('#camSrcSeg button')) b.classList.toggle('sel', b.dataset.src === src);
    $('#tabCamSeg').hidden = src !== 'tablet';
    for (const b of $$('#tabCamSeg button')) b.classList.toggle('sel', b.dataset.face === (S.tabletCam || 'user'));
    $('#opConnect').textContent = src === 'tablet' ? 'Buka kamera' : src === 'demo' ? 'Nyalakan demo' : 'Sambungkan USB';
  }
  async function connectSource() {
    const src = camSource(S);
    stopAdminLv();
    try {
      if (src === 'demo') camera.useDemo();
      else if (src === 'tablet') await camera.connectBrowser({ facing: S.tabletCam });
      else await camera.connectKnownOrPick();
    } catch (e) {
      if (e.name !== 'NotFoundError') toast(e.message, 6000);
    }
  }
  for (const b of $$('#camSrcSeg button')) {
    b.addEventListener('click', () => {
      if (b.dataset.src === camSource(S) && camera.ready && !camera.fallback) return;
      S.camSource = b.dataset.src;
      S.demoCamera = b.dataset.src === 'demo';
      save();
      renderCamSource();
      connectSource();
    });
  }
  for (const b of $$('#tabCamSeg button')) {
    b.addEventListener('click', () => {
      S.tabletCam = b.dataset.face;
      save();
      renderCamSource();
      connectSource();
    });
  }
  $('#opConnect').addEventListener('click', connectSource);
  $('#opDisconnect').addEventListener('click', () => {
    stopAdminLv();
    camera.disconnectByOperator();
  });
  let shotUrl = null;
  $('#opTestShot').addEventListener('click', async () => {
    const btn = $('#opTestShot');
    if (!camera.ready) return toast('Kamera belum tersambung');
    btn.disabled = true;
    $('#adminLvTag').textContent = 'Memotret…';
    try {
      const shot = await camera.shoot({ afMs: Number(S.afMs) || 0 });
      if (shotUrl) URL.revokeObjectURL(shotUrl);
      shotUrl = URL.createObjectURL(shot.blob);
      const img = $('#adminShot');
      img.src = shotUrl;
      img.hidden = false;
      $('#adminLvTag').textContent = 'Hasil tes';
      setTimeout(() => {
        img.hidden = true;
        $('#adminLvTag').textContent = 'LIVE';
      }, 5000);
    } catch (e) {
      $('#adminLvTag').textContent = 'LIVE';
      toast('Tes jepret gagal: ' + e.message, 5000);
    } finally {
      btn.disabled = false;
    }
  });

  // ---------- server ----------
  function renderPayPill() {
    const p = $('#adPayPill');
    if (S.payMode === 'qris' && server.ready) {
      p.textContent = 'QRIS Midtrans';
      p.style.background = 'var(--sun)';
    } else {
      p.textContent = S.payMode === 'qris' ? 'QRIS: server belum diatur' : 'Mode uji (tanpa bayar)';
      p.style.background = '#fff';
    }
  }
  for (const b of $$('#paySeg button')) {
    b.addEventListener('click', () => {
      S.payMode = b.dataset.pay;
      save();
      for (const x of $$('#paySeg button')) x.classList.toggle('sel', x === b);
      renderPayPill();
    });
  }
  function setLinks(r) {
    if (r.sheetUrl) Object.assign($('#openSheet'), { href: r.sheetUrl, hidden: false });
    if (r.folderUrl) Object.assign($('#openDrive'), { href: r.folderUrl, hidden: false });
  }
  $('#opPing').addEventListener('click', async () => {
    const out = $('#opPingResult');
    out.textContent = 'Menghubungi server…';
    try {
      const r = await server.call('ping', {}, { timeout: 20000 });
      out.textContent = `Tersambung ✓ · ${r.hasMidtransKey ? (r.sandbox ? 'Midtrans Sandbox' : 'Midtrans LIVE') : 'Server Key Midtrans belum diisi'}`;
      log('Server OK. Folder Drive: ' + r.folderUrl);
      setLinks(r);
      loadStats();
    } catch (e) {
      out.textContent = 'Gagal: ' + e.message;
    }
  });
  async function loadStats() {
    renderUploadInfo();
    if (!server.ready) {
      $('#statPaid').textContent = 'server belum diatur';
      return;
    }
    $('#statPaid').textContent = 'memuat…';
    try {
      const r = await server.call('stats', {}, { timeout: 20000 });
      $('#statPaid').textContent = `${r.paidCount} · ${rupiah(r.paidSum)}${r.sandbox ? ' (sandbox)' : ''}`;
      setLinks(r);
    } catch (e) {
      $('#statPaid').textContent = '–';
      log('Statistik gagal: ' + e.message);
    }
  }

  // ---------- keamanan ----------
  $('#pinSave').addEventListener('click', async () => {
    const msg = $('#pinSaveMsg');
    const oldP = $('#pinOld').value, n1 = $('#pinNew').value, n2 = $('#pinNew2').value;
    if (!(await checkPin(oldP))) return (msg.textContent = 'PIN sekarang salah');
    if (!/^\d{6}$/.test(n1)) return (msg.textContent = 'PIN baru harus 6 angka');
    if (n1 !== n2) return (msg.textContent = 'PIN baru tidak sama');
    await setPin(n1);
    for (const id of ['#pinOld', '#pinNew', '#pinNew2']) $(id).value = '';
    msg.textContent = 'PIN tersimpan ✓';
    log('PIN admin diganti');
  });
}
