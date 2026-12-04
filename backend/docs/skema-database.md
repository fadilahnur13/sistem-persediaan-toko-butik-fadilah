# Dokumentasi Skema Sistem Persediaan Toko Butik

## 1. Gambaran Umum

Basis data ini digunakan untuk aplikasi persediaan pakaian siap jual Fadilah Boutique di Supabase. Alur aktif aplikasi menggunakan `barang_jadi` sebagai katalog produk, `supplier` sebagai master pemasok, `transaksi` sebagai mutasi, `lapisan_persediaan_lifo` untuk valuasi stok, `pemakaian_lapisan_lifo` untuk rincian biaya keluar, `stock_opname` untuk hasil hitung fisik, dan `jurnal_umum` untuk pencatatan debit/kredit.

Tabel `bahan_baku` dan `detail_produksi` masih dipertahankan untuk kompatibilitas data/riwayat lama, tetapi bukan menu operasional pada alur pakaian siap jual yang baru. Trigger database menjaga stok, lapisan LIFO, nilai transaksi, dan jurnal secara atomik.

## 2. Diagram ERD

```mermaid
erDiagram
    BAHAN_BAKU ||--o{ DETAIL_PRODUKSI : "digunakan dalam resep"
    BARANG_JADI ||--o{ DETAIL_PRODUKSI : "memiliki komposisi"
    BAHAN_BAKU ||--o{ TRANSAKSI : "transaksi bahan"
    BARANG_JADI ||--o{ TRANSAKSI : "transaksi barang"
    SUPPLIER ||--o{ TRANSAKSI : "pembelian dan retur"
    TRANSAKSI ||--o{ JURNAL_UMUM : "membentuk jurnal"
    BARANG_JADI ||--o{ LAPISAN_LIFO : "memiliki lapisan"
    TRANSAKSI ||--o{ LAPISAN_LIFO : "membentuk lapisan"
    TRANSAKSI ||--o{ PEMAKAIAN_LIFO : "mengonsumsi lapisan"
    LAPISAN_LIFO ||--o{ PEMAKAIAN_LIFO : "dipakai oleh mutasi"
    BARANG_JADI ||--o{ STOCK_OPNAME : "dihitung fisik"

    BAHAN_BAKU {
        BIGINT id_bahan PK
        VARCHAR kode_bahan UK
        VARCHAR nama_bahan
        VARCHAR jenis_bahan
        VARCHAR satuan
        NUMERIC stok
        NUMERIC stok_minimum
        BOOLEAN aktif
        TIMESTAMPTZ created_at
    }

    BARANG_JADI {
        BIGINT id_barang PK
        VARCHAR kode_barang UK
        VARCHAR nama_barang
        VARCHAR kategori
        VARCHAR ukuran
        VARCHAR warna
        NUMERIC harga_jual
        INTEGER stok
        INTEGER stok_minimum
        BOOLEAN aktif
        TIMESTAMPTZ created_at
    }

    DETAIL_PRODUKSI {
        BIGINT id_detail PK
        BIGINT id_barang FK
        BIGINT id_bahan FK
        NUMERIC jumlah_digunakan
        TIMESTAMPTZ created_at
    }

    TRANSAKSI {
        BIGINT id_transaksi PK
        DATE tanggal
        VARCHAR jenis_transaksi
        TEXT keterangan
        BIGINT id_bahan FK
        BIGINT id_barang FK
        NUMERIC jumlah
        TIMESTAMPTZ created_at
    }

    JURNAL_UMUM {
        BIGINT id_jurnal PK
        BIGINT id_transaksi FK
        DATE tanggal
        VARCHAR akun
        NUMERIC debit
        NUMERIC kredit
    }

    SUPPLIER {
        BIGINT id_supplier PK
        VARCHAR nama_supplier
        VARCHAR nomor_kontak
        VARCHAR alamat
        BOOLEAN aktif
    }

    LAPISAN_LIFO {
        BIGINT id_lapisan PK
        BIGINT id_barang FK
        BIGINT id_transaksi FK
        DATE tanggal
        INTEGER jumlah_awal
        INTEGER jumlah_sisa
        NUMERIC harga_perolehan_satuan
    }

    PEMAKAIAN_LIFO {
        BIGINT id_pemakaian PK
        BIGINT id_barang FK
        BIGINT id_transaksi FK
        BIGINT id_lapisan FK
        INTEGER jumlah_keluar
        NUMERIC nilai_pemakaian
    }

    STOCK_OPNAME {
        BIGINT id_opname PK
        BIGINT id_barang FK
        BIGINT id_transaksi FK
        INTEGER stok_sistem
        INTEGER stok_fisik
        INTEGER selisih
    }
```

### Cara membaca relasi

- **`barang_jadi` ke `detail_produksi`: satu-ke-banyak (1:N).** Satu barang jadi dapat memiliki beberapa baris resep, sedangkan setiap baris resep merujuk tepat ke satu barang jadi.
- **`bahan_baku` ke `detail_produksi`: satu-ke-banyak (1:N).** Satu bahan dapat digunakan pada resep banyak barang jadi, sedangkan setiap baris resep merujuk tepat ke satu bahan.
- Kedua relasi resep tersebut membentuk hubungan **banyak-ke-banyak (N:M)** antara barang jadi dan bahan baku. `detail_produksi` menjadi tabel penghubung sekaligus menyimpan jumlah bahan yang diperlukan. Kombinasi `(id_barang, id_bahan)` dibuat unik agar bahan yang sama tidak tercatat dua kali pada resep produk yang sama.
- **`bahan_baku` ke `transaksi`: satu-ke-banyak (1:N), secara kondisional.** Transaksi `MASUK` dan `BAHAN_KELUAR` harus merujuk ke bahan baku.
- **`barang_jadi` ke `transaksi`: satu-ke-banyak (1:N), secara kondisional.** Transaksi `PRODUKSI` dan `KELUAR` harus merujuk ke barang jadi.
- Setiap transaksi mengacu ke **tepat satu** target: bahan baku atau barang jadi. Constraint `transaksi_relasi_valid` memastikan kolom target yang tidak sesuai jenis transaksi bernilai `NULL`.

## 3. Rincian Tabel

### 3.1 `bahan_baku`

Menyimpan identitas, satuan, dan saldo bahan yang digunakan untuk produksi.

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id_bahan` | `BIGINT` | Primary key dengan identity otomatis. |
| `kode_bahan` | `VARCHAR(20)` | Kode bahan yang wajib diisi dan unik. |
| `nama_bahan` | `VARCHAR(100)` | Nama bahan, wajib diisi. |
| `jenis_bahan` | `VARCHAR(50)` | Kategori atau jenis bahan; boleh kosong. |
| `satuan` | `VARCHAR(20)` | Satuan dasar stok, wajib diisi, misalnya meter atau pcs. Bahan yang dibeli per gulung tetapi dipakai per meter sebaiknya dicatat dalam meter setelah mengonversi isi gulung. |
| `stok` | `NUMERIC(12,2)` | Saldo saat ini, default `0`, tidak boleh negatif. Mendukung pecahan. |
| `stok_minimum` | `NUMERIC(12,2)` | Batas notifikasi bahan baku, default `5`; nilai data diselaraskan ke `5` lewat migrasi. |
| `harga_pokok_rata_rata` | `NUMERIC(15,4)` | Harga perolehan rata-rata bergerak per satuan bahan, digunakan menghitung biaya bahan dalam resep. |
| `aktif` | `BOOLEAN` | Status katalog, default `TRUE`. Bahan nonaktif tidak dapat dipakai untuk produksi. |
| `created_at` | `TIMESTAMPTZ` | Waktu pembuatan, default waktu database saat ini. |

### 3.2 `barang_jadi`

Menyimpan identitas produk, atribut penjualan, dan saldo barang jadi.

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id_barang` | `BIGINT` | Primary key dengan identity otomatis. |
| `kode_barang` | `VARCHAR(20)` | Kode barang yang wajib diisi dan unik. |
| `nama_barang` | `VARCHAR(100)` | Nama barang, wajib diisi. |
| `kategori` | `VARCHAR(50)` | Kategori produk; boleh kosong. |
| `ukuran` | `VARCHAR(10)` | Ukuran produk; boleh kosong. |
| `warna` | `VARCHAR(30)` | Warna produk; boleh kosong. |
| `harga_jual` | `NUMERIC(15,2)` | Harga jual, default `0`, tidak boleh negatif. |
| `stok` | `INTEGER` | Saldo barang dalam unit utuh, default `0`, tidak boleh negatif. |
| `stok_minimum` | `INTEGER` | Batas peringatan stok minimum, default `1`, tidak boleh negatif. Ditambahkan oleh migrasi butik siap jual. |
| `harga_pokok_rata_rata` | `NUMERIC(15,4)` | Kolom kompatibilitas untuk nilai stok awal dan valuasi selisih lebih opname. HPP penjualan baru memakai lapisan LIFO. |
| `aktif` | `BOOLEAN` | Status katalog, default `TRUE`. |
| `created_at` | `TIMESTAMPTZ` | Waktu pembuatan, default waktu database saat ini. |

### 3.3 `detail_produksi`

Menyimpan komposisi resep: bahan yang dibutuhkan untuk membuat satu unit barang jadi.

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id_detail` | `BIGINT` | Primary key dengan identity otomatis. |
| `id_barang` | `BIGINT` | Foreign key ke `barang_jadi.id_barang`, wajib diisi. |
| `id_bahan` | `BIGINT` | Foreign key ke `bahan_baku.id_bahan`, wajib diisi. |
| `jumlah_digunakan` | `NUMERIC(12,2)` | Kuantitas bahan per satu unit produk; wajib lebih besar dari `0`. |
| `created_at` | `TIMESTAMPTZ` | Waktu pembuatan, default waktu database saat ini. |

Pasangan `id_barang` dan `id_bahan` memiliki constraint unik. Penghapusan barang atau bahan terkait akan menghapus baris resepnya (`ON DELETE CASCADE`).

### 3.4 `transaksi`

Mencatat pergerakan persediaan. Nilai `jumlah` harus lebih besar dari `0`; arah perubahan ditentukan oleh `jenis_transaksi`, bukan oleh tanda jumlah.

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id_transaksi` | `BIGINT` | Primary key dengan identity otomatis. |
| `tanggal` | `DATE` | Tanggal transaksi, default tanggal saat ini. |
| `jenis_transaksi` | `VARCHAR(20)` | Jenis mutasi; alur baru memakai `MASUK_BARANG`, `KELUAR`, `RETUR_SUPPLIER`, `RUSAK`, `OPNAME_MASUK`, dan `OPNAME_KELUAR`. Jenis lama tetap diizinkan untuk riwayat. |
| `keterangan` | `TEXT` | Catatan tambahan; boleh kosong. |
| `id_bahan` | `BIGINT` | Foreign key opsional ke `bahan_baku`; digunakan untuk `MASUK` dan `BAHAN_KELUAR`. |
| `id_barang` | `BIGINT` | Foreign key opsional ke `barang_jadi`; digunakan untuk mutasi pakaian dan produksi lama. |
| `jumlah` | `NUMERIC(12,2)` | Kuantitas positif. Untuk produksi dan barang keluar harus bernilai bulat. |
| `harga_perolehan_satuan` | `NUMERIC(15,2)` | Harga beli per satuan, atau biaya per unit untuk saldo awal/penilaian stok. |
| `harga_jual_satuan` | `NUMERIC(15,2)` | Harga jual per unit untuk transaksi penjualan langsung. |
| `nilai_bahan` | `NUMERIC(15,2)` | Nilai bahan baku yang dikonsumsi untuk produksi. |
| `nilai_persediaan` | `NUMERIC(15,2)` | Nilai biaya stok atau barang jadi yang bergerak pada transaksi. |
| `nilai_penjualan` | `NUMERIC(15,2)` | Total penerimaan penjualan tunai/non-tunai. |
| `biaya_produksi` | `NUMERIC(15,2)` | Kolom kompatibilitas database lama; aplikasi butik tidak mengisi biaya tambahan produksi. |
| `metode_pembayaran` | `VARCHAR(20)` | Metode pembayaran langsung: tunai, transfer, QRIS, atau debit. |
| `id_supplier` | `BIGINT` | Supplier untuk pembelian atau retur pakaian, bila terkait. |
| `created_at` | `TIMESTAMPTZ` | Waktu pencatatan, default waktu database saat ini. |

Foreign key transaksi menggunakan `ON DELETE RESTRICT`, sehingga bahan atau barang yang sudah memiliki riwayat transaksi tidak dapat dihapus.

### 3.5 Tabel operasional tambahan

Tabel berikut dibuat oleh migrasi `20261127030000_boutique_ready_to_sell_inventory.sql`:

- `supplier`: `id_supplier`, `nama_supplier`, `nomor_kontak`, `alamat`, `aktif`, dan `created_at`. Data yang sudah dipakai transaksi diarsipkan, bukan dihapus.
- `lapisan_persediaan_lifo`: setiap penerimaan menambahkan lapisan berisi produk, tanggal, kuantitas awal/sisa, dan biaya per pcs. Stok lama bernilai dimigrasikan menjadi satu lapisan awal.
- `pemakaian_lapisan_lifo`: merekam produk, transaksi keluar, lapisan sumber, jumlah yang diambil, biaya per pcs, dan nilai pemakaian. Tabel ini menjadi rincian audit HPP.
- `stock_opname`: menyimpan stok sistem sebelum hitung, stok fisik, selisih, tanggal, catatan, dan transaksi penyesuaian bila ada. Selisih nol tidak membuat transaksi stok.

## 4. Jenis Transaksi dan Dampaknya terhadap Stok

| Jenis | Target wajib | Dampak stok |
|---|---|---|
| `MASUK_BARANG` | `id_barang`, `id_supplier` | Menambah stok pakaian dan membuat lapisan biaya LIFO baru; mencatat pembelian dan pembayaran. |
| `KELUAR` | `id_barang` | Penjualan: mengurangi lapisan terbaru lebih dahulu dan mencatat kas/bank, pendapatan, serta HPP. |
| `RETUR_SUPPLIER` | `id_barang`, supplier aktif | Mengurangi stok dari lapisan LIFO terbaru dan mencatat pengurangan persediaan/utang supplier. |
| `RUSAK` | `id_barang` | Mengurangi stok dari lapisan LIFO terbaru dan mencatat beban barang rusak. |
| `OPNAME_MASUK` / `OPNAME_KELUAR` | `id_barang` | Menyesuaikan kuantitas berdasarkan selisih hitung fisik; perubahan dan jurnal dibuat atomik melalui fungsi `catat_stock_opname`. |
| Jenis lama (`MASUK`, `BAHAN_KELUAR`, `PRODUKSI`, `SALDO_AWAL`, `PENILAIAN_AWAL`) | Sesuai riwayat | Dipertahankan untuk membaca transaksi lama dan kompatibilitas database. |

## 5. Alur Akuntansi dan Metode Penilaian

Alur operasional aktif:

1. Daftarkan pakaian pada **Data Barang** beserta SKU, kategori, warna, ukuran, harga jual, dan batas stok minimum; daftarkan pemasok pada **Data Supplier**.
2. Catat **Barang Masuk** dengan supplier, harga beli per pcs, jumlah, dan metode pembayaran. Database membuat satu lapisan persediaan berbiaya pada saat itu.
3. Catat barang **Terjual**, **Retur ke Supplier**, atau **Rusak/Cacat** melalui aktivitas **Barang Keluar**. Untuk pengeluaran, sistem mengonsumsi lapisan persediaan terbaru terlebih dahulu.
4. Lakukan **Stock Opname** dengan jumlah fisik aktual. Jika ada selisih, fungsi database membuat transaksi penyesuaian stok dan jurnal dalam satu transaksi atomik.
5. Gunakan **Kartu Persediaan (LIFO)**, **Laporan Persediaan**, dan **Laporan HPP** untuk meninjau mutasi, lapisan biaya tersisa, nilai stok akhir, dan HPP pada periode yang dipilih.

Persediaan pakaian memakai metode **LIFO (Last In, First Out)**. Biaya barang masuk disimpan pada `lapisan_persediaan_lifo`; saat stok keluar, lapisan dengan tanggal dan urutan pencatatan terbaru dikurangi lebih dahulu. Tabel `pemakaian_lapisan_lifo` merekam jumlah serta biaya tiap lapisan yang dikonsumsi agar HPP per transaksi dapat ditelusuri. Nilai persediaan akhir adalah jumlah biaya seluruh kuantitas lapisan yang masih tersisa.

Untuk mempertahankan nilai stok saat migrasi, stok produk lama yang memiliki HPP rata-rata positif diubah menjadi satu lapisan awal menggunakan kuantitas dan biaya rata-rata tersimpan. Migrasi tidak membentuk ulang harga pokok transaksi historis; transaksi lama tetap menampilkan nilai yang sebelumnya tercatat. Produk dengan stok tanpa HPP rata-rata tidak dibuatkan lapisan, sehingga transaksi keluar ditolak sampai nilainya dapat ditentukan dengan data pendukung. Transaksi pakaian baru harus dicatat berurutan; tanggal yang lebih lama dari mutasi terakhir ditolak agar urutan LIFO dan laporan HPP tidak keliru.

Jurnal otomatis:

| Peristiwa | Debit | Kredit |
|---|---|---|
| Barang masuk | Persediaan Barang Dagang | Kas/Bank |
| Penjualan | Kas/Bank dan Harga Pokok Penjualan | Penjualan dan Persediaan Barang Dagang |
| Retur supplier | Utang Supplier | Persediaan Barang Dagang |
| Barang rusak/cacat | Beban Barang Rusak | Persediaan Barang Dagang |
| Opname lebih | Persediaan Barang Dagang | Pendapatan Selisih Stock Opname |
| Opname kurang | Beban Selisih Stock Opname | Persediaan Barang Dagang |

## 6. Otomatisasi dan Aturan Integritas

Trigger `trigger_proses_transaksi_stok` tetap menangani transaksi kompatibilitas lama. Trigger `trigger_z_aplikasikan_lifo_pakaian` memproses stok pakaian dan lapisan LIFO sebelum transaksi disimpan; trigger jurnal membuat baris debit/kredit setelahnya. Fungsi `catat_stock_opname` mengunci stok produk, mencatat selisih, dan menyimpan hasil opname secara atomik.

Aturan penting yang diterapkan database:

- Stok bahan baku dan barang jadi tidak boleh negatif; stok minimum tidak boleh negatif.
- Jumlah transaksi harus positif.
- Jumlah pakaian masuk/keluar dan jumlah opname harus bilangan bulat.
- Barang masuk membutuhkan supplier aktif, harga beli positif, dan metode pembayaran.
- Penjualan membutuhkan harga jual dan metode pembayaran; stok serta lapisan LIFO harus mencukupi.
- Supplier hanya dapat diarsipkan, bukan dihapus jika sudah dirujuk transaksi.
- Tanggal mutasi baru tidak boleh lebih lama dari mutasi barang terakhir.
- Data hasil opname hanya dapat dibuat melalui RPC tervalidasi; tabel hasil opname dan lapisan hanya dapat dibaca oleh pengguna terautentikasi.
- Jurnal dibuat oleh trigger dan hanya dapat dibaca melalui aplikasi; jangan mengubah jurnal transaksi secara manual.
- Bila validasi dalam trigger gagal, operasi transaksi dibatalkan oleh database, termasuk perubahan stok yang dilakukan dalam operasi tersebut.
- Tabel `transaksi` mencegah penghapusan produk atau supplier yang dirujuk riwayat.

Trigger saat ini hanya dipasang pada `INSERT`. Mengubah atau menghapus baris transaksi secara langsung tidak menjalankan pembalikan atau penghitungan ulang stok. Koreksi transaksi perlu dilakukan melalui prosedur aplikasi yang menjaga konsistensi, atau mekanisme koreksi database yang dirancang khusus.

## 7. Indeks

Skema membuat indeks berikut untuk membantu pencarian dan penyaringan:

- `idx_bahan_nama` pada `bahan_baku.nama_bahan`.
- `idx_barang_nama` pada `barang_jadi.nama_barang`.
- `idx_transaksi_tanggal` pada `transaksi.tanggal`.
- `idx_transaksi_jenis` pada `transaksi.jenis_transaksi`.
- `idx_jurnal_tanggal` dan `idx_jurnal_transaksi` pada `jurnal_umum`.
- `idx_lapisan_lifo_barang_tanggal` untuk urutan biaya per produk.
- `idx_pemakaian_lifo_transaksi` dan `idx_pemakaian_lifo_barang` untuk rincian LIFO.
- `idx_stock_opname_tanggal` dan `idx_stock_opname_barang` untuk riwayat opname.

## 8. Akses dan Keamanan

Row Level Security (RLS) diaktifkan pada tabel data awal maupun tabel baru supplier, lapisan LIFO, pemakaian lapisan, dan stock opname. Hanya role `authenticated` yang diberi akses sesuai kebutuhan; role `anon` tidak memiliki grant atau kebijakan untuk tabel. Semua akun yang berhasil login memiliki akses bersama ke data butik, bukan pemisahan data per pengguna.

Autentikasi menggunakan Supabase Auth email/kata sandi. Buat akun pemilik dan pegawai secara manual melalui **Supabase Dashboard → Authentication → Users** dan nonaktifkan pendaftaran publik di pengaturan Authentication. Jangan membagikan `service_role` key ke frontend; frontend hanya menggunakan publishable/anon key, yang dibatasi oleh grant dan kebijakan RLS.

Untuk project database baru yang masih kosong, jalankan hanya `backend/database.sql`; file ini sudah memuat skema lengkap versi aplikasi saat ini. Pada project yang sudah berjalan, terapkan migrasi incremental dari `supabase/migrations/` melalui workflow GitHub Actions. Jangan menjalankan ulang setup lengkap pada database aktif atau menggabungkan migrasi yang sudah pernah diterapkan. Untuk memulai dengan database operasional kosong, jalankan `supabase/reset_operational_data.sql` melalui SQL Editor setelah seluruh migrasi selesai. Skrip ini mengosongkan tabel operasional yang tersedia dan mereset sequence, tetapi mempertahankan akun Auth, skema, serta konfigurasi. Penghapusan bersifat permanen. Menyembunyikan tampilan aplikasi tanpa menerapkan kebijakan RLS tidak cukup untuk melindungi data.

## 9. Data Awal

SQL dasar tidak menambahkan data contoh. Tabel bahan/resep lama tetap dipertahankan untuk kompatibilitas, tetapi katalog dan aktivitas baru dimasukkan melalui aplikasi.

Pada project yang sudah memiliki data, reset hanya jika ingin menghapus seluruh data operasional dan memulai ulang. Stok lama yang ingin dipertahankan harus dinilai dan dimigrasikan terlebih dahulu; jangan jalankan skrip reset pada data yang masih dibutuhkan.

## 10. Cakupan dan Batasan

Skema ini mendukung katalog pakaian, supplier, pembelian, penjualan, retur supplier, barang rusak, opname, valuasi LIFO, jurnal umum, dan laporan persediaan/HPP. Ini belum merupakan sistem akuntansi penuh: belum ada pajak, pembayaran utang supplier, biaya operasional umum, buku besar neraca/laba rugi lengkap, nomor nota, atau rincian multi-item dalam satu nota. Koreksi transaksi yang sudah tersimpan perlu prosedur khusus karena perubahan/penghapusan transaksi tidak membalik stok, lapisan, atau jurnal secara otomatis.

## 11. Berkas Sumber

Skema yang didokumentasikan tersedia pada:

- `backend/database.sql`
