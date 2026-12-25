# Orc Quota

Kuota Claude di status bar VS Code.

Ekstensi tidak resmi. Tidak dibuat, didukung, atau berafiliasi dengan Anthropic. Claude dan Claude Code adalah merek milik Anthropic.

    S: █████████░ 92% · 1h 12m

Kuota sesi 5 jam yang terpakai, lalu sisa waktu sampai reset. Kuning mulai 70%, merah mulai 90%. Klik untuk memperbarui.

Kuota mingguan (`W`) ikut tampil saat mencapai 70%. Arahkan kursor untuk rincian dan perkiraan kapan kuota sesi habis.

Butuh ekstensi Claude Code yang sudah login dengan akun langganan. Saat akun diganti, kuota ikut berganti.

## Memasang

Unduh berkas `.vsix` dari [Releases](https://github.com/UglyOrc/orc-quota/releases), lalu di VS Code tekan `Ctrl+Shift+P` dan pilih **Extensions: Install from VSIX**. Jangan klik dua kali berkasnya, karena bisa terbuka di Visual Studio, bukan VS Code.

## Pengaturan

| Nama | Default | Pilihan |
|---|---|---|
| `orcQuota.display` | `session` | `session`, `weekly`, `both` |
| `orcQuota.percentage` | `used` | `used`, `remaining` |
| `orcQuota.refreshMinutes` | `5` | menit, `0` = hanya saat diklik |
| `orcQuota.claudePath` | kosong | path ke program `claude` |

## Cara kerja

Data dibaca dari teks hasil `claude -p "/usage"`, tanpa memakai token model. Perintah itu dijalankan oleh Claude Code yang terpasang, dengan login pengguna sendiri, dan hanya saat jendela VS Code aktif.

ID akun dibaca dari `.claude.json` untuk mengenali pergantian akun dan disimpan di PC ini saja. Token login tidak dibaca, dan ekstensi ini tidak mengirim data ke pihak lain. Jika formatnya berubah, sesuaikan `src/usage.js`.

## Pengembangan

    npm test
    npm run package
    code --install-extension orc-quota-0.2.1.vsix --force

## Pembuatan

Kode dan dokumentasi ekstensi ini dibuat dengan bantuan AI (Claude). Pengembang menentukan ide, fitur, dan arah desain, mengawasi prosesnya, dan telah meninjau kodenya. Gambar orc pada ikon adalah karya asli pengembang.

## Lisensi

MIT. Pemakaian Claude tetap mengikuti ketentuan Anthropic.
