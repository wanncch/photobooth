# Photobooth

Aplikasi photobooth self-service berbasis web yang mengontrol kamera mirrorless langsung dari browser lewat kabel USB (WebUSB + protokol PTP). Kamera pertama yang didukung: **Sony ZV-E10** dalam mode PC Remote.

## Isi repo

| Folder | Isi |
| --- | --- |
| `tes-kamera/` | Halaman uji koneksi kamera: sambung, live view, jepret 3-2-1, foto dari tombol fisik, unduh, log |
| `tes-kamera/ptp.js` | Komunikasi PTP lewat WebUSB: antrean perintah, batas waktu, buang paket nyasar, reset |
| `tes-kamera/sony.js` | Perintah khusus Sony: handshake PC Remote, tombol rana, cek foto menunggu (0xD215), live view |
| `tests/mock-test.mjs` | Uji otomatis dengan kamera tiruan (tanpa hardware) |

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
```

## Mengaktifkan GitHub Pages

Settings → Pages → Build and deployment → Source: **Deploy from a branch** → Branch: **main**, folder **/ (root)** → Save. Halaman akan tersedia di `https://<username>.github.io/photobooth/`.
