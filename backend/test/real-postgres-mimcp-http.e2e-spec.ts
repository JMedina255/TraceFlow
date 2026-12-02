/**
 * ============================================================================
 * TRACEFLOW SCM — CERTIFICACIÓN INTEGRAL E2E HTTP EN POSTGRESQL 17 REAL (H02-B1.5)
 * Archivo: backend/test/real-postgres-mimcp-http.e2e-spec.ts
 * Base de datos exclusiva: traceflow_cert (127.0.0.1:5433)
 *
 * Cobertura de Certificación Integral B1.5:
 *  1. Autenticación real HTTP con cookies HttpOnly opacas (Argon2id, ADR-006).
 *  2. Certificación completa de los 7 endpoints REST MIMCP vía supertest:
 *     - GET  /api/v1/methodologies (catálogo completo y filtros de categoría).
 *     - GET  /api/v1/methodologies/:idOrCode (resolución por ID, código y 404).
 *     - POST /api/v1/projects/:id/methodology/preview (determinismo y 0 escrituras).
 *     - PUT  /api/v1/projects/:id/methodology (aplicación, snapshots y versionado).
 *     - GET  /api/v1/projects/:id/methodology (consulta activa con snapshot).
 *     - GET  /api/v1/projects/:id/methodology/history (historial ordenado de versiones).
 *     - GET  /api/v1/projects/:id/methodology/snapshots/:version (recuperación por versión y 404).
 *  3. Idempotencia concurrente segura: Promise.all simultáneo no duplica versiones ni snapshots.
 *  4. Inmutabilidad y separación estricta: propuestas de snapshot no auto-activan proyectos
 *     (status permanece BORRADOR) ni auto-aprueban entregables.
 *  5. Matriz de Seguridad, RBAC, SoD y Multitenant:
 *     - 401 Unauthorized sin credenciales/sesión.
 *     - 403 Forbidden para rol no autorizado PU-01 (Stakeholder).
 *     - 403 Forbidden para PU-09 con can_create_projects = false.
 *     - 403 Forbidden para PU-09 de organización ajena (aislamiento multitenant).
 *  6. Plantilla o proyecto inexistente (404) y sustitución versionada entre plantillas válidas.
 * ============================================================================
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { hash } from '@node-rs/argon2';
import { ArgumentsHost, HttpException, INestApplication, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { certMigrationSql, resetAndMigrateRealPostgres } from './helpers/real-db-helper.js';
import { AppModule } from '../src/app.module.js';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter.js';
import { MethodologyCatalogService } from '../src/modules/projects/mimcp/catalog/methodology-catalog.service.js';
import { MethodologyPersistenceRepository } from '../src/modules/projects/mimcp/persistence/methodology-persistence.repository.js';
import { DatabaseService } from '../src/database/database.service.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { buildSchedule, originalActivities, calendarDay } from '../src/modules/projects/planning/shared/schedule.js';
import type { ProposedActivity } from '../src/modules/projects/planning/shared/schedule.js';

class SanitizedHttpExceptionFilter extends HttpExceptionFilter {
  override catch(exception: unknown, host: ArgumentsHost) {
    if (exception instanceof Error && (!(exception instanceof HttpException) || exception.getStatus() >= 500)) {
      const code = (exception as { code?: unknown }).code;
      const sqlState = typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? code : undefined;
      const frames = [...(exception.stack ?? '').matchAll(/[/\\]([\w.-]+\.ts:\d+:\d+)\)?$/gm)]
        .slice(0, 4)
        .map((frame) => frame[1]);
      const name = exception instanceof TypeError ? 'TypeError' : exception instanceof RangeError ? 'RangeError' : 'Error';
      console.error('[HTTP CERT 500]', { name, sqlState, frames });
    }
    super.catch(exception, host);
  }
}

describe.skipIf(process.env.RUN_REAL_POSTGRES_CERT !== 'true')(
  'TraceFlow SCM — MIMCP Certificación Integral HTTP en PostgreSQL 17 Real (H02-B1.5)',
  { timeout: 90000 },
  () => {
    let app: INestApplication;
    let adminPool: pg.Pool;
    let appPool: pg.Pool;

    // Tokens y cookies de sesión para diferentes perfiles
    let pu09AuthCookie: string;
    let pu09RevokedCookie: string;
    let pu09ForeignCookie: string;
    let pu01StakeholderCookie: string;

    // Identificadores fijos de prueba
    const orgExodoId = 'c0000001-0000-0000-0000-000000000001';
    const orgIncaId = 'c0000002-0000-0000-0000-000000000002';
    const testProjectId = 'b1000001-0000-0000-0000-000000000099';
    const testProjectCode = 'PRJ-MIMCP-99';
    const concurrentProjectId = 'b1000001-0000-0000-0000-000000000098';

    const userPu09Authorized = {
      id: 'a0000001-0000-0000-0000-000000000006',
      code: 'USR-006',
      username: 'jefeproyecto',
      fullName: 'Jefe de Proyecto Autorizado',
      email: 'jefeproyecto@exodo.pe',
      roleId: 9, // PU-09
      canCreateProjects: true,
    };

    const userPu09Revoked = {
      id: 'a0000001-0000-0000-0000-000000000010',
      code: 'USR-010',
      username: 'jeferevocado',
      fullName: 'Jefe de Proyecto Revocado',
      email: 'jeferevocado@exodo.pe',
      roleId: 9, // PU-09
      canCreateProjects: true, // Se revoca después de iniciar sesión.
    };

    const userPu09ForeignOrg = {
      id: 'a0000001-0000-0000-0000-000000000099',
      code: 'USR-099',
      username: 'jefeinca',
      fullName: 'Jefe de Proyecto Inca',
      email: 'jefe@inca.pe',
      roleId: 9, // PU-09
      canCreateProjects: true,
    };

    const userPu01Stakeholder = {
      id: 'a0000001-0000-0000-0000-000000000004',
      code: 'USR-004',
      username: 'rloyola',
      fullName: 'Renzo Loyola Stakeholder',
      email: 'rloyola@exodo.pe',
      roleId: 1, // PU-01
      canCreateProjects: false,
    };

    const testPassword = 'TraceFlow2026!';

    beforeAll(async () => {
      // 1. Recrear y migrar traceflow_cert en PostgreSQL 17 (:5433) hasta MVP-H02-B1
      const setup = await resetAndMigrateRealPostgres({
        targetMigration: 'MVP-H02-B1',
      });

      adminPool = setup.adminPool;
      appPool = setup.appPool;

      // 2. Sembrar el catálogo de plantillas declarativas en la base física
      const dbService = new DatabaseService('postgres');
      (dbService as any).pool = appPool;
      (dbService as any).isConnected = true;
      const catalogService = new MethodologyCatalogService();
      const persistenceRepo = new MethodologyPersistenceRepository(dbService);
      await persistenceRepo.seedTemplates(catalogService.getAllTemplates());

      // 3. Generar hash seguro Argon2id para los usuarios de prueba
      const pwdHash = await hash(testPassword, {
        memoryCost: 65536,
        timeCost: 3,
        outputLen: 32,
        parallelism: 4,
      });

      // 4. Configurar organizaciones y usuarios en PostgreSQL 17
      await adminPool.query(`
        INSERT INTO traceflow.organization (id, code, name, slug, status, created_at, updated_at)
        VALUES ('${orgIncaId}', 'ORG-INCA', 'INCA TECNOLOGÍAS S.A.C.', 'inca-tech', 'ACTIVE', NOW(), NOW())
        ON CONFLICT (id) DO NOTHING;
      `);

      // Insertar/actualizar usuarios con consultas parametrizadas
      for (const u of [userPu09Authorized, userPu09Revoked, userPu09ForeignOrg, userPu01Stakeholder]) {
        await adminPool.query(
          `INSERT INTO traceflow.app_user (
             id, code, username, email, password_hash, full_name, status, can_create_projects, created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE', $7, NOW(), NOW())
           ON CONFLICT (id) DO UPDATE SET
             password_hash = EXCLUDED.password_hash,
             can_create_projects = EXCLUDED.can_create_projects,
             status = EXCLUDED.status;`,
          [u.id, u.code, u.username, u.email, pwdHash, u.fullName, u.canCreateProjects]
        );
      }

      // Membresías de organización
      await adminPool.query(`
        INSERT INTO traceflow.organization_member (id, organization_id, user_id, role_in_org, status)
        VALUES
          (gen_random_uuid(), '${orgExodoId}', '${userPu09Authorized.id}', 'MEMBER', 'ACTIVE'),
          (gen_random_uuid(), '${orgExodoId}', '${userPu09Revoked.id}', 'MEMBER', 'ACTIVE'),
          (gen_random_uuid(), '${orgIncaId}', '${userPu09ForeignOrg.id}', 'MEMBER', 'ACTIVE'),
          (gen_random_uuid(), '${orgExodoId}', '${userPu01Stakeholder.id}', 'MEMBER', 'ACTIVE')
        ON CONFLICT (organization_id, user_id) DO UPDATE SET status = 'ACTIVE';
      `);

      // Asignación de roles canónicos
      await adminPool.query(`
        INSERT INTO traceflow.user_role_assignment (user_id, role_id, is_primary)
        VALUES
          ('${userPu09Authorized.id}', 9, TRUE),
          ('${userPu09Revoked.id}', 9, TRUE),
          ('${userPu09ForeignOrg.id}', 9, TRUE),
          ('${userPu01Stakeholder.id}', 1, TRUE)
        ON CONFLICT (user_id, role_id) DO NOTHING;
      `);

      // Crear dos proyectos en BORRADOR para aislar la creación concurrente.
      await adminPool.query(`
        INSERT INTO traceflow.project (
          id, code, name, description, client_name, organization_id, status, created_by, manager_id, project_key, created_at, updated_at
        ) VALUES (
          '${testProjectId}', '${testProjectCode}', 'Proyecto Certificación HTTP MIMCP B1.5',
          'Proyecto de prueba para certificación integral HTTP', 'Cliente Éxodo',
          '${orgExodoId}', 'BORRADOR', '${userPu09Authorized.id}', '${userPu09Authorized.id}', 'PMIMCP', NOW(), NOW()
        ), (
          '${concurrentProjectId}', 'PRJ-MIMCP-98', 'Proyecto Concurrencia HTTP MIMCP',
          'Proyecto de prueba para la creación concurrente del snapshot', 'Cliente Éxodo',
          '${orgExodoId}', 'BORRADOR', '${userPu09Authorized.id}', '${userPu09Authorized.id}', 'PMIMCPC', NOW(), NOW()
        ) ON CONFLICT (id) DO NOTHING;
      `);

      await adminPool.query(`
        INSERT INTO traceflow.project_setup (
          id, project_id, wizard_step, wizard_completed, identity_completed, team_completed, methodology_completed, github_completed, validation_completed, draft_payload, last_saved_by, created_at, updated_at
        ) VALUES (
          gen_random_uuid(), '${testProjectId}', 3, FALSE, TRUE, TRUE, FALSE, FALSE, FALSE, '{}', '${userPu09Authorized.id}', NOW(), NOW()
        ), (
          gen_random_uuid(), '${concurrentProjectId}', 3, FALSE, TRUE, TRUE, FALSE, FALSE, FALSE, '{}', '${userPu09Authorized.id}', NOW(), NOW()
        ) ON CONFLICT (project_id) DO NOTHING;
      `);

      // PU-01 puede consultar el proyecto como integrante, pero no configurar MIMCP.
      await adminPool.query(
        'INSERT INTO traceflow.user_project_assignment (user_id, project_id) VALUES ($1, $2)',
        [userPu01Stakeholder.id, testProjectId],
      );

      // 5. Inicializar servidor NestJS completo
      app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
      app.setGlobalPrefix('api/v1');
      app.use(cookieParser());
      app.useGlobalPipes(
        new ValidationPipe({
          whitelist: true,
          forbidNonWhitelisted: true,
          transform: true,
        })
      );
      app.useGlobalFilters(new SanitizedHttpExceptionFilter());
      await app.init();

      // 6. Iniciar sesiones HTTP para cada perfil y capturar cookies tf_session
      const loginPu09Auth = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: userPu09Authorized.email, password: testPassword, requestedRoleId: 'PU-09' });
      expect(loginPu09Auth.status).toBe(200);
      pu09AuthCookie = loginPu09Auth.headers['set-cookie']?.[0] || '';
      expect(pu09AuthCookie.startsWith('tf_session=')).toBe(true);

      const loginPu09Rev = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: userPu09Revoked.email, password: testPassword, requestedRoleId: 'PU-09' });
      expect(loginPu09Rev.status).toBe(200);
      pu09RevokedCookie = loginPu09Rev.headers['set-cookie']?.[0] || '';
      const revoked = await adminPool.query(
        'UPDATE traceflow.app_user SET can_create_projects = false WHERE id = $1 AND can_create_projects = true',
        [userPu09Revoked.id],
      );
      expect(revoked.rowCount).toBe(1);

      const loginPu09Foreign = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: userPu09ForeignOrg.email, password: testPassword, requestedRoleId: 'PU-09' });
      expect(loginPu09Foreign.status).toBe(200);
      pu09ForeignCookie = loginPu09Foreign.headers['set-cookie']?.[0] || '';

      const loginPu01 = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: userPu01Stakeholder.email, password: testPassword, requestedRoleId: 'PU-01' });
      expect(loginPu01.status).toBe(200);
      pu01StakeholderCookie = loginPu01.headers['set-cookie']?.[0] || '';
    });

    afterAll(async () => {
      try {
        await app?.close();
      } finally {
        await Promise.all([adminPool?.end(), appPool?.end()]);
      }
    });

    // =========================================================================
    // ENDPOINT 1: GET /api/v1/methodologies
    // =========================================================================
    describe('Endpoint 1: GET /api/v1/methodologies (Catálogo de Metodologías)', () => {
      it('debe rechazar solicitudes no autenticadas con 401 Unauthorized', async () => {
        const res = await request(app.getHttpServer()).get('/api/v1/methodologies');
        expect(res.status).toBe(401);
      });

      it('debe devolver el catálogo completo de 5 metodologías activas con PU-09', async () => {
        const res = await request(app.getHttpServer())
          .get('/api/v1/methodologies')
          .set('Cookie', pu09AuthCookie);

        expect(res.status).toBe(200);
        expect(res.body.total).toBe(5);
        expect(res.body.data).toHaveLength(5);
        const codes = res.body.data.map((m: { code: string }) => m.code);
        expect(codes.sort()).toEqual(['CASCADA', 'DEVSECOPS', 'SCRUM', 'SCRUMBAN', 'SDD']);
      });

      it('debe filtrar correctamente por categoría (ej. category=AGIL)', async () => {
        const res = await request(app.getHttpServer())
          .get('/api/v1/methodologies?category=AGIL')
          .set('Cookie', pu09AuthCookie);

        expect(res.status).toBe(200);
        expect(res.body.total).toBe(1);
        expect(res.body.data).toHaveLength(1);
        expect(res.body.data[0]).toMatchObject({ code: 'SCRUM', category: 'AGIL' });
      });

      it('debe excluir una plantilla inactiva con activeOnly=true e incluirla con activeOnly=false', async () => {
        const toggle = 'UPDATE traceflow.methodology_template SET is_active = $1 WHERE code = $2';
        expect((await adminPool.query(toggle, [false, 'SDD'])).rowCount).toBe(1);
        try {
          const active = await request(app.getHttpServer())
            .get('/api/v1/methodologies?activeOnly=true')
            .set('Cookie', pu09AuthCookie);
          const all = await request(app.getHttpServer())
            .get('/api/v1/methodologies?activeOnly=false')
            .set('Cookie', pu09AuthCookie);

          expect(active.status).toBe(200);
          expect(active.body.total).toBe(4);
          expect(active.body.data).toHaveLength(4);
          expect(active.body.data.every((m: { isActive: boolean }) => m.isActive)).toBe(true);
          expect(all.status).toBe(200);
          expect(all.body.total).toBe(5);
          expect(all.body.data).toContainEqual(expect.objectContaining({ code: 'SDD', isActive: false }));
        } finally {
          await adminPool.query(toggle, [true, 'SDD']);
        }
      });
    });

    // =========================================================================
    // ENDPOINT 2: GET /api/v1/methodologies/:idOrCode
    // =========================================================================
    describe('Endpoint 2: GET /api/v1/methodologies/:idOrCode (Detalle de Plantilla)', () => {
      it('debe resolver exitosamente una plantilla por su identificador único canónico', async () => {
        const res = await request(app.getHttpServer())
          .get('/api/v1/methodologies/tpl-scrum-standard-v1')
          .set('Cookie', pu09AuthCookie);

        expect(res.status).toBe(200);
        expect(res.body.data).toMatchObject({
          id: 'tpl-scrum-standard-v1',
          code: 'SCRUM',
          category: 'AGIL',
          name: 'Scrum Framework (Sprints de Tiempo Fijo y Entrega Incremental)',
        });
        expect(res.body.data.rolesSpec.length).toBeGreaterThan(0);
        expect(res.body.data.suggestedEcs.length).toBeGreaterThan(0);
      });

      it('debe resolver exitosamente una plantilla por su código canónico SDD', async () => {
        const res = await request(app.getHttpServer())
          .get('/api/v1/methodologies/SDD')
          .set('Cookie', pu09AuthCookie);

        expect(res.status).toBe(200);
        expect(res.body.data).toMatchObject({
          id: 'tpl-sdd-v1', code: 'SDD', category: 'AI_DEVELOPMENT',
        });
      });

      it('debe devolver 404 NotFound si la plantilla o código no existe', async () => {
        const res = await request(app.getHttpServer())
          .get('/api/v1/methodologies/TPL-INEXISTENTE')
          .set('Cookie', pu09AuthCookie);

        expect(res.status).toBe(404);
        expect(res.body.message).toMatch(/no encontrada/i);
      });
    });

    // =========================================================================
    // ENDPOINT 3: POST /api/v1/projects/:id/methodology/preview
    // =========================================================================
    describe('Endpoint 3: POST /api/v1/projects/:id/methodology/preview (Previsualización Pura)', () => {
      it('debe previsualizar un plan determinista garantizando 0 escrituras en PostgreSQL', async () => {
        const projectState = `SELECT
          (SELECT count(*)::int FROM traceflow.project_methodology_snapshot WHERE project_id = $1) AS snapshots,
          (SELECT count(*)::int FROM traceflow.project_methodology WHERE project_id = $1) AS methodologies,
          (SELECT count(*)::int FROM traceflow.audit_log WHERE project_id = $1) AS audit_events,
          (SELECT to_jsonb(s) FROM traceflow.project_setup s WHERE project_id = $1) AS setup`;
        const before = (await appPool.query(projectState, [testProjectId])).rows[0];
        expect(before).toMatchObject({ snapshots: 0, methodologies: 0 });

        const previewPayload = {
          templateId: 'tpl-devsecops-continuous-v1',
          startDate: '2026-03-01',
          totalDurationDays: 84,
        };
        const preview = () => request(app.getHttpServer())
          .post(`/api/v1/projects/${testProjectId}/methodology/preview`)
          .set('Cookie', pu09AuthCookie)
          .send(previewPayload);

        const first = await preview();
        const second = await preview();
        expect(first.status).toBe(201);
        expect(second.status).toBe(201);
        expect(first.body.data.metadata.templateId).toBe(previewPayload.templateId);
        expect(first.body.data.metadata.deterministicHash).toMatch(/^[a-f0-9]{64}$/);
        expect(first.body.data.phases.length).toBeGreaterThan(0);
        expect(first.body.data.scmGovernance.branchingStrategy).toBe('TRUNK_BASED');
        expect(second.body.data).toEqual({
          ...first.body.data,
          metadata: { ...first.body.data.metadata, generatedAt: expect.any(String) },
        });
        expect((await appPool.query(projectState, [testProjectId])).rows[0]).toEqual(before);
      });

      it('debe rechazar solicitudes con parámetros inválidos con 400 Bad Request', async () => {
        const invalidPayload = {
          templateId: 'tpl-devsecops-continuous-v1',
          startDate: 'FECHA_INVALIDA',
          totalDurationDays: -35,
        };

        const res = await request(app.getHttpServer())
          .post(`/api/v1/projects/${testProjectId}/methodology/preview`)
          .set('Cookie', pu09AuthCookie)
          .send(invalidPayload);

        expect(res.status).toBe(400);
      });
    });

    // =========================================================================
    // ENDPOINT 4: PUT /api/v1/projects/:id/methodology (Aplicación, Versionado e Idempotencia)
    // =========================================================================
    describe('Endpoint 4: PUT /api/v1/projects/:id/methodology (Configuración y Snapshots)', () => {
      const scrumPayload = {
        templateId: 'tpl-scrum-standard-v1',
        startDate: '2026-04-01',
        sprintDurationWeeks: 2,
        totalCyclesEstimated: 4,
      };

      it('debe aplicar la plantilla exitosamente generando la versión 1 del snapshot', async () => {
        const res = await request(app.getHttpServer())
          .put(`/api/v1/projects/${testProjectId}/methodology`)
          .set('Cookie', pu09AuthCookie)
          .send(scrumPayload);

        expect(res.status).toBe(200);
        expect(res.body.data.wasIdempotent).toBe(false);
        expect(res.body.data.snapshot).toMatchObject({
          snapshotVersion: 1, templateId: 'tpl-scrum-standard-v1', isCurrent: true,
        });
        expect(res.body.data.snapshot.deterministicHash).toMatch(/^[a-f0-9]{64}$/);

        // Verificar persistencia física real en PostgreSQL
        const dbSnapshot = await appPool.query(
          'SELECT * FROM traceflow.project_methodology_snapshot WHERE project_id = $1 AND snapshot_version = 1',
          [testProjectId]
        );
        expect(dbSnapshot.rows.length).toBe(1);
        expect(dbSnapshot.rows[0].is_current).toBe(true);
        expect(dbSnapshot.rows[0].created_by).toBe(userPu09Authorized.id);

        // REQUISITO CLAVE: Verificar que las propuestas no auto-activan el proyecto ni aprueban entregables
        const dbProject = await appPool.query(
          'SELECT status FROM traceflow.project WHERE id = $1',
          [testProjectId]
        );
        expect(dbProject.rows[0].status).toBe('BORRADOR');
        const deliverables = await appPool.query(
          'SELECT count(*)::int AS count FROM traceflow.project_deliverable WHERE project_id = $1',
          [testProjectId],
        );
        expect(deliverables.rows[0].count).toBe(0);

        // Verificar pista inmutable de auditoría con evento formal
        const dbAudit = await appPool.query(
          `SELECT actor_user_id, curr_log_hash FROM traceflow.audit_log
           WHERE project_id = $1 AND event_code = 'PROJECT_METHODOLOGY_CONFIGURED'`,
          [testProjectId]
        );
        expect(dbAudit.rows.length).toBe(1);
        expect(dbAudit.rows[0].actor_user_id).toBe(userPu09Authorized.id);
        expect(dbAudit.rows[0].curr_log_hash).toBeDefined();
      });

      it('debe responder con wasIdempotent = true ante reenvío secuencial idéntico sin duplicar versiones', async () => {
        const res = await request(app.getHttpServer())
          .put(`/api/v1/projects/${testProjectId}/methodology`)
          .set('Cookie', pu09AuthCookie)
          .send(scrumPayload);

        expect(res.status).toBe(200);
        expect(res.body.data.wasIdempotent).toBe(true);
        expect(res.body.data.snapshot.snapshotVersion).toBe(1);

        // Comprobar que en PostgreSQL sigue existiendo una única fila de snapshot
        const countCheck = await appPool.query(
          'SELECT COUNT(*)::int AS count FROM traceflow.project_methodology_snapshot WHERE project_id = $1',
          [testProjectId]
        );
        expect(countCheck.rows[0].count).toBe(1);
      });

      it('IDEMPOTENCIA CONCURRENTE: solicitudes simultáneas idénticas deben procesarse sin colisiones ni versiones duplicadas', async () => {
        const snapshotQuery = `SELECT id, snapshot_version, is_current
                               FROM traceflow.project_methodology_snapshot WHERE project_id = $1`;
        const initialSnapshots = await appPool.query(snapshotQuery, [concurrentProjectId]);
        expect(initialSnapshots.rows).toHaveLength(0);

        const url = `/api/v1/projects/${concurrentProjectId}/methodology`;
        const payload = {
          templateCode: 'SCRUM',
          startDate: '2026-04-01',
          sprintDurationWeeks: 2,
          totalCyclesEstimated: 4,
        };
        const [resA, resB] = await Promise.all([
          request(app.getHttpServer())
            .put(url)
            .set('Cookie', pu09AuthCookie)
            .send(payload),
          request(app.getHttpServer())
            .put(url)
            .set('Cookie', pu09AuthCookie)
            .send(payload),
        ]);

        expect(resA.status).toBe(200);
        expect(resB.status).toBe(200);

        const { snapshot: snapshotA, wasIdempotent: idempotentA } = resA.body.data;
        const { snapshot: snapshotB, wasIdempotent: idempotentB } = resB.body.data;
        expect(snapshotA.snapshotVersion).toBe(1);
        expect(snapshotB.snapshotVersion).toBe(1);
        expect([idempotentA, idempotentB]).toEqual(expect.arrayContaining([false, true]));

        const snapshots = await appPool.query(snapshotQuery, [concurrentProjectId]);
        expect(snapshots.rows).toEqual([{ id: snapshotA.id, snapshot_version: 1, is_current: true }]);
        expect(snapshotB.id).toBe(snapshotA.id);
        const audit = await appPool.query(
          `SELECT event_code FROM traceflow.audit_log
           WHERE project_id = $1 AND event_code IN ('MIMCP_SNAPSHOT_CREATED', 'PROJECT_METHODOLOGY_CONFIGURED')
           ORDER BY sequence_number`,
          [concurrentProjectId],
        );
        expect(audit.rows.map((row) => row.event_code)).toEqual([
          'MIMCP_SNAPSHOT_CREATED', 'PROJECT_METHODOLOGY_CONFIGURED',
        ]);
      });

      it('VERSIONADO SECUENCIAL: modificar la configuración debe generar versión 2 y desactivar la versión 1', async () => {
        const modifiedPayload = {
          ...scrumPayload,
          totalCyclesEstimated: 5, // Modificado de 8 a 10 semanas.
        };

        const res = await request(app.getHttpServer())
          .put(`/api/v1/projects/${testProjectId}/methodology`)
          .set('Cookie', pu09AuthCookie)
          .send(modifiedPayload);

        expect(res.status).toBe(200);
        expect(res.body.data.wasIdempotent).toBe(false);
        expect(res.body.data.snapshot.snapshotVersion).toBe(2);

        // Comprobar estado de vigencia en la base de datos
        const snapshots = await appPool.query(
          'SELECT snapshot_version, is_current FROM traceflow.project_methodology_snapshot WHERE project_id = $1 ORDER BY snapshot_version',
          [testProjectId]
        );
        expect(snapshots.rows).toEqual([
          { snapshot_version: 1, is_current: false },
          { snapshot_version: 2, is_current: true },
        ]);
      });
    });

    // =========================================================================
    // ENDPOINT 5: GET /api/v1/projects/:id/methodology
    // =========================================================================
    describe('Endpoint 5: GET /api/v1/projects/:id/methodology (Consulta de Metodología Activa)', () => {
      it('debe recuperar la metodología activa del proyecto con su snapshot vigente', async () => {
        const res = await request(app.getHttpServer())
          .get(`/api/v1/projects/${testProjectId}/methodology`)
          .set('Cookie', pu09AuthCookie);

        expect(res.status).toBe(200);
        const { methodology, snapshot } = res.body.data;
        expect(methodology.methodology_type).toBe('SCRUM');
        expect(methodology.active_template_id).toBe('tpl-scrum-standard-v1');
        expect(methodology.current_snapshot_id).toBe(snapshot.id);
        expect(snapshot).toMatchObject({
          snapshotVersion: 2, templateId: 'tpl-scrum-standard-v1', isCurrent: true,
        });
      });
    });

    // =========================================================================
    // ENDPOINT 6: GET /api/v1/projects/:id/methodology/history
    // =========================================================================
    describe('Endpoint 6: GET /api/v1/projects/:id/methodology/history (Historial de Snapshots)', () => {
      it('debe devolver el historial ordenado descendentemente por versión', async () => {
        const res = await request(app.getHttpServer())
          .get(`/api/v1/projects/${testProjectId}/methodology/history`)
          .set('Cookie', pu09AuthCookie);

        expect(res.status).toBe(200);
        expect(res.body.total).toBe(2);
        expect(res.body.data).toMatchObject([
          { snapshotVersion: 2, isCurrent: true },
          { snapshotVersion: 1, isCurrent: false },
        ]);
      });
    });

    // =========================================================================
    // ENDPOINT 7: GET /api/v1/projects/:id/methodology/snapshots/:version
    // =========================================================================
    describe('Endpoint 7: GET /api/v1/projects/:id/methodology/snapshots/:version (Recuperación por Versión)', () => {
      it('debe recuperar el snapshot inmutable histórico de la versión 1', async () => {
        const res = await request(app.getHttpServer())
          .get(`/api/v1/projects/${testProjectId}/methodology/snapshots/1`)
          .set('Cookie', pu09AuthCookie);

        expect(res.status).toBe(200);
        expect(res.body.data).toMatchObject({
          snapshotVersion: 1, isCurrent: false, parameters: { totalDurationDays: 56 },
        });
      });

      it('debe recuperar el snapshot vigente de la versión 2', async () => {
        const res = await request(app.getHttpServer())
          .get(`/api/v1/projects/${testProjectId}/methodology/snapshots/2`)
          .set('Cookie', pu09AuthCookie);

        expect(res.status).toBe(200);
        expect(res.body.data).toMatchObject({
          snapshotVersion: 2, isCurrent: true, parameters: { totalDurationDays: 70 },
        });
      });

      it('debe devolver 404 NotFound si la versión de snapshot no existe', async () => {
        const res = await request(app.getHttpServer())
          .get(`/api/v1/projects/${testProjectId}/methodology/snapshots/999`)
          .set('Cookie', pu09AuthCookie);

        expect(res.status).toBe(404);
        expect(res.body.message).toMatch(/snapshot versión 999 no encontrado/i);
      });
    });

    // =========================================================================
    // MATRIZ DE SEGURIDAD, RBAC, SOD Y MULTITENANT
    // =========================================================================
    describe('Matriz de Seguridad, RBAC, SoD y Aislamiento Multitenant', () => {
      const samplePayload = {
        templateId: 'tpl-waterfall-v1',
        startDate: '2026-05-01',
        totalDurationDays: 112,
      };

      it('SoD / RBAC: debe rechazar con 403 Forbidden a un Stakeholder (PU-01)', async () => {
        const read = await request(app.getHttpServer())
          .get(`/api/v1/projects/${testProjectId}/methodology`)
          .set('Cookie', pu01StakeholderCookie);
        expect(read.status).toBe(200);

        const res = await request(app.getHttpServer())
          .put(`/api/v1/projects/${testProjectId}/methodology`)
          .set('Cookie', pu01StakeholderCookie)
          .send(samplePayload);

        expect(res.status).toBe(403);
        expect(res.body.message).toMatch(/rol 'PU-01' no cuenta con permisos para inicializar ni configurar metodologías/);
      });

      it('AUTORIZACIÓN EFECTIVA: debe rechazar con 403 Forbidden a un PU-09 con can_create_projects = false', async () => {
        const res = await request(app.getHttpServer())
          .put(`/api/v1/projects/${testProjectId}/methodology`)
          .set('Cookie', pu09RevokedCookie)
          .send(samplePayload);

        expect(res.status).toBe(403);
        expect(res.body.message).toMatch(/no posee autorización formal vigente.*can_create_projects = true requerido/);
      });

      it('AISLAMIENTO MULTITENANT: debe rechazar con 403 Forbidden a un PU-09 de otra organización', async () => {
        const res = await request(app.getHttpServer())
          .put(`/api/v1/projects/${testProjectId}/methodology`)
          .set('Cookie', pu09ForeignCookie)
          .send(samplePayload);

        expect(res.status).toBe(403);
        expect(res.body.message).toMatch(/DA-06.*no es miembro activo de la organización propietaria/);
      });

      it('debe rechazar con 404 Not Found si la plantilla solicitada no existe', async () => {
        const res = await request(app.getHttpServer())
          .put(`/api/v1/projects/${testProjectId}/methodology`)
          .set('Cookie', pu09AuthCookie)
          .send({
            templateId: 'tpl-hacker-unauthorized',
            startDate: '2026-05-01',
            totalDurationDays: 84,
          });

        expect(res.status).toBe(404);
        expect(res.body.message).toMatch(/plantilla metodológica no encontrada/i);
      });

      it('sustituye Scrum por Cascada con una nueva versión y preserva el contenido histórico', async () => {
        const readSnapshots = () => appPool.query(
          `SELECT id, snapshot_version, template_id, deterministic_hash, is_current
           FROM traceflow.project_methodology_snapshot WHERE project_id = $1 ORDER BY snapshot_version`,
          [testProjectId],
        );
        const before = (await readSnapshots()).rows;
        expect(before).toMatchObject([
          { snapshot_version: 1, template_id: 'tpl-scrum-standard-v1', is_current: false },
          { snapshot_version: 2, template_id: 'tpl-scrum-standard-v1', is_current: true },
        ]);

        const res = await request(app.getHttpServer())
          .put(`/api/v1/projects/${testProjectId}/methodology`)
          .set('Cookie', pu09AuthCookie)
          .send(samplePayload);

        expect(res.status).toBe(200);
        expect(res.body.data).toMatchObject({
          wasIdempotent: false,
          methodology_type: 'CASCADA',
          active_template_id: samplePayload.templateId,
          snapshot: { snapshotVersion: 3, templateId: samplePayload.templateId, isCurrent: true },
        });
        const after = (await readSnapshots()).rows;
        expect(after).toEqual([
          before[0],
          { ...before[1], is_current: false },
          {
            id: res.body.data.snapshot.id,
            snapshot_version: 3,
            template_id: samplePayload.templateId,
            deterministic_hash: res.body.data.snapshot.deterministicHash,
            is_current: true,
          },
        ]);
      });

      it('PROYECTO INEXISTENTE: debe devolver 404 NotFound si el proyecto no existe', async () => {
        const res = await request(app.getHttpServer())
          .get('/api/v1/projects/00000000-0000-0000-0000-000000000000/methodology')
          .set('Cookie', pu09AuthCookie);

        expect(res.status).toBe(404);
      });
    });

    describe('Cierre R4B-C', () => {
      const projectUrl = `/api/v1/projects/${testProjectId}`;
      const methodology = `${projectUrl}/methodology`;

      it('MIMCP-03: el rol metodológico asignado al equipo no concede permisos SCM a la cuenta', async () => {
        const active = await request(app.getHttpServer()).get(methodology).set('Cookie', pu09AuthCookie);
        expect(active.status).toBe(200);
        const planRole = active.body.data.snapshot.rolesSnapshot.find(
          (role: { roleIdentifier: string }) => role.roleIdentifier === 'PROJECT_MANAGER',
        );
        expect(planRole).toMatchObject({ suggestedScmProfile: 'PU-09', raciDefault: 'ACCOUNTABLE' });

        const accountAuthorization = async () => (await appPool.query(
          `SELECT u.can_create_projects, ARRAY(
             SELECT role_id FROM traceflow.user_role_assignment
             WHERE user_id = u.id AND status = 'ACTIVE' ORDER BY role_id
           ) AS role_ids FROM traceflow.app_user u WHERE u.id = $1`,
          [userPu01Stakeholder.id],
        )).rows[0];
        const before = await accountAuthorization();
        expect(before.can_create_projects).toBe(false);
        expect(before.role_ids).not.toContain(9);

        const team = await request(app.getHttpServer()).post(`${projectUrl}/team-members`)
          .set('Cookie', pu09AuthCookie)
          .send({
            userId: userPu01Stakeholder.id,
            roleIdOrCode: planRole.suggestedScmProfile,
            functionalTitle: planRole.roleName,
            isLead: true,
          });
        expect(team.status).toBe(201);
        expect(team.body.data).toMatchObject({
          project_id: testProjectId,
          user_id: userPu01Stakeholder.id,
          role_id: 9,
          functional_title: planRole.roleName,
          is_lead: true,
          status: 'ACTIVE',
        });
        expect(await accountAuthorization()).toEqual(before);

        const profile = await request(app.getHttpServer()).get('/api/v1/auth/me')
          .set('Cookie', pu01StakeholderCookie);
        expect(profile.status).toBe(200);
        expect(profile.body.user.activeRoleId).toBe('PU-01');
        expect(profile.body.user.allowedRoleIds).not.toContain('PU-09');

        const roleLogin = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
          email: userPu01Stakeholder.email, password: testPassword, requestedRoleId: 'PU-09',
        });
        expect(roleLogin.status).toBe(400);
        expect(roleLogin.body.message).toMatch(/SoD.*no está asignado a la cuenta/);

        const denied = await request(app.getHttpServer()).put(methodology)
          .set('Cookie', pu01StakeholderCookie).send({ methodologyType: 'SCRUM' });
        expect(denied.status).toBe(403);
        expect(denied.body.message).toMatch(/rol 'PU-01' no cuenta con permisos/);
      });

      it('MIMCP-17: rechaza preview externo y revoca el acceso al suspender la membresía del responsable', async () => {
        const payload = { methodologyType: 'SCRUM' };
        const preview = (cookie: string) => request(app.getHttpServer()).post(`${methodology}/preview`)
          .set('Cookie', cookie).send(payload);
        const expectMembershipDenied = (res: { status: number; body: { message: string } }) => {
          expect(res.status).toBe(403);
          expect(res.body.message).toMatch(/DA-06.*no es miembro activo de la organización propietaria/);
        };

        expect((await preview(pu09AuthCookie)).status).toBe(201);
        expectMembershipDenied(await preview(pu09ForeignCookie));

        const projectState = async () => (await appPool.query(
          `SELECT m.current_snapshot_id, m.active_template_id,
             (SELECT count(*)::int FROM traceflow.project_methodology_snapshot WHERE project_id = m.project_id) AS versions
           FROM traceflow.project_methodology m WHERE m.project_id = $1`,
          [testProjectId],
        )).rows[0];
        const before = await projectState();
        expect(before.versions).toBeGreaterThan(0);
        const setStatus = (status: 'ACTIVE' | 'SUSPENDED') => adminPool.query(
          'UPDATE traceflow.organization_member SET status = $1 WHERE organization_id = $2 AND user_id = $3',
          [status, orgExodoId, userPu09Authorized.id],
        );

        try {
          expect((await setStatus('SUSPENDED')).rowCount).toBe(1);
          const profile = await request(app.getHttpServer()).get('/api/v1/auth/me')
            .set('Cookie', pu09AuthCookie);
          expect(profile.status).toBe(200);
          expect(profile.body.user.activeRoleId).toBe('PU-09');

          expectMembershipDenied(await preview(pu09AuthCookie));
          for (const suffix of ['', '/history', '/snapshots/1']) {
            expectMembershipDenied(await request(app.getHttpServer()).get(`${methodology}${suffix}`)
              .set('Cookie', pu09AuthCookie));
          }
          expectMembershipDenied(await request(app.getHttpServer()).put(methodology)
            .set('Cookie', pu09AuthCookie).send(payload));
          expectMembershipDenied(await request(app.getHttpServer()).put(`${projectUrl}/setup/step-3`)
            .set('Cookie', pu09AuthCookie).send({ methodology: payload }));
          expect(await projectState()).toEqual(before);
        } finally {
          await setStatus('ACTIVE');
        }
        expect((await preview(pu09AuthCookie)).status).toBe(201);
      });
    });

    describe('Cierre R4A-R', () => {
      const step = (id: string, cookie: string, payload: object) => request(app.getHttpServer())
        .put(`/api/v1/projects/${id}/setup/step-3`).set('Cookie', cookie).send(payload);

      it('rechaza a PU-08 y PU-02 en MIMCP aunque tengan responsabilidad y membresía administrativa', async () => {
        const id = userPu01Stakeholder.id;
        await adminPool.query(
          'INSERT INTO traceflow.user_role_assignment (user_id, role_id, is_primary) VALUES ($1, 2, false), ($1, 8, false)', [id],
        );
        await adminPool.query("UPDATE traceflow.organization_member SET role_in_org='ADMIN' WHERE organization_id=$1 AND user_id=$2", [orgExodoId, id]);
        await adminPool.query('UPDATE traceflow.project SET manager_id=$1 WHERE id=$2', [id, testProjectId]);
        try {
          for (const role of ['PU-08', 'PU-02', 'PU-01']) {
            const login = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
              email: userPu01Stakeholder.email, password: testPassword, requestedRoleId: role,
            });
            expect(login.status).toBe(200);
            const cookie = login.headers['set-cookie']?.[0] || '';
            const put = await request(app.getHttpServer()).put(`/api/v1/projects/${testProjectId}/methodology`)
              .set('Cookie', cookie).send({ methodologyType: 'SCRUM' });
            expect(put.status).toBe(403);
            expect((await step(testProjectId, cookie, { methodology: { methodologyType: 'SCRUM' } })).status).toBe(403);
            const preview = await request(app.getHttpServer()).post(`/api/v1/projects/${testProjectId}/methodology/preview`)
              .set('Cookie', cookie).send({ methodologyType: 'SCRUM' });
            expect(preview.status).toBe(403);
            if (role === 'PU-08') {
              const read = await request(app.getHttpServer()).get(`/api/v1/projects/${testProjectId}/methodology/history`)
                .set('Cookie', cookie);
              expect(read.status).toBe(403);
            }
          }
        } finally {
          await adminPool.query('UPDATE traceflow.project SET manager_id=$1 WHERE id=$2', [userPu09Authorized.id, testProjectId]);
          await adminPool.query("UPDATE traceflow.organization_member SET role_in_org='MEMBER' WHERE organization_id=$1 AND user_id=$2", [orgExodoId, id]);
        }
      });

      it('separa alta y mantenimiento, y el paso histórico versiona en la misma transacción', async () => {
        const emptyProject = 'b1000001-0000-0000-0000-000000000097';
        await adminPool.query(
          `INSERT INTO traceflow.project (id, code, name, client_name, project_key, organization_id, status, created_by, manager_id)
           VALUES ($1,'PRJ-MIMCP-97','Proyecto sin metodología','Cliente sintético','PMIMCPZ',$2,'BORRADOR',$3,$4)`,
          [emptyProject, orgExodoId, userPu09Authorized.id, userPu09Revoked.id],
        );
        const legacy = { methodology: { methodologyType: 'CASCADA' } };
        expect((await step(emptyProject, pu09RevokedCookie, legacy)).status).toBe(403);
        expect((await step(concurrentProjectId, pu09RevokedCookie, legacy)).status).toBe(403);
        expect((await step(concurrentProjectId, pu09ForeignCookie, legacy)).status).toBe(403);
        for (const suffix of ['', '/history', '/snapshots/1']) {
          const read = await request(app.getHttpServer()).get(`/api/v1/projects/${concurrentProjectId}/methodology${suffix}`)
            .set('Cookie', pu09ForeignCookie);
          expect(read.status).toBe(403);
        }

        await adminPool.query('UPDATE traceflow.project SET manager_id=$1 WHERE id=$2', [userPu09Revoked.id, concurrentProjectId]);
        const before = await appPool.query('SELECT count(*)::int AS n FROM traceflow.project_methodology_snapshot WHERE project_id=$1', [concurrentProjectId]);
        const invalid = await step(concurrentProjectId, pu09RevokedCookie, {
          ...legacy, phases: [{ phaseCode: 'FAIL', name: 'Inválida', sequenceOrder: 1, startDate: '2026-06-01', endDate: '2026-05-01' }],
        });
        expect(invalid.status).toBe(400);
        expect((await appPool.query('SELECT count(*)::int AS n FROM traceflow.project_methodology_snapshot WHERE project_id=$1', [concurrentProjectId])).rows).toEqual(before.rows);
        const result = await step(concurrentProjectId, pu09RevokedCookie, legacy);
        expect(result.status).toBe(200);
        expect(result.body.data.methodology).toMatchObject({
          methodology_type: 'CASCADA', active_template_id: 'tpl-waterfall-v1',
          snapshot: { snapshotVersion: 2, isCurrent: true },
        });
        expect(result.body.data.setup.wizard_step).toBe(4);
        await adminPool.query('UPDATE traceflow.project SET manager_id=$1 WHERE id=$2', [userPu09Authorized.id, concurrentProjectId]);
      });

      it('rechaza selectores contradictorios y respeta la versión solicitada en catálogo', async () => {
        const put = await request(app.getHttpServer()).put(`/api/v1/projects/${testProjectId}/methodology`)
          .set('Cookie', pu09AuthCookie).send({ methodologyType: 'CASCADA', templateCode: 'SCRUM' });
        expect(put.status).toBe(400);
        const preview = await request(app.getHttpServer()).post(`/api/v1/projects/${testProjectId}/methodology/preview`)
          .set('Cookie', pu09AuthCookie).send({ methodologyType: 'HIBRIDA', templateCode: 'DEVSECOPS' });
        expect(preview.status).toBe(201);
        expect(preview.body.data.metadata.templateId).toBe('tpl-devsecops-continuous-v1');
        const missing = await request(app.getHttpServer()).get('/api/v1/methodologies/SCRUM?version=9.9.9')
          .set('Cookie', pu09AuthCookie);
        expect(missing.status).toBe(404);
        const available = await request(app.getHttpServer()).get('/api/v1/methodologies/tpl-scrum-standard-v1?version=1.0.0')
          .set('Cookie', pu09AuthCookie);
        expect(available.status).toBe(200);
        expect(available.body.data.version).toBe('1.0.0');
      });

      it('rechaza punteros cruzados, plantillas discordantes y snapshots históricos', async () => {
        const snapshots = await appPool.query(
          `SELECT id, project_id, snapshot_version, template_id, is_current
           FROM traceflow.project_methodology_snapshot WHERE project_id IN ($1,$2)`,
          [testProjectId, concurrentProjectId],
        );
        const foreign = snapshots.rows.find((s) => s.project_id === concurrentProjectId && s.is_current);
        const previous = snapshots.rows.find((s) => s.project_id === testProjectId && s.snapshot_version === 2);
        const current = snapshots.rows.find((s) => s.project_id === testProjectId && s.is_current);
        const update = `UPDATE traceflow.project_methodology
          SET current_snapshot_id=$1, active_template_id=$2, methodology_type=$3 WHERE project_id=$4`;
        for (const [snapshot, template, type] of [
          [foreign.id, foreign.template_id, 'CASCADA'],
          [previous.id, previous.template_id, 'SCRUM'],
          [current.id, previous.template_id, 'SCRUM'],
        ]) {
          await expect(appPool.query(update, [snapshot, template, type, testProjectId]))
            .rejects.toMatchObject({ code: '23503' });
        }
        await expect(appPool.query(update, [null, null, 'CASCADA', testProjectId]))
          .rejects.toMatchObject({ code: '23514' });
        await expect(appPool.query(update, [current.id, current.template_id, 'SCRUM', testProjectId]))
          .rejects.toMatchObject({ code: '23503', constraint: 'fk_mimcp_template_mapping' });
      });

      it('protege todo el contenido al retirar vigencia y verifica el rollback incremental', async () => {
        await expect(appPool.query(
          `UPDATE traceflow.project_methodology_snapshot SET is_current=false, created_at=created_at - interval '1 day'
           WHERE project_id=$1 AND is_current`, [testProjectId],
        )).rejects.toThrow(/MIMCP_SNAPSHOT_IMMUTABLE/);
        await expect(appPool.query(
          "UPDATE traceflow.methodology_template SET created_at=created_at - interval '1 day' WHERE code='SCRUM'",
        )).rejects.toThrow(/MIMCP_INTEGRITY_ERROR/);

        const runMigration = (file: string) => adminPool.query(fs.readFileSync(path.resolve('../supabase/migrations', file), 'utf8'));
        const migration = '202611270003_mimcp_reference_integrity';
        const constraints = () => adminPool.query(
          "SELECT count(*)::int AS n FROM pg_constraint WHERE conname IN ('fk_mimcp_current_snapshot','fk_mimcp_template_mapping')",
        );
        await runMigration(migration + '_rollback.sql');
        expect((await constraints()).rows[0].n).toBe(0);
        await runMigration(migration + '.sql');
        await runMigration(migration + '.sql');
        expect((await constraints()).rows[0].n).toBe(2);
      });
    });

    const projectPath = (id: string) => `/api/v1/projects/${id}`;
    const preview = (id: string, input: object, cookie = pu09AuthCookie) =>
      request(app.getHttpServer()).post(projectPath(id) + '/methodology/preview').set('Cookie', cookie).send(input);
    const confirm = (id: string, methodology: object, previewHash: string, baseSnapshotVersion: number | null, cookie = pu09AuthCookie) =>
      request(app.getHttpServer()).put(projectPath(id) + '/setup/step-3').set('Cookie', cookie)
        .send({ methodology, confirmation: { previewHash, baseSnapshotVersion } });

    async function project(code: string) {
      const created = await request(app.getHttpServer()).post('/api/v1/projects').set('Cookie', pu09AuthCookie)
        .send({ code, projectKey: code, name: 'Portal de servicios de prueba', clientName: 'Entidad sintética', organizationId: orgExodoId });
      expect(created.status).toBe(201);
      const id: string = created.body.data.id;
      const draft = await request(app.getHttpServer()).patch(projectPath(id) + '/setup/progress').set('Cookie', pu09AuthCookie)
        .send({ wizardStep: 3, draftPayload: { case: code } });
      expect(draft.status).toBe(200);
      return id;
    }

    async function state(id: string) {
      const { rows: [row] } = await appPool.query(
        `SELECT status,
           (SELECT to_jsonb(s) FROM traceflow.project_setup s WHERE s.project_id=p.id) AS setup,
           (SELECT count(*)::int FROM traceflow.project_phase WHERE project_id=p.id) AS phases,
           (SELECT count(*)::int FROM traceflow.project_milestone WHERE project_id=p.id) AS milestones,
           (SELECT count(*)::int FROM traceflow.project_deliverable WHERE project_id=p.id) AS deliverables,
           (SELECT count(*)::int FROM traceflow.project_team_role WHERE project_id=p.id) AS roles,
           (SELECT count(*)::int FROM traceflow.user_project_assignment WHERE project_id=p.id) AS assignments,
           (SELECT count(*)::int FROM traceflow.config_item WHERE project_id=p.id) AS ecs,
           (SELECT count(*)::int FROM traceflow.baseline WHERE project_id=p.id) AS baselines,
           (SELECT count(*)::int FROM traceflow.project_methodology_snapshot WHERE project_id=p.id) AS snapshots,
           (SELECT count(*)::int FROM traceflow.audit_log WHERE project_id=p.id) AS audit
         FROM traceflow.project p WHERE id=$1`, [id],
      );
      return row;
    }

    async function checkInChromium(projectCodes: string[], readerEmail?: string) {
      await app.listen(0, '127.0.0.1');
      const port = app.getHttpServer().address().port as number;
      const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(?:PG|DATABASE|TEST_DB|NODE_OPTIONS)/.test(key)));
      await new Promise<void>((resolve, reject) => {
        const child = spawn(process.execPath, [path.resolve('../scripts/e2e-mimcp-plan.mjs')], {
          env, stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true,
        });
        child.stdin.on('error', reject);
        child.once('error', reject);
        child.once('close', code => code === 0 ? resolve() : reject(new Error('Falló la validación visual MIMCP.')));
        child.stdin.end(JSON.stringify({ origin: `http://127.0.0.1:${port}`, projectCodes,
          email: userPu09Authorized.email, password: testPassword, readerEmail }));
      });
    }

    describe('H02-B2.3: previsualización y confirmación del asistente', () => {
      it.each(['CASCADA', 'SCRUM', 'SCRUMBAN', 'DEVSECOPS', 'SDD'])(
        '%s guarda exactamente una versión propuesta y conserva el avance', async (code) => {
          const id = await project('PRJ-B23-' + code);
          const template = new MethodologyCatalogService().getTemplateByCode(code)!;
          const input = {
            templateId: template.id, startDate: '2027-01-04', estimatedTeamSize: 6,
            ...(code === 'SCRUM' ? { sprintDurationWeeks: 2, totalCyclesEstimated: 4 } : { totalDurationDays: 80 }),
          };
          const before = await state(id);
          expect(before).toMatchObject({ status: 'BORRADOR', snapshots: 0, ecs: 0, baselines: 0,
            setup: { wizard_step: 3, team_completed: false, methodology_completed: false, validation_completed: false } });
          const generated = await preview(id, input);
          expect(generated.status).toBe(201);
          const plan = generated.body.data;
          expect(plan.metadata.templateId).toBe(template.id);
          expect(plan.phases.length).toBeGreaterThan(0);
          expect(plan.wbs.length).toBeGreaterThan(plan.phases.length);
          expect(plan.suggestedEcs.every((item: { initialStatus: string }) => item.initialStatus === 'PROPOSED')).toBe(true);
          expect(plan.deliverables[0].raci).toHaveProperty('accountable');
          expect(await state(id)).toEqual(before);

          const replies = await Promise.all([1, 2].map(() => confirm(id, input, plan.metadata.deterministicHash, null)));
          expect(replies.map(reply => reply.status)).toEqual([200, 200]);
          const methods = replies.map(reply => reply.body.data.methodology);
          expect(methods.map(method => method.wasIdempotent).sort()).toEqual([false, true]);
          expect(methods[0].snapshot.id).toBe(methods[1].snapshot.id);
          const stored = await request(app.getHttpServer()).get(projectPath(id) + '/methodology').set('Cookie', pu09AuthCookie);
          expect(stored.body.data.snapshot).toMatchObject({
            snapshotVersion: 1, parameters: plan.parameters, phasesSnapshot: plan.phases,
            suggestedEcsSnapshot: plan.suggestedEcs, deliverablesSnapshot: plan.deliverables,
          });
          expect(await state(id)).toEqual({ ...before, snapshots: 1, audit: before.audit + 2 });
        },
      );

      it('detecta cambios en equipo y WIP, y rechaza una confirmación de versión obsoleta', async () => {
        const id = await project('PRJ-B23-REVISION');
        const base = { templateId: 'tpl-scrumban-enterprise-v1', startDate: '2027-01-04', totalDurationDays: 80,
          wipLimitPerDeveloper: 2, estimatedTeamSize: 6 };
        const first = (await preview(id, base)).body.data;
        const legacy = { ...first, metadata: { ...first.metadata, deterministicHash: '1'.repeat(64) } };
        const old = await app.get(MethodologyPersistenceRepository).saveProjectPlanSnapshot({
          projectId: id, plan: legacy, actorUserId: userPu09Authorized.id,
        });
        const equivalent = await confirm(id, base, first.metadata.deterministicHash, 1);
        expect(equivalent.status).toBe(200);
        expect(equivalent.body.data.methodology).toMatchObject({ wasIdempotent: true, snapshot: { id: old.id } });

        const updated = { ...base, wipLimitPerDeveloper: 3, estimatedTeamSize: 7 };
        const second = (await preview(id, updated)).body.data;
        expect(second.metadata.deterministicHash).not.toBe(first.metadata.deterministicHash);
        expect((await confirm(id, updated, first.metadata.deterministicHash, 1)).status).toBe(409);
        expect((await confirm(id, updated, second.metadata.deterministicHash, 1)).status).toBe(200);
        const before = await state(id);
        expect((await confirm(id, base, first.metadata.deterministicHash, 1)).status).toBe(409);
        expect(await state(id)).toEqual(before);
        expect(before.snapshots).toBe(2);
        expect(before.setup.methodology_completed).toBe(false);
      });

      it('rechaza accesos ajenos y excluye la materialización del plan', async () => {
        const input = { templateId: 'tpl-waterfall-v1', startDate: '2027-01-04', totalDurationDays: 80 };
        const generated = await preview(testProjectId, input);
        expect(generated.status).toBe(201);
        const previewHash: string = generated.body.data.metadata.deterministicHash;
        const before = await state(testProjectId);
        for (const [cookie, status] of [['', 401], [pu01StakeholderCookie, 403], [pu09ForeignCookie, 403], [pu09RevokedCookie, 403]] as const) {
          expect((await preview(testProjectId, input, cookie)).status).toBe(status);
          expect((await confirm(testProjectId, input, previewHash, null, cookie)).status).toBe(status);
        }
        const invalid = await request(app.getHttpServer()).put(projectPath(testProjectId) + '/setup/step-3')
          .set('Cookie', pu09AuthCookie).send({
            methodology: input, confirmation: { previewHash, baseSnapshotVersion: null },
            phases: [{ phaseCode: 'PROHIBIDA', name: 'Propuesta', sequenceOrder: 1, startDate: '2027-01-04', endDate: '2027-01-05' }],
          });
        expect(invalid.status).toBe(400);
        expect(await state(testProjectId)).toEqual(before);
      });

      it('verifica la edición, confirmación y recarga en Chromium con datos sintéticos', async () => {
        const id = await project('PRJ-B23-INTERFAZ');
        await checkInChromium(['PRJ-B23-INTERFAZ']);
        expect(await state(id)).toMatchObject({ status: 'BORRADOR', snapshots: 1, ecs: 0, baselines: 0,
          setup: { wizard_step: 3, methodology_completed: false, validation_completed: false } });
      });
    });

    describe('H02-B3.1: cronograma visual de solo consulta', () => {
      const methods = ['CASCADA', 'SCRUM', 'SCRUMBAN', 'DEVSECOPS', 'SDD'];
      const read = (id: string, cookie = pu09AuthCookie, suffix = '') => request(app.getHttpServer())
        .get(projectPath(id) + '/methodology' + suffix).set('Cookie', cookie);

      async function fixture(code: string, suffix = '') {
        const projectCode = 'PRJ-B31-' + code + suffix;
        const id = await project(projectCode);
        const template = new MethodologyCatalogService().getTemplateByCode(code)!;
        const input = {
          templateId: template.id, startDate: '2027-01-04', estimatedTeamSize: 6,
          ...(code === 'SCRUM' ? { sprintDurationWeeks: 2, totalCyclesEstimated: 5 } : { totalDurationDays: 120 }),
        };
        const generated = await preview(id, input);
        expect(generated.status).toBe(201);
        const plan = generated.body.data;
        const saved = await confirm(id, input, plan.metadata.deterministicHash, null);
        expect(saved.status).toBe(200);
        return { id, projectCode, input, plan, snapshot: saved.body.data.methodology.snapshot };
      }

      it.each(methods)('%s recupera las fechas, dependencias, WBS y ciclos del snapshot', async code => {
        const { id, projectCode, plan, snapshot } = await fixture(code, '-API');
        const before = await state(id);
        const current = await read(projectCode);
        expect(current.status).toBe(200);
        expect(current.body.data.snapshot).toEqual(snapshot);
        expect(snapshot).toMatchObject({
          parameters: plan.parameters, phasesSnapshot: plan.phases, milestonesSnapshot: plan.milestones,
          deliverablesSnapshot: plan.deliverables, wbsSnapshot: plan.wbs,
        });
        expect(snapshot.cyclesSnapshot ?? []).toEqual(plan.cycles ?? []);
        expect(await state(id)).toEqual(before);
      });

      it('distingue preparación, desarrollo y cierre en Scrum con uno, dos y cinco sprints', async () => {
        const { id, input, plan } = await fixture('SCRUM', '-CORTO');
        const phaseAssignments = (cycles: Array<{ associatedPhaseCode: string }>) => cycles.map(cycle => cycle.associatedPhaseCode);
        const stages = ['FASE-S0-INC', 'FASE-DEV-SPR', 'FASE-DEV-SPR', 'FASE-DEV-SPR', 'FASE-REL-HAR'];
        expect(phaseAssignments(plan.cycles)).toEqual(stages);
        for (const [count, expected] of [[1, [stages[0]]], [2, [stages[0], stages[4]]]] as const) {
          const short = await preview(id, { ...input, totalCyclesEstimated: count });
          expect(short.status).toBe(201);
          expect(phaseAssignments(short.body.data.cycles)).toEqual(expected);
          expect(short.body.data.parameters.totalDurationDays).toBe(count * 14);
        }
      });

      it('elige la versión vigente y protege el historial y el aislamiento del proyecto', async () => {
        const { id, input, snapshot } = await fixture('SDD', '-VIGENTE');
        const pendingId = await project('PRJ-B31-PENDIENTE');
        expect((await read(pendingId)).body.data).toBeNull();
        const updated = { ...input, startDate: '2027-02-01' };
        const revised = (await preview(id, updated)).body.data;
        expect((await confirm(id, updated, revised.metadata.deterministicHash, 1)).status).toBe(200);
        const before = await state(id);
        expect((await read(id)).body.data.snapshot).toMatchObject({ snapshotVersion: 2, parameters: { startDate: updated.startDate } });
        const historical = await read(id, pu09AuthCookie, '/snapshots/1');
        expect(historical.status).toBe(200);
        expect(historical.body.data).toEqual({ ...snapshot, isCurrent: false });
        for (const [cookie, expected] of [['', 401], [pu09ForeignCookie, 403]] as const) {
          const response = await read(id, cookie);
          expect(response.status).toBe(expected);
          expect(response.body.data).toBeUndefined();
        }
        expect(await state(id)).toEqual(before);
      });

      it('valida en Chromium las cinco metodologías, dos entradas, navegación y consulta sin escrituras', async () => {
        const cases = [];
        for (const method of methods) {
          const item = await fixture(method);
          cases.push({ id: item.id, code: item.projectCode, before: await state(item.id) });
        }
        await checkInChromium(cases.map(item => item.code));
        for (const { id, before } of cases) {
          expect(await state(id)).toEqual(before);
          expect(before).toMatchObject({ status: 'BORRADOR', snapshots: 1, phases: 0, milestones: 0, deliverables: 0,
            ecs: 0, baselines: 0, setup: { wizard_step: 3, methodology_completed: false, validation_completed: false } });
        }
      }, 90_000);
    });

    describe('H02-B3.2: editor de la propuesta en memoria', () => {
      it('edita en Chromium y mantiene inmutables el snapshot, los datos operativos y los permisos', async () => {
        const code = 'PRJ-B32-EDITOR';
        const id = await project(code);
        const input = { templateId: 'tpl-devsecops-continuous-v1', startDate: '2027-01-04', totalDurationDays: 120, estimatedTeamSize: 6 };
        const generated = await preview(id, input);
        expect(generated.status).toBe(201);
        const saved = await confirm(id, input, generated.body.data.metadata.deterministicHash, null);
        expect(saved.status).toBe(200);
        const snapshot = saved.body.data.methodology.snapshot;
        const before = await state(id);
        const read = (cookie: string) => request(app.getHttpServer()).get(projectPath(id) + '/methodology').set('Cookie', cookie);
        expect((await read(pu09RevokedCookie)).status).toBe(200);
        expect((await read(pu09ForeignCookie)).status).toBe(403);
        await checkInChromium([code], userPu09Revoked.email);
        expect((await read(pu09AuthCookie)).body.data.snapshot).toEqual(snapshot);
        expect(await state(id)).toEqual(before);
        expect(before).toMatchObject({ status: 'BORRADOR', snapshots: 1, phases: 0, milestones: 0, deliverables: 0,
          ecs: 0, baselines: 0, setup: { wizard_step: 3, methodology_completed: false, validation_completed: false } });
      }, 90_000);
    });

    describe('H02-B3.3: borrador y confirmación versionada', () => {
      const migration = '202612010001_mimcp_planning_versions';
      const migrate = (suffix = '') => adminPool.query(certMigrationSql(
        fs.readFileSync(path.resolve('../supabase/migrations', migration + suffix + '.sql'), 'utf8'),
      ));
      const setupUrl = (id: string) => projectPath(id) + '/setup';
      const read = (id: string, cookie = pu09AuthCookie) =>
        request(app.getHttpServer()).get(setupUrl(id)).set('Cookie', cookie);
      const save = (id: string, draft: object, cookie = pu09AuthCookie) =>
        request(app.getHttpServer()).patch(setupUrl(id) + '/progress').set('Cookie', cookie).send({ planningDraft: draft });
      const finalize = (id: string, snapshotId: string, draftRevision: string, cookie = pu09AuthCookie) =>
        request(app.getHttpServer()).put(setupUrl(id) + '/step-3').set('Cookie', cookie)
          .send({ planningConfirmation: { snapshotId, draftRevision } });

      async function fixture(suffix: string, templateCode = 'DEVSECOPS') {
        const code = 'PRJ-B33-' + suffix;
        const id = await project(code);
        const template = new MethodologyCatalogService().getTemplateByCode(templateCode)!;
        const input = { templateId: template.id, startDate: '2027-01-04', totalDurationDays: 120, estimatedTeamSize: 6,
          ...(templateCode === 'SCRUM' ? { sprintDurationWeeks: 2, totalCyclesEstimated: 5 } : {}) };
        const generated = await preview(id, input);
        expect(generated.status).toBe(201);
        const plan = generated.body.data;
        const saved = await confirm(id, input, plan.metadata.deterministicHash, null);
        expect(saved.status).toBe(200);
        const snapshotId: string = saved.body.data.methodology.snapshot.id;
        const first = plan.phases[0];
        const proposed: ProposedActivity = { code: 'ACT-' + randomUUID(), name: 'Diagnóstico sintético',
          phaseCode: first.phaseCode, requestedStart: calendarDay(first.startDate), duration: 2, dependencies: [] };
        const activities = [...originalActivities(buildSchedule(plan)), proposed];
        return { id, code, input, plan, snapshotId, proposed, draft: { snapshotId, baseVersion: 0, expectedRevision: null, activities } };
      }

      it('revierte y reaplica la migración incremental con privilegios mínimos', async () => {
        await migrate();
        await migrate();
        const versionTable = async () => (await adminPool.query(
          "SELECT to_regclass('traceflow.project_planning_revision') IS NOT NULL AS planning, to_regclass('traceflow.project_methodology_snapshot') IS NOT NULL AS mimcp",
        )).rows[0];
        expect(await versionTable()).toEqual({ planning: true, mimcp: true });
        const grants = (await appPool.query(`SELECT
          has_table_privilege(current_user, 'traceflow.project_planning_revision', 'INSERT') AS insert,
          has_table_privilege(current_user, 'traceflow.project_planning_revision', 'DELETE') AS delete,
          has_table_privilege(current_user, 'traceflow.project_planning_revision', 'TRUNCATE') AS truncate`)).rows[0];
        expect(grants).toEqual({ insert: true, delete: false, truncate: false });
        await migrate('_rollback');
        await migrate('_rollback');
        expect(await versionTable()).toEqual({ planning: false, mimcp: true });
        await migrate();
        expect(await versionTable()).toEqual({ planning: true, mimcp: true });
      });

      it.each(['CASCADA', 'SCRUM', 'SCRUMBAN', 'DEVSECOPS', 'SDD'])(
        '%s recupera un borrador y avanza al confirmar sin materializar la metodología', async code => {
          const { id, draft, snapshotId } = await fixture(code, code);
          const stored = await save(id, draft);
          expect(stored.status).toBe(200);
          const revision = stored.body.data.planning.draft;
          expect(revision).toMatchObject({ version: null, snapshotId, baseVersion: 0 });
          const reopened = (await read(id)).body.data;
          expect(reopened.planning.draft).toEqual(revision);
          expect(reopened.setup).toMatchObject({ wizard_step: 3, methodology_completed: false });
          const accepted = await finalize(id, snapshotId, revision.id);
          expect(accepted.status).toBe(200);
          expect(accepted.body.data.planning).toMatchObject({ draft: null,
            confirmed: { id: revision.id, snapshotId, version: 1, contentHash: revision.contentHash, activities: revision.activities } });
          expect(await state(id)).toMatchObject({ status: 'BORRADOR', snapshots: 1, phases: 0, milestones: 0,
            deliverables: 0, ecs: 0, baselines: 0, setup: { wizard_step: 4, methodology_completed: true,
              wizard_completed: false, validation_completed: false } });
        },
      );

      it('serializa escritores, deduplica reintentos, preserva el historial e invalida la vigencia al cambiar el snapshot', async () => {
        const { id, input, draft, proposed, snapshotId } = await fixture('CONCURRENTE');
        const initial = { ...draft, activities: [proposed] };
        const competing = { ...draft, activities: [{ ...proposed, name: 'Revisión distinta' }] };
        const replies = await Promise.all([save(id, initial), save(id, competing)]);
        expect(replies.map(response => response.status).sort()).toEqual([200, 409]);
        const index = replies.findIndex(response => response.status === 200);
        const current = replies[index].body.data.planning.draft;
        const retry = await save(id, [initial, competing][index]);
        expect(retry.body.data).toMatchObject({ wasIdempotent: true, planning: { draft: { id: current.id } } });
        const updated = await save(id, { ...initial, expectedRevision: current.id, activities: [{ ...proposed, duration: 3 }] });
        expect(updated.status).toBe(200);
        const next = updated.body.data.planning.draft;
        expect(next.id).not.toBe(current.id);
        expect((await finalize(id, snapshotId, current.id)).status).toBe(409);
        const outcomes = await Promise.all([finalize(id, snapshotId, next.id), finalize(id, snapshotId, next.id)]);
        expect(outcomes.map(response => response.status)).toEqual([200, 200]);
        expect(outcomes.map(response => response.body.data.wasIdempotent).sort()).toEqual([false, true]);
        expect(outcomes[0].body.data.planning.confirmed.id).toBe(next.id);
        const first = outcomes[0].body.data.planning.confirmed;
        expect((await save(id, initial)).status).toBe(409);
        const version2 = await save(id, { ...initial, baseVersion: 1, activities: [{ ...proposed, duration: 4 }] });
        expect(version2.status).toBe(200);
        expect((await finalize(id, snapshotId, version2.body.data.planning.draft.id)).body.data.planning.confirmed.version).toBe(2);
        const historical = (await adminPool.query('SELECT version, activities FROM traceflow.project_planning_revision WHERE id = $1', [first.id])).rows[0];
        expect(historical).toEqual({ version: 1, activities: first.activities });
        await expect(appPool.query('UPDATE traceflow.project_planning_revision SET activities = $1 WHERE id = $2', ['[]', first.id]))
          .rejects.toMatchObject({ code: '23514' });
        const revised = { ...input, startDate: '2027-02-01' };
        const generated = await preview(id, revised);
        expect((await confirm(id, revised, generated.body.data.metadata.deterministicHash, 1)).status).toBe(200);
        const setup = (await read(id)).body.data;
        expect(setup.planning).toMatchObject({ draft: null, confirmed: null });
        expect(setup.planning.snapshotId).not.toBe(snapshotId);
        expect(setup.setup).toMatchObject({ methodology_completed: false, wizard_step: 3 });
        expect((await finalize(id, snapshotId, next.id)).status).toBe(409);
        const count = await adminPool.query('SELECT count(*)::int AS n FROM traceflow.project_planning_revision WHERE snapshot_id = $1 AND version IS NOT NULL', [snapshotId]);
        expect(count.rows[0].n).toBe(2);
      });

      it('rechaza accesos, jerarquías, ciclos, fechas, compuertas editadas y atajos del asistente', async () => {
        const { id, input, proposed, draft, snapshotId, plan } = await fixture('NEGATIVOS');
        const second = { ...proposed, code: 'ACT-' + randomUUID(), name: 'Sucesora' };
        const gate = plan.milestones.find((item: { isFormalGate: boolean }) => item.isFormalGate);
        const invalids = [
          [{ ...proposed, requestedStart: proposed.requestedStart - 1 }],
          [{ ...proposed, duration: 500 }],
          [{ ...proposed, dependencies: ['OTRO-PROYECTO'] }],
          [{ ...proposed, parentCode: second.code }],
          [{ ...proposed, dependencies: [second.code] }, { ...second, parentCode: proposed.code }],
          [proposed, proposed],
          [{ ...proposed, code: gate.milestoneCode }],
          [{ ...proposed, deliverableCode: gate.requiredDeliverables[0] }],
        ];
        for (const activities of invalids) expect((await save(id, { ...draft, activities })).status).toBe(400);
        const stored = await save(id, draft);
        const revision = stored.body.data.planning.draft;
        expect((await read(id, pu09RevokedCookie)).body.data.planning.draft).toBeNull();
        expect((await read(id, pu09ForeignCookie)).status).toBe(403);
        for (const [cookie, status] of [['', 401], [pu09RevokedCookie, 403], [pu09ForeignCookie, 403]] as const) {
          expect((await save(id, draft, cookie)).status).toBe(status);
          expect((await finalize(id, snapshotId, revision.id, cookie)).status).toBe(status);
        }
        const progress = await request(app.getHttpServer()).patch(setupUrl(id) + '/progress')
          .set('Cookie', pu09AuthCookie).send({ wizardStep: 4 });
        const legacy = await request(app.getHttpServer()).put(setupUrl(id) + '/step-3')
          .set('Cookie', pu09AuthCookie).send({ methodology: input });
        expect([progress.status, legacy.status]).toEqual([409, 409]);
        expect((await read(id)).body.data.planning).toMatchObject({ draft: { id: revision.id }, confirmed: null });
        expect((await finalize(id, snapshotId, revision.id)).status).toBe(200);
        const reader = await read(id, pu09RevokedCookie);
        expect(reader.status).toBe(200);
        expect(reader.body.data.planning).toMatchObject({ draft: null, confirmed: { id: revision.id, version: 1 } });
      });

      it('revierte versión y avance si falla la auditoría dentro de la transacción PostgreSQL', async () => {
        const { id, draft, snapshotId } = await fixture('ROLLBACK');
        const revision = (await save(id, draft)).body.data.planning.draft;
        const before = await state(id);
        const audit = app.get(AuditService);
        const log = audit.logEvent.bind(audit);
        const fail = vi.spyOn(audit, 'logEvent').mockImplementation(async (event, client) => {
          if (event.eventCode === 'PROJECT_PLANNING_CONFIRMED') await client.query('SELECT 1/0');
          return log(event, client);
        });
        try {
          expect((await finalize(id, snapshotId, revision.id)).status).toBe(500);
        } finally {
          fail.mockRestore();
        }
        expect(await state(id)).toEqual(before);
        expect((await read(id)).body.data.planning).toMatchObject({ draft: { id: revision.id }, confirmed: null });
        expect((await finalize(id, snapshotId, revision.id)).status).toBe(200);
      });

      it('guarda, recarga y confirma desde el asistente, y consulta el resultado en la ficha Chromium', async () => {
        const { id, code, snapshotId } = await fixture('INTERFAZ');
        await checkInChromium([code]);
        expect((await read(id)).body.data.planning).toMatchObject({ draft: null, confirmed: { snapshotId, version: 1 } });
        expect(await state(id)).toMatchObject({ status: 'BORRADOR', snapshots: 1, ecs: 0, baselines: 0,
          setup: { wizard_step: 4, methodology_completed: true, validation_completed: false } });
      }, 90_000);
    });

    describe('H02-B4.1: directorio de integrantes', () => {
      const code = 'PRJ-B41-DIRECTORIO';
      let id: string;
      const people = [
        { code: 'USR-B41-01', name: 'Inés Torres', role: 6, account: 'ACTIVE', member: 'ACTIVE', org: orgExodoId },
        { code: 'USR-B41-02', name: 'Mateo Núñez', role: 7, account: 'ACTIVE', member: 'ACTIVE', org: orgExodoId },
        { code: 'USR-B41-03', name: 'Sofía Rojas', role: 3, account: 'ACTIVE', member: 'ACTIVE', org: orgExodoId },
        { code: 'USR-B41-04', name: 'Cuenta suspendida', role: 6, account: 'SUSPENDED', member: 'ACTIVE', org: orgExodoId },
        { code: 'USR-B41-05', name: 'Membresía suspendida', role: 6, account: 'ACTIVE', member: 'SUSPENDED', org: orgExodoId },
        { code: 'USR-B41-06', name: 'Cuenta externa', role: 6, account: 'ACTIVE', member: 'ACTIVE', org: orgIncaId },
        { code: 'USR-B41-07', name: 'Administración exclusiva', role: 8, account: 'ACTIVE', member: 'ACTIVE', org: orgExodoId },
        { code: 'USR-B41-08', name: 'Julia Prado', role: 2, account: 'ACTIVE', member: 'ACTIVE', org: orgExodoId },
      ].map(person => ({ ...person, id: randomUUID() }));
      const directory = (cookie = pu09AuthCookie) => request(app.getHttpServer())
        .get(projectPath(code) + '/team-directory').set('Cookie', cookie);
      beforeAll(async () => {
        id = await project(code);
        const other = await project('PRJ-B41-OTRO');
        const input = { templateId: 'tpl-devsecops-continuous-v1', startDate: '2027-01-04', totalDurationDays: 90 };
        const generated = await preview(id, input);
        expect(generated.status).toBe(201);
        expect((await confirm(id, input, generated.body.data.metadata.deterministicHash, null)).status).toBe(200);
        for (const person of people) {
          await adminPool.query(`INSERT INTO traceflow.app_user (id,code,username,email,full_name,password_hash,position,status)
            SELECT $1,$2::text,lower($2::text),lower($2::text)||'@example.invalid',$3,password_hash,'Área técnica',$4
            FROM traceflow.app_user WHERE id=$5`, [person.id, person.code, person.name, person.account, userPu09Authorized.id]);
          await adminPool.query("INSERT INTO traceflow.user_role_assignment (user_id,role_id,status) VALUES ($1,$2,'ACTIVE')",
            [person.id, person.role]);
          await adminPool.query('INSERT INTO traceflow.organization_member (organization_id,user_id,status) VALUES ($1,$2,$3)',
            [person.org, person.id, person.member]);
        }
        await adminPool.query(`INSERT INTO traceflow.project_team_role (project_id,user_id,role_id,functional_title,assigned_by)
          VALUES ($1,$2,3,'Arquitectura de seguridad',$3)`, [id, people[2].id, userPu09Authorized.id]);
        await adminPool.query('INSERT INTO traceflow.user_project_assignment (project_id,user_id,assigned_by) VALUES ($1,$2,$3)',
          [id, people[7].id, userPu09Authorized.id]);
        await adminPool.query(`INSERT INTO traceflow.user_invitation (channel,email,organization_id,project_id,intended_role_id,invited_by,status,expires_at)
          VALUES ('EMAIL','plataforma@example.invalid',$1,$2,6,$3,'PENDING',NULL),
                 ('EMAIL','expired@example.invalid',$1,$2,6,$3,'PENDING',now() - interval '1 day'),
                 ('EMAIL','cancelled@example.invalid',$1,$2,6,$3,'CANCELLED',NULL),
                 ('EMAIL','other-project@example.invalid',$1,$4,6,$3,'PENDING',NULL),
                 ('EMAIL','cross-org@example.invalid',$5,$2,6,$3,'PENDING',NULL)`,
          [orgExodoId, id, userPu09Authorized.id, other, orgIncaId]);
      });

      it('distingue integrantes y candidatos activos con perfiles registrados y sugerencias del snapshot', async () => {
        const result = await directory();
        expect(result.status).toBe(200);
        const data = result.body.data;
        expect(data.project).toMatchObject({ id, code });
        expect(data.candidates.filter((person: { code: string }) => person.code.startsWith('USR-B41-')))
          .toMatchObject([
            { id: people[0].id, position: 'Área técnica', profiles: ['PU-06'], competencies: null },
            { id: people[1].id, profiles: ['PU-07'], competencies: null },
          ]);
        expect(data.members).toEqual(expect.arrayContaining([
          expect.objectContaining({ id: people[2].id, roles: [{ profile: 'PU-03', title: 'Arquitectura de seguridad' }] }),
          expect.objectContaining({ id: people[7].id, projectAssigned: true, roles: [] }),
        ]));
        expect(data.responsibilities).toEqual(expect.arrayContaining([
          expect.objectContaining({ name: 'Ingeniero de Software Seguro', profile: 'PU-06' }),
        ]));
        expect(JSON.stringify(data)).not.toMatch(/password_hash|token|invited_by/);
      });

      it('aísla invitaciones vigentes y deniega a perfiles ajenos al responsable', async () => {
        expect((await directory()).body.data.invitations).toMatchObject([
          { channel: 'EMAIL', recipient: 'plataforma@example.invalid', intendedProfile: 'PU-06' },
        ]);
        for (const [cookie, status] of [['', 401], [pu09RevokedCookie, 403], [pu09ForeignCookie, 403], [pu01StakeholderCookie, 403]] as const) {
          const response = await directory(cookie);
          expect(response.status).toBe(status);
          expect(response.body.data).toBeUndefined();
        }
      });

      it('recorre Paso 2 y ficha en Chromium con selección temporal y sin escrituras', async () => {
        const before = await state(id);
        const invitations = () => adminPool.query('SELECT id,status,updated_at FROM traceflow.user_invitation WHERE project_id=$1 ORDER BY id', [id]);
        const beforeInvitations = (await invitations()).rows;
        await checkInChromium([code]);
        expect(await state(id)).toEqual(before);
        expect((await invitations()).rows).toEqual(beforeInvitations);
      }, 90_000);
    });

    describe('H02-B4.2: roles y responsabilidades del equipo', () => {
      const code = 'PRJ-B42-EQUIPO';
      const noMetCode = 'PRJ-B42-SIN-MET';
      let id: string;
      const people = [
        { code: 'USR-B42-01', name: 'Inés Torres', role: 6, account: 'ACTIVE', member: 'ACTIVE', org: orgExodoId },
        { code: 'USR-B42-02', name: 'Mateo Núñez', role: 7, account: 'ACTIVE', member: 'ACTIVE', org: orgExodoId },
        { code: 'USR-B42-03', name: 'Sofía Rojas', role: 3, account: 'ACTIVE', member: 'ACTIVE', org: orgExodoId },
      ].map(person => ({ ...person, id: randomUUID() }));
      const directory = (targetCode = code, cookie = pu09AuthCookie) => request(app.getHttpServer())
        .get(projectPath(targetCode) + '/team-directory').set('Cookie', cookie);
      beforeAll(async () => {
        id = await project(code);
        await project(noMetCode);
        const input = { templateId: 'tpl-devsecops-continuous-v1', startDate: '2027-01-04', totalDurationDays: 90 };
        const generated = await preview(id, input);
        expect(generated.status).toBe(201);
        expect((await confirm(id, input, generated.body.data.metadata.deterministicHash, null)).status).toBe(200);
        for (const person of people) {
          await adminPool.query(`INSERT INTO traceflow.app_user (id,code,username,email,full_name,password_hash,position,status)
            SELECT $1,$2::text,lower($2::text),lower($2::text)||'@example.invalid',$3,password_hash,'Área técnica',$4
            FROM traceflow.app_user WHERE id=$5`, [person.id, person.code, person.name, person.account, userPu09Authorized.id]);
          await adminPool.query("INSERT INTO traceflow.user_role_assignment (user_id,role_id,status) VALUES ($1,$2,'ACTIVE')",
            [person.id, person.role]);
          await adminPool.query('INSERT INTO traceflow.organization_member (organization_id,user_id,status) VALUES ($1,$2,$3)',
            [person.org, person.id, person.member]);
        }
        await adminPool.query(`INSERT INTO traceflow.project_team_role (project_id,user_id,role_id,functional_title,assigned_by)
          VALUES ($1,$2,3,'Arquitectura de seguridad',$3)`, [id, people[2].id, userPu09Authorized.id]);
      });

      it('expone responsabilidades, entregables RACI y actividades del snapshot vigente para configurar roles', async () => {
        const result = await directory(code);
        expect(result.status).toBe(200);
        const data = result.body.data;
        expect(data.methodology).toMatchObject({ code: 'DEVSECOPS', version: 1 });
        expect(data.responsibilities).toEqual(expect.arrayContaining([
          expect.objectContaining({ id: 'SECURITY_CHAMPION', profile: 'PU-03', isMandatory: true, canBeShared: false }),
        ]));
        expect(data.deliverables.length).toBeGreaterThan(0);
        expect(data.deliverables[0]).toMatchObject({
          code: expect.any(String),
          raci: expect.objectContaining({ accountable: expect.any(String), responsible: expect.any(Array) }),
        });
        expect(data.activities.length).toBeGreaterThan(0);
      });

      it('permite consultar el directorio sin metodología confirmada sin bloquear el equipo', async () => {
        const result = await directory(noMetCode);
        expect(result.status).toBe(200);
        expect(result.body.data.methodology).toBeNull();
        expect(result.body.data.responsibilities).toEqual([]);
        expect(result.body.data.deliverables).toEqual([]);
        expect(result.body.data.activities).toEqual([]);
        expect(result.body.data.candidates.some((item: { code: string }) => item.code === 'USR-B42-01')).toBe(true);
      });

      it('configura roles temporales, RACI, SoD y avisos en Chromium sin persistir ni conceder privilegios', async () => {
        const before = await state(id);
        const rolesBefore = await adminPool.query(
          'SELECT user_id,role_id,status FROM traceflow.user_role_assignment WHERE user_id = ANY($1) ORDER BY user_id,role_id',
          [people.map(person => person.id)],
        );
        await checkInChromium([code, noMetCode]);
        expect(await state(id)).toEqual(before);
        const rolesAfter = await adminPool.query(
          'SELECT user_id,role_id,status FROM traceflow.user_role_assignment WHERE user_id = ANY($1) ORDER BY user_id,role_id',
          [people.map(person => person.id)],
        );
        expect(rolesAfter.rows).toEqual(rolesBefore.rows);
      }, 90_000);
    });

    describe('H02-B4.3: persistencia y confirmación del equipo', () => {
      const code = 'PRJ-B43-EQUIPO';
      const noMetCode = 'PRJ-B43-SIN-MET';
      const migration = '202612010002_mimcp_team_versions';
      const migrateFile = (file: string) => adminPool.query(certMigrationSql(
        fs.readFileSync(path.resolve('../supabase/migrations', file + '.sql'), 'utf8'),
      ));
      const people = [
        { code: 'USR-B43-01', name: 'Inés Torres', roles: [6], account: 'ACTIVE', member: 'ACTIVE', org: orgExodoId },
        { code: 'USR-B43-02', name: 'Mateo Núñez', roles: [7], account: 'ACTIVE', member: 'ACTIVE', org: orgExodoId },
        { code: 'USR-B43-03', name: 'Sofía Rojas', roles: [3], account: 'ACTIVE', member: 'ACTIVE', org: orgExodoId },
        { code: 'USR-B43-04', name: 'Cuenta inactiva', roles: [6], account: 'SUSPENDED', member: 'ACTIVE', org: orgExodoId },
        { code: 'USR-B43-05', name: 'Cuenta externa', roles: [6], account: 'ACTIVE', member: 'ACTIVE', org: orgIncaId },
        { code: 'USR-B43-06', name: 'Lucía Vega', roles: [1, 2], account: 'ACTIVE', member: 'ACTIVE', org: orgExodoId },
        { code: 'USR-B43-07', name: 'Admin Global', roles: [8], account: 'ACTIVE', member: 'ACTIVE', org: orgExodoId },
      ].map(person => ({ ...person, id: randomUUID() }));

      let projectId: string;
      let snapshotId: string;
      let planningRevisionId: string;
      let noMetId: string;

      const directory = (target = code, cookie = pu09AuthCookie) =>
        request(app.getHttpServer()).get(projectPath(target) + '/team-directory').set('Cookie', cookie);
      const saveDraft = (target: string, teamDraft: object, cookie = pu09AuthCookie) =>
        request(app.getHttpServer()).patch(projectPath(target) + '/setup/progress').set('Cookie', cookie).send({ teamDraft });
      const confirmTeam = (target: string, teamConfirmation: object, cookie = pu09AuthCookie) =>
        request(app.getHttpServer()).put(projectPath(target) + '/setup/step-2').set('Cookie', cookie).send({ teamConfirmation });

      beforeAll(async () => {
        await migrateFile('202612010001_mimcp_planning_versions');
        await migrateFile(migration);
        for (const person of people) {
          await adminPool.query(`INSERT INTO traceflow.app_user (id,code,username,email,full_name,password_hash,position,status)
            SELECT $1,$2::text,lower($2::text),lower($2::text)||'@example.invalid',$3,password_hash,'Área técnica',$4
            FROM traceflow.app_user WHERE id=$5`, [person.id, person.code, person.name, person.account, userPu09Authorized.id]);
          for (const roleId of person.roles) {
            await adminPool.query("INSERT INTO traceflow.user_role_assignment (user_id,role_id,status) VALUES ($1,$2,'ACTIVE')",
              [person.id, roleId]);
          }
          await adminPool.query('INSERT INTO traceflow.organization_member (organization_id,user_id,status) VALUES ($1,$2,$3)',
            [person.org, person.id, person.member]);
        }

        projectId = await project(code);
        noMetId = await project(noMetCode);
        const input = { templateId: 'tpl-devsecops-continuous-v1', startDate: '2027-01-04', totalDurationDays: 90 };
        const generated = await preview(projectId, input);
        expect(generated.status).toBe(201);
        const confirmedMethod = await confirm(projectId, input, generated.body.data.metadata.deterministicHash, null);
        expect(confirmedMethod.status).toBe(200);
        snapshotId = confirmedMethod.body.data.methodology.snapshot.id;
        const planActs = originalActivities(buildSchedule(generated.body.data));
        const savedPlan = await request(app.getHttpServer()).patch(projectPath(projectId) + '/setup/progress')
          .set('Cookie', pu09AuthCookie).send({ planningDraft: { snapshotId, baseVersion: 0, expectedRevision: null, activities: planActs } });
        expect(savedPlan.status).toBe(200);
        const confirmedPlan = await request(app.getHttpServer()).put(projectPath(projectId) + '/setup/step-3')
          .set('Cookie', pu09AuthCookie).send({ planningConfirmation: { snapshotId, draftRevision: savedPlan.body.data.planning.draft.id } });
        expect(confirmedPlan.status).toBe(200);
        planningRevisionId = confirmedPlan.body.data.planning.confirmed.id;
        await adminPool.query(`INSERT INTO traceflow.project_team_role (project_id,user_id,role_id,functional_title,assigned_by)
          VALUES ($1,$2,3,'Arquitectura de seguridad',$3)`, [projectId, people[2].id, userPu09Authorized.id]);
      });

      it('revierte y reaplica la migración incremental con privilegios mínimos', async () => {
        await migrateFile(migration);
        await migrateFile(migration);
        const reg = async () => (await adminPool.query(
          "SELECT to_regclass('traceflow.project_team_revision') IS NOT NULL AS team, to_regclass('traceflow.project_planning_revision') IS NOT NULL AS planning",
        )).rows[0];
        expect(await reg()).toEqual({ team: true, planning: true });
        const grants = (await appPool.query(`SELECT
          has_table_privilege(current_user, 'traceflow.project_team_revision', 'INSERT') AS insert,
          has_table_privilege(current_user, 'traceflow.project_team_revision', 'DELETE') AS delete,
          has_table_privilege(current_user, 'traceflow.project_team_revision', 'TRUNCATE') AS truncate`)).rows[0];
        expect(grants).toEqual({ insert: true, delete: false, truncate: false });
        await migrateFile(migration + '_rollback');
        await migrateFile(migration + '_rollback');
        expect(await reg()).toEqual({ team: false, planning: true });
        await migrateFile(migration);
        expect(await reg()).toEqual({ team: true, planning: true });
      });

      it('valida RBAC, SoD, perfiles efectivos, duplicidades, referencias e impide bypass en endpoints históricos', async () => {
        const dir = (await directory(code)).body.data;
        const actCode = dir.activities[0].code;
        const delivCode = dir.deliverables[0].code;

        const basePayload = (assignments: object[], invitations: object[] = []) => ({
          snapshotId, planningRevisionId, baseVersion: 0, expectedRevision: null, assignments, invitations,
        });

        for (const [cookie, status] of [['', 401], [pu09RevokedCookie, 403], [pu09ForeignCookie, 403], [pu01StakeholderCookie, 403]] as const) {
          expect((await saveDraft(code, basePayload([{
            userId: people[0].id, roleCodes: ['PU-06'], responsibilityIds: [], activityCodes: [], deliverableLinks: [],
          }]), cookie)).status).toBe(status);
        }

        // Perfil no efectivo (no concede privilegios), SoD PU-06+PU-07, PU-01+PU-02, PU-08, inactiva, externa
        for (const [assignments, expected] of [
          [[{ userId: people[0].id, roleCodes: ['PU-03'], responsibilityIds: [], activityCodes: [], deliverableLinks: [] }], 403],
          [[{ userId: people[0].id, roleCodes: ['PU-06', 'PU-07'], responsibilityIds: [], activityCodes: [], deliverableLinks: [] }], 403],
          [[{ userId: people[5].id, roleCodes: ['PU-01', 'PU-02'], responsibilityIds: [], activityCodes: [], deliverableLinks: [] }], 400],
          [[{ userId: people[6].id, roleCodes: ['PU-08'], responsibilityIds: [], activityCodes: [], deliverableLinks: [] }], 403],
          [[{ userId: people[3].id, roleCodes: ['PU-06'], responsibilityIds: [], activityCodes: [], deliverableLinks: [] }], 400],
          [[{ userId: people[4].id, roleCodes: ['PU-06'], responsibilityIds: [], activityCodes: [], deliverableLinks: [] }], 403],
          [[
            { userId: people[2].id, roleCodes: ['PU-03'], responsibilityIds: ['SECURITY_CHAMPION'], activityCodes: [], deliverableLinks: [] },
            { userId: people[0].id, roleCodes: ['PU-06'], responsibilityIds: ['SECURITY_CHAMPION'], activityCodes: [], deliverableLinks: [] },
          ], 400],
          [[
            { userId: people[2].id, roleCodes: ['PU-03'], responsibilityIds: [], activityCodes: [], deliverableLinks: [{ deliverableCode: delivCode, raciRole: 'ACCOUNTABLE' }] },
            { userId: people[0].id, roleCodes: ['PU-06'], responsibilityIds: [], activityCodes: [], deliverableLinks: [{ deliverableCode: delivCode, raciRole: 'ACCOUNTABLE' }] },
          ], 400],
          [[{ userId: people[0].id, roleCodes: ['PU-06'], responsibilityIds: ['INEXISTENTE'], activityCodes: [], deliverableLinks: [] }], 400],
          [[{ userId: people[0].id, roleCodes: ['PU-06'], responsibilityIds: [], activityCodes: ['ACT-INEXISTENTE'], deliverableLinks: [] }], 400],
          [[{ userId: people[0].id, roleCodes: ['PU-06'], responsibilityIds: [], activityCodes: [actCode], deliverableLinks: [{ deliverableCode: 'DEL-NO', raciRole: 'RESPONSIBLE' }] }], 400],
        ] as [object[], number][]) {
          const res = await saveDraft(code, basePayload(assignments));
          expect(res.status).toBe(expected);
        }

        // Invitación prohibida PU-08 y PU-09
        expect((await saveDraft(code, basePayload([], [{ channel: 'EMAIL', recipient: 'x@example.invalid', intendedProfile: 'PU-08' }]))).status).toBe(403);
        expect((await saveDraft(code, basePayload([], [{ channel: 'EMAIL', recipient: 'x@example.invalid', intendedProfile: 'PU-09' }]))).status).toBe(400);

        // Bypass históricos bloqueados
        expect((await request(app.getHttpServer()).put(projectPath(code) + '/setup/step-2')
          .set('Cookie', pu09AuthCookie).send({ members: [{ userId: people[0].id, roleIdOrCode: 'PU-06' }] })).status).toBe(409);
        expect((await request(app.getHttpServer()).patch(projectPath(code) + '/setup/progress')
          .set('Cookie', pu09AuthCookie).send({ wizardStep: 3, draftPayload: { team_completed: true } })).status).toBe(400);
        expect((await request(app.getHttpServer()).patch(projectPath(code) + '/setup/progress')
          .set('Cookie', pu09AuthCookie).send({ wizardStep: 5 })).status).toBe(409);
        const bypassId = await project('PRJ-B43-BYPASS');
        const directMember = await request(app.getHttpServer()).post(projectPath(bypassId) + '/team-members')
          .set('Cookie', pu09AuthCookie).send({ userId: people[0].id, roleIdOrCode: 'PU-06' });
        expect(directMember.status).toBe(201);
        expect((await state(bypassId)).setup.team_completed).toBe(false);
        // PU-06 ya asignado -> PU-07 en mismo usuario debe ser rechazado por SoD
        expect((await request(app.getHttpServer()).post(projectPath(bypassId) + '/team-members')
          .set('Cookie', pu09AuthCookie).send({ userId: people[0].id, roleIdOrCode: 'PU-07' })).status).toBe(400);
        await request(app.getHttpServer()).patch(projectPath(bypassId) + `/team-members/${directMember.body.data.id}/status`)
          .set('Cookie', pu09AuthCookie).send({ status: 'INACTIVE' });
      });

      it('serializa concurrencia, revierte ante fallo de auditoría y revalida al cambiar metodología, planificación o permisos', async () => {
        const revCode = 'PRJ-B43-REVAL';
        const revId = await project(revCode);
        const input = { templateId: 'tpl-devsecops-continuous-v1', startDate: '2027-01-04', totalDurationDays: 90 };
        const gen = await preview(revId, input);
        const conf = await confirm(revId, input, gen.body.data.metadata.deterministicHash, null);
        const snap1 = conf.body.data.methodology.snapshot.id as string;

        const d1 = {
          snapshotId: snap1, planningRevisionId: null, baseVersion: 0, expectedRevision: null,
          assignments: [{ userId: people[0].id, roleCodes: ['PU-06'], responsibilityIds: ['SECURE_DEVELOPER'], activityCodes: [], deliverableLinks: [] }],
          invitations: [{ channel: 'EMAIL', recipient: 'concurrencia@example.invalid', intendedProfile: 'PU-07' }],
        };
        const d2 = { ...d1, invitations: [{ channel: 'EMAIL', recipient: 'otra@example.invalid', intendedProfile: 'PU-07' }] };
        const replies = await Promise.all([saveDraft(revId, d1), saveDraft(revId, d2)]);
        expect(replies.map(r => r.status).sort()).toEqual([200, 409]);
        const winIdx = replies.findIndex(r => r.status === 200);
        const draftId = replies[winIdx].body.data.teamConfig.draft.id as string;
        const retry = await saveDraft(revId, [d1, d2][winIdx]);
        expect(retry.body.data.wasIdempotent).toBe(true);

        // Fallo de auditoría revierte transacción completa
        const audit = app.get(AuditService);
        const log = audit.logEvent.bind(audit);
        const failSpy = vi.spyOn(audit, 'logEvent').mockImplementation(async (event, client) => {
          if (event.eventCode === 'PROJECT_TEAM_CONFIRMED') await client.query('SELECT 1/0');
          return log(event, client);
        });
        try {
          expect((await confirmTeam(revId, { snapshotId: snap1, planningRevisionId: null, draftRevision: draftId })).status).toBe(500);
        } finally {
          failSpy.mockRestore();
        }
        expect((await state(revId)).setup.team_completed).toBe(false);
        expect((await adminPool.query('SELECT count(*)::int AS n FROM traceflow.user_invitation WHERE project_id=$1', [revId])).rows[0].n).toBe(0);

        // Confirmación válida + idempotencia
        const okConfirm = await confirmTeam(revId, { snapshotId: snap1, planningRevisionId: null, draftRevision: draftId });
        expect(okConfirm.status).toBe(200);
        expect(okConfirm.body.data.setup.team_completed).toBe(true);
        const okRetry = await confirmTeam(revId, { snapshotId: snap1, planningRevisionId: null, draftRevision: draftId });
        expect(okRetry.status).toBe(200);
        expect(okRetry.body.data.wasIdempotent).toBe(true);

        // Inmutabilidad de revisión confirmada
        await expect(appPool.query(
          "UPDATE traceflow.project_team_revision SET content_hash = repeat('0', 64) WHERE id = $1", [draftId],
        )).rejects.toThrow(/inmutable/i);

        // Revalidación por cambio metodológico
        const input2 = { templateId: 'tpl-waterfall-v1', startDate: '2027-01-04', totalDurationDays: 100 };
        const gen2 = await preview(revId, input2);
        expect(gen2.status).toBe(201);
        const conf2 = await confirm(revId, input2, gen2.body.data.metadata.deterministicHash, 1);
        expect(conf2.status).toBe(200);
        const afterMeth = (await directory(revId)).body.data;
        expect(afterMeth.completedSteps).not.toContain(2);
        expect(afterMeth.teamConfig.revalidation.required).toBe(true);

        // Reconfirmar sobre snapshot 2 y luego invalidar por cambio de planificación
        const snap2 = conf2.body.data.methodology.snapshot.id as string;
        const s2Draft = await saveDraft(revId, {
          snapshotId: snap2, planningRevisionId: null, baseVersion: 1, expectedRevision: null,
          assignments: [{ userId: people[0].id, roleCodes: ['PU-06'], responsibilityIds: [], activityCodes: [], deliverableLinks: [] }],
          invitations: [],
        });
        expect(s2Draft.status).toBe(200);
        expect((await confirmTeam(revId, {
          snapshotId: snap2, planningRevisionId: null, draftRevision: s2Draft.body.data.teamConfig.draft.id,
        })).status).toBe(200);
        const planActs2 = originalActivities(buildSchedule(gen2.body.data));
        const pDraft = await request(app.getHttpServer()).patch(projectPath(revId) + '/setup/progress')
          .set('Cookie', pu09AuthCookie).send({ planningDraft: { snapshotId: snap2, baseVersion: 0, expectedRevision: null, activities: planActs2 } });
        expect(pDraft.status).toBe(200);
        expect((await request(app.getHttpServer()).put(projectPath(revId) + '/setup/step-3')
          .set('Cookie', pu09AuthCookie).send({ planningConfirmation: { snapshotId: snap2, draftRevision: pDraft.body.data.planning.draft.id } })).status).toBe(200);
        const afterPlan = (await directory(revId)).body.data;
        expect(afterPlan.teamConfig.revalidation.required).toBe(true);
        expect(afterPlan.completedSteps).not.toContain(2);

        // Revalidación por revocación de permisos del integrante
        const snap2PlanId = afterPlan.teamConfig.planningRevisionId;
        const s3Draft = await saveDraft(revId, {
          snapshotId: snap2, planningRevisionId: snap2PlanId, baseVersion: 2, expectedRevision: null,
          assignments: [{ userId: people[0].id, roleCodes: ['PU-06'], responsibilityIds: [], activityCodes: [], deliverableLinks: [] }],
          invitations: [],
        });
        expect((await confirmTeam(revId, {
          snapshotId: snap2, planningRevisionId: snap2PlanId, draftRevision: s3Draft.body.data.teamConfig.draft.id,
        })).status).toBe(200);
        await adminPool.query("UPDATE traceflow.user_role_assignment SET status='REVOKED' WHERE user_id=$1", [people[0].id]);
        const afterPerm = (await directory(revId)).body.data;
        expect(afterPerm.teamConfig.revalidation.required).toBe(true);
        expect(afterPerm.completedSteps).not.toContain(2);
        await adminPool.query("UPDATE traceflow.user_role_assignment SET status='ACTIVE' WHERE user_id=$1", [people[0].id]);
      });

      it('guarda, recupera y confirma equipo en Chromium y sin metodología sin escalar permisos', async () => {
        const rolesBefore = await adminPool.query(
          'SELECT user_id,role_id,status FROM traceflow.user_role_assignment WHERE user_id = ANY($1) ORDER BY user_id,role_id',
          [people.map(person => person.id)],
        );
        await checkInChromium([code, noMetCode]);
        const rolesAfter = await adminPool.query(
          'SELECT user_id,role_id,status FROM traceflow.user_role_assignment WHERE user_id = ANY($1) ORDER BY user_id,role_id',
          [people.map(person => person.id)],
        );
        expect(rolesAfter.rows).toEqual(rolesBefore.rows);

        const prjState = await state(projectId);
        expect(prjState.setup.team_completed).toBe(true);
        expect(prjState.roles).toBe(3); // Sofía PU-03, Inés PU-06, Mateo PU-07 (sin PU-09 en project_team_role)

        const invs = await adminPool.query(
          "SELECT channel,email,github_username,status FROM traceflow.user_invitation WHERE project_id=$1 ORDER BY channel",
          [projectId],
        );
        expect(invs.rows).toEqual([
          { channel: 'EMAIL', email: 'externo-qa@example.invalid', github_username: null, status: 'PENDING' },
          { channel: 'GITHUB', email: null, github_username: 'dev-colaborador', status: 'PENDING' },
        ]);
        const inviteesAsUsers = await adminPool.query(
          "SELECT count(*)::int AS n FROM traceflow.app_user WHERE email='externo-qa@example.invalid' OR github_username='dev-colaborador'",
        );
        expect(inviteesAsUsers.rows[0].n).toBe(0);

        const noMetDir = (await directory(noMetCode)).body.data;
        expect(noMetDir.completedSteps).toContain(2);
        expect(noMetDir.teamConfig.confirmed.config.coverage.evaluationStatus).toBe('NOT_EVALUABLE_NO_METHODOLOGY');
      }, 90_000);
    });

    describe('H02-B5.1: directorio de entregables', () => {
      const devsecopsCode = 'PRJ-B51-DEVSECOPS';
      const noMetCode = 'PRJ-B51-SIN-MET';
      const pu08User = { id: randomUUID(), code: 'USR-B51-ADM', name: 'Admin B51', email: 'usr-b51-adm@exodo.pe' };
      const unassignedUser = { id: randomUUID(), code: 'USR-B51-NOASIG', name: 'No Asignado B51', email: 'usr-b51-noasig@exodo.pe' };
      const assignedReader = { id: randomUUID(), code: 'USR-B51-DEV', name: 'Sofía B51', email: 'usr-b51-dev@exodo.pe' };

      let pu08Cookie = '';
      let unassignedCookie = '';
      let readerCookie = '';
      let devsecopsId = '';
      let noMetId = '';

      const delivDir = (target: string, cookie = pu09AuthCookie) =>
        request(app.getHttpServer()).get(projectPath(target) + '/deliverables-directory').set('Cookie', cookie);

      beforeAll(async () => {
        await migrateFileB51();
        for (const [u, roleId] of [[pu08User, 8], [unassignedUser, 6], [assignedReader, 3]] as const) {
          await adminPool.query(`INSERT INTO traceflow.app_user (id,code,username,email,full_name,password_hash,position,status)
            SELECT $1,$2::text,lower($2::text),$3,$4,password_hash,'Área técnica','ACTIVE'
            FROM traceflow.app_user WHERE id=$5`, [u.id, u.code, u.email, u.name, userPu09Authorized.id]);
          await adminPool.query("INSERT INTO traceflow.user_role_assignment (user_id,role_id,status) VALUES ($1,$2,'ACTIVE')", [u.id, roleId]);
          await adminPool.query("INSERT INTO traceflow.organization_member (organization_id,user_id,status) VALUES ($1,$2,'ACTIVE')", [orgExodoId, u.id]);
        }
        const login = async (email: string, roleId: string) => {
          const res = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email, password: testPassword, requestedRoleId: roleId });
          expect(res.status).toBe(200);
          return res.headers['set-cookie']?.[0] || '';
        };
        pu08Cookie = await login(pu08User.email, 'PU-08');
        unassignedCookie = await login(unassignedUser.email, 'PU-06');
        readerCookie = await login(assignedReader.email, 'PU-03');

        devsecopsId = await project(devsecopsCode);
        noMetId = await project(noMetCode);

        const tpl = new MethodologyCatalogService().getTemplateByCode('DEVSECOPS')!;
        const input = { templateId: tpl.id, startDate: '2027-01-04', totalDurationDays: 90 };
        const gen = await preview(devsecopsId, input);
        expect(gen.status).toBe(201);
        const confMethod = await confirm(devsecopsId, input, gen.body.data.metadata.deterministicHash, null);
        expect(confMethod.status).toBe(200);
        const snapId = confMethod.body.data.methodology.snapshot.id as string;

        const planActs = originalActivities(buildSchedule(gen.body.data));
        const pDraft = await request(app.getHttpServer()).patch(projectPath(devsecopsId) + '/setup/progress')
          .set('Cookie', pu09AuthCookie).send({ planningDraft: { snapshotId: snapId, baseVersion: 0, expectedRevision: null, activities: planActs } });
        expect(pDraft.status).toBe(200);
        const pConf = await request(app.getHttpServer()).put(projectPath(devsecopsId) + '/setup/step-3')
          .set('Cookie', pu09AuthCookie).send({ planningConfirmation: { snapshotId: snapId, draftRevision: pDraft.body.data.planning.draft.id } });
        expect(pConf.status).toBe(200);
        const planRevId = pConf.body.data.planning.confirmed.id as string;

        const tDraft = await request(app.getHttpServer()).patch(projectPath(devsecopsId) + '/setup/progress')
          .set('Cookie', pu09AuthCookie).send({
            teamDraft: {
              snapshotId: snapId,
              planningRevisionId: planRevId,
              baseVersion: 0,
              expectedRevision: null,
              assignments: [
                {
                  userId: userPu09Authorized.id,
                  roleCodes: [],
                  responsibilityIds: ['DEVSECOPS_LEAD', 'PLATFORM_ENGINEER'],
                  activityCodes: [],
                  deliverableLinks: [{ deliverableCode: 'DEL-THREAT-MODEL', raciRole: 'ACCOUNTABLE' }],
                },
                {
                  userId: assignedReader.id,
                  roleCodes: ['PU-03'],
                  responsibilityIds: ['SECURITY_CHAMPION'],
                  activityCodes: [],
                  deliverableLinks: [{ deliverableCode: 'DEL-THREAT-MODEL', raciRole: 'RESPONSIBLE' }],
                },
              ],
              invitations: [],
            },
          });
        expect(tDraft.status).toBe(200);
        expect((await request(app.getHttpServer()).put(projectPath(devsecopsId) + '/setup/step-2')
          .set('Cookie', pu09AuthCookie).send({
            teamConfirmation: { snapshotId: snapId, planningRevisionId: planRevId, draftRevision: tDraft.body.data.teamConfig.draft.id },
          })).status).toBe(200);

        // Registro oficial vinculado con fecha distinta para comprobar diferenciación + inconsistencia
        await adminPool.query(
          `INSERT INTO traceflow.project_deliverable (project_id,code,name,description,expected_type,status,responsible_user_id,target_date)
           VALUES ($1,'DEL-PIPELINE-CFG','Configuración CI/CD','Oficial','TECHNICAL_DOCUMENT','ACCEPTED',$2,'2028-01-15'),
                  ($3,'ENT-HIST-01','Acta heredada sin metodología','Oficial histórico','TECHNICAL_DOCUMENT','PENDING',NULL,'2027-02-01')`,
          [devsecopsId, assignedReader.id, noMetId],
        );
      });

      async function migrateFileB51() {
        for (const f of ['202612010001_mimcp_planning_versions', '202612010002_mimcp_team_versions']) {
          await adminPool.query(certMigrationSql(fs.readFileSync(path.resolve('../supabase/migrations', f + '.sql'), 'utf8')));
        }
      }

      it.each(['CASCADA', 'SCRUM', 'SCRUMBAN', 'DEVSECOPS', 'SDD'] as const)(
        'recupera el directorio de entregables en solo lectura para %s',
        async (code) => {
          const targetId = code === 'DEVSECOPS' ? devsecopsId : await project('PRJ-B51-' + code);
          if (code !== 'DEVSECOPS') {
            const tpl = new MethodologyCatalogService().getTemplateByCode(code)!;
            const input = {
              templateId: tpl.id,
              startDate: '2027-01-04',
              estimatedTeamSize: 6,
              ...(code === 'SCRUM' ? { sprintDurationWeeks: 2, totalCyclesEstimated: 4 } : { totalDurationDays: 90 }),
            };
            const gen = await preview(targetId, input);
            expect(gen.status).toBe(201);
            expect((await confirm(targetId, input, gen.body.data.metadata.deterministicHash, null)).status).toBe(200);
          }

          const before = await state(targetId);
          const res = await delivDir(targetId);
          expect(res.status).toBe(200);
          const body = res.body.data;
          expect(body.readOnly).toBe(true);
          expect(body.sources.methodology.code).toBe(code);
          expect(body.summary.total).toBeGreaterThanOrEqual(6);
          if (code === 'SCRUMBAN') expect(body.summary.optional).toBe(1);
          expect(body.items[0].phase.name).toBeTruthy();
          expect(body.items[0].activities.length).toBeGreaterThan(0);

          const after = await state(targetId);
          expect(after).toEqual(before);
        },
      );

      it('aplica RBAC, aislamiento, oculta borradores y reporta estados incompletos sin escrituras', async () => {
        expect((await delivDir(devsecopsId, '')).status).toBe(401);
        expect((await delivDir(devsecopsId, pu08Cookie)).status).toBe(403);
        expect((await delivDir(devsecopsId, pu09ForeignCookie)).status).toBe(403);
        expect((await delivDir(devsecopsId, unassignedCookie)).status).toBe(403);

        // Integrante asignado (PU-03) lee estado confirmado sin ver borradores posteriores
        const snapshotId = (await delivDir(devsecopsId)).body.data.sources.methodology.snapshotId;
        await adminPool.query(
          `INSERT INTO traceflow.project_planning_revision (snapshot_id,base_version,version,activities,content_hash,actor_id)
           VALUES ($1,1,NULL,'[]'::jsonb,$2,$3)`,
          [snapshotId, 'a'.repeat(64), userPu09Authorized.id],
        );
        const readerView = await delivDir(devsecopsId, readerCookie);
        expect(readerView.status).toBe(200);
        expect(readerView.body.data.sources.planning.status).toBe('CONFIRMED');
        await adminPool.query('DELETE FROM traceflow.project_planning_revision WHERE snapshot_id=$1 AND version IS NULL', [snapshotId]);

        const noMetRes = await delivDir(noMetCode);
        expect(noMetRes.status).toBe(200);
        expect(noMetRes.body.data.sources.methodology.status).toBe('MISSING');
        expect(noMetRes.body.data.items.map((i: { code: string; origin: string }) => [i.code, i.origin])).toEqual([
          ['ENT-HIST-01', 'OFFICIAL_ONLY'],
        ]);
      });

      it('recorre asistente Paso 4 y ficha en Chromium para DEVSECOPS y proyecto sin metodología sin escrituras', async () => {
        const before = await state(devsecopsId);
        const beforeNoMet = await state(noMetId);
        await checkInChromium([devsecopsCode, noMetCode]);
        expect(await state(devsecopsId)).toEqual(before);
        expect(await state(noMetId)).toEqual(beforeNoMet);
      }, 90_000);
    });

    describe('H02-B5.2: configuración temporal de entregables y ECS', () => {
      const code = 'PRJ-B52-DEVSECOPS';
      const noMetCode = 'PRJ-B52-SIN-MET';
      const otherCode = 'PRJ-B52-OTRO';
      const pu08User = { id: randomUUID(), code: 'USR-B52-ADM', name: 'Admin B52', email: 'usr-b52-adm@exodo.pe' };
      const readerUser = { id: randomUUID(), code: 'USR-B52-DEV', name: 'Sofía B52', email: 'usr-b52-dev@exodo.pe' };

      let pu08Cookie = '';
      let readerCookie = '';
      let devsecopsId = '';
      let noMetId = '';
      let otherId = '';

      const delivDir = (target: string, cookie = pu09AuthCookie) =>
        request(app.getHttpServer()).get(projectPath(target) + '/deliverables-directory').set('Cookie', cookie);

      beforeAll(async () => {
        for (const f of ['202612010001_mimcp_planning_versions', '202612010002_mimcp_team_versions']) {
          await adminPool.query(certMigrationSql(fs.readFileSync(path.resolve('../supabase/migrations', f + '.sql'), 'utf8')));
        }
        for (const [u, roleId] of [[pu08User, 8], [readerUser, 3]] as const) {
          await adminPool.query(`INSERT INTO traceflow.app_user (id,code,username,email,full_name,password_hash,position,status)
            SELECT $1,$2::text,lower($2::text),$3,$4,password_hash,'Área técnica','ACTIVE'
            FROM traceflow.app_user WHERE id=$5`, [u.id, u.code, u.email, u.name, userPu09Authorized.id]);
          await adminPool.query("INSERT INTO traceflow.user_role_assignment (user_id,role_id,status) VALUES ($1,$2,'ACTIVE')", [u.id, roleId]);
          await adminPool.query("INSERT INTO traceflow.organization_member (organization_id,user_id,status) VALUES ($1,$2,'ACTIVE')", [orgExodoId, u.id]);
        }
        const login = async (email: string, roleId: string) => {
          const res = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email, password: testPassword, requestedRoleId: roleId });
          expect(res.status).toBe(200);
          return res.headers['set-cookie']?.[0] || '';
        };
        pu08Cookie = await login(pu08User.email, 'PU-08');
        readerCookie = await login(readerUser.email, 'PU-03');

        devsecopsId = await project(code);
        noMetId = await project(noMetCode);
        otherId = await project(otherCode);

        const tpl = new MethodologyCatalogService().getTemplateByCode('DEVSECOPS')!;
        const input = { templateId: tpl.id, startDate: '2027-01-04', totalDurationDays: 90 };
        const gen = await preview(devsecopsId, input);
        const conf = await confirm(devsecopsId, input, gen.body.data.metadata.deterministicHash, null);
        const snapId = conf.body.data.methodology.snapshot.id as string;

        const planActs = originalActivities(buildSchedule(gen.body.data));
        const pDraft = await request(app.getHttpServer()).patch(projectPath(devsecopsId) + '/setup/progress')
          .set('Cookie', pu09AuthCookie).send({ planningDraft: { snapshotId: snapId, baseVersion: 0, expectedRevision: null, activities: planActs } });
        const pConf = await request(app.getHttpServer()).put(projectPath(devsecopsId) + '/setup/step-3')
          .set('Cookie', pu09AuthCookie).send({ planningConfirmation: { snapshotId: snapId, draftRevision: pDraft.body.data.planning.draft.id } });
        const planRevId = pConf.body.data.planning.confirmed.id as string;

        const tDraft = await request(app.getHttpServer()).patch(projectPath(devsecopsId) + '/setup/progress')
          .set('Cookie', pu09AuthCookie).send({
            teamDraft: {
              snapshotId: snapId, planningRevisionId: planRevId, baseVersion: 0, expectedRevision: null,
              assignments: [
                {
                  userId: userPu09Authorized.id, roleCodes: [], responsibilityIds: ['DEVSECOPS_LEAD', 'PLATFORM_ENGINEER'],
                  activityCodes: [], deliverableLinks: [{ deliverableCode: 'DEL-THREAT-MODEL', raciRole: 'ACCOUNTABLE' }],
                },
                {
                  userId: readerUser.id, roleCodes: ['PU-03'], responsibilityIds: ['SECURITY_CHAMPION'],
                  activityCodes: [], deliverableLinks: [{ deliverableCode: 'DEL-THREAT-MODEL', raciRole: 'RESPONSIBLE' }],
                },
              ],
              invitations: [],
            },
          });
        expect((await request(app.getHttpServer()).put(projectPath(devsecopsId) + '/setup/step-2')
          .set('Cookie', pu09AuthCookie).send({
            teamConfirmation: { snapshotId: snapId, planningRevisionId: planRevId, draftRevision: tDraft.body.data.teamConfig.draft.id },
          })).status).toBe(200);

        await adminPool.query(
          `INSERT INTO traceflow.config_item (project_id,code,name,item_type,current_library,current_version,file_path,sha256_checksum)
           VALUES ($1,'ECS-OFICIAL-B52','Pipeline Real B52','DOCUMENTO_TECNICO','TRABAJO','1.0.0','docs/pipeline.yml',repeat('c',64)),
                  ($2,'ECS-AJENO-B52','ECS Otro Proyecto','CODIGO_FUENTE','TRABAJO','1.0.0','src/otro.ts',repeat('d',64))`,
          [devsecopsId, otherId],
        );
      });

      it('expone ECS candidatos, catálogo oficial aislado y permisos de configuración sin mutar BD', async () => {
        const before = await state(devsecopsId);
        const managerRes = await delivDir(devsecopsId);
        expect(managerRes.status).toBe(200);
        expect(managerRes.body.data.canConfigure).toBe(true);
        expect(managerRes.body.data.suggestedEcs.length).toBeGreaterThanOrEqual(3);
        expect(managerRes.body.data.officialEcs.map((e: { code: string }) => e.code)).toEqual(['ECS-OFICIAL-B52']);

        const readerRes = await delivDir(devsecopsId, readerCookie);
        expect(readerRes.status).toBe(200);
        expect(readerRes.body.data.canConfigure).toBe(false);
        expect((await delivDir(devsecopsId, pu08Cookie)).status).toBe(403);
        expect((await delivDir(devsecopsId, pu09ForeignCookie)).status).toBe(403);
        expect(await state(devsecopsId)).toEqual(before);
      });

      it('recorre configurador temporal, validación, ficha y sin metodología en Chromium sin escrituras', async () => {
        const before = await state(devsecopsId);
        const beforeNoMet = await state(noMetId);
        await checkInChromium([code, noMetCode]);
        expect(await state(devsecopsId)).toEqual(before);
        expect(await state(noMetId)).toEqual(beforeNoMet);
      }, 90_000);
    });

    describe('H02-B5.3: persistencia, confirmación y trazabilidad de entregables', () => {
      const code = 'PRJ-B53-DEVSECOPS';
      const noMetCode = 'PRJ-B53-SIN-MET';
      const otherCode = 'PRJ-B53-OTRO';
      const migration = '202612010003_mimcp_deliverables_versions';
      const migrateFile = (file: string) => adminPool.query(certMigrationSql(
        fs.readFileSync(path.resolve('../supabase/migrations', file + '.sql'), 'utf8'),
      ));

      const pu08User = { id: randomUUID(), code: 'USR-B53-ADM', name: 'Admin B53', email: 'usr-b53-adm@exodo.pe' };
      const readerUser = { id: randomUUID(), code: 'USR-B53-DEV', name: 'Sofía B53', email: 'usr-b53-dev@exodo.pe' };
      const unassignedUser = { id: randomUUID(), code: 'USR-B53-NOASIG', name: 'Externa Equipo B53', email: 'usr-b53-noasig@exodo.pe' };

      let pu08Cookie = '';
      let readerCookie = '';
      let devsecopsId = '';
      let noMetId = '';
      let otherId = '';
      let snapshotId = '';
      let planningRevisionId = '';
      let teamRevisionId = '';
      let officialEcsId = '';
      let foreignEcsId = '';
      let officialDeliverableId = '';
      let foreignDeliverableId = '';

      const delivDir = (target = code, cookie = pu09AuthCookie) =>
        request(app.getHttpServer()).get(projectPath(target) + '/deliverables-directory').set('Cookie', cookie);
      const saveDraft = (target: string, deliverablesDraft: object, cookie = pu09AuthCookie) =>
        request(app.getHttpServer()).patch(projectPath(target) + '/setup/progress').set('Cookie', cookie).send({ deliverablesDraft });
      const confirmDelivs = (target: string, deliverablesConfirmation: object, cookie = pu09AuthCookie) =>
        request(app.getHttpServer()).put(projectPath(target) + '/setup/step-4').set('Cookie', cookie).send({ deliverablesConfirmation });

      beforeAll(async () => {
        await migrateFile('202612010001_mimcp_planning_versions');
        await migrateFile('202612010002_mimcp_team_versions');
        await migrateFile(migration);

        for (const [u, roleId] of [[pu08User, 8], [readerUser, 3], [unassignedUser, 6]] as const) {
          await adminPool.query(`INSERT INTO traceflow.app_user (id,code,username,email,full_name,password_hash,position,status)
            SELECT $1,$2::text,lower($2::text),$3,$4,password_hash,'Área técnica','ACTIVE'
            FROM traceflow.app_user WHERE id=$5`, [u.id, u.code, u.email, u.name, userPu09Authorized.id]);
          await adminPool.query("INSERT INTO traceflow.user_role_assignment (user_id,role_id,status) VALUES ($1,$2,'ACTIVE')", [u.id, roleId]);
          await adminPool.query("INSERT INTO traceflow.organization_member (organization_id,user_id,status) VALUES ($1,$2,'ACTIVE')", [orgExodoId, u.id]);
        }
        const login = async (email: string, roleId: string) => {
          const res = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email, password: testPassword, requestedRoleId: roleId });
          expect(res.status).toBe(200);
          return res.headers['set-cookie']?.[0] || '';
        };
        pu08Cookie = await login(pu08User.email, 'PU-08');
        readerCookie = await login(readerUser.email, 'PU-03');

        devsecopsId = await project(code);
        noMetId = await project(noMetCode);
        otherId = await project(otherCode);

        const tpl = new MethodologyCatalogService().getTemplateByCode('DEVSECOPS')!;
        const input = { templateId: tpl.id, startDate: '2027-01-04', totalDurationDays: 90 };
        const gen = await preview(devsecopsId, input);
        expect(gen.status).toBe(201);
        const conf = await confirm(devsecopsId, input, gen.body.data.metadata.deterministicHash, null);
        expect(conf.status).toBe(200);
        snapshotId = conf.body.data.methodology.snapshot.id;

        const planActs = originalActivities(buildSchedule(gen.body.data));
        const pDraft = await request(app.getHttpServer()).patch(projectPath(devsecopsId) + '/setup/progress')
          .set('Cookie', pu09AuthCookie).send({ planningDraft: { snapshotId, baseVersion: 0, expectedRevision: null, activities: planActs } });
        expect(pDraft.status).toBe(200);
        const pConf = await request(app.getHttpServer()).put(projectPath(devsecopsId) + '/setup/step-3')
          .set('Cookie', pu09AuthCookie).send({ planningConfirmation: { snapshotId, draftRevision: pDraft.body.data.planning.draft.id } });
        expect(pConf.status).toBe(200);
        planningRevisionId = pConf.body.data.planning.confirmed.id;

        const tDraft = await request(app.getHttpServer()).patch(projectPath(devsecopsId) + '/setup/progress')
          .set('Cookie', pu09AuthCookie).send({
            teamDraft: {
              snapshotId, planningRevisionId, baseVersion: 0, expectedRevision: null,
              assignments: [
                {
                  userId: userPu09Authorized.id, roleCodes: [], responsibilityIds: ['DEVSECOPS_LEAD', 'PLATFORM_ENGINEER'],
                  activityCodes: [], deliverableLinks: [{ deliverableCode: 'DEL-THREAT-MODEL', raciRole: 'ACCOUNTABLE' }],
                },
                {
                  userId: readerUser.id, roleCodes: ['PU-03'], responsibilityIds: ['SECURITY_CHAMPION'],
                  activityCodes: [], deliverableLinks: [{ deliverableCode: 'DEL-THREAT-MODEL', raciRole: 'RESPONSIBLE' }],
                },
              ],
              invitations: [],
            },
          });
        expect(tDraft.status).toBe(200);
        const tConf = await request(app.getHttpServer()).put(projectPath(devsecopsId) + '/setup/step-2')
          .set('Cookie', pu09AuthCookie).send({
            teamConfirmation: { snapshotId, planningRevisionId, draftRevision: tDraft.body.data.teamConfig.draft.id },
          });
        expect(tConf.status).toBe(200);
        teamRevisionId = tConf.body.data.teamConfig.confirmed.id;

        const ecsRows = await adminPool.query<{ id: string; project_id: string }>(
          `INSERT INTO traceflow.config_item (project_id,code,name,item_type,current_library,current_version,file_path,sha256_checksum)
           VALUES ($1,'ECS-OFICIAL-B53','Pipeline Real B53','DOCUMENTO_TECNICO','TRABAJO','1.0.0','docs/pipeline-b53.yml',repeat('c',64)),
                  ($2,'ECS-AJENO-B53','ECS Otro Proyecto','CODIGO_FUENTE','TRABAJO','1.0.0','src/otro-b53.ts',repeat('d',64))
           RETURNING id, project_id`,
          [devsecopsId, otherId],
        );
        officialEcsId = ecsRows.rows.find(r => r.project_id === devsecopsId)!.id;
        foreignEcsId = ecsRows.rows.find(r => r.project_id === otherId)!.id;

        const delivRows = await adminPool.query<{ id: string; project_id: string }>(
          `INSERT INTO traceflow.project_deliverable (project_id,code,name,description,expected_type,status,target_date)
           VALUES ($1,'ENT-HIST-B53','Acta oficial previa','Registro oficial','TECHNICAL_DOCUMENT','PENDING','2027-02-01'),
                  ($2,'ENT-AJENO-B53','Entrega Otro Proyecto','Registro externo','TECHNICAL_DOCUMENT','PENDING','2027-02-01')
           RETURNING id, project_id`,
          [noMetId, otherId],
        );
        officialDeliverableId = delivRows.rows.find(r => r.project_id === noMetId)!.id;
        foreignDeliverableId = delivRows.rows.find(r => r.project_id === otherId)!.id;
      });

      const buildValidItems = (dir: { items: Array<Record<string, any>> }) => dir.items.map(item => ({
        key: item.key,
        code: item.code,
        name: item.name,
        description: item.description ?? '',
        origin: item.origin,
        requirement: item.requirement,
        isMandatory: item.isMandatory,
        ecsType: item.ecsType,
        phaseCode: item.phase?.code ?? '',
        dueDate: item.dueDate ?? '',
        suggestedPath: item.suggestedPath ?? '',
        milestoneCodes: (item.milestones ?? []).map((m: { code: string }) => m.code),
        activityCodes: (item.activities ?? []).map((a: { code: string }) => a.code),
        accountableUserId: item.raci?.accountable?.[0]?.assignees?.[0]?.userId ?? userPu09Authorized.id,
        responsibleUserId: item.raci?.responsible?.[0]?.assignees?.[0]?.userId ?? readerUser.id,
        ecsMode: 'NEW_CANDIDATE' as const,
        ecsCode: `ECS-${String(item.code).replace(/^DEL-/, '')}`,
        ecsName: `ECS ${item.name}`,
        ecsItemType: item.ecsType,
        ecsPath: item.suggestedPath || `docs/${String(item.code).toLowerCase()}.md`,
        officialEcsId: null as string | null,
        officialDeliverableId: item.officialRecord?.id ?? null,
      }));

      it('revierte y reaplica la migración incremental con privilegios mínimos e inmutabilidad', async () => {
        await migrateFile(migration);
        await migrateFile(migration);
        const reg = async () => (await adminPool.query(
          `SELECT to_regclass('traceflow.project_deliverables_revision') IS NOT NULL AS deliverables,
                  to_regclass('traceflow.project_team_revision') IS NOT NULL AS team,
                  to_regclass('traceflow.project_planning_revision') IS NOT NULL AS planning`,
        )).rows[0];
        expect(await reg()).toEqual({ deliverables: true, team: true, planning: true });
        const grants = (await appPool.query(`SELECT
          has_table_privilege(current_user, 'traceflow.project_deliverables_revision', 'SELECT') AS select,
          has_table_privilege(current_user, 'traceflow.project_deliverables_revision', 'INSERT') AS insert,
          has_table_privilege(current_user, 'traceflow.project_deliverables_revision', 'UPDATE') AS update,
          has_table_privilege(current_user, 'traceflow.project_deliverables_revision', 'DELETE') AS delete,
          has_table_privilege(current_user, 'traceflow.project_deliverables_revision', 'TRUNCATE') AS truncate`)).rows[0];
        expect(grants).toEqual({ select: true, insert: true, update: true, delete: false, truncate: false });
        await migrateFile(migration + '_rollback');
        await migrateFile(migration + '_rollback');
        expect(await reg()).toEqual({ deliverables: false, team: true, planning: true });
        await migrateFile(migration);
        expect(await reg()).toEqual({ deliverables: true, team: true, planning: true });
      });

      it('valida RBAC, SoD, aislamiento multitenant, referencias, compuertas e impide bypass en endpoints históricos', async () => {
        const dir = (await delivDir(devsecopsId)).body.data;
        const validItems = buildValidItems(dir);
        const basePayload = (items: object[]) => ({
          snapshotId, planningRevisionId, teamRevisionId, baseVersion: 0, expectedRevision: null, items,
        });

        for (const [cookie, expected] of [
          ['', 401],
          [pu09RevokedCookie, 403],
          [pu09ForeignCookie, 403],
          [pu01StakeholderCookie, 403],
          [pu08Cookie, 403],
          [readerCookie, 403],
        ] as const) {
          expect((await saveDraft(devsecopsId, basePayload(validItems), cookie)).status).toBe(expected);
        }

        const gateIdx = validItems.findIndex(i => i.requirement === 'MANDATORY_GATE');
        const dupCode = validItems.map((item, idx) => (idx === 1 ? { ...item, code: validItems[0].code } : item));
        const downgradedGate = validItems.map((item, idx) =>
          (idx === gateIdx ? { ...item, requirement: 'OPTIONAL', isMandatory: false } : item));
        const missingGate = validItems.filter((_, idx) => idx !== gateIdx);
        const badDate = validItems.map((item, idx) => (idx === 0 ? { ...item, dueDate: '2029-12-31' } : item));
        const badActivity = validItems.map((item, idx) => (idx === 0 ? { ...item, activityCodes: ['ACT-INEXISTENTE'] } : item));
        const badMilestone = validItems.map((item, idx) => (idx === 0 ? { ...item, milestoneCodes: ['MS-INEXISTENTE'] } : item));
        const unassignedRaci = validItems.map((item, idx) => (idx === 0 ? { ...item, responsibleUserId: unassignedUser.id } : item));
        const pu08Raci = validItems.map((item, idx) => (idx === 0 ? { ...item, accountableUserId: pu08User.id } : item));
        const foreignEcs = validItems.map((item, idx) =>
          (idx === 0 ? { ...item, ecsMode: 'OFFICIAL', officialEcsId: foreignEcsId } : item));
        const foreignDeliv = validItems.map((item, idx) =>
          (idx === 0 ? { ...item, officialDeliverableId: foreignDeliverableId } : item));
        const collisionOfficialPath = validItems.map((item, idx) =>
          (idx === 0 ? { ...item, ecsPath: 'docs/pipeline-b53.yml' } : item));

        for (const [items, expected] of [
          [dupCode, 400],
          [downgradedGate, 400],
          [missingGate, 400],
          [badDate, 400],
          [badActivity, 400],
          [badMilestone, 400],
          [unassignedRaci, 400],
          [pu08Raci, 403],
          [foreignEcs, 404],
          [foreignDeliv, 403],
          [collisionOfficialPath, 400],
        ] as [object[], number][]) {
          const res = await saveDraft(devsecopsId, basePayload(items));
          expect(res.status).toBe(expected);
        }

        // Bypass históricos bloqueados
        expect((await request(app.getHttpServer()).patch(projectPath(devsecopsId) + '/setup/progress')
          .set('Cookie', pu09AuthCookie).send({ wizardStep: 4, draftPayload: { validation_completed: true } })).status).toBe(400);
        expect((await request(app.getHttpServer()).patch(projectPath(devsecopsId) + '/setup/progress')
          .set('Cookie', pu09AuthCookie).send({ wizardStep: 4, deliverablesDraft: basePayload(validItems) })).status).toBe(400);
        expect((await request(app.getHttpServer()).put(projectPath(devsecopsId) + '/setup/step-4')
          .set('Cookie', pu09AuthCookie).send({})).status).toBe(400);
        expect((await request(app.getHttpServer()).post(projectPath(devsecopsId) + '/deliverables')
          .set('Cookie', pu09AuthCookie).send({
            code: 'ENT-ECS-EXT', name: 'Intento ECS Ajeno', expectedType: 'TECHNICAL_DOCUMENT', associatedEcsId: foreignEcsId,
          })).status).toBe(400);
        expect((await request(app.getHttpServer()).post(projectPath(devsecopsId) + '/deliverables')
          .set('Cookie', pu08Cookie).send({
            code: 'ENT-PU08', name: 'Intento PU08', expectedType: 'TECHNICAL_DOCUMENT',
          })).status).toBe(403);
      });

      it('serializa concurrencia, revierte ante fallo de auditoría, preserva BD oficial y revalida ante cambios', async () => {
        const revCode = 'PRJ-B53-REVAL';
        const revId = await project(revCode);
        const input = { templateId: 'tpl-devsecops-continuous-v1', startDate: '2027-01-04', totalDurationDays: 90 };
        const gen = await preview(revId, input);
        const conf = await confirm(revId, input, gen.body.data.metadata.deterministicHash, null);
        const snap1 = conf.body.data.methodology.snapshot.id as string;
        const pActs = originalActivities(buildSchedule(gen.body.data));
        const pDraft = await request(app.getHttpServer()).patch(projectPath(revId) + '/setup/progress')
          .set('Cookie', pu09AuthCookie).send({ planningDraft: { snapshotId: snap1, baseVersion: 0, expectedRevision: null, activities: pActs } });
        const pConf = await request(app.getHttpServer()).put(projectPath(revId) + '/setup/step-3')
          .set('Cookie', pu09AuthCookie).send({ planningConfirmation: { snapshotId: snap1, draftRevision: pDraft.body.data.planning.draft.id } });
        const planRev1 = pConf.body.data.planning.confirmed.id as string;

        const tDraft = await request(app.getHttpServer()).patch(projectPath(revId) + '/setup/progress')
          .set('Cookie', pu09AuthCookie).send({
            teamDraft: {
              snapshotId: snap1, planningRevisionId: planRev1, baseVersion: 0, expectedRevision: null,
              assignments: [
                { userId: userPu09Authorized.id, roleCodes: [], responsibilityIds: ['DEVSECOPS_LEAD'], activityCodes: [], deliverableLinks: [] },
                { userId: readerUser.id, roleCodes: ['PU-03'], responsibilityIds: ['SECURITY_CHAMPION'], activityCodes: [], deliverableLinks: [] },
              ],
              invitations: [],
            },
          });
        const tConf = await request(app.getHttpServer()).put(projectPath(revId) + '/setup/step-2')
          .set('Cookie', pu09AuthCookie).send({ teamConfirmation: { snapshotId: snap1, planningRevisionId: planRev1, draftRevision: tDraft.body.data.teamConfig.draft.id } });
        const teamRev1 = tConf.body.data.teamConfig.confirmed.id as string;

        const dir = (await delivDir(revId)).body.data;
        const items1 = buildValidItems(dir);
        const items2 = [...items1, { ...items1[0], key: 'CUSTOM:EXTRA', code: 'DEL-EXTRA-B53', origin: 'CUSTOM', requirement: 'OPTIONAL', isMandatory: false, milestoneCodes: [], activityCodes: [], ecsCode: 'ECS-EXTRA-B53', ecsPath: 'docs/extra-b53.md' }];
        const pay1 = { snapshotId: snap1, planningRevisionId: planRev1, teamRevisionId: teamRev1, baseVersion: 0, expectedRevision: null, items: items1 };
        const pay2 = { ...pay1, items: items2 };

        // Concurrencia e idempotencia de borrador
        const replies = await Promise.all([saveDraft(revId, pay1), saveDraft(revId, pay2)]);
        expect(replies.map(r => r.status).sort()).toEqual([200, 409]);
        const winIdx = replies.findIndex(r => r.status === 200);
        const draftId = replies[winIdx].body.data.deliverablesConfig.draft.id as string;
        const retry = await saveDraft(revId, [pay1, pay2][winIdx]);
        expect(retry.status).toBe(200);
        expect(retry.body.data.wasIdempotent).toBe(true);

        // Integrante lector no ve borradores sin confirmar
        const readerViewBefore = (await delivDir(revId, readerCookie)).body.data;
        expect(readerViewBefore.deliverablesConfig.draft).toBeNull();

        // Rollback transaccional si falla auditoría SHA-256
        const audit = app.get(AuditService);
        const log = audit.logEvent.bind(audit);
        const failSpy = vi.spyOn(audit, 'logEvent').mockImplementation(async (event, client) => {
          if (event.eventCode === 'PROJECT_DELIV_CONFIRMED') await client.query('SELECT 1/0');
          return log(event, client);
        });
        try {
          expect((await confirmDelivs(revId, { snapshotId: snap1, planningRevisionId: planRev1, teamRevisionId: teamRev1, draftRevision: draftId })).status).toBe(500);
        } finally {
          failSpy.mockRestore();
        }
        expect((await state(revId)).setup.validation_completed).toBe(false);

        const beforeOfficial = await state(revId);
        // Confirmación válida + idempotencia
        const okConfirm = await confirmDelivs(revId, { snapshotId: snap1, planningRevisionId: planRev1, teamRevisionId: teamRev1, draftRevision: draftId });
        expect(okConfirm.status).toBe(200);
        expect(okConfirm.body.data.deliverablesConfig.confirmed.version).toBe(1);
        expect(okConfirm.body.data.setup.validation_completed).toBe(true);
        const okRetry = await confirmDelivs(revId, { snapshotId: snap1, planningRevisionId: planRev1, teamRevisionId: teamRev1, draftRevision: draftId });
        expect(okRetry.status).toBe(200);
        expect(okRetry.body.data.wasIdempotent).toBe(true);

        // Preserva ECS oficiales, entregas oficiales y estado BORRADOR
        const afterOfficial = await state(revId);
        expect(afterOfficial.ecs).toBe(beforeOfficial.ecs);
        expect(afterOfficial.deliverables).toBe(beforeOfficial.deliverables);
        expect(afterOfficial.baselines).toBe(beforeOfficial.baselines);
        expect(afterOfficial.status).toBe('BORRADOR');

        // Inmutabilidad en BD
        await expect(appPool.query(
          "UPDATE traceflow.project_deliverables_revision SET content_hash = repeat('0', 64) WHERE id = $1", [draftId],
        )).rejects.toThrow(/inmutable/i);

        // Revalidación por cambio de equipo
        const t2Draft = await request(app.getHttpServer()).patch(projectPath(revId) + '/setup/progress')
          .set('Cookie', pu09AuthCookie).send({
            teamDraft: {
              snapshotId: snap1, planningRevisionId: planRev1, baseVersion: 1, expectedRevision: null,
              assignments: [
                { userId: userPu09Authorized.id, roleCodes: [], responsibilityIds: ['DEVSECOPS_LEAD'], activityCodes: [], deliverableLinks: [] },
                { userId: readerUser.id, roleCodes: ['PU-03'], responsibilityIds: ['SECURITY_CHAMPION'], activityCodes: [], deliverableLinks: [], functionalTitle: 'Arquitectura v2' },
              ],
              invitations: [],
            },
          });
        expect(t2Draft.status).toBe(200);
        expect((await request(app.getHttpServer()).put(projectPath(revId) + '/setup/step-2')
          .set('Cookie', pu09AuthCookie).send({ teamConfirmation: { snapshotId: snap1, planningRevisionId: planRev1, draftRevision: t2Draft.body.data.teamConfig.draft.id } })).status).toBe(200);
        const afterTeamChange = (await delivDir(revId)).body.data;
        expect(afterTeamChange.deliverablesConfig.revalidation.required).toBe(true);
        expect(afterTeamChange.completedSteps).not.toContain(4);

        // Revalidación por cambio metodológico
        const wfInput = { templateId: 'tpl-waterfall-v1', startDate: '2027-01-04', totalDurationDays: 100 };
        const wfGen = await preview(revId, wfInput);
        expect((await confirm(revId, wfInput, wfGen.body.data.metadata.deterministicHash, 1)).status).toBe(200);
        const afterMethChange = (await delivDir(revId)).body.data;
        expect(afterMethChange.deliverablesConfig.revalidation.required).toBe(true);
        expect(afterMethChange.completedSteps).not.toContain(4);
      });

      it('guarda, recupera y confirma entregables y ECS en Chromium y sin metodología preservando BD oficial', async () => {
        const noMetBefore = await adminPool.query(
          'SELECT id, code, status, associated_ecs_id FROM traceflow.project_deliverable WHERE id=$1', [officialDeliverableId],
        );
        const ecsBefore = await state(devsecopsId);

        await checkInChromium([code, noMetCode]);

        const devState = await state(devsecopsId);
        expect(devState.status).toBe('BORRADOR');
        expect(devState.setup.validation_completed).toBe(true);
        expect(devState.ecs).toBe(ecsBefore.ecs);
        expect(devState.deliverables).toBe(ecsBefore.deliverables);
        expect(devState.baselines).toBe(ecsBefore.baselines);

        const dirAfter = (await delivDir(devsecopsId)).body.data;
        expect(dirAfter.completedSteps).toContain(4);
        expect(dirAfter.deliverablesConfig.confirmed.version).toBe(1);
        const linkedOfficial = dirAfter.deliverablesConfig.confirmed.config.items.find((i: { officialEcsId: string | null }) => i.officialEcsId === officialEcsId);
        expect(linkedOfficial?.ecsCode).toBe('ECS-OFICIAL-B53');

        const noMetAfter = await adminPool.query(
          'SELECT id, code, status, associated_ecs_id FROM traceflow.project_deliverable WHERE id=$1', [officialDeliverableId],
        );
        expect(noMetAfter.rows).toEqual(noMetBefore.rows);
        const noMetDir = (await delivDir(noMetCode)).body.data;
        expect(noMetDir.deliverablesConfig.confirmed.version).toBe(1);
      }, 90_000);
    });

    describe('H02-C.1: configuración segura de GitHub App', () => {
      const code = 'PRJ-C1-GITHUB';
      const pu08User = { id: randomUUID(), code: 'USR-C1-ADM', name: 'Admin C1', email: 'usr-c1-adm@exodo.pe' };
      const readerUser = { id: randomUUID(), code: 'USR-C1-ARQ', name: 'Elena C1', email: 'usr-c1-arq@exodo.pe' };
      const unassignedUser = { id: randomUUID(), code: 'USR-C1-DEV', name: 'No Asignado C1', email: 'usr-c1-dev@exodo.pe' };

      let projectId = '';
      let pu08Cookie = '';
      let readerCookie = '';
      let unassignedCookie = '';

      const diagnostics = (target: string, cookie = pu09AuthCookie) =>
        request(app.getHttpServer()).get(projectPath(target) + '/github/diagnostics').set('Cookie', cookie);

      beforeAll(async () => {
        for (const [u, roleId] of [[pu08User, 8], [readerUser, 3], [unassignedUser, 6]] as const) {
          await adminPool.query(`INSERT INTO traceflow.app_user (id,code,username,email,full_name,password_hash,position,status)
            SELECT $1,$2::text,lower($2::text),$3,$4,password_hash,'Área técnica','ACTIVE'
            FROM traceflow.app_user WHERE id=$5`, [u.id, u.code, u.email, u.name, userPu09Authorized.id]);
          await adminPool.query("INSERT INTO traceflow.user_role_assignment (user_id,role_id,status) VALUES ($1,$2,'ACTIVE')", [u.id, roleId]);
          await adminPool.query("INSERT INTO traceflow.organization_member (organization_id,user_id,status) VALUES ($1,$2,'ACTIVE')", [orgExodoId, u.id]);
        }
        const login = async (email: string, roleId: string) => {
          const res = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email, password: testPassword, requestedRoleId: roleId });
          expect(res.status).toBe(200);
          return res.headers['set-cookie']?.[0] || '';
        };
        pu08Cookie = await login(pu08User.email, 'PU-08');
        readerCookie = await login(readerUser.email, 'PU-03');
        unassignedCookie = await login(unassignedUser.email, 'PU-06');

        projectId = await project(code);
        await adminPool.query(
          `INSERT INTO traceflow.user_project_assignment (user_id, project_id, assigned_by)
           VALUES ($1, $2, $3)`,
          [readerUser.id, projectId, userPu09Authorized.id],
        );
      });

      it('expone diagnóstico GitHub solo lectura con RBAC, aislamiento multitenant y protección de secretos', async () => {
        const beforeState = await state(projectId);
        const beforeAudits = await adminPool.query<{ n: number }>('SELECT count(*)::int AS n FROM traceflow.audit_log WHERE project_id=$1', [projectId]);

        expect((await request(app.getHttpServer()).get(projectPath(projectId) + '/github/diagnostics')).status).toBe(401);
        expect((await diagnostics(projectId, pu08Cookie)).status).toBe(403);
        expect((await diagnostics(projectId, pu09ForeignCookie)).status).toBe(403);
        expect((await diagnostics(projectId, unassignedCookie)).status).toBe(403);

        const readerRes = await diagnostics(projectId, readerCookie);
        expect(readerRes.status).toBe(200);
        expect(readerRes.body.data).toMatchObject({
          canConfigure: false,
          state: 'MOCK',
          mode: 'mock',
          silentFallbackAllowed: false,
          requiredPermissions: {
            metadata: 'read',
            contents: 'read',
          },
          linkRequiredPermissions: {
            metadata: 'read',
            contents: 'write',
          },
        });

        const managerRes = await diagnostics(projectId, pu09AuthCookie);
        expect(managerRes.status).toBe(200);
        expect(managerRes.body.data).toMatchObject({
          project: { id: projectId, code },
          canConfigure: true,
          state: 'MOCK',
          mode: 'mock',
          silentFallbackAllowed: false,
        });

        const serialized = JSON.stringify(managerRes.body);
        expect(serialized).not.toMatch(/BEGIN (?:RSA )?PRIVATE KEY|gh[ps]_[A-Za-z0-9]+|Authorization/i);

        const afterAudits = await adminPool.query<{ n: number }>('SELECT count(*)::int AS n FROM traceflow.audit_log WHERE project_id=$1', [projectId]);
        expect(afterAudits.rows[0].n).toBe(beforeAudits.rows[0].n);
        expect(await state(projectId)).toEqual(beforeState);
      });

      it('renderiza diagnóstico GitHub en ficha y asistente sin escrituras ni secretos', async () => {
        const beforeState = await state(projectId);
        await checkInChromium([code]);
        expect(await state(projectId)).toEqual(beforeState);
      }, 90_000);
    });

    describe('H02-C.2.1: directorio de repositorios reales', () => {
      const code = 'PRJ-C21-DIR';
      const pu08User = { id: randomUUID(), code: 'USR-C21-ADM', name: 'Admin C21', email: 'usr-c21-adm@exodo.pe' };
      const readerUser = { id: randomUUID(), code: 'USR-C21-ARQ', name: 'Elena C21', email: 'usr-c21-arq@exodo.pe' };
      const unassignedUser = { id: randomUUID(), code: 'USR-C21-DEV', name: 'No Asignado C21', email: 'usr-c21-dev@exodo.pe' };

      let projectId = '';
      let emptyOrgProjectId = '';
      let pu08Cookie = '';
      let readerCookie = '';
      let unassignedCookie = '';

      const dir = (target: string, qs = '', cookie = pu09AuthCookie) =>
        request(app.getHttpServer()).get(projectPath(target) + '/github/directory' + qs).set('Cookie', cookie);
      const branches = (target: string, owner: string, repo: string, qs = '', cookie = pu09AuthCookie) =>
        request(app.getHttpServer()).get(`${projectPath(target)}/github/repositories/${owner}/${repo}/branches${qs}`).set('Cookie', cookie);
      const lastCommit = (target: string, owner: string, repo: string, qs = '', cookie = pu09AuthCookie) =>
        request(app.getHttpServer()).get(`${projectPath(target)}/github/repositories/${owner}/${repo}/last-commit${qs}`).set('Cookie', cookie);

      beforeAll(async () => {
        for (const [u, roleId] of [[pu08User, 8], [readerUser, 3], [unassignedUser, 6]] as const) {
          await adminPool.query(`INSERT INTO traceflow.app_user (id,code,username,email,full_name,password_hash,position,status)
            SELECT $1,$2::text,lower($2::text),$3,$4,password_hash,'Área técnica','ACTIVE'
            FROM traceflow.app_user WHERE id=$5`, [u.id, u.code, u.email, u.name, userPu09Authorized.id]);
          await adminPool.query("INSERT INTO traceflow.user_role_assignment (user_id,role_id,status) VALUES ($1,$2,'ACTIVE')", [u.id, roleId]);
          await adminPool.query("INSERT INTO traceflow.organization_member (organization_id,user_id,status) VALUES ($1,$2,'ACTIVE')", [orgExodoId, u.id]);
        }
        const login = async (email: string, roleId: string) => {
          const res = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email, password: testPassword, requestedRoleId: roleId });
          expect(res.status).toBe(200);
          return res.headers['set-cookie']?.[0] || '';
        };
        pu08Cookie = await login(pu08User.email, 'PU-08');
        readerCookie = await login(readerUser.email, 'PU-03');
        unassignedCookie = await login(unassignedUser.email, 'PU-06');

        projectId = await project(code);
        await adminPool.query(
          'INSERT INTO traceflow.user_project_assignment (user_id, project_id, assigned_by) VALUES ($1, $2, $3)',
          [readerUser.id, projectId, userPu09Authorized.id],
        );
        await adminPool.query(
          `UPDATE traceflow.organization_github_installation
           SET status = 'ACTIVE', target_id = 501, account_login = 'exodo-org'
           WHERE organization_id = $1 AND installation_id = 12345678`,
          [orgExodoId],
        );

        const createdInca = await request(app.getHttpServer()).post('/api/v1/projects').set('Cookie', pu09ForeignCookie)
          .send({ code: 'PRJ-C21-VACIO', projectKey: 'PC21V', name: 'Inca sin instalación', clientName: 'Entidad Inca', organizationId: orgIncaId });
        expect(createdInca.status).toBe(201);
        emptyOrgProjectId = createdInca.body.data.id;

        const mockClient = app.get<any>('IGitHubApiClient');
        if (typeof mockClient?.addMockRepository === 'function') {
          mockClient.addMockRepository({
            id: 1479802079,
            name: 'TraceFlow_SCM_Sandbox',
            full_name: 'JMedina255/TraceFlow_SCM_Sandbox',
            owner: { login: 'JMedina255', id: 127976668, type: 'User' },
            private: false,
            default_branch: 'master',
            visibility: 'public',
            permissions: { pull: true, push: false, admin: false },
            html_url: 'https://github.com/JMedina255/TraceFlow_SCM_Sandbox',
            description: 'Sandbox de solo lectura',
          });
        }
      });

      afterAll(async () => {
        const mockClient = app.get<any>('IGitHubApiClient');
        if (Array.isArray(mockClient?.mockRepositories)) {
          mockClient.mockRepositories = mockClient.mockRepositories.filter((r: { id: number }) => r.id !== 1479802079);
        }
        await adminPool.query(
          `UPDATE traceflow.organization_github_installation
           SET status = 'SUSPENDED'
           WHERE organization_id = $1 AND installation_id = 12345678`,
          [orgExodoId],
        );
      });

      it('consulta directorio, filtros, paginación, ramas y último commit con RBAC y DA-06 sin escrituras', async () => {
        const beforeState = await state(projectId);
        const beforeAudits = await adminPool.query<{ n: number }>('SELECT count(*)::int AS n FROM traceflow.audit_log WHERE project_id=$1', [projectId]);

        expect((await request(app.getHttpServer()).get(projectPath(projectId) + '/github/directory')).status).toBe(401);
        expect((await dir(projectId, '', pu08Cookie)).status).toBe(403);
        expect((await dir(projectId, '', pu09ForeignCookie)).status).toBe(403);
        expect((await dir(projectId, '', unassignedCookie)).status).toBe(403);
        expect((await dir(projectId, '?installationId=99999999', pu09AuthCookie)).status).toBe(403);

        const emptyOrgRes = await dir(emptyOrgProjectId, '', pu09ForeignCookie);
        expect(emptyOrgRes.status).toBe(200);
        expect(emptyOrgRes.body.data.installations).toEqual([]);
        expect(emptyOrgRes.body.data.items).toEqual([]);

        const page1 = await dir(projectId, '?page=1&pageSize=2', readerCookie);
        expect(page1.status).toBe(200);
        expect(page1.body.data).toMatchObject({
          canConfigure: false,
          selectedInstallationId: 12345678,
          pagination: { page: 1, pageSize: 2, totalItems: 7, totalPages: 4 },
        });
        expect(page1.body.data.items).toHaveLength(2);

        const sandbox = await dir(projectId, '?q=Sandbox&permission=READ_ONLY&visibility=public', pu09AuthCookie);
        expect(sandbox.status).toBe(200);
        expect(sandbox.body.data.items).toHaveLength(1);
        expect(sandbox.body.data.items[0]).toMatchObject({
          fullName: 'JMedina255/TraceFlow_SCM_Sandbox',
          defaultBranch: 'master',
          visibility: 'public',
          effectiveAccess: 'READ_ONLY',
          linkStatus: 'UNLINKED',
          canLinkWithCurrentPermissions: false,
        });

        const branchesRes = await branches(projectId, 'JMedina255', 'TraceFlow_SCM_Sandbox', '?page=1&pageSize=2', readerCookie);
        expect(branchesRes.status).toBe(200);
        expect(branchesRes.body.data.defaultBranch).toBe('master');
        expect(branchesRes.body.data.branches.map((b: { name: string }) => b.name)).toEqual(['master', 'develop']);

        const commitRes = await lastCommit(projectId, 'JMedina255', 'TraceFlow_SCM_Sandbox', '?branch=master', readerCookie);
        expect(commitRes.status).toBe(200);
        expect(commitRes.body.data).toMatchObject({
          repoFullName: 'JMedina255/TraceFlow_SCM_Sandbox',
          branch: 'master',
        });
        expect(JSON.stringify(commitRes.body)).not.toMatch(/BEGIN (?:RSA )?PRIVATE KEY|gh[ps]_[A-Za-z0-9]+|Authorization/i);

        const afterAudits = await adminPool.query<{ n: number }>('SELECT count(*)::int AS n FROM traceflow.audit_log WHERE project_id=$1', [projectId]);
        expect(afterAudits.rows[0].n).toBe(beforeAudits.rows[0].n);
        expect(await state(projectId)).toEqual(beforeState);
      });

      it('navega directorio de repositorios, filtros, paginación, ramas y último commit en Chromium sin escrituras', async () => {
        const beforeState = await state(projectId);
        await checkInChromium([code]);
        expect(await state(projectId)).toEqual(beforeState);
      }, 90_000);
    });

    describe('H02-C.2.2: configuración Git temporal', () => {
      const devsecopsCode = 'PRJ-C22-DEVSECOPS';
      const noMetCode = 'PRJ-C22-SIN-MET';
      const pu08User = { id: randomUUID(), code: 'USR-C22-ADM', name: 'Admin C22', email: 'usr-c22-adm@exodo.pe' };
      const readerUser = { id: randomUUID(), code: 'USR-C22-ARQ', name: 'Elena C22', email: 'usr-c22-arq@exodo.pe' };
      const unassignedUser = { id: randomUUID(), code: 'USR-C22-DEV', name: 'No Asignado C22', email: 'usr-c22-dev@exodo.pe' };

      let devsecopsId = '';
      let noMetId = '';
      let pu08Cookie = '';
      let readerCookie = '';
      let unassignedCookie = '';

      const cfgCtx = (target: string, cookie = pu09AuthCookie) =>
        request(app.getHttpServer()).get(projectPath(target) + '/github/config-context').set('Cookie', cookie);

      beforeAll(async () => {
        for (const [u, roleId] of [[pu08User, 8], [readerUser, 3], [unassignedUser, 6]] as const) {
          await adminPool.query(`INSERT INTO traceflow.app_user (id,code,username,email,full_name,password_hash,position,status)
            SELECT $1,$2::text,lower($2::text),$3,$4,password_hash,'Área técnica','ACTIVE'
            FROM traceflow.app_user WHERE id=$5`, [u.id, u.code, u.email, u.name, userPu09Authorized.id]);
          await adminPool.query("INSERT INTO traceflow.user_role_assignment (user_id,role_id,status) VALUES ($1,$2,'ACTIVE')", [u.id, roleId]);
          await adminPool.query("INSERT INTO traceflow.organization_member (organization_id,user_id,status) VALUES ($1,$2,'ACTIVE')", [orgExodoId, u.id]);
        }
        const login = async (email: string, roleId: string) => {
          const res = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email, password: testPassword, requestedRoleId: roleId });
          expect(res.status).toBe(200);
          return res.headers['set-cookie']?.[0] || '';
        };
        pu08Cookie = await login(pu08User.email, 'PU-08');
        readerCookie = await login(readerUser.email, 'PU-03');
        unassignedCookie = await login(unassignedUser.email, 'PU-06');

        devsecopsId = await project(devsecopsCode);
        noMetId = await project(noMetCode);
        await adminPool.query(
          'INSERT INTO traceflow.user_project_assignment (user_id, project_id, assigned_by) VALUES ($1, $2, $3)',
          [readerUser.id, devsecopsId, userPu09Authorized.id],
        );

        const tpl = new MethodologyCatalogService().getTemplateByCode('DEVSECOPS')!;
        const input = { templateId: tpl.id, startDate: '2027-01-04', totalDurationDays: 90 };
        const gen = await preview(devsecopsId, input);
        expect(gen.status).toBe(201);
        expect((await confirm(devsecopsId, input, gen.body.data.metadata.deterministicHash, null)).status).toBe(200);

        await adminPool.query(
          `UPDATE traceflow.organization_github_installation
           SET status = 'ACTIVE', target_id = 501, account_login = 'exodo-org'
           WHERE organization_id = $1 AND installation_id = 12345678`,
          [orgExodoId],
        );

        const mockClient = app.get<any>('IGitHubApiClient');
        if (typeof mockClient?.addMockRepository === 'function') {
          mockClient.addMockRepository({
            id: 1479802079,
            name: 'TraceFlow_SCM_Sandbox',
            full_name: 'JMedina255/TraceFlow_SCM_Sandbox',
            owner: { login: 'JMedina255', id: 127976668, type: 'User' },
            private: false,
            default_branch: 'master',
            visibility: 'public',
            permissions: { pull: true, push: false, admin: false },
            html_url: 'https://github.com/JMedina255/TraceFlow_SCM_Sandbox',
            description: 'Sandbox de solo lectura',
          });
        }
      });

      afterAll(async () => {
        const mockClient = app.get<any>('IGitHubApiClient');
        if (Array.isArray(mockClient?.mockRepositories)) {
          mockClient.mockRepositories = mockClient.mockRepositories.filter((r: { id: number }) => r.id !== 1479802079);
        }
        await adminPool.query(
          `UPDATE traceflow.organization_github_installation
           SET status = 'SUSPENDED'
           WHERE organization_id = $1 AND installation_id = 12345678`,
          [orgExodoId],
        );
      });

      it('expone contexto MIMCP/ECS en solo lectura con RBAC y DA-06 y 0 escrituras', async () => {
        const beforeState = await state(devsecopsId);
        const beforeAudits = await adminPool.query<{ n: number }>('SELECT count(*)::int AS n FROM traceflow.audit_log WHERE project_id=$1', [devsecopsId]);

        expect((await request(app.getHttpServer()).get(projectPath(devsecopsId) + '/github/config-context')).status).toBe(401);
        expect((await cfgCtx(devsecopsId, pu08Cookie)).status).toBe(403);
        expect((await cfgCtx(devsecopsId, pu09ForeignCookie)).status).toBe(403);
        expect((await cfgCtx(devsecopsId, unassignedCookie)).status).toBe(403);

        const readerRes = await cfgCtx(devsecopsId, readerCookie);
        expect(readerRes.status).toBe(200);
        expect(readerRes.body.data).toMatchObject({
          canConfigure: false,
          methodology: {
            hasConfirmedSnapshot: true,
            templateCode: 'DEVSECOPS',
            suggestedStrategy: 'TRUNK_BASED',
          },
        });
        expect(readerRes.body.data.ecsReferences.length).toBeGreaterThan(0);

        const noMetRes = await cfgCtx(noMetId, pu09AuthCookie);
        expect(noMetRes.status).toBe(200);
        expect(noMetRes.body.data).toMatchObject({
          canConfigure: true,
          methodology: {
            hasConfirmedSnapshot: false,
            suggestedStrategy: null,
          },
        });

        const afterAudits = await adminPool.query<{ n: number }>('SELECT count(*)::int AS n FROM traceflow.audit_log WHERE project_id=$1', [devsecopsId]);
        expect(afterAudits.rows[0].n).toBe(beforeAudits.rows[0].n);
        expect(await state(devsecopsId)).toEqual(beforeState);
      });

      it('configura estrategia, ramas, validaciones, vista previa y aviso al descartar en Chromium sin escrituras', async () => {
        const beforeDev = await state(devsecopsId);
        const beforeNoMet = await state(noMetId);
        await checkInChromium([devsecopsCode, noMetCode]);
        expect(await state(devsecopsId)).toEqual(beforeDev);
        expect(await state(noMetId)).toEqual(beforeNoMet);
      }, 90_000);
    });

    describe('H02-C.2.3: persistencia y vinculación Git', () => {
      const devsecopsCode = 'PRJ-C23-DEVSECOPS';
      const noMetCode = 'PRJ-C23-SIN-MET';
      const otherCode = 'PRJ-C23-OTRO';
      const migration = '202612020001_github_config_versions';
      const migrateFile = (file: string) => adminPool.query(certMigrationSql(
        fs.readFileSync(path.resolve('../supabase/migrations', file + '.sql'), 'utf8'),
      ));

      const pu08User = { id: randomUUID(), code: 'USR-C23-ADM', name: 'Admin C23', email: 'usr-c23-adm@exodo.pe' };
      const readerUser = { id: randomUUID(), code: 'USR-C23-ARQ', name: 'Elena C23', email: 'usr-c23-arq@exodo.pe' };
      const unassignedUser = { id: randomUUID(), code: 'USR-C23-DEV', name: 'No Asignado C23', email: 'usr-c23-dev@exodo.pe' };

      let devsecopsId = '';
      let noMetId = '';
      let otherId = '';
      let snapshotId = '';
      let pu08Cookie = '';
      let readerCookie = '';
      let unassignedCookie = '';
      const readOnlyRepoId = 2479802079;
      const emptyPushRepoId = 2479802080;

      const cfgCtx = (target: string, cookie = pu09AuthCookie) =>
        request(app.getHttpServer()).get(projectPath(target) + '/github/config-context').set('Cookie', cookie);
      const saveGitDraft = (target: string, body: object, cookie = pu09AuthCookie) =>
        request(app.getHttpServer()).patch(projectPath(target) + '/github/config/draft').set('Cookie', cookie).send(body);
      const confirmGit = (target: string, body: object, cookie = pu09AuthCookie) =>
        request(app.getHttpServer()).put(projectPath(target) + '/github/config/confirm').set('Cookie', cookie).send(body);
      const revalidateGit = (target: string, cookie = pu09AuthCookie) =>
        request(app.getHttpServer()).post(projectPath(target) + '/github/config/revalidate').set('Cookie', cookie).send({});

      beforeAll(async () => {
        for (const [u, roleId] of [[pu08User, 8], [readerUser, 3], [unassignedUser, 6]] as const) {
          await adminPool.query(`INSERT INTO traceflow.app_user (id,code,username,email,full_name,password_hash,position,status)
            SELECT $1,$2::text,lower($2::text),$3,$4,password_hash,'Área técnica','ACTIVE'
            FROM traceflow.app_user WHERE id=$5`, [u.id, u.code, u.email, u.name, userPu09Authorized.id]);
          await adminPool.query("INSERT INTO traceflow.user_role_assignment (user_id,role_id,status) VALUES ($1,$2,'ACTIVE')", [u.id, roleId]);
          await adminPool.query("INSERT INTO traceflow.organization_member (organization_id,user_id,status) VALUES ($1,$2,'ACTIVE')", [orgExodoId, u.id]);
        }
        const login = async (email: string, roleId: string) => {
          const res = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email, password: testPassword, requestedRoleId: roleId });
          expect(res.status).toBe(200);
          return res.headers['set-cookie']?.[0] || '';
        };
        pu08Cookie = await login(pu08User.email, 'PU-08');
        readerCookie = await login(readerUser.email, 'PU-03');
        unassignedCookie = await login(unassignedUser.email, 'PU-06');

        devsecopsId = await project(devsecopsCode);
        noMetId = await project(noMetCode);
        otherId = await project(otherCode);
        await adminPool.query(
          'INSERT INTO traceflow.user_project_assignment (user_id, project_id, assigned_by) VALUES ($1, $2, $3)',
          [readerUser.id, devsecopsId, userPu09Authorized.id],
        );

        const tpl = new MethodologyCatalogService().getTemplateByCode('DEVSECOPS')!;
        const input = { templateId: tpl.id, startDate: '2027-01-04', totalDurationDays: 90 };
        const gen = await preview(devsecopsId, input);
        expect(gen.status).toBe(201);
        const conf = await confirm(devsecopsId, input, gen.body.data.metadata.deterministicHash, null);
        expect(conf.status).toBe(200);
        snapshotId = conf.body.data.methodology.snapshot.id;

        await adminPool.query(
          `UPDATE traceflow.organization_github_installation
           SET status = 'ACTIVE', target_id = 501, account_login = 'exodo-org',
               permissions = '{"issues":"write","contents":"write","pull_requests":"write","metadata":"read"}'::jsonb
           WHERE organization_id = $1 AND installation_id = 12345678`,
          [orgExodoId],
        );

        const mockClient = app.get<any>('IGitHubApiClient');
        if (typeof mockClient?.addMockRepository === 'function') {
          mockClient.addMockRepository({
            id: readOnlyRepoId,
            name: 'ReadOnly_Sandbox',
            full_name: 'exodo-org/ReadOnly_Sandbox',
            owner: { login: 'exodo-org', id: 501, type: 'Organization' },
            private: false,
            default_branch: 'master',
            visibility: 'public',
            permissions: { pull: true, push: false, admin: false },
            html_url: 'https://github.com/exodo-org/ReadOnly_Sandbox',
            description: 'Repositorio sintético de solo lectura',
          });
          mockClient.addMockRepository({
            id: emptyPushRepoId,
            name: 'Empty_Repo',
            full_name: 'exodo-org/Empty_Repo',
            owner: { login: 'exodo-org', id: 501, type: 'Organization' },
            private: true,
            default_branch: 'master',
            visibility: 'private',
            permissions: { pull: true, push: true, admin: true },
            html_url: 'https://github.com/exodo-org/Empty_Repo',
            description: 'Repositorio sintético vacío sin ramas',
          });
        }
        if (typeof mockClient?.setMockRepoBranches === 'function') {
          mockClient.setMockRepoBranches(emptyPushRepoId, []);
        }
      });

      afterAll(async () => {
        const mockClient = app.get<any>('IGitHubApiClient');
        if (typeof mockClient?.setMockRepoBranches === 'function') {
          mockClient.setMockRepoBranches(emptyPushRepoId, null);
        }
        if (Array.isArray(mockClient?.mockRepositories)) {
          mockClient.mockRepositories = mockClient.mockRepositories.filter(
            (r: { id: number }) => ![readOnlyRepoId, emptyPushRepoId].includes(r.id),
          );
        }
        await adminPool.query(
          `UPDATE traceflow.organization_github_installation
           SET status = 'SUSPENDED'
           WHERE organization_id = $1 AND installation_id = 12345678`,
          [orgExodoId],
        );
      });

      it('revierte y reaplica la migración incremental con privilegios mínimos e inmutabilidad', async () => {
        await migrateFile(migration);
        await migrateFile(migration);
        const reg = async () => (await adminPool.query(
          `SELECT to_regclass('traceflow.project_github_config_revision') IS NOT NULL AS github_cfg`,
        )).rows[0];
        expect(await reg()).toEqual({ github_cfg: true });

        const grants = (await appPool.query(`SELECT
          has_table_privilege(current_user, 'traceflow.project_github_config_revision', 'SELECT') AS select,
          has_table_privilege(current_user, 'traceflow.project_github_config_revision', 'INSERT') AS insert,
          has_table_privilege(current_user, 'traceflow.project_github_config_revision', 'UPDATE') AS update,
          has_table_privilege(current_user, 'traceflow.project_github_config_revision', 'DELETE') AS delete,
          has_table_privilege(current_user, 'traceflow.project_github_config_revision', 'TRUNCATE') AS truncate`)).rows[0];
        expect(grants).toEqual({ select: true, insert: true, update: true, delete: false, truncate: false });

        await migrateFile(migration + '_rollback');
        await migrateFile(migration + '_rollback');
        expect(await reg()).toEqual({ github_cfg: false });
        await migrateFile(migration);
        expect(await reg()).toEqual({ github_cfg: true });
      });

      it('guarda y recupera borrador en solo lectura y vacío, respeta RBAC/DA-06 y bloquea bypass y push=false', async () => {
        const roDraftPayload = {
          installationId: 12345678,
          repoId: readOnlyRepoId,
          repoOwner: 'exodo-org',
          repoName: 'ReadOnly_Sandbox',
          strategy: 'TRUNK_BASED',
          primaryBranch: 'master',
          proposedBranches: [
            { name: 'release/v1.0', purpose: 'RELEASE', baseBranch: 'master', protected: true, ecsPathPrefix: 'docs/' },
          ],
          snapshotId,
          deliverablesRevisionId: null,
          baseVersion: 0,
          expectedRevision: null,
        };

        for (const [cookie, expected] of [
          ['', 401],
          [pu09RevokedCookie, 403],
          [pu09ForeignCookie, 403],
          [pu01StakeholderCookie, 403],
          [pu08Cookie, 403],
          [unassignedCookie, 403],
          [readerCookie, 403],
        ] as const) {
          expect((await saveGitDraft(devsecopsId, roDraftPayload, cookie)).status).toBe(expected);
        }

        // Bloquea bypass desde /setup/progress
        const bypassRes = await request(app.getHttpServer())
          .patch(projectPath(devsecopsId) + '/setup/progress')
          .set('Cookie', pu09AuthCookie)
          .send({ wizardStep: 4, draftPayload: { github_completed: true, githubDraft: {} } });
        expect(bypassRes.status).toBe(400);

        // Referencia residual main cuando rama principal es master debe rechazarse
        const residualRes = await saveGitDraft(devsecopsId, {
          ...roDraftPayload,
          proposedBranches: [
            { name: 'release/v1.0', purpose: 'RELEASE', baseBranch: 'main', protected: true, ecsPathPrefix: 'docs/' },
          ],
        });
        expect(residualRes.status).toBe(400);

        // Guardar borrador en solo lectura (push=false) y repo vacío sí funciona sin activar vinculación
        const savedRo = await saveGitDraft(devsecopsId, roDraftPayload);
        expect(savedRo.status).toBe(200);
        expect(savedRo.body.data.wasIdempotent).toBe(false);
        const roDraftId: string = savedRo.body.data.draft.id;

        // Idempotencia al reenviar exactamente el mismo borrador
        const savedIdem = await saveGitDraft(devsecopsId, { ...roDraftPayload, expectedRevision: roDraftId });
        expect(savedIdem.status).toBe(200);
        expect(savedIdem.body.data.wasIdempotent).toBe(true);

        // Lectura recupera el borrador para el gestor, lo oculta para el lector
        const mgrCtx = await cfgCtx(devsecopsId, pu09AuthCookie);
        expect(mgrCtx.status).toBe(200);
        expect(mgrCtx.body.data.persistence.draft.id).toBe(roDraftId);
        expect(mgrCtx.body.data.persistence.confirmed).toBeNull();
        const readerCtx = await cfgCtx(devsecopsId, readerCookie);
        expect(readerCtx.status).toBe(200);
        expect(readerCtx.body.data.persistence.draft).toBeNull();

        // Bloqueo de confirmación operativa con push=false
        const blockedPush = await confirmGit(devsecopsId, {
          draftRevision: roDraftId,
          snapshotId,
          deliverablesRevisionId: null,
        });
        expect(blockedPush.status).toBe(403);

        // Bloqueo de confirmación operativa con repositorio vacío aunque tenga push=true
        const emptyDraft = await saveGitDraft(devsecopsId, {
          ...roDraftPayload,
          repoId: emptyPushRepoId,
          repoName: 'Empty_Repo',
          expectedRevision: roDraftId,
        });
        expect(emptyDraft.status).toBe(200);
        const blockedEmpty = await confirmGit(devsecopsId, {
          draftRevision: emptyDraft.body.data.draft.id,
          snapshotId,
          deliverablesRevisionId: null,
        });
        expect(blockedEmpty.status).toBe(400);

        // Guardar también borrador válido sin metodología confirmada
        const noMetSave = await saveGitDraft(noMetId, {
          ...roDraftPayload,
          snapshotId: null,
        });
        expect(noMetSave.status).toBe(200);
        expect((await state(noMetId)).setup.github_completed).toBe(false);
        expect((await state(devsecopsId)).setup.github_completed).toBe(false);
        expect((await state(devsecopsId)).status).toBe('BORRADOR');
      });

      it('serializa concurrencia, garantiza idempotencia y rollback transaccional, vincula por servicio existente y revalida cambios', async () => {
        const beforeCtx = await cfgCtx(devsecopsId, pu09AuthCookie);
        const currentDraftId: string = beforeCtx.body.data.persistence.draft.id;

        // Preparar borrador sobre repositorio con push=true y ramas existentes (exodo-org/billetera-fintech-repo)
        const pushDraftPayload = {
          installationId: 12345678,
          repoId: 9004,
          repoOwner: 'exodo-org',
          repoName: 'billetera-fintech-repo',
          strategy: 'TRUNK_BASED',
          primaryBranch: 'main',
          proposedBranches: [
            { name: 'release/v1.0', purpose: 'RELEASE', baseBranch: 'main', protected: true, ecsPathPrefix: 'docs/' },
          ],
          snapshotId,
          deliverablesRevisionId: null,
          baseVersion: 0,
          expectedRevision: currentDraftId,
        };
        const savedPush = await saveGitDraft(devsecopsId, pushDraftPayload);
        expect(savedPush.status).toBe(200);
        const pushDraftId: string = savedPush.body.data.draft.id;

        // Rollback transaccional ante fallo de auditoría SHA-256
        const auditSvc = app.get(AuditService);
        const auditSpy = vi.spyOn(auditSvc, 'logEvent').mockRejectedValueOnce(new Error('audit failure'));
        try {
          const failedConfirm = await confirmGit(devsecopsId, {
            draftRevision: pushDraftId,
            snapshotId,
            deliverablesRevisionId: null,
          });
          expect(failedConfirm.status).toBe(500);
        } finally {
          auditSpy.mockRestore();
        }
        expect((await state(devsecopsId)).setup.github_completed).toBe(false);
        const linkAfterFail = await adminPool.query('SELECT count(*)::int AS n FROM traceflow.github_integration WHERE project_id=$1', [devsecopsId]);
        expect(linkAfterFail.rows[0].n).toBe(0);

        // Confirmación concurrente Promise.all: exactamente una versión y respuesta idempotente en la segunda
        const confirmResults = await Promise.all([
          confirmGit(devsecopsId, { draftRevision: pushDraftId, snapshotId, deliverablesRevisionId: null }),
          confirmGit(devsecopsId, { draftRevision: pushDraftId, snapshotId, deliverablesRevisionId: null }),
        ]);
        expect(confirmResults.every(r => r.status === 200)).toBe(true);
        expect(confirmResults.filter(r => r.body.data.wasIdempotent === false)).toHaveLength(1);
        expect(confirmResults.filter(r => r.body.data.wasIdempotent === true)).toHaveLength(1);

        // Verificar proyecto permanece BORRADOR, 0 ECS oficiales, 0 líneas base, 0 webhooks y github_completed=true
        const afterConfirmState = await state(devsecopsId);
        expect(afterConfirmState.status).toBe('BORRADOR');
        expect(afterConfirmState.setup.github_completed).toBe(true);
        expect(afterConfirmState.ecs).toBe(0);
        expect(afterConfirmState.baselines).toBe(0);

        const activeLinks = await adminPool.query(
          'SELECT repo_full_name, default_branch, validation_status FROM traceflow.github_integration WHERE project_id=$1',
          [devsecopsId],
        );
        expect(activeLinks.rows).toEqual([
          { repo_full_name: 'exodo-org/billetera-fintech-repo', default_branch: 'main', validation_status: 'VALIDATED' },
        ]);

        // Inmutabilidad SQL sobre la versión confirmada (trigger 23514) y prohibición de repositorio duplicado en otro proyecto
        await expect(
          adminPool.query("UPDATE traceflow.project_github_config_revision SET repo_full_name='hack/repo' WHERE project_id=$1 AND version IS NOT NULL", [devsecopsId]),
        ).rejects.toMatchObject({ code: '23514' });

        const dupOther = await saveGitDraft(otherId, {
          installationId: 12345678,
          repoId: 9004,
          repoOwner: 'exodo-org',
          repoName: 'billetera-fintech-repo',
          strategy: 'GITHUB_FLOW',
          primaryBranch: 'main',
          proposedBranches: [],
          snapshotId: null,
          deliverablesRevisionId: null,
          baseVersion: 0,
          expectedRevision: null,
        });
        expect(dupOther.status).toBe(409);

        // Cambio metodológico invalida github_completed y dispara revalidación
        const scrum = new MethodologyCatalogService().getTemplateByCode('SCRUM')!;
        const scrumInput = { templateId: scrum.id, startDate: '2027-02-01', sprintDurationWeeks: 2, totalCyclesEstimated: 4 };
        const scrumGen = await preview(devsecopsId, scrumInput);
        expect(scrumGen.status).toBe(201);
        const scrumConf = await confirm(devsecopsId, scrumInput, scrumGen.body.data.metadata.deterministicHash, 1);
        expect(scrumConf.status).toBe(200);
        const nextSnapshotId: string = scrumConf.body.data.methodology.snapshot.id;

        expect((await state(devsecopsId)).setup.github_completed).toBe(false);
        const staleCtx = await cfgCtx(devsecopsId, pu09AuthCookie);
        expect(staleCtx.body.data.persistence.revalidation.required).toBe(true);
        expect(staleCtx.body.data.persistence.revalidation.checks.methodologyChanged).toBe(true);

        // Revocación de permisos push detectada por revalidación
        const mockClient = app.get<any>('IGitHubApiClient');
        const linkedMock = mockClient.mockRepositories.find((r: any) => r.id === 9004);
        linkedMock.permissions.push = false;
        try {
          const revRes = await revalidateGit(devsecopsId);
          expect(revRes.status).toBe(200);
          expect(revRes.body.data.revalidation.status).toBe('OPERATIONAL_BLOCKED');
          expect(revRes.body.data.revalidation.checks.permissionsRevoked).toBe(true);
          expect((await state(devsecopsId)).setup.github_completed).toBe(false);
        } finally {
          linkedMock.permissions.push = true;
        }

        // Guardar y confirmar v2 alineada al nuevo snapshot recupera github_completed=true
        const v2Draft = await saveGitDraft(devsecopsId, {
          installationId: 12345678,
          repoId: 9004,
          repoOwner: 'exodo-org',
          repoName: 'billetera-fintech-repo',
          strategy: 'GITHUB_FLOW',
          primaryBranch: 'main',
          proposedBranches: [
            { name: 'feature/sprint-1', purpose: 'FEATURE', baseBranch: 'main', protected: false, ecsPathPrefix: 'src/' },
          ],
          snapshotId: nextSnapshotId,
          deliverablesRevisionId: null,
          baseVersion: 1,
          expectedRevision: null,
        });
        expect(v2Draft.status).toBe(200);
        const v2Conf = await confirmGit(devsecopsId, {
          draftRevision: v2Draft.body.data.draft.id,
          snapshotId: nextSnapshotId,
          deliverablesRevisionId: null,
        });
        expect(v2Conf.status).toBe(200);
        expect(v2Conf.body.data.confirmed.version).toBe(2);
        expect((await state(devsecopsId)).setup.github_completed).toBe(true);
      });

      it('persiste borrador, confirma operativamente y revalida cambios en Chromium con fixtures sintéticos', async () => {
        await checkInChromium([devsecopsCode, noMetCode]);
        const finalState = await state(devsecopsId);
        expect(finalState.status).toBe('BORRADOR');
        expect(finalState.ecs).toBe(0);
        expect(finalState.baselines).toBe(0);
      }, 90_000);
    });

    describe('H02-C.2.3-R: DDL completo, guarda mock y diferenciación visual', () => {
      const migration = '202612020001_github_config_versions';
      const migrateFile = (file: string) => adminPool.query(certMigrationSql(
        fs.readFileSync(path.resolve('../supabase/migrations', file + '.sql'), 'utf8'),
      ));
      const c23rDevCode = 'PRJ-C23R-DEVSECOPS';
      const c23rNoMetCode = 'PRJ-C23R-SIN-MET';
      const roRepoId = 2479802079;
      let c23rDevId = '';
      let c23rNoMetId = '';
      let snapshotV2Id = '';

      beforeAll(async () => {
        await migrateFile(migration);
        c23rDevId = await project(c23rDevCode);
        c23rNoMetId = await project(c23rNoMetCode);

        const dev = new MethodologyCatalogService().getTemplateByCode('DEVSECOPS')!;
        const devIn = { templateId: dev.id, startDate: '2027-01-04', totalDurationDays: 90 };
        const devGen = await preview(c23rDevId, devIn);
        expect(devGen.status).toBe(201);
        const devConf = await confirm(c23rDevId, devIn, devGen.body.data.metadata.deterministicHash, null);
        expect(devConf.status).toBe(200);

        const scrum = new MethodologyCatalogService().getTemplateByCode('SCRUM')!;
        const scrIn = { templateId: scrum.id, startDate: '2027-02-01', sprintDurationWeeks: 2, totalCyclesEstimated: 4 };
        const scrGen = await preview(c23rDevId, scrIn);
        expect(scrGen.status).toBe(201);
        const scrConf = await confirm(c23rDevId, scrIn, scrGen.body.data.metadata.deterministicHash, 1);
        expect(scrConf.status).toBe(200);
        snapshotV2Id = scrConf.body.data.methodology.snapshot.id;

        await adminPool.query(
          `UPDATE traceflow.organization_github_installation
           SET status = 'ACTIVE', target_id = 501, account_login = 'exodo-org',
               permissions = '{"issues":"write","contents":"write","pull_requests":"write","metadata":"read"}'::jsonb
           WHERE organization_id = $1 AND installation_id = 12345678`,
          [orgExodoId],
        );
        const mockClient = app.get<any>('IGitHubApiClient');
        if (typeof mockClient?.addMockRepository === 'function') {
          mockClient.mockRepositories = mockClient.mockRepositories.filter((r: { id: number }) => r.id !== roRepoId);
          mockClient.addMockRepository({
            id: roRepoId,
            name: 'ReadOnly_Sandbox',
            full_name: 'exodo-org/ReadOnly_Sandbox',
            owner: { login: 'exodo-org', id: 501, type: 'Organization' },
            private: false,
            default_branch: 'master',
            visibility: 'public',
            permissions: { pull: true, push: false, admin: false },
            html_url: 'https://github.com/exodo-org/ReadOnly_Sandbox',
            description: 'Repositorio sintético de solo lectura',
          });
        }
      });

      afterAll(async () => {
        const mockClient = app.get<any>('IGitHubApiClient');
        if (Array.isArray(mockClient?.mockRepositories)) {
          mockClient.mockRepositories = mockClient.mockRepositories.filter((r: { id: number }) => r.id !== roRepoId);
        }
        await adminPool.query(
          `UPDATE traceflow.organization_github_installation
           SET status = 'SUSPENDED'
           WHERE organization_id = $1 AND installation_id = 12345678`,
          [orgExodoId],
        );
      });

      it('verifica rollback/reaplicación, 4 FK RESTRICT, 6 CHECK, unicidad, inmutabilidad UPDATE/DELETE y privilegios mínimos', async () => {
        await migrateFile(migration + '_rollback');
        await migrateFile(migration + '_rollback');
        const absent = await adminPool.query(`SELECT to_regclass('traceflow.project_github_config_revision') IS NOT NULL AS exists`);
        expect(absent.rows[0].exists).toBe(false);
        await migrateFile(migration);
        await migrateFile(migration);

        const privs = (await appPool.query(`SELECT
          has_table_privilege(current_user, 'traceflow.project_github_config_revision', 'SELECT') AS select,
          has_table_privilege(current_user, 'traceflow.project_github_config_revision', 'INSERT') AS insert,
          has_table_privilege(current_user, 'traceflow.project_github_config_revision', 'UPDATE') AS update,
          has_table_privilege(current_user, 'traceflow.project_github_config_revision', 'DELETE') AS delete,
          has_table_privilege(current_user, 'traceflow.project_github_config_revision', 'TRUNCATE') AS truncate,
          has_table_privilege(current_user, 'traceflow.project_github_config_revision', 'REFERENCES') AS refs,
          has_table_privilege(current_user, 'traceflow.project_github_config_revision', 'TRIGGER') AS trig`)).rows[0];
        expect(privs).toEqual({
          select: true,
          insert: true,
          update: true,
          delete: false,
          truncate: false,
          refs: false,
          trig: false,
        });

        const validHash = 'a'.repeat(64);
        const ddlPrjId = await project('PRJ-C23R-DDL');

        // 4 FK RESTRICT (project_id, snapshot_id, github_integration_id, actor_id)
        for (const [col, fakeVal] of [
          ['project_id', randomUUID()],
          ['snapshot_id', randomUUID()],
          ['github_integration_id', randomUUID()],
          ['actor_id', randomUUID()],
        ] as const) {
          await expect(adminPool.query(
            `INSERT INTO traceflow.project_github_config_revision
               (project_id, snapshot_id, github_integration_id, base_version, version, installation_id, github_repo_id, repo_full_name, config, content_hash, actor_id)
             VALUES ($1, $2, $3, 0, NULL, 12345678, 9001, 'exodo-org/pasarela-core', '{}'::jsonb, $4, $5)`,
            [
              col === 'project_id' ? fakeVal : ddlPrjId,
              col === 'snapshot_id' ? fakeVal : null,
              col === 'github_integration_id' ? fakeVal : null,
              validHash,
              col === 'actor_id' ? fakeVal : userPu09Authorized.id,
            ],
          )).rejects.toMatchObject({ code: '23503' });
        }

        // 6 CHECKs: base_version, version, installation_id, github_repo_id, jsonb_typeof, content_hash
        for (const [baseV, ver, instId, repoId, cfgJson, hashVal] of [
          [-1, null, 12345678, 9001, '{}', validHash],
          [0, 2, 12345678, 9001, '{}', validHash],
          [0, null, 0, 9001, '{}', validHash],
          [0, null, 12345678, 0, '{}', validHash],
          [0, null, 12345678, 9001, '[]', validHash],
          [0, null, 12345678, 9001, '{}', 'invalid-hash'],
        ] as const) {
          await expect(adminPool.query(
            `INSERT INTO traceflow.project_github_config_revision
               (project_id, base_version, version, installation_id, github_repo_id, repo_full_name, config, content_hash, actor_id)
             VALUES ($1, $2, $3, $4, $5, 'exodo-org/pasarela-core', $6::jsonb, $7, $8)`,
            [ddlPrjId, baseV, ver, instId, repoId, cfgJson, hashVal, userPu09Authorized.id],
          )).rejects.toMatchObject({ code: '23514' });
        }

        // Borrador único (23505) y versión confirmada única (23505)
        const d1 = (await adminPool.query<{ id: string }>(
          `INSERT INTO traceflow.project_github_config_revision
             (project_id, snapshot_id, base_version, version, installation_id, github_repo_id, repo_full_name, config, content_hash, actor_id)
           VALUES ($1, $2, 0, NULL, 12345678, 9001, 'exodo-org/pasarela-core', '{}'::jsonb, $3, $4)
           RETURNING id`,
          [ddlPrjId, snapshotV2Id, validHash, userPu09Authorized.id],
        )).rows[0];
        await expect(adminPool.query(
          `INSERT INTO traceflow.project_github_config_revision
             (project_id, base_version, version, installation_id, github_repo_id, repo_full_name, config, content_hash, actor_id)
           VALUES ($1, 0, NULL, 12345678, 9001, 'exodo-org/pasarela-core', '{}'::jsonb, $2, $3)`,
          [ddlPrjId, validHash, userPu09Authorized.id],
        )).rejects.toMatchObject({ code: '23505' });

        await adminPool.query(
          `UPDATE traceflow.project_github_config_revision SET version = 1 WHERE id = $1`,
          [d1.id],
        );
        await expect(adminPool.query(
          `INSERT INTO traceflow.project_github_config_revision
             (project_id, base_version, version, installation_id, github_repo_id, repo_full_name, config, content_hash, actor_id)
           VALUES ($1, 0, 1, 12345678, 9001, 'exodo-org/pasarela-core', '{}'::jsonb, $2, $3)`,
          [ddlPrjId, validHash, userPu09Authorized.id],
        )).rejects.toMatchObject({ code: '23505' });

        // Inmutabilidad UPDATE y DELETE (23514) sobre versión confirmada y FK ON DELETE RESTRICT
        await expect(adminPool.query(
          `UPDATE traceflow.project_github_config_revision SET repo_full_name = 'x/y' WHERE id = $1`,
          [d1.id],
        )).rejects.toMatchObject({ code: '23514' });
        await expect(adminPool.query(
          `DELETE FROM traceflow.project_github_config_revision WHERE id = $1`,
          [d1.id],
        )).rejects.toMatchObject({ code: '23514' });
        await expect(adminPool.query(
          `DELETE FROM traceflow.project WHERE id = $1`,
          [ddlPrjId],
        )).rejects.toMatchObject({ code: '23503' });
        const fkRows = await adminPool.query<{ conname: string; confdeltype: string }>(
          `SELECT conname, confdeltype
           FROM pg_constraint
           WHERE conrelid = 'traceflow.project_github_config_revision'::regclass AND contype = 'f'
           ORDER BY conname`,
        );
        expect(fkRows.rows).toHaveLength(4);
        expect(fkRows.rows.every(r => r.confdeltype === 'r')).toBe(true);
      });

      it('impide que modo mock acredite vinculación real o activación y actualiza verificación visual en Chromium', async () => {
        // Sembrar borrador+confirmación simulada v2 en c23rDevId para contrastar en Chromium
        const d1 = await request(app.getHttpServer())
          .patch(projectPath(c23rDevId) + '/github/config/draft')
          .set('Cookie', pu09AuthCookie)
          .send({
            installationId: 12345678,
            repoId: 9004,
            repoOwner: 'exodo-org',
            repoName: 'billetera-fintech-repo',
            strategy: 'GITHUB_FLOW',
            primaryBranch: 'main',
            proposedBranches: [
              { name: 'feature/sprint-1', purpose: 'FEATURE', baseBranch: 'main', protected: false, ecsPathPrefix: 'src/' },
            ],
            snapshotId: snapshotV2Id,
            deliverablesRevisionId: null,
            baseVersion: 0,
            expectedRevision: null,
          });
        expect(d1.status).toBe(200);
        const c1 = await request(app.getHttpServer())
          .put(projectPath(c23rDevId) + '/github/config/confirm')
          .set('Cookie', pu09AuthCookie)
          .send({ draftRevision: d1.body.data.draft.id, snapshotId: snapshotV2Id, deliverablesRevisionId: null });
        expect(c1.status).toBe(200);
        expect(c1.body.data.wasMock).toBe(true);
        expect(c1.body.data.context.persistence.realLinkAccredited).toBe(false);

        const d2 = await request(app.getHttpServer())
          .patch(projectPath(c23rDevId) + '/github/config/draft')
          .set('Cookie', pu09AuthCookie)
          .send({
            installationId: 12345678,
            repoId: 9004,
            repoOwner: 'exodo-org',
            repoName: 'billetera-fintech-repo',
            strategy: 'GITHUB_FLOW',
            primaryBranch: 'main',
            proposedBranches: [
              { name: 'feature/sprint-1', purpose: 'FEATURE', baseBranch: 'main', protected: false, ecsPathPrefix: 'src/' },
            ],
            snapshotId: snapshotV2Id,
            deliverablesRevisionId: null,
            baseVersion: 1,
            expectedRevision: null,
          });
        expect(d2.status).toBe(200);
        const c2 = await request(app.getHttpServer())
          .put(projectPath(c23rDevId) + '/github/config/confirm')
          .set('Cookie', pu09AuthCookie)
          .send({ draftRevision: d2.body.data.draft.id, snapshotId: snapshotV2Id, deliverablesRevisionId: null });
        expect(c2.status).toBe(200);
        expect(c2.body.data.confirmed.version).toBe(2);

        // Diagnóstico en modo mock nunca habilita linkRepository, writeOperations ni projectActivation
        const diag = await request(app.getHttpServer())
          .get(projectPath(c23rDevId) + '/github/diagnostics')
          .set('Cookie', pu09AuthCookie);
        expect(diag.status).toBe(200);
        expect(diag.body.data.state).toBe('MOCK');
        expect(diag.body.data.capabilities.linkRepository.enabled).toBe(false);
        expect(diag.body.data.capabilities.writeOperations.enabled).toBe(false);
        expect(diag.body.data.capabilities.projectActivation.enabled).toBe(false);

        // Sembrar borrador en c23rNoMetId para revalidación visual sin metodología
        const roNoMet = await request(app.getHttpServer())
          .patch(projectPath(c23rNoMetId) + '/github/config/draft')
          .set('Cookie', pu09AuthCookie)
          .send({
            installationId: 12345678,
            repoId: roRepoId,
            repoOwner: 'exodo-org',
            repoName: 'ReadOnly_Sandbox',
            strategy: 'TRUNK_BASED',
            primaryBranch: 'master',
            proposedBranches: [
              { name: 'release/v1.0', purpose: 'RELEASE', baseBranch: 'master', protected: true, ecsPathPrefix: 'docs/' },
            ],
            snapshotId: null,
            deliverablesRevisionId: null,
            baseVersion: 0,
            expectedRevision: null,
          });
        expect(roNoMet.status).toBe(200);

        await checkInChromium([c23rDevCode, c23rNoMetCode]);
      }, 90_000);
    });
  }
);
