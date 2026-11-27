// server.js — penghubung booth ke server Google Apps Script (QRIS Midtrans + Google Drive).

import { SERVER_URL } from '../config.js';

export const GALLERY_BASE = new URL('../g/', import.meta.url).href;
export const SIMULATOR_URL = 'https://simulator.sandbox.midtrans.com/v2/qris/index';

/** ID deployment dari URL Apps Script: https://script.google.com/macros/s/<ID>/exec */
export function deploymentId(url) {
  const m = String(url || '').match(/\/macros\/s\/([A-Za-z0-9_-]+)\//);
  return m ? m[1] : '';
}

export class BoothServer {
  /** @param {() => {serverUrl?: string, serverKey?: string}} settings */
  constructor(settings) {
    this.settings = settings;
  }
  get url() {
    return (this.settings().serverUrl || SERVER_URL || '').trim();
  }
  get ready() {
    return /^https:\/\//.test(this.url) && !!this.settings().serverKey;
  }
  async call(action, body = {}, { timeout = 30000 } = {}) {
    if (!this.ready) throw new Error('Server belum diatur di panel operator');
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeout);
    try {
      // text/plain = permintaan "sederhana", jadi tidak perlu preflight CORS ke Apps Script
      const res = await fetch(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, key: this.settings().serverKey, ...body }),
        signal: ctrl.signal,
      });
      let j;
      try {
        j = await res.json();
      } catch {
        throw new Error(`Balasan server tidak terbaca (HTTP ${res.status}). Cek URL dan akses "Anyone".`);
      }
      if (!j.ok) throw new Error(j.error || 'Server menolak permintaan');
      return j;
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('Server tidak merespons (cek internet)');
      throw e;
    } finally {
      clearTimeout(t);
    }
  }
  /** Link galeri pelanggan. ID server ikut disertakan kalau belum ditulis di config.js. */
  galleryLink(code) {
    const id = this.url && this.url !== SERVER_URL ? deploymentId(this.url) : '';
    return `${GALLERY_BASE}#${code}${id ? '~' + id : ''}`;
  }
}

/** Kode galeri acak: waktu (base36) + 8 karakter acak → sulit ditebak, bisa dibaca kapan dibuat. */
export function newGalleryCode() {
  const r = crypto.getRandomValues(new Uint8Array(8));
  return Date.now().toString(36) + [...r].map((b) => (b % 36).toString(36)).join('');
}

export function newOrderId() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const rnd = [...crypto.getRandomValues(new Uint8Array(4))].map((b) => (b % 36).toString(36)).join('');
  return `PB-${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${rnd}`;
}

/** "Rp 35.000" → 35000 */
export function priceNumber(price) {
  return Number(String(price || '').replace(/[^\d]/g, '')) || 0;
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}
