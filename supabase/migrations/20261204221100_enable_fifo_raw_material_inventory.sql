-- Re-enable raw materials as standalone FIFO inventory, without production/BOM workflows.

ALTER TABLE public.transaksi
    DROP CONSTRAINT IF EXISTS jenis_transaksi_valid;
ALTER TABLE public.transaksi
    ADD CONSTRAINT jenis_transaksi_valid CHECK (jenis_transaksi IN (
        'MASUK', 'BAHAN_KELUAR', 'PRODUKSI', 'KELUAR', 'SALDO_AWAL',
        'PENILAIAN_AWAL', 'MASUK_BARANG', 'RETUR_SUPPLIER',
        'RETUR_PELANGGAN', 'RUSAK', 'OPNAME_MASUK', 'OPNAME_KELUAR',
        'OPNAME_MASUK_BAHAN', 'OPNAME_KELUAR_BAHAN'
    ));

ALTER TABLE public.transaksi
    DROP CONSTRAINT IF EXISTS transaksi_relasi_valid;
ALTER TABLE public.transaksi
    ADD CONSTRAINT transaksi_relasi_valid CHECK (
        (jenis_transaksi IN ('MASUK', 'BAHAN_KELUAR',
            'OPNAME_MASUK_BAHAN', 'OPNAME_KELUAR_BAHAN')
            AND id_bahan IS NOT NULL AND id_barang IS NULL)
        OR
        (jenis_transaksi IN ('PRODUKSI', 'KELUAR', 'MASUK_BARANG',
            'RETUR_SUPPLIER', 'RETUR_PELANGGAN', 'RUSAK',
            'OPNAME_MASUK', 'OPNAME_KELUAR')
            AND id_barang IS NOT NULL AND id_bahan IS NULL)
        OR
        (jenis_transaksi IN ('SALDO_AWAL', 'PENILAIAN_AWAL')
            AND ((id_bahan IS NOT NULL AND id_barang IS NULL)
                OR (id_bahan IS NULL AND id_barang IS NOT NULL)))
    );

ALTER TABLE public.stock_opname
    ADD COLUMN IF NOT EXISTS id_bahan BIGINT
        REFERENCES public.bahan_baku(id_bahan) ON DELETE RESTRICT;
ALTER TABLE public.stock_opname
    ALTER COLUMN id_barang DROP NOT NULL,
    ALTER COLUMN stok_sistem TYPE NUMERIC(12, 2)
        USING stok_sistem::NUMERIC(12, 2),
    ALTER COLUMN stok_fisik TYPE NUMERIC(12, 2)
        USING stok_fisik::NUMERIC(12, 2),
    ALTER COLUMN selisih TYPE NUMERIC(12, 2)
        USING selisih::NUMERIC(12, 2);
ALTER TABLE public.stock_opname
    DROP CONSTRAINT IF EXISTS stock_opname_item_valid;
ALTER TABLE public.stock_opname
    ADD CONSTRAINT stock_opname_item_valid CHECK (
        (id_bahan IS NOT NULL AND id_barang IS NULL)
        OR (id_bahan IS NULL AND id_barang IS NOT NULL)
    );
CREATE INDEX IF NOT EXISTS idx_stock_opname_bahan
    ON public.stock_opname(id_bahan, tanggal DESC)
    WHERE id_bahan IS NOT NULL;

DO $$
DECLARE
    mismatch RECORD;
    unvalued RECORD;
BEGIN
    SELECT item.id_bahan, item.stok,
           COALESCE(SUM(layer.jumlah_sisa), 0) AS jumlah_terlapis
    INTO mismatch
    FROM public.bahan_baku AS item
    LEFT JOIN public.lapisan_persediaan_fifo AS layer
      ON layer.id_bahan = item.id_bahan
    GROUP BY item.id_bahan, item.stok
    HAVING COALESCE(SUM(layer.jumlah_sisa), 0) > item.stok
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION
            'Stok bahan % (%) lebih kecil dari jumlah layer FIFO tersisa (%); rekonsiliasi sebelum migrasi',
            mismatch.id_bahan, mismatch.stok, mismatch.jumlah_terlapis;
    END IF;

    SELECT item.id_bahan, item.stok,
           COALESCE(SUM(layer.jumlah_sisa), 0) AS jumlah_terlapis
    INTO unvalued
    FROM public.bahan_baku AS item
    LEFT JOIN public.lapisan_persediaan_fifo AS layer
      ON layer.id_bahan = item.id_bahan
    WHERE COALESCE(item.harga_pokok_rata_rata, 0) <= 0
    GROUP BY item.id_bahan, item.stok
    HAVING COALESCE(SUM(layer.jumlah_sisa), 0) < item.stok
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION
            'Stok bahan % (%) memiliki saldo tanpa layer FIFO dan tanpa HPP; lengkapi nilainya sebelum migrasi',
            unvalued.id_bahan, unvalued.stok;
    END IF;
END;
$$;

INSERT INTO public.lapisan_persediaan_fifo (
    id_bahan, tanggal, jumlah_awal, jumlah_sisa, harga_perolehan_satuan, metode_asal
)
SELECT
    item.id_bahan, CURRENT_DATE,
    item.stok - COALESCE(SUM(layer.jumlah_sisa), 0),
    item.stok - COALESCE(SUM(layer.jumlah_sisa), 0),
    item.harga_pokok_rata_rata, 'SALDO_MIGRASI'
FROM public.bahan_baku AS item
LEFT JOIN public.lapisan_persediaan_fifo AS layer
  ON layer.id_bahan = item.id_bahan
WHERE item.stok > 0
  AND item.harga_pokok_rata_rata > 0
GROUP BY item.id_bahan, item.stok, item.harga_pokok_rata_rata
HAVING item.stok > COALESCE(SUM(layer.jumlah_sisa), 0);

DROP TRIGGER IF EXISTS trigger_proses_transaksi_stok ON public.transaksi;
DROP TRIGGER IF EXISTS trigger_z_aplikasikan_lifo_pakaian ON public.transaksi;
DROP TRIGGER IF EXISTS trigger_zz_aplikasikan_fifo_bahan ON public.transaksi;

CREATE OR REPLACE FUNCTION public.aplikasikan_fifo_bahan_baku()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    cost_value NUMERIC(15, 2);
    unit_cost NUMERIC(19, 6);
BEGIN
    IF NEW.id_bahan IS NULL THEN
        RETURN NEW;
    END IF;
    IF NEW.id_barang IS NOT NULL THEN
        RAISE EXCEPTION 'Satu transaksi hanya boleh mengacu pada satu jenis persediaan';
    END IF;

    IF NEW.jenis_transaksi IN ('MASUK', 'OPNAME_MASUK_BAHAN',
        'SALDO_AWAL', 'PENILAIAN_AWAL') THEN
        PERFORM public.validate_fifo_transaction_date(NEW.id_bahan, NULL, NEW.tanggal);

        IF NEW.jumlah IS NULL OR NEW.jumlah <= 0 THEN
            RAISE EXCEPTION 'Jumlah bahan baku harus lebih dari 0';
        END IF;

        IF NEW.jenis_transaksi = 'MASUK' THEN
            IF COALESCE(NEW.harga_perolehan_satuan, 0) <= 0 THEN
                RAISE EXCEPTION 'Harga beli bahan baku per satuan wajib lebih dari 0';
            END IF;
            IF NEW.id_supplier IS NULL OR NOT EXISTS (
                SELECT 1 FROM public.supplier
                WHERE id_supplier = NEW.id_supplier AND aktif
            ) THEN
                RAISE EXCEPTION 'Pilih supplier aktif untuk pembelian bahan baku';
            END IF;
            IF COALESCE(NEW.metode_pembayaran, '') NOT IN ('TUNAI', 'TRANSFER', 'QRIS', 'DEBIT') THEN
                RAISE EXCEPTION 'Metode pembayaran pembelian bahan baku wajib dipilih';
            END IF;
            unit_cost := NEW.harga_perolehan_satuan;
        ELSIF NEW.jenis_transaksi = 'OPNAME_MASUK_BAHAN' THEN
            IF COALESCE(NEW.harga_perolehan_satuan, 0) <= 0 THEN
                RAISE EXCEPTION 'Biaya per satuan untuk penyesuaian stok lebih harus tersedia';
            END IF;
            unit_cost := NEW.harga_perolehan_satuan;
        ELSE
            IF COALESCE(NEW.harga_perolehan_satuan, 0) <= 0 THEN
                RAISE EXCEPTION 'Harga perolehan saldo awal bahan baku wajib lebih dari 0';
            END IF;
            unit_cost := NEW.harga_perolehan_satuan;
        END IF;

        UPDATE public.bahan_baku
        SET stok = stok + NEW.jumlah
        WHERE id_bahan = NEW.id_bahan AND aktif;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Bahan baku tidak ditemukan atau sudah diarsipkan';
        END IF;

        NEW.nilai_persediaan := ROUND(NEW.jumlah * unit_cost, 2);
        PERFORM public.catat_lapisan_fifo(
            NEW.id_bahan, NULL, NEW.id_transaksi, NEW.tanggal,
            NEW.jumlah, unit_cost,
            CASE WHEN NEW.jenis_transaksi = 'PENILAIAN_AWAL'
                THEN 'PENILAIAN_MIGRASI'
                ELSE 'FIFO'
            END
        );
        RETURN NEW;
    END IF;

    IF NEW.jenis_transaksi NOT IN (
        'BAHAN_KELUAR', 'OPNAME_KELUAR_BAHAN'
    ) THEN
        RAISE EXCEPTION 'Transaksi ini tidak tersedia untuk persediaan bahan baku';
    END IF;

    PERFORM public.validate_fifo_transaction_date(NEW.id_bahan, NULL, NEW.tanggal);
    IF NEW.jumlah IS NULL OR NEW.jumlah <= 0 THEN
        RAISE EXCEPTION 'Jumlah pemakaian bahan baku harus lebih dari 0';
    END IF;

    UPDATE public.bahan_baku
    SET stok = stok - NEW.jumlah
    WHERE id_bahan = NEW.id_bahan AND aktif AND stok >= NEW.jumlah;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Stok bahan baku tidak mencukupi atau bahan tidak ditemukan';
    END IF;

    cost_value := public.consume_fifo_layers(
        NEW.id_bahan, NULL, NEW.id_transaksi, NEW.jumlah
    );
    NEW.nilai_persediaan := cost_value;
    NEW.nilai_bahan := cost_value;
    PERFORM public.refresh_fifo_average_cost(NEW.id_bahan, NULL);
    RETURN NEW;
END;
$$;

CREATE TRIGGER trigger_zz_aplikasikan_fifo_bahan
BEFORE INSERT ON public.transaksi
FOR EACH ROW
EXECUTE FUNCTION public.aplikasikan_fifo_bahan_baku();

DROP FUNCTION IF EXISTS public.catat_stock_opname(DATE, BIGINT, INTEGER, VARCHAR);
CREATE OR REPLACE FUNCTION public.catat_stock_opname(
    p_tanggal DATE,
    p_id_item BIGINT,
    p_stok_fisik NUMERIC(12, 2),
    p_catatan VARCHAR DEFAULT NULL,
    p_jenis_item VARCHAR DEFAULT 'BARANG_JADI'
)
RETURNS public.stock_opname
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    stok_tercatat NUMERIC(12, 2);
    biaya_unit NUMERIC(19, 6);
    selisih_stok NUMERIC(12, 2);
    transaksi_id BIGINT;
    hasil public.stock_opname;
    is_bahan BOOLEAN := UPPER(COALESCE(p_jenis_item, '')) = 'BAHAN_BAKU';
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Login diperlukan untuk mencatat stock opname';
    END IF;
    IF p_tanggal IS NULL OR p_stok_fisik IS NULL OR p_stok_fisik < 0
       OR p_id_item IS NULL
       OR UPPER(COALESCE(p_jenis_item, '')) NOT IN ('BAHAN_BAKU', 'BARANG_JADI') THEN
        RAISE EXCEPTION 'Tanggal, jenis persediaan, dan jumlah fisik yang valid wajib diisi';
    END IF;

    IF is_bahan THEN
        SELECT stok, harga_pokok_rata_rata
        INTO stok_tercatat, biaya_unit
        FROM public.bahan_baku
        WHERE id_bahan = p_id_item AND aktif
        FOR UPDATE;
    ELSE
        IF p_stok_fisik <> TRUNC(p_stok_fisik) THEN
            RAISE EXCEPTION 'Jumlah fisik barang jadi harus bilangan bulat';
        END IF;
        SELECT stok, harga_pokok_rata_rata
        INTO stok_tercatat, biaya_unit
        FROM public.barang_jadi
        WHERE id_barang = p_id_item AND aktif
        FOR UPDATE;
    END IF;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Persediaan tidak ditemukan atau sudah diarsipkan';
    END IF;

    selisih_stok := p_stok_fisik - stok_tercatat;
    IF selisih_stok <> 0 AND COALESCE(biaya_unit, 0) <= 0 THEN
        RAISE EXCEPTION 'HPP persediaan belum tersedia; lengkapi nilai stok sebelum membuat penyesuaian';
    END IF;

    IF p_tanggal < COALESCE((
        SELECT MAX(tanggal)
        FROM public.transaksi
        WHERE (is_bahan AND id_bahan = p_id_item OR NOT is_bahan AND id_barang = p_id_item)
          AND jenis_transaksi IN (
              'MASUK', 'BAHAN_KELUAR', 'MASUK_BARANG', 'KELUAR',
              'RETUR_SUPPLIER', 'RETUR_PELANGGAN', 'RUSAK',
              'OPNAME_MASUK', 'OPNAME_KELUAR',
              'OPNAME_MASUK_BAHAN', 'OPNAME_KELUAR_BAHAN',
              'SALDO_AWAL', 'PENILAIAN_AWAL'
          )
    ), p_tanggal) THEN
        RAISE EXCEPTION 'Tanggal opname tidak boleh lebih lama dari mutasi persediaan terakhir';
    END IF;

    IF selisih_stok > 0 THEN
        INSERT INTO public.transaksi
            (tanggal, jenis_transaksi, keterangan, id_barang, id_bahan, jumlah, harga_perolehan_satuan)
        VALUES
            (p_tanggal,
                CASE WHEN is_bahan THEN 'OPNAME_MASUK_BAHAN' ELSE 'OPNAME_MASUK' END,
                'Penyesuaian stock opname: ' || COALESCE(p_catatan, 'selisih lebih'),
                CASE WHEN is_bahan THEN NULL ELSE p_id_item END,
                CASE WHEN is_bahan THEN p_id_item ELSE NULL END,
                selisih_stok, biaya_unit)
        RETURNING id_transaksi INTO transaksi_id;
    ELSIF selisih_stok < 0 THEN
        INSERT INTO public.transaksi
            (tanggal, jenis_transaksi, keterangan, id_barang, id_bahan, jumlah)
        VALUES
            (p_tanggal,
                CASE WHEN is_bahan THEN 'OPNAME_KELUAR_BAHAN' ELSE 'OPNAME_KELUAR' END,
                'Penyesuaian stock opname: ' || COALESCE(p_catatan, 'selisih kurang'),
                CASE WHEN is_bahan THEN NULL ELSE p_id_item END,
                CASE WHEN is_bahan THEN p_id_item ELSE NULL END,
                ABS(selisih_stok))
        RETURNING id_transaksi INTO transaksi_id;
    END IF;

    INSERT INTO public.stock_opname
        (tanggal, id_barang, id_bahan, id_transaksi, stok_sistem, stok_fisik, selisih, catatan)
    VALUES
        (p_tanggal,
            CASE WHEN is_bahan THEN NULL ELSE p_id_item END,
            CASE WHEN is_bahan THEN p_id_item ELSE NULL END,
            transaksi_id, stok_tercatat, p_stok_fisik, selisih_stok, p_catatan)
    RETURNING * INTO hasil;
    RETURN hasil;
END;
$$;

REVOKE ALL ON FUNCTION public.aplikasikan_fifo_bahan_baku() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.catat_stock_opname(DATE, BIGINT, NUMERIC, VARCHAR, VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.catat_stock_opname(DATE, BIGINT, NUMERIC, VARCHAR, VARCHAR) TO authenticated;

ALTER TABLE public.bahan_baku ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bahan_baku TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.bahan_baku_id_bahan_seq TO authenticated;
REVOKE ALL ON public.bahan_baku FROM anon;
DROP POLICY IF EXISTS authenticated_bahan_baku_access ON public.bahan_baku;
CREATE POLICY authenticated_bahan_baku_access ON public.bahan_baku
    FOR ALL TO authenticated
    USING (auth.uid() IS NOT NULL)
    WITH CHECK (auth.uid() IS NOT NULL);

GRANT SELECT ON public.stock_opname TO authenticated;
REVOKE ALL ON public.stock_opname FROM anon;
DROP POLICY IF EXISTS authenticated_stock_opname_read ON public.stock_opname;
CREATE POLICY authenticated_stock_opname_read ON public.stock_opname
    FOR SELECT TO authenticated
    USING (auth.uid() IS NOT NULL);

CREATE OR REPLACE FUNCTION public.catat_jurnal_transaksi()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    akun_kas VARCHAR(100);
BEGIN
    akun_kas := CASE WHEN NEW.metode_pembayaran = 'TUNAI' THEN 'Kas' ELSE 'Bank' END;

    IF NEW.jenis_transaksi = 'MASUK' THEN
        INSERT INTO public.jurnal_umum
            (id_transaksi, tanggal, akun, debit, kredit, keterangan)
        VALUES
            (NEW.id_transaksi, NEW.tanggal, 'Persediaan Bahan Baku',
             NEW.nilai_persediaan, 0, 'Pembelian bahan baku'),
            (NEW.id_transaksi, NEW.tanggal, akun_kas,
             0, NEW.nilai_persediaan, 'Pembayaran pembelian bahan baku');
    ELSIF NEW.jenis_transaksi = 'BAHAN_KELUAR' THEN
        INSERT INTO public.jurnal_umum
            (id_transaksi, tanggal, akun, debit, kredit, keterangan)
        VALUES
            (NEW.id_transaksi, NEW.tanggal, 'Biaya Pemakaian Bahan Baku',
             NEW.nilai_persediaan, 0, 'Pemakaian bahan baku'),
            (NEW.id_transaksi, NEW.tanggal, 'Persediaan Bahan Baku',
             0, NEW.nilai_persediaan, 'Pengurangan persediaan bahan baku');
    ELSIF NEW.jenis_transaksi IN ('SALDO_AWAL', 'PENILAIAN_AWAL') THEN
        INSERT INTO public.jurnal_umum
            (id_transaksi, tanggal, akun, debit, kredit, keterangan)
        VALUES
            (NEW.id_transaksi, NEW.tanggal,
             CASE WHEN NEW.id_bahan IS NOT NULL
                THEN 'Persediaan Bahan Baku' ELSE 'Persediaan Barang Dagang' END,
             NEW.nilai_persediaan, 0, 'Pengakuan saldo awal persediaan'),
            (NEW.id_transaksi, NEW.tanggal, 'Modal Pemilik',
             0, NEW.nilai_persediaan, 'Saldo awal persediaan');
    ELSIF NEW.jenis_transaksi = 'KELUAR' THEN
        INSERT INTO public.jurnal_umum
            (id_transaksi, tanggal, akun, debit, kredit, keterangan)
        VALUES
            (NEW.id_transaksi, NEW.tanggal, akun_kas,
             NEW.nilai_penjualan, 0, 'Penerimaan penjualan'),
            (NEW.id_transaksi, NEW.tanggal, 'Penjualan',
             0, NEW.nilai_penjualan, 'Pendapatan penjualan'),
            (NEW.id_transaksi, NEW.tanggal, 'Harga Pokok Penjualan',
             NEW.nilai_persediaan, 0, 'Pengakuan HPP barang terjual'),
            (NEW.id_transaksi, NEW.tanggal, 'Persediaan Barang Dagang',
             0, NEW.nilai_persediaan, 'Pengurangan barang jadi terjual');
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_catat_jurnal_transaksi ON public.transaksi;
CREATE TRIGGER trigger_catat_jurnal_transaksi
AFTER INSERT ON public.transaksi
FOR EACH ROW
EXECUTE FUNCTION public.catat_jurnal_transaksi();

CREATE OR REPLACE FUNCTION public.catat_jurnal_opname_bahan()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.jenis_transaksi = 'OPNAME_MASUK_BAHAN' THEN
        INSERT INTO public.jurnal_umum (id_transaksi, tanggal, akun, debit, kredit, keterangan)
        VALUES
            (NEW.id_transaksi, NEW.tanggal, 'Persediaan Bahan Baku', NEW.nilai_persediaan, 0, 'Penyesuaian bahan baku hasil stock opname'),
            (NEW.id_transaksi, NEW.tanggal, 'Pendapatan Selisih Stock Opname', 0, NEW.nilai_persediaan, 'Penyesuaian bahan baku hasil stock opname');
    ELSIF NEW.jenis_transaksi = 'OPNAME_KELUAR_BAHAN' THEN
        INSERT INTO public.jurnal_umum (id_transaksi, tanggal, akun, debit, kredit, keterangan)
        VALUES
            (NEW.id_transaksi, NEW.tanggal, 'Beban Selisih Stock Opname', NEW.nilai_persediaan, 0, 'Penyesuaian bahan baku hasil stock opname'),
            (NEW.id_transaksi, NEW.tanggal, 'Persediaan Bahan Baku', 0, NEW.nilai_persediaan, 'Penyesuaian bahan baku hasil stock opname');
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_zzz_catat_jurnal_opname_bahan ON public.transaksi;
CREATE TRIGGER trigger_zzz_catat_jurnal_opname_bahan
AFTER INSERT ON public.transaksi
FOR EACH ROW
EXECUTE FUNCTION public.catat_jurnal_opname_bahan();

REVOKE ALL ON FUNCTION public.catat_jurnal_opname_bahan() FROM PUBLIC;

NOTIFY pgrst, 'reload schema';
