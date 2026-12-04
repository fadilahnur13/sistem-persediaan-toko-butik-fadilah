# Sistem Persediaan Butik

Aplikasi web Fadilah Boutique untuk mencatat persediaan bahan baku dan barang jadi. Frontend statis menggunakan Supabase untuk autentikasi dan penyimpanan data.

**Buka aplikasi:** [Fadilah Boutique](https://fadilahnur13.github.io/sistem-persediaan-toko-butik-fadilah/)

## Cakupan fitur

- Master bahan baku dengan SKU unik dan satuan ukur; master barang jadi dengan satu SKU untuk setiap kombinasi nama produk, warna, dan ukuran serta harga jual manual.
- Master supplier untuk sumber pembelian persediaan.
- Pembelian bahan baku dan barang jadi per tanggal, supplier, kuantitas, dan harga perolehan per satuan untuk membentuk layer FIFO.
- Pemakaian bahan baku dan pengeluaran barang jadi menggunakan FIFO perpetual; penjualan, kerusakan, retur pelanggan, dan stock opname dicatat sebagai mutasi sesuai jenis persediaan.
- Kartu FIFO gabungan per bahan atau SKU produk, stock opname untuk keduanya, serta laporan nilai persediaan terpisah.
- Laporan biaya pemakaian bahan baku dan laporan HPP/laba kotor barang jadi terpisah agar nilai bahan baku tidak dihitung dua kali.

Sistem tidak menyediakan modul produksi/manufaktur, resep/BOM, bahan habis pakai, atau upah jahit. Pemakaian bahan baku hanya dicatat sebagai pengeluaran persediaan terpisah dan tidak otomatis dipindahkan ke nilai barang jadi.

## Menjalankan aplikasi

1. Masuk dengan akun yang telah dibuat di **Supabase → Authentication → Users**. Pendaftaran akun tidak disediakan di aplikasi.
2. Pastikan frontend memakai Supabase project URL dan publishable/anon key yang benar di `frontend/js/config.js`. Jangan pernah menaruh password database atau `service_role` key di frontend.
3. Pada project Supabase yang sudah berisi data, cocokkan berkas di `supabase/migrations/` dengan migration history project dan terapkan hanya migrasi yang belum pernah dijalankan, sesuai urutan. Migrasi FIFO persediaan bahan baku menambahkan mutasi dan opname bahan serta menjaga histori persediaan yang sudah ada.
4. Buka aplikasi GitHub Pages atau jalankan frontend statis lokal melalui server HTTP.

Workflow GitHub Pages menerbitkan folder `frontend` saat perubahan didorong ke branch `main`. Workflow migrasi menerapkan SQL melalui secret `SUPABASE_DB_URL`.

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
