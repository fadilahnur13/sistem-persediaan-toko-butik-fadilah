ALTER TABLE public.supplier
    ADD COLUMN IF NOT EXISTS jenis_sumber VARCHAR(20) NOT NULL DEFAULT 'VENDOR';

UPDATE public.supplier
SET jenis_sumber = 'VENDOR'
WHERE jenis_sumber IS NULL
   OR jenis_sumber NOT IN ('VENDOR', 'INTERNAL', 'MITRA_PENJAHIT');

ALTER TABLE public.supplier
    DROP CONSTRAINT IF EXISTS supplier_jenis_sumber_valid;

ALTER TABLE public.supplier
    ADD CONSTRAINT supplier_jenis_sumber_valid
    CHECK (jenis_sumber IN ('VENDOR', 'INTERNAL', 'MITRA_PENJAHIT'));

CREATE OR REPLACE FUNCTION public.validasi_sku_varian_unik()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM public.barang_jadi AS existing
        WHERE existing.id_barang <> COALESCE(NEW.id_barang, 0)
          AND LOWER(BTRIM(existing.nama_barang)) = LOWER(BTRIM(NEW.nama_barang))
          AND LOWER(BTRIM(COALESCE(existing.warna, ''))) = LOWER(BTRIM(COALESCE(NEW.warna, '')))
          AND LOWER(BTRIM(COALESCE(existing.ukuran, ''))) = LOWER(BTRIM(COALESCE(NEW.ukuran, '')))
    ) THEN
        RAISE EXCEPTION 'Kombinasi nama produk, warna, dan ukuran sudah digunakan'
            USING ERRCODE = '23505';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_validasi_sku_varian_unik ON public.barang_jadi;
CREATE TRIGGER trigger_validasi_sku_varian_unik
BEFORE INSERT OR UPDATE OF nama_barang, warna, ukuran
ON public.barang_jadi
FOR EACH ROW
EXECUTE FUNCTION public.validasi_sku_varian_unik();

DROP TRIGGER IF EXISTS trigger_zz_aplikasikan_fifo_bahan ON public.transaksi;
DROP FUNCTION IF EXISTS public.aplikasikan_fifo_bahan_baku();

CREATE OR REPLACE FUNCTION public.catat_stock_opname(
    p_tanggal DATE,
    p_id_barang BIGINT,
    p_stok_fisik INTEGER,
    p_catatan VARCHAR DEFAULT NULL
)
RETURNS public.stock_opname
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    stok_tercatat INTEGER;
    biaya_unit NUMERIC(15, 4);
    selisih_stok INTEGER;
    transaksi_id BIGINT;
    hasil public.stock_opname;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Login diperlukan untuk mencatat stock opname';
    END IF;
    IF p_tanggal IS NULL OR p_stok_fisik IS NULL OR p_stok_fisik < 0 THEN
        RAISE EXCEPTION 'Tanggal dan jumlah fisik valid wajib diisi';
    END IF;

    SELECT stok, harga_pokok_rata_rata
    INTO stok_tercatat, biaya_unit
    FROM public.barang_jadi
    WHERE id_barang = p_id_barang AND aktif
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Barang tidak ditemukan atau sudah diarsipkan';
    END IF;

    selisih_stok := p_stok_fisik - stok_tercatat;
    IF selisih_stok <> 0 AND biaya_unit <= 0 THEN
        RAISE EXCEPTION 'HPP barang belum tersedia; lengkapi nilai stok sebelum membuat penyesuaian';
    END IF;
    IF p_tanggal < COALESCE((
        SELECT MAX(tanggal)
        FROM public.transaksi
        WHERE id_barang = p_id_barang
          AND jenis_transaksi IN ('MASUK_BARANG', 'KELUAR', 'RETUR_SUPPLIER',
              'RETUR_PELANGGAN', 'RUSAK', 'OPNAME_MASUK', 'OPNAME_KELUAR',
              'SALDO_AWAL', 'PENILAIAN_AWAL')
    ), p_tanggal) THEN
        RAISE EXCEPTION 'Tanggal opname tidak boleh lebih lama dari mutasi barang terakhir';
    END IF;

    IF selisih_stok > 0 THEN
        INSERT INTO public.transaksi
            (tanggal, jenis_transaksi, keterangan, id_barang, jumlah, harga_perolehan_satuan)
        VALUES
            (p_tanggal, 'OPNAME_MASUK',
                'Penyesuaian stock opname: ' || COALESCE(p_catatan, 'selisih lebih'),
                p_id_barang, selisih_stok, biaya_unit)
        RETURNING id_transaksi INTO transaksi_id;
    ELSIF selisih_stok < 0 THEN
        INSERT INTO public.transaksi
            (tanggal, jenis_transaksi, keterangan, id_barang, jumlah)
        VALUES
            (p_tanggal, 'OPNAME_KELUAR',
                'Penyesuaian stock opname: ' || COALESCE(p_catatan, 'selisih kurang'),
                p_id_barang, ABS(selisih_stok))
        RETURNING id_transaksi INTO transaksi_id;
    ELSE
        transaksi_id := NULL;
    END IF;

    INSERT INTO public.stock_opname
        (tanggal, id_barang, id_transaksi, stok_sistem, stok_fisik, selisih, catatan)
    VALUES
        (p_tanggal, p_id_barang, transaksi_id, stok_tercatat, p_stok_fisik, selisih_stok, p_catatan)
    RETURNING * INTO hasil;
    RETURN hasil;
END;
$$;

REVOKE ALL ON FUNCTION public.validasi_sku_varian_unik() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.catat_stock_opname(DATE, BIGINT, INTEGER, VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.catat_stock_opname(DATE, BIGINT, INTEGER, VARCHAR) TO authenticated;

NOTIFY pgrst, 'reload schema';
