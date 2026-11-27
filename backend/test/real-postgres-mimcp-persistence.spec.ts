/**
 * ============================================================================
 * TRACEFLOW SCM — CERTIFICACIÓN FÍSICA EN POSTGRESQL 17 REAL (H02-B1.3)
 * Archivo: backend/test/real-postgres-mimcp-persistence.spec.ts
 * Base de datos exclusiva: traceflow_cert (127.0.0.1:5433)
 *
 * Cobertura de Certificación:
 *  1. Migración incremental 202611270001_mimcp_template_engine.sql y rollback.
 *  2. Estructura DDL, índices, checks, triggers y mínimo privilegio de traceflow_app.
 *  3. Idempotencia y sembrado de plantillas declarativas en PostgreSQL.
 *  4. Detección y rechazo estricto de divergencias de contenido para la misma versión.
 *  5. Independencia y convivencia entre versiones semánticas distintas.
 *  6. Persistencia transaccional de snapshots de proyecto, vinculación y auditoría SHA-256.
 *  7. Versionado incremental e inmutabilidad de snapshots históricos (append-only).
 *  8. Integridad referencial (project_id, template_id).
 *  9. Serialización de concurrencia (ausencia de versiones duplicadas ante carreras).
 * 10. Rollback transaccional íntegro ante fallos.
 * ============================================================================
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import pg from 'pg';
import dotenv from 'dotenv';
import { BadRequestException, NotFoundException } from '@nestjs/common';

import { resetAndMigrateRealPostgres } from './helpers/real-db-helper.js';
import { DatabaseService } from '../src/database/database.service.js';
import { MethodologyCatalogService } from '../src/modules/projects/mimcp/catalog/methodology-catalog.service.js';
import { ProjectPlanGeneratorService } from '../src/modules/projects/mimcp/generator/project-plan-generator.service.js';
import { MethodologyPersistenceRepository } from '../src/modules/projects/mimcp/persistence/methodology-persistence.repository.js';
import type { MethodologyTemplateContract } from '../src/modules/projects/mimcp/contracts/methodology-template.contract.js';

// Cargar variables de entorno de certificación si existen
const certEnvPath = path.resolve(process.cwd(), '.env.cert');
if (fs.existsSync(certEnvPath)) {
  dotenv.config({ path: certEnvPath, override: true });
}

describe(
  'MIMCP — Persistencia y Migraciones Versionadas en PostgreSQL 17 Real (H02-B1.3)',
  { timeout: 90000 },
  () => {
    let adminPool: pg.Pool;
    let appPool: pg.Pool;
    let appliedMigrations: string[];
    let dbService: DatabaseService;

    let catalogService: MethodologyCatalogService;
    let generatorService: ProjectPlanGeneratorService;
    let persistenceRepo: MethodologyPersistenceRepository;

    const migrationsDir = path.resolve(process.cwd(), '../supabase/migrations');

    beforeAll(async () => {
      // 1. Recrear y migrar traceflow_cert en PostgreSQL 17 (:5433) hasta MVP-H02-B1
      const setup = await resetAndMigrateRealPostgres({
        targetMigration: 'MVP-H02-B1',
        allowDestructiveReset: true,
      });

      adminPool = setup.adminPool;
      appPool = setup.appPool;
      appliedMigrations = setup.appliedMigrations;

      // 2. Instanciar DatabaseService apuntando a appPool (rol traceflow_app)
      dbService = new DatabaseService('postgres');
      (dbService as any).pool = appPool;
      (dbService as any).isConnected = true;

      catalogService = new MethodologyCatalogService();
      generatorService = new ProjectPlanGeneratorService(catalogService);
      persistenceRepo = new MethodologyPersistenceRepository(dbService);
    });

    afterAll(async () => {
      if (adminPool) await adminPool.end();
      if (appPool) await appPool.end();
    });

    // ========================================================================
    // 1. ESTRUCTURA DDL, ÍNDICES, CHECKS Y PERMISOS
    // ========================================================================
    describe('1. Estructura de Base de Datos y Permisos de Mínimo Privilegio', () => {
      it('debe haber aplicado la migración incremental 202611270001_mimcp_template_engine.sql', () => {
        expect(appliedMigrations).toContain('202611270001_mimcp_template_engine.sql');
      });

      it('debe existir la tabla traceflow.methodology_template con sus columnas e índices', async () => {
        const res = await appPool.query(`
          SELECT column_name, data_type, is_nullable
          FROM information_schema.columns
          WHERE table_schema = 'traceflow' AND table_name = 'methodology_template'
          ORDER BY ordinal_position;
        `);

        expect(res.rows.length).toBeGreaterThanOrEqual(16);
        const colNames = res.rows.map((r) => r.column_name);
        expect(colNames).toContain('id');
        expect(colNames).toContain('code');
        expect(colNames).toContain('version');
        expect(colNames).toContain('planning_model');
        expect(colNames).toContain('content_hash');
        expect(colNames).toContain('is_active');
      });

      it('debe existir la tabla traceflow.project_methodology_snapshot con sus columnas e índices', async () => {
        const res = await appPool.query(`
          SELECT column_name, data_type
          FROM information_schema.columns
          WHERE table_schema = 'traceflow' AND table_name = 'project_methodology_snapshot'
          ORDER BY ordinal_position;
        `);

        expect(res.rows.length).toBeGreaterThanOrEqual(18);
        const colNames = res.rows.map((r) => r.column_name);
        expect(colNames).toContain('id');
        expect(colNames).toContain('project_id');
        expect(colNames).toContain('template_id');
        expect(colNames).toContain('snapshot_version');
        expect(colNames).toContain('deterministic_hash');
        expect(colNames).toContain('is_current');
      });

      it('debe haber vinculado las columnas active_template_id y current_snapshot_id en traceflow.project_methodology', async () => {
        const res = await appPool.query(`
          SELECT column_name
          FROM information_schema.columns
          WHERE table_schema = 'traceflow' AND table_name = 'project_methodology'
            AND column_name IN ('active_template_id', 'current_snapshot_id');
        `);

        expect(res.rows).toHaveLength(2);
      });

      it('debe validar que traceflow_app tenga SELECT, INSERT, UPDATE pero NO DELETE en snapshots ni templates', async () => {
        const privRes = await adminPool.query(`
          SELECT table_name, privilege_type
          FROM information_schema.table_privileges
          WHERE grantee = 'traceflow_app'
            AND table_schema = 'traceflow'
            AND table_name IN ('methodology_template', 'project_methodology_snapshot')
          ORDER BY table_name, privilege_type;
        `);

        const privs = privRes.rows.map((r) => `${r.table_name}:${r.privilege_type}`);
        expect(privs).toContain('methodology_template:SELECT');
        expect(privs).toContain('methodology_template:INSERT');
        expect(privs).toContain('methodology_template:UPDATE');
        expect(privs).not.toContain('methodology_template:DELETE');

        expect(privs).toContain('project_methodology_snapshot:SELECT');
        expect(privs).toContain('project_methodology_snapshot:INSERT');
        expect(privs).toContain('project_methodology_snapshot:UPDATE');
        expect(privs).not.toContain('project_methodology_snapshot:DELETE');
      });
    });

    // ========================================================================
    // 2. CICLO DE ROLLBACK Y REAPLICACIÓN
    // ========================================================================
    describe('2. Ciclo de Rollback Controlado y Reaplicación Limpia (Idempotencia DDL)', () => {
      it('debe ejecutar el rollback de 202611270001 sin errores eliminando tablas y desvinculando columnas', async () => {
        const rollbackSql = fs.readFileSync(
          path.join(migrationsDir, '202611270001_mimcp_template_engine_rollback.sql'),
          'utf8',
        );

        await adminPool.query(rollbackSql);

        const checkTables = await adminPool.query(`
          SELECT table_name FROM information_schema.tables
          WHERE table_schema = 'traceflow'
            AND table_name IN ('methodology_template', 'project_methodology_snapshot');
        `);
        expect(checkTables.rows).toHaveLength(0);

        const checkCols = await adminPool.query(`
          SELECT column_name FROM information_schema.columns
          WHERE table_schema = 'traceflow' AND table_name = 'project_methodology'
            AND column_name IN ('active_template_id', 'current_snapshot_id');
        `);
        expect(checkCols.rows).toHaveLength(0);
      });

      it('debe reaplicar 202611270001_mimcp_template_engine.sql y restaurar el esquema al 100%', async () => {
        const forwardSql = fs.readFileSync(
          path.join(migrationsDir, '202611270001_mimcp_template_engine.sql'),
          'utf8',
        );

        await adminPool.query(forwardSql);

        const checkTables = await appPool.query(`
          SELECT table_name FROM information_schema.tables
          WHERE table_schema = 'traceflow'
            AND table_name IN ('methodology_template', 'project_methodology_snapshot');
        `);
        expect(checkTables.rows).toHaveLength(2);
      });
    });

    // ========================================================================
    // 3. PERSISTENCIA E IDEMPOTENCIA DEL CATÁLOGO DECLARATIVO
    // ========================================================================
    describe('3. Persistencia e Idempotencia de Plantillas Metodológicas', () => {
      it('debe sembrar las 5 plantillas prioritarias del catálogo en PostgreSQL', async () => {
        const allTemplates = catalogService.getAllTemplates();
        expect(allTemplates).toHaveLength(5);

        const res = await persistenceRepo.seedTemplates(allTemplates);
        expect(res.inserted).toBe(5);
        expect(res.skipped).toBe(0);

        const rows = await appPool.query('SELECT code, version, content_hash FROM traceflow.methodology_template;');
        expect(rows.rows).toHaveLength(5);
        const codes = rows.rows.map((r) => r.code);
        expect(codes).toContain('CASCADA');
        expect(codes).toContain('SCRUM');
        expect(codes).toContain('SCRUMBAN');
        expect(codes).toContain('DEVSECOPS');
        expect(codes).toContain('SDD');
      });

      it('debe ser estrictamente idempotente ante un segundo sembrado con idéntico contenido', async () => {
        const allTemplates = catalogService.getAllTemplates();
        const res = await persistenceRepo.seedTemplates(allTemplates);

        expect(res.inserted).toBe(0);
        expect(res.skipped).toBe(5);

        const count = await appPool.query('SELECT COUNT(*) AS total FROM traceflow.methodology_template;');
        expect(parseInt(count.rows[0].total, 10)).toBe(5);
      });

      it('debe recuperar plantillas por ID y por Código+Versión', async () => {
        const scrumTpl = await persistenceRepo.findTemplateById('tpl-scrum-standard-v1');
        expect(scrumTpl).not.toBeNull();
        expect(scrumTpl?.code).toBe('SCRUM');
        expect(scrumTpl?.planningModel).toBe('TIMEBOXED_SPRINTS');
        expect(scrumTpl?.rolesSpec.length).toBeGreaterThan(0);

        const waterfallTpl = await persistenceRepo.findTemplateByCodeAndVersion('CASCADA', '1.0.0');
        expect(waterfallTpl).not.toBeNull();
        expect(waterfallTpl?.code).toBe('CASCADA');
        expect(waterfallTpl?.category).toBe('TRADICIONAL');

        const allList = await persistenceRepo.listTemplates(true);
        expect(allList).toHaveLength(5);
      });
    });

    // ========================================================================
    // 4. DETECCIÓN Y RECHAZO DE DIVERGENCIAS (MUTACIÓN DE MISMA VERSIÓN)
    // ========================================================================
    describe('4. Prevención de Divergencia (Rechazo de Mutaciones con Mismo Código/Versión)', () => {
      it('debe rechazar mediante seedTemplates una plantilla con mismo código y versión pero contenido alterado', async () => {
        const realWaterfall = catalogService.getTemplateByCode('CASCADA')!;
        const tamperedWaterfall: MethodologyTemplateContract = {
          ...realWaterfall,
          description: 'Descripción alterada no autorizada para provocar divergencia de hash.',
        };

        await expect(persistenceRepo.seedTemplates([tamperedWaterfall])).rejects.toThrow(
          BadRequestException,
        );
      });

      it('debe rechazar mediante trigger de PostgreSQL un intento de UPDATE directo que mute content_hash', async () => {
        await expect(
          appPool.query(`
            UPDATE traceflow.methodology_template
            SET content_hash = 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff'
            WHERE code = 'CASCADA' AND version = '1.0.0';
          `),
        ).rejects.toThrow(/MIMCP_INTEGRITY_ERROR/);
      });
    });

    // ========================================================================
    // 5. INDEPENDENCIA ENTRE VERSIONES SEMÁNTICAS
    // ========================================================================
    describe('5. Independencia y Convivencia entre Versiones Semánticas Distintas', () => {
      it('debe permitir registrar una nueva versión legítima (ej. CASCADA v1.1.0) con contenido independiente', async () => {
        const realWaterfall = catalogService.getTemplateByCode('CASCADA')!;
        const v11Waterfall: MethodologyTemplateContract = {
          ...realWaterfall,
          id: 'tpl-waterfall-v1.1',
          version: '1.1.0',
          description: 'Cascada Clásica refinada v1.1.0 con compuertas extendidas.',
        };

        const res = await persistenceRepo.seedTemplates([v11Waterfall]);
        expect(res.inserted).toBe(1);

        // Ambas versiones deben coexistir de forma independiente
        const v10 = await persistenceRepo.findTemplateByCodeAndVersion('CASCADA', '1.0.0');
        const v11 = await persistenceRepo.findTemplateByCodeAndVersion('CASCADA', '1.1.0');

        expect(v10).not.toBeNull();
        expect(v11).not.toBeNull();
        expect(v10?.version).toBe('1.0.0');
        expect(v11?.version).toBe('1.1.0');
        expect(v10?.contentHash).not.toBe(v11?.contentHash);
      });
    });

    // ========================================================================
    // 6. PERSISTENCIA TRANSACCIONAL DE SNAPSHOTS Y AUDITORÍA
    // ========================================================================
    describe('6. Persistencia Transaccional de Snapshots e Integridad Referencial', () => {
      it('debe persistir el snapshot generado para un proyecto, vincularlo y emitir auditoría SHA-256', async () => {
        // Obtener proyecto PRJ-001 existente
        const prjRes = await appPool.query("SELECT id, code FROM traceflow.project WHERE code = 'PRJ-001';");
        const projectId = prjRes.rows[0].id;

        // Generar plan con Cascada
        const plan = generatorService.generatePlan({
          projectCode: 'PRJ-001',
          projectName: 'Pasarela de Pagos Core',
          templateCode: 'CASCADA',
          startDate: '2026-12-01',
          totalDurationDays: 120,
        });

        const snapshot = await persistenceRepo.saveProjectPlanSnapshot({
          projectId,
          plan,
          actorUserId: 'a0000001-0000-0000-0000-000000000001', // USR-001
          actorRole: 'PU-09',
          ipAddress: '127.0.0.1',
          userAgent: 'TraceFlow-Test/1.0',
        });

        expect(snapshot.id).toMatch(/^[0-9a-f-]{36}$/);
        expect(snapshot.projectId).toBe(projectId);
        expect(snapshot.snapshotVersion).toBe(1);
        expect(snapshot.isCurrent).toBe(true);
        expect(snapshot.deterministicHash).toBe(plan.metadata.deterministicHash);

        // Verificar vinculación en traceflow.project_methodology
        const methRes = await appPool.query(
          'SELECT active_template_id, current_snapshot_id FROM traceflow.project_methodology WHERE project_id = $1;',
          [projectId],
        );
        expect(methRes.rows[0].active_template_id).toBe(plan.metadata.templateId);
        expect(methRes.rows[0].current_snapshot_id).toBe(snapshot.id);

        // Verificar evento inmutable emitido en traceflow.audit_log
        const auditRes = await appPool.query(
          "SELECT event_code, operation, entity_name, entity_id, curr_log_hash FROM traceflow.audit_log WHERE event_code = 'MIMCP_SNAPSHOT_CREATED' AND entity_id = $1;",
          [snapshot.id],
        );
        expect(auditRes.rows).toHaveLength(1);
        expect(auditRes.rows[0].operation).toBe('CREATE_METHODOLOGY_SNAPSHOT');
        expect(auditRes.rows[0].curr_log_hash).toBeTruthy();
      });

      it('debe rechazar guardar snapshot si el projectId no existe', async () => {
        const fakeProjectId = 'ffffffff-0000-0000-0000-000000000000';
        const plan = generatorService.generatePlan({
          projectCode: 'PRJ-FAKE',
          templateCode: 'CASCADA',
          startDate: '2026-12-01',
        });

        await expect(
          persistenceRepo.saveProjectPlanSnapshot({
            projectId: fakeProjectId,
            plan,
          }),
        ).rejects.toThrow(NotFoundException);
      });

      it('debe rechazar guardar snapshot si la plantilla no está registrada en PostgreSQL', async () => {
        const prjRes = await appPool.query("SELECT id FROM traceflow.project WHERE code = 'PRJ-001';");
        const projectId = prjRes.rows[0].id;

        const fakePlan = generatorService.generatePlan({
          projectCode: 'PRJ-001',
          templateCode: 'CASCADA',
          startDate: '2026-12-01',
        });
        fakePlan.metadata.templateId = 'tpl-inexistente-v99';

        await expect(
          persistenceRepo.saveProjectPlanSnapshot({
            projectId,
            plan: fakePlan,
          }),
        ).rejects.toThrow(BadRequestException);
      });
    });

    // ========================================================================
    // 7. VERSIONADO E INMUTABILIDAD DE SNAPSHOTS
    // ========================================================================
    describe('7. Versionado e Inmutabilidad Estricta de Snapshots Históricos', () => {
      it('debe generar la versión 2 al aplicar una nueva metodología, retirando vigencia a la v1', async () => {
        const prjRes = await appPool.query("SELECT id FROM traceflow.project WHERE code = 'PRJ-001';");
        const projectId = prjRes.rows[0].id;

        // Generar plan nuevo con Scrum
        const planScrum = generatorService.generatePlan({
          projectCode: 'PRJ-001',
          projectName: 'Pasarela de Pagos Core (Transición a Scrum)',
          templateCode: 'SCRUM',
          startDate: '2026-12-01',
          sprintDurationWeeks: 2,
          totalCyclesEstimated: 4,
        });

        const snapshotV2 = await persistenceRepo.saveProjectPlanSnapshot({
          projectId,
          plan: planScrum,
          actorUserId: 'a0000001-0000-0000-0000-000000000001',
        });

        expect(snapshotV2.snapshotVersion).toBe(2);
        expect(snapshotV2.isCurrent).toBe(true);

        // Snapshot v1 debe haberse desactivado
        const snapshotV1 = await persistenceRepo.getSnapshotByVersion(projectId, 1);
        expect(snapshotV1).not.toBeNull();
        expect(snapshotV1?.isCurrent).toBe(false);
        expect(snapshotV1?.methodologyCode).toBe('CASCADA');

        // Historial completo
        const history = await persistenceRepo.getSnapshotHistory(projectId);
        expect(history).toHaveLength(2);
        expect(history[0].snapshotVersion).toBe(2);
        expect(history[1].snapshotVersion).toBe(1);

        // Snapshot activo actual
        const current = await persistenceRepo.getCurrentSnapshot(projectId);
        expect(current?.id).toBe(snapshotV2.id);
        expect(current?.snapshotVersion).toBe(2);
      });

      it('debe bloquear mediante trigger cualquier intento de UPDATE que altere datos de un snapshot', async () => {
        const prjRes = await appPool.query("SELECT id FROM traceflow.project WHERE code = 'PRJ-001';");
        const projectId = prjRes.rows[0].id;

        await expect(
          appPool.query(
            `UPDATE traceflow.project_methodology_snapshot
             SET deterministic_hash = 'tampered_hash_00000000000000000000000000000000'
             WHERE project_id = $1 AND snapshot_version = 1;`,
            [projectId],
          ),
        ).rejects.toThrow(/MIMCP_SNAPSHOT_IMMUTABLE/);
      });

      it('debe bloquear cualquier intento de DELETE sobre snapshots por permisos (traceflow_app) y por trigger de inmutabilidad (adminPool)', async () => {
        const prjRes = await appPool.query("SELECT id FROM traceflow.project WHERE code = 'PRJ-001';");
        const projectId = prjRes.rows[0].id;

        // 1. traceflow_app no tiene permisos de DELETE
        await expect(
          appPool.query(
            `DELETE FROM traceflow.project_methodology_snapshot WHERE project_id = $1 AND snapshot_version = 1;`,
            [projectId],
          ),
        ).rejects.toThrow(/permiso denegado|permission denied/i);

        // 2. adminPool (superuser) tiene permisos pero es bloqueado por el trigger de inmutabilidad
        await expect(
          adminPool.query(
            `DELETE FROM traceflow.project_methodology_snapshot WHERE project_id = $1 AND snapshot_version = 1;`,
            [projectId],
          ),
        ).rejects.toThrow(/MIMCP_SNAPSHOT_IMMUTABLE/);
      });
    });

    // ========================================================================
    // 8. AUSENCIA DE DUPLICADOS CONCURRENTES (SERIALIZACIÓN DE CARRERAS)
    // ========================================================================
    describe('8. Ausencia de Duplicados Concurrentes (Protección Transaccional)', () => {
      it('debe serializar dos solicitudes concurrentes para el mismo proyecto generando versiones v3 y v4 sin colisión', async () => {
        const prjRes = await appPool.query("SELECT id FROM traceflow.project WHERE code = 'PRJ-001';");
        const projectId = prjRes.rows[0].id;

        const planA = generatorService.generatePlan({
          projectCode: 'PRJ-001',
          templateCode: 'SCRUMBAN',
          startDate: '2026-12-01',
        });

        const planB = generatorService.generatePlan({
          projectCode: 'PRJ-001',
          templateCode: 'DEVSECOPS',
          startDate: '2026-12-01',
        });

        // Ejecutar dos guardados simultáneos en paralelo sobre el mismo proyecto
        const results = await Promise.all([
          persistenceRepo.saveProjectPlanSnapshot({ projectId, plan: planA }),
          persistenceRepo.saveProjectPlanSnapshot({ projectId, plan: planB }),
        ]);

        const versions = results.map((r) => r.snapshotVersion).sort((a, b) => a - b);
        expect(versions).toEqual([3, 4]);

        // Verificar que exactamente uno queda activo (is_current = true)
        const activeSnapshots = await appPool.query(
          'SELECT id, snapshot_version FROM traceflow.project_methodology_snapshot WHERE project_id = $1 AND is_current = TRUE;',
          [projectId],
        );
        expect(activeSnapshots.rows).toHaveLength(1);
        expect(activeSnapshots.rows[0].snapshot_version).toBe(4);
      });
    });

    // ========================================================================
    // 9. ROLLBACK TRANSACCIONAL ANTE FALLOS
    // ========================================================================
    describe('9. Rollback Transaccional Íntegro ante Fallos', () => {
      it('debe revertir completamente la transacción si ocurre un error a mitad de camino, sin dejar estados parciales', async () => {
        const prjRes = await appPool.query("SELECT id FROM traceflow.project WHERE code = 'PRJ-002';");
        const projectId = prjRes.rows[0].id;

        const countBefore = await appPool.query(
          'SELECT COUNT(*) AS total FROM traceflow.project_methodology_snapshot WHERE project_id = $1;',
          [projectId],
        );
        const totalBefore = parseInt(countBefore.rows[0].total, 10);

        const plan = generatorService.generatePlan({
          projectCode: 'PRJ-002',
          templateCode: 'SDD',
          startDate: '2026-12-01',
        });

        // Intentar guardar con un ID de actor inválido (violación de FK en audit_log)
        // para provocar fallo después del insert del snapshot
        try {
          await (persistenceRepo as any).databaseService.transaction(async (client: pg.PoolClient) => {
            await client.query(
              `INSERT INTO traceflow.project_methodology_snapshot (
                project_id, template_id, snapshot_version, project_code, methodology_code,
                planning_model, parameters, plan_summary, phases_snapshot, milestones_snapshot,
                deliverables_snapshot, suggested_ecs_snapshot, roles_snapshot, wbs_snapshot,
                scm_governance_snapshot, deterministic_hash, is_current
              ) VALUES (
                $1, $2, 999, 'PRJ-002', 'SDD', 'SPEC_CYCLE', '{}', '{}', '[]', '[]', '[]', '[]', '[]', '[]', '{}', 'test_hash', TRUE
              );`,
              [projectId, plan.metadata.templateId],
            );

            // Provocar fallo intencional
            throw new Error('FALLO_INTENCIONAL_DE_SIMULACION');
          });
        } catch (err: any) {
          expect(err.message).toBe('FALLO_INTENCIONAL_DE_SIMULACION');
        }

        // Comprobar que no quedó rastro del snapshot 999
        const countAfter = await appPool.query(
          'SELECT COUNT(*) AS total FROM traceflow.project_methodology_snapshot WHERE project_id = $1;',
          [projectId],
        );
        expect(parseInt(countAfter.rows[0].total, 10)).toBe(totalBefore);
      });
    });
  },
);
