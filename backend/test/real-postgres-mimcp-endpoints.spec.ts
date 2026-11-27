/**
 * ============================================================================
 * TRACEFLOW SCM — CERTIFICACIÓN FÍSICA EN POSTGRESQL 17 REAL (H02-B1.4)
 * Archivo: backend/test/real-postgres-mimcp-endpoints.spec.ts
 * Base de datos exclusiva: traceflow_cert (127.0.0.1:5433)
 *
 * Cobertura de Certificación B1.4:
 *  1. Catálogo de metodologías (MethodologiesController: listado, filtros, detalle, 404).
 *  2. Previsualización de planes (ProjectsController.previewMethodology: determinismo, 0 escrituras).
 *  3. Configuración y aplicación metodológica (PUT /projects/:id/methodology: snapshot v1, auditoría).
 *  4. Idempotencia estricta: reenvío idéntico no duplica snapshots ni versiones (wasIdempotent = true).
 *  5. Versionado secuencial: modificación genera snapshot versión 2 y retira vigencia a versión 1.
 *  6. Recuperación de historial y consulta por versión individual.
 *  7. Seguridad RBAC y SoD: rechazo a PU-01 (Stakeholder).
 *  8. Autorización efectiva PU-09: rechazo si can_create_projects = false.
 *  9. Aislamiento Multitenant: rechazo de acceso interinstitucional.
 * 10. Inmutabilidad de especificaciones en PostgreSQL (Migración 202611270002).
 * 11. Preservación de Gobernanza SCM: estado BORRADOR sin auto-activación prematura.
 * ============================================================================
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import pg from 'pg';
import dotenv from 'dotenv';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { resetAndMigrateRealPostgres } from './helpers/real-db-helper.js';
import { DatabaseService } from '../src/database/database.service.js';
import { ProjectsRepository } from '../src/modules/projects/projects.repository.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { OrganizationsRepository } from '../src/modules/organizations/organizations.repository.js';
import { ProjectPlanningRepository } from '../src/modules/projects/project-planning.repository.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { MethodologyCatalogService } from '../src/modules/projects/mimcp/catalog/methodology-catalog.service.js';
import { ProjectPlanGeneratorService } from '../src/modules/projects/mimcp/generator/project-plan-generator.service.js';
import { MethodologyPersistenceRepository } from '../src/modules/projects/mimcp/persistence/methodology-persistence.repository.js';
import { ProjectPlanningService } from '../src/modules/projects/project-planning.service.js';
import { ProjectsService } from '../src/modules/projects/projects.service.js';
import { ProjectsController } from '../src/modules/projects/projects.controller.js';
import { MethodologiesController } from '../src/modules/projects/mimcp/controllers/methodologies.controller.js';
import type { AuthenticatedUser } from '../src/common/types/index.js';

// Cargar variables de entorno de certificación
const certEnvPath = path.resolve(process.cwd(), '.env.cert');
if (fs.existsSync(certEnvPath)) {
  dotenv.config({ path: certEnvPath, override: true });
}

describe(
  'MIMCP — Endpoints y Seguridad en PostgreSQL 17 Real (H02-B1.4)',
  { timeout: 90000 },
  () => {
    let adminPool: pg.Pool;
    let appPool: pg.Pool;
    let appliedMigrations: string[];
    let dbService: DatabaseService;

    let projectsRepo: ProjectsRepository;
    let authRepo: AuthRepository;
    let orgRepo: OrganizationsRepository;
    let planningRepo: ProjectPlanningRepository;
    let auditService: AuditService;
    let catalogService: MethodologyCatalogService;
    let generatorService: ProjectPlanGeneratorService;
    let persistenceRepo: MethodologyPersistenceRepository;
    let planningService: ProjectPlanningService;
    let projectsService: ProjectsService;
    let projectsController: ProjectsController;
    let methodologiesController: MethodologiesController;

    // Identificadores y usuarios de prueba
    const orgExodoId = 'c0000001-0000-0000-0000-000000000001';
    const orgIncaId = 'c0000002-0000-0000-0000-000000000002';
    const testProjectId = 'b1000001-0000-0000-0000-000000000099';
    const testProjectCode = 'PRJ-MIMCP-99';

    // Usuario PU-09 formalmente autorizado para crear/inicializar en ORG-EXODO
    const userPu09Authorized: AuthenticatedUser = {
      id: 'a0000001-0000-0000-0000-000000000006',
      code: 'USR-006',
      username: 'jefeproyecto',
      fullName: 'Jefe de Proyecto Autorizado',
      email: 'jefeproyecto@exodo.pe',
      organization: 'ÉXODO S.A.C.',
      position: 'Jefe de Proyecto SCM',
      activeRoleId: 'PU-09',
      allowedRoleIds: ['PU-09', 'PU-02'],
      assignedProjectIds: [testProjectId, testProjectCode],
      canCreateProjects: true,
    };

    // Usuario PU-09 con autorización REVOCADA (can_create_projects = false)
    const userPu09Revoked: AuthenticatedUser = {
      id: 'a0000001-0000-0000-0000-000000000010',
      code: 'USR-010',
      username: 'jeferevocado',
      fullName: 'Jefe de Proyecto Revocado',
      email: 'jeferevocado@exodo.pe',
      organization: 'ÉXODO S.A.C.',
      position: 'Jefe de Proyecto Inactivo',
      activeRoleId: 'PU-09',
      allowedRoleIds: ['PU-09'],
      assignedProjectIds: [testProjectId, testProjectCode],
      canCreateProjects: false,
    };

    // Usuario PU-09 perteneciente a otra organización (ORG-INCA)
    const userPu09ForeignOrg: AuthenticatedUser = {
      id: 'a0000001-0000-0000-0000-000000000099',
      code: 'USR-099',
      username: 'jefeinca',
      fullName: 'Jefe de Proyecto Inca',
      email: 'jefe@inca.pe',
      organization: 'INCA TECH',
      position: 'Jefe de Proyecto Externo',
      activeRoleId: 'PU-09',
      allowedRoleIds: ['PU-09'],
      assignedProjectIds: [],
      canCreateProjects: true,
    };

    // Usuario PU-01 (Stakeholder / Cliente, sin permisos de configuración)
    const userPu01Stakeholder: AuthenticatedUser = {
      id: 'a0000001-0000-0000-0000-000000000004',
      code: 'USR-004',
      username: 'rloyola',
      fullName: 'Renzo Loyola Stakeholder',
      email: 'rloyola@exodo.pe',
      organization: 'ÉXODO S.A.C.',
      position: 'Stakeholder',
      activeRoleId: 'PU-01',
      allowedRoleIds: ['PU-01'],
      assignedProjectIds: [testProjectId, testProjectCode],
      canCreateProjects: false,
    };

    beforeAll(async () => {
      // 1. Recrear y migrar traceflow_cert en PostgreSQL 17 (:5433) hasta MVP-H02-B1
      const setup = await resetAndMigrateRealPostgres({
        targetMigration: 'MVP-H02-B1',
        allowDestructiveReset: true,
      });

      adminPool = setup.adminPool;
      appPool = setup.appPool;
      appliedMigrations = setup.appliedMigrations;

      // 2. Instanciar DatabaseService con pool de mínimo privilegio (traceflow_app)
      dbService = new DatabaseService('postgres');
      (dbService as any).pool = appPool;
      (dbService as any).isConnected = true;

      // 3. Inicializar repositorios y servicios
      projectsRepo = new ProjectsRepository(dbService);
      authRepo = new AuthRepository(dbService);
      orgRepo = new OrganizationsRepository(dbService, authRepo);
      planningRepo = new ProjectPlanningRepository(dbService);
      auditService = new AuditService(dbService);
      catalogService = new MethodologyCatalogService();
      generatorService = new ProjectPlanGeneratorService(catalogService);
      persistenceRepo = new MethodologyPersistenceRepository(dbService);

      planningService = new ProjectPlanningService(
        dbService,
        projectsRepo,
        orgRepo,
        authRepo,
        planningRepo,
        auditService,
        catalogService,
        generatorService,
        persistenceRepo
      );
      projectsService = new ProjectsService(
        dbService,
        projectsRepo,
        orgRepo,
        auditService,
        authRepo
      );

      // 4. Instanciar controladores
      projectsController = new ProjectsController(projectsService, planningService);
      methodologiesController = new MethodologiesController(catalogService, persistenceRepo);

      // 5. Sembrar las 5 plantillas declarativas en PostgreSQL
      await persistenceRepo.seedTemplates(catalogService.getAllTemplates());

      // 6. Preparar datos de prueba en la base de datos física
      // Crear segunda organización para pruebas multitenant
      await adminPool.query(`
        INSERT INTO traceflow.organization (id, code, name, slug, status, created_at, updated_at)
        VALUES ('${orgIncaId}', 'ORG-INCA', 'INCA TECNOLOGÍAS S.A.C.', 'inca-tech', 'ACTIVE', NOW(), NOW())
        ON CONFLICT (id) DO NOTHING;
      `);

      // Asegurar usuarios en traceflow.app_user
      await adminPool.query(`
        INSERT INTO traceflow.app_user (
          id, code, username, email, password_hash, full_name, status, can_create_projects, created_at, updated_at
        ) VALUES
          ('${userPu09Authorized.id}', '${userPu09Authorized.code}', '${userPu09Authorized.username}', '${userPu09Authorized.email}', 'hash_test', '${userPu09Authorized.fullName}', 'ACTIVE', TRUE, NOW(), NOW()),
          ('${userPu09Revoked.id}', '${userPu09Revoked.code}', '${userPu09Revoked.username}', '${userPu09Revoked.email}', 'hash_test', '${userPu09Revoked.fullName}', 'ACTIVE', FALSE, NOW(), NOW()),
          ('${userPu09ForeignOrg.id}', '${userPu09ForeignOrg.code}', '${userPu09ForeignOrg.username}', '${userPu09ForeignOrg.email}', 'hash_test', '${userPu09ForeignOrg.fullName}', 'ACTIVE', TRUE, NOW(), NOW())
        ON CONFLICT (id) DO UPDATE SET
          can_create_projects = EXCLUDED.can_create_projects,
          status = EXCLUDED.status;
      `);

      // Vincular membresías de organización
      await adminPool.query(`
        INSERT INTO traceflow.organization_member (id, organization_id, user_id, role_in_org, status)
        VALUES
          (gen_random_uuid(), '${orgExodoId}', '${userPu09Authorized.id}', 'MEMBER', 'ACTIVE'),
          (gen_random_uuid(), '${orgExodoId}', '${userPu09Revoked.id}', 'MEMBER', 'ACTIVE'),
          (gen_random_uuid(), '${orgIncaId}', '${userPu09ForeignOrg.id}', 'MEMBER', 'ACTIVE')
        ON CONFLICT (organization_id, user_id) DO UPDATE SET status = 'ACTIVE';
      `);

      // Asignar rol canónico PU-09
      await adminPool.query(`
        INSERT INTO traceflow.user_role_assignment (user_id, role_id, is_primary)
        VALUES
          ('${userPu09Authorized.id}', 9, TRUE),
          ('${userPu09Revoked.id}', 9, TRUE),
          ('${userPu09ForeignOrg.id}', 9, TRUE)
        ON CONFLICT (user_id, role_id) DO NOTHING;
      `);

      // Crear proyecto de prueba en ORG-EXODO en estado BORRADOR
      await adminPool.query(`
        INSERT INTO traceflow.project (
          id, code, name, description, client_name, organization_id, status, created_by, manager_id, project_key, created_at, updated_at
        ) VALUES (
          '${testProjectId}', '${testProjectCode}', 'Proyecto Certificación MIMCP B1.4',
          'Proyecto específico para verificar endpoints y seguridad MIMCP', 'Cliente Éxodo',
          '${orgExodoId}', 'BORRADOR', '${userPu09Authorized.id}', '${userPu09Authorized.id}', 'PMIMCP', NOW(), NOW()
        ) ON CONFLICT (id) DO NOTHING;
      `);

      // Crear asistente en traceflow.project_setup
      await adminPool.query(`
        INSERT INTO traceflow.project_setup (
          id, project_id, wizard_step, wizard_completed, identity_completed, team_completed, methodology_completed, github_completed, validation_completed, draft_payload, last_saved_by, created_at, updated_at
        ) VALUES (
          gen_random_uuid(), '${testProjectId}', 3, FALSE, TRUE, TRUE, FALSE, FALSE, FALSE, '{}', '${userPu09Authorized.id}', NOW(), NOW()
        ) ON CONFLICT (project_id) DO NOTHING;
      `);
    });

    afterAll(async () => {
      if (adminPool) await adminPool.end();
      if (appPool) await appPool.end();
    });

    // ========================================================================
    // BLOQUE 1: CATÁLOGO DE METODOLOGÍAS (MethodologiesController)
    // ========================================================================
    describe('1. Catálogo Metodológico REST (GET /api/v1/methodologies)', () => {
      it('TDD-B1.4-01: debe listar la totalidad de 5 plantillas prioritarias del catálogo activo', async () => {
        const response = await methodologiesController.listMethodologies();
        expect(response.total).toBe(5);
        expect(response.data).toHaveLength(5);

        const codes = response.data.map((t: any) => t.code);
        expect(codes).toContain('CASCADA');
        expect(codes).toContain('SCRUM');
        expect(codes).toContain('SCRUMBAN');
        expect(codes).toContain('DEVSECOPS');
        expect(codes).toContain('SDD');
      });

      it('TDD-B1.4-02: debe filtrar plantillas por categoría metodológica (AGILE y HIBRIDA)', async () => {
        const responseAgile = await methodologiesController.listMethodologies('AGILE');
        expect(responseAgile.total).toBe(1);
        expect(responseAgile.data[0].code).toBe('SCRUM');

        const responseHibrida = await methodologiesController.listMethodologies('HIBRIDA');
        expect(responseHibrida.total).toBe(1);
        expect(responseHibrida.data[0].code).toBe('SCRUMBAN');
      });

      it('TDD-B1.4-03: debe recuperar una plantilla por código nemotécnico (SCRUM)', async () => {
        const response = await methodologiesController.getMethodology('SCRUM');
        expect(response.data).toBeDefined();
        expect(response.data.code).toBe('SCRUM');
        expect(response.data.planningModel).toBe('TIMEBOXED_SPRINTS');
      });

      it('TDD-B1.4-04: debe recuperar una plantilla por ID canónico (tpl-waterfall-v1)', async () => {
        const response = await methodologiesController.getMethodology('tpl-waterfall-v1');
        expect(response.data).toBeDefined();
        expect(response.data.code).toBe('CASCADA');
        expect(response.data.category).toBe('TRADICIONAL');
      });

      it('TDD-B1.4-05: debe arrojar 404 NotFoundException si la plantilla no existe', async () => {
        await expect(
          methodologiesController.getMethodology('NON_EXISTENT_TEMPLATE_99')
        ).rejects.toThrow(NotFoundException);
      });
    });

    // ========================================================================
    // BLOQUE 2: PREVISUALIZACIÓN DETERMINISTA (POST /projects/:id/methodology/preview)
    // ========================================================================
    describe('2. Previsualización Pura sin Efectos Secundarios (0 Escrituras en BD)', () => {
      it('TDD-B1.4-06: PU-09 debe previsualizar un plan SCRUM completo con hash determinista', async () => {
        const res = await projectsController.previewMethodology(
          testProjectCode,
          {
            templateCode: 'SCRUM',
            startDate: '2026-12-01',
            sprintDurationWeeks: 2,
            totalCyclesEstimated: 4,
          },
          userPu09Authorized
        );

        expect(res.message).toContain('0 escrituras en BD');
        const plan = res.data;
        expect(plan.metadata.projectCode).toBe(testProjectCode);
        expect(plan.metadata.templateCode).toBe('SCRUM');
        expect(plan.metadata.planningModel).toBe('TIMEBOXED_SPRINTS');
        expect(plan.metadata.deterministicHash).toMatch(/^[0-9a-f]{64}$/);
        expect(plan.phases.length).toBeGreaterThan(0);
        expect(plan.cycles).toBeDefined();
        expect(plan.cycles?.length).toBe(4);
        expect(plan.milestones.length).toBeGreaterThan(0);
        expect(plan.deliverables.length).toBeGreaterThan(0);
        expect(plan.wbs.length).toBeGreaterThan(0);
        expect(plan.scmGovernance.branchingStrategy).toBe('GITHUB_FLOW');
      });

      it('TDD-B1.4-07: debe verificar que la previsualización no produjo ninguna inserción en base de datos', async () => {
        const snapshotCount = await appPool.query(
          'SELECT COUNT(*) AS total FROM traceflow.project_methodology_snapshot WHERE project_id = $1;',
          [testProjectId]
        );
        expect(parseInt(snapshotCount.rows[0].total, 10)).toBe(0);

        const methCount = await appPool.query(
          'SELECT COUNT(*) AS total FROM traceflow.project_methodology WHERE project_id = $1;',
          [testProjectId]
        );
        expect(parseInt(methCount.rows[0].total, 10)).toBe(0);
      });

      it('TDD-B1.4-08: debe rechazar previsualización sin plantilla especificada con 400 BadRequestException', async () => {
        await expect(
          projectsController.previewMethodology(
            testProjectCode,
            { startDate: '2026-12-01' },
            userPu09Authorized
          )
        ).rejects.toThrow(BadRequestException);
      });
    });

    // ========================================================================
    // BLOQUE 3: APLICACIÓN E IDEMPOTENCIA (PUT /projects/:id/methodology)
    // ========================================================================
    describe('3. Aplicación Transaccional e Idempotencia Estricta', () => {
      let firstSnapshotId: string;
      let firstHash: string;

      it('TDD-B1.4-09: PU-09 debe aplicar metodología SCRUM generando snapshot versión 1 inmutable', async () => {
        const res = await projectsController.configureMethodology(
          testProjectCode,
          {
            templateCode: 'SCRUM',
            startDate: '2026-12-01',
            sprintDurationWeeks: 2,
            totalCyclesEstimated: 4,
          },
          userPu09Authorized
        );

        expect(res.message).toContain('Metodología de proyecto configurada exitosamente');
        expect(res.data.wasIdempotent).toBe(false);
        expect(res.data.snapshot).toBeDefined();
        expect(res.data.snapshot.snapshotVersion).toBe(1);
        expect(res.data.snapshot.isCurrent).toBe(true);

        firstSnapshotId = res.data.snapshot.id;
        firstHash = res.data.snapshot.deterministicHash;

        // Comprobar persistencia física en traceflow.project_methodology
        const methRes = await appPool.query(
          'SELECT active_template_id, current_snapshot_id, methodology_type FROM traceflow.project_methodology WHERE project_id = $1;',
          [testProjectId]
        );
        expect(methRes.rows.length).toBe(1);
        expect(methRes.rows[0].active_template_id).toBe('tpl-scrum-standard-v1');
        expect(methRes.rows[0].current_snapshot_id).toBe(firstSnapshotId);
        expect(methRes.rows[0].methodology_type).toBe('SCRUM');

        // Comprobar actualización en traceflow.project_setup
        const setupRes = await appPool.query(
          'SELECT methodology_completed FROM traceflow.project_setup WHERE project_id = $1;',
          [testProjectId]
        );
        expect(setupRes.rows[0].methodology_completed).toBe(true);

        // Comprobar emisión de auditoría inmutable
        const auditRes = await appPool.query(
          "SELECT event_code, entity_id FROM traceflow.audit_log WHERE event_code = 'MIMCP_SNAPSHOT_CREATED' AND project_id = $1;",
          [testProjectId]
        );
        expect(auditRes.rows.length).toBeGreaterThanOrEqual(1);
      });

      it('TDD-B1.4-10: solicitud idéntica sucesiva debe ser IDEMPOTENTE (wasIdempotent = true, 0 versiones adicionales)', async () => {
        const res = await projectsController.configureMethodology(
          testProjectCode,
          {
            templateCode: 'SCRUM',
            startDate: '2026-12-01',
            sprintDurationWeeks: 2,
            totalCyclesEstimated: 4,
          },
          userPu09Authorized
        );

        expect(res.message).toContain('idempotente');
        expect(res.data.wasIdempotent).toBe(true);
        expect(res.data.snapshot.id).toBe(firstSnapshotId);
        expect(res.data.snapshot.snapshotVersion).toBe(1);

        // Verificar físicamente en BD que solo existe 1 snapshot
        const countRes = await appPool.query(
          'SELECT COUNT(*) AS total FROM traceflow.project_methodology_snapshot WHERE project_id = $1;',
          [testProjectId]
        );
        expect(parseInt(countRes.rows[0].total, 10)).toBe(1);
      });

      it('TDD-B1.4-11: modificación de parámetros debe generar snapshot versión 2 y desactivar versión 1', async () => {
        const res = await projectsController.configureMethodology(
          testProjectCode,
          {
            templateCode: 'SCRUM',
            startDate: '2026-12-01',
            sprintDurationWeeks: 3, // Cambio de duración de sprint
            totalCyclesEstimated: 4,
          },
          userPu09Authorized
        );

        expect(res.data.wasIdempotent).toBe(false);
        expect(res.data.snapshot.snapshotVersion).toBe(2);
        expect(res.data.snapshot.isCurrent).toBe(true);
        expect(res.data.snapshot.id).not.toBe(firstSnapshotId);

        // Verificar estado de versión 1 en PostgreSQL: is_current = false
        const v1Res = await appPool.query(
          'SELECT is_current FROM traceflow.project_methodology_snapshot WHERE id = $1;',
          [firstSnapshotId]
        );
        expect(v1Res.rows[0].is_current).toBe(false);

        // Total de snapshots en BD debe ser 2
        const countRes = await appPool.query(
          'SELECT COUNT(*) AS total FROM traceflow.project_methodology_snapshot WHERE project_id = $1;',
          [testProjectId]
        );
        expect(parseInt(countRes.rows[0].total, 10)).toBe(2);
      });
    });

    // ========================================================================
    // BLOQUE 4: CONSULTA Y RECUPERACIÓN DE HISTORIAL
    // ========================================================================
    describe('4. Consulta y Recuperación de Historial Metodológico', () => {
      it('TDD-B1.4-12: GET /projects/:id/methodology debe retornar configuración actual y snapshot activo (v2)', async () => {
        const res = await projectsController.getMethodology(testProjectCode, userPu09Authorized);
        expect(res.data).toBeDefined();
        expect(res.data.methodology_type).toBe('SCRUM');
        expect(res.data.snapshot).toBeDefined();
        expect(res.data.snapshot.snapshotVersion).toBe(2);
        expect(res.data.snapshot.isCurrent).toBe(true);
      });

      it('TDD-B1.4-13: GET /projects/:id/methodology/history debe listar snapshots ordenados descendentemente (v2, v1)', async () => {
        const res = await projectsController.getMethodologyHistory(testProjectCode, userPu09Authorized);
        expect(res.total).toBe(2);
        expect(res.data[0].snapshotVersion).toBe(2);
        expect(res.data[1].snapshotVersion).toBe(1);
      });

      it('TDD-B1.4-14: GET /projects/:id/methodology/snapshots/1 debe recuperar el snapshot versión 1 inmutable', async () => {
        const res = await projectsController.getMethodologySnapshot(testProjectCode, '1', userPu09Authorized);
        expect(res.data).toBeDefined();
        expect(res.data.snapshotVersion).toBe(1);
        expect(res.data.isCurrent).toBe(false);
      });

      it('TDD-B1.4-15: GET /projects/:id/methodology/snapshots/99 debe arrojar 404 NotFoundException', async () => {
        await expect(
          projectsController.getMethodologySnapshot(testProjectCode, '99', userPu09Authorized)
        ).rejects.toThrow(NotFoundException);
      });
    });

    // ========================================================================
    // BLOQUE 5: SEGURIDAD RBAC, SOD, PU-09 Y AISLAMIENTO MULTITENANT
    // ========================================================================
    describe('5. Seguridad RBAC, Autorización PU-09 y Aislamiento Multitenant', () => {
      it('TDD-B1.4-16: usuario con rol PU-01 (Stakeholder) debe ser rechazado con 403 Forbidden', async () => {
        await expect(
          projectsController.configureMethodology(
            testProjectCode,
            { templateCode: 'SCRUM', startDate: '2026-12-01' },
            userPu01Stakeholder
          )
        ).rejects.toThrow(ForbiddenException);

        await expect(
          projectsController.previewMethodology(
            testProjectCode,
            { templateCode: 'SCRUM', startDate: '2026-12-01' },
            userPu01Stakeholder
          )
        ).rejects.toThrow(ForbiddenException);
      });

      it('TDD-B1.4-17: usuario PU-09 con autorización revocada (can_create_projects = false) debe ser rechazado con 403 Forbidden', async () => {
        await expect(
          projectsController.configureMethodology(
            testProjectCode,
            { templateCode: 'SCRUM', startDate: '2026-12-01' },
            userPu09Revoked
          )
        ).rejects.toThrow(ForbiddenException);

        await expect(
          projectsController.previewMethodology(
            testProjectCode,
            { templateCode: 'SCRUM', startDate: '2026-12-01' },
            userPu09Revoked
          )
        ).rejects.toThrow(ForbiddenException);
      });

      it('TDD-B1.4-18: usuario PU-09 de Organización B intentando configurar proyecto de Organización A debe ser rechazado con 403 Forbidden (multitenant)', async () => {
        await expect(
          projectsController.configureMethodology(
            testProjectCode,
            { templateCode: 'SCRUM', startDate: '2026-12-01' },
            userPu09ForeignOrg
          )
        ).rejects.toThrow(ForbiddenException);

        await expect(
          projectsController.previewMethodology(
            testProjectCode,
            { templateCode: 'SCRUM', startDate: '2026-12-01' },
            userPu09ForeignOrg
          )
        ).rejects.toThrow(ForbiddenException);
      });

      it('TDD-B1.4-19: operación sobre proyecto inexistente debe arrojar 404 NotFoundException', async () => {
        await expect(
          projectsController.configureMethodology(
            'PRJ-NONEXISTENT-999',
            { templateCode: 'SCRUM', startDate: '2026-12-01' },
            userPu09Authorized
          )
        ).rejects.toThrow(NotFoundException);
      });
    });

    // ========================================================================
    // BLOQUE 6: INMUTABILIDAD ESTRICTA DE CONTENIDO (MIGRACIÓN 202611270002)
    // ========================================================================
    describe('6. Inmutabilidad de Especificaciones en PostgreSQL (Migración 202611270002)', () => {
      it('TDD-B1.4-20: intento de mutar columnas de especificación (roles_spec, phases_spec) debe ser abortado por trigger', async () => {
        await expect(
          adminPool.query(`
            UPDATE traceflow.methodology_template
            SET name = 'Scrum Hackeado'
            WHERE code = 'SCRUM' AND version = '1.0.0';
          `)
        ).rejects.toThrow(/MIMCP_INTEGRITY_ERROR/);

        await expect(
          adminPool.query(`
            UPDATE traceflow.methodology_template
            SET roles_spec = '[]'::jsonb
            WHERE code = 'SCRUM' AND version = '1.0.0';
          `)
        ).rejects.toThrow(/MIMCP_INTEGRITY_ERROR/);
      });

      it('TDD-B1.4-21: intento de DELETE físico sobre methodology_template debe ser abortado por trigger', async () => {
        await expect(
          adminPool.query("DELETE FROM traceflow.methodology_template WHERE code = 'SCRUM';")
        ).rejects.toThrow(/MIMCP_INTEGRITY_ERROR/);
      });

      it('TDD-B1.4-22: actualización de estado operacional (is_active = FALSE) debe ser permitida por el trigger', async () => {
        const updateRes = await adminPool.query(`
          UPDATE traceflow.methodology_template
          SET is_active = FALSE
          WHERE code = 'SDD' AND version = '1.0.0'
          RETURNING is_active;
        `);
        expect(updateRes.rows[0].is_active).toBe(false);

        // Restaurar a activo
        await adminPool.query(`
          UPDATE traceflow.methodology_template
          SET is_active = TRUE
          WHERE code = 'SDD' AND version = '1.0.0';
        `);
      });
    });

    // ========================================================================
    // BLOQUE 7: PRESERVACIÓN DE GOBERNANZA SCM
    // ========================================================================
    describe('7. Gobernanza SCM y Preservación de Estado de Proyecto', () => {
      it('TDD-B1.4-23: el estado del proyecto debe permanecer estrictamente en BORRADOR sin auto-activación', async () => {
        const prjRes = await appPool.query(
          'SELECT status FROM traceflow.project WHERE id = $1;',
          [testProjectId]
        );
        expect(prjRes.rows[0].status).toBe('BORRADOR');
      });

      it('TDD-B1.4-24: la inicialización metodológica no debe crear entregables auto-aprobados ni mutar inventario oficial', async () => {
        const delivRes = await appPool.query(
          'SELECT COUNT(*) AS total FROM traceflow.project_deliverable WHERE project_id = $1;',
          [testProjectId]
        );
        // Los entregables generados residen en el snapshot inmutable; no se aprueban automáticamente en tablas operativas
        expect(parseInt(delivRes.rows[0].total, 10)).toBe(0);
      });
    });
  }
);
