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
const EVIDENCE_DIR = path.join(ROOT_DIR, 'docs', 'evidence', 'mvp-h04', 'rfc-01-03');

const require = createRequire(import.meta.url);
const { chromium } = require(path.join(ROOT_DIR, 'prototype', 'node_modules', 'playwright', 'index.js'));

const BACKEND_PORT = 3249;
const FRONTEND_PORT = 5249;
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
  const events: string[] = [];
  page.on('pageerror', (err: Error) => events.push(`pageerror:${err.message}`));
  page.on('request', (req: any) => {
    if (req.url().includes('auth')) events.push(`req:${req.method()}:${req.url()}`);
  });
  page.on('requestfailed', (req: any) => {
    events.push(`reqfail:${req.url()}:${req.failure()?.errorText || 'unknown'}`);
  });
  await page.goto(`${FRONTEND_URL}/login`, { waitUntil: 'networkidle' });
  await page.waitForSelector('input[type="email"], input[name="email"]', { timeout: 15_000 });
  await page.fill('input[type="email"], input[name="email"]', email);
  await page.fill('input[type="password"], input[name="password"]', password);
  const [loginRes] = await Promise.all([
    page.waitForResponse((res: any) => res.url().includes('/api/v1/auth/login') && res.request().method() === 'POST', { timeout: 10_000 }),
    page.click('button[type="submit"]'),
  ]).catch((err) => {
    throw new Error(`Login click failed at ${page.url()} (${email}): ${err.message}; events=${JSON.stringify(events)}`);
  });
  if (!loginRes.ok()) {
    throw new Error(`Login UI failed for ${email}: HTTP ${loginRes.status()} ${await loginRes.text()}`);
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
      `GRANT INSERT, UPDATE ON traceflow.user_session, traceflow.change_request, traceflow.impact_assessment TO ${quotedRole}; ` +
      `GRANT INSERT ON traceflow.change_authorization, traceflow.ccb_resolution, traceflow.ccb_vote TO ${quotedRole}; ` +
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
  const ownerLogin = `org-rfc-ui-${tag}`;
  const repoName = `traceflow-rfc-ui-${tag}`;
  const fullName = `${ownerLogin}/${repoName}`;
  const repoId = randomInt(600_000_000_000, 690_000_000_000);
  const primaryBranch = 'traceflow-mvp';

  const requesterId = randomUUID();
  const gestorId = randomUUID();
  const architectId = randomUUID();
  const ccb1Id = randomUUID();
  const ccb2Id = randomUUID();
  const managerId = randomUUID();
  const userIds = [requesterId, gestorId, architectId, ccb1Id, ccb2Id, managerId];
  const userPassword = randomBytes(16).toString('hex');

  const emails = {
    requester: `rfc-req-${tag}@example.invalid`,
    gestor: `rfc-ges-${tag}@example.invalid`,
    architect: `rfc-arq-${tag}@example.invalid`,
    ccb1: `rfc-ccb1-${tag}@example.invalid`,
    ccb2: `rfc-ccb2-${tag}@example.invalid`,
    manager: `rfc-pm-${tag}@example.invalid`,
  };

  const projectId = randomUUID();
  const projectCode = `PRJ-RFC-UI-${tag.toUpperCase()}`;
  const snapshotId = randomUUID();
  const deliverablesId = randomUUID();
  const githubId = randomUUID();
  const revisionId = randomUUID();
  const ecsAuthId = randomUUID();
  const ecsDocId = randomUUID();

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
          { token: 'fixture-rfc-ui-token', expires_at: new Date(Date.now() + 3600_000).toISOString(), permissions: { metadata: 'read', contents: 'write' } },
          { status: 201 },
        );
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
    app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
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
      await certDb.query("INSERT INTO traceflow.organization(id,code,name,slug) VALUES($1,$2,'Org RFC UI CERT',$3)", [
        orgId,
        `ORG-RFC-UI-${tag}`,
        `org-rfc-ui-${tag}`,
      ]);

      const people = [
        { id: requesterId, role: 1, mem: 'MEMBER', canCreate: false, name: 'Lucía Solicitante', mail: emails.requester, code: `USR-RQ-${tag}`, user: `req_${tag}` },
        { id: gestorId, role: 2, mem: 'MEMBER', canCreate: false, name: 'Marco Gestor SCM', mail: emails.gestor, code: `USR-GS-${tag}`, user: `ges_${tag}` },
        { id: architectId, role: 3, mem: 'MEMBER', canCreate: false, name: 'Elena Arquitecta', mail: emails.architect, code: `USR-AR-${tag}`, user: `arq_${tag}` },
        { id: ccb1Id, role: 4, mem: 'MEMBER', canCreate: false, name: 'Sofía CCB Norte', mail: emails.ccb1, code: `USR-C1-${tag}`, user: `c1_${tag}` },
        { id: ccb2Id, role: 4, mem: 'MEMBER', canCreate: false, name: 'Diego CCB Sur', mail: emails.ccb2, code: `USR-C2-${tag}`, user: `c2_${tag}` },
        { id: managerId, role: 9, mem: 'OWNER', canCreate: true, name: 'Carlos Jefe Proyecto', mail: emails.manager, code: `USR-PM-${tag}`, user: `pm_${tag}` },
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
        "INSERT INTO traceflow.project(id,code,project_key,name,client_name,organization_id,status,created_by,manager_id,architect_id) VALUES($1,$2,$2,$3,'TraceFlow CERT',$4,'ACTIVO',$5,$6,$7)",
        [projectId, projectCode, `Plataforma RFC UI ${projectCode}`, orgId, managerId, gestorId, architectId],
      );

      await certDb.query(
        'INSERT INTO traceflow.user_project_assignment(user_id,project_id) VALUES($1,$2),($3,$2),($4,$2),($5,$2),($6,$2),($7,$2) ON CONFLICT DO NOTHING',
        [requesterId, projectId, gestorId, architectId, ccb1Id, ccb2Id, managerId],
      );

      await certDb.query(
        'INSERT INTO traceflow.project_setup(project_id,wizard_step,wizard_completed,identity_completed,team_completed,methodology_completed,github_completed,validation_completed,draft_payload,last_saved_by) VALUES($1,5,true,true,true,true,true,true,$2::jsonb,$3)',
        [projectId, JSON.stringify({ da04: { da04Confirmed: true, confirmedAt: new Date().toISOString() } }), managerId],
      );

      const templateId = `cert-rfc-ui-tpl-${tag}`;
      await certDb.query(
        "INSERT INTO traceflow.methodology_template(id,code,name,version,category,planning_model,description,historical_mapping,content_hash,is_active) VALUES($1,$2,'MIMCP RFC UI','1','HIBRIDA','HYBRID_GATES','Fixture RFC UI','SCRUM',$3,false)",
        [templateId, `TPL-RUI-${tag}`, sha(templateId)],
      );
      await certDb.query(
        'INSERT INTO traceflow.project_methodology_snapshot(id,project_id,template_id,project_code,methodology_code,planning_model,' +
          'parameters,plan_summary,phases_snapshot,milestones_snapshot,deliverables_snapshot,suggested_ecs_snapshot,roles_snapshot,' +
          'wbs_snapshot,scm_governance_snapshot,deterministic_hash,created_by) ' +
          "VALUES($1,$2,$3,$4,$5,'HYBRID_GATES','{}','{}','[]','[]','[]','[]','[]','[]','{}',$6,$7)",
        [snapshotId, projectId, templateId, projectCode, `TPL-RUI-${tag}`, sha(snapshotId), managerId],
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
        "INSERT INTO traceflow.config_item(id,project_id,code,name,description,item_type,current_library,current_version,file_path,sha256_checksum,is_locked,author_id) VALUES($1,$2,'SRC-AUTH-01','Validador de Sesión JWT','Componente de autenticación','CODIGO_FUENTE','MAESTRA','1.1.0','src/auth/jwt.ts',$3,false,$4)",
        [ecsAuthId, projectId, sha(ecsAuthId), architectId],
      );
      await certDb.query(
        "INSERT INTO traceflow.config_item(id,project_id,code,name,description,item_type,current_library,current_version,file_path,sha256_checksum,is_locked,author_id) VALUES($1,$2,'DOC-ARQ-02','Arquitectura OAuth2','Especificación técnica del gateway','DOCUMENTO_TECNICO','SOPORTE','1.0.0','docs/oauth2.md',$3,false,$4)",
        [ecsDocId, projectId, sha(ecsDocId), architectId],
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

    // 1. PU-01 creates Minor RFC + Major RFC via UI (/rfcs/new)
    let page = await switchSession(emails.requester);

    const createRfcViaUi = async (title: string, desc: string, just: string): Promise<string> => {
      await page.goto(`${FRONTEND_URL}/rfcs/new`, { waitUntil: 'networkidle' });
      await page.waitForSelector(`[data-testid="rfc-project-card-${projectCode}"]`, { timeout: 15_000 });
      await page.click(`[data-testid="rfc-project-card-${projectCode}"]`);
      await page.fill('#rfc-title', title);
      await page.click('button:has-text("Siguiente Paso")');
      await page.waitForSelector('#rfc-description', { timeout: 15_000 });
      await page.fill('#rfc-description', desc);
      await page.fill('#rfc-justification', just);
      await page.click('button:has-text("Siguiente Paso")');
      await page.waitForSelector('text=SRC-AUTH-01', { timeout: 15_000 });
      await page.click('text=SRC-AUTH-01');
      await page.click('button:has-text("Siguiente Paso")');
      await page.waitForSelector('input[type="checkbox"]', { timeout: 15_000 });
      await page.check('input[type="checkbox"]');
      const [createRes] = await Promise.all([
        page.waitForResponse((res: any) => res.url().endsWith('/api/v1/rfcs') && res.request().method() === 'POST', { timeout: 15_000 }),
        page.click('button:has-text("Enviar Solicitud de Cambio")'),
      ]);
      if (!createRes.ok()) {
        throw new Error(`Create RFC failed: HTTP ${createRes.status()} ${await createRes.text()}`);
      }
      const body = await createRes.json();
      await page.waitForSelector('text=¡Solicitud de Cambio Registrada Exitosamente!', { timeout: 15_000 });
      return body.data.id;
    };

    const minorRfcId = await createRfcViaUi(
      `Ajuste tolerancia token ${tag}`,
      'Ampliar ventana de expiración de token de auditoría a 20 minutos en backend.',
      'Evitar expiración prematura durante validación de expedientes largos.',
    );
    const majorRfcId = await createRfcViaUi(
      `Migración OAuth2 federada ${tag}`,
      'Incorporar proveedor federado corporativo OAuth2 sobre el gateway de autenticación.',
      'Cumplir el estándar corporativo de identidad única y trazabilidad.',
    );

    // 2. PU-02 observes Minor RFC -> EN_SUBSANACION
    page = await switchSession(emails.gestor);
    await page.goto(`${FRONTEND_URL}/rfcs/${minorRfcId}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('button:has-text("Opción B: Observar RFC")', { timeout: 15_000 });
    await page.click('button:has-text("Opción B: Observar RFC")');
    await page.fill('#observeNotesInput', 'Precisar ventana en minutos y justificar riesgo sobre sesiones.');
    await page.click('[data-testid="btn-rfc-observe"]');
    await page.waitForSelector('text=EN_SUBSANACION', { timeout: 15_000 });

    // 3. PU-01 opens Subsanación (/edit) -> Screenshot 1 -> Resubmit -> REGISTRADA
    page = await switchSession(emails.requester);
    await page.goto(`${FRONTEND_URL}/rfcs/${minorRfcId}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="btn-go-subsanacion"]', { timeout: 15_000 });
    await page.click('[data-testid="btn-go-subsanacion"]');
    await page.waitForSelector('[data-testid="btn-submit-subsanacion"]', { timeout: 15_000 });
    await page.fill('#subsanacionResponseNotes', 'Se precisó ventana de 20 minutos y mecanismo de revocación activa.');
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '01-subsanacion-observada-cu04-1.png'), fullPage: true });
    await page.click('[data-testid="btn-submit-subsanacion"]');
    await page.waitForSelector('text=Solicitud Reingresada Satisfactoriamente', { timeout: 15_000 });
    await page.click('button:has-text("Ir al Expediente 360°")');
    await page.waitForSelector('text=REGISTRADA', { timeout: 15_000 });

    // Incompatible role check 1: PU-01 tries impact-analysis -> Blocked by RoleGuard / SoD
    await page.goto(`${FRONTEND_URL}/rfcs/${minorRfcId}/impact-analysis`, { waitUntil: 'networkidle' });
    await page.waitForSelector('text=/No tienes permisos|Incompatibilidad Normativa/', { timeout: 15_000 });
    if ((await page.locator('[data-testid="btn-submit-impact-analysis"]').count()) > 0) {
      throw new Error('Incompatible role PU-01 should not see submit impact analysis button');
    }

    // 4. PU-02 admits both RFCs -> CLASIFICADA
    page = await switchSession(emails.gestor);
    for (const id of [minorRfcId, majorRfcId]) {
      await page.goto(`${FRONTEND_URL}/rfcs/${id}`, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-testid="btn-rfc-admit"]', { timeout: 15_000 });
      await page.click('[data-testid="btn-rfc-admit"]');
      await page.waitForSelector('text=CLASIFICADA', { timeout: 15_000 });
    }

    // 5. PU-03 runs CU-06 for Minor (CAMBIO_MENOR) & Major (CAMBIO_MAYOR + Screenshot 2)
    page = await switchSession(emails.architect);
    await page.goto(`${FRONTEND_URL}/rfcs/${minorRfcId}/impact-analysis`, { waitUntil: 'networkidle' });
    await page.waitForSelector('input[name="classification"][value="CAMBIO_MENOR"]', { timeout: 15_000 });
    await page.click('input[name="classification"][value="CAMBIO_MENOR"]');
    await page.fill('textarea[required]', 'Impacto menor acotado al parámetro TTL de token JWT sin alterar esquemas.');
    await page.click('[data-testid="btn-submit-impact-analysis"]');
    await page.waitForSelector('text=EN_EVALUACION', { timeout: 15_000 });

    await page.goto(`${FRONTEND_URL}/rfcs/${majorRfcId}/impact-analysis`, { waitUntil: 'networkidle' });
    await page.waitForSelector('input[name="classification"][value="CAMBIO_MAYOR"]', { timeout: 15_000 });
    await page.click('input[name="classification"][value="CAMBIO_MAYOR"]');
    await page.fill('textarea[required]', 'Modificación mayor sobre el gateway de autenticación y especificación OAuth2.');
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '02-analisis-impacto-cu06.png'), fullPage: true });
    await page.click('[data-testid="btn-submit-impact-analysis"]');
    await page.waitForSelector('text=EN_EVALUACION', { timeout: 15_000 });

    // 6. CU-30 Double Key: PU-02 Key 1 -> PU-03 Key 2 -> Reload -> Screenshot 3
    page = await switchSession(emails.gestor);
    await page.goto(`${FRONTEND_URL}/rfcs/${minorRfcId}/minor-approval`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="btn-submit-minor-approval"]', { timeout: 15_000 });
    await page.fill('textarea[required]', 'Primera llave PU-02 favorable tras validar alcance operativo.');
    await page.click('[data-testid="btn-submit-minor-approval"]');
    await page.waitForSelector('text=Aprobado', { timeout: 15_000 });

    page = await switchSession(emails.architect);
    await page.goto(`${FRONTEND_URL}/rfcs/${minorRfcId}/minor-approval`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="btn-submit-minor-approval"]', { timeout: 15_000 });
    await page.fill('textarea[required]', 'Segunda llave PU-03 favorable; sin riesgos arquitecturales.');
    await page.click('[data-testid="btn-submit-minor-approval"]');
    await page.waitForSelector('text=AUTORIZADA', { timeout: 15_000 });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('text=AUTORIZADA', { timeout: 15_000 });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '03-doble-llave-autorizada-cu30.png'), fullPage: true });

    // Incompatible role check 2: PU-02 Gestor cannot vote in CCB Room
    page = await switchSession(emails.gestor);
    await page.goto(`${FRONTEND_URL}/rfcs/${majorRfcId}/ccb-deliberation`, { waitUntil: 'networkidle' });
    await page.waitForSelector('text=/No tienes permisos|Atribución Restringida/', { timeout: 15_000 });
    if ((await page.locator('[data-testid="btn-submit-ccb-vote"]').count()) > 0) {
      throw new Error('Incompatible role PU-02 should not see CCB vote submit button');
    }

    // 7. CU-07 CCB: PU-04 #1 votes -> PU-04 #2 votes & resolves -> Reload -> Screenshot 4
    page = await switchSession(emails.ccb1);
    await page.goto(`${FRONTEND_URL}/rfcs/${majorRfcId}/ccb-deliberation`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="btn-submit-ccb-vote"]', { timeout: 15_000 });
    await page.fill('textarea[placeholder*="sustento"]', 'Voto favorable CCB #1 verificando plan de mitigación y rollback.');
    await page.click('[data-testid="btn-submit-ccb-vote"]');
    await page.waitForSelector('text=Voto Individual Ya Registrado', { timeout: 15_000 });

    page = await switchSession(emails.ccb2);
    await page.goto(`${FRONTEND_URL}/rfcs/${majorRfcId}/ccb-deliberation`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="btn-submit-ccb-vote"]', { timeout: 15_000 });
    await page.fill('textarea[placeholder*="sustento"]', 'Voto favorable CCB #2 completando quórum para autorizar cambio.');
    await page.click('[data-testid="btn-submit-ccb-vote"]');
    await page.waitForSelector('[data-testid="btn-resolve-ccb-approve"]:not([disabled])', { timeout: 15_000 });
    await page.click('[data-testid="btn-resolve-ccb-approve"]');
    await page.waitForSelector('text=Resolución Emitida: AUTORIZADA', { timeout: 15_000 });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('text=Resolución Emitida: AUTORIZADA', { timeout: 15_000 });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '04-sala-ccb-resolucion-cu07.png'), fullPage: true });

    // 8. 360 Detail + Audit Tab persisted after reload + 1280px overflow check -> Screenshot 5
    await page.goto(`${FRONTEND_URL}/rfcs/${majorRfcId}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="tab-auditoria"]', { timeout: 15_000 });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="tab-auditoria"]', { timeout: 15_000 });
    await page.click('[data-testid="tab-auditoria"]');
    await page.waitForSelector('text=CU07_CCB_RESOLVE', { timeout: 15_000 });
    const horizontalOverflowAt1280 = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    if (horizontalOverflowAt1280) throw new Error('Horizontal overflow detected at 1280px on RfcDetailView');
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '05-expediente-auditoria-sha256.png'), fullPage: true });

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          projectCode,
          minorRfcId,
          majorRfcId,
          horizontalOverflowAt1280,
          screenshots: [
            'docs/evidence/mvp-h04/rfc-01-03/01-subsanacion-observada-cu04-1.png',
            'docs/evidence/mvp-h04/rfc-01-03/02-analisis-impacto-cu06.png',
            'docs/evidence/mvp-h04/rfc-01-03/03-doble-llave-autorizada-cu30.png',
            'docs/evidence/mvp-h04/rfc-01-03/04-sala-ccb-resolucion-cu07.png',
            'docs/evidence/mvp-h04/rfc-01-03/05-expediente-auditoria-sha256.png',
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
