-- ============================================================================
-- TRACEFLOW SCM — ROLLBACK MIGRACIÓN INCREMENTAL CU-20
-- Archivo: 202612160001_gcs_baseline_app_grants_rollback.sql
-- ============================================================================

BEGIN;

REVOKE INSERT, UPDATE, DELETE ON TABLE traceflow.baseline FROM traceflow_app;
GRANT SELECT ON TABLE traceflow.baseline TO traceflow_app;

REVOKE INSERT, UPDATE, DELETE ON TABLE traceflow.baseline_item FROM traceflow_app;
GRANT SELECT ON TABLE traceflow.baseline_item TO traceflow_app;

COMMIT;
