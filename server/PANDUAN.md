# Panduan memasang server (Google Apps Script)

Server ini gratis dan berjalan di akun Google-mu sendiri. Isinya:

- pembayaran QRIS Midtrans,
- penyimpanan foto di Google Drive yang terhapus otomatis setelah 3 hari,
- catatan transaksi di Google Sheet.

Pasang sekali saja. Kerjakan di **laptop**, karena editor Apps Script tidak nyaman dipakai di HP.

## 1. Ambil Server Key Sandbox Midtrans
1. Login ke dashboard Midtrans. Pastikan sedang di mode **Sandbox** (sidebar berwarna oranye).
2. Buka **Settings → Access Keys**.
3. Salin **Server Key**. Kunci Sandbox berawalan `SB-Mid-server-`.

Jangan kirim kunci ini ke siapa pun, termasuk lewat chat.

## 2. Buat Google Sheet dan Apps Script
1. Buka https://sheets.new lalu beri nama `Photobooth`.
2. Pilih menu **Extensions → Apps Script**.
3. Hapus semua isi `Code.gs`. Ganti dengan isi file https://raw.githubusercontent.com/wanncch/photobooth/main/server/Code.gs (Ctrl+A, Ctrl+C, lalu tempel).
4. Klik ikon simpan. Ganti nama proyek menjadi `Photobooth Server`.
5. Di panel kiri, klik **Services (+)**, pilih **Drive API**, lalu klik **Add**. Langkah ini membuat foto lama terhapus permanen, bukan cuma pindah ke Sampah.

## 3. Isi Script Properties
Buka **Project Settings** (ikon ⚙), lalu **Script Properties → Add script property**:

| Property | Isi |
|---|---|
| `MIDTRANS_SERVER_KEY` | Server Key dari langkah 1 |
| `KODE_BOOTH` | Kode rahasia buatanmu, misalnya 8 huruf/angka. Kode yang sama nanti diisi di tablet. |

Klik **Save script properties**.

## 4. Jalankan setup sekali
1. Kembali ke **Editor**. Di menu pilihan fungsi, pilih `setup`, lalu klik **Run**.
2. Saat diminta izin: **Review permissions** → pilih akunmu → **Advanced** → **Go to Photobooth Server (unsafe)** → **Allow**.
   Peringatan ini muncul karena skripnya buatanmu sendiri dan belum diverifikasi Google. Itu normal.
3. Cek **Execution log**. Semua baris harus terisi, dan folder **Photobooth - Galeri** muncul di Google Drive-mu.

## 5. Deploy sebagai Web app
1. Klik **Deploy → New deployment**. Di bagian *Select type*, pilih **Web app**.
2. Atur **Execute as: Me** dan **Who has access: Anyone**.
3. Klik **Deploy**, lalu salin **Web app URL** (berakhiran `/exec`).

## 6. Sambungkan tablet
1. Di booth, buka **Panel operator → Server & pembayaran**.
2. Tempel URL server, isi **Kode booth**, lalu pilih **Pembayaran: QRIS Midtrans**.
3. Isi **Harga (Rp)** setiap paket dengan angka, misalnya `35000`.
4. Tekan **Tes koneksi**. Hasilnya harus: `Tersambung ✓ · Midtrans Sandbox`.

## 7. Uji coba
1. Jalankan satu sesi. Di layar bayar, tekan **Salin link QR & buka simulator**.
2. Tempel link itu di simulator Midtrans, lalu bayar. Booth akan lanjut ke sesi foto sendiri.
3. Setelah sesi selesai, scan QR galeri pakai HP. Foto muncul satu per satu sambil diunggah.

## Setelah akun Midtrans aktif (Production)
Ganti `MIDTRANS_SERVER_KEY` dengan Server Key **Production** (berawalan `Mid-server-`). Tidak perlu deploy ulang.
Setelah itu, **Tes koneksi** akan menampilkan `Midtrans LIVE`.

## Kalau `Code.gs` diperbarui
1. Tempel kode baru, lalu simpan.
2. Klik **Deploy → Manage deployments**, edit ikon pensil, lalu pilih **Version: New version → Deploy**.

URL server tetap sama, jadi tablet tidak perlu diubah.
