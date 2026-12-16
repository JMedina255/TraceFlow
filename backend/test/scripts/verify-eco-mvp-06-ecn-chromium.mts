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
const EVIDENCE_DIR = path.join(ROOT_DIR, 'docs', 'evidence', 'mvp-h04', 'rfc-04-07');

const require = createRequire(import.meta.url);
const { chromium } = require(path.join(ROOT_DIR, 'prototype', 'node_modules', 'playwright', 'index.js'));

const BACKEND_PORT = 3259;
const FRONTEND_PORT = 5259;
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

async function openSessionAs(browser: any, email: string, password: string) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await context.newPage();
  await page.goto(`${FRONTEND_URL}/login`, { waitUntil: 'networkidle' });
  await page.waitForSelector('input[type="email"], input[name="email"]', { timeout: 15_000 });
  await page.fill('input[type="email"], input[name="email"]', email);
  await page.fill('input[type="password"], input[name="password"]', password);
  const [loginRes] = await Promise.all([
    page.waitForResponse((res: any) => res.url().includes('/api/v1/auth/login') && res.request().method() === 'POST', { timeout: 15_000 }),
    page.click('button[type="submit"]'),
  ]);
  if (!loginRes.ok()) {
    throw new Error(`Login UI failed for ${email}: HTTP ${loginRes.status()}`);
  }
  await page.waitForURL((url: URL) => !url.pathname.includes('/login'), { timeout: 15_000 });
  await page.waitForTimeout(300);
  return { context, page };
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
      `GRANT INSERT, UPDATE ON traceflow.user_session, traceflow.change_request, traceflow.change_order, traceflow.sync_lock, traceflow.config_item, traceflow.qa_certification, traceflow.uat_acceptance, traceflow.baseline TO ${quotedRole}; ` +
      `GRANT INSERT ON traceflow.ecs_version, traceflow.baseline_item TO ${quotedRole}; ` +
      `GRANT EXECUTE ON FUNCTION traceflow.append_audit_log TO ${quotedRole};`,
  );

  const dbUrl = `postgresql://${appRole}:${appRolePassword}@${CERT_HOST}:${CERT_PORT}/${CERT_DATABASE}`;
  const rsa = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });

  const orgId = randomUUID();
  const installationId = randomInt(400_000_000_000, 490_000_000_000);
  const accountId = randomInt(500_000_000_000, 590_000_000_000);
  const ownerLogin = `org-r47-ui-${tag}`;
  const repoName = `traceflow-r47-ui-${tag}`;
  const fullName = `${ownerLogin}/${repoName}`;
  const repoId = randomInt(600_000_000_000, 690_000_000_000);
  const primaryBranch = 'traceflow-mvp';
  const authCommitSha = '1111aaaa2222bbbb3333cccc4444dddd5555eeee';
  const oobCommitSha = '9999000088887777666655554444333322221111';

  const requesterId = randomUUID();
  const gestorId = randomUUID();
  const librarianId = randomUUID();
  const devId = randomUUID();
  const qaId = randomUUID();
  const managerId = randomUUID();
  const userIds = [requesterId, gestorId, librarianId, devId, qaId, managerId];
  const userPassword = randomBytes(16).toString('hex');

  const emails = {
    requester: `r47-req-${tag}@example.invalid`,
    gestor: `r47-ges-${tag}@example.invalid`,
    librarian: `r47-lib-${tag}@example.invalid`,
    dev: `r47-dev-${tag}@example.invalid`,
    qa: `r47-qa-${tag}@example.invalid`,
    manager: `r47-pm-${tag}@example.invalid`,
  };

  const projectId = randomUUID();
  const projectCode = `PRJ-R47-UI-${tag.toUpperCase()}`;
  const snapshotId = randomUUID();
  const deliverablesId = randomUUID();
  const githubId = randomUUID();
  const revisionId = randomUUID();
  const ecsId = randomUUID();
  const rfcId = randomUUID();
  const rfcCode = `RFC-R47U-${tag.toUpperCase()}`;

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
    GITHUB_WEBHOOK_SECRET: randomBytes(32).toString('hex'),
  });

  globalThis.fetch = async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const urlStr = String(input);
    if (urlStr.startsWith('https://api.github.com')) {
      const url = new URL(urlStr);
      const method = init?.method ?? 'GET';
      if (method === 'POST' && url.pathname === `/app/installations/${installationId}/access_tokens`) {
        return Response.json(
          { token: 'fixture-r47-ui-token', expires_at: new Date(Date.now() + 3600_000).toISOString(), permissions: { metadata: 'read', contents: 'write' } },
          { status: 201 },
        );
      }
      if (method === 'GET' && url.pathname === `/repos/${ownerLogin}/${repoName}/commits`) {
        return Response.json([
          {
            sha: authCommitSha,
            html_url: `https://github.com/${fullName}/commit/${authCommitSha}`,
            commit: { message: `${rfcCode} ECN-2026: refactor validador JWT`, author: { name: ownerLogin, date: '2026-12-16T14:00:00Z' } },
          },
        ]);
      }
      return Response.json({});
    }
    return originalFetch(input, init);
  };

  let app: any;
  let viteProc: ChildProcess | null = null;
  let browser: any;
  let seeded = false;

  try {
    app = await NestFactory.create(AppModule, { logger: ['error'], abortOnError: false });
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

    await certDb.query('BEGIN');
    try {
      await certDb.query("INSERT INTO traceflow.organization(id,code,name,slug) VALUES($1,$2,'Org RFC47 UI CERT',$3)", [
        orgId,
        `ORG-R47U-${tag}`,
        `org-r47u-${tag}`,
      ]);

      const people = [
        { id: requesterId, role: 1, mem: 'MEMBER', canCreate: false, name: 'Lucía Solicitante', mail: emails.requester, code: `USR-RQ4-${tag}`, user: `rq4_${tag}` },
        { id: gestorId, role: 2, mem: 'MEMBER', canCreate: false, name: 'Marco Gestor', mail: emails.gestor, code: `USR-GS4-${tag}`, user: `gs4_${tag}` },
        { id: librarianId, role: 5, mem: 'MEMBER', canCreate: false, name: 'Elena Bibliotecaria', mail: emails.librarian, code: `USR-LB4-${tag}`, user: `lb4_${tag}` },
        { id: devId, role: 6, mem: 'MEMBER', canCreate: false, name: 'Gabriel Desarrollador', mail: emails.dev, code: `USR-DV4-${tag}`, user: `dv4_${tag}` },
        { id: qaId, role: 7, mem: 'MEMBER', canCreate: false, name: 'Valeria QA', mail: emails.qa, code: `USR-QA4-${tag}`, user: `qa4_${tag}` },
        { id: managerId, role: 9, mem: 'OWNER', canCreate: true, name: 'Carlos Jefe', mail: emails.manager, code: `USR-PM4-${tag}`, user: `pm4_${tag}` },
      ];

      for (const p of people) {
        await certDb.query(
          'INSERT INTO traceflow.app_user(id,code,username,email,password_hash,full_name,can_create_projects) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [p.id, p.code, p.user, p.mail, passHash, p.name, p.canCreate],
        );
        await certDb.query('INSERT INTO traceflow.user_role_assignment(user_id,role_id,is_primary) VALUES($1,$2,true)', [p.id, p.role]);
        await certDb.query('INSERT INTO traceflow.organization_member(organization_id,user_id,role_in_org) VALUES($1,$2,$3)', [orgId, p.id, p.mem]);
      }

      await certDb.query(
        "INSERT INTO traceflow.organization_github_installation(organization_id,installation_id,account_login,account_type,target_id,permissions,installed_by) VALUES($1,$2,$3,'User',$4,$5,$6)",
        [orgId, installationId, ownerLogin, accountId, JSON.stringify({ metadata: 'read', contents: 'write' }), managerId],
      );

      await certDb.query(
        "INSERT INTO traceflow.project(id,code,project_key,name,client_name,organization_id,status,created_by,manager_id,librarian_id) VALUES($1,$2,$2,$3,'TraceFlow CERT',$4,'ACTIVO',$5,$6,$7)",
        [projectId, projectCode, `Suite ECN UI ${projectCode}`, orgId, managerId, gestorId, librarianId],
      );

      await certDb.query(
        'INSERT INTO traceflow.user_project_assignment(user_id,project_id) VALUES($1,$2),($3,$2),($4,$2),($5,$2),($6,$2),($7,$2) ON CONFLICT DO NOTHING',
        [requesterId, projectId, gestorId, librarianId, devId, qaId, managerId],
      );

      await certDb.query(
        'INSERT INTO traceflow.project_setup(project_id,wizard_step,wizard_completed,identity_completed,team_completed,methodology_completed,github_completed,validation_completed,draft_payload,last_saved_by) VALUES($1,5,true,true,true,true,true,true,$2::jsonb,$3)',
        [projectId, JSON.stringify({ da04: { da04Confirmed: true, confirmedAt: new Date().toISOString() } }), managerId],
      );

      const templateId = `cert-r47u-tpl-${tag}`;
      await certDb.query(
        "INSERT INTO traceflow.methodology_template(id,code,name,version,category,planning_model,description,historical_mapping,content_hash,is_active) VALUES($1,$2,'MIMCP R47 UI','1','HIBRIDA','HYBRID_GATES','Fixture R47 UI','SCRUM',$3,false)",
        [templateId, `TPL-R47U-${tag}`, sha(templateId)],
      );
      await certDb.query(
        'INSERT INTO traceflow.project_methodology_snapshot(id,project_id,template_id,project_code,methodology_code,planning_model,' +
          'parameters,plan_summary,phases_snapshot,milestones_snapshot,deliverables_snapshot,suggested_ecs_snapshot,roles_snapshot,' +
          'wbs_snapshot,scm_governance_snapshot,deterministic_hash,created_by) ' +
          "VALUES($1,$2,$3,$4,$5,'HYBRID_GATES','{}','{}','[]','[]','[]','[]','[]','[]','{}',$6,$7)",
        [snapshotId, projectId, templateId, projectCode, `TPL-R47U-${tag}`, sha(snapshotId), managerId],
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
        "INSERT INTO traceflow.config_item(id,project_id,code,name,description,item_type,current_library,current_version,file_path,sha256_checksum,is_locked,author_id) VALUES($1,$2,'SRC-JWT-01','Validador JWT Producción','Servicio de verificación criptográfica','CODIGO_FUENTE','MAESTRA','1.0.0','src/auth/jwt.ts',$3,false,$4)",
        [ecsId, projectId, sha(ecsId), devId],
      );

      await certDb.query(
        "INSERT INTO traceflow.change_request(id,code,project_id,target_ecs_id,requested_by,title,description,justification,priority,classification,status) VALUES($1,$2,$3,$4,$5,'Endurecimiento rotación JWT ECN','Reforzar rotación automática y revocación de tokens JWT','Cierre integral Fase IV','ALTA','CAMBIO_MAYOR','AUTORIZADA')",
        [rfcId, rfcCode, projectId, ecsId, requesterId],
      );

      await certDb.query(
        "INSERT INTO traceflow.github_event(delivery_id,event_type,installation_id,github_repo_id,project_id,payload,processing_status,correlation_status,attempts,processed_at) VALUES($1,'push',$2,$3,$4,$5::jsonb,'PROCESSED','AUTORIZADO',1,NOW()),($6,'push',$2,$3,$4,$7::jsonb,'PROCESSED','OUT_OF_BAND',1,NOW())",
        [
          `r47u-${tag}-auth`,
          installationId,
          repoId,
          projectId,
          JSON.stringify({
            ref: `refs/heads/${primaryBranch}`,
            before: '0000',
            after: authCommitSha,
            head_commit: { message: `${rfcCode}: refactor validador JWT`, url: `https://github.com/${fullName}/commit/${authCommitSha}` },
          }),
          `r47u-${tag}-oob`,
          JSON.stringify({
            ref: `refs/heads/${primaryBranch}`,
            before: authCommitSha,
            after: oobCommitSha,
            head_commit: { message: 'commit manual sin autorización ECN' },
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
    let activeCtx: any = null;
    const switchSession = async (mail: string) => {
      if (activeCtx) await activeCtx.close().catch(() => undefined);
      const sess = await openSessionAs(browser, mail, userPassword);
      activeCtx = sess.context;
      return sess.page;
    };

    // 1. PU-02 issues ECN from /ecns -> captures Bandeja ECN -> Screenshot 1
    let page = await switchSession(emails.gestor);
    await page.goto(`${FRONTEND_URL}/ecns`, { waitUntil: 'networkidle' });
    await page.waitForSelector(`[data-testid="btn-open-issue-ecn-${rfcCode}"]`, { timeout: 15_000 });
    await page.click(`[data-testid="btn-open-issue-ecn-${rfcCode}"]`);
    await page.waitForSelector('[data-testid="btn-confirm-issue-ecn"]', { timeout: 15_000 });
    await page.selectOption('[data-testid="select-ecn-developer"]', devId);
    const [issueRes] = await Promise.all([
      page.waitForResponse((res: any) => res.url().endsWith('/api/v1/ecns') && res.request().method() === 'POST', { timeout: 15_000 }),
      page.click('[data-testid="btn-confirm-issue-ecn"]'),
    ]);
    if (!issueRes.ok()) throw new Error(`Issue ECN failed: HTTP ${issueRes.status()}`);
    const issuedBody = await issueRes.json();
    const ecnId = issuedBody.data.id as string;
    const ecnCode = issuedBody.data.code as string;
    await page.waitForSelector(`[data-testid="ecn-detail-view"]`, { timeout: 15_000 });
    await page.goto(`${FRONTEND_URL}/ecns`, { waitUntil: 'networkidle' });
    await page.waitForSelector(`[data-testid="row-ecn-${ecnCode}"]`, { timeout: 15_000 });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '01-bandeja-y-emision-ecn-cu08.png'), fullPage: true });

    // 2. PU-05 checks out from /scm/operations -> /ecns/:ecnId (Check-Out + Lock RN-06)
    page = await switchSession(emails.librarian);
    await page.goto(`${FRONTEND_URL}/scm/operations`, { waitUntil: 'networkidle' });
    await page.waitForSelector(`[data-testid="btn-open-ecn-${ecnCode}"]`, { timeout: 15_000 });
    await page.click(`[data-testid="btn-open-ecn-${ecnCode}"]`);
    await page.waitForSelector('[data-testid="btn-ecn-checkout"]', { timeout: 15_000 });
    await page.click('[data-testid="btn-ecn-checkout"]');
    await page.waitForSelector('text=BLOQUEO ACTIVO', { timeout: 15_000 });

    // 3. PU-06 inspects GitHub Evidence + Submits Implementation (Screenshot 2)
    page = await switchSession(emails.dev);
    await page.goto(`${FRONTEND_URL}/ecns/${ecnId}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="panel-github-evidence"]', { timeout: 15_000 });
    await page.waitForSelector('text=OUT_OF_BAND', { timeout: 15_000 });
    await page.fill('[data-testid="input-impl-summary"]', 'Refactorización de rotación JWT y pruebas unitarias locales 100% conformes.');
    await page.fill('[data-testid="input-impl-commit"]', authCommitSha);
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '02-implementacion-y-evidencias-github.png'), fullPage: true });
    await page.click('[data-testid="btn-ecn-submit-impl"]');
    await page.waitForSelector('text=SOPORTE • v1.0.0', { timeout: 15_000 });

    // Incompatible role check: PU-06 cannot access /qa/validation/:rfcId
    await page.goto(`${FRONTEND_URL}/qa/validation/${rfcId}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('text=No tienes permisos para acceder a esta sección', { timeout: 15_000 });

    // 4. PU-07 runs QA on dedicated route /qa/validation/:rfcId (Screenshot 3)
    page = await switchSession(emails.qa);
    await page.goto(`${FRONTEND_URL}/qa/validation/${rfcId}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="panel-qa"]', { timeout: 15_000 });
    await page.fill('[data-testid="input-qa-summary"]', 'Suite de integración y seguridad JWT aprobada 100% en Biblioteca de Soporte.');
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '03-panel-qa-cu17.png'), fullPage: true });
    await page.click('[data-testid="btn-ecn-submit-qa"]');
    await page.waitForSelector('text=RFC: EN_ACEPTACION', { timeout: 15_000 });

    // 5. PU-01 signs UAT on dedicated route /rfcs/:rfcId/uat (Screenshot 4)
    page = await switchSession(emails.requester);
    await page.goto(`${FRONTEND_URL}/rfcs/${rfcId}/uat`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="panel-uat"]', { timeout: 15_000 });
    await page.fill('[data-testid="input-uat-obs"]', 'Validación funcional de rotación JWT conforme en ambiente UAT.');
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '04-panel-uat-cu29.png'), fullPage: true });
    await page.click('[data-testid="btn-ecn-submit-uat"]');
    await page.waitForSelector('text=UAT: ACEPTADO', { timeout: 15_000 });

    // 6. PU-05 executes Check-In to MAESTRA -> Closes IMPLEMENTADA -> Reload -> Screenshot 5
    page = await switchSession(emails.librarian);
    await page.goto(`${FRONTEND_URL}/ecns/${ecnId}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="btn-ecn-checkin"]', { timeout: 15_000 });
    await page.fill('[data-testid="input-checkin-version"]', '1.1.0');
    await page.click('[data-testid="btn-ecn-checkin"]');
    await page.waitForSelector('[data-testid="panel-ecn-closure"]', { timeout: 15_000 });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="panel-ecn-closure"]', { timeout: 15_000 });
    await page.waitForSelector('text=MAESTRA • v1.1.0', { timeout: 15_000 });
    const horizontalOverflowAt1280 = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    if (horizontalOverflowAt1280) throw new Error('Horizontal overflow detected at 1280px on EcnDetailView closure');
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '05-checkin-maestra-y-cierre-implementada.png'), fullPage: true });

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          projectCode,
          rfcCode,
          ecnCode,
          horizontalOverflowAt1280,
          screenshots: [
            'docs/evidence/mvp-h04/rfc-04-07/01-bandeja-y-emision-ecn-cu08.png',
            'docs/evidence/mvp-h04/rfc-04-07/02-implementacion-y-evidencias-github.png',
            'docs/evidence/mvp-h04/rfc-04-07/03-panel-qa-cu17.png',
            'docs/evidence/mvp-h04/rfc-04-07/04-panel-uat-cu29.png',
            'docs/evidence/mvp-h04/rfc-04-07/05-checkin-maestra-y-cierre-implementada.png',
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
