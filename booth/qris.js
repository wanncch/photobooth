// qris.js — satu alur bayar QRIS (dipakai layar bayar paket dan tambah cetak).
// Tagihan dibuat di server (Midtrans), tablet mengecek status tiap 3 detik, QR berlaku 10 menit.

import { drawQr } from '../lib/qr.js';
import { newOrderId, SIMULATOR_URL } from '../lib/server.js';

const fmt = (sec) => {
  const r = Math.max(0, Math.ceil(sec));
  return `${String(Math.floor(r / 60)).padStart(2, '0')}:${String(r % 60).padStart(2, '0')}`;
};

export class QrisCheckout {
  /**
   * @param {object} o
   * @param {import('../lib/server.js').BoothServer} o.server
   * @param {(msg:string)=>void} o.log
   * @param {(msg:string, ms?:number)=>void} o.toast
   * @param {Record<string, HTMLElement>} o.el  frame, canvas, img, msg, timer, status, retry, sandbox, simBtn
   * @param {(orderId:string)=>void} o.onPaid
   * @param {() => boolean} [o.active]  false → berhenti mengecek (mis. layar sudah ditinggal)
   */
  constructor({ server, log, toast, el, onPaid, active = () => true, minutes = 10 }) {
    Object.assign(this, { server, log, toast, el, onPaid, active, minutes });
    this.orderId = null;
    this.paid = false;
    this.qrUrl = '';
    this.poll = this.timer = null;
    el.retry.addEventListener('click', () => {
      this.cancelOrder();
      this.start(this.last);
    });
    el.simBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(this.qrUrl);
        toast('Link QR tersalin. Tempel di simulator Midtrans.');
      } catch {
        toast(this.qrUrl, 15000);
      }
      window.open(SIMULATOR_URL, '_blank');
    });
  }
  status(text, cls = '') {
    this.el.status.textContent = text;
    this.el.status.className = 'paystatus ' + cls;
  }
  frame(st, msg = '') {
    this.el.frame.classList.toggle('loading', st === 'loading');
    this.el.frame.classList.toggle('dim', st === 'dim');
    this.el.msg.textContent = msg;
  }
  stop() {
    clearTimeout(this.poll);
    clearInterval(this.timer);
    this.poll = this.timer = null;
  }
  cancelOrder() {
    if (this.orderId && !this.paid) this.server.call('cancel', { orderId: this.orderId }).catch(() => {});
  }
  /** Tutup: hentikan pengecekan dan batalkan tagihan yang belum dibayar. */
  close() {
    this.stop();
    this.cancelOrder();
    this.orderId = null;
  }
  /** @param {{amount:number, item:string, itemId:string}} req */
  async start(req) {
    this.last = req;
    const { el } = this;
    this.stop();
    this.paid = false;
    this.orderId = null;
    el.retry.hidden = true;
    el.sandbox.hidden = true;
    el.img.hidden = true;
    el.canvas.hidden = false;
    el.timer.textContent = `Berlaku ${this.minutes}:00`;
    this.frame('loading', 'Membuat QR…');
    this.status('Sebentar ya, QR sedang dibuat');
    if (!req.amount) {
      this.frame('dim', 'Harga belum diatur');
      return this.status('Harga belum diisi angka. Panggil operator ya.', 'err');
    }
    const orderId = newOrderId();
    this.orderId = orderId;
    try {
      const r = await this.server.call('charge', { orderId, amount: req.amount, item: req.item, itemId: req.itemId });
      if (this.orderId !== orderId || !this.active()) return;
      this.qrUrl = r.qrUrl || '';
      if (r.qrString) drawQr(el.canvas, r.qrString, { px: 600 });
      else if (r.qrUrl) {
        el.canvas.hidden = true;
        el.img.src = r.qrUrl;
        el.img.hidden = false;
      } else throw new Error('Midtrans tidak mengirim QR');
      this.frame('ok');
      el.sandbox.hidden = !r.sandbox || !this.qrUrl;
      this.status('Scan pakai aplikasi bank atau e-wallet apa pun');
      this.log(`QRIS dibuat: ${orderId} ${req.item} Rp ${req.amount}${r.sandbox ? ' (sandbox)' : ''}`);
      this.deadline = Date.now() + this.minutes * 60000;
      this.timer = setInterval(() => this.tick(), 1000);
      this.poll = setTimeout(() => this.check(), 3000);
    } catch (e) {
      if (this.orderId !== orderId) return;
      this.log('Gagal membuat QRIS: ' + e.message);
      this.frame('dim', 'QR gagal dibuat');
      this.status('Gagal membuat QR: ' + e.message, 'err');
      el.retry.hidden = false;
    }
  }
  tick() {
    const left = (this.deadline - Date.now()) / 1000;
    this.el.timer.textContent = `Berlaku ${fmt(left)}`;
    if (left <= 0) {
      this.cancelOrder();
      this.expired('Waktu bayar habis. Buat QR baru ya.');
    }
  }
  async check() {
    const id = this.orderId;
    if (!id || this.paid || !this.active()) return;
    try {
      const r = await this.server.call('status', { orderId: id }, { timeout: 15000 });
      if (id !== this.orderId || this.paid) return;
      if (r.status === 'settlement' || r.status === 'capture') return this.done(id);
      if (['expire', 'cancel', 'deny', 'failure'].includes(r.status)) return this.expired('QR sudah tidak berlaku. Buat QR baru ya.');
    } catch (e) {
      this.log('Cek status bayar gagal: ' + e.message);
    }
    if (id === this.orderId && !this.paid) this.poll = setTimeout(() => this.check(), 3000);
  }
  expired(msg) {
    this.stop();
    this.el.timer.textContent = 'Kedaluwarsa';
    this.frame('dim', 'Tidak berlaku');
    this.status(msg, 'err');
    this.el.retry.hidden = false;
  }
  done(orderId) {
    this.paid = true;
    this.stop();
    this.log(`Pembayaran diterima: ${orderId}`);
    this.frame('dim', '✓ Lunas');
    this.status('Pembayaran diterima!', 'okay');
    this.onPaid(orderId);
  }
}
