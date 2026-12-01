BEGIN;

DROP TABLE IF EXISTS traceflow.project_planning_revision;
DROP FUNCTION IF EXISTS traceflow.fn_preserve_confirmed_planning();

COMMIT;
