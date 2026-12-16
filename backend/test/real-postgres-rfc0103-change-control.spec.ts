import 'reflect-metadata';
import { createHash, generateKeyPairSync, randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter.js';
import { quoteSqlIdentifier } from '../src/common/guards/test-isolation.guard.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { computeGitConfigHash, type PersistedGitHubConfig } from '../src/modules/github/github-config-context.js';
import { assertCertLease, assertCertServer, certAdminConfig, CERT_DATABASE, requireCertRuntime } from './helpers/cert-target.js';

const sha = (value: string) => createHash('sha256').update(value).digest('hex');

describe('RFC-01..03 · Admisión, Subsanación, Análisis de Impacto, Doble Llave y CCB en CERT', { timeout: 60000 }, () => {
  const tag = randomBytes(5).toString('hex');
  const organization = randomUUID();
  const password = randomBytes(32).toString('hex');
  const installationId = randomInt(400_000_000_000, 490_000_000_000);
  const accountId = randomInt(500_000_000_000, 590_000_000_000);
  const repoId = randomInt(600_000_000_000, 690_000_000_000);
  const owner = `cert-rfc-${tag}`;
  const repoName = `repo-rfc-${tag}`;
  const fullName = `${owner}/${repoName}`;

  const subjects = {
    requester: { id: randomUUID(), roles: [1], membership: 'MEMBER', canCreate: false },
    gestor: { id: randomUUID(), roles: [2], membership: 'MEMBER', canCreate: false },
    architect: { id: randomUUID(), roles: [3, 1], membership: 'MEMBER', canCreate: false },
    hybrid: { id: randomUUID(), roles: [2, 3], membership: 'MEMBER', canCreate: false },
    ccb1: { id: randomUUID(), roles: [4], membership: 'MEMBER', canCreate: false },
    ccb2: { id: randomUUID(), roles: [4], membership: 'MEMBER', canCreate: false },
    manager: { id: randomUUID(), roles: [9], membership: 'OWNER', canCreate: true },
    admin: { id: randomUUID(), roles: [8], membership: 'OWNER', canCreate: false },
  };
  type SessionKey =
    | 'requester'
    | 'gestor'
    | 'architect'
    | 'architectAsReq'
    | 'hybridGestor'
    | 'hybridArch'
    | 'ccb1'
    | 'ccb2'
    | 'admin';

  const userIds = Object.values(subjects).map((u) => u.id);
  const email = (key: keyof typeof subjects) => `rfc13-${tag}-${key}@example.invalid`;
  const cookies = new Map<SessionKey, string>();

  const prj = {
    id: randomUUID(),
    code: `PRJ-RFC-${tag.toUpperCase()}`,
    githubId: randomUUID(),
    revisionId: randomUUID(),
    ecsId: randomUUID(),
    ecsSecId: randomUUID(),
  };

  let db: pg.Client;
  let app: INestApplication;
  let seeded = false;
  let initialCertAudits = 0;

  let minorRfcId = '';
  let majorRfcId = '';
  const deletableRfcIds: string[] = [];

  async function loginAs(userKey: keyof typeof subjects, requestedRoleId?: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: email(userKey), password, requestedRoleId })
      .expect(200);
    const cookie = res.headers['set-cookie']?.[0]?.split(';')[0];
    expect(cookie).toMatch(/^tf_session=/);
    return cookie!;
  }

  async function verifyAuditChain(): Promise<number> {
    const { rows } = await db.query<{ prev_log_hash: string; curr_log_hash: string; canonical: string }>(
      "SELECT prev_log_hash,curr_log_hash,prev_log_hash||timestamp::text||COALESCE(actor_user_id::text,'ANONYMOUS')||" +
        "operation||COALESCE(payload_diff::text,'{}') AS canonical FROM traceflow.audit_log ORDER BY sequence_number",
    );
    let previous = '0'.repeat(64);
    for (const row of rows) {
      expect(row.prev_log_hash).toBe(previous);
      expect(row.curr_log_hash).toBe(sha(row.canonical));
      previous = row.curr_log_hash;
    }
    return rows.length;
  }

  beforeAll(async () => {
    const runtime = requireCertRuntime();
    expect(process.env.TRACEFLOW_CERT_NONDESTRUCTIVE).toBe('true');
    expect(process.env.ALLOW_DESTRUCTIVE_DATABASE_RESET).toBe('false');
    db = new pg.Client({ ...certAdminConfig(), database: CERT_DATABASE });
    await db.connect();
    await assertCertServer(db, CERT_DATABASE);
    await assertCertLease(db, runtime.lockPid, runtime.appUser);
    initialCertAudits = await verifyAuditChain();

    const role = quoteSqlIdentifier(runtime.appUser);
    await db.query(
      `GRANT CONNECT, TEMP ON DATABASE ${quoteSqlIdentifier(CERT_DATABASE)} TO ${role}; ` +
        `GRANT USAGE ON SCHEMA traceflow TO ${role}; ` +
        `GRANT SELECT ON ALL TABLES IN SCHEMA traceflow TO ${role}; ` +
        `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA traceflow TO ${role}; ` +
        `GRANT INSERT, UPDATE ON traceflow.user_session, traceflow.change_request, traceflow.impact_assessment TO ${role}; ` +
        `GRANT INSERT ON traceflow.change_authorization, traceflow.ccb_resolution, traceflow.ccb_vote TO ${role}; ` +
        `GRANT EXECUTE ON FUNCTION traceflow.append_audit_log TO ${role};`,
    );

    const key = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    vi.stubEnv('GITHUB_CLIENT_MODE', 'live');
    vi.stubEnv('ALLOW_MOCK_GITHUB', 'false');
    vi.stubEnv('GITHUB_APP_ID', '987654321');
    vi.stubEnv('GITHUB_APP_PRIVATE_KEY', key.privateKey);
    vi.stubEnv('GITHUB_WEBHOOK_SECRET', randomBytes(32).toString('hex'));
    app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new HttpExceptionFilter());
    app.use(cookieParser());
    await app.listen(0, '127.0.0.1');

    const passHash = await app.get(AuthService).hashPassword(password);
    await db.query('BEGIN');
    try {
      await db.query("INSERT INTO traceflow.organization(id,code,name,slug) VALUES($1,$2,'Org CERT RFC0103',$3)", [
        organization,
        `ORG-RFC-${tag}`,
        `rfc13-${tag}`,
      ]);

      for (const [idx, [name, u]] of Object.entries(subjects).entries()) {
        await db.query(
          'INSERT INTO traceflow.app_user(id,code,username,email,password_hash,full_name,can_create_projects) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [u.id, `USR-R13-${tag}-${idx}`, `r13-${tag}-${idx}`, email(name as keyof typeof subjects), passHash, `CERT ${name}`, u.canCreate],
        );
        for (let rIdx = 0; rIdx < u.roles.length; rIdx++) {
          await db.query('INSERT INTO traceflow.user_role_assignment(user_id,role_id,is_primary) VALUES($1,$2,$3)', [
            u.id,
            u.roles[rIdx],
            rIdx === 0,
          ]);
        }
        await db.query('INSERT INTO traceflow.organization_member(organization_id,user_id,role_in_org) VALUES($1,$2,$3)', [
          organization,
          u.id,
          u.membership,
        ]);
      }

      await db.query(
        "INSERT INTO traceflow.organization_github_installation(organization_id,installation_id,account_login,account_type,target_id,permissions,installed_by) VALUES($1,$2,$3,'User',$4,$5,$6)",
        [organization, installationId, owner, accountId, JSON.stringify({ metadata: 'read', contents: 'write' }), subjects.manager.id],
      );

      await db.query(
        "INSERT INTO traceflow.project(id,code,project_key,name,client_name,organization_id,status,created_by,manager_id,architect_id) VALUES($1,$2,$2,$3,'CERT',$4,'ACTIVO',$5,$6,$7)",
        [prj.id, prj.code, `Proyecto RFC13 ${prj.code}`, organization, subjects.manager.id, subjects.gestor.id, subjects.architect.id],
      );

      await db.query(
        'INSERT INTO traceflow.user_project_assignment(user_id,project_id) VALUES($1,$2),($3,$2),($4,$2),($5,$2),($6,$2),($7,$2),($8,$2) ON CONFLICT DO NOTHING',
        [
          subjects.requester.id,
          prj.id,
          subjects.gestor.id,
          subjects.architect.id,
          subjects.hybrid.id,
          subjects.ccb1.id,
          subjects.ccb2.id,
          subjects.manager.id,
        ],
      );

      await db.query(
        'INSERT INTO traceflow.project_setup(project_id,wizard_step,wizard_completed,identity_completed,team_completed,methodology_completed,github_completed,validation_completed,draft_payload,last_saved_by) VALUES($1,5,true,true,true,true,true,true,$2::jsonb,$3)',
        [
          prj.id,
          JSON.stringify({ da04: { da04Confirmed: true, confirmedAt: new Date().toISOString() } }),
          subjects.manager.id,
        ],
      );

      const snapshotId = randomUUID();
      const deliverablesId = randomUUID();
      const templateId = `cert-rfc-tpl-${tag}`;
      await db.query(
        "INSERT INTO traceflow.methodology_template(id,code,name,version,category,planning_model,description,historical_mapping,content_hash,is_active) VALUES($1,$2,'MIMCP RFC','1','HIBRIDA','HYBRID_GATES','Fixture RFC','SCRUM',$3,false)",
        [templateId, `TPL-RFC-${tag}`, sha(templateId)],
      );
      await db.query(
        'INSERT INTO traceflow.project_methodology_snapshot(id,project_id,template_id,project_code,methodology_code,planning_model,' +
          'parameters,plan_summary,phases_snapshot,milestones_snapshot,deliverables_snapshot,suggested_ecs_snapshot,roles_snapshot,' +
          'wbs_snapshot,scm_governance_snapshot,deterministic_hash,created_by) ' +
          "VALUES($1,$2,$3,$4,$5,'HYBRID_GATES','{}','{}','[]','[]','[]','[]','[]','[]','{}',$6,$7)",
        [snapshotId, prj.id, templateId, prj.code, `TPL-RFC-${tag}`, sha(snapshotId), subjects.manager.id],
      );
      await db.query(
        "INSERT INTO traceflow.project_methodology(project_id,methodology_type,current_snapshot_id,active_template_id) VALUES($1,'SCRUM',$2,$3)",
        [prj.id, snapshotId, templateId],
      );

      const gitConfig: PersistedGitHubConfig = {
        installationId,
        accountLogin: owner,
        repoId,
        repoOwner: owner,
        repoName,
        repoFullName: fullName,
        repoDefaultBranch: 'traceflow-mvp',
        repoVisibility: 'private',
        repoPermissions: { pull: true, push: false, admin: false },
        repoEmptyAtEvaluation: false,
        existingBranchesSample: ['traceflow-mvp'],
        strategy: 'GITHUB_FLOW',
        primaryBranch: 'traceflow-mvp',
        proposedBranches: [],
        sourceSnapshotId: snapshotId,
        sourceSnapshotVersion: 1,
        sourceDeliverablesRevisionId: deliverablesId,
        sourceDeliverablesVersion: 1,
      };
      const gitHash = computeGitConfigHash(gitConfig);

      await db.query(
        "INSERT INTO traceflow.github_integration(id,project_id,integration_mode,repo_owner,repo_name,repo_full_name,github_repo_id,installation_id,default_branch,permissions,validation_status) VALUES($1,$2,'LINK_EXISTING',$3,$4,$5,$6,$7,'traceflow-mvp',$8,'VALIDATED')",
        [prj.githubId, prj.id, owner, repoName, fullName, repoId, installationId, JSON.stringify(gitConfig.repoPermissions)],
      );
      await db.query(
        'INSERT INTO traceflow.project_github_config_revision(id,project_id,snapshot_id,deliverables_revision_id,github_integration_id,base_version,version,installation_id,github_repo_id,repo_full_name,config,content_hash,actor_id) VALUES($1,$2,$3,$4,$5,0,1,$6,$7,$8,$9,$10,$11)',
        [prj.revisionId, prj.id, snapshotId, deliverablesId, prj.githubId, installationId, repoId, fullName, JSON.stringify(gitConfig), gitHash, subjects.manager.id],
      );
      await app.get(AuditService).logEvent(
        {
          eventCode: 'PROJECT_GIT_CONFIG_CONFIRMED',
          actorUserId: subjects.manager.id,
          actorRole: 'PU-09',
          operation: 'CONFIRM_GIT_CONFIG',
          entityName: 'project_github_config_revision',
          entityId: prj.revisionId,
          projectId: prj.id,
          resultStatus: 'SUCCESS',
          payloadDiff: { githubIntegrationId: prj.githubId, contentHash: gitHash, simulatedMode: false, realLinkAccredited: true },
        },
        db,
      );

      await db.query(
        "INSERT INTO traceflow.config_item(id,project_id,code,name,item_type,current_library,current_version,file_path,sha256_checksum,is_locked,author_id) VALUES($1,$2,'SRC-AUTH-R1','Auth Guard RFC','CODIGO_FUENTE','MAESTRA','1.0.0','src/auth.ts',$3,false,$4)",
        [prj.ecsId, prj.id, sha(prj.ecsId), subjects.architect.id],
      );
      await db.query(
        "INSERT INTO traceflow.config_item(id,project_id,code,name,item_type,current_library,current_version,file_path,sha256_checksum,is_locked,author_id) VALUES($1,$2,'DOC-ARC-R2','Diseño Técnico','DOCUMENTO_TECNICO','SOPORTE','1.0.0','docs/arch.md',$3,false,$4)",
        [prj.ecsSecId, prj.id, sha(prj.ecsSecId), subjects.architect.id],
      );

      await db.query('COMMIT');
      seeded = true;
    } catch (err) {
      await db.query('ROLLBACK');
      throw err;
    }

    cookies.set('requester', await loginAs('requester', 'PU-01'));
    cookies.set('gestor', await loginAs('gestor', 'PU-02'));
    cookies.set('architect', await loginAs('architect', 'PU-03'));
    cookies.set('architectAsReq', await loginAs('architect', 'PU-01'));
    cookies.set('hybridGestor', await loginAs('hybrid', 'PU-02'));
    cookies.set('hybridArch', await loginAs('hybrid', 'PU-03'));
    cookies.set('ccb1', await loginAs('ccb1', 'PU-04'));
    cookies.set('ccb2', await loginAs('ccb2', 'PU-04'));
    cookies.set('admin', await loginAs('admin', 'PU-08'));
  });

  afterAll(async () => {
    try {
      if (app) await app.close();
      if (seeded) {
        await db.query('BEGIN');
        try {
          if (deletableRfcIds.length > 0) {
            await db.query('DELETE FROM traceflow.impact_assessment WHERE rfc_id = ANY($1::uuid[])', [deletableRfcIds]);
            await db.query('DELETE FROM traceflow.change_request WHERE id = ANY($1::uuid[])', [deletableRfcIds]);
          }
          await db.query("UPDATE traceflow.github_integration SET validation_status='UNLINKED' WHERE project_id = $1", [prj.id]);
          await db.query("UPDATE traceflow.organization_github_installation SET status='SUSPENDED' WHERE installation_id = $1", [installationId]);
          await db.query('UPDATE traceflow.user_session SET is_revoked=true WHERE user_id = ANY($1::uuid[])', [userIds]);
          await db.query("UPDATE traceflow.organization_member SET status='SUSPENDED' WHERE user_id = ANY($1::uuid[])", [userIds]);
          await db.query("UPDATE traceflow.app_user SET status='INACTIVE' WHERE id = ANY($1::uuid[])", [userIds]);
          await db.query("UPDATE traceflow.organization SET status='ARCHIVED' WHERE id = $1", [organization]);
          await db.query('COMMIT');
        } catch (err) {
          await db.query('ROLLBACK');
          throw err;
        }
      }
    } finally {
      try {
        const role = quoteSqlIdentifier(requireCertRuntime().appUser);
        await db.query(`REVOKE ALL ON DATABASE ${quoteSqlIdentifier(CERT_DATABASE)} FROM ${role}`).catch(() => undefined);
      } catch {
        // ignore
      }
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      if (db) await db.end();
    }
  });

  it('RFC-01 (CU-04/CU-05/CU-04.1): registra, observa, subsana, admite y desestima en PostgreSQL sin permitir transiciones fuera de orden', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/rfcs')
      .set('Cookie', cookies.get('requester')!)
      .send({
        projectId: prj.id,
        targetEcsId: prj.ecsId,
        title: `Ajuste menor de timeout JWT ${tag}`,
        description: 'Se requiere elevar el tiempo de tolerancia para sesiones de larga duración en auditoría.',
        justification: 'Evitar cierres prematuros durante revisión documental de cumplimiento.',
        priority: 'MEDIA',
      })
      .expect(201);

    minorRfcId = createRes.body.data.id;
    expect(createRes.body.data.status).toBe('REGISTRADA');

    await request(app.getHttpServer())
      .post(`/api/v1/rfcs/${minorRfcId}/impact-assessment`)
      .set('Cookie', cookies.get('architect')!)
      .send({
        classification: 'CAMBIO_MENOR',
        architectureImpact: 'Intento indebido sin admisión previa en CU-05.',
        affectedEcsIds: [prj.ecsId],
        effortHours: 4,
        estimatedCost: 200,
        estimatedDays: 1,
        technicalRisk: 'BAJO',
      })
      .expect(409);

    const obsRes = await request(app.getHttpServer())
      .post(`/api/v1/rfcs/${minorRfcId}/review`)
      .set('Cookie', cookies.get('gestor')!)
      .send({ decision: 'OBSERVE', notes: 'Precisar la ventana máxima en minutos y confirmar el ECS destino.' })
      .expect(200);
    expect(obsRes.body.data.status).toBe('EN_SUBSANACION');
    expect(obsRes.body.data.observations).toContain('ventana máxima');

    const resubRes = await request(app.getHttpServer())
      .patch(`/api/v1/rfcs/${minorRfcId}/resubmit`)
      .set('Cookie', cookies.get('requester')!)
      .send({
        action: 'RESUBMIT',
        title: `Ajuste menor timeout JWT subsanado ${tag}`,
        description: 'Se especifica una tolerancia controlada de 15 minutos con validación de firma activa.',
        notes: 'Se precisó tolerancia exacta y alcance sobre SRC-AUTH-R1.',
      })
      .expect(200);
    expect(resubRes.body.data.status).toBe('REGISTRADA');

    const admitRes = await request(app.getHttpServer())
      .post(`/api/v1/rfcs/${minorRfcId}/review`)
      .set('Cookie', cookies.get('gestor')!)
      .send({ decision: 'ADMIT', notes: 'Subsanación conforme; se admite para evaluación técnica.' })
      .expect(200);
    expect(admitRes.body.data.status).toBe('CLASIFICADA');

    const dismissCreate = await request(app.getHttpServer())
      .post('/api/v1/rfcs')
      .set('Cookie', cookies.get('requester')!)
      .send({
        projectId: prj.id,
        targetEcsId: prj.ecsId,
        title: `RFC descartable ${tag}`,
        description: 'Solicitud duplicada emitida para comprobar desestimación formal irreversible.',
        justification: 'Comprobar el cierre definitivo DESESTIMADA en revisión inicial.',
        priority: 'BAJA',
      })
      .expect(201);
    const dismissRfcId = dismissCreate.body.data.id as string;
    deletableRfcIds.push(dismissRfcId);

    const dismissRes = await request(app.getHttpServer())
      .post(`/api/v1/rfcs/${dismissRfcId}/review`)
      .set('Cookie', cookies.get('gestor')!)
      .send({ decision: 'DISMISS', notes: 'Duplicidad comprobada respecto del expediente en curso.' })
      .expect(200);
    expect(dismissRes.body.data.status).toBe('DESESTIMADA');
  });

  it('RFC-02 / RFC-03 (CU-06 + CU-30): bloquea autoevaluación SoD-01, evalúa Cambio Menor y exige Doble Llave física distinta', async () => {
    const sodCreate = await request(app.getHttpServer())
      .post('/api/v1/rfcs')
      .set('Cookie', cookies.get('architectAsReq')!)
      .send({
        projectId: prj.id,
        targetEcsId: prj.ecsId,
        title: `RFC SoD prueba ${tag}`,
        description: 'Expediente originado por un usuario que también tiene perfil de arquitecto.',
        justification: 'Verificar bloqueo SoD-01 tanto en aplicación como en trigger PostgreSQL.',
        priority: 'MEDIA',
      })
      .expect(201);
    const sodRfcId = sodCreate.body.data.id as string;
    deletableRfcIds.push(sodRfcId);

    await request(app.getHttpServer())
      .post(`/api/v1/rfcs/${sodRfcId}/review`)
      .set('Cookie', cookies.get('gestor')!)
      .send({ decision: 'ADMIT', notes: 'Admitida para validar regla antiautoevaluación SoD-01.' })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/rfcs/${sodRfcId}/impact-assessment`)
      .set('Cookie', cookies.get('architect')!)
      .send({
        classification: 'CAMBIO_MENOR',
        architectureImpact: 'Auto-evaluación prohibida sobre RFC propia.',
        affectedEcsIds: [prj.ecsId],
        effortHours: 6,
        estimatedCost: 400,
        estimatedDays: 1,
        technicalRisk: 'BAJO',
      })
      .expect(403);

    const iaRes = await request(app.getHttpServer())
      .post(`/api/v1/rfcs/${minorRfcId}/impact-assessment`)
      .set('Cookie', cookies.get('architect')!)
      .send({
        classification: 'CAMBIO_MENOR',
        architectureImpact: 'Impacto acotado a configuración de middleware JWT sin alterar esquema ni APIs públicas.',
        dependenciesImpact: 'Rollback inmediato mediante reversión de constante de expiración.',
        affectedEcsIds: [prj.ecsId],
        effortHours: 8,
        estimatedCost: 650,
        estimatedDays: 1,
        technicalRisk: 'BAJO',
        scopeAffected: false,
        scheduleAffected: true,
        costAffected: false,
      })
      .expect(201);
    expect(iaRes.body.data.status).toBe('EN_EVALUACION');
    expect(iaRes.body.data.classification).toBe('CAMBIO_MENOR');
    expect(iaRes.body.data.impact_assessment.architect_id).toBe(subjects.architect.id);

    const key1 = await request(app.getHttpServer())
      .post(`/api/v1/rfcs/${minorRfcId}/minor-authorization`)
      .set('Cookie', cookies.get('hybridGestor')!)
      .send({ decision: 'APROBADO', justification: 'Primera llave PU-02 conforme a viabilidad operativa.' })
      .expect(201);
    expect(key1.body.data.status).toBe('EN_EVALUACION');
    expect(key1.body.data.minor_authorizations).toHaveLength(1);

    await request(app.getHttpServer())
      .post(`/api/v1/rfcs/${minorRfcId}/minor-authorization`)
      .set('Cookie', cookies.get('hybridArch')!)
      .send({ decision: 'APROBADO', justification: 'Segunda llave inválida con la misma persona física.' })
      .expect(403);

    const key2 = await request(app.getHttpServer())
      .post(`/api/v1/rfcs/${minorRfcId}/minor-authorization`)
      .set('Cookie', cookies.get('architect')!)
      .send({ decision: 'APROBADO', justification: 'Segunda llave PU-03 de arquitecto físico distinto.' })
      .expect(201);
    expect(key2.body.data.status).toBe('AUTORIZADA');
    expect(key2.body.data.minor_authorizations).toHaveLength(2);
  });

  it('RFC-02 / RFC-03 (CU-06 + CU-07): evalúa Cambio Mayor, controla votos CCB, quórum, RBAC, DA-06 y auditoría SHA-256', async () => {
    const createMajor = await request(app.getHttpServer())
      .post('/api/v1/rfcs')
      .set('Cookie', cookies.get('requester')!)
      .send({
        projectId: prj.id,
        targetEcsId: prj.ecsId,
        title: `Migración arquitectura OAuth2 ${tag}`,
        description: 'Cambio mayor de autenticación federada con impacto en gateway y documentación arquitectural.',
        justification: 'Alinear contratos de identidad corporativa y trazabilidad de sesiones.',
        priority: 'ALTA',
      })
      .expect(201);
    majorRfcId = createMajor.body.data.id;

    await request(app.getHttpServer())
      .post(`/api/v1/rfcs/${majorRfcId}/review`)
      .set('Cookie', cookies.get('gestor')!)
      .send({ decision: 'ADMIT', notes: 'Admitida por impacto crítico en arquitectura.' })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/rfcs/${majorRfcId}/impact-assessment`)
      .set('Cookie', cookies.get('architect')!)
      .send({
        classification: 'CAMBIO_MAYOR',
        architectureImpact: 'Requiere cambio en módulo Auth y actualización del documento arquitectural.',
        dependenciesImpact: 'Coordinar ventana de mantenimiento y plan de contingencia.',
        affectedEcsIds: [prj.ecsId, prj.ecsSecId],
        effortHours: 36,
        estimatedCost: 4200,
        estimatedDays: 6,
        technicalRisk: 'ALTO',
        scopeAffected: true,
        scheduleAffected: true,
        costAffected: true,
      })
      .expect(201);

    const vote1 = await request(app.getHttpServer())
      .post(`/api/v1/rfcs/${majorRfcId}/ccb/votes`)
      .set('Cookie', cookies.get('ccb1')!)
      .send({ decision: 'APROBAR', justification: 'Aprobación favorable tras validar mitigación de riesgos y costos.' })
      .expect(201);
    expect(vote1.body.data.ccb.tally).toEqual({ approve: 1, reject: 0, abstain: 0, total: 1 });

    await request(app.getHttpServer())
      .post(`/api/v1/rfcs/${majorRfcId}/ccb/votes`)
      .set('Cookie', cookies.get('ccb1')!)
      .send({ decision: 'APROBAR', justification: 'Intento de voto duplicado del mismo miembro CCB.' })
      .expect(409);

    await request(app.getHttpServer())
      .post(`/api/v1/rfcs/${majorRfcId}/ccb/resolve`)
      .set('Cookie', cookies.get('ccb1')!)
      .send({ decision: 'AUTORIZADA', observations: 'Intento de cierre sin quórum reglamentario.' })
      .expect(412);

    const vote2 = await request(app.getHttpServer())
      .post(`/api/v1/rfcs/${majorRfcId}/ccb/votes`)
      .set('Cookie', cookies.get('ccb2')!)
      .send({ decision: 'APROBAR', justification: 'Segundo voto favorable del comité para completar quórum.' })
      .expect(201);
    expect(vote2.body.data.ccb.tally).toEqual({ approve: 2, reject: 0, abstain: 0, total: 2 });

    const resolveRes = await request(app.getHttpServer())
      .post(`/api/v1/rfcs/${majorRfcId}/ccb/resolve`)
      .set('Cookie', cookies.get('ccb1')!)
      .send({ decision: 'AUTORIZADA', observations: 'Resolución aprobatoria emitida por quórum mayoritario del CCB.' })
      .expect(200);
    expect(resolveRes.body.data.status).toBe('AUTORIZADA');
    expect(resolveRes.body.data.history.length).toBeGreaterThanOrEqual(4);

    await request(app.getHttpServer())
      .get(`/api/v1/rfcs/${majorRfcId}`)
      .set('Cookie', cookies.get('admin')!)
      .expect(403);

    await db.query("UPDATE traceflow.organization_member SET status='SUSPENDED' WHERE organization_id=$1 AND user_id=$2", [
      organization,
      subjects.ccb1.id,
    ]);
    await request(app.getHttpServer())
      .get(`/api/v1/rfcs/${majorRfcId}`)
      .set('Cookie', cookies.get('ccb1')!)
      .expect(403);
    await db.query("UPDATE traceflow.organization_member SET status='ACTIVE' WHERE organization_id=$1 AND user_id=$2", [
      organization,
      subjects.ccb1.id,
    ]);

    const finalAudits = await verifyAuditChain();
    expect(finalAudits).toBeGreaterThan(initialCertAudits);
  });
});
