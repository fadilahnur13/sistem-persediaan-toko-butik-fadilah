DO $$
DECLARE
    candidate_count INTEGER;
    material_count INTEGER;
    invalid_usage_count INTEGER;
    later_usage_count INTEGER;
    invalid_layer_count INTEGER;
    expected_layer_count INTEGER;
    updated_layer_count INTEGER;
    updated_material_count INTEGER;
    deleted_transaction_count INTEGER;
    can_remove BOOLEAN := TRUE;
BEGIN
    LOCK TABLE public.transaksi, public.pemakaian_lapisan_fifo,
        public.lapisan_persediaan_fifo, public.bahan_baku
        IN SHARE ROW EXCLUSIVE MODE;

    CREATE TEMP TABLE manual_material_usage_cleanup
        ON COMMIT DROP
    AS
    SELECT txn.id_transaksi, txn.id_bahan, txn.tanggal, txn.jumlah,
        txn.nilai_persediaan, material.kode_bahan
    FROM public.transaksi AS txn
    JOIN public.bahan_baku AS material ON material.id_bahan = txn.id_bahan
    WHERE txn.jenis_transaksi = 'BAHAN_KELUAR'
      AND txn.id_konversi IS NULL
      AND txn.tanggal IN (DATE '2026-12-01', DATE '2026-12-05')
      AND txn.keterangan ILIKE 'Pemakaian bahan baku %'
      AND material.kode_bahan IN ('BB001', 'BB002', 'BB003');

    SELECT COUNT(*), COUNT(DISTINCT kode_bahan)
    INTO candidate_count, material_count
    FROM manual_material_usage_cleanup;

    IF candidate_count <> 3 OR material_count <> 3 THEN
        can_remove := FALSE;
    END IF;

    SELECT COUNT(*)
    INTO invalid_usage_count
    FROM manual_material_usage_cleanup AS candidate
    LEFT JOIN LATERAL (
        SELECT COUNT(*) AS line_count,
            COALESCE(SUM(usage.jumlah_keluar), 0) AS quantity,
            COALESCE(SUM(usage.nilai_pemakaian), 0) AS value
        FROM public.pemakaian_lapisan_fifo AS usage
        WHERE usage.id_transaksi = candidate.id_transaksi
          AND usage.id_bahan = candidate.id_bahan
    ) AS actual ON TRUE
    WHERE actual.line_count = 0
       OR ABS(actual.quantity - candidate.jumlah) > 0.0001
       OR ABS(actual.value - COALESCE(candidate.nilai_persediaan, 0)) > 0.01;
    IF invalid_usage_count > 0 THEN
        can_remove := FALSE;
    END IF;

    SELECT COUNT(*)
    INTO later_usage_count
    FROM manual_material_usage_cleanup AS candidate
    JOIN public.transaksi AS later
      ON later.id_bahan = candidate.id_bahan
     AND later.jenis_transaksi IN ('BAHAN_KELUAR', 'OPNAME_KELUAR_BAHAN')
     AND (later.tanggal, later.id_transaksi)
         > (candidate.tanggal, candidate.id_transaksi)
    WHERE NOT EXISTS (
        SELECT 1
        FROM manual_material_usage_cleanup AS selected
        WHERE selected.id_transaksi = later.id_transaksi
    );
    IF later_usage_count > 0 THEN
        can_remove := FALSE;
    END IF;

    WITH restoration AS (
        SELECT usage.id_lapisan, SUM(usage.jumlah_keluar) AS quantity
        FROM public.pemakaian_lapisan_fifo AS usage
        JOIN manual_material_usage_cleanup AS candidate
          ON candidate.id_transaksi = usage.id_transaksi
        GROUP BY usage.id_lapisan
    )
    SELECT COUNT(*)
    INTO invalid_layer_count
    FROM restoration
    JOIN public.lapisan_persediaan_fifo AS layer
      ON layer.id_lapisan = restoration.id_lapisan
    WHERE layer.jumlah_sisa + restoration.quantity > layer.jumlah_awal;
    IF invalid_layer_count > 0 THEN
        can_remove := FALSE;
    END IF;

    IF can_remove THEN
        SELECT COUNT(DISTINCT usage.id_lapisan)
        INTO expected_layer_count
        FROM public.pemakaian_lapisan_fifo AS usage
        JOIN manual_material_usage_cleanup AS candidate
          ON candidate.id_transaksi = usage.id_transaksi;

        WITH restoration AS (
            SELECT usage.id_lapisan, SUM(usage.jumlah_keluar) AS quantity
            FROM public.pemakaian_lapisan_fifo AS usage
            JOIN manual_material_usage_cleanup AS candidate
              ON candidate.id_transaksi = usage.id_transaksi
            GROUP BY usage.id_lapisan
        )
        UPDATE public.lapisan_persediaan_fifo AS layer
        SET jumlah_sisa = layer.jumlah_sisa + restoration.quantity
        FROM restoration
        WHERE layer.id_lapisan = restoration.id_lapisan;
        GET DIAGNOSTICS updated_layer_count = ROW_COUNT;
        IF updated_layer_count <> expected_layer_count THEN
            RAISE EXCEPTION 'FIFO layer restoration did not update every affected layer';
        END IF;

        UPDATE public.bahan_baku AS material
        SET stok = material.stok + totals.quantity
        FROM (
            SELECT id_bahan, SUM(jumlah) AS quantity
            FROM manual_material_usage_cleanup
            GROUP BY id_bahan
        ) AS totals
        WHERE material.id_bahan = totals.id_bahan;
        GET DIAGNOSTICS updated_material_count = ROW_COUNT;
        IF updated_material_count <> material_count THEN
            RAISE EXCEPTION 'Material stock restoration did not update every affected SKU';
        END IF;

        DELETE FROM public.jurnal_umum AS journal
        WHERE journal.id_transaksi IN (
            SELECT id_transaksi FROM manual_material_usage_cleanup
        );
        DELETE FROM public.pemakaian_lapisan_fifo AS usage
        WHERE usage.id_transaksi IN (
            SELECT id_transaksi FROM manual_material_usage_cleanup
        );
        DELETE FROM public.transaksi AS txn
        WHERE txn.id_transaksi IN (
            SELECT id_transaksi FROM manual_material_usage_cleanup
        );
        GET DIAGNOSTICS deleted_transaction_count = ROW_COUNT;
        IF deleted_transaction_count <> candidate_count THEN
            RAISE EXCEPTION 'Not every requested material usage transaction was removed';
        END IF;

        PERFORM public.refresh_fifo_average_cost(material.id_bahan, NULL)
        FROM (
            SELECT DISTINCT id_bahan
            FROM manual_material_usage_cleanup
        ) AS material;

        RAISE NOTICE 'Removed the three requested manual material usage transactions and restored their FIFO stock.';
    ELSE
        RAISE NOTICE 'Skipped manual material usage cleanup: the exact three target rows or FIFO safety checks did not match.';
    END IF;
END;
$$;
