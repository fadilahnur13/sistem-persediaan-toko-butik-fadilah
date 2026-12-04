# Sistem Persediaan Butik

Aplikasi web Fadilah Boutique untuk mencatat persediaan bahan baku dan barang jadi. Frontend statis menggunakan Supabase untuk autentikasi dan penyimpanan data.

**Buka aplikasi:** [Fadilah Boutique](https://fadilahnur13.github.io/sistem-persediaan-toko-butik-fadilah/)

## Cakupan fitur

- Master bahan baku dengan SKU unik dan satuan ukur; master barang jadi dengan satu SKU untuk setiap kombinasi nama produk, warna, dan ukuran. Harga jual barang jadi diperbarui otomatis saat stok masuk dari HPP dan target gross margin.
- Master supplier untuk sumber pembelian persediaan; stok masuk internal barang jadi tidak memerlukan supplier atau metode pembayaran.
- Pembelian bahan baku dan barang jadi per tanggal, supplier, kuantitas, dan harga perolehan per satuan untuk membentuk layer FIFO.
- Stok masuk internal barang jadi mencatat takaran bahan per pcs, TKL dan BOP per pcs, serta jumlah unit masuk. Bahan dikonsumsi dengan FIFO; HPP aktual batch mencakup bahan FIFO + TKL + BOP per unit.
- Target gross margin stok masuk barang jadi default 45% dan dapat diubah pada transaksi. Saran harga jual memakai HPP ÷ (1 − margin) lalu dibulatkan ke ribuan terdekat; harga tersebut otomatis diperbarui pada SKU.
- Pemakaian bahan baku dan pengeluaran barang jadi menggunakan FIFO perpetual; penjualan, kerusakan, retur pelanggan, dan stock opname dicatat sebagai mutasi sesuai jenis persediaan.
- Kartu FIFO gabungan per bahan atau SKU produk menampilkan saldo kuantitas dan nilai persediaan berjalan, serta sisa layer FIFO.
- Stock opname untuk kedua jenis persediaan serta laporan nilai persediaan terpisah.
- Laporan biaya pemakaian bahan baku, bahan yang ditransfer ke barang jadi, dan laporan HPP/laba kotor barang jadi dipisahkan agar nilai bahan baku tidak dihitung dua kali.

Sistem tidak menyediakan modul produksi/manufaktur lengkap, resep/BOM, pesanan kerja, atau bahan habis pakai. Pencatatan internal hanya menghitung komponen biaya per pcs yang benar-benar dimasukkan pengguna; tidak ada perencanaan atau resep produksi.

## Menjalankan aplikasi

1. Masuk dengan akun yang telah dibuat di **Supabase → Authentication → Users**. Pendaftaran akun tidak disediakan di aplikasi.
2. Pastikan frontend memakai Supabase project URL dan publishable/anon key yang benar di `frontend/js/config.js`. Jangan pernah menaruh password database atau `service_role` key di frontend.
3. Pada project Supabase yang sudah berisi data, cocokkan berkas di `supabase/migrations/` dengan migration history project dan terapkan hanya migrasi yang belum pernah dijalankan, sesuai urutan. Migrasi harga otomatis menambahkan kalkulasi HPP internal FIFO, input TKL/BOP, dan pembaruan harga jual. Migrasi pembersihan transaksi hanya menghapus tiga pemakaian manual yang diminta bila detail layer dan saldo FIFO lolos validasi.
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
