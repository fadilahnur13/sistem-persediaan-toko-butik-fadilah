# Skema Persediaan Butik

## Ruang lingkup aktif

Aplikasi mengelola dua jenis persediaan terpisah: bahan baku dan barang jadi butik. Keduanya memiliki SKU, kuantitas, stock opname, kartu FIFO, dan mutasi masing-masing. Barang jadi memiliki varian nama/warna/ukuran serta harga jual manual. Bahan baku disimpan dengan unit masing-masing seperti meter, yard, atau pcs.

Sistem tidak menyediakan produksi/manufaktur, resep/BOM, bahan habis pakai, atau upah jahit. Pemakaian bahan baku adalah transaksi pengeluaran persediaan berdiri sendiri; biaya tersebut tidak otomatis dibebankan ke barang jadi. Tabel produksi dan riwayat lama tidak dihapus otomatis agar histori tidak hilang.

## Tabel aktif

| Tabel | Kegunaan |
|---|---|
| `bahan_baku` | Master bahan dengan SKU unik, nama, kategori, satuan ukur, saldo stok, dan batas minimum. |
| `barang_jadi` | Master SKU: kode unik, nama, kategori, ukuran, warna, harga jual manual, saldo stok, dan batas minimum. |
| `supplier` | Vendor/pemasok persediaan. |
| `transaksi` | Riwayat pembelian/pemakaian bahan, mutasi barang jadi, penjualan, retur, kerusakan, dan penyesuaian opname. |
| `lapisan_persediaan_fifo` | Batch penerimaan bahan atau barang jadi beserta kuantitas dan HPP per satuan; sisa layer membentuk nilai persediaan. |
| `pemakaian_lapisan_fifo` | Rincian layer FIFO yang dipakai oleh pengeluaran persediaan. |
| `stock_opname` | Jenis item, jumlah stok sistem/fisik, selisih, tanggal, catatan, serta transaksi penyesuaian terkait. |
| `jurnal_umum` | Jurnal otomatis yang terkait dengan mutasi dan nilai persediaan. |

### Kolom penting

- `barang_jadi.kode_barang` harus unik untuk setiap SKU. Trigger `validasi_sku_varian_unik` juga mencegah duplikasi kombinasi nama produk, warna, dan ukuran.
- `transaksi.jenis_transaksi` yang digunakan aplikasi: `MASUK` dan `BAHAN_KELUAR` untuk bahan baku; `MASUK_BARANG`, `KELUAR`, `RUSAK`, `RETUR_PELANGGAN`, `OPNAME_MASUK`, dan `OPNAME_KELUAR` untuk barang jadi; serta `OPNAME_MASUK_BAHAN` dan `OPNAME_KELUAR_BAHAN` untuk penyesuaian bahan.
- `transaksi.id_barang` menghubungkan setiap mutasi dengan SKU. Stok masuk juga merekam `id_supplier`, `harga_perolehan_satuan`, dan metode pembayaran.
- `transaksi.id_bahan` menghubungkan pembelian/pemakaian bahan dengan SKU bahan; `MASUK` membentuk layer dan `BAHAN_KELUAR` mengonsumsi layer FIFO tertua.
- Stock opname menggunakan RPC `catat_stock_opname` dengan jenis item `BAHAN_BAKU` atau `BARANG_JADI`; penambahan membentuk layer dan pengurangan mengonsumsi FIFO.
- Penjualan memakai harga jual pada master SKU dan menyimpan HPP aktual FIFO di `nilai_persediaan`.
- Retur pelanggan dikaitkan dengan transaksi penjualan asal. Barang yang layak jual membentuk lapisan baru dengan HPP yang dikembalikan; barang cacat tidak menambah stok jual.
- Opname diproses oleh RPC `catat_stock_opname`. Selisih lebih membentuk lapisan baru pada biaya rata-rata persediaan saat opname; selisih kurang mengonsumsi lapisan FIFO tertua.

## Alur valuasi dan laporan

1. Setiap transaksi stok masuk membuat satu lapisan dengan tanggal, kuantitas, serta HPP per satuan item.
2. Pemakaian bahan, penjualan, kerusakan, dan pengurangan opname memakai FIFO dari layer terlama yang masih tersedia.
3. Kartu persediaan menampilkan mutasi per SKU bahan atau produk, jumlah beserta unit, biaya, saldo, dan rincian layer.
4. Laporan persediaan menampilkan total nilai bahan baku dan barang jadi secara terpisah.
5. Laporan biaya bahan memakai nilai aktual transaksi `BAHAN_KELUAR` dan rekonsiliasi persediaan awal + pembelian + penyesuaian opname neto − persediaan akhir. Laporan HPP barang jadi hanya memasukkan penjualan FIFO dan retur barang jadi; biaya pemakaian bahan tidak ditambahkan kembali agar tidak terjadi double counting.

## Akses dan migrasi

Frontend menggunakan Supabase Auth. RLS dan grant pada tabel harus tetap membatasi akses ke pengguna `authenticated`; jangan menyimpan `service_role` key di frontend.

Migrasi `20261204221100_enable_fifo_raw_material_inventory.sql` mengaktifkan transaksi FIFO bahan baku dan stock opname untuk kedua jenis persediaan tanpa menambahkan produksi/BOM. Migrasi ini menjaga data lama, mengisi layer saldo bahan yang belum tercatat dari nilai rata-ratanya, dan membatalkan penerapan jika layer melebihi saldo atau saldo yang belum terlacak tidak memiliki HPP. Terapkan melalui workflow migrasi setelah mencocokkan migration history.

`backend/database.sql` merupakan snapshot setup historis, bukan perintah migrasi untuk database aktif. Jangan jalankan ulang pada project yang telah berisi data.

## Batasan operasional

Sistem tidak menyediakan produksi, resep/BOM, bahan habis pakai, atau perhitungan upah. Sistem juga belum menyediakan pajak, utang supplier, nota multi-item, atau pengeditan transaksi yang membalik stok/lapisan/jurnal secara otomatis. Pertahankan transaksi lama untuk audit; koreksi histori memerlukan prosedur database tersendiri.
