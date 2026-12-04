DO $$
DECLARE
    remaining_count INTEGER;
BEGIN
    SELECT COUNT(*)
    INTO remaining_count
    FROM public.transaksi AS txn
    JOIN public.bahan_baku AS material ON material.id_bahan = txn.id_bahan
    WHERE txn.jenis_transaksi = 'BAHAN_KELUAR'
      AND txn.id_konversi IS NULL
      AND txn.tanggal IN (DATE '2026-12-01', DATE '2026-12-05')
      AND txn.keterangan ILIKE 'Pemakaian bahan baku %'
      AND material.kode_bahan IN ('BB001', 'BB002', 'BB003');

    IF remaining_count > 0 THEN
        RAISE EXCEPTION
            'Requested manual material usage rows remain after guarded FIFO cleanup';
    END IF;
END;
$$;
