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
import { AuthService } from '../src/modules/auth/auth.service.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { HttpGitHubApiClient } from '../src/modules/github/github-api.client.js';
import { computeGitConfigHash, type PersistedGitHubConfig } from '../src/modules/github/github-config-context.js';
import { assertCertLease, assertCertServer, certAdminConfig, CERT_DATABASE, requireCertRuntime } from './helpers/cert-target.js';

const sha = (value: string) => createHash('sha256').update(value).digest('hex');

describe('GCS-01..05 · Gestión de Configuración sobre PostgreSQL CERT aislado', { timeout: 60000 }, () => {
  const tag = randomBytes(5).toString('hex');
  const organization = randomUUID();
  const password = randomBytes(32).toString('hex');
  const webhookSecret = randomBytes(32).toString('hex');
  const installationId = randomInt(400_000_000_000, 490_000_000_000);
  const accountId = randomInt(500_000_000_000, 590_000_000_000);
  const repoId = randomInt(600_000_000_000, 690_000_000_000);
  const owner = 'cert-gcs-' + tag;
  const repoName = 'repo-gcs-' + tag;
  const fullName = `${owner}/${repoName}`;
  const primaryBranch = 'traceflow-mvp';
  const featureBranch = 'feature/auth-v2';
  const permissions = { metadata: 'read', contents: 'write', pull_requests: 'read' };
  const commitSha1 = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
  const commitSha2 = 'f0e1d2c3b4a5968778695a4b3c2d1e0f98765432';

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
  const email = (actor: Actor) => `gcs-${tag}-${actor}@example.invalid`;
  const cookies = new Map<Actor, string>();

  const activeProject = {
    id: randomUUID(),
    code: `PRJ-GCS-${tag.toUpperCase()}`,
    githubId: randomUUID(),
    revisionId: randomUUID(),
    ecsBaseId: randomUUID(),
    ecsLockedId: randomUUID(),
    ecsVersionId: randomUUID(),
    rfcId: randomUUID(),
  };

  const draftProject = {
    id: randomUUID(),
    code: `PRJ-GCSD-${tag.toUpperCase()}`,
  };

  const projectIds = [activeProject.id, draftProject.id];

  let db: pg.Client;
  let app: INestApplication;
  let seeded = false;
  let createdEcsId: string | null = null;
  let initialCertAudits = 0;

  function fakeGitHub(input: Parameters<typeof fetch>[0], options?: RequestInit) {
    const url = new URL(String(input));
    const method = options?.method ?? 'GET';
    if (url.origin !== 'https://api.github.com') {
      throw new Error(`Transporte externo imprevisto: ${url.origin}`);
    }
    if (method === 'POST' && url.pathname === `/app/installations/${installationId}/access_tokens`) {
      return Response.json(
        { token: 'fixture-gcs-only', expires_at: new Date(Date.now() + 3600_000).toISOString(), permissions },
        { status: 201 },
      );
    }
    if (method !== 'GET') throw new Error(`Mutación remota inesperada: ${method} ${url.pathname}`);

    const rp = `/repos/${owner}/${repoName}`;
    if (url.pathname === rp) {
      return Response.json({
        id: repoId,
        owner: { login: owner, id: accountId, type: 'User' },
        name: repoName,
        full_name: fullName,
        private: true,
        visibility: 'private',
        default_branch: primaryBranch,
        permissions: { pull: true, push: false, admin: false },
      });
    }
    if (url.pathname === `${rp}/branches`) {
      return Response.json([
        { name: primaryBranch, protected: false, commit: { sha: commitSha1 } },
        { name: featureBranch, protected: false, commit: { sha: commitSha2 } },
      ]);
    }
    if (url.pathname === `${rp}/branches/${primaryBranch}`) {
      return Response.json({ name: primaryBranch, protected: false, commit: { sha: commitSha1 } });
    }
    if (url.pathname === `${rp}/branches/${featureBranch}`) {
      return Response.json({ name: featureBranch, protected: false, commit: { sha: commitSha2 } });
    }
    if (url.pathname.startsWith(`${rp}/git/trees/`)) {
      return Response.json({
        sha: 'tree-' + commitSha1.slice(0, 12),
        truncated: false,
        tree: [
          { path: 'src', type: 'tree', sha: 'tree-src-1' },
          { path: 'src/auth', type: 'tree', sha: 'tree-auth-1' },
          { path: 'src/auth/login.ts', type: 'blob', sha: 'blob-login-1', size: 1280 },
          { path: 'src/auth/session.ts', type: 'blob', sha: 'blob-session-1', size: 940 },
          { path: 'docs/arquitectura.md', type: 'blob', sha: 'blob-arq-1', size: 2048 },
        ],
      });
    }
    if (url.pathname === `${rp}/commits`) {
      return Response.json([
        {
          sha: commitSha2,
          html_url: `https://github.com/${fullName}/commit/${commitSha2}`,
          commit: {
            message: 'feat(auth): validar sesión CSRF',
            author: { name: owner, date: '2026-12-16T11:30:00Z' },
          },
        },
        {
          sha: commitSha1,
          html_url: `https://github.com/${fullName}/commit/${commitSha1}`,
          commit: {
            message: 'chore: base auth module',
            author: { name: owner, date: '2026-12-15T18:00:00Z' },
          },
        },
      ]);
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
        `GRANT INSERT, UPDATE ON traceflow.user_session, traceflow.config_item, traceflow.config_item_path_history TO ${role}; ` +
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
      await db.query("INSERT INTO traceflow.organization(id,code,name,slug) VALUES($1,$2,'Org CERT GCS',$3)", [
        organization,
        `ORG-GCS-${tag}`,
        `gcs-${tag}`,
      ]);

      for (const [idx, [name, u]] of Object.entries(subjects).entries()) {
        await db.query(
          'INSERT INTO traceflow.app_user(id,code,username,email,password_hash,full_name,can_create_projects) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [u.id, `USR-GCS-${tag}-${idx}`, `gcs-${tag}-${idx}`, email(name as Actor), passHash, `CERT ${name}`, u.canCreate],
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
          activeProject.id,
          activeProject.code,
          `Proyecto GCS Activo ${activeProject.code}`,
          organization,
          subjects.manager.id,
          subjects.librarian.id,
          subjects.architect.id,
        ],
      );
      await db.query(
        "INSERT INTO traceflow.project(id,code,project_key,name,client_name,organization_id,status,created_by,manager_id) VALUES($1,$2,$2,$3,'CERT',$4,'BORRADOR',$5,$5)",
        [draftProject.id, draftProject.code, `Proyecto GCS Borrador ${draftProject.code}`, organization, subjects.manager.id],
      );

      for (const pid of projectIds) {
        await db.query(
          'INSERT INTO traceflow.user_project_assignment(user_id,project_id) VALUES($1,$2),($3,$2),($4,$2),($5,$2),($6,$2) ON CONFLICT DO NOTHING',
          [subjects.manager.id, pid, subjects.librarian.id, subjects.architect.id, subjects.dev.id, subjects.requester.id],
        );
      }

      await db.query(
        'INSERT INTO traceflow.project_setup(project_id,wizard_step,wizard_completed,identity_completed,team_completed,methodology_completed,github_completed,validation_completed,draft_payload,last_saved_by) VALUES($1,5,true,true,true,true,true,true,$2::jsonb,$3)',
        [
          activeProject.id,
          JSON.stringify({ da04: { da04Confirmed: true, confirmedAt: new Date().toISOString() } }),
          subjects.manager.id,
        ],
      );

      const snapshotId = randomUUID();
      const deliverablesId = randomUUID();
      const templateId = `cert-gcs-tpl-${tag}`;
      await db.query(
        "INSERT INTO traceflow.methodology_template(id,code,name,version,category,planning_model,description,historical_mapping,content_hash,is_active) VALUES($1,$2,'MIMCP GCS','1','HIBRIDA','HYBRID_GATES','Fixture GCS','SCRUM',$3,false)",
        [templateId, `TPL-GCS-${tag}`, sha(templateId)],
      );
      await db.query(
        'INSERT INTO traceflow.project_methodology_snapshot(id,project_id,template_id,project_code,methodology_code,planning_model,' +
          'parameters,plan_summary,phases_snapshot,milestones_snapshot,deliverables_snapshot,suggested_ecs_snapshot,roles_snapshot,' +
          'wbs_snapshot,scm_governance_snapshot,deterministic_hash,created_by) ' +
          "VALUES($1,$2,$3,$4,$5,'HYBRID_GATES','{}','{}','[]','[]','[]','[]','[]','[]','{}',$6,$7)",
        [snapshotId, activeProject.id, templateId, activeProject.code, `TPL-GCS-${tag}`, sha(snapshotId), subjects.manager.id],
      );
      await db.query(
        "INSERT INTO traceflow.project_methodology(project_id,methodology_type,current_snapshot_id,active_template_id) VALUES($1,'SCRUM',$2,$3)",
        [activeProject.id, snapshotId, templateId],
      );
      await db.query(
        'INSERT INTO traceflow.project_team_role(project_id,user_id,role_id,status) VALUES($1,$2,5,$3),($1,$4,6,$3),($1,$5,3,$3)',
        [activeProject.id, subjects.librarian.id, 'ACTIVE', subjects.dev.id, subjects.architect.id],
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
        existingBranchesSample: [primaryBranch, featureBranch],
        strategy: 'GIT_FLOW',
        primaryBranch,
        proposedBranches: [{ name: featureBranch, purpose: 'FEATURE', baseBranch: primaryBranch, protected: false, ecsPathPrefix: 'src/auth/' }],
        sourceSnapshotId: snapshotId,
        sourceSnapshotVersion: 1,
        sourceDeliverablesRevisionId: deliverablesId,
        sourceDeliverablesVersion: 1,
      };
      const gitHash = computeGitConfigHash(gitConfig);

      await db.query(
        "INSERT INTO traceflow.github_integration(id,project_id,integration_mode,repo_owner,repo_name,repo_full_name,github_repo_id,installation_id,default_branch,permissions,validation_status) VALUES($1,$2,'LINK_EXISTING',$3,$4,$5,$6,$7,$8,$9,'VALIDATED')",
        [activeProject.githubId, activeProject.id, owner, repoName, fullName, repoId, installationId, primaryBranch, JSON.stringify(gitConfig.repoPermissions)],
      );
      await db.query(
        'INSERT INTO traceflow.project_github_config_revision(id,project_id,snapshot_id,deliverables_revision_id,github_integration_id,base_version,version,installation_id,github_repo_id,repo_full_name,config,content_hash,actor_id) VALUES($1,$2,$3,$4,$5,0,1,$6,$7,$8,$9,$10,$11)',
        [activeProject.revisionId, activeProject.id, snapshotId, deliverablesId, activeProject.githubId, installationId, repoId, fullName, JSON.stringify(gitConfig), gitHash, subjects.manager.id],
      );
      await app.get(AuditService).logEvent(
        {
          eventCode: 'PROJECT_GIT_CONFIG_CONFIRMED',
          actorUserId: subjects.manager.id,
          actorRole: 'PU-09',
          operation: 'CONFIRM_GIT_CONFIG',
          entityName: 'project_github_config_revision',
          entityId: activeProject.revisionId,
          projectId: activeProject.id,
          resultStatus: 'SUCCESS',
          payloadDiff: { githubIntegrationId: activeProject.githubId, contentHash: gitHash, simulatedMode: false, realLinkAccredited: true },
        },
        db,
      );

      await db.query(
        "INSERT INTO traceflow.config_item(id,project_id,code,name,description,item_type,current_library,current_version,file_path,sha256_checksum,is_locked,author_id) VALUES($1,$2,'SRC-AUTH-01','Módulo Auth Base','Autenticación base','CODIGO_FUENTE','SOPORTE','1.1.0','src/auth/login.ts',$3,false,$4)",
        [activeProject.ecsBaseId, activeProject.id, sha(activeProject.ecsBaseId), subjects.dev.id],
      );
      await db.query(
        "INSERT INTO traceflow.ecs_version(id,ecs_id,version_number,sha256_checksum,storage_path,storage_status,file_size_bytes,check_in_by,commit_message) VALUES($1,$2,'1.0.0',$3,'vault/src-auth-01-v1.0.0.ts','COMMITTED',1280,$4,'Check-In autorizado base v1.0.0')",
        [activeProject.ecsVersionId, activeProject.ecsBaseId, sha(activeProject.ecsVersionId), subjects.librarian.id],
      );
      await db.query(
        "INSERT INTO traceflow.config_item(id,project_id,code,name,item_type,current_library,current_version,file_path,sha256_checksum,is_locked,author_id) VALUES($1,$2,'DOC-LOCK-01','Especificación Bloqueada','DOCUMENTO_TECNICO','MAESTRA','2.0.0','docs/arquitectura.md',$3,true,$4)",
        [activeProject.ecsLockedId, activeProject.id, sha(activeProject.ecsLockedId), subjects.librarian.id],
      );
      await db.query(
        "INSERT INTO traceflow.change_request(id,code,project_id,target_ecs_id,requested_by,title,description,justification,priority,status) VALUES($1,$2,$3,$4,$5,'Ajuste flujo sesión','Actualizar tokens','Seguridad','ALTA','EN_ANALISIS_TECNICO')",
        [activeProject.rfcId, `RFC-GCS-${tag.toUpperCase()}`, activeProject.id, activeProject.ecsBaseId, subjects.requester.id],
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
          await db.query('DELETE FROM traceflow.change_request WHERE project_id=ANY($1::uuid[])', [projectIds]);
          await db.query('DELETE FROM traceflow.config_item_path_history WHERE project_id=ANY($1::uuid[])', [projectIds]);
          await db.query("UPDATE traceflow.github_integration SET validation_status='UNLINKED' WHERE project_id=ANY($1::uuid[])", [projectIds]);
          await db.query("UPDATE traceflow.organization_github_installation SET status='SUSPENDED' WHERE installation_id=$1", [installationId]);
          await db.query('UPDATE traceflow.user_session SET is_revoked=true WHERE user_id=ANY($1::uuid[])', [userIds]);
          await db.query("UPDATE traceflow.organization_member SET status='SUSPENDED' WHERE user_id=ANY($1::uuid[])", [userIds]);
          await db.query("UPDATE traceflow.app_user SET status='INACTIVE' WHERE id=ANY($1::uuid[])", [userIds]);
          await db.query("UPDATE traceflow.organization SET status='ARCHIVED' WHERE id=$1", [organization]);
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
        // ignore if runtime missing
      }
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      if (db) await db.end();
    }
  });

  it('GCS-01 / GCS-05: entrega inventario ECS, resumen de librerías y matriz de permisos internos sin PU-08', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/projects/${activeProject.code}/ecs`)
      .set('Cookie', cookies.get('architect')!)
      .expect(200);

    expect(res.body.data.librarySummary).toMatchObject({ total: 2, SOPORTE: 1, MAESTRA: 1, locked: 1 });
    expect(res.body.data.permissions.canRegisterOrEdit).toBe(false);
    expect(res.body.data.permissions.directVersionEditAllowed).toBe(false);
    expect(res.body.data.governance.scope).toBe('INTERNAL_SCM_TRACEFLOW');
    expect(res.body.data.governance.members.some((m: any) => m.profiles.includes('PU-08'))).toBe(false);

    await request(app.getHttpServer())
      .get(`/api/v1/projects/${activeProject.code}/ecs`)
      .set('Cookie', cookies.get('admin')!)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/projects/${activeProject.code}/ecs`)
      .set('Cookie', cookies.get('requester')!)
      .expect(403);
  });

  it('GCS-02 / GCS-04: consulta árbol y ramas GitHub en solo lectura y registra nuevo ECS con auditoría SHA-256', async () => {
    const ghRes = await request(app.getHttpServer())
      .get(`/api/v1/projects/${activeProject.code}/ecs/github-resources?branch=${encodeURIComponent(primaryBranch)}`)
      .set('Cookie', cookies.get('librarian')!)
      .expect(200);

    expect(ghRes.body.data.remoteStatus).toBe('AVAILABLE');
    expect(ghRes.body.data.branches.map((b: any) => b.name)).toContain(featureBranch);
    expect(ghRes.body.data.resources.some((r: any) => r.path === 'src/auth/session.ts')).toBe(true);

    // Bloquea escritura en BORRADOR (DA-04) y bloquea PU-06
    await request(app.getHttpServer())
      .post(`/api/v1/projects/${draftProject.code}/ecs`)
      .set('Cookie', cookies.get('manager')!)
      .send({ code: 'ECS-D-01', name: 'No activo', itemType: 'DOCUMENTO_TECNICO', filePath: 'docs/a.md' })
      .expect(412);

    await request(app.getHttpServer())
      .post(`/api/v1/projects/${activeProject.code}/ecs`)
      .set('Cookie', cookies.get('dev')!)
      .send({ code: 'ECS-DEV-01', name: 'No autorizado', itemType: 'CODIGO_FUENTE', filePath: 'src/auth/session.ts' })
      .expect(403);

    const createRes = await request(app.getHttpServer())
      .post(`/api/v1/projects/${activeProject.code}/ecs`)
      .set('Cookie', cookies.get('librarian')!)
      .send({
        code: 'SRC-SESS-02',
        name: 'Gestor de Sesión',
        description: 'Manejo HttpOnly',
        itemType: 'CODIGO_FUENTE',
        currentLibrary: 'TRABAJO',
        filePath: 'src/auth/session.ts',
        targetBranch: featureBranch,
        resourceKind: 'FILE',
        authorId: subjects.dev.id,
      })
      .expect(201);

    createdEcsId = createRes.body.data.id;
    expect(createdEcsId).toBeTruthy();
    expect(createRes.body.data.current_version).toBe('1.0.0');
  });

  it('GCS-03: diferencia versión registrada, versión autorizada y último commit remoto; bloquea mutación directa y ECS bloqueado', async () => {
    const detailRes = await request(app.getHttpServer())
      .get(`/api/v1/projects/${activeProject.code}/ecs/${activeProject.ecsBaseId}`)
      .set('Cookie', cookies.get('dev')!)
      .expect(200);

    expect(detailRes.body.data.versionSummary.registeredVersion).toBe('1.1.0');
    expect(detailRes.body.data.versionSummary.authorizedVersion).toBe('1.0.0');
    expect(detailRes.body.data.versionSummary.latestRemoteCommitSha).toBe(commitSha2);
    expect(detailRes.body.data.relatedRfcs).toHaveLength(1);
    expect(detailRes.body.data.remoteCommits).toHaveLength(2);

    // Prohíbe cambio directo de versión controlada o promoción de librería
    await request(app.getHttpServer())
      .patch(`/api/v1/projects/${activeProject.code}/ecs/${createdEcsId}`)
      .set('Cookie', cookies.get('librarian')!)
      .send({ currentVersion: '2.0.0' })
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/projects/${activeProject.code}/ecs/${createdEcsId}`)
      .set('Cookie', cookies.get('librarian')!)
      .send({ currentLibrary: 'MAESTRA' })
      .expect(403);

    // Bloquea edición de ECS con sync_lock activo
    await request(app.getHttpServer())
      .patch(`/api/v1/projects/${activeProject.code}/ecs/${activeProject.ecsLockedId}`)
      .set('Cookie', cookies.get('librarian')!)
      .send({ name: 'Cambio rechazado' })
      .expect(409);

    // Actualiza ruta y metadatos registrando historial MOVE
    await request(app.getHttpServer())
      .patch(`/api/v1/projects/${activeProject.code}/ecs/${createdEcsId}`)
      .set('Cookie', cookies.get('librarian')!)
      .send({ name: 'Gestor de Sesión v2', filePath: 'src/auth', resourceKind: 'DIRECTORY', targetBranch: primaryBranch })
      .expect(200);

    const updatedDetail = await request(app.getHttpServer())
      .get(`/api/v1/projects/${activeProject.code}/ecs/${createdEcsId}`)
      .set('Cookie', cookies.get('librarian')!)
      .expect(200);

    expect(updatedDetail.body.data.item.file_path).toBe('src/auth');
    expect(updatedDetail.body.data.pathHistory).toHaveLength(1);
    expect(updatedDetail.body.data.pathHistory[0].old_path).toBe('src/auth/session.ts');
    expect(updatedDetail.body.data.pathHistory[0].new_path).toBe('src/auth');
  });

  it('DA-06 & Auditoría SHA-256: bloquea membresía organizacional suspendida y conserva cadena íntegra', async () => {
    await db.query("UPDATE traceflow.organization_member SET status='SUSPENDED' WHERE organization_id=$1 AND user_id=$2", [
      organization,
      subjects.dev.id,
    ]);
    await request(app.getHttpServer())
      .get(`/api/v1/projects/${activeProject.code}/ecs`)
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
