# Photobooth

Aplikasi photobooth self-service berbasis web yang mengontrol kamera mirrorless langsung dari browser lewat kabel USB (WebUSB + protokol PTP). Kamera pertama yang didukung: **Sony ZV-E10** dalam mode PC Remote.

## Isi repo

| Folder | Isi |
| --- | --- |
| `booth/` | Aplikasi booth (Tahap 1): sambut, paket, frame, bayar (mode uji), sesi foto berwaktu, pilih foto & filter, cetak & unduh, panel admin berpassword (PIN 6 angka). Sesi foto: jepret manual atau Timer otomatis (hitung mundur 5 detik berulang), maksimal 6 foto per putaran (bisa diatur), hapus satu foto dengan tombol Batalkan, Ulangi dari awal, pop up Ulangi semua/Lanjut saat jatah penuh, dan tombol Foto lagi dari layar edit. Waktu paket mulai di jepretan pertama dan mencakup sesi foto + edit; layar hasil tampil 2 menit lalu kembali ke awal. Tampilan diskalakan otomatis supaya pas satu layar |
| `tes-kamera/` | Halaman uji koneksi kamera dengan log lengkap |
| `lib/ptp.js` | Komunikasi PTP lewat WebUSB: antrean perintah, batas waktu, buang paket nyasar, reset |
| `lib/sony.js` | Perintah Sony PC Remote: handshake, tombol rana, foto menunggu (0xD215), tujuan simpan (0xD222), live view |
| `lib/filters.js` | Filter LUT 3D: 5 filter bawaan + HALD dari preset Lightroom |
| `lib/frames.js` | Deteksi slot otomatis dari PNG transparan (Canva) |
| `lib/frame-designs.js`, `lib/frame-trends.js`, `lib/frame-kit.js` | 31 frame bawaan 4R: 18 gaya kekinian (strip 4-cut ala Korea, pita coquette, film vintage, kotak catur, tiket bioskop, gingham, groovy 70-an, Y2K, komik, scrapbook, koran, sampul majalah, instax, polaroid miring, Natal, Tahun Baru, Wisuda, Hari Raya) + 13 klasik. Slot bisa miring atau berbentuk lengkung. Teks diambil dari nama booth/acara dan tanggal. Di panel admin, frame bisa disembunyikan, dihapus (bawaan bisa dipulihkan), dan unggahan bisa diganti nama |
| `lib/compose.js` | Gabung foto + filter + frame (4R 1200×1800) |
| `lib/zip.js` | Membuat ZIP di browser |
| `lib/qr.js` | Pembuat QR Code tanpa pustaka luar (QR bayar & QR galeri) |
| `lib/server.js`, `booth/uploader.js` | Penghubung ke server dan antrean unggah foto di latar belakang |
| `server/Code.gs` | Server Google Apps Script (Tahap 2): QRIS Midtrans, simpan foto di Google Drive, hapus otomatis 3 hari, catatan transaksi di Google Sheet. Cara pasang: [`server/PANDUAN.md`](server/PANDUAN.md) |
| `g/` | Halaman galeri pelanggan (dibuka lewat QR di layar hasil) |
| `config.js` | URL server Apps Script (opsional, bisa juga diisi di panel admin) |
| `tests/` | Uji otomatis: kamera tiruan, filter, frame, ZIP, server Apps Script (dengan layanan Google & Midtrans tiruan) |

## Booth

Buka `booth/` di Chrome tablet. Panel admin ada di tombol gerigi kecil di layar sambut dan dilindungi PIN 6 angka (dibuat saat pertama dibuka; lupa PIN: ketuk ikon gembok 5 kali lalu masukkan Kode booth). Isinya: paket & sesi, frame, filter, kamera (live view, tes jepret, aperture/shutter/ISO/WB/fokus/ukuran foto lewat USB, diagnostik), server & QRIS, keamanan. Di sana kamu bisa:
sambungkan kamera USB atau pakai kamera demo, atur paket (menit, harga, jumlah cetak), unggah frame PNG dari Canva,
dan unggah filter HALD dari Lightroom (unduh HALD identitas → pasang preset di Lightroom → ekspor PNG ukuran asli → unggah).
Pengaturan dan aset tersimpan di browser tablet.

### Pasang sebagai aplikasi

Booth bisa dipasang seperti aplikasi (PWA): buka `booth/` di Chrome tablet → menu ⋮ → **Instal aplikasi** (atau **Tambahkan ke layar utama**). Setelah dipasang, booth punya ikon sendiri, terbuka layar penuh dalam posisi landscape, dan tetap bisa dibuka walau internet putus (pembayaran QRIS dan galeri tetap butuh internet). Jangan buka di mode Samaran/Incognito, karena Chrome tidak mengizinkan pemasangan di sana.

### Kabel USB ke kamera

- Kalau kabel tercabut atau kamera dimatikan lalu dinyalakan lagi, booth menyambung sendiri (tanpa pemilih perangkat) setelah kamera pernah diizinkan sekali. Kalau kamera tidak merespons, booth mencoba ulang sendiri tiap 5–30 detik. Tombol **Putuskan** di panel admin menghentikan sambung otomatis sampai kamera disambungkan lagi.
- Layar tablet dijaga tetap menyala selama booth terbuka, supaya Android tidak mematikan USB.
- Setelan kamera yang disarankan: *JPEG Image Size* **S: 6.0M** (booth memakai maksimal 3000 px, jadi transfer jauh lebih cepat tanpa hasil yang beda), *Still Img. Save Dest.* **PC+Camera** dengan kartu SD terpasang (cadangan), *Smartphone Connection* **Off**, *USB Power Supply* **Off** kalau kamera memakai baterai dummy.

### Kamera tablet (cadangan)

- **Saat Sony bermasalah di tengah sesi:** di layar foto muncul tombol **Pakai kamera tablet**. Sekali ketuk, sesi lanjut pakai kamera depan tablet. Begitu sesi selesai dan Sony tercolok lagi, booth kembali ke Sony sendiri. Tombol ini bisa dimatikan di Panel admin → Kamera → *Kamera tablet sebagai cadangan*.
- **Sebagai kamera utama:** Panel admin → Kamera → pilih **Tablet**, lalu **Kamera depan** atau **Kamera belakang**.
- Foto diambil dengan resolusi penuh kamera tablet (ImageCapture di Chrome), bukan potongan video. Pertama kali dibuka, Chrome minta izin kamera: pilih **Izinkan**.
- Fokus, cahaya, dan warna diatur otomatis oleh tablet, jadi pastikan lampunya terang.

### Tahap 2: QRIS + galeri online

Setelah server dipasang ([panduan](server/PANDUAN.md)) dan diisi di panel admin:
- **Bayar:** tablet membuat tagihan QRIS lewat server, lalu mengecek status tiap 3 detik. QR berlaku 10 menit. Kalau pelanggan kembali atau QR kedaluwarsa, tagihan dibatalkan. Mode Sandbox memakai simulator Midtrans.
- **Galeri:** di layar hasil muncul QR. Foto berframe dan semua foto satuan (sudah difilter) diunggah ke folder Google Drive per sesi di latar belakang. Kalau internet putus, unggahan dicoba ulang otomatis.
- **Tambah cetak:** di layar hasil pelanggan bisa memilih tambah 1–10 lembar (harga per lembar diatur di panel admin, bawaan Rp 5.000). Setelah QRIS lunas, dialog cetak langsung terbuka dengan jumlah lembar yang dibeli. Di mode uji, langsung dicetak tanpa bayar.
- **Hapus otomatis:** server menghapus folder sesi yang umurnya lebih dari 3 hari (dicek tiap jam).

## Cara pakai Tes Kamera

1. Buka halaman GitHub Pages repo ini di **Google Chrome** (tablet Android atau PC).
2. Atur kamera (nama menu versi bahasa Inggris):
   - MENU → Network → Smartphone Connect → Smartphone Connection → **Off**
   - MENU → Network → PC Remote Function → PC Remote → **On**
   - PC Remote Cnct Method → **USB**
   - Still Img. Save Dest. → **PC+Camera** (SD card terpasang)
   - File Format → **JPEG**
3. Colok kamera ke tablet, tekan **Sambungkan kamera**, pilih ZV-E10.
4. Kalau ada masalah, tekan **Salin log** dan kirim isinya.

Halaman ini tidak memakai tombol "Capture" ala gPhoto2 yang menunggu tanpa batas. Aplikasi menekan rana seperti jari (setengah tekan, tekan penuh, lepas), lalu menunggu tanda "foto siap" dari kamera dengan batas waktu. Kalau kamera tidak merespons, aplikasi mereset koneksi sendiri hingga 3 kali.

## Menjalankan uji otomatis

```bash
node tests/mock-test.mjs
node tests/reconnect-test.mjs
node tests/camera-settings-test.mjs
node tests/server-test.mjs
node tests/lib-test.mjs
```

## Mengaktifkan GitHub Pages

Settings → Pages → Build and deployment → Source: **Deploy from a branch** → Branch: **main**, folder **/ (root)** → Save. Halaman akan tersedia di `https://<username>.github.io/photobooth/`.
