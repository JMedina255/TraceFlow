BEGIN;

ALTER TABLE traceflow.project_methodology
  ADD COLUMN IF NOT EXISTS snapshot_must_be_current boolean GENERATED ALWAYS AS (true) STORED;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'traceflow.project_methodology'::regclass
                 AND conname = 'chk_mimcp_pointer_pair') THEN
    ALTER TABLE traceflow.methodology_template
      ADD CONSTRAINT uq_mimcp_template_mapping UNIQUE (id, historical_mapping);
    ALTER TABLE traceflow.project_methodology_snapshot
      ADD CONSTRAINT uq_mimcp_snapshot_pointer UNIQUE (id, project_id, template_id, is_current);
    ALTER TABLE traceflow.project_methodology
      ADD CONSTRAINT chk_mimcp_pointer_pair CHECK ((current_snapshot_id IS NULL) = (active_template_id IS NULL)),
      ADD CONSTRAINT fk_mimcp_template_mapping FOREIGN KEY (active_template_id, methodology_type)
        REFERENCES traceflow.methodology_template (id, historical_mapping),
      ADD CONSTRAINT fk_mimcp_current_snapshot
        FOREIGN KEY (current_snapshot_id, project_id, active_template_id, snapshot_must_be_current)
        REFERENCES traceflow.project_methodology_snapshot (id, project_id, template_id, is_current)
        DEFERRABLE INITIALLY DEFERRED;
  END IF;
  IF EXISTS (
    SELECT 1 FROM traceflow.project_methodology_snapshot s
    WHERE s.is_current AND NOT EXISTS (
      SELECT 1 FROM traceflow.project_methodology m WHERE m.project_id = s.project_id AND m.current_snapshot_id = s.id
    )
  ) THEN
    RAISE EXCEPTION '[MIMCP_INTEGRITY_ERROR] Existen snapshots vigentes sin puntero.';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION traceflow.fn_mimcp_require_current_pointer()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_project uuid;
BEGIN
  v_project := CASE WHEN TG_OP = 'DELETE' THEN OLD.project_id ELSE NEW.project_id END;
  IF TG_OP = 'UPDATE' AND OLD.project_id IS DISTINCT FROM NEW.project_id
     AND EXISTS (SELECT 1 FROM traceflow.project_methodology_snapshot WHERE project_id = OLD.project_id AND is_current) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = '[MIMCP_INTEGRITY_ERROR] No se puede trasladar el enlace vigente a otro proyecto.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM traceflow.project_methodology_snapshot s
    WHERE s.project_id = v_project AND s.is_current AND NOT EXISTS (
      SELECT 1 FROM traceflow.project_methodology m WHERE m.project_id = v_project AND m.current_snapshot_id = s.id
    )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = '[MIMCP_INTEGRITY_ERROR] Snapshot vigente sin puntero.';
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_mimcp_snapshot_requires_pointer ON traceflow.project_methodology_snapshot;
CREATE CONSTRAINT TRIGGER trg_mimcp_snapshot_requires_pointer
AFTER INSERT OR UPDATE ON traceflow.project_methodology_snapshot DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION traceflow.fn_mimcp_require_current_pointer();

DROP TRIGGER IF EXISTS trg_mimcp_methodology_requires_pointer ON traceflow.project_methodology;
CREATE CONSTRAINT TRIGGER trg_mimcp_methodology_requires_pointer
AFTER INSERT OR UPDATE OR DELETE ON traceflow.project_methodology DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION traceflow.fn_mimcp_require_current_pointer();

CREATE OR REPLACE FUNCTION traceflow.fn_project_methodology_snapshot_immutability()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.is_current AND NOT NEW.is_current
     AND (to_jsonb(OLD) - 'is_current') = (to_jsonb(NEW) - 'is_current') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION '[MIMCP_SNAPSHOT_IMMUTABLE] Solo se permite retirar la vigencia sin alterar datos.';
END $$;

CREATE OR REPLACE FUNCTION traceflow.fn_prevent_template_divergence()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR
     (to_jsonb(OLD) - ARRAY['is_active', 'updated_at']) IS DISTINCT FROM
     (to_jsonb(NEW) - ARRAY['is_active', 'updated_at']) THEN
    RAISE EXCEPTION '[MIMCP_INTEGRITY_ERROR] El contenido de una versión de plantilla es inmutable.';
  END IF;
  NEW.updated_at := NOW();
  RETURN NEW;
END $$;

COMMIT;
