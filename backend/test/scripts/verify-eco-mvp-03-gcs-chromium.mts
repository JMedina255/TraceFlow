import 'reflect-metadata';
import { createHash, generateKeyPairSync, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import pg from 'pg';
import { AppModule } from '../../dist/app.module.js';
import { HttpExceptionFilter } from '../../dist/common/filters/http-exception.filter.js';
import { quoteSqlIdentifier } from '../../dist/common/guards/test-isolation.guard.js';
import { AuditService } from '../../dist/modules/audit/audit.service.js';
import { AuthService } from '../../dist/modules/auth/auth.service.js';
import { computeGitConfigHash, type PersistedGitHubConfig } from '../../dist/modules/github/github-config-context.js';
import {
  assertCertServer,
  CERT_DATABASE,
  CERT_HOST,
  CERT_LOCK,
  CERT_PORT,
  CERT_ROLE_MARKER,
  certAdminConfig,
} from '../helpers/cert-target.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..', '..');
const EVIDENCE_DIR = path.join(ROOT_DIR, 'docs', 'evidence', 'mvp-h03', 'gcs-01-05');

const require = createRequire(import.meta.url);
const { chromium } = require(path.join(ROOT_DIR, 'prototype', 'node_modules', 'playwright', 'index.js'));

const BACKEND_PORT = 3229;
const FRONTEND_PORT = 5229;
const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;
const FRONTEND_URL = `http://127.0.0.1:${FRONTEND_PORT}`;

const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const originalFetch = globalThis.fetch.bind(globalThis);

async function waitForHttp(url: string, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await originalFetch(url);
      if (res.ok || res.status === 404 || res.status === 200) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timeout esperando servicio en ${url}`);
}

async function main() {
  dotenv.config({ path: path.join(ROOT_DIR, 'backend', '.env.cert') });
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

  const adminClient = new pg.Client({ ...certAdminConfig(), database: 'postgres' });
  await adminClient.connect();

  const certDb = new pg.Client({ ...certAdminConfig(), database: CERT_DATABASE });
  await certDb.connect();
  await assertCertServer(certDb, CERT_DATABASE);

  const lockRes = await adminClient.query<{ acquired: boolean }>(
    'SELECT pg_try_advisory_lock($1, $2) AS acquired',
    [CERT_LOCK[0], CERT_LOCK[1]],
  );
  if (!lockRes.rows[0]?.acquired) {
    throw new Error('Otro proceso de certificación sostiene el bloqueo de traceflow_cert.');
  }

  const tag = randomBytes(4).toString('hex');
  const appRole = `traceflow_cert_run_${randomBytes(12).toString('hex')}`;
  const appRolePassword = randomBytes(32).toString('hex');
  const quotedRole = quoteSqlIdentifier(appRole);

  await certDb.query(
    `CREATE ROLE ${quotedRole} WITH LOGIN PASSWORD '${appRolePassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;`,
  );
  await certDb.query(`COMMENT ON ROLE ${quotedRole} IS '${CERT_ROLE_MARKER}';`);
  await certDb.query(`GRANT CONNECT, TEMP ON DATABASE ${quoteSqlIdentifier(CERT_DATABASE)} TO ${quotedRole};`);
  await certDb.query(
    `GRANT USAGE ON SCHEMA traceflow TO ${quotedRole}; ` +
      `GRANT SELECT ON ALL TABLES IN SCHEMA traceflow TO ${quotedRole}; ` +
      `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA traceflow TO ${quotedRole}; ` +
      `GRANT INSERT, UPDATE ON traceflow.user_session, traceflow.config_item, traceflow.config_item_path_history TO ${quotedRole}; ` +
      `GRANT EXECUTE ON FUNCTION traceflow.append_audit_log TO ${quotedRole};`,
  );

  const dbUrl = `postgresql://${appRole}:${appRolePassword}@${CERT_HOST}:${CERT_PORT}/${CERT_DATABASE}`;
  const rsa = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const webhookSecret = randomBytes(32).toString('hex');

  const orgId = randomUUID();
  const installationId = randomInt(400_000_000_000, 490_000_000_000);
  const accountId = randomInt(500_000_000_000, 590_000_000_000);
  const ownerLogin = `org-gcs-ui-${tag}`;
  const repoName = `traceflow-sandbox-gcs-${tag}`;
  const fullName = `${ownerLogin}/${repoName}`;
  const repoId = randomInt(600_000_000_000, 690_000_000_000);
  const primaryBranch = 'traceflow-mvp';
  const featureBranch = 'feature/auth-v2';
  const commitSha1 = '11223344556677889900aabbccddeeff00112233';
  const commitSha2 = '99887766554433221100ffeeddccbbaa99887766';
  const permissions = { metadata: 'read', contents: 'write', pull_requests: 'read' };

  const librarianId = randomUUID();
  const managerId = randomUUID();
  const devId = randomUUID();
  const requesterId = randomUUID();
  const userIds = [librarianId, managerId, devId, requesterId];
  const userPassword = randomBytes(16).toString('hex');

  const projectId = randomUUID();
  const projectCode = `PRJ-GCS-UI-${tag.toUpperCase()}`;
  const snapshotId = randomUUID();
  const deliverablesId = randomUUID();
  const githubId = randomUUID();
  const revisionId = randomUUID();
  const ecsBaseId = randomUUID();
  const ecsLockedId = randomUUID();
  const ecsVersionId = randomUUID();
  const rfcId = randomUUID();

  Object.assign(process.env, {
    NODE_ENV: 'test',
    PORT: String(BACKEND_PORT),
    TRACEFLOW_BIND_LOOPBACK: 'true',
    CORS_ORIGIN: `${FRONTEND_URL},http://localhost:${FRONTEND_PORT}`,
    DATABASE_MODE: 'postgres',
    DATABASE_URL: dbUrl,
    TEST_DATABASE_URL: dbUrl,
    GITHUB_CLIENT_MODE: 'live',
    ALLOW_MOCK_GITHUB: 'false',
    GITHUB_APP_ID: '987654321',
    GITHUB_APP_PRIVATE_KEY: rsa.privateKey,
    GITHUB_WEBHOOK_SECRET: webhookSecret,
  });

  const repoPayload = {
    id: repoId,
    owner: { login: ownerLogin, id: accountId, type: 'User' },
    name: repoName,
    full_name: fullName,
    private: true,
    visibility: 'private',
    default_branch: primaryBranch,
    permissions: { pull: true, push: false, admin: false },
  };

  globalThis.fetch = async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const urlStr = String(input);
    if (urlStr.startsWith('https://api.github.com')) {
      const url = new URL(urlStr);
      const method = init?.method ?? 'GET';
      if (method === 'POST' && url.pathname === `/app/installations/${installationId}/access_tokens`) {
        return Response.json(
          { token: 'fixture-gcs-ui-token', expires_at: new Date(Date.now() + 3600_000).toISOString(), permissions },
          { status: 201 },
        );
      }
      const rp = `/repos/${ownerLogin}/${repoName}`;
      if (url.pathname === rp) return Response.json(repoPayload);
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
          sha: `tree-${commitSha1.slice(0, 12)}`,
          truncated: false,
          tree: [
            { path: 'src', type: 'tree', sha: 'tree-src-ui' },
            { path: 'src/auth', type: 'tree', sha: 'tree-auth-ui' },
            { path: 'src/auth/login.ts', type: 'blob', sha: 'blob-login-ui', size: 1420 },
            { path: 'src/auth/session.ts', type: 'blob', sha: 'blob-session-ui', size: 960 },
            { path: 'docs/arquitectura.md', type: 'blob', sha: 'blob-arq-ui', size: 2150 },
          ],
        });
      }
      if (url.pathname === `${rp}/commits`) {
        return Response.json([
          {
            sha: commitSha2,
            html_url: `https://github.com/${fullName}/commit/${commitSha2}`,
            commit: {
              message: 'feat(auth): reforzar validación CSRF en sesión',
              author: { name: ownerLogin, date: '2026-12-16T11:45:00Z' },
            },
          },
          {
            sha: commitSha1,
            html_url: `https://github.com/${fullName}/commit/${commitSha1}`,
            commit: {
              message: 'chore(core): estructura inicial módulo auth',
              author: { name: ownerLogin, date: '2026-12-15T16:30:00Z' },
            },
          },
        ]);
      }
      throw new Error(`GitHub route unexpected: ${url.pathname}`);
    }
    return originalFetch(input, init);
  };

  let app: Awaited<ReturnType<typeof NestFactory.create>> | null = null;
  let viteProc: ChildProcess | null = null;
  let browser: any = null;
  let seeded = false;

  try {
    app = await NestFactory.create(AppModule, { logger: ['error', 'warn'], abortOnError: false });
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new HttpExceptionFilter());
    app.use(cookieParser());
    app.enableCors({
      origin: [FRONTEND_URL, `http://localhost:${FRONTEND_PORT}`],
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Session-Token'],
    });
    await app.listen(BACKEND_PORT, '127.0.0.1');

    const authService = app.get(AuthService);
    const auditService = app.get(AuditService);
    const passHash = await authService.hashPassword(userPassword);

    const libEmail = `gcs-ui-lib-${tag}@example.invalid`;
    const mgrEmail = `gcs-ui-mgr-${tag}@example.invalid`;
    const devEmail = `gcs-ui-dev-${tag}@example.invalid`;
    const reqEmail = `gcs-ui-req-${tag}@example.invalid`;

    await certDb.query('BEGIN');
    try {
      await certDb.query(
        "INSERT INTO traceflow.organization(id,code,name,slug) VALUES($1,$2,'Org UI GCS CERT',$3)",
        [orgId, `ORG-GCSU-${tag}`, `gcs-ui-${tag}`],
      );

      const userSpecs = [
        { id: librarianId, code: `USR-LIB-${tag}`, uname: `lib-${tag}`, email: libEmail, name: 'Elena Custodia SCM', role: 5, mem: 'MEMBER', canCreate: false },
        { id: managerId, code: `USR-MGR-${tag}`, uname: `mgr-${tag}`, email: mgrEmail, name: 'Carlos Dirección', role: 9, mem: 'OWNER', canCreate: true },
        { id: devId, code: `USR-DEV-${tag}`, uname: `dev-${tag}`, email: devEmail, name: 'Lucía Desarrollo', role: 6, mem: 'MEMBER', canCreate: false },
        { id: requesterId, code: `USR-REQ-${tag}`, uname: `req-${tag}`, email: reqEmail, name: 'Mario Negocio', role: 1, mem: 'MEMBER', canCreate: false },
      ];

      for (const u of userSpecs) {
        await certDb.query(
          'INSERT INTO traceflow.app_user(id,code,username,email,password_hash,full_name,can_create_projects) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [u.id, u.code, u.uname, u.email, passHash, u.name, u.canCreate],
        );
        await certDb.query('INSERT INTO traceflow.user_role_assignment(user_id,role_id,is_primary) VALUES($1,$2,true)', [u.id, u.role]);
        await certDb.query('INSERT INTO traceflow.organization_member(organization_id,user_id,role_in_org) VALUES($1,$2,$3)', [
          orgId, u.id, u.mem,
        ]);
      }

      await certDb.query(
        "INSERT INTO traceflow.organization_github_installation(organization_id,installation_id,account_login,account_type,target_id,permissions,installed_by) VALUES($1,$2,$3,'User',$4,$5,$6)",
        [orgId, installationId, ownerLogin, accountId, JSON.stringify(permissions), managerId],
      );

      await certDb.query(
        "INSERT INTO traceflow.project(id,code,project_key,name,client_name,organization_id,status,created_by,manager_id,librarian_id) VALUES($1,$2,$2,$3,'Banca Corporativa',$4,'ACTIVO',$5,$5,$6)",
        [projectId, projectCode, 'Plataforma Pagos Core', orgId, managerId, librarianId],
      );

      await certDb.query(
        'INSERT INTO traceflow.user_project_assignment(user_id,project_id) VALUES($1,$2),($3,$2),($4,$2),($5,$2) ON CONFLICT DO NOTHING',
        [librarianId, projectId, managerId, devId, requesterId],
      );

      await certDb.query(
        'INSERT INTO traceflow.project_setup(project_id,wizard_step,wizard_completed,identity_completed,team_completed,methodology_completed,github_completed,validation_completed,draft_payload,last_saved_by) VALUES($1,5,true,true,true,true,true,true,$2::jsonb,$3)',
        [projectId, JSON.stringify({ da04: { da04Confirmed: true, confirmedAt: new Date().toISOString() } }), managerId],
      );

      const templateId = `cert-gcsui-tpl-${tag}`;
      await certDb.query(
        "INSERT INTO traceflow.methodology_template(id,code,name,version,category,planning_model,description,historical_mapping,content_hash,is_active) VALUES($1,$2,'MIMCP Ágil Verificado','1','AGIL','TIMEBOXED_SPRINTS','Fixture UI GCS','SCRUM',$3,false)",
        [templateId, `TPL-GCSU-${tag}`, sha(templateId)],
      );
      await certDb.query(
        'INSERT INTO traceflow.project_methodology_snapshot(id,project_id,template_id,project_code,methodology_code,planning_model,' +
          'parameters,plan_summary,phases_snapshot,milestones_snapshot,deliverables_snapshot,suggested_ecs_snapshot,roles_snapshot,' +
          'wbs_snapshot,scm_governance_snapshot,deterministic_hash,created_by) ' +
          "VALUES($1,$2,$3,$4,$5,'TIMEBOXED_SPRINTS','{}','{}','[]','[]','[]','[]','[]','[]','{}',$6,$7)",
        [snapshotId, projectId, templateId, projectCode, `TPL-GCSU-${tag}`, sha(snapshotId), managerId],
      );
      await certDb.query(
        "INSERT INTO traceflow.project_methodology(project_id,methodology_type,current_snapshot_id,active_template_id) VALUES($1,'SCRUM',$2,$3)",
        [projectId, snapshotId, templateId],
      );
      await certDb.query(
        'INSERT INTO traceflow.project_team_role(project_id,user_id,role_id,status) VALUES($1,$2,5,$3),($1,$4,6,$3)',
        [projectId, librarianId, 'ACTIVE', devId],
      );

      const gitConfig: PersistedGitHubConfig = {
        installationId,
        accountLogin: ownerLogin,
        repoId,
        repoOwner: ownerLogin,
        repoName,
        repoFullName: fullName,
        repoDefaultBranch: primaryBranch,
        repoVisibility: 'private',
        repoPermissions: repoPayload.permissions,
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

      await certDb.query(
        "INSERT INTO traceflow.github_integration(id,project_id,integration_mode,repo_owner,repo_name,repo_full_name,github_repo_id,installation_id,default_branch,permissions,validation_status) VALUES($1,$2,'LINK_EXISTING',$3,$4,$5,$6,$7,$8,$9,'VALIDATED')",
        [githubId, projectId, ownerLogin, repoName, fullName, repoId, installationId, primaryBranch, JSON.stringify(gitConfig.repoPermissions)],
      );
      await certDb.query(
        'INSERT INTO traceflow.project_github_config_revision(id,project_id,snapshot_id,deliverables_revision_id,github_integration_id,base_version,version,installation_id,github_repo_id,repo_full_name,config,content_hash,actor_id) VALUES($1,$2,$3,$4,$5,0,1,$6,$7,$8,$9,$10,$11)',
        [revisionId, projectId, snapshotId, deliverablesId, githubId, installationId, repoId, fullName, JSON.stringify(gitConfig), gitHash, managerId],
      );
      await auditService.logEvent(
        {
          eventCode: 'PROJECT_GIT_CONFIG_CONFIRMED',
          actorUserId: managerId,
          actorRole: 'PU-09',
          operation: 'CONFIRM_GIT_CONFIG',
          entityName: 'project_github_config_revision',
          entityId: revisionId,
          projectId,
          resultStatus: 'SUCCESS',
          payloadDiff: { githubIntegrationId: githubId, contentHash: gitHash, simulatedMode: false, realLinkAccredited: true },
        },
        certDb,
      );

      await certDb.query(
        "INSERT INTO traceflow.config_item(id,project_id,code,name,description,item_type,current_library,current_version,file_path,sha256_checksum,is_locked,author_id) VALUES($1,$2,'SRC-AUTH-01','Motor de Autenticación','Validador central de credenciales y sesión','CODIGO_FUENTE','SOPORTE','1.1.0','src/auth/login.ts',$3,false,$4)",
        [ecsBaseId, projectId, sha(ecsBaseId), devId],
      );
      await certDb.query(
        "INSERT INTO traceflow.ecs_version(id,ecs_id,version_number,sha256_checksum,storage_path,storage_status,file_size_bytes,check_in_by,commit_message) VALUES($1,$2,'1.0.0',$3,'vault/src-auth-01-v1.0.0.ts','COMMITTED',1420,$4,'Check-In autorizado v1.0.0')",
        [ecsVersionId, ecsBaseId, sha(ecsVersionId), librarianId],
      );
      await certDb.query(
        "INSERT INTO traceflow.config_item(id,project_id,code,name,description,item_type,current_library,current_version,file_path,sha256_checksum,is_locked,author_id) VALUES($1,$2,'DOC-ARQ-01','Especificación Arquitectura Pagos','Documento maestro congelado en línea base','DOCUMENTO_TECNICO','MAESTRA','2.0.0','docs/arquitectura.md',$3,true,$4)",
        [ecsLockedId, projectId, sha(ecsLockedId), librarianId],
      );
      await certDb.query(
        "INSERT INTO traceflow.change_request(id,code,project_id,target_ecs_id,requested_by,title,description,justification,priority,status) VALUES($1,$2,$3,$4,$5,'Endurecimiento rotación JWT','Renovar tokens expirados en sesión','Conformidad seguridad','ALTA','EN_ANALISIS_TECNICO')",
        [rfcId, `RFC-UI-${tag.toUpperCase()}`, projectId, ecsBaseId, requesterId],
      );

      await certDb.query('COMMIT');
      seeded = true;
    } catch (err) {
      await certDb.query('ROLLBACK');
      throw err;
    }

    viteProc = spawn(
      process.platform === 'win32' ? 'npx.cmd' : 'npx',
      ['vite', '--host', '127.0.0.1', '--port', String(FRONTEND_PORT), '--strictPort'],
      {
        cwd: path.join(ROOT_DIR, 'prototype'),
        env: {
          ...process.env,
          VITE_SERVICE_MODE: 'api',
          VITE_API_BASE_URL: `${BACKEND_URL}/api/v1`,
        },
        shell: process.platform === 'win32',
        stdio: 'ignore',
      },
    );
    await waitForHttp(FRONTEND_URL, 30_000);

    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const page = await context.newPage();
    page.on('pageerror', (err: Error) => console.error('PAGEERROR:', err.message));
    page.on('console', (msg: any) => {
      if (msg.type() === 'error') console.error('CONSOLE_ERROR:', msg.text());
    });

    // Login as PU-05 Bibliotecario SCM
    await page.goto(`${FRONTEND_URL}/login`, { waitUntil: 'networkidle' });
    const hasEmailInput = await page.locator('input[type="email"], input[name="email"]').count();
    if (hasEmailInput === 0) {
      console.error('LOGIN_DEBUG_URL:', page.url(), 'BODY:', (await page.textContent('body'))?.slice(0, 600));
    }
    await page.fill('input[type="email"], input[name="email"]', libEmail);
    await page.fill('input[type="password"], input[name="password"]', userPassword);
    await page.click('button[type="submit"]');
    await page.waitForURL((url: URL) => !url.pathname.includes('/login'), { timeout: 15_000 });
    await page.waitForTimeout(300);

    // 1. Navigate to Project Detail -> Gestión de Configuración (ECS) -> Directory Screenshot
    await page.goto(`${FRONTEND_URL}/projects/${projectCode}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="btn-go-project-ecs"]', { timeout: 15_000 });
    await page.click('[data-testid="btn-go-project-ecs"]');
    await page.waitForSelector('[data-testid="table-ecs-inventory"]', { timeout: 15_000 });
    await page.waitForSelector('[data-testid="row-ecs-SRC-AUTH-01"]', { timeout: 15_000 });
    await page.waitForTimeout(250);
    const overflow1 = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    if (overflow1) throw new Error('Horizontal overflow detected at 1280px on ECS Directory');
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '01-inventario-ecs-directorio.png'), fullPage: true });

    // 2. Open Register ECS Modal + select GitHub resource & branch -> Screenshot 2 -> Submit
    await page.click('[data-testid="btn-open-register-ecs"]');
    await page.waitForSelector('[data-testid="ecs-github-picker"]', { timeout: 15_000 });
    await page.fill('[data-testid="input-ecs-code"]', 'SRC-SESS-02');
    await page.selectOption('[data-testid="select-ecs-type"]', 'CODIGO_FUENTE');
    await page.fill('[data-testid="input-ecs-name"]', 'Gestor de Sesión HttpOnly');
    await page.selectOption('[data-testid="select-ecs-author"]', devId);
    await page.waitForSelector('[data-testid="ecs-picker-entry-src/auth/session.ts"]', { timeout: 15_000 });
    await page.click('[data-testid="ecs-picker-entry-src/auth/session.ts"]');
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '02-registro-ecs-selector-github.png'), fullPage: true });
    await page.click('[data-testid="btn-submit-ecs"]');
    await page.waitForSelector('[data-testid="ecs-success-notice"]', { timeout: 15_000 });
    await page.waitForSelector('[data-testid="row-ecs-SRC-SESS-02"]', { timeout: 15_000 });

    // 3. View ECS Detail comparing Registered (1.1.0) vs Authorized (1.0.0) vs Remote Commit SHA + RFCs -> Screenshot 3
    await page.click('[data-testid="btn-view-ecs-SRC-AUTH-01"]');
    await page.waitForSelector('[data-testid="ecs-detail-panel"]', { timeout: 15_000 });
    await page.waitForSelector('[data-testid="ecs-remote-commit-sha"]', { timeout: 15_000 });
    await page.locator('[data-testid="ecs-detail-panel"]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '03-ficha-ecs-versiones-commits.png'), fullPage: true });

    // 4. Open Libraries & Internal SCM Permissions Tab -> Screenshot 4
    await page.click('[data-testid="tab-ecs-governance"]');
    await page.waitForSelector('[data-testid="ecs-governance-panel"]', { timeout: 15_000 });
    await page.locator('[data-testid="ecs-governance-panel"]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '04-librerias-y-permisos-internos.png'), fullPage: true });

    // 5. Return to directory, edit SRC-SESS-02 binding to directory src/auth, reload browser, verify PostgreSQL persistence -> Screenshot 5
    await page.click('[data-testid="tab-ecs-directory"]');
    await page.waitForSelector('[data-testid="btn-edit-ecs-SRC-SESS-02"]', { timeout: 15_000 });
    await page.click('[data-testid="btn-edit-ecs-SRC-SESS-02"]');
    await page.waitForSelector('[data-testid="ecs-picker-entry-src/auth"]', { timeout: 15_000 });
    await page.click('[data-testid="ecs-picker-entry-src/auth"]');
    await page.click('[data-testid="btn-submit-ecs"]');
    await page.waitForSelector('[data-testid="ecs-success-notice"]', { timeout: 15_000 });

    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="row-ecs-SRC-SESS-02"]', { timeout: 15_000 });
    await page.click('[data-testid="btn-view-ecs-SRC-SESS-02"]');
    await page.waitForSelector('[data-testid="ecs-detail-filepath"]', { timeout: 15_000 });
    const persistedPath = (await page.textContent('[data-testid="ecs-detail-filepath"]'))?.trim();
    if (persistedPath !== 'src/auth') {
      throw new Error(`Expected persisted path src/auth after reload, got ${persistedPath}`);
    }
    await page.locator('[data-testid="ecs-detail-panel"]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '05-persistencia-recarga-edicion.png'), fullPage: true });

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          projectCode,
          persistedPath,
          horizontalOverflowAt1280: overflow1,
          screenshots: [
            'docs/evidence/mvp-h03/gcs-01-05/01-inventario-ecs-directorio.png',
            'docs/evidence/mvp-h03/gcs-01-05/02-registro-ecs-selector-github.png',
            'docs/evidence/mvp-h03/gcs-01-05/03-ficha-ecs-versiones-commits.png',
            'docs/evidence/mvp-h03/gcs-01-05/04-librerias-y-permisos-internos.png',
            'docs/evidence/mvp-h03/gcs-01-05/05-persistencia-recarga-edicion.png',
          ],
        },
        null,
        2,
      ),
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (browser) await browser.close().catch(() => undefined);
    if (viteProc && !viteProc.killed) viteProc.kill('SIGTERM');
    if (app) await app.close().catch(() => undefined);

    if (seeded) {
      await certDb.query('BEGIN');
      try {
        await certDb.query('DELETE FROM traceflow.change_request WHERE project_id = $1', [projectId]);
        await certDb.query('DELETE FROM traceflow.config_item_path_history WHERE project_id = $1', [projectId]);
        await certDb.query("UPDATE traceflow.github_integration SET validation_status='UNLINKED' WHERE project_id = $1", [projectId]);
        await certDb.query("UPDATE traceflow.organization_github_installation SET status='SUSPENDED' WHERE installation_id = $1", [installationId]);
        await certDb.query('UPDATE traceflow.user_session SET is_revoked=true WHERE user_id = ANY($1::uuid[])', [userIds]);
        await certDb.query("UPDATE traceflow.organization_member SET status='SUSPENDED' WHERE user_id = ANY($1::uuid[])", [userIds]);
        await certDb.query("UPDATE traceflow.app_user SET status='INACTIVE' WHERE id = ANY($1::uuid[])", [userIds]);
        await certDb.query("UPDATE traceflow.organization SET status='ARCHIVED' WHERE id = $1", [orgId]);
        await certDb.query('COMMIT');
      } catch (e) {
        await certDb.query('ROLLBACK');
        throw e;
      }
    }

    await certDb.query(`REVOKE ALL ON DATABASE ${quoteSqlIdentifier(CERT_DATABASE)} FROM ${quotedRole}`).catch(() => undefined);
    await certDb.query(`DROP OWNED BY ${quotedRole};`).catch(() => undefined);
    await certDb.query(`DROP ROLE IF EXISTS ${quotedRole};`).catch(() => undefined);
    await certDb.end().catch(() => undefined);
    await adminClient.query('SELECT pg_advisory_unlock($1, $2)', [CERT_LOCK[0], CERT_LOCK[1]]).catch(() => undefined);
    await adminClient.end().catch(() => undefined);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
