-- ============================================================================
-- TRACEFLOW SCM — MIGRACIÓN INCREMENTAL (HITO MVP-H02 / MIMCP-B1.4)
-- Archivo: 202611270002_mimcp_template_content_immutability.sql
-- Hito: MVP-H02-B1.4 — Inmutabilidad Estricta de Contenido de Plantillas Metodológicas
-- Motor: PostgreSQL 16+ / PostgreSQL 17.12
-- Marco Normativo: MIMCP_DISENO_TECNICO.md, AGENTS.md, SEC-02, DA-06
-- ============================================================================

BEGIN;

-- 1. ACTUALIZAR FUNCIÓN DE TRIGGER PARA PROTEGER TODAS LAS COLUMNAS DE CONTENIDO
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

-- 2. ASEGURAR QUE EL TRIGGER INTERCEPTE BEFORE UPDATE OR DELETE
DROP TRIGGER IF EXISTS trg_prevent_template_divergence ON traceflow.methodology_template;
CREATE TRIGGER trg_prevent_template_divergence
    BEFORE UPDATE OR DELETE ON traceflow.methodology_template
    FOR EACH ROW
    EXECUTE FUNCTION traceflow.fn_prevent_template_divergence();

COMMIT;
