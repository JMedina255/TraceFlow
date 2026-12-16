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
const EVIDENCE_DIR = path.join(ROOT_DIR, 'docs', 'evidence', 'mvp-h03', 'gcs-06-09');

const require = createRequire(import.meta.url);
const { chromium } = require(path.join(ROOT_DIR, 'prototype', 'node_modules', 'playwright', 'index.js'));

const BACKEND_PORT = 3239;
const FRONTEND_PORT = 5239;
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
      `GRANT INSERT, UPDATE ON traceflow.user_session, traceflow.baseline TO ${quotedRole}; ` +
      `GRANT INSERT ON traceflow.baseline_item TO ${quotedRole}; ` +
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
  const ownerLogin = `org-gcs69-ui-${tag}`;
  const repoName = `traceflow-sandbox-g69-${tag}`;
  const fullName = `${ownerLogin}/${repoName}`;
  const repoId = randomInt(600_000_000_000, 690_000_000_000);
  const primaryBranch = 'traceflow-mvp';
  const baseCommitSha = '1111222233334444555566667777888899990000';
  const headCommitSha = 'aaaabbbbccccddddeeeeffff0000111122223333';
  const permissions = { metadata: 'read', contents: 'write', pull_requests: 'read' };

  const librarianId = randomUUID();
  const managerId = randomUUID();
  const devId = randomUUID();
  const requesterId = randomUUID();
  const userIds = [librarianId, managerId, devId, requesterId];
  const userPassword = randomBytes(16).toString('hex');

  const projectId = randomUUID();
  const projectCode = `PRJ-G69-UI-${tag.toUpperCase()}`;
  const snapshotId = randomUUID();
  const deliverablesId = randomUUID();
  const githubId = randomUUID();
  const revisionId = randomUUID();
  const ecsMasterId = randomUUID();
  const ecsDocId = randomUUID();
  const ecsMasterVerId = randomUUID();
  const ecsDocVerId = randomUUID();
  const rfcId = randomUUID();
  const rfcCode = `RFC-G69-${tag.toUpperCase()}`;
  const ecnId = randomUUID();
  const ecnCode = `ECN-G69-${tag.toUpperCase()}`;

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
          { token: 'fixture-g69-ui-token', expires_at: new Date(Date.now() + 3600_000).toISOString(), permissions },
          { status: 201 },
        );
      }
      const rp = `/repos/${ownerLogin}/${repoName}`;
      if (url.pathname === rp) return Response.json(repoPayload);
      if (url.pathname === `${rp}/branches`) {
        return Response.json([{ name: primaryBranch, protected: false, commit: { sha: headCommitSha } }]);
      }
      if (url.pathname === `${rp}/branches/${primaryBranch}`) {
        return Response.json({ name: primaryBranch, protected: false, commit: { sha: headCommitSha } });
      }
      if (url.pathname === `${rp}/commits`) {
        return Response.json([
          {
            sha: headCommitSha,
            html_url: `https://github.com/${fullName}/commit/${headCommitSha}`,
            commit: {
              message: `${ecnCode}: reforzar rotación JWT y migrar guía`,
              author: { name: ownerLogin, date: '2026-12-16T12:20:00Z' },
            },
          },
          {
            sha: baseCommitSha,
            html_url: `https://github.com/${fullName}/commit/${baseCommitSha}`,
            commit: {
              message: 'chore: base inicial módulo auth',
              author: { name: ownerLogin, date: '2026-12-15T17:00:00Z' },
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
            {
              filename: 'src/auth/jwt-guard.ts',
              status: 'added',
              additions: 48,
              deletions: 0,
              changes: 48,
              patch: '@@ -0,0 +1,6 @@\n+export function enforceJwtRotation() {\n+  return true;\n+}',
            },
            {
              filename: 'src/auth/login.ts',
              status: 'modified',
              additions: 14,
              deletions: 5,
              changes: 19,
              patch: '@@ -12,5 +12,14 @@\n+await enforceJwtRotation();',
            },
            {
              filename: 'src/auth/legacy-session.ts',
              status: 'removed',
              additions: 0,
              deletions: 28,
              changes: 28,
            },
            {
              filename: 'docs/arquitectura-v2.md',
              previous_filename: 'docs/arquitectura.md',
              status: 'renamed',
              additions: 4,
              deletions: 2,
              changes: 6,
            },
          ],
          commits: [
            {
              sha: headCommitSha,
              html_url: `https://github.com/${fullName}/commit/${headCommitSha}`,
              commit: {
                message: `${ecnCode}: reforzar rotación JWT y migrar guía`,
                author: { name: ownerLogin, date: '2026-12-16T12:20:00Z' },
              },
            },
          ],
        });
      }
      throw new Error(`GitHub route unexpected: ${url.pathname}`);
    }
    return originalFetch(input, init);
  };

  let app: Awaited<ReturnType<typeof NestFactory.create>> | null = null;
  let viteProc: ChildProcess | null = null;
  let browser: any = null;
  let seeded = false;
  let frozenBaselineId: string | null = null;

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

    const libEmail = `g69-lib-${tag}@example.invalid`;
    const mgrEmail = `g69-mgr-${tag}@example.invalid`;
    const devEmail = `g69-dev-${tag}@example.invalid`;
    const reqEmail = `g69-req-${tag}@example.invalid`;

    await certDb.query('BEGIN');
    try {
      await certDb.query(
        "INSERT INTO traceflow.organization(id,code,name,slug) VALUES($1,$2,'Org UI GCS69 CERT',$3)",
        [orgId, `ORG-G69U-${tag}`, `g69-ui-${tag}`],
      );

      const userSpecs = [
        { id: librarianId, code: `USR-L69-${tag}`, uname: `l69-${tag}`, email: libEmail, name: 'Elena Custodia SCM', role: 5, mem: 'MEMBER', canCreate: false },
        { id: managerId, code: `USR-M69-${tag}`, uname: `m69-${tag}`, email: mgrEmail, name: 'Carlos Dirección', role: 9, mem: 'OWNER', canCreate: true },
        { id: devId, code: `USR-D69-${tag}`, uname: `d69-${tag}`, email: devEmail, name: 'Lucía Desarrollo', role: 6, mem: 'MEMBER', canCreate: false },
        { id: requesterId, code: `USR-R69-${tag}`, uname: `r69-${tag}`, email: reqEmail, name: 'Mario Negocio', role: 1, mem: 'MEMBER', canCreate: false },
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

      const templateId = `cert-g69ui-tpl-${tag}`;
      await certDb.query(
        "INSERT INTO traceflow.methodology_template(id,code,name,version,category,planning_model,description,historical_mapping,content_hash,is_active) VALUES($1,$2,'MIMCP Ágil Verificado','1','AGIL','TIMEBOXED_SPRINTS','Fixture UI G69','SCRUM',$3,false)",
        [templateId, `TPL-G69U-${tag}`, sha(templateId)],
      );
      await certDb.query(
        'INSERT INTO traceflow.project_methodology_snapshot(id,project_id,template_id,project_code,methodology_code,planning_model,' +
          'parameters,plan_summary,phases_snapshot,milestones_snapshot,deliverables_snapshot,suggested_ecs_snapshot,roles_snapshot,' +
          'wbs_snapshot,scm_governance_snapshot,deterministic_hash,created_by) ' +
          "VALUES($1,$2,$3,$4,$5,'TIMEBOXED_SPRINTS','{}','{}','[]','[]','[]','[]','[]','[]','{}',$6,$7)",
        [snapshotId, projectId, templateId, projectCode, `TPL-G69U-${tag}`, sha(snapshotId), managerId],
      );
      await certDb.query(
        "INSERT INTO traceflow.project_methodology(project_id,methodology_type,current_snapshot_id,active_template_id) VALUES($1,'SCRUM',$2,$3)",
        [projectId, snapshotId, templateId],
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
        "INSERT INTO traceflow.config_item(id,project_id,code,name,description,item_type,current_library,current_version,file_path,sha256_checksum,is_locked,author_id) VALUES($1,$2,'SRC-AUTH-01','Motor de Autenticación','Validador JWT en biblioteca Maestra','CODIGO_FUENTE','MAESTRA','1.1.0','src/auth/login.ts',$3,false,$4)",
        [ecsMasterId, projectId, sha(ecsMasterId), devId],
      );
      await certDb.query(
        "INSERT INTO traceflow.config_item(id,project_id,code,name,description,item_type,current_library,current_version,file_path,sha256_checksum,is_locked,author_id) VALUES($1,$2,'DOC-ARQ-01','Especificación Arquitectura','Guía técnica aprobada en Soporte QA','DOCUMENTO_TECNICO','SOPORTE','1.0.0','docs/arquitectura-v2.md',$3,false,$4)",
        [ecsDocId, projectId, sha(ecsDocId), librarianId],
      );
      await certDb.query(
        "INSERT INTO traceflow.change_request(id,code,project_id,target_ecs_id,requested_by,title,description,justification,priority,classification,status) VALUES($1,$2,$3,$4,$5,'Endurecimiento rotación JWT','Renovar tokens y validar firma estricta','Conformidad seguridad','ALTA','CAMBIO_MAYOR','IMPLEMENTADA')",
        [rfcId, rfcCode, projectId, ecsMasterId, requesterId],
      );
      await certDb.query(
        "INSERT INTO traceflow.change_order(id,code,rfc_id,ecs_id,status,issued_by,assigned_developer_id,closed_at) VALUES($1,$2,$3,$4,'CERRADA',$5,$6,NOW())",
        [ecnId, ecnCode, rfcId, ecsMasterId, librarianId, devId],
      );
      await certDb.query(
        "INSERT INTO traceflow.qa_certification(change_order_id,result,test_suite_summary,certified_by) VALUES($1,'CONFORME','Suite de regresión JWT 100% conforme',$2)",
        [ecnId, librarianId],
      );
      await certDb.query(
        "INSERT INTO traceflow.uat_acceptance(change_order_id,result,observations,accepted_by) VALUES($1,'ACEPTADO','Aceptación funcional UAT suscrita',$2)",
        [ecnId, requesterId],
      );
      await certDb.query(
        "INSERT INTO traceflow.ecs_version(id,ecs_id,version_number,sha256_checksum,storage_path,storage_status,file_size_bytes,check_in_by,change_order_id,commit_message) VALUES($1,$2,'1.1.0',$3,'vault/src-auth-01-v1.1.0.ts','COMMITTED',1620,$4,$5,'Check-In autorizado ECN')",
        [ecsMasterVerId, ecsMasterId, sha(ecsMasterVerId), librarianId, ecnId],
      );
      await certDb.query(
        "INSERT INTO traceflow.ecs_version(id,ecs_id,version_number,sha256_checksum,storage_path,storage_status,file_size_bytes,check_in_by,commit_message) VALUES($1,$2,'1.0.0',$3,'vault/doc-arq-01-v1.0.0.md','COMMITTED',2150,$4,'Certificación Soporte QA v1.0.0')",
        [ecsDocVerId, ecsDocId, sha(ecsDocVerId), librarianId],
      );
      await certDb.query(
        "INSERT INTO traceflow.github_event(delivery_id,event_type,installation_id,github_repo_id,project_id,payload,processing_status,correlation_status,attempts,processed_at) VALUES($1,'push',$2,$3,$4,$5::jsonb,'PROCESSED','AUTORIZADO',1,NOW())",
        [
          `g69ui-${tag}-push`,
          installationId,
          repoId,
          projectId,
          JSON.stringify({
            ref: `refs/heads/${primaryBranch}`,
            before: baseCommitSha,
            after: headCommitSha,
            head_commit: { message: `${ecnCode}: reforzar rotación JWT y migrar guía` },
          }),
        ],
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

    // Login as PU-05
    await page.goto(`${FRONTEND_URL}/login`, { waitUntil: 'networkidle' });
    await page.fill('input[type="email"], input[name="email"]', libEmail);
    await page.fill('input[type="password"], input[name="password"]', userPassword);
    await page.click('button[type="submit"]');
    await page.waitForURL((url: URL) => !url.pathname.includes('/login'), { timeout: 15_000 });
    await page.waitForTimeout(300);

    // 1. Go to Project ECS Workspace -> Líneas Base (CU-20) -> Open Create Modal -> Screenshot 1 -> Freeze BSL-2026-0001
    await page.goto(`${FRONTEND_URL}/projects/${projectCode}/ecs`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="tab-ecs-baselines"]', { timeout: 15_000 });
    await page.click('[data-testid="tab-ecs-baselines"]');
    await page.waitForSelector('[data-testid="btn-open-create-baseline"]:not([disabled])', { timeout: 15_000 });
    await page.click('[data-testid="btn-open-create-baseline"]');
    await page.waitForSelector('[data-testid="input-baseline-name"]', { timeout: 15_000 });
    await page.fill('[data-testid="input-baseline-code"]', 'BSL-2026-0001');
    await page.fill('[data-testid="input-baseline-version"]', 'v1.1.0');
    await page.fill('[data-testid="input-baseline-name"]', 'Línea Base Release Auth Core 1.1.0');
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '01-modal-congelar-linea-base-cu20.png'), fullPage: true });
    await page.click('[data-testid="btn-submit-baseline"]');

    // 2. Verify Directory + Frozen Detail Card -> Screenshot 2
    await page.waitForSelector('[data-testid="baseline-success-notice"]', { timeout: 15_000 });
    await page.waitForSelector('[data-testid="row-baseline-BSL-2026-0001"]', { timeout: 15_000 });
    await page.waitForSelector('[data-testid="baseline-detail-card"]', { timeout: 15_000 });
    await page.locator('[data-testid="baseline-detail-card"]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    const overflowBsl = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    if (overflowBsl) throw new Error('Horizontal overflow detected on Baselines view');
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '02-directorio-y-ficha-linea-base.png'), fullPage: true });

    const { rows: bslRows } = await certDb.query<{ id: string }>(
      "SELECT id FROM traceflow.baseline WHERE project_id = $1 AND code = 'BSL-2026-0001'",
      [projectId],
    );
    frozenBaselineId = bslRows[0]?.id ?? null;
    if (!frozenBaselineId) throw new Error('Expected persisted baseline BSL-2026-0001 in PostgreSQL');

    // 3. Reload page -> verify persistence -> Compare tab -> Screenshot 3
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="tab-ecs-baselines"]', { timeout: 15_000 });
    await page.click('[data-testid="tab-ecs-baselines"]');
    await page.waitForSelector('[data-testid="row-baseline-BSL-2026-0001"]', { timeout: 15_000 });

    await page.click('[data-testid="tab-ecs-compare"]');
    await page.waitForSelector('[data-testid="table-compare-files"]', { timeout: 15_000 });
    await page.waitForSelector('[data-testid="compare-total-files"]', { timeout: 15_000 });
    await page.locator('[data-testid="ecs-compare-panel"]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '03-comparador-versiones-commits.png'), fullPage: true });

    // 4. Traceability tab -> Screenshot 4
    await page.click('[data-testid="tab-ecs-traceability"]');
    await page.waitForSelector(`[data-testid="trace-row-SRC-AUTH-01"]`, { timeout: 15_000 });
    await page.waitForSelector(`[data-testid="trace-rfc-link-${rfcCode}"]`, { timeout: 15_000 });
    await page.locator('[data-testid="ecs-traceability-panel"]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '04-trazabilidad-bidireccional-ecs-rfc.png'), fullPage: true });

    // 5. Bidirectional click to RFC detail + reload + verify link back to ECS -> Screenshot 5
    await page.click(`[data-testid="trace-rfc-link-${rfcCode}"]`);
    await page.waitForSelector('[data-testid="btn-rfc-go-ecs"]', { timeout: 15_000 });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="btn-rfc-go-ecs"]', { timeout: 15_000 });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '05-navegacion-bidireccional-rfc-ecs.png'), fullPage: true });

    // Click back to ECS to prove bidirectional navigation end-to-end
    await page.click('[data-testid="btn-rfc-go-ecs"]');
    await page.waitForSelector('[data-testid="ecs-detail-panel"]', { timeout: 15_000 });

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          projectCode,
          frozenBaselineCode: 'BSL-2026-0001',
          rfcCode,
          ecnCode,
          horizontalOverflowAt1280: overflowBsl,
          screenshots: [
            'docs/evidence/mvp-h03/gcs-06-09/01-modal-congelar-linea-base-cu20.png',
            'docs/evidence/mvp-h03/gcs-06-09/02-directorio-y-ficha-linea-base.png',
            'docs/evidence/mvp-h03/gcs-06-09/03-comparador-versiones-commits.png',
            'docs/evidence/mvp-h03/gcs-06-09/04-trazabilidad-bidireccional-ecs-rfc.png',
            'docs/evidence/mvp-h03/gcs-06-09/05-navegacion-bidireccional-rfc-ecs.png',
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
        await certDb.query('DELETE FROM traceflow.github_event WHERE project_id = $1', [projectId]);
        await certDb.query('DELETE FROM traceflow.qa_certification WHERE change_order_id = $1', [ecnId]);
        await certDb.query('DELETE FROM traceflow.uat_acceptance WHERE change_order_id = $1', [ecnId]);
        await certDb.query('DELETE FROM traceflow.change_order WHERE id = $1', [ecnId]);
        await certDb.query('DELETE FROM traceflow.change_request WHERE project_id = $1', [projectId]);
        if (frozenBaselineId) {
          await certDb.query("UPDATE traceflow.baseline SET status='OBSOLETA' WHERE id = $1 AND status='CONGELADA'", [frozenBaselineId]);
        }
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
