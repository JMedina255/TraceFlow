-- ============================================================================
-- TRACEFLOW SCM — SCRIPT DE ROLLBACK CONTROLADO (HITO MVP-H02 / MIMCP-B1.4)
-- Archivo: 202611270002_mimcp_template_content_immutability_rollback.sql
-- Motor: PostgreSQL 16+ / PostgreSQL 17.12
--
-- POLÍTICA DE SEGURIDAD (SALVAGUARDA DE ROLLBACK):
--  Restaura la función fn_prevent_template_divergence a su versión previa (B1.3).
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION traceflow.fn_prevent_template_divergence()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.content_hash <> NEW.content_hash THEN
        RAISE EXCEPTION '[MIMCP_INTEGRITY_ERROR] No se permite alterar el contenido de una versión existente de plantilla metodológica (% v%). Para modificar especificaciones, registre una nueva versión semántica.', OLD.code, OLD.version;
    END IF;
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_template_divergence ON traceflow.methodology_template;
CREATE TRIGGER trg_prevent_template_divergence
    BEFORE UPDATE ON traceflow.methodology_template
    FOR EACH ROW
    EXECUTE FUNCTION traceflow.fn_prevent_template_divergence();

COMMIT;
