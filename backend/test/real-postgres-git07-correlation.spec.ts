import 'reflect-metadata';
import { createHash, createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { quoteSqlIdentifier } from '../src/common/guards/test-isolation.guard.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { MockGitHubApiClient } from '../src/modules/github/github-api.client.js';
import {
  assertCertLease, assertCertServer, certAdminConfig, CERT_DATABASE, requireCertRuntime,
} from './helpers/cert-target.js';

describe('GIT-07 · correlación sintética en PostgreSQL CERT existente', { timeout: 50000 }, () => {
  const suffix = randomBytes(5).toString('hex');
  const projectCode = 'PRJ-GIT07-' + suffix.toUpperCase();
  const projectId = randomUUID();
  const foreignProjectId = randomUUID();
  const manager = randomUUID();
  const developer = randomUUID();
  const login = 'git07-' + suffix;
  const email = login + '@example.invalid';
  const password = randomBytes(32).toString('hex');
  const secret = randomBytes(32).toString('hex');
  const repoId = randomInt(100_000_000_000, 200_000_000_000);
  const installationId = randomInt(200_000_000_000, 300_000_000_000);
  const artifactId = randomUUID();
  const rfc = 'RFC-' + randomInt(1_000_000, 500_000_000);
  const foreignRfc = 'RFC-' + randomInt(500_000_001, 900_000_000);
  const order = 'ECN-' + randomInt(1_000_000, 500_000_000);
  const foreignOrder = 'ECN-' + randomInt(500_000_001, 900_000_000);
  const oldPath = 'src/initial.ts';
  const newPath = 'src/synced.ts';
  const fixturePrefix = 'git07-' + suffix + '-';
  let admin: pg.Client;
  let app: INestApplication;
  let endpoint: string;
  let github: MockGitHubApiClient;
  let fixtureCreated = false;

  async function seed(organizationId: string, reviewer: string, passwordHash: string) {
    await admin.query('BEGIN');
    try {
      await admin.query(
        "INSERT INTO traceflow.app_user (id,code,username,email,password_hash,full_name,can_create_projects) " +
        "VALUES ($1,$2,$3,$4,$5,'Gestor sintético GIT-07',true), " +
        "($6,$7,$8,$9,$5,'Desarrollador sintético GIT-07',false)",
        [manager, 'USR-G7M-' + suffix, login + '-manager', email, passwordHash,
          developer, 'USR-G7D-' + suffix, login, login + '-dev@example.invalid'],
      );
      await admin.query(
        "INSERT INTO traceflow.user_role_assignment (user_id,role_id,is_primary) VALUES ($1,9,true),($2,6,true)",
        [manager, developer],
      );
      await admin.query(
        "INSERT INTO traceflow.organization_member (organization_id,user_id,role_in_org) VALUES ($1,$2,'ADMIN'),($1,$3,'MEMBER')",
        [organizationId, manager, developer],
      );
      await admin.query(
        "INSERT INTO traceflow.project(id,code,project_key,name,client_name,organization_id,status,created_by,manager_id) " +
        "VALUES ($1,$2,$2,'Correlación sintética GIT-07','CERT',$5,'BORRADOR',$6,$6), " +
        "($3,$4,$4,'Expediente ajeno sintético GIT-07','CERT',$5,'BORRADOR',$6,$6)",
        [projectId, projectCode, foreignProjectId, projectCode + '-X', organizationId, manager],
      );
      await admin.query(
        "INSERT INTO traceflow.project_setup (project_id,wizard_step,last_saved_by) VALUES ($1,3,$2)",
        [projectId, manager],
      );
      await admin.query(
        "INSERT INTO traceflow.project_team_role(project_id,user_id,role_id,status) VALUES ($1,$2,6,'ACTIVE')",
        [projectId, developer],
      );
      await admin.query(
        "INSERT INTO traceflow.organization_github_installation (organization_id,installation_id,account_login,installed_by) " +
        "VALUES ($1,$2,$3,$4)",
        [organizationId, installationId, login, manager],
      );
      await admin.query(
        "INSERT INTO traceflow.github_integration (project_id,integration_mode,repo_owner,repo_name,repo_full_name," +
        "github_repo_id,installation_id,validation_status) VALUES ($1,'LINK_EXISTING','cert',$2,$3,$4,$5,'VALIDATED')",
        [projectId, login, 'cert/' + login, repoId, installationId],
      );
      const foreignArtifact = randomUUID();
      for (const item of [
        { project: projectId, artifact: artifactId, request: rfc, order },
        { project: foreignProjectId, artifact: foreignArtifact, request: foreignRfc, order: foreignOrder },
      ]) {
        await admin.query(
          "INSERT INTO traceflow.config_item (id,project_id,code,name,item_type,file_path,sha256_checksum) " +
          "VALUES ($1,$2,'ECS-CERT','ECS sintético','SOURCE_CODE',$3,$4)",
          [item.artifact, item.project, oldPath, '0'.repeat(64)],
        );
        const request = await admin.query(
          "INSERT INTO traceflow.change_request (project_id,code,title,description,justification,priority,classification,status,requested_by,target_ecs_id) " +
          "VALUES ($1,$2,'RFC sintética','CERT','CERT','ALTA','CAMBIO_MENOR','AUTORIZADA',$3,$4) RETURNING id",
          [item.project, item.request, manager, item.artifact],
        );
        const ecn = await admin.query(
          "INSERT INTO traceflow.change_order (code,rfc_id,ecs_id,issued_by,assigned_developer_id) VALUES ($1,$2,$3,$4,$5) RETURNING id",
          [item.order, request.rows[0].id, item.artifact, reviewer, developer],
        );
        await admin.query(
          "INSERT INTO traceflow.sync_lock (ecs_id,change_order_id,locked_by,work_library_path) VALUES ($1,$2,$3,$4)",
          [item.artifact, ecn.rows[0].id, developer, oldPath],
        );
      }
      await admin.query('COMMIT');
      fixtureCreated = true;
    } catch (error) {
      await admin.query('ROLLBACK');
      throw error;
    }
  }

  beforeAll(async () => {
    const runtime = requireCertRuntime();
    if (process.env.TRACEFLOW_CERT_NONDESTRUCTIVE !== 'true' ||
      process.env.ALLOW_DESTRUCTIVE_DATABASE_RESET !== 'false') throw new Error('Seleccione el perfil GIT-07 sin reinicio.');
    admin = new pg.Client({ ...certAdminConfig(), database: CERT_DATABASE });
    await admin.connect();
    await assertCertServer(admin, CERT_DATABASE);
    await assertCertLease(admin, runtime.lockPid, runtime.appUser);
    const role = quoteSqlIdentifier(runtime.appUser);
    const { rows: [baseline] } = await admin.query(
      "SELECT (SELECT id FROM traceflow.organization WHERE code='ORG-EXODO') AS org, " +
      "(SELECT id FROM traceflow.app_user WHERE code='USR-001') AS reviewer, " +
      "(SELECT count(*)::int FROM traceflow.github_event WHERE processing_status IN ('PENDING','PROCESSING','FAILED')) AS queued",
    );
    expect(baseline).toMatchObject({ org: expect.any(String), reviewer: expect.any(String), queued: 0 });
    await admin.query(
      'GRANT USAGE ON SCHEMA traceflow TO ' + role + '; ' +
      'GRANT SELECT ON ALL TABLES IN SCHEMA traceflow TO ' + role + '; ' +
      'GRANT INSERT,UPDATE ON traceflow.user_session,traceflow.github_event,traceflow.config_item_path_history TO ' + role + '; ' +
      'GRANT UPDATE ON traceflow.config_item TO ' + role + '; ' +
      'GRANT EXECUTE ON FUNCTION traceflow.append_audit_log TO ' + role,
    );
    Object.assign(process.env, {
      GITHUB_CLIENT_MODE: 'mock', ALLOW_MOCK_GITHUB: 'true', GITHUB_WEBHOOK_SECRET: secret,
      SESSION_COOKIE_SECURE: 'false',
    });
    app = await NestFactory.create(AppModule, { rawBody: true, logger: false, abortOnError: false });
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.enableCors({ origin: 'http://127.0.0.1:3217', credentials: true });
    await app.listen(0, '127.0.0.1');
    endpoint = await app.getUrl();
    github = app.get<MockGitHubApiClient>('IGitHubApiClient');
    expect(github.isMock).toBe(true);
    const auth = app.get(AuthService);
    await seed(baseline.org, baseline.reviewer, await auth.hashPassword(password));
  });

  afterAll(async () => {
    try {
      await app?.close();
      if (fixtureCreated) {
        await admin.query("UPDATE traceflow.user_session SET is_revoked = true WHERE user_id = $1", [manager]);
        await admin.query("UPDATE traceflow.app_user SET status='INACTIVE' WHERE id IN ($1,$2)", [manager, developer]);
      }
    } finally {
      await admin?.end();
    }
  });

  async function send(id: string, type: string, data: Record<string, unknown>) {
    const delivery = fixturePrefix + id;
    const body = JSON.stringify({
      installation: { id: installationId },
      repository: { id: repoId, full_name: 'cert/' + login, name: login, owner: { login: 'cert' } },
      ...data,
    });
    const signature = createHmac('sha256', secret).update(body).digest('hex');
    const response = await fetch(endpoint + '/api/v1/github/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json', 'x-github-event': type, 'x-github-delivery': delivery,
        'x-hub-signature-256': 'sha256=' + signature,
      },
      body,
    });
    expect(response.status).toBe(202);
    return (await response.json()).data;
  }

  function commit(message: string, renames = false) {
    const sha = randomBytes(20).toString('hex');
    const files = renames
      ? [{ filename: newPath, previous_filename: oldPath, status: 'renamed', additions: 0, deletions: 0, changes: 0 }]
      : [];
    const author = { name: 'Desarrollador sintético', email: login + '-dev@example.invalid', date: new Date().toISOString() };
    github.addMockCommit({ sha, message, author, files });
    return { id: sha, message, author };
  }

  async function persisted(id: string, correlation: string) {
    await expect.poll(async () => {
      const result = await admin.query(
        'SELECT processing_status,correlation_status,attempts FROM traceflow.github_event WHERE delivery_id=$1',
        [fixturePrefix + id],
      );
      return result.rows;
    }, { timeout: 12000 }).toEqual([
      { processing_status: 'PROCESSED', correlation_status: correlation, attempts: 1 },
    ]);
  }

  it('autoriza push, aplica una transición y absorbe la reentrega sin repetir sus efectos', async () => {
    const data = { ref: 'refs/heads/main', commits: [commit('Cambio ' + rfc + ' y ' + order, true)] };
    const first = await send('autorizado', 'push', data);
    await persisted('autorizado', 'AUTORIZADO');
    const replay = await send('autorizado', 'push', data);
    expect(replay).toMatchObject({ duplicate: true, eventId: first.eventId });
    const history = await admin.query(
      "SELECT old_path,new_path,status,applied_to_ecs FROM traceflow.config_item_path_history WHERE config_item_id=$1",
      [artifactId],
    );
    expect(history.rows).toEqual([{ old_path: oldPath, new_path: newPath, status: 'APPLIED', applied_to_ecs: true }]);
    const count = await admin.query(
      "SELECT count(*)::int AS total FROM traceflow.audit_log WHERE event_code='GITHUB_WEBHOOK_RECEIVED' AND entity_id=$1",
      [first.eventId],
    );
    expect(count.rows).toEqual([{ total: 1 }]);
  });

  it('clasifica ausencia, inexistencia, ambigüedad, expediente ajeno y referencias incompatibles', async () => {
    const cases = [
      ['sin-expediente', 'Cambio sin expediente', 'OUT_OF_BAND'],
      ['inexistente', 'Cambio RFC-999999999', 'OUT_OF_BAND'],
      ['ambiguo', rfc + ' o ' + foreignRfc, 'RECHAZADO'],
      ['ajeno', foreignRfc, 'RECHAZADO'],
      ['incompatible', rfc + ' y ' + foreignOrder, 'RECHAZADO'],
    ];
    for (const [id, message, state] of cases) {
      await send(id, 'push', { commits: [commit(message)] });
      await persisted(id, state);
    }
    await send('mixto', 'push', { commits: [commit('Sin expediente'), commit(order)] });
    await persisted('mixto', 'OUT_OF_BAND');
    const result = await admin.query('SELECT file_path FROM traceflow.config_item WHERE id=$1', [artifactId]);
    expect(result.rows).toEqual([{ file_path: newPath }]);
  });

  it('correlaciona pull_request con el expediente e informa el caso fuera de banda', async () => {
    const pull = {
      number: 7, title: 'Validación sintética', user: { login },
      base: { ref: 'main' }, head: { ref: 'git07' },
    };
    await send('pr-autorizada', 'pull_request', { action: 'opened', pull_request: { ...pull, body: rfc + ' / ' + order } });
    await persisted('pr-autorizada', 'AUTORIZADO');
    await send('pr-fuera', 'pull_request', { action: 'opened', pull_request: { ...pull, number: 8 } });
    await persisted('pr-fuera', 'OUT_OF_BAND');
    const audit = await admin.query(
      "SELECT event_code,result_status FROM traceflow.audit_log WHERE project_id=$1 " +
      "AND event_code IN ('GITHUB_PR_SYNCHRONIZED','GITHUB_PR_OUT_OF_BAND') ORDER BY sequence_number", [projectId],
    );
    expect(audit.rows).toEqual([
      { event_code: 'GITHUB_PR_SYNCHRONIZED', result_status: 'SUCCESS' },
      { event_code: 'GITHUB_PR_OUT_OF_BAND', result_status: 'REJECTED' },
    ]);
  });

  it('contrasta la API autenticada, Chromium y la cadena SHA-256', async () => {
    const root = resolve('../prototype');
    process.env.VITE_SERVICE_MODE = 'api';
    process.env.VITE_API_BASE_URL = endpoint + '/api/v1';
    const { createServer } = await import(pathToFileURL(resolve(root, 'node_modules/vite/dist/node/index.js')).href);
    const { chromium } = await import(pathToFileURL(resolve(root, 'node_modules/playwright/index.mjs')).href);
    const vite = await createServer({ root, server: { host: '127.0.0.1', port: 3217, strictPort: true } });
    try {
      await vite.listen();
      const browser = await chromium.launch({ headless: true });
      try {
        const context = await browser.newContext();
        const response = await context.request.post(endpoint + '/api/v1/auth/login', {
          data: { email, password, requestedRoleId: 'PU-09' },
        });
        expect(response.status()).toBe(200);
        expect((await response.json()).user.activeRoleId).toBe('PU-09');
        const apiPath = endpoint + '/api/v1/projects/' + projectCode + '/github/events?status=PROCESSED&pageSize=20';
        const api = await context.request.get(apiPath);
        expect(api.status()).toBe(200);
        const { data } = await api.json();
        const statements = await admin.query(
          "SELECT delivery_id,correlation_status,processing_status,attempts FROM traceflow.github_event WHERE project_id=$1",
          [projectId],
        );
        expect(data.items).toHaveLength(statements.rows.length);
        for (const row of statements.rows) {
          expect(data.items).toContainEqual(expect.objectContaining({
            deliveryId: row.delivery_id, correlationStatus: row.correlation_status,
            processingStatus: row.processing_status, attempts: row.attempts,
          }));
        }
        const page = await context.newPage();
        const browserRequests: string[] = [];
        page.on('response', (result: any) => {
          const url = new URL(result.url());
          if (url.origin === new URL(endpoint).origin) browserRequests.push(result.status() + ' ' + url.pathname);
        });
        await page.route('**/*', (route: any) => {
          const url = new URL(route.request().url());
          return [new URL(endpoint).origin, 'http://127.0.0.1:3217'].includes(url.origin)
            ? route.continue() : route.abort();
        });
        const frontend = 'http://127.0.0.1:3217';
        await page.goto(frontend + '/login');
        await page.getByLabel(/correo institucional/i).fill(email);
        await page.getByLabel(/^contraseña$/i).fill(password);
        await Promise.all([
          page.waitForResponse((result: any) =>
            result.url() === endpoint + '/api/v1/auth/login' && result.request().method() === 'POST' && result.ok()),
          page.getByRole('button', { name: /iniciar sesión/i }).click(),
        ]);
        await page.waitForURL('**/dashboard');
        await page.goto(frontend + '/projects/' + projectCode + '/setup?paso=github&vista=eventos');
        const panel = page.getByTestId('github-events-panel');
        try {
          await panel.waitFor({ timeout: 12000 });
        } catch {
          throw new Error('Chromium no presentó el panel en ' + new URL(page.url()).pathname +
            '. API observada: ' + browserRequests.join(', '));
        }
        const content = await panel.innerText();
        for (const id of ['autorizado', 'sin-expediente', 'pr-autorizada', 'pr-fuera']) {
          expect(content).toContain(fixturePrefix + id);
        }
        expect(content).toContain('AUTORIZADO');
        expect(content).toContain('OUT_OF_BAND');
      } finally {
        await browser.close();
      }
    } finally {
      await vite.close();
    }
    const audit = await admin.query(
      "SELECT prev_log_hash,curr_log_hash,prev_log_hash || timestamp::text || " +
      "COALESCE(actor_user_id::text,'ANONYMOUS') || operation || COALESCE(payload_diff::text,'{}') AS canonical " +
      "FROM traceflow.audit_log ORDER BY sequence_number",
    );
    let previous = '0'.repeat(64);
    for (const row of audit.rows) {
      expect(row.prev_log_hash).toBe(previous);
      expect(row.curr_log_hash).toBe(createHash('sha256').update(row.canonical).digest('hex'));
      previous = row.curr_log_hash;
    }
  });
});
