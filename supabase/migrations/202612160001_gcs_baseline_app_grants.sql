-- ============================================================================
-- TRACEFLOW SCM — MIGRACIÓN INCREMENTAL (PREPARADA PARA DEMO FUTURA CU-20)
-- Archivo: 202612160001_gcs_baseline_app_grants.sql
-- ALCANCE:
--   Conceder privilegios mínimos INSERT/UPDATE (sin DELETE) sobre traceflow.baseline
--   y INSERT (sin UPDATE/DELETE) sobre traceflow.baseline_item a traceflow_app.
--   Los triggers trg_baseline_frozen_guard y trg_baseline_item_frozen_guard
--   conservan la inmutabilidad de las líneas base CONGELADAS.
-- NOTA OPERATIVA: No aplicar automáticamente sin autorización en DEV/DEMO.
-- ============================================================================

BEGIN;

GRANT SELECT, INSERT, UPDATE ON TABLE traceflow.baseline TO traceflow_app;
REVOKE DELETE ON TABLE traceflow.baseline FROM traceflow_app;

GRANT SELECT, INSERT ON TABLE traceflow.baseline_item TO traceflow_app;
REVOKE UPDATE, DELETE ON TABLE traceflow.baseline_item FROM traceflow_app;

COMMIT;
