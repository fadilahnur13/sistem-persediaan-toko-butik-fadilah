# Skema Persediaan Butik

## Ruang lingkup aktif

Aplikasi mengelola dua jenis persediaan terpisah: bahan baku dan barang jadi butik. Keduanya memiliki SKU, kuantitas, stock opname, kartu FIFO, dan mutasi masing-masing. Barang jadi memiliki varian nama/warna/ukuran serta SKU per varian. Harga jual SKU internal diperbarui otomatis dari HPP batch dan target gross margin yang diisi pada transaksi; harga dibulatkan ke ribuan terdekat. Bahan baku disimpan dengan unit masing-masing seperti meter, yard, atau pcs.

Sistem tidak menyediakan modul produksi/manufaktur lengkap, resep/BOM, pesanan kerja, atau bahan habis pakai. Untuk stok masuk barang jadi dari sumber internal, pengguna mencatat takaran bahan per pcs, TKL per pcs, BOP per pcs, dan kuantitas barang jadi masuk. Sistem mengonsumsi bahan dengan FIFO; biaya bahan aktual batch ditambah TKL dan BOP menjadi HPP layer barang jadi. Tabel produksi dan riwayat lama tidak dihapus otomatis agar histori tidak hilang.

## Tabel aktif

| Tabel | Kegunaan |
|---|---|
| `bahan_baku` | Master bahan dengan SKU unik, nama, kategori, satuan ukur, saldo stok, dan batas minimum. |
| `barang_jadi` | Master SKU: kode unik, nama, kategori, ukuran, warna, harga jual otomatis, saldo stok, dan batas minimum. |
| `supplier` | Vendor/pemasok persediaan. |
| `transaksi` | Riwayat pembelian/pemakaian bahan, mutasi barang jadi, penjualan, retur, kerusakan, dan penyesuaian opname. |
| `lapisan_persediaan_fifo` | Batch penerimaan bahan atau barang jadi beserta kuantitas dan HPP per satuan; sisa layer membentuk nilai persediaan. |
| `pemakaian_lapisan_fifo` | Rincian layer FIFO yang dipakai oleh pengeluaran persediaan. |
| `stock_opname` | Jenis item, jumlah stok sistem/fisik, selisih, tanggal, catatan, serta transaksi penyesuaian terkait. |
| `jurnal_umum` | Jurnal otomatis yang terkait dengan mutasi dan nilai persediaan. |
| `konversi_stok_internal` | Header batch internal yang menyimpan biaya bahan FIFO, TKL/BOP per pcs, margin, dan transaksi barang jadi masuk. |
| `pengaturan_harga_jual` | Margin default 45% jika transaksi stok masuk tidak mengirim persentase tersendiri. |

### Kolom penting

- `barang_jadi.kode_barang` harus unik untuk setiap SKU. Trigger `validasi_sku_varian_unik` juga mencegah duplikasi kombinasi nama produk, warna, dan ukuran.
- `transaksi.jenis_transaksi` yang digunakan aplikasi: `MASUK` dan `BAHAN_KELUAR` untuk bahan baku; `MASUK_BARANG`, `MASUK_INTERNAL`, `KELUAR`, `RUSAK`, `RETUR_PELANGGAN`, `OPNAME_MASUK`, dan `OPNAME_KELUAR` untuk barang jadi; serta `OPNAME_MASUK_BAHAN` dan `OPNAME_KELUAR_BAHAN` untuk penyesuaian bahan.
- `transaksi.id_barang` menghubungkan setiap mutasi dengan SKU. Stok masuk supplier merekam `id_supplier`, HPP pembelian, target margin, dan metode pembayaran; stok masuk internal tidak memerlukan supplier atau pembayaran.
- `transaksi.target_gross_margin_percent` menyimpan margin yang dipilih pada stok masuk barang jadi. Harga jual master dihitung dari HPP per pcs dibagi (1 − margin) dan dibulatkan ke ribuan terdekat.
- `transaksi.id_bahan` menghubungkan pembelian/pemakaian bahan dengan SKU bahan; `MASUK` membentuk layer dan `BAHAN_KELUAR` mengonsumsi layer FIFO tertua.
- `transaksi.id_konversi` mengelompokkan pengeluaran bahan dan penerimaan barang jadi dari satu batch internal. HPP per pcs = biaya bahan aktual FIFO per pcs + TKL per pcs + BOP per pcs. Jurnal batch mendebit persediaan barang jadi dan mengkredit persediaan bahan baku serta akrual TKL/BOP.
- Stock opname menggunakan RPC `catat_stock_opname` dengan jenis item `BAHAN_BAKU` atau `BARANG_JADI`; penambahan membentuk layer dan pengurangan mengonsumsi FIFO.
- Penjualan memakai harga jual otomatis pada master SKU dan menyimpan harga serta HPP aktual FIFO di transaksi.
- Retur pelanggan dikaitkan dengan transaksi penjualan asal. Barang yang layak jual membentuk lapisan baru dengan HPP yang dikembalikan; barang cacat tidak menambah stok jual.
- Opname diproses oleh RPC `catat_stock_opname`. Selisih lebih membentuk lapisan baru pada biaya rata-rata persediaan saat opname; selisih kurang mengonsumsi lapisan FIFO tertua.

## Alur valuasi dan laporan

1. Setiap transaksi stok masuk membuat satu lapisan dengan tanggal, kuantitas, serta HPP per satuan item.
2. Pemakaian bahan, penjualan, kerusakan, dan pengurangan opname memakai FIFO dari layer terlama yang masih tersedia.
3. Kartu persediaan menampilkan mutasi per SKU bahan atau produk, jumlah beserta unit, biaya, saldo, dan rincian layer.
4. Laporan persediaan menampilkan total nilai bahan baku dan barang jadi secara terpisah.
5. Laporan bahan membedakan pemakaian biasa dari bahan yang ditransfer ke barang jadi. Rekonsiliasi bahan memakai seluruh pengeluaran FIFO dan membandingkannya dengan persediaan awal + pembelian + penyesuaian opname neto − persediaan akhir. Laporan HPP barang jadi hanya memasukkan penjualan FIFO dan retur barang jadi; bahan yang ditransfer tidak ditambahkan kembali sebagai biaya agar tidak terjadi double counting.

## Akses dan migrasi

Frontend menggunakan Supabase Auth. RLS dan grant pada tabel harus tetap membatasi akses ke pengguna `authenticated`; jangan menyimpan `service_role` key di frontend.

Migrasi `20261204221100_enable_fifo_raw_material_inventory.sql` mengaktifkan transaksi FIFO bahan baku dan stock opname untuk kedua jenis persediaan. Migrasi `20261205011500_auto_internal_stock_and_margin_pricing.sql` menambahkan HPP internal berbasis bahan FIFO + TKL/BOP, margin yang dapat diatur per transaksi (default 45%), pembulatan harga jual ke ribuan terdekat, dan pembaruan otomatis harga jual SKU saat stok masuk. Migrasi tidak mengubah harga SKU yang sudah ada; harga diperbarui ketika transaksi stok masuk berikutnya dicatat.

Migrasi `20261205023000_remove_three_manual_material_usages.sql` menghapus tiga transaksi pemakaian bahan manual yang diminta dan memulihkan saldo FIFO serta jurnalnya. Migrasi hanya menghapusnya jika ketiga baris target cocok, seluruh nilai pemakaian dapat direkonsiliasi ke detail layer, dan tidak ada pengeluaran FIFO bahan yang lebih baru; jika pemeriksaan tersebut gagal, migrasi melewati penghapusan. Migrasi `20261205024500_verify_manual_material_usage_cleanup.sql` memastikan tidak ada transaksi target yang tertinggal.

`backend/database.sql` merupakan snapshot setup historis, bukan perintah migrasi untuk database aktif. Jangan jalankan ulang pada project yang telah berisi data.

## Batasan operasional

Sistem tidak menyediakan produksi/manufaktur lengkap, resep/BOM, pesanan kerja, atau bahan habis pakai. TKL/BOP hanya direkam sebagai biaya per pcs pada stok masuk internal; aplikasi belum menyediakan pembayaran dan rekonsiliasi akrual biaya tersebut. Sistem juga belum menyediakan pajak, utang supplier, nota multi-item, atau pengeditan transaksi yang membalik stok/lapisan/jurnal secara otomatis. Pertahankan transaksi lama untuk audit; koreksi histori memerlukan prosedur database tersendiri.
