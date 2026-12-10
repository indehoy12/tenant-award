# Tenant Excellence Awards 2026 — Registration System
Industropolis Batang · dibangun oleh Sumber Rejeki Tech · mengikuti PRD v3.0 · TypeScript, React + Vite, Tailwind CSS, Netlify Functions, Firebase (Firestore + Authentication) — sama seperti sistem seminar.

Proyek ini adalah **hasil adaptasi sistem seminar** ke kebutuhan PRD. Pengiriman email (Gmail SMTP + nodemailer + Sandi Aplikasi) dan WhatsApp (Fonnte) memakai cara yang sama dengan seminar, termasuk alurnya, dan template pesannya diteruskan.

## Yang berubah dari sistem seminar
| Seminar | Sistem ini (sesuai PRD) |
|---|---|
| Peserta mendaftar sendiri, tiket per peserta | Tenant **tidak** mendaftar; admin mengelola tenant, 1 undangan + 1 QR per tenant |
| Firebase / Firestore | **Tetap sama** (Firestore + Authentication). Browser hanya membaca; semua penulisan lewat Netlify Functions (Firebase Admin) |
| JavaScript + Bootstrap | **TypeScript + Tailwind CSS** |
| QR berisi ID tiket | QR berisi **token acak**; database hanya menyimpan **hash SHA-256**; tanpa data pribadi |
| Scanner kamera + input manual | Scanner **kamera + USB (HID keyboard)** + input manual, anti-scan ganda |
| WhatsApp via Fonnte | **Tetap sama** (Fonnte); tenant dengan email valid menerima WA singkat yang mengarahkan ke email |
| Email Gmail SMTP | **Tetap sama** (Gmail SMTP) |
| Admin tunggal | 3 role: Superadmin, Admin, Petugas Registrasi (dijaga di backend + aturan Firestore) |
| 1 peserta = 1 orang | Banyak **nama perwakilan**, ganti nama saat check-in, penyesuaian jumlah, riwayat sebelum/sesudah |
| Laporan XLSX sederhana | **5 laporan** XLSX/CSV bergaya PRD 17.6 + unduh 5 sheet sekaligus |
| — | Audit log permanen (tidak bisa diubah/dihapus), import XLSX/CSV dengan pratinjau, manajemen pengguna |

## Tema & data acara (dari undangan IBEX 2026)
- **Identitas visual** dari PDF undangan: navy `#03194a`, emas, judul serif, piala, strip logo Danantara Indonesia · Indonesia SEZ · Industropolis Batang, dan ilustrasi kawasan (`public/brand/`). Dipakai di login, sidebar, halaman undangan digital, email, dan laporan XLSX (header navy-emas, piala sebagai logo bila logo belum diunggah).
- **Data awal acara** otomatis terisi saat `npm run bootstrap` dijalankan: *Industropolis Batang Tenant Excellence Awards 2026 · Gala Dinner*, Jumat 11 Desember 2026, waktu acara 17.30–21.30 WIB, Nusantara Ballroom, Marketing Gallery Level 2, Kawasan Industri Terpadu Batang, beserta **susunan acara 7 sesi**. Semua dapat diubah di *Pengaturan Acara* (termasuk editor susunan acara). **URL Google Maps belum diisi** karena tidak ada di PDF — isi sendiri agar tombol peta muncul.
- **Undangan digital** (`/undangan/<token>`), email, dan WhatsApp berbahasa **Inggris** mengikuti kalimat undangan resmi ("We are delighted to invite you…", "Time: 5:30 PM – 9:30 PM WIB"). Antarmuka panitia tetap berbahasa Indonesia.
- Logo di `public/brand/logos.png` diambil dari PDF (resolusi ±1000 px). Untuk hasil paling tajam, ganti dengan berkas logo asli (PNG transparan) menggunakan nama yang sama.

## Cara menjalankan
**1. Firebase** — buat project (paket Spark gratis cukup). Aktifkan **Authentication → Sign-in method → Email/Password** dan **Firestore Database** (mode produksi). Tempel isi `firestore.rules` di Firestore → Rules → Publish (atau `firebase deploy --only firestore:rules`). Ambil konfigurasi web app (Project settings → Your apps) untuk `VITE_FB_*`, dan buat kunci Admin di Project settings → Service accounts → *Generate new private key* untuk `FB_*`.

**2. Environment** — salin `.env.example` ke `.env` dan isi. Di Netlify isi variabel yang sama (Site configuration → Environment variables).
- `VITE_FB_*` (frontend) dan `FB_PROJECT_ID`, `FB_CLIENT_EMAIL`, `FB_PRIVATE_KEY` (server, dari file JSON kunci Admin; kunci privat boleh satu baris dengan `\n` literal).
- `QR_SECRET`: string acak panjang (`openssl rand -base64 48`). **Jangan diganti setelah undangan dikirim** (token QR diturunkan darinya).
- `SITE_URL`: alamat produksi, mis. `https://nama-situs.netlify.app`.
- Email: `GMAIL_USER`, `GMAIL_APP_PASSWORD` (Sandi Aplikasi 16 karakter), `MAIL_FROM_NAME`.
- WhatsApp (Fonnte): `FONNTE_TOKEN`.

**3. Superadmin pertama** — `npm install` lalu `npm run bootstrap` (interaktif, hanya berjalan bila belum ada Superadmin). Skrip ini juga membuat data awal acara dan pengaturan sistem.

**4. Jalankan** — `npx netlify dev` (frontend + fungsi backend). Hanya `npm run dev` tidak cukup karena fungsi backend tidak jalan. Produksi: hubungkan repo ke Netlify (`netlify.toml` sudah disiapkan).

**5. Urutan kerja** — Pengaturan Acara → Import/tambah tenant → Generate QR → Distribusi Undangan → hari-H: Registrasi → Scan QR.

## Pengiriman undangan (sama seperti sistem seminar)
- **Email dulu, WhatsApp menyusul.** Email membawa undangan lengkap (rincian acara, Google Maps, tautan undangan, QR sebagai gambar). Tombol *WhatsApp yang belum* hanya memproses tenant yang emailnya sudah terkirim, atau yang tidak punya email valid.
- **WhatsApp (Fonnte):** tenant dengan email valid menerima pesan singkat (email disamarkan, mis. `ma***@gmail.com`) yang mengarahkan ke emailnya dan memuat tautan undangan. Tenant tanpa email valid menerima undangan penuh; QR dikirim sebagai gambar lewat `/qr/<token>.png` (fungsi `netlify/functions/qr.mts`) dan bila Fonnte menolak gambar, otomatis jatuh ke teks + tautan.
- **Pengiriman massal** bisa dipecah per kelompok dengan jeda (bawaan 10 tenant per kelompok, jeda 3 menit) selain jeda per pesan di Pengaturan. Biarkan tab tetap terbuka.
- Jalur *WA manual* (`wa.me`) dihapus karena hanya cadangan untuk WAHA.
- `FONNTE_TOKEN` diisi di Netlify > Environment variables. Cek koneksi di Pengaturan WhatsApp.

## Model data Firestore
`users` (profil + role, id = UID) · `event/main` · `settings/main` · `tenants` · `invitations` · `representatives` · `attendance` (id = id tenant) · `overview` (ringkasan per tenant untuk semua staf) · `checkin_logs` · `rep_logs` · `distribution_logs` · `activity_logs` · `import_logs` · `tokens` (hash token QR, hanya server).
- **Browser hanya membaca** (lihat `firestore.rules`); data tenant & undangan hanya untuk Admin/Superadmin. Petugas membaca `overview` (nama tenant, kode, jumlah) tanpa email/WhatsApp tenant.
- Data tampil **realtime** (listener Firestore, seperti seminar) tanpa polling, jadi kuota baca gratis tetap hemat. Hanya audit log yang dimuat lewat server (filter per role) dan diperbarui tiap menit di Dashboard.
- Logo & banner acara dikecilkan di browser lalu disimpan sebagai gambar pada dokumen `event/main` (tanpa Firebase Storage, yang kini butuh paket berbayar).

## Keamanan
- Pembatasan role dijaga di **Netlify Functions dan aturan Firestore**, bukan hanya menu. Semua penulisan hanya dari server setelah memeriksa token login, role, dan status aktif akun di setiap permintaan (akun yang dinonaktifkan langsung ditolak dan sesinya dicabut).
- Hash token QR disimpan di koleksi `tokens` yang tertutup bagi browser. Token asli diturunkan server dengan HMAC (`QR_SECRET` + id undangan + versi) saat dikirim/diunduh; **Buat ulang QR** menaikkan versi dan menghapus hash lama sehingga QR lama otomatis tidak berlaku.
- Log (`activity_logs`, `checkin_logs`, `rep_logs`, `distribution_logs`, `import_logs`) hanya ditambah oleh server; tidak ada kode maupun aturan yang mengubah/menghapusnya, dan browser tidak punya hak tulis sama sekali. (Berbeda dari versi SQL, tidak ada pemicu database yang menolak perubahan dari kunci Admin: siapa pun yang memegang kunci service account Firebase tetap bisa mengubahnya, jadi simpan kunci itu rapat-rapat.)
- Check-in = satu **transaksi Firestore** pada dokumen `attendance` berid = id tenant, sehingga dua petugas yang memindai tenant yang sama tidak menghasilkan data ganda.
- Kunci rahasia hanya ada di environment server; halaman Pengaturan hanya menampilkan status "terkonfigurasi".

## Aturan jumlah perwakilan
`Jumlah nama` = nama berstatus bukan *digantikan*; `Hadir` = nama berstatus *hadir*; `Penyesuaian` = angka terpisah (orang hadir tanpa nama lengkap, tanpa nama fiktif); **`Jumlah akhir` = Hadir + Penyesuaian**. Semua dihitung otomatis oleh server.

## Penyimpangan / tambahan terhadap PRD (disengaja)
- Koleksi tambahan `settings` (pengaturan non-rahasia), `overview`, `tokens`, serta kolom tambahan pada log (`user_name`, `user_role`, `reason`, nama tenant/petugas disimpan di tiap catatan) dan `invitations` (`token_version`, `is_active`).
- `invitation_url` hanya menyimpan alamat dasar halaman undangan; tautan lengkap berisi token tidak disimpan agar token tidak bocor lewat database.
- Admin melihat audit log **operasional** saja (bukan log login/akun/pengaturan sistem); Superadmin melihat semuanya.
- Reset password memakai password sementara acak yang ditampilkan sekali kepada Superadmin.
- Mengganti password sendiri meminta login yang baru (aturan Firebase); bila diminta, keluar lalu login ulang.

## Pengujian yang sudah dilakukan
- `tsc --strict` (frontend + fungsi) dan `vite build` bersih.
- Uji logika server (58 pemeriksaan) terhadap Firestore tiruan di memori: tenant (duplikat nama, validasi, normalisasi nomor), import bertahap, pembuatan/pembuatan-ulang QR (QR lama tidak berlaku), check-in transaksional (hitungan hadir+penyesuaian, log sebelum/sesudah, tanpa data setengah jadi saat ditolak, tanpa log ganda), soft-delete, pembatasan role, filter audit Admin vs Superadmin, akun nonaktif.
- Uji unit: token QR, parser hasil scan, normalisasi nomor HP, pesan WA/email, dan isi file XLSX.

## Belum bisa diuji di lingkungan pengembangan (wajib dicoba sebelum acara — PRD §22)
Karena memerlukan akun/perangkat nyata: **aturan Firestore (`firestore.rules`) dan koneksi ke project Firebase sungguhan** (tidak ada emulator di lingkungan pengembangan; uji login tiap role dan pastikan Petugas tidak bisa membuka data tenant), kirim Gmail dan Fonnte sungguhan, kamera di HP/laptop, **scanner USB milik Anda** (cek apakah mengirim Enter; bila tidak, pilih "Tanpa akhiran" di halaman Scan), unduh logo ke XLSX, dan beban check-in bersamaan. Gmail dibatasi ±500 email/hari; Fonnte bukan WhatsApp Business API resmi (kirim bertahap).

## Kecepatan & kelancaran (scan check-in)

Alur scan dibuat tanpa menunggu server:

- **Pencocokan QR di browser.** Koleksi `overview` (sudah realtime di browser petugas) kini menyimpan `token_hash` = SHA-256 token QR aktif. Hasil scan di-hash lalu dicocokkan langsung; hash tidak bisa dibalik menjadi token, jadi QR tetap tidak bisa dipalsukan. Detail tenant dibaca langsung dari Firestore. Bila tidak cocok / data belum termuat, sistem otomatis memakai fungsi server (perilaku lama).
- **Simpan check-in di latar belakang** pada halaman Scan: panel langsung tertutup dan petugas bisa scan tenant berikutnya. Galat jaringan dicoba ulang otomatis; bila tetap gagal muncul peringatan tetap dengan tombol *Coba lagi*. Nama baru memakai id dari browser (`cid`) sehingga percobaan ulang tidak membuat nama ganda.
- Pencatatan *scan ulang* / *scan gagal* dikirim di latar belakang (aksi `scan_log`), tidak lagi menahan tampilan hasil.
- Fungsi `checkin` dijaga tetap hangat (ping saat halaman dibuka, tiap 4 menit, dan saat tab aktif kembali).
- Pemindai kamera (BarcodeDetector / `jsqr`) dimuat saat dibutuhkan; Riwayat Check-in mulai dari 300 catatan (bisa *Muat lebih banyak*); Import tenant tidak lagi membaca seluruh koleksi pada tiap kelompok baris.

**Langkah setelah deploy (sekali):**
1. `npm run backfill-scan` — mengisi `token_hash` untuk undangan yang sudah ada (memakai `.env` yang sama dengan Netlify, termasuk `QR_SECRET`). Aman diulang. Tanpa ini scan tetap benar, tetapi scan pertama tiap tenant lewat server.
2. Samakan **region Netlify Functions** dengan **lokasi Firestore** (Netlify: Site configuration → Functions → Region; Firebase: Firestore → lokasi database). Fungsi di benua lain dari database menambah jeda ratusan milidetik pada *setiap* pembacaan database di server.

## Seating: import meja + data tamu (IBEX 2026)
Urutan: **(1)** Seating › Manajemen Meja › *Import XLSX* (file meja: Nomor Meja, Label, Kategori, Kapasitas (orang), Host, Posisi X/Y) → **(2)** Import Tenant (file tamu: kolom *Meja*, sheet *Cadangan* dengan kolom Meja + Jumlah Cadangan). Tenant, perwakilan, undangan/QR, penempatan di meja, dan tempat cadangan masuk sekaligus; semua divalidasi di pratinjau dan diperiksa ulang di server (meja harus ada, jumlah orang ≤ kapasitas meja).
- **Hanya nomor meja** yang dipakai; nomor kursi tidak ada di tampilan, import, laporan, maupun undangan. Tiap perwakilan menempati satu tempat di meja (tenant tanpa perwakilan = satu tempat); tempat internal dipilih otomatis. Kolom *Meja* boleh berisi `Meja 3` atau `3`; satu tenant di beberapa meja: `Meja 3; Meja 4`. Format lama (`Meja 3 · Kursi 1, 2`) tetap terbaca, nomor kursinya diabaikan.
- Denah mengikuti sheet EO: panggung kanan, FOH kiri, karpet merah tengah; meja 1–26 otomatis diposisikan bila X/Y kosong; warna per kelompok meja.
- Penempatan "yatim" (tenant sudah dihapus) tidak dihitung/ditampilkan dan bisa dibersihkan; *Hapus semua data* kini ikut mengosongkan penempatan (meja tetap); hapus tenant melepas tempatnya di meja.

## Modul Golf Networking (12 Des 2026)

Berdiri sendiri, tidak memakai data tenant. Koleksi Firestore sendiri: `golf_guests` (tamu) dan `golf_logs` (riwayat check-in & distribusi), keduanya hanya diakses lewat fungsi `golf` (browser tidak punya akses langsung).

| Menu | Rute | Role |
|---|---|---|
| Dashboard Golf | `/app/golf` | semua |
| Data Tamu | `/app/golf/tamu` | semua (ubah/tambah/hapus: admin) |
| Link & QR Code | `/app/golf/undangan` | admin |
| Distribusi Undangan | `/app/golf/distribusi` | admin |
| Scan QR Code | `/app/golf/scan` | semua |
| Data Kehadiran | `/app/golf/kehadiran` | semua (batal hadir: admin) |
| Riwayat Check-in | `/app/golf/riwayat` | semua |
| Laporan Golf | `/app/golf/laporan` | admin |

Kolom data tamu = kolom formulir konfirmasi publik (`/golf/konfirmasi`): nama, perusahaan, jabatan, WhatsApp, email, konfirmasi (ikut/tidak), catatan. Petugas registrasi tidak menerima WhatsApp/email/status distribusi tamu. Distribusi WhatsApp memakai Fonnte yang sama dengan Tenant Award (`FONNTE_TOKEN`).

### Ukuran jersey (Golf)
- Formulir konfirmasi publik (`/golf/konfirmasi`): jika memilih **I will join**, tamu wajib memilih ukuran jersey (XXS, XS, S, M, L, XL, 2XL, 3XL, 4XL, 5XL; sesuai size chart jersey, "XXL" otomatis dibaca 2XL saat import). Setelah terkirim, layar sukses menampilkan ringkasan data yang dikonfirmasi, termasuk ukuran jersey.
- Disimpan di field `jersey` pada `golf_guests`. Tampil di Data Tamu (kolom + form ubah/tambah), Data Kehadiran, hasil Scan QR, Dashboard (rekap per ukuran), Import Excel (kolom opsional "Ukuran Jersey"), dan Laporan Golf (kedua sheet).
- Ukuran yang dikirim formulir menggantikan isian lama (itu pilihan tamu sendiri); kontak lain tetap hanya mengisi yang kosong.

### Reset data Golf (Superadmin)
Pengaturan → Sistem → *Reset data uji coba* (fungsi `reset`, kata konfirmasi diperiksa ulang di server, tercatat di log aktivitas):
- **Reset check-in Golf** (`RESET GOLF`): mengosongkan check-in semua tamu dan menghapus riwayat check-in Golf. Data tamu, jersey, link/QR, dan riwayat distribusi tetap.
- **Hapus semua data Golf** (`HAPUS GOLF`): menghapus seluruh `golf_guests` dan `golf_logs`. Link/QR undangan yang sudah dibagikan tidak berlaku lagi. Data Tenant Award tidak tersentuh.

### Akses per acara & tautan nama (Golf)
- Setiap akun Admin/Petugas punya **Akses acara**: Tenant Award, Golf, atau keduanya (Superadmin selalu keduanya; akun lama tanpa field dianggap keduanya). Diatur di Manajemen Pengguna. Dipaksa di backend (`requireCaller(..., scope)`), `firestore.rules`, menu, dan rute. **Deploy ulang aturan:** `firebase deploy --only firestore:rules`.
- Tautan undangan Golf berbentuk `/golf/<nama-tamu>` (mis. `/golf/budi-santoso`; nama kembar diberi `-2`, dst). Tautan lama berbentuk kode acak tetap berlaku. Slug tamu lama dibuat otomatis saat Admin membuka halaman Golf.
