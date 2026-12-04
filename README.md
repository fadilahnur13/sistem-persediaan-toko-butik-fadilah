# Sistem Persediaan Toko Butik

Aplikasi web Fadilah Boutique untuk mengelola persediaan pakaian siap jual. Frontend statis menggunakan Supabase untuk autentikasi dan penyimpanan data.

**Buka aplikasi:** [Fadilah Boutique](https://fadilahnur13.github.io/sistem-persediaan-toko-butik-fadilah/)

## Fitur

- Dashboard nilai aset stok, total pcs, peringatan stok minimum, dan HPP bulanan.
- Master data pakaian (SKU, kategori, warna, ukuran, harga jual, dan stok minimum) serta supplier.
- Pencatatan barang masuk, penjualan, retur supplier, barang rusak/cacat, dan Stock Opname.
- Kartu persediaan per produk dengan rincian lapisan biaya LIFO.
- Laporan persediaan dan laporan HPP berdasarkan rentang tanggal; laporan dapat dicetak atau diunduh sebagai Excel.
- Pembaruan stok, perhitungan LIFO, dan jurnal transaksi secara atomik melalui trigger database.
- Validasi input pada formulir.
- Saran SKU dibuat otomatis berdasarkan kategori pakaian. Riwayat kategori bawahan dari katalog lama tetap dipertahankan; perubahan stok dicatat melalui aktivitas agar saldo, lapisan biaya, dan jurnal tetap terhubung.

## Memulai

1. Buka link aplikasi di atas.
2. Masuk menggunakan akun email yang sudah dibuat oleh pengelola di **Supabase → Authentication → Users**. Aplikasi tidak menyediakan pendaftaran akun.
3. Pengguna yang masuk mengakses data butik yang sama di project Supabase.

Untuk project database baru yang masih kosong, jalankan **hanya** `backend/database.sql`
melalui **Supabase → SQL Editor**. File ini berisi setup skema lengkap untuk versi
aplikasi saat ini dan tidak mengisi data contoh. Jangan jalankan file setup ini pada
database yang sudah berisi data. Untuk project yang sudah berjalan, biarkan migrasi
di `supabase/migrations/` diterapkan berurutan melalui workflow GitHub Actions;
jangan gabungkan atau jalankan ulang migrasi lama secara manual.
Jika project baru akan memakai workflow tersebut, selaraskan dahulu riwayat migrasi
Supabase dengan snapshot setup ini agar migrasi lama tidak dicoba ulang.

Untuk mengosongkan seluruh data operasional dan mulai dari nol, jalankan
`supabase/reset_operational_data.sql` melalui SQL Editor setelah seluruh migrasi
selesai. Skrip reset menghapus data bahan, barang, supplier, transaksi, opname,
jurnal, dan lapisan persediaan, serta mereset nomor urut; akun login, skema, dan
konfigurasi tetap ada. Penghapusan ini permanen. Konfigurasi URL project dan
publishable/anon key aplikasi berada di `frontend/js/config.js`. Jangan pernah
menaruh password database atau `service_role` key di frontend.

## Deploy dan migrasi

- GitHub Actions menerbitkan folder `frontend` ke GitHub Pages pada push ke branch `main`.
- Setup database baru dilakukan sekali secara manual menggunakan `backend/database.sql`.
- Migrasi berikutnya dapat dibuat sebagai file timestamp `.sql` di `supabase/migrations/`. Workflow migrasi membutuhkan repository secret `SUPABASE_DB_URL` dan hanya menjalankan migrasi incremental—bukan mengulang skrip setup awal.
- Petunjuk migrasi lebih lengkap ada di [backend/docs/github-supabase-migrations.md](backend/docs/github-supabase-migrations.md).

## Struktur repository

```text
├── .github/workflows/       # Deploy GitHub Pages dan migrasi Supabase
├── backend/
│   ├── database.sql         # Setup lengkap untuk database Supabase baru
│   └── docs/                # Dokumentasi database
├── frontend/
│   ├── css/
│   ├── js/
│   └── index.html
└── supabase/
    ├── config.toml
    └── migrations/
```

## Teknologi

- HTML, CSS, dan JavaScript.
- Supabase PostgreSQL, Supabase Auth, dan Supabase JavaScript Client v2.
- GitHub Pages.

Dokumentasi tabel, relasi, trigger, dan kebijakan akses tersedia di [backend/docs/skema-database.md](backend/docs/skema-database.md).
