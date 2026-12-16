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

describe('RFC-04..07 · Emisión ECN, Check-Out/In, Evidencias GitHub, QA/UAT, Rollback y Cierre en CERT', { timeout: 60000 }, () => {
  const tag = randomBytes(5).toString('hex');
  const organization = randomUUID();
  const password = randomBytes(32).toString('hex');
  const installationId = randomInt(400_000_000_000, 490_000_000_000);
  const accountId = randomInt(500_000_000_000, 590_000_000_000);
  const repoId = randomInt(600_000_000_000, 690_000_000_000);
  const owner = `cert-r47-${tag}`;
  const repoName = `repo-r47-${tag}`;
  const fullName = `${owner}/${repoName}`;
  const primaryBranch = 'traceflow-mvp';
  const authCommitSha = 'aaaa1111bbbb2222cccc3333dddd4444eeee5555';
  const oobCommitSha = '9999888877776666555544443333222211110000';

  const subjects = {
    requester: { id: randomUUID(), roles: [1], membership: 'MEMBER', canCreate: false },
    gestor: { id: randomUUID(), roles: [2], membership: 'MEMBER', canCreate: false },
    librarian: { id: randomUUID(), roles: [5], membership: 'MEMBER', canCreate: false },
    dev: { id: randomUUID(), roles: [6, 7], membership: 'MEMBER', canCreate: false },
    qa: { id: randomUUID(), roles: [7], membership: 'MEMBER', canCreate: false },
    manager: { id: randomUUID(), roles: [9], membership: 'OWNER', canCreate: true },
    admin: { id: randomUUID(), roles: [8], membership: 'OWNER', canCreate: false },
  };
  type SessionKey = 'requester' | 'gestor' | 'librarian' | 'dev' | 'devAsQa' | 'qa' | 'manager' | 'admin';

  const userIds = Object.values(subjects).map((u) => u.id);
  const email = (key: keyof typeof subjects) => `r47-${tag}-${key}@example.invalid`;
  const cookies = new Map<SessionKey, string>();

  const prj = {
    id: randomUUID(),
    code: `PRJ-R47-${tag.toUpperCase()}`,
    githubId: randomUUID(),
    revisionId: randomUUID(),
    ecsMainId: randomUUID(),
    ecsRbId: randomUUID(),
    rfcMainId: randomUUID(),
    rfcMainCode: `RFC-R47-M-${tag.toUpperCase()}`,
    rfcRbId: randomUUID(),
    rfcRbCode: `RFC-R47-R-${tag.toUpperCase()}`,
    rfcDraftId: randomUUID(),
    rfcDraftCode: `RFC-R47-D-${tag.toUpperCase()}`,
  };

  let db: pg.Client;
  let app: INestApplication;
  let seeded = false;
  let initialCertAudits = 0;
  let frozenBaselineId: string | null = null;
  let mainEcnId = '';
  let rbEcnId = '';

  async function loginAs(userKey: keyof typeof subjects, requestedRoleId?: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: email(userKey), password, requestedRoleId })
      .expect(200);
    const cookie = res.headers['set-cookie']?.[0]?.split(';')[0];
    expect(cookie).toMatch(/^tf_session=/);
    return cookie!;
  }

  function fakeGitHub(input: Parameters<typeof fetch>[0], options?: RequestInit) {
    const url = new URL(String(input));
    const method = options?.method ?? 'GET';
    if (url.origin !== 'https://api.github.com') throw new Error(`Transporte externo imprevisto: ${url.origin}`);
    if (method === 'POST' && url.pathname === `/app/installations/${installationId}/access_tokens`) {
      return Response.json(
        { token: 'fixture-r47-token', expires_at: new Date(Date.now() + 3600_000).toISOString(), permissions: { metadata: 'read', contents: 'write' } },
        { status: 201 },
      );
    }
    if (method === 'GET' && url.pathname === `/repos/${owner}/${repoName}/commits`) {
      return Response.json([
        {
          sha: authCommitSha,
          html_url: `https://github.com/${fullName}/commit/${authCommitSha}`,
          commit: {
            message: `${prj.rfcMainCode}: implementación cambio autorizado`,
            author: { name: owner, date: '2026-12-16T13:10:00Z' },
          },
        },
      ]);
    }
    throw new Error(`Ruta GitHub no contemplada en transporte controlado: ${method} ${url.pathname}`);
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
        `GRANT INSERT, UPDATE ON traceflow.user_session, traceflow.change_request, traceflow.change_order, traceflow.sync_lock, traceflow.config_item, traceflow.qa_certification, traceflow.uat_acceptance, traceflow.baseline TO ${role}; ` +
        `GRANT INSERT ON traceflow.ecs_version, traceflow.baseline_item TO ${role}; ` +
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
    vi.stubGlobal('fetch', async (input: Parameters<typeof fetch>[0], options?: RequestInit) => fakeGitHub(input, options));

    app = await NestFactory.create(AppModule, { logger: ['error'], abortOnError: false });
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new HttpExceptionFilter());
    app.use(cookieParser());
    await app.listen(0, '127.0.0.1');

    const passHash = await app.get(AuthService).hashPassword(password);
    await db.query('BEGIN');
    try {
      await db.query("INSERT INTO traceflow.organization(id,code,name,slug) VALUES($1,$2,'Org CERT RFC0407',$3)", [
        organization,
        `ORG-R47-${tag}`,
        `r47-${tag}`,
      ]);

      for (const [idx, [name, u]] of Object.entries(subjects).entries()) {
        await db.query(
          'INSERT INTO traceflow.app_user(id,code,username,email,password_hash,full_name,can_create_projects) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [u.id, `USR-R47-${tag}-${idx}`, `r47-${tag}-${idx}`, email(name as keyof typeof subjects), passHash, `CERT ${name}`, u.canCreate],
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
        "INSERT INTO traceflow.project(id,code,project_key,name,client_name,organization_id,status,created_by,manager_id,librarian_id) VALUES($1,$2,$2,$3,'CERT',$4,'ACTIVO',$5,$6,$7)",
        [prj.id, prj.code, `Proyecto RFC47 ${prj.code}`, organization, subjects.manager.id, subjects.gestor.id, subjects.librarian.id],
      );

      await db.query(
        'INSERT INTO traceflow.user_project_assignment(user_id,project_id) VALUES($1,$2),($3,$2),($4,$2),($5,$2),($6,$2),($7,$2) ON CONFLICT DO NOTHING',
        [subjects.requester.id, prj.id, subjects.gestor.id, subjects.librarian.id, subjects.dev.id, subjects.qa.id, subjects.manager.id],
      );

      await db.query(
        'INSERT INTO traceflow.project_setup(project_id,wizard_step,wizard_completed,identity_completed,team_completed,methodology_completed,github_completed,validation_completed,draft_payload,last_saved_by) VALUES($1,5,true,true,true,true,true,true,$2::jsonb,$3)',
        [prj.id, JSON.stringify({ da04: { da04Confirmed: true, confirmedAt: new Date().toISOString() } }), subjects.manager.id],
      );

      const snapshotId = randomUUID();
      const deliverablesId = randomUUID();
      const templateId = `cert-r47-tpl-${tag}`;
      await db.query(
        "INSERT INTO traceflow.methodology_template(id,code,name,version,category,planning_model,description,historical_mapping,content_hash,is_active) VALUES($1,$2,'MIMCP R47','1','HIBRIDA','HYBRID_GATES','Fixture R47','SCRUM',$3,false)",
        [templateId, `TPL-R47-${tag}`, sha(templateId)],
      );
      await db.query(
        'INSERT INTO traceflow.project_methodology_snapshot(id,project_id,template_id,project_code,methodology_code,planning_model,' +
          'parameters,plan_summary,phases_snapshot,milestones_snapshot,deliverables_snapshot,suggested_ecs_snapshot,roles_snapshot,' +
          'wbs_snapshot,scm_governance_snapshot,deterministic_hash,created_by) ' +
          "VALUES($1,$2,$3,$4,$5,'HYBRID_GATES','{}','{}','[]','[]','[]','[]','[]','[]','{}',$6,$7)",
        [snapshotId, prj.id, templateId, prj.code, `TPL-R47-${tag}`, sha(snapshotId), subjects.manager.id],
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
        repoDefaultBranch: primaryBranch,
        repoVisibility: 'private',
        repoPermissions: { pull: true, push: false, admin: false },
        repoEmptyAtEvaluation: false,
        existingBranchesSample: [primaryBranch],
        strategy: 'GITHUB_FLOW',
        primaryBranch,
        proposedBranches: [],
        sourceSnapshotId: snapshotId,
        sourceSnapshotVersion: 1,
        sourceDeliverablesRevisionId: deliverablesId,
        sourceDeliverablesVersion: 1,
      };
      const gitHash = computeGitConfigHash(gitConfig);

      await db.query(
        "INSERT INTO traceflow.github_integration(id,project_id,integration_mode,repo_owner,repo_name,repo_full_name,github_repo_id,installation_id,default_branch,permissions,validation_status) VALUES($1,$2,'LINK_EXISTING',$3,$4,$5,$6,$7,$8,$9,'VALIDATED')",
        [prj.githubId, prj.id, owner, repoName, fullName, repoId, installationId, primaryBranch, JSON.stringify(gitConfig.repoPermissions)],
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
        "INSERT INTO traceflow.config_item(id,project_id,code,name,item_type,current_library,current_version,file_path,sha256_checksum,is_locked,author_id) VALUES($1,$2,'SRC-JWT-M1','JWT Core R47','CODIGO_FUENTE','MAESTRA','1.0.0','src/auth/jwt.ts',$3,false,$4)",
        [prj.ecsMainId, prj.id, sha(prj.ecsMainId), subjects.dev.id],
      );
      await db.query(
        "INSERT INTO traceflow.config_item(id,project_id,code,name,item_type,current_library,current_version,file_path,sha256_checksum,is_locked,author_id) VALUES($1,$2,'SRC-RB-M2','Gateway Rollback R47','CODIGO_FUENTE','MAESTRA','1.0.0','src/auth/gateway.ts',$3,false,$4)",
        [prj.ecsRbId, prj.id, sha(prj.ecsRbId), subjects.dev.id],
      );

      await db.query(
        "INSERT INTO traceflow.change_request(id,code,project_id,target_ecs_id,requested_by,title,description,justification,priority,classification,status) VALUES($1,$2,$3,$4,$5,'Endurecer Auth JWT','Reforzar rotación tokens','Cumplimiento seguridad','ALTA','CAMBIO_MAYOR','AUTORIZADA')",
        [prj.rfcMainId, prj.rfcMainCode, prj.id, prj.ecsMainId, subjects.requester.id],
      );
      await db.query(
        "INSERT INTO traceflow.change_request(id,code,project_id,target_ecs_id,requested_by,title,description,justification,priority,classification,status) VALUES($1,$2,$3,$4,$5,'Ajuste Gateway RB','Cambio prueba rollback','Prueba RN-08','MEDIA','CAMBIO_MENOR','AUTORIZADA')",
        [prj.rfcRbId, prj.rfcRbCode, prj.id, prj.ecsRbId, subjects.requester.id],
      );
      await db.query(
        "INSERT INTO traceflow.change_request(id,code,project_id,target_ecs_id,requested_by,title,description,justification,priority,classification,status) VALUES($1,$2,$3,$4,$5,'RFC Borrador no autorizada','Sin aprobar','Bloqueo','BAJA','PENDIENTE','REGISTRADA')",
        [prj.rfcDraftId, prj.rfcDraftCode, prj.id, prj.ecsMainId, subjects.requester.id],
      );

      await db.query(
        "INSERT INTO traceflow.github_event(delivery_id,event_type,installation_id,github_repo_id,project_id,payload,processing_status,correlation_status,attempts,processed_at) VALUES($1,'push',$2,$3,$4,$5::jsonb,'PROCESSED','AUTORIZADO',1,NOW()),($6,'push',$2,$3,$4,$7::jsonb,'PROCESSED','OUT_OF_BAND',1,NOW())",
        [
          `r47-${tag}-auth`,
          installationId,
          repoId,
          prj.id,
          JSON.stringify({
            ref: `refs/heads/${primaryBranch}`,
            before: '0000',
            after: authCommitSha,
            head_commit: { message: `${prj.rfcMainCode}: implementación cambio autorizado`, url: `https://github.com/${fullName}/commit/${authCommitSha}` },
          }),
          `r47-${tag}-oob`,
          JSON.stringify({
            ref: `refs/heads/${primaryBranch}`,
            before: authCommitSha,
            after: oobCommitSha,
            head_commit: { message: 'fix rápido directo fuera de banda' },
          }),
        ],
      );

      await db.query('COMMIT');
      seeded = true;
    } catch (err) {
      await db.query('ROLLBACK');
      throw err;
    }

    cookies.set('requester', await loginAs('requester', 'PU-01'));
    cookies.set('gestor', await loginAs('gestor', 'PU-02'));
    cookies.set('librarian', await loginAs('librarian', 'PU-05'));
    cookies.set('dev', await loginAs('dev', 'PU-06'));
    cookies.set('devAsQa', await loginAs('dev', 'PU-07'));
    cookies.set('qa', await loginAs('qa', 'PU-07'));
    cookies.set('manager', await loginAs('manager', 'PU-09'));
    cookies.set('admin', await loginAs('admin', 'PU-08'));
  });

  afterAll(async () => {
    try {
      if (app) await app.close();
      if (seeded) {
        await db.query('BEGIN');
        try {
          await db.query('DELETE FROM traceflow.github_event WHERE project_id = $1', [prj.id]);
          await db.query('DELETE FROM traceflow.change_request WHERE id = $1', [prj.rfcDraftId]);
          if (frozenBaselineId) {
            await db.query("UPDATE traceflow.baseline SET status='OBSOLETA' WHERE id = $1 AND status='CONGELADA'", [frozenBaselineId]);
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

  it('RFC-04 (concurrencia, RBAC y DA-06): bloquea RFC no autorizada, serializa emisión concurrente ECN y rechaza PU-08/DA-06', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/ecns')
      .set('Cookie', cookies.get('gestor')!)
      .send({ rfcId: prj.rfcDraftId, assignedDeveloperId: subjects.dev.id })
      .expect(409);

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/ecns')
        .set('Cookie', cookies.get('gestor')!)
        .send({ rfcId: prj.rfcMainId, assignedDeveloperId: subjects.dev.id }),
      request(app.getHttpServer())
        .post('/api/v1/ecns')
        .set('Cookie', cookies.get('gestor')!)
        .send({ rfcId: prj.rfcMainId, assignedDeveloperId: subjects.dev.id }),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);
    mainEcnId = (r1.status === 201 ? r1.body.data.id : r2.body.data.id) as string;

    await request(app.getHttpServer())
      .get(`/api/v1/ecns/${mainEcnId}`)
      .set('Cookie', cookies.get('admin')!)
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/ecns/${mainEcnId}/check-out`)
      .set('Cookie', cookies.get('dev')!)
      .send({ workLibraryPath: 'work/illegal' })
      .expect(403);

    await db.query("UPDATE traceflow.organization_member SET status='SUSPENDED' WHERE organization_id=$1 AND user_id=$2", [
      organization,
      subjects.librarian.id,
    ]);
    await request(app.getHttpServer())
      .post(`/api/v1/ecns/${mainEcnId}/check-out`)
      .set('Cookie', cookies.get('librarian')!)
      .send({ workLibraryPath: 'work/da06-blocked' })
      .expect(403);
    await db.query("UPDATE traceflow.organization_member SET status='ACTIVE' WHERE organization_id=$1 AND user_id=$2", [
      organization,
      subjects.librarian.id,
    ]);
  });

  it('RFC-04..06: ejecuta Check-Out + Lock, correlaciona GitHub sin auto-autorizar, recorre QA re-test + UAT, Check-In a MAESTRA y CU-20 Baseline', async () => {
    const coRes = await request(app.getHttpServer())
      .post(`/api/v1/ecns/${mainEcnId}/check-out`)
      .set('Cookie', cookies.get('librarian')!)
      .send({ workLibraryPath: `work/ecn-${tag}/jwt.ts`, targetBranch: primaryBranch })
      .expect(200);
    expect(coRes.body.data.status).toBe('EN_EJECUCION');
    expect(coRes.body.data.rfc_status).toBe('EN_IMPLEMENTACION');
    expect(coRes.body.data.ecs_library).toBe('TRABAJO');
    expect(coRes.body.data.ecs_is_locked).toBe(true);

    const ghEvRes = await request(app.getHttpServer())
      .get(`/api/v1/ecns/${mainEcnId}/github-evidence`)
      .set('Cookie', cookies.get('dev')!)
      .expect(200);
    expect(ghEvRes.body.data.policyInvariant.remoteCommitsAutoAuthorizeVersions).toBe(false);
    expect(ghEvRes.body.data.authorizedEvents).toHaveLength(1);
    expect(ghEvRes.body.data.outOfBandEvents).toHaveLength(1);
    expect(ghEvRes.body.data.remoteCommits).toHaveLength(1);

    await request(app.getHttpServer())
      .post(`/api/v1/ecns/${mainEcnId}/submit-implementation`)
      .set('Cookie', cookies.get('dev')!)
      .send({ summary: 'Implementación inicial JWT con tests locales', commitSha: authCommitSha, branchName: primaryBranch })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/ecns/${mainEcnId}/qa`)
      .set('Cookie', cookies.get('devAsQa')!)
      .send({ result: 'CONFORME', testSuiteSummary: 'Auto QA prohibido SoD-02' })
      .expect(403);

    const qaFail = await request(app.getHttpServer())
      .post(`/api/v1/ecns/${mainEcnId}/qa`)
      .set('Cookie', cookies.get('qa')!)
      .send({ result: 'NO_CONFORME', testSuiteSummary: 'Detectado caso borde en revocación', returnToDev: true })
      .expect(201);
    expect(qaFail.body.data.rfc_status).toBe('EN_IMPLEMENTACION');
    expect(qaFail.body.data.ecs_library).toBe('TRABAJO');

    await request(app.getHttpServer())
      .post(`/api/v1/ecns/${mainEcnId}/submit-implementation`)
      .set('Cookie', cookies.get('dev')!)
      .send({ summary: 'Corrección caso borde revocación verificada' })
      .expect(200);

    const qaOk = await request(app.getHttpServer())
      .post(`/api/v1/ecns/${mainEcnId}/qa`)
      .set('Cookie', cookies.get('qa')!)
      .send({ result: 'CONFORME', testSuiteSummary: 'Re-test QA 100% conforme en Biblioteca de Soporte' })
      .expect(201);
    expect(qaOk.body.data.rfc_status).toBe('EN_ACEPTACION');

    await request(app.getHttpServer())
      .post(`/api/v1/ecns/${mainEcnId}/check-in`)
      .set('Cookie', cookies.get('librarian')!)
      .send({ versionNumber: '1.1.0', commitMessage: 'Bloqueado sin UAT' })
      .expect(412);

    await request(app.getHttpServer())
      .post(`/api/v1/ecns/${mainEcnId}/uat`)
      .set('Cookie', cookies.get('requester')!)
      .send({ result: 'ACEPTADO', observations: 'Validación UAT conforme en ambiente controlado' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/ecns/${mainEcnId}/check-in`)
      .set('Cookie', cookies.get('librarian')!)
      .send({ versionNumber: '1.0.0', commitMessage: 'SemVer inválido no incremental' })
      .expect(400);

    const ciRes = await request(app.getHttpServer())
      .post(`/api/v1/ecns/${mainEcnId}/check-in`)
      .set('Cookie', cookies.get('librarian')!)
      .send({ versionNumber: '1.1.0', commitMessage: 'Promoción formal ECN tras doble conformidad QA + UAT' })
      .expect(200);
    expect(ciRes.body.data.status).toBe('CERRADA');
    expect(ciRes.body.data.rfc_status).toBe('IMPLEMENTADA');
    expect(ciRes.body.data.ecs_library).toBe('MAESTRA');
    expect(ciRes.body.data.ecs_version).toBe('1.1.0');
    expect(ciRes.body.data.ecs_is_locked).toBe(false);
    expect(ciRes.body.data.ecs_versions).toHaveLength(1);

    const newVerId = ciRes.body.data.ecs_versions[0].id as string;
    const bslRes = await request(app.getHttpServer())
      .post(`/api/v1/projects/${prj.code}/baselines`)
      .set('Cookie', cookies.get('librarian')!)
      .send({ code: `BSL-R47-${tag.toUpperCase()}`, name: 'Release Post Check-In R47', versionLabel: 'v1.1.0', ecsVersionIds: [newVerId] })
      .expect(201);
    frozenBaselineId = bslRes.body.data.id;
    expect(bslRes.body.data.status).toBe('CONGELADA');
  });

  it('RFC-06 / RFC-07 (RN-08 Rollback + preservación trigger lock + auditoría SHA-256): revierte a MAESTRA, libera lock sin DELETE y cancela', async () => {
    const issueRb = await request(app.getHttpServer())
      .post('/api/v1/ecns')
      .set('Cookie', cookies.get('gestor')!)
      .send({ rfcId: prj.rfcRbId, assignedDeveloperId: subjects.dev.id })
      .expect(201);
    rbEcnId = issueRb.body.data.id;

    await request(app.getHttpServer())
      .post(`/api/v1/ecns/${rbEcnId}/check-out`)
      .set('Cookie', cookies.get('librarian')!)
      .send({ workLibraryPath: `work/ecn-rb-${tag}/gateway.ts` })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/ecns/${rbEcnId}/submit-implementation`)
      .set('Cookie', cookies.get('dev')!)
      .send({ summary: 'Cambio experimental para validación de reversión RN-08' })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/ecns/${rbEcnId}/qa`)
      .set('Cookie', cookies.get('qa')!)
      .send({ result: 'NO_CONFORME', testSuiteSummary: 'Fallo insubsanable que exige rollback obligatorio RN-08', returnToDev: false })
      .expect(201);

    const rbRes = await request(app.getHttpServer())
      .post(`/api/v1/ecns/${rbEcnId}/rollback`)
      .set('Cookie', cookies.get('librarian')!)
      .send({ reason: 'Fallo técnico no subsanado en QA: reversión obligatoria a MAESTRA', restoreLibrary: 'MAESTRA' })
      .expect(200);

    expect(rbRes.body.data.status).toBe('CANCELADA');
    expect(rbRes.body.data.rfc_status).toBe('CANCELADA');
    expect(rbRes.body.data.ecs_library).toBe('MAESTRA');
    expect(rbRes.body.data.ecs_is_locked).toBe(false);
    expect(rbRes.body.data.locks[0].status).toBe('RELEASED');
    expect(rbRes.body.data.locks[0].release_reason).toBe('ROLLBACK');

    const finalAudits = await verifyAuditChain();
    expect(finalAudits).toBeGreaterThan(initialCertAudits);
  });
});
