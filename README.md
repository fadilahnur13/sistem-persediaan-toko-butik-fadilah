# Sistem Persediaan Barang Jadi Butik

Aplikasi web Fadilah Boutique untuk mencatat stok produk butik siap jual. Frontend statis menggunakan Supabase untuk autentikasi dan penyimpanan data.

**Buka aplikasi:** [Fadilah Boutique](https://fadilahnur13.github.io/sistem-persediaan-toko-butik-fadilah/)

## Cakupan fitur

- Master barang jadi dengan satu SKU untuk setiap kombinasi nama produk, warna, dan ukuran. Harga jual tiap SKU diatur manual.
- Master supplier dan sumber barang masuk: vendor, internal butik, atau mitra penjahit.
- Transaksi stok masuk dengan tanggal, supplier/sumber, kuantitas, dan HPP per pcs.
- Penjualan dan pengeluaran stok menggunakan FIFO perpetual; kerusakan dan retur pelanggan dicatat sebagai mutasi persediaan.
- Stock opname membandingkan stok fisik dengan saldo sistem serta mencatat penyesuaian FIFO.
- Kartu persediaan per SKU, laporan nilai persediaan, dan laporan HPP/laba kotor berdasarkan periode.
- Dashboard nilai persediaan barang jadi, jumlah unit, stok minimum, dan HPP bulan berjalan.

Modul produksi/manufaktur, bahan baku, bahan habis pakai, resep produksi, dan upah jahit tidak tersedia pada antarmuka aplikasi. Tabel dan riwayat legacy yang mungkin sudah tersimpan di Supabase tidak dihapus oleh perubahan ini agar data lama tetap aman.

## Menjalankan aplikasi

1. Masuk dengan akun yang telah dibuat di **Supabase → Authentication → Users**. Pendaftaran akun tidak disediakan di aplikasi.
2. Pastikan frontend memakai Supabase project URL dan publishable/anon key yang benar di `frontend/js/config.js`. Jangan pernah menaruh password database atau `service_role` key di frontend.
3. Pada project Supabase yang sudah berisi data, cocokkan berkas di `supabase/migrations/` dengan migration history project dan terapkan hanya migrasi yang belum pernah dijalankan, sesuai urutan. Perubahan ini menambah FIFO, jenis sumber supplier, serta validasi SKU dan mempertahankan tabel/riwayat legacy.
4. Buka aplikasi GitHub Pages atau jalankan frontend statis lokal melalui server HTTP.

Workflow GitHub Pages menerbitkan folder `frontend` saat perubahan didorong ke branch `main`. Migrasi database tetap membutuhkan konfigurasi workflow dan secret `SUPABASE_DB_URL`; perubahan lokal ini belum menerapkan migrasi ke Supabase atau mengirim perubahan ke GitHub.

## Struktur repository

```text
├── .github/workflows/
├── backend/
│   ├── database.sql
│   └── docs/
├── frontend/
│   ├── css/
│   ├── js/
│   └── index.html
└── supabase/
    └── migrations/
```

Dokumentasi database: [backend/docs/skema-database.md](backend/docs/skema-database.md). Petunjuk workflow Supabase/GitHub: [backend/docs/github-supabase-migrations.md](backend/docs/github-supabase-migrations.md).
