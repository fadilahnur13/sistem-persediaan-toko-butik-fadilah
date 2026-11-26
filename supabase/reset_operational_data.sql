-- One-time reset for a clean boutique start.
-- Keeps Supabase Auth users and database schema/settings intact.
-- This irreversibly removes all operational records and resets their identity sequences.
BEGIN;

DO $$
DECLARE
    table_name TEXT;
    table_names TEXT[] := ARRAY[
        'public.pemakaian_lapisan_lifo',
        'public.stock_opname',
        'public.jurnal_umum',
        'public.lapisan_persediaan_lifo',
        'public.detail_produksi',
        'public.transaksi',
        'public.supplier',
        'public.barang_jadi',
        'public.bahan_baku'
    ];
    existing_tables TEXT[] := ARRAY[]::TEXT[];
BEGIN
    FOREACH table_name IN ARRAY table_names LOOP
        IF to_regclass(table_name) IS NOT NULL THEN
            existing_tables := array_append(existing_tables, table_name);
        END IF;
    END LOOP;

    IF cardinality(existing_tables) > 0 THEN
        EXECUTE 'TRUNCATE TABLE ' || array_to_string(existing_tables, ', ')
            || ' RESTART IDENTITY';
        RAISE NOTICE 'Operational data cleared from: %', array_to_string(existing_tables, ', ');
    ELSE
        RAISE NOTICE 'No operational tables were found; nothing was cleared.';
    END IF;
END
$$;

COMMIT;
