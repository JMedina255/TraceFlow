-- ============================================================================
-- TRACEFLOW SCM — SCRIPT DE ROLLBACK CONTROLADO (HITO MVP-H02 / MIMCP-B1.3)
-- Archivo: 202611270001_mimcp_template_engine_rollback.sql
-- Motor: PostgreSQL 16+ / PostgreSQL 17.12
--
-- POLÍTICA DE SEGURIDAD (SALVAGUARDA DE ROLLBACK):
--  Aborta si existen snapshots registrados en traceflow.project_methodology_snapshot,
--  salvo autorización explícita de rollback:
--    SET LOCAL traceflow.allow_force_mimcp_rollback = 'true';
-- ============================================================================

BEGIN;

DO $$
DECLARE
    v_allow_force TEXT;
    v_snapshot_count INT := 0;
BEGIN
    BEGIN
        v_allow_force := current_setting('traceflow.allow_force_mimcp_rollback', true);
    EXCEPTION WHEN OTHERS THEN
        v_allow_force := 'false';
    END;

    IF v_allow_force IS DISTINCT FROM 'true' THEN
        IF EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'traceflow' AND table_name = 'project_methodology_snapshot'
        ) THEN
            SELECT COUNT(*) INTO v_snapshot_count FROM traceflow.project_methodology_snapshot;
        END IF;

        IF v_snapshot_count > 0 THEN
            RAISE EXCEPTION '[ROLLBACK ABORTADO] Existen % snapshots metodológicos registrados en traceflow.project_methodology_snapshot. Para forzar el rollback, configure: SET LOCAL traceflow.allow_force_mimcp_rollback = ''true'';', v_snapshot_count;
        END IF;
    END IF;
END $$;

-- 1. Desvincular columnas en traceflow.project_methodology
ALTER TABLE traceflow.project_methodology
    DROP CONSTRAINT IF EXISTS project_methodology_active_template_id_fkey,
    DROP CONSTRAINT IF EXISTS project_methodology_current_snapshot_id_fkey;

DROP INDEX IF EXISTS traceflow.idx_project_methodology_active_template;
DROP INDEX IF EXISTS traceflow.idx_project_methodology_current_snapshot;

ALTER TABLE traceflow.project_methodology
    DROP COLUMN IF EXISTS active_template_id,
    DROP COLUMN IF EXISTS current_snapshot_id;

-- 2. Eliminar triggers y tablas de snapshots y templates
DROP TRIGGER IF EXISTS trg_project_methodology_snapshot_immutability ON traceflow.project_methodology_snapshot;
DROP FUNCTION IF EXISTS traceflow.fn_project_methodology_snapshot_immutability();
DROP TABLE IF EXISTS traceflow.project_methodology_snapshot CASCADE;

DROP TRIGGER IF EXISTS trg_prevent_template_divergence ON traceflow.methodology_template;
DROP FUNCTION IF EXISTS traceflow.fn_prevent_template_divergence();
DROP TABLE IF EXISTS traceflow.methodology_template CASCADE;

COMMIT;
