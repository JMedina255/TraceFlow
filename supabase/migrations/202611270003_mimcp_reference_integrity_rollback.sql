BEGIN;

DROP TRIGGER IF EXISTS trg_mimcp_snapshot_requires_pointer ON traceflow.project_methodology_snapshot;
DROP TRIGGER IF EXISTS trg_mimcp_methodology_requires_pointer ON traceflow.project_methodology;
DROP FUNCTION IF EXISTS traceflow.fn_mimcp_require_current_pointer();

ALTER TABLE traceflow.project_methodology
  DROP CONSTRAINT IF EXISTS fk_mimcp_current_snapshot,
  DROP CONSTRAINT IF EXISTS fk_mimcp_template_mapping,
  DROP CONSTRAINT IF EXISTS chk_mimcp_pointer_pair,
  DROP COLUMN IF EXISTS snapshot_must_be_current;
ALTER TABLE traceflow.project_methodology_snapshot DROP CONSTRAINT IF EXISTS uq_mimcp_snapshot_pointer;
ALTER TABLE traceflow.methodology_template DROP CONSTRAINT IF EXISTS uq_mimcp_template_mapping;

CREATE OR REPLACE FUNCTION traceflow.fn_project_methodology_snapshot_immutability()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION '[MIMCP_SNAPSHOT_IMMUTABLE] Los snapshots metodológicos son inmutables y no pueden eliminarse.';
    END IF;

    IF TG_OP = 'UPDATE' THEN
        -- Solo se permite retirar la marca de activo (is_current: TRUE -> FALSE)
        IF OLD.is_current = TRUE AND NEW.is_current = FALSE
           AND OLD.id = NEW.id
           AND OLD.project_id = NEW.project_id
           AND OLD.snapshot_version = NEW.snapshot_version
           AND OLD.deterministic_hash = NEW.deterministic_hash
           AND OLD.template_id = NEW.template_id THEN
            RETURN NEW;
        ELSE
            RAISE EXCEPTION '[MIMCP_SNAPSHOT_IMMUTABLE] Los datos del snapshot metodológico son inmutables. Solo se permite desactivar is_current al emitir una nueva versión.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION traceflow.fn_prevent_template_divergence()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION '[MIMCP_INTEGRITY_ERROR] No se permite eliminar plantillas metodológicas del catálogo histórico (código: %, versión: %). Para desactivar, cambie is_active a false.', OLD.code, OLD.version;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        -- Verificar si se alteró cualquier columna de especificación o contenido
        IF (OLD.code IS DISTINCT FROM NEW.code) OR
           (OLD.version IS DISTINCT FROM NEW.version) OR
           (OLD.name IS DISTINCT FROM NEW.name) OR
           (OLD.category IS DISTINCT FROM NEW.category) OR
           (OLD.planning_model IS DISTINCT FROM NEW.planning_model) OR
           (OLD.description IS DISTINCT FROM NEW.description) OR
           (OLD.recommended_for IS DISTINCT FROM NEW.recommended_for) OR
           (OLD.historical_mapping IS DISTINCT FROM NEW.historical_mapping) OR
           (OLD.default_parameters IS DISTINCT FROM NEW.default_parameters) OR
           (OLD.roles_spec IS DISTINCT FROM NEW.roles_spec) OR
           (OLD.phases_spec IS DISTINCT FROM NEW.phases_spec) OR
           (OLD.suggested_directory_structure IS DISTINCT FROM NEW.suggested_directory_structure) OR
           (OLD.suggested_ecs IS DISTINCT FROM NEW.suggested_ecs) OR
           (OLD.baseline_rules IS DISTINCT FROM NEW.baseline_rules) OR
           (OLD.content_hash IS DISTINCT FROM NEW.content_hash) THEN
            RAISE EXCEPTION '[MIMCP_INTEGRITY_ERROR] No se permite alterar el contenido de una versión existente de plantilla metodológica (% v%). Para modificar especificaciones, registre una nueva versión semántica.', OLD.code, OLD.version;
        END IF;

        -- Solo se permite modificar el estado activo/inactivo (is_active) y updated_at
        NEW.updated_at = NOW();
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

COMMIT;
