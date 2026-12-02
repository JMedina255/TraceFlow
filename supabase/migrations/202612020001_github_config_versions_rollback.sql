BEGIN;

DROP TRIGGER IF EXISTS trg_preserve_confirmed_github_config ON traceflow.project_github_config_revision;
DROP FUNCTION IF EXISTS traceflow.fn_preserve_confirmed_github_config();
DROP INDEX IF EXISTS traceflow.idx_github_config_project_version;
DROP INDEX IF EXISTS traceflow.uq_github_config_one_draft;
DROP TABLE IF EXISTS traceflow.project_github_config_revision;

COMMIT;
