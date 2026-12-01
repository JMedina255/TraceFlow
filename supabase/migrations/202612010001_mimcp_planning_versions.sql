BEGIN;

CREATE TABLE IF NOT EXISTS traceflow.project_planning_revision (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_id UUID NOT NULL REFERENCES traceflow.project_methodology_snapshot(id) ON DELETE RESTRICT,
  base_version INTEGER NOT NULL CHECK (base_version >= 0),
  version INTEGER CHECK (version = base_version + 1),
  activities JSONB NOT NULL CHECK (jsonb_typeof(activities) = 'array'),
  content_hash VARCHAR(64) NOT NULL CHECK (content_hash ~ '^[a-f0-9]{64}$'),
  actor_id UUID NOT NULL REFERENCES traceflow.app_user(id) ON DELETE RESTRICT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (snapshot_id, version)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_planning_one_draft
  ON traceflow.project_planning_revision (snapshot_id) WHERE version IS NULL;

CREATE OR REPLACE FUNCTION traceflow.fn_preserve_confirmed_planning()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.version IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'La planificación confirmada es inmutable.';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_preserve_confirmed_planning ON traceflow.project_planning_revision;
CREATE TRIGGER trg_preserve_confirmed_planning BEFORE UPDATE OR DELETE
  ON traceflow.project_planning_revision FOR EACH ROW EXECUTE FUNCTION traceflow.fn_preserve_confirmed_planning();

GRANT SELECT, INSERT, UPDATE ON traceflow.project_planning_revision TO traceflow_app;

COMMIT;
