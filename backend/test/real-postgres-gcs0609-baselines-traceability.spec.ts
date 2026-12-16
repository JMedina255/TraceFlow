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
import { HttpGitHubApiClient } from '../src/modules/github/github-api.client.js';
import { computeGitConfigHash, type PersistedGitHubConfig } from '../src/modules/github/github-config-context.js';
import { assertCertLease, assertCertServer, certAdminConfig, CERT_DATABASE, requireCertRuntime } from './helpers/cert-target.js';

const sha = (value: string) => createHash('sha256').update(value).digest('hex');

describe('GCS-06..09 · Líneas Base, Comparador Versiones/Commits y Trazabilidad en CERT', { timeout: 60000 }, () => {
  const tag = randomBytes(5).toString('hex');
  const organization = randomUUID();
  const password = randomBytes(32).toString('hex');
  const webhookSecret = randomBytes(32).toString('hex');
  const installationId = randomInt(400_000_000_000, 490_000_000_000);
  const accountId = randomInt(500_000_000_000, 590_000_000_000);
  const repoId = randomInt(600_000_000_000, 690_000_000_000);
  const owner = 'cert-gcs69-' + tag;
  const repoName = 'repo-gcs69-' + tag;
  const fullName = `${owner}/${repoName}`;
  const primaryBranch = 'traceflow-mvp';
  const permissions = { metadata: 'read', contents: 'write', pull_requests: 'read' };
  const baseCommitSha = '1111222233334444555566667777888899990000';
  const headCommitSha = 'aaaabbbbccccddddeeeeffff0000111122223333';

  const subjects = {
    librarian: { id: randomUUID(), role: 5, membership: 'MEMBER', canCreate: false },
    manager: { id: randomUUID(), role: 9, membership: 'OWNER', canCreate: true },
    architect: { id: randomUUID(), role: 3, membership: 'MEMBER', canCreate: false },
    dev: { id: randomUUID(), role: 6, membership: 'MEMBER', canCreate: false },
    requester: { id: randomUUID(), role: 1, membership: 'MEMBER', canCreate: false },
    admin: { id: randomUUID(), role: 8, membership: 'OWNER', canCreate: false },
  };
  type Actor = keyof typeof subjects;
  const userIds = Object.values(subjects).map((u) => u.id);
  const email = (actor: Actor) => `gcs69-${tag}-${actor}@example.invalid`;
  const cookies = new Map<Actor, string>();

  const prj = {
    id: randomUUID(),
    code: `PRJ-GCS69-${tag.toUpperCase()}`,
    githubId: randomUUID(),
    revisionId: randomUUID(),
    ecsMasterId: randomUUID(),
    ecsWorkId: randomUUID(),
    ecsMasterVerId: randomUUID(),
    ecsWorkVerId: randomUUID(),
    rfcId: randomUUID(),
    ecnId: randomUUID(),
  };

  let db: pg.Client;
  let app: INestApplication;
  let seeded = false;
  let frozenBaselineId: string | null = null;
  let initialCertAudits = 0;

  function fakeGitHub(input: Parameters<typeof fetch>[0], options?: RequestInit) {
    const url = new URL(String(input));
    const method = options?.method ?? 'GET';
    if (url.origin !== 'https://api.github.com') {
      throw new Error(`Transporte externo imprevisto: ${url.origin}`);
    }
    if (method === 'POST' && url.pathname === `/app/installations/${installationId}/access_tokens`) {
      return Response.json(
        { token: 'fixture-gcs69-only', expires_at: new Date(Date.now() + 3600_000).toISOString(), permissions },
        { status: 201 },
      );
    }
    if (method !== 'GET') throw new Error(`Mutación remota inesperada: ${method} ${url.pathname}`);

    const rp = `/repos/${owner}/${repoName}`;
    if (url.pathname === `${rp}/branches`) {
      return Response.json([{ name: primaryBranch, protected: false, commit: { sha: headCommitSha } }]);
    }
    if (url.pathname === `${rp}/commits`) {
      return Response.json([
        {
          sha: headCommitSha,
          html_url: `https://github.com/${fullName}/commit/${headCommitSha}`,
          commit: {
            message: `ECN-${tag.toUpperCase()}: endurecer token JWT y migrar ruta`,
            author: { name: owner, date: '2026-12-16T12:15:00Z' },
          },
        },
        {
          sha: baseCommitSha,
          html_url: `https://github.com/${fullName}/commit/${baseCommitSha}`,
          commit: {
            message: 'chore: versión inicial autenticador',
            author: { name: owner, date: '2026-12-15T14:00:00Z' },
          },
        },
      ]);
    }
    if (url.pathname.startsWith(`${rp}/compare/`)) {
      return Response.json({
        status: 'ahead',
        ahead_by: 1,
        behind_by: 0,
        total_commits: 1,
        html_url: `https://github.com/${fullName}/compare/${baseCommitSha}...${headCommitSha}`,
        files: [
          { filename: 'src/auth/jwt-guard.ts', status: 'added', additions: 42, deletions: 0, changes: 42, patch: '@@ -0,0 +1,42 @@\n+export const jwtGuard = true;' },
          { filename: 'src/auth/login.ts', status: 'modified', additions: 12, deletions: 4, changes: 16, patch: '@@ -10,4 +10,12 @@\n+validateJwt();' },
          { filename: 'src/auth/legacy.ts', status: 'removed', additions: 0, deletions: 30, changes: 30, patch: '@@ -1,30 +0,0 @@\n-export const legacy = true;' },
          { filename: 'docs/seguridad-v2.md', previous_filename: 'docs/seguridad.md', status: 'renamed', additions: 3, deletions: 1, changes: 4 },
        ],
        commits: [
          {
            sha: headCommitSha,
            html_url: `https://github.com/${fullName}/commit/${headCommitSha}`,
            commit: {
              message: `ECN-${tag.toUpperCase()}: endurecer token JWT y migrar ruta`,
              author: { name: owner, date: '2026-12-16T12:15:00Z' },
            },
          },
        ],
      });
    }
    throw new Error(`Ruta GitHub no contemplada: ${url.pathname}`);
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
        `GRANT INSERT, UPDATE ON traceflow.user_session, traceflow.baseline TO ${role}; ` +
        `GRANT INSERT ON traceflow.baseline_item TO ${role}; ` +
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
    vi.stubEnv('GITHUB_WEBHOOK_SECRET', webhookSecret);
    vi.stubGlobal('fetch', async (input: Parameters<typeof fetch>[0], options?: RequestInit) => fakeGitHub(input, options));

    app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new HttpExceptionFilter());
    app.use(cookieParser());
    await app.listen(0, '127.0.0.1');
    expect(app.get('IGitHubApiClient')).toBeInstanceOf(HttpGitHubApiClient);

    const passHash = await app.get(AuthService).hashPassword(password);
    await db.query('BEGIN');
    try {
      await db.query("INSERT INTO traceflow.organization(id,code,name,slug) VALUES($1,$2,'Org CERT GCS69',$3)", [
        organization,
        `ORG-GCS69-${tag}`,
        `gcs69-${tag}`,
      ]);

      for (const [idx, [name, u]] of Object.entries(subjects).entries()) {
        await db.query(
          'INSERT INTO traceflow.app_user(id,code,username,email,password_hash,full_name,can_create_projects) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [u.id, `USR-G69-${tag}-${idx}`, `g69-${tag}-${idx}`, email(name as Actor), passHash, `CERT ${name}`, u.canCreate],
        );
        await db.query('INSERT INTO traceflow.user_role_assignment(user_id,role_id,is_primary) VALUES($1,$2,true)', [u.id, u.role]);
        await db.query('INSERT INTO traceflow.organization_member(organization_id,user_id,role_in_org) VALUES($1,$2,$3)', [
          organization,
          u.id,
          u.membership,
        ]);
      }

      await db.query(
        "INSERT INTO traceflow.organization_github_installation(organization_id,installation_id,account_login,account_type,target_id,permissions,installed_by) VALUES($1,$2,$3,'User',$4,$5,$6)",
        [organization, installationId, owner, accountId, JSON.stringify(permissions), subjects.manager.id],
      );

      await db.query(
        "INSERT INTO traceflow.project(id,code,project_key,name,client_name,organization_id,status,created_by,manager_id,librarian_id,architect_id) VALUES($1,$2,$2,$3,'CERT',$4,'ACTIVO',$5,$5,$6,$7)",
        [
          prj.id,
          prj.code,
          `Proyecto GCS69 ${prj.code}`,
          organization,
          subjects.manager.id,
          subjects.librarian.id,
          subjects.architect.id,
        ],
      );

      await db.query(
        'INSERT INTO traceflow.user_project_assignment(user_id,project_id) VALUES($1,$2),($3,$2),($4,$2),($5,$2),($6,$2) ON CONFLICT DO NOTHING',
        [subjects.manager.id, prj.id, subjects.librarian.id, subjects.architect.id, subjects.dev.id, subjects.requester.id],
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
      const templateId = `cert-g69-tpl-${tag}`;
      await db.query(
        "INSERT INTO traceflow.methodology_template(id,code,name,version,category,planning_model,description,historical_mapping,content_hash,is_active) VALUES($1,$2,'MIMCP GCS69','1','HIBRIDA','HYBRID_GATES','Fixture GCS69','SCRUM',$3,false)",
        [templateId, `TPL-G69-${tag}`, sha(templateId)],
      );
      await db.query(
        'INSERT INTO traceflow.project_methodology_snapshot(id,project_id,template_id,project_code,methodology_code,planning_model,' +
          'parameters,plan_summary,phases_snapshot,milestones_snapshot,deliverables_snapshot,suggested_ecs_snapshot,roles_snapshot,' +
          'wbs_snapshot,scm_governance_snapshot,deterministic_hash,created_by) ' +
          "VALUES($1,$2,$3,$4,$5,'HYBRID_GATES','{}','{}','[]','[]','[]','[]','[]','[]','{}',$6,$7)",
        [snapshotId, prj.id, templateId, prj.code, `TPL-G69-${tag}`, sha(snapshotId), subjects.manager.id],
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
        "INSERT INTO traceflow.config_item(id,project_id,code,name,item_type,current_library,current_version,file_path,sha256_checksum,is_locked,author_id) VALUES($1,$2,'SRC-AUTH-01','Módulo Auth Maestro','CODIGO_FUENTE','MAESTRA','1.1.0','src/auth/login.ts',$3,false,$4)",
        [prj.ecsMasterId, prj.id, sha(prj.ecsMasterId), subjects.dev.id],
      );
      await db.query(
        "INSERT INTO traceflow.config_item(id,project_id,code,name,item_type,current_library,current_version,file_path,sha256_checksum,is_locked,author_id) VALUES($1,$2,'SRC-WORK-02','Borrador Trabajo','CODIGO_FUENTE','TRABAJO','1.0.0','src/work.ts',$3,false,$4)",
        [prj.ecsWorkId, prj.id, sha(prj.ecsWorkId), subjects.dev.id],
      );
      await db.query(
        "INSERT INTO traceflow.change_request(id,code,project_id,target_ecs_id,requested_by,title,description,justification,priority,classification,status) VALUES($1,$2,$3,$4,$5,'Endurecimiento JWT','Validación estricta','Seguridad','ALTA','CAMBIO_MAYOR','IMPLEMENTADA')",
        [prj.rfcId, `RFC-G69-${tag.toUpperCase()}`, prj.id, prj.ecsMasterId, subjects.requester.id],
      );
      await db.query(
        "INSERT INTO traceflow.change_order(id,code,rfc_id,ecs_id,status,issued_by,assigned_developer_id,closed_at) VALUES($1,$2,$3,$4,'CERRADA',$5,$6,NOW())",
        [prj.ecnId, `ECN-G69-${tag.toUpperCase()}`, prj.rfcId, prj.ecsMasterId, subjects.librarian.id, subjects.dev.id],
      );
      await db.query(
        "INSERT INTO traceflow.qa_certification(change_order_id,result,test_suite_summary,certified_by) VALUES($1,'CONFORME','Suite QA certificada 100%',$2)",
        [prj.ecnId, subjects.librarian.id],
      );
      await db.query(
        "INSERT INTO traceflow.uat_acceptance(change_order_id,result,observations,accepted_by) VALUES($1,'ACEPTADO','Aceptación UAT conforme',$2)",
        [prj.ecnId, subjects.requester.id],
      );
      await db.query(
        "INSERT INTO traceflow.ecs_version(id,ecs_id,version_number,sha256_checksum,storage_path,storage_status,file_size_bytes,check_in_by,change_order_id,commit_message) VALUES($1,$2,'1.1.0',$3,'vault/src-auth-01-v1.1.0.ts','COMMITTED',1620,$4,$5,'Check-In autorizado ECN')",
        [prj.ecsMasterVerId, prj.ecsMasterId, sha(prj.ecsMasterVerId), subjects.librarian.id, prj.ecnId],
      );
      await db.query(
        "INSERT INTO traceflow.ecs_version(id,ecs_id,version_number,sha256_checksum,storage_path,storage_status,file_size_bytes,check_in_by,commit_message) VALUES($1,$2,'1.0.0',$3,'vault/src-work-02-v1.0.0.ts','COMMITTED',820,$4,'Registro trabajo')",
        [prj.ecsWorkVerId, prj.ecsWorkId, sha(prj.ecsWorkVerId), subjects.dev.id],
      );
      await db.query(
        "INSERT INTO traceflow.github_event(delivery_id,event_type,installation_id,github_repo_id,project_id,payload,processing_status,correlation_status,attempts,processed_at) VALUES($1,'push',$2,$3,$4,$5::jsonb,'PROCESSED','AUTORIZADO',1,NOW())",
        [
          `gcs69-${tag}-push`,
          installationId,
          repoId,
          prj.id,
          JSON.stringify({
            ref: `refs/heads/${primaryBranch}`,
            before: baseCommitSha,
            after: headCommitSha,
            head_commit: { message: `ECN-G69-${tag.toUpperCase()}: endurecer token JWT` },
          }),
        ],
      );

      await db.query('COMMIT');
      seeded = true;
    } catch (err) {
      await db.query('ROLLBACK');
      throw err;
    }

    for (const actor of Object.keys(subjects) as Actor[]) {
      const loginRes = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: email(actor), password })
        .expect(200);
      const cookie = loginRes.headers['set-cookie']?.[0]?.split(';')[0];
      expect(cookie).toMatch(/^tf_session=/);
      cookies.set(actor, cookie!);
    }
  });

  afterAll(async () => {
    try {
      if (app) await app.close();
      if (seeded) {
        await db.query('BEGIN');
        try {
          await db.query('DELETE FROM traceflow.github_event WHERE project_id = $1', [prj.id]);
          await db.query('DELETE FROM traceflow.qa_certification WHERE change_order_id = $1', [prj.ecnId]);
          await db.query('DELETE FROM traceflow.uat_acceptance WHERE change_order_id = $1', [prj.ecnId]);
          await db.query('DELETE FROM traceflow.change_order WHERE id = $1', [prj.ecnId]);
          await db.query('DELETE FROM traceflow.change_request WHERE project_id = $1', [prj.id]);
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

  it('GCS-06: congela Línea Base oficial en PostgreSQL solo con PU-05 y bloquea TRABAJO, roles ajenos y duplicados', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/projects/${prj.code}/baselines`)
      .set('Cookie', cookies.get('manager')!)
      .send({ code: `BSL-G69-01`, name: 'Release 1.0', versionLabel: 'v1.0.0', ecsVersionIds: [prj.ecsMasterVerId] })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/projects/${prj.code}/baselines`)
      .set('Cookie', cookies.get('librarian')!)
      .send({ code: `BSL-G69-W`, name: 'Trabajo inválido', versionLabel: 'v1.0.0', ecsVersionIds: [prj.ecsWorkVerId] })
      .expect(412);

    const bslCode = `BSL-G69-${tag.toUpperCase()}`;
    const createRes = await request(app.getHttpServer())
      .post(`/api/v1/projects/${prj.code}/baselines`)
      .set('Cookie', cookies.get('librarian')!)
      .send({
        code: bslCode,
        name: 'Línea Base Release Auth 1.1.0',
        versionLabel: 'v1.1.0',
        ecsVersionIds: [prj.ecsMasterVerId],
      })
      .expect(201);

    frozenBaselineId = createRes.body.data.id;
    expect(createRes.body.data.status).toBe('CONGELADA');
    expect(createRes.body.data.items).toHaveLength(1);
    expect(createRes.body.data.items[0].change_order_code).toBe(`ECN-G69-${tag.toUpperCase()}`);

    await request(app.getHttpServer())
      .post(`/api/v1/projects/${prj.code}/baselines`)
      .set('Cookie', cookies.get('librarian')!)
      .send({
        code: bslCode,
        name: 'Duplicado',
        versionLabel: 'v1.2.0',
        ecsVersionIds: [prj.ecsMasterVerId],
      })
      .expect(409);
  });

  it('GCS-06: triggers PostgreSQL impiden alterar/borrar líneas base CONGELADAS y permiten marcar OBSOLETA', async () => {
    expect(frozenBaselineId).toBeTruthy();

    await expect(
      db.query('DELETE FROM traceflow.baseline WHERE id = $1', [frozenBaselineId]),
    ).rejects.toThrow(/VIOLACIÓN DE LÍNEA BASE/);

    await expect(
      db.query("UPDATE traceflow.baseline SET version_label = 'v9.9.9' WHERE id = $1", [frozenBaselineId]),
    ).rejects.toThrow(/VIOLACIÓN DE LÍNEA BASE/);

    await expect(
      db.query('DELETE FROM traceflow.baseline_item WHERE baseline_id = $1', [frozenBaselineId]),
    ).rejects.toThrow(/VIOLACIÓN DE LÍNEA BASE/);

    const obsRes = await request(app.getHttpServer())
      .patch(`/api/v1/projects/${prj.code}/baselines/${frozenBaselineId}/obsolete`)
      .set('Cookie', cookies.get('librarian')!)
      .send({ reason: 'Sustituida en cierre de verificación CU-20' })
      .expect(200);

    expect(obsRes.body.data.status).toBe('OBSOLETA');
  });

  it('GCS-07: compara commits/versiones en solo lectura diferenciando added/modified/removed/renamed sin auto-autorizar ECS', async () => {
    const compareRes = await request(app.getHttpServer())
      .get(`/api/v1/projects/${prj.code}/ecs/compare?baseRef=${baseCommitSha}&headRef=${headCommitSha}&ecsId=${prj.ecsMasterId}`)
      .set('Cookie', cookies.get('architect')!)
      .expect(200);

    expect(compareRes.body.data.remoteStatus).toBe('AVAILABLE');
    expect(compareRes.body.data.policyInvariant.remoteCommitsAutoAuthorizeVersions).toBe(false);
    expect(compareRes.body.data.summary).toEqual({ added: 1, modified: 1, removed: 1, renamed: 1, totalFiles: 4 });
    expect(compareRes.body.data.controlledVersions).toHaveLength(1);
  });

  it('GCS-08 / GCS-09: consulta trazabilidad bidireccional completa ECS↔RFC↔ECN↔Baseline↔GitHub y valida DA-06/SHA-256', async () => {
    const traceRes = await request(app.getHttpServer())
      .get(`/api/v1/projects/${prj.code}/ecs/traceability?ecsId=${prj.ecsMasterId}`)
      .set('Cookie', cookies.get('dev')!)
      .expect(200);

    expect(traceRes.body.data.matrices).toHaveLength(1);
    const matrix = traceRes.body.data.matrices[0];
    expect(matrix.rfcs[0].code).toBe(`RFC-G69-${tag.toUpperCase()}`);
    expect(matrix.changeOrders[0].code).toBe(`ECN-G69-${tag.toUpperCase()}`);
    expect(matrix.changeOrders[0].qa_result).toBe('CONFORME');
    expect(matrix.changeOrders[0].uat_result).toBe('ACEPTADO');
    expect(matrix.baselines[0].baseline_code).toBe(`BSL-G69-${tag.toUpperCase()}`);
    expect(traceRes.body.data.githubEvents).toHaveLength(1);
    expect(traceRes.body.data.audits.length).toBeGreaterThanOrEqual(2);

    await request(app.getHttpServer())
      .get(`/api/v1/projects/${prj.code}/ecs/traceability`)
      .set('Cookie', cookies.get('requester')!)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/projects/${prj.code}/ecs/traceability`)
      .set('Cookie', cookies.get('admin')!)
      .expect(403);

    await db.query("UPDATE traceflow.organization_member SET status='SUSPENDED' WHERE organization_id=$1 AND user_id=$2", [
      organization,
      subjects.dev.id,
    ]);
    await request(app.getHttpServer())
      .get(`/api/v1/projects/${prj.code}/baselines`)
      .set('Cookie', cookies.get('dev')!)
      .expect(403);
    await db.query("UPDATE traceflow.organization_member SET status='ACTIVE' WHERE organization_id=$1 AND user_id=$2", [
      organization,
      subjects.dev.id,
    ]);

    const finalAudits = await verifyAuditChain();
    expect(finalAudits).toBeGreaterThan(initialCertAudits);
  });
});
