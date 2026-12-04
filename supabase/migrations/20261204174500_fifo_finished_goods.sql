
CREATE OR REPLACE FUNCTION public.aplikasikan_fifo_barang_jadi()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    cost_value NUMERIC(15, 2);
    unit_cost NUMERIC(19, 6);
    original_sale public.transaksi%ROWTYPE;
    previously_returned NUMERIC(12, 2);
    previously_returned_cost NUMERIC(15, 2);
    previously_returned_refund NUMERIC(15, 2);
BEGIN
    IF NEW.id_barang IS NULL THEN
        RETURN NEW;
    END IF;

    IF NEW.jenis_transaksi IN ('PRODUKSI', 'RETUR_SUPPLIER') THEN
        RAISE EXCEPTION 'Jenis transaksi ini tidak tersedia pada sistem persediaan barang jadi';
    END IF;

    IF NEW.jenis_transaksi = 'RETUR_PELANGGAN' THEN
        PERFORM public.validate_fifo_transaction_date(NULL, NEW.id_barang, NEW.tanggal);

        IF NEW.jumlah <> TRUNC(NEW.jumlah) OR NEW.jumlah <= 0 THEN
            RAISE EXCEPTION 'Jumlah retur barang jadi harus bilangan bulat positif';
        END IF;

        IF NEW.kondisi_retur NOT IN ('LAYAK_JUAL', 'CACAT') THEN
            RAISE EXCEPTION 'Pilih kondisi barang retur pelanggan';
        END IF;

        IF COALESCE(NEW.metode_pembayaran, '') NOT IN ('TUNAI', 'TRANSFER', 'QRIS', 'DEBIT') THEN
            RAISE EXCEPTION 'Pilih metode pengembalian uang kepada pelanggan';
        END IF;

        SELECT *
        INTO original_sale
        FROM public.transaksi
        WHERE id_transaksi = NEW.id_transaksi_asal
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Transaksi penjualan asal tidak ditemukan';
        END IF;

        IF original_sale.jenis_transaksi <> 'KELUAR'
           OR original_sale.id_barang <> NEW.id_barang
           OR COALESCE(
                NULLIF(original_sale.harga_jual_satuan, 0),
                original_sale.nilai_penjualan / NULLIF(original_sale.jumlah, 0),
                0
            ) <= 0
           OR COALESCE(original_sale.nilai_persediaan, 0) <= 0 THEN
            RAISE EXCEPTION 'Pilih transaksi penjualan barang ini yang memiliki nilai HPP';
        END IF;

        SELECT COALESCE(SUM(returned.jumlah), 0),
               COALESCE(SUM(returned.nilai_persediaan), 0),
               COALESCE(SUM(returned.nilai_refund), 0)
        INTO previously_returned, previously_returned_cost, previously_returned_refund
        FROM public.transaksi AS returned
        WHERE returned.jenis_transaksi = 'RETUR_PELANGGAN'
          AND returned.id_transaksi_asal = original_sale.id_transaksi;

        IF previously_returned + NEW.jumlah > original_sale.jumlah THEN
            RAISE EXCEPTION 'Jumlah retur melebihi sisa barang pada transaksi penjualan asal';
        END IF;

        cost_value := ROUND(
            (previously_returned + NEW.jumlah)
                * original_sale.nilai_persediaan / original_sale.jumlah,
            2
        ) - previously_returned_cost;

        NEW.harga_jual_satuan := COALESCE(
            NULLIF(original_sale.harga_jual_satuan, 0),
            original_sale.nilai_penjualan / original_sale.jumlah
        );

        NEW.nilai_refund := ROUND(
            (previously_returned + NEW.jumlah)
                * original_sale.nilai_penjualan / original_sale.jumlah,
            2
        ) - previously_returned_refund;

        NEW.nilai_persediaan := cost_value;

        IF NEW.kondisi_retur = 'LAYAK_JUAL' THEN
            IF cost_value <= 0 THEN
                RAISE EXCEPTION 'HPP barang retur tidak valid untuk dikembalikan ke stok';
            END IF;

            UPDATE public.barang_jadi
            SET stok = stok + NEW.jumlah::INTEGER
            WHERE id_barang = NEW.id_barang AND aktif;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Barang jadi tidak ditemukan atau tidak aktif';
            END IF;

            unit_cost := cost_value / NEW.jumlah;

            PERFORM public.catat_lapisan_fifo(
                NULL, NEW.id_barang, NEW.id_transaksi, NEW.tanggal,
                NEW.jumlah, unit_cost, 'RETUR_PELANGGAN_FIFO'
            );

            PERFORM public.refresh_fifo_average_cost(NULL, NEW.id_barang);
        END IF;

        RETURN NEW;
    END IF;

    IF NEW.jenis_transaksi IN (
        'MASUK_BARANG', 'SALDO_AWAL', 'PENILAIAN_AWAL', 'OPNAME_MASUK'
    ) THEN
        PERFORM public.validate_fifo_transaction_date(NULL, NEW.id_barang, NEW.tanggal);

        IF NEW.jenis_transaksi = 'MASUK_BARANG' THEN
            IF COALESCE(NEW.harga_perolehan_satuan, 0) <= 0 THEN
                RAISE EXCEPTION 'Harga beli barang jadi wajib lebih dari 0';
            END IF;

            IF NEW.id_supplier IS NULL OR NOT EXISTS (
                SELECT 1 FROM public.supplier
                WHERE id_supplier = NEW.id_supplier AND aktif
            ) THEN
                RAISE EXCEPTION 'Pilih supplier aktif untuk pembelian barang jadi';
            END IF;

            IF COALESCE(NEW.metode_pembayaran, '') NOT IN ('TUNAI', 'TRANSFER', 'QRIS', 'DEBIT') THEN
                RAISE EXCEPTION 'Metode pembayaran pembelian wajib dipilih';
            END IF;

            UPDATE public.barang_jadi
            SET stok = stok + NEW.jumlah::INTEGER
            WHERE id_barang = NEW.id_barang AND aktif
              AND NEW.jumlah = TRUNC(NEW.jumlah) AND NEW.jumlah > 0;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Barang jadi tidak aktif atau jumlah pembelian tidak valid';
            END IF;

            NEW.nilai_persediaan := ROUND(NEW.jumlah * NEW.harga_perolehan_satuan, 2);
            unit_cost := NEW.harga_perolehan_satuan;

        ELSIF NEW.jenis_transaksi = 'OPNAME_MASUK' THEN
            IF COALESCE(NEW.harga_perolehan_satuan, 0) <= 0
               OR NEW.jumlah <> TRUNC(NEW.jumlah) OR NEW.jumlah <= 0 THEN
                RAISE EXCEPTION 'Jumlah dan nilai penyesuaian stok lebih harus valid';
            END IF;

            UPDATE public.barang_jadi
            SET stok = stok + NEW.jumlah::INTEGER
            WHERE id_barang = NEW.id_barang AND aktif;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'Barang jadi tidak ditemukan atau tidak aktif';
            END IF;

            NEW.nilai_persediaan := ROUND(NEW.jumlah * NEW.harga_perolehan_satuan, 2);
            unit_cost := NEW.harga_perolehan_satuan;

        ELSE
            IF COALESCE(NEW.harga_perolehan_satuan, 0) <= 0 THEN
                RAISE EXCEPTION 'Nilai harga perolehan untuk lapisan awal harus lebih dari 0';
            END IF;

            unit_cost := NEW.harga_perolehan_satuan;
            NEW.nilai_persediaan := ROUND(NEW.jumlah * unit_cost, 2);
        END IF;

        PERFORM public.catat_lapisan_fifo(
            NULL, NEW.id_barang, NEW.id_transaksi, NEW.tanggal, NEW.jumlah,
            unit_cost, CASE
                WHEN NEW.jenis_transaksi = 'PENILAIAN_AWAL' THEN 'PENILAIAN_MIGRASI'
                ELSE 'FIFO'
            END
        );

        RETURN NEW;
    END IF;

    IF NEW.jenis_transaksi NOT IN (
        'KELUAR', 'RETUR_SUPPLIER', 'RUSAK', 'OPNAME_KELUAR'
    ) THEN
        RETURN NEW;
    END IF;

    PERFORM public.validate_fifo_transaction_date(NULL, NEW.id_barang, NEW.tanggal);

    IF NEW.jumlah <> TRUNC(NEW.jumlah) OR NEW.jumlah <= 0 THEN
        RAISE EXCEPTION 'Jumlah barang jadi harus bilangan bulat positif';
    END IF;

    -- Semua transaksi barang keluar, termasuk penjualan, mengurangi stok.
    UPDATE public.barang_jadi
    SET stok = stok - NEW.jumlah::INTEGER
    WHERE id_barang = NEW.id_barang
      AND aktif
      AND stok >= NEW.jumlah;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Stok barang jadi tidak mencukupi';
    END IF;

    IF NEW.jenis_transaksi = 'RETUR_SUPPLIER' AND NOT EXISTS (
        SELECT 1 FROM public.supplier
        WHERE id_supplier = NEW.id_supplier AND aktif
    ) THEN
        RAISE EXCEPTION 'Pilih supplier aktif untuk mencatat retur';
    END IF;

    cost_value := public.consume_fifo_layers(
        NULL, NEW.id_barang, NEW.id_transaksi, NEW.jumlah
    );

    NEW.nilai_persediaan := cost_value;

    IF NEW.jenis_transaksi = 'KELUAR' THEN
        IF COALESCE(NEW.harga_jual_satuan, 0) <= 0 THEN
            RAISE EXCEPTION 'Harga jual per unit wajib lebih dari 0';
        END IF;

        IF COALESCE(NEW.metode_pembayaran, '') NOT IN ('TUNAI', 'TRANSFER', 'QRIS', 'DEBIT') THEN
            RAISE EXCEPTION 'Metode pembayaran penjualan wajib dipilih';
        END IF;

        NEW.nilai_penjualan := ROUND(NEW.jumlah * NEW.harga_jual_satuan, 2);
    END IF;

    PERFORM public.refresh_fifo_average_cost(NULL, NEW.id_barang);

    RETURN NEW;
END;
$$;
