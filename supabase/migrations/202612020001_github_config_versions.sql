BEGIN;

CREATE TABLE IF NOT EXISTS traceflow.project_github_config_revision (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES traceflow.project(id) ON DELETE RESTRICT,
  snapshot_id UUID REFERENCES traceflow.project_methodology_snapshot(id) ON DELETE RESTRICT,
  deliverables_revision_id UUID,
  github_integration_id UUID REFERENCES traceflow.github_integration(id) ON DELETE RESTRICT,
  base_version INTEGER NOT NULL CHECK (base_version >= 0),
  version INTEGER CHECK (version = base_version + 1),
  installation_id BIGINT NOT NULL CHECK (installation_id > 0),
  github_repo_id BIGINT NOT NULL CHECK (github_repo_id > 0),
  repo_full_name VARCHAR(200) NOT NULL,
  config JSONB NOT NULL CHECK (jsonb_typeof(config) = 'object'),
  content_hash VARCHAR(64) NOT NULL CHECK (content_hash ~ '^[a-f0-9]{64}$'),
  actor_id UUID NOT NULL REFERENCES traceflow.app_user(id) ON DELETE RESTRICT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (project_id, version)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_github_config_one_draft
  ON traceflow.project_github_config_revision (project_id) WHERE version IS NULL;

CREATE INDEX IF NOT EXISTS idx_github_config_project_version
  ON traceflow.project_github_config_revision (project_id, version);

CREATE OR REPLACE FUNCTION traceflow.fn_preserve_confirmed_github_config()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.version IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'La configuración Git confirmada y vinculada es inmutable.';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_preserve_confirmed_github_config ON traceflow.project_github_config_revision;
CREATE TRIGGER trg_preserve_confirmed_github_config BEFORE UPDATE OR DELETE
  ON traceflow.project_github_config_revision FOR EACH ROW EXECUTE FUNCTION traceflow.fn_preserve_confirmed_github_config();

GRANT SELECT, INSERT, UPDATE ON traceflow.project_github_config_revision TO traceflow_app;
REVOKE DELETE ON traceflow.project_github_config_revision FROM traceflow_app;

COMMIT;
