// uploader.js — antrean unggah foto ke Google Drive lewat server.
// Berjalan di latar belakang, satu file per permintaan, dan mencoba ulang terus sampai berhasil
// (mis. internet putus), jadi pelanggan berikutnya tetap bisa mulai sesi.

import { blobToBase64 } from '../lib/server.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class UploadQueue extends EventTarget {
  constructor(server, log = () => {}) {
    super();
    this.server = server;
    this.log = log;
    this.jobs = [];
    this.done = new Map(); // code → jumlah file terunggah
    this.running = false;
  }
  get pending() {
    return this.jobs.length;
  }
  progress(code) {
    const total = this.jobs.find((j) => j.code === code)?.total ?? null;
    return { done: this.done.get(code) || 0, left: this.jobs.filter((j) => j.code === code).length, total };
  }
  /** @param {{code: string, name: string, total: number, meta?: object, blob?: Blob, make?: () => Promise<Blob>}} job */
  add(job) {
    this.jobs.push(job);
    this.emit(job.code);
    this.run();
  }
  emit(code) {
    this.dispatchEvent(new CustomEvent('progress', { detail: { code, ...this.progress(code), pending: this.pending } }));
  }
  async run() {
    if (this.running) return;
    this.running = true;
    let wait = 3000;
    while (this.jobs.length) {
      const job = this.jobs[0];
      try {
        if (!navigator.onLine) {
          await new Promise((r) => window.addEventListener('online', r, { once: true }));
          continue;
        }
        if (!job.blob) job.blob = await job.make();
        const data = await blobToBase64(job.blob);
        await this.server.call('upload', { code: job.code, name: job.name, mime: job.blob.type || 'image/jpeg', data, total: job.total, ...(job.meta || {}) }, { timeout: 120000 });
        this.jobs.shift();
        job.blob = null;
        this.done.set(job.code, (this.done.get(job.code) || 0) + 1);
        wait = 3000;
        this.emit(job.code);
      } catch (e) {
        this.log(`Unggah ${job.name} gagal: ${e.message}. Coba lagi ${Math.round(wait / 1000)} dtk lagi`);
        this.dispatchEvent(new CustomEvent('error', { detail: { code: job.code, message: e.message } }));
        await sleep(wait);
        wait = Math.min(60000, wait * 2);
      }
    }
    this.running = false;
  }
}
