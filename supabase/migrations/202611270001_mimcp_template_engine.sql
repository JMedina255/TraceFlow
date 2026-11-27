-- ============================================================================
-- TRACEFLOW SCM — MIGRACIÓN INCREMENTAL (HITO MVP-H02 / MIMCP-B1.3)
-- Archivo: 202611270001_mimcp_template_engine.sql
-- Hito: MVP-H02-B1.3 — Persistencia Versionada de Plantillas y Snapshots MIMCP
-- Motor: PostgreSQL 16+ / PostgreSQL 17.12
-- Marco Normativo: MIMCP_DISENO_TECNICO.md, AGENTS.md, SEC-02, DA-06
-- ============================================================================

BEGIN;

-- 0. COMPROBACIONES PRE-MIGRACIÓN
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'traceflow' AND table_name = 'project'
    ) THEN
        RAISE EXCEPTION '[PRE-CHECK ERROR] Tabla traceflow.project no encontrada.';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'traceflow' AND table_name = 'project_methodology'
    ) THEN
        RAISE EXCEPTION '[PRE-CHECK ERROR] Tabla traceflow.project_methodology no encontrada.';
    END IF;
END $$;

-- 1. TABLA traceflow.methodology_template (CATÁLOGO DECLARATIVO VERSIONADO)
CREATE TABLE IF NOT EXISTS traceflow.methodology_template (
    id VARCHAR(100) PRIMARY KEY,
    code VARCHAR(50) NOT NULL,
    name VARCHAR(150) NOT NULL,
    version VARCHAR(20) NOT NULL,
    category VARCHAR(50) NOT NULL CHECK (category IN ('TRADICIONAL', 'AGIL', 'HIBRIDA', 'MODERNA', 'AI_DEVELOPMENT')),
    planning_model VARCHAR(50) NOT NULL CHECK (planning_model IN ('SEQUENTIAL_PHASES', 'TIMEBOXED_SPRINTS', 'CONTINUOUS_FLOW', 'HYBRID_GATES', 'SPEC_CYCLE')),
    description TEXT NOT NULL,
    recommended_for JSONB NOT NULL DEFAULT '[]'::jsonb,
    historical_mapping VARCHAR(30) NOT NULL CHECK (historical_mapping IN ('SCRUM', 'KANBAN', 'CASCADA', 'HIBRIDA', 'UPT_ACADEMICA')),
    default_parameters JSONB NOT NULL DEFAULT '{}'::jsonb,
    roles_spec JSONB NOT NULL DEFAULT '[]'::jsonb,
    phases_spec JSONB NOT NULL DEFAULT '[]'::jsonb,
    suggested_directory_structure JSONB NOT NULL DEFAULT '[]'::jsonb,
    suggested_ecs JSONB NOT NULL DEFAULT '[]'::jsonb,
    baseline_rules JSONB NOT NULL DEFAULT '[]'::jsonb,
    content_hash VARCHAR(64) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_methodology_template_code_version UNIQUE (code, version)
);

COMMENT ON TABLE traceflow.methodology_template IS 'Catálogo canónico versionado de plantillas metodológicas del MIMCP.';
COMMENT ON COLUMN traceflow.methodology_template.content_hash IS 'Hash criptográfico SHA-256 del contenido canónico de la versión. Protege contra mutaciones.';

CREATE INDEX IF NOT EXISTS idx_methodology_template_code ON traceflow.methodology_template (code);
CREATE INDEX IF NOT EXISTS idx_methodology_template_category ON traceflow.methodology_template (category);
CREATE INDEX IF NOT EXISTS idx_methodology_template_planning_model ON traceflow.methodology_template (planning_model);

-- 2. TRIGGER DE PROTECCIÓN CONTRA DIVERGENCIA EN PLANTILLAS
CREATE OR REPLACE FUNCTION traceflow.fn_prevent_template_divergence()
RETURNS TRIGGER AS $$
BEGIN
    -- Si la versión o el código intentan mutar su content_hash, se rechaza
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

-- 3. TABLA traceflow.project_methodology_snapshot (SNAPSHOTS INMUTABLES POR PROYECTO)
CREATE TABLE IF NOT EXISTS traceflow.project_methodology_snapshot (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES traceflow.project(id) ON DELETE RESTRICT,
    template_id VARCHAR(100) NOT NULL REFERENCES traceflow.methodology_template(id) ON DELETE RESTRICT,
    snapshot_version INT NOT NULL DEFAULT 1 CHECK (snapshot_version > 0),
    project_code VARCHAR(30) NOT NULL,
    methodology_code VARCHAR(50) NOT NULL,
    planning_model VARCHAR(50) NOT NULL,
    parameters JSONB NOT NULL,
    plan_summary JSONB NOT NULL,
    phases_snapshot JSONB NOT NULL,
    cycles_snapshot JSONB,
    milestones_snapshot JSONB NOT NULL,
    deliverables_snapshot JSONB NOT NULL,
    suggested_ecs_snapshot JSONB NOT NULL,
    roles_snapshot JSONB NOT NULL,
    wbs_snapshot JSONB NOT NULL,
    scm_governance_snapshot JSONB NOT NULL,
    deterministic_hash VARCHAR(64) NOT NULL,
    created_by UUID REFERENCES traceflow.app_user(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    is_current BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT uq_project_snapshot_version UNIQUE (project_id, snapshot_version)
);

COMMENT ON TABLE traceflow.project_methodology_snapshot IS 'Instantáneas inmutables versionadas del plan metodológico instanciado para cada proyecto.';
COMMENT ON COLUMN traceflow.project_methodology_snapshot.deterministic_hash IS 'Firma criptográfica SHA-256 del plan determinista generado.';

CREATE INDEX IF NOT EXISTS idx_snapshot_project_version ON traceflow.project_methodology_snapshot (project_id, snapshot_version);
CREATE INDEX IF NOT EXISTS idx_snapshot_template ON traceflow.project_methodology_snapshot (template_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_project_current_snapshot
    ON traceflow.project_methodology_snapshot (project_id)
    WHERE is_current = TRUE;

-- 4. TRIGGER DE INMUTABILIDAD ESTRICTA SOBRE SNAPSHOTS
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

DROP TRIGGER IF EXISTS trg_project_methodology_snapshot_immutability ON traceflow.project_methodology_snapshot;
CREATE TRIGGER trg_project_methodology_snapshot_immutability
    BEFORE UPDATE OR DELETE ON traceflow.project_methodology_snapshot
    FOR EACH ROW
    EXECUTE FUNCTION traceflow.fn_project_methodology_snapshot_immutability();

-- 5. EXTENSIÓN DE traceflow.project_methodology PARA VINCULACIÓN CON TEMPLATE Y SNAPSHOT
ALTER TABLE traceflow.project_methodology
    ADD COLUMN IF NOT EXISTS active_template_id VARCHAR(100) REFERENCES traceflow.methodology_template(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS current_snapshot_id UUID REFERENCES traceflow.project_methodology_snapshot(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_project_methodology_active_template
    ON traceflow.project_methodology (active_template_id);
CREATE INDEX IF NOT EXISTS idx_project_methodology_current_snapshot
    ON traceflow.project_methodology (current_snapshot_id);

-- 6. PERMISOS DE MÍNIMO PRIVILEGIO PARA traceflow_app
GRANT SELECT, INSERT, UPDATE ON traceflow.methodology_template TO traceflow_app;
GRANT SELECT, INSERT, UPDATE ON traceflow.project_methodology_snapshot TO traceflow_app;

COMMIT;
