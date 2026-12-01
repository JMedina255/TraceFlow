BEGIN;

DROP TRIGGER IF EXISTS trg_preserve_confirmed_team ON traceflow.project_team_revision;
DROP FUNCTION IF EXISTS traceflow.fn_preserve_confirmed_team();
DROP INDEX IF EXISTS traceflow.uq_team_one_draft;
DROP TABLE IF EXISTS traceflow.project_team_revision;

COMMIT;
