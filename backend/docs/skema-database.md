# Skema Persediaan Barang Jadi Butik

## Ruang lingkup aktif

Aplikasi hanya mengelola produk butik siap jual: master SKU, supplier/sumber, mutasi stok, stock opname, valuasi FIFO, serta laporan persediaan dan HPP. Setiap kombinasi nama produk, warna, dan ukuran disimpan sebagai SKU terpisah. Harga jual tersimpan manual pada `barang_jadi.harga_jual`.

Tabel `bahan_baku`, `detail_produksi`, dan kolom transaksi lama yang berkaitan dengan produksi mungkin masih ada pada project Supabase yang telah digunakan sebelumnya. Tabel dan riwayat legacy tersebut tidak dipakai antarmuka baru dan tidak dihapus otomatis agar histori tidak hilang.

## Tabel aktif

| Tabel | Kegunaan |
|---|---|
| `barang_jadi` | Master SKU: kode unik, nama, kategori, ukuran, warna, harga jual manual, saldo stok, dan batas minimum. |
| `supplier` | Vendor/pemasok atau sumber stok internal/mitra. `jenis_sumber` bernilai `VENDOR`, `INTERNAL`, atau `MITRA_PENJAHIT`. |
| `transaksi` | Riwayat stok masuk, penjualan, kerusakan, retur pelanggan, dan penyesuaian opname. |
| `lapisan_persediaan_fifo` | Batch penerimaan beserta kuantitas dan HPP per unit; lapisan yang tersisa membentuk nilai persediaan. |
| `pemakaian_lapisan_fifo` | Rincian lapisan FIFO yang dipakai oleh penjualan atau pengurangan stok. |
| `stock_opname` | Jumlah stok sistem, hasil hitung fisik, selisih, tanggal, catatan, serta transaksi penyesuaian terkait. |
| `jurnal_umum` | Jurnal otomatis yang terkait dengan mutasi dan nilai persediaan. |

### Kolom penting

- `barang_jadi.kode_barang` harus unik untuk setiap SKU. Trigger `validasi_sku_varian_unik` juga mencegah duplikasi kombinasi nama produk, warna, dan ukuran.
- `transaksi.jenis_transaksi` yang digunakan aplikasi: `MASUK_BARANG`, `KELUAR`, `RUSAK`, `RETUR_PELANGGAN`, `OPNAME_MASUK`, dan `OPNAME_KELUAR`.
- `transaksi.id_barang` menghubungkan setiap mutasi dengan SKU. Stok masuk juga merekam `id_supplier`, `harga_perolehan_satuan`, dan metode pembayaran.
- Penjualan memakai harga jual pada master SKU dan menyimpan HPP aktual FIFO di `nilai_persediaan`.
- Retur pelanggan dikaitkan dengan transaksi penjualan asal. Barang yang layak jual membentuk lapisan baru dengan HPP yang dikembalikan; barang cacat tidak menambah stok jual.
- Opname diproses oleh RPC `catat_stock_opname`. Selisih lebih membentuk lapisan baru pada biaya rata-rata persediaan saat opname; selisih kurang mengonsumsi lapisan FIFO tertua.

## Alur valuasi dan laporan

1. Setiap transaksi stok masuk membuat satu lapisan dengan tanggal, kuantitas, serta HPP per pcs.
2. Penjualan, kerusakan, pengurangan opname, dan retur supplier historis memakai FIFO dari lapisan terlama yang masih tersedia.
3. Kartu persediaan menampilkan mutasi per SKU, kuantitas, nilai biaya, saldo, dan rincian lapisan.
4. Laporan persediaan menjumlahkan kuantitas dan nilai seluruh lapisan tersisa per SKU.
5. Laporan HPP menggunakan HPP transaksi FIFO, penjualan bersih setelah retur, penyesuaian opname, serta estimasi persediaan awal/akhir untuk periode yang dipilih. Laba kotor adalah penjualan bersih dikurangi HPP.

## Akses dan migrasi

Frontend menggunakan Supabase Auth. RLS dan grant pada tabel harus tetap membatasi akses ke pengguna `authenticated`; jangan menyimpan `service_role` key di frontend.

Migrasi `20261204210000_inventory_only_scope.sql` menambah jenis sumber supplier, mencegah SKU varian ganda, menonaktifkan trigger FIFO bahan baku lama, dan memastikan tanggal opname tidak mendahului mutasi SKU terakhir termasuk retur pelanggan. Migrasi ini tidak menghapus tabel atau histori lama. Terapkan migrasi secara berurutan pada project yang sesuai; jangan jalankan langsung pada database produksi tanpa meninjau backup dan status migrasi.

`backend/database.sql` merupakan snapshot setup historis, bukan perintah migrasi untuk database aktif. Jangan jalankan ulang pada project yang telah berisi data.

## Batasan operasional

Sistem tidak menyediakan produksi, resep/BOM, pembelian atau pemakaian bahan baku, bahan habis pakai, dan perhitungan upah. Sistem juga belum menyediakan pajak, utang supplier, nota multi-item, atau pengeditan transaksi yang membalik stok/lapisan/jurnal secara otomatis. Pertahankan transaksi lama untuk audit; koreksi histori memerlukan prosedur database tersendiri.
