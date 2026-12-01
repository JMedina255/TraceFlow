BEGIN;

CREATE TABLE IF NOT EXISTS traceflow.project_team_revision (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES traceflow.project(id) ON DELETE RESTRICT,
  snapshot_id UUID REFERENCES traceflow.project_methodology_snapshot(id) ON DELETE RESTRICT,
  planning_revision_id UUID REFERENCES traceflow.project_planning_revision(id) ON DELETE RESTRICT,
  base_version INTEGER NOT NULL CHECK (base_version >= 0),
  version INTEGER CHECK (version = base_version + 1),
  config JSONB NOT NULL CHECK (jsonb_typeof(config) = 'object'),
  content_hash VARCHAR(64) NOT NULL CHECK (content_hash ~ '^[a-f0-9]{64}$'),
  actor_id UUID NOT NULL REFERENCES traceflow.app_user(id) ON DELETE RESTRICT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (project_id, version)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_team_one_draft
  ON traceflow.project_team_revision (project_id) WHERE version IS NULL;

CREATE OR REPLACE FUNCTION traceflow.fn_preserve_confirmed_team()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.version IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'La configuración confirmada del equipo es inmutable.';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_preserve_confirmed_team ON traceflow.project_team_revision;
CREATE TRIGGER trg_preserve_confirmed_team BEFORE UPDATE OR DELETE
  ON traceflow.project_team_revision FOR EACH ROW EXECUTE FUNCTION traceflow.fn_preserve_confirmed_team();

GRANT SELECT, INSERT, UPDATE ON traceflow.project_team_revision TO traceflow_app;

COMMIT;
