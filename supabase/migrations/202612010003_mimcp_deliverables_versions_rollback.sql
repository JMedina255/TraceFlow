BEGIN;

DROP TRIGGER IF EXISTS trg_preserve_confirmed_deliverables ON traceflow.project_deliverables_revision;
DROP FUNCTION IF EXISTS traceflow.fn_preserve_confirmed_deliverables();
DROP INDEX IF EXISTS traceflow.uq_deliverables_one_draft;
DROP TABLE IF EXISTS traceflow.project_deliverables_revision;

COMMIT;
