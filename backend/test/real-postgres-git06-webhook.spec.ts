import 'reflect-metadata';
import { createHash, createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Module, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { quoteSqlIdentifier } from '../src/common/guards/test-isolation.guard.js';
import { DatabaseService } from '../src/database/database.service.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { GitHubRepository } from '../src/modules/github/github.repository.js';
import { GitHubEventProcessorService } from '../src/modules/github/webhooks/github-event-processor.service.js';
import { GitHubWebhookController, GitHubProjectWebhookController } from '../src/modules/github/webhooks/github-webhook.controller.js';
import { GitHubWebhookService } from '../src/modules/github/webhooks/github-webhook.service.js';
import { assertCertLease, assertCertServer, certAdminConfig, CERT_DATABASE, requireCertRuntime } from './helpers/cert-target.js';
import { certMigrationSql, resetAndMigrateRealPostgres } from './helpers/real-db-helper.js';

describe('GIT-06 · receptor HTTP sobre PostgreSQL CERT existente', { timeout: 30000 }, () => {
  const secret = randomBytes(32).toString('hex');
  const prefix = 'git06-' + randomUUID() + '-';
  const originalSecret = process.env.GITHUB_WEBHOOK_SECRET;
  let admin: pg.Client;
  let app: INestApplication;
  let db: DatabaseService;
  let endpoint: string;
  let guarded = false;
  let fixtureInstallation: number | undefined;
  let scope: { repo: string; installation: string; project: string };
  const worker = { triggerWorker: async () => ({ processed: 0, failed: 0 }) };

  beforeAll(async () => {
    const runtime = requireCertRuntime();
    const identifier = quoteSqlIdentifier(runtime.appUser);
    const config = { ...certAdminConfig(), database: CERT_DATABASE };
    admin = new pg.Client(config);
    await admin.connect();
    await assertCertServer(admin, CERT_DATABASE);
    await assertCertLease(admin, runtime.lockPid, runtime.appUser);
    const state = await admin.query("SELECT count(*)::int AS tables FROM pg_tables WHERE schemaname = 'traceflow'");
    if (state.rows[0].tables === 0) {
      await admin.end();
      const setup = await resetAndMigrateRealPostgres({ targetMigration: 'MVP-H02-B1' });
      try {
        for (const file of [
          '202612010001_mimcp_planning_versions.sql',
          '202612010002_mimcp_team_versions.sql',
          '202612010003_mimcp_deliverables_versions.sql',
          '202612020001_github_config_versions.sql',
        ]) {
          await setup.adminPool.query(certMigrationSql(readFileSync(resolve('../supabase/migrations', file), 'utf8')));
        }
      } finally {
        await setup.adminPool.end();
        await setup.appPool.end();
      }
      admin = new pg.Client(config);
      await admin.connect();
      await assertCertServer(admin, CERT_DATABASE);
      await assertCertLease(admin, runtime.lockPid, runtime.appUser);
    }
    guarded = true;

    const fixture = await admin.query(
      "SELECT i.github_repo_id AS repo, i.installation_id AS installation, p.id AS project " +
      "FROM traceflow.github_integration i JOIN traceflow.project p ON p.id = i.project_id " +
      "JOIN traceflow.organization_github_installation a " +
      "ON a.installation_id = i.installation_id AND a.organization_id = p.organization_id " +
      "WHERE a.status = 'ACTIVE' AND i.validation_status = 'VALIDATED' ORDER BY i.id LIMIT 1",
    );
    if (fixture.rows[0]) {
      scope = fixture.rows[0];
    } else {
      const seed = await admin.query(
        "SELECT p.id AS project, p.organization_id AS org, u.id AS actor FROM traceflow.project p " +
        "CROSS JOIN traceflow.app_user u WHERE p.organization_id IS NOT NULL AND u.code = 'USR-001' " +
        "AND NOT EXISTS (SELECT 1 FROM traceflow.github_integration i WHERE i.project_id = p.id) " +
        "ORDER BY p.code LIMIT 1",
      );
      if (!seed.rows[0]) throw new Error('CERT requiere un proyecto sintético elegible.');
      const { project, org, actor } = seed.rows[0];
      const installation = randomInt(100_000_000_000, 999_999_999_999);
      const repo = randomInt(100_000_000_000, 999_999_999_999);
      await admin.query('BEGIN');
      try {
        await admin.query(
          "INSERT INTO traceflow.organization_github_installation (organization_id,installation_id,account_login,installed_by) " +
          "VALUES ($1,$2,'cert-git06',$3)", [org, installation, actor],
        );
        await admin.query(
          "INSERT INTO traceflow.github_integration (project_id,integration_mode,repo_owner,repo_name,repo_full_name," +
          "github_repo_id,installation_id,validation_status) " +
          "VALUES ($1,'LINK_EXISTING','cert-git06',$2,$3,$4,$5,'VALIDATED')",
          [project, prefix, 'cert-git06/' + prefix, repo, installation],
        );
        await admin.query('COMMIT');
      } catch (error) {
        await admin.query('ROLLBACK');
        throw error;
      }
      scope = { project, installation: String(installation), repo: String(repo) };
      fixtureInstallation = installation;
    }

    await admin.query(
      'GRANT USAGE ON SCHEMA traceflow TO ' + identifier + '; ' +
      'GRANT SELECT ON traceflow.project, traceflow.github_integration, traceflow.organization_github_installation, ' +
      'traceflow.github_event, traceflow.audit_log TO ' + identifier + '; ' +
      'GRANT INSERT ON traceflow.github_event TO ' + identifier + '; ' +
      "GRANT EXECUTE ON FUNCTION traceflow.append_audit_log TO " + identifier,
    );

    process.env.GITHUB_WEBHOOK_SECRET = secret;
    db = new DatabaseService('postgres');
    @Module({
      controllers: [GitHubWebhookController, GitHubProjectWebhookController],
      providers: [
        GitHubRepository, AuditService, GitHubWebhookService,
        { provide: DatabaseService, useValue: db },
        { provide: GitHubEventProcessorService, useValue: worker },
      ],
    })
    class WebhookCertModule {}
    app = await NestFactory.create(WebhookCertModule, { rawBody: true, logger: false, abortOnError: false });
    app.setGlobalPrefix('api/v1');
    await app.listen(0, '127.0.0.1');
    endpoint = await app.getUrl();
  });

  afterAll(async () => {
    if (originalSecret === undefined) delete process.env.GITHUB_WEBHOOK_SECRET;
    else process.env.GITHUB_WEBHOOK_SECRET = originalSecret;
    try {
      if (app) await app.close();
      else if (db) await db.onModuleDestroy();
      // Retirar solo entregas sintéticas. Los eventos de auditoría son append-only.
      if (guarded) {
        await admin.query('DELETE FROM traceflow.github_event WHERE delivery_id LIKE $1', [prefix + '%']);
        if (fixtureInstallation) {
          await admin.query('DELETE FROM traceflow.github_integration WHERE project_id = $1 AND installation_id = $2',
            [scope.project, fixtureInstallation]);
          await admin.query('DELETE FROM traceflow.organization_github_installation WHERE installation_id = $1',
            [fixtureInstallation]);
        }
      }
    } finally {
      if (admin) await admin.end();
    }
  });

  function signature(body: string) {
    return 'sha256=' + createHmac('sha256', secret).update(body).digest('hex');
  }

  function send(delivery: string, event: string, body: string, hmac: string | null, project?: string) {
    const path = project ? '/api/v1/projects/' + project + '/github/webhook' : '/api/v1/github/webhook';
    return fetch(endpoint + path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-github-delivery': prefix + delivery,
        'x-github-event': event,
        ...(hmac === null ? {} : { 'x-hub-signature-256': hmac }),
      },
      body,
    });
  }

  it('inserta y audita una sola vez bajo concurrencia, con cadena SHA-256 íntegra', async () => {
    const body = '{  "cert": true }';
    const repeated = Array.from({ length: 12 }, () => 'duplicada');
    const distinct = Array.from({ length: 8 }, (_, i) => 'distinta-' + i);
    const replies = await Promise.all([...repeated, ...distinct].map(async (key) => {
      const response = await send(key, 'ping', body, signature(body));
      expect(response.status).toBe(202);
      return (await response.json()).data;
    }));
    const firstDelivery = replies.slice(0, repeated.length);
    expect(firstDelivery.filter(reply => !reply.duplicate)).toHaveLength(1);
    expect(new Set(firstDelivery.map(reply => reply.eventId)).size).toBe(1);
    const counts = await admin.query(
      "SELECT count(*)::int AS events, (SELECT count(*)::int FROM traceflow.audit_log " +
      "WHERE event_code = 'GITHUB_WEBHOOK_RECEIVED' AND payload_diff->>'deliveryId' LIKE $1) AS audit " +
      "FROM traceflow.github_event WHERE delivery_id LIKE $1", [prefix + '%'],
    );
    expect(counts.rows[0]).toEqual({ events: 9, audit: 9 });
    const chain = await admin.query(
      "SELECT prev_log_hash, curr_log_hash, prev_log_hash || timestamp::text || " +
      "COALESCE(actor_user_id::text, 'ANONYMOUS') || operation || COALESCE(payload_diff::text, '{}') AS canonical " +
      "FROM traceflow.audit_log ORDER BY sequence_number",
    );
    let previous = '0'.repeat(64);
    for (const row of chain.rows) {
      expect(row.prev_log_hash).toBe(previous);
      expect(row.curr_log_hash).toBe(createHash('sha256').update(row.canonical).digest('hex'));
      previous = row.curr_log_hash;
    }
  });

  it('rechaza firmas ausentes, inválidas y cuerpos alterados sin persistencia', async () => {
    const body = '{"cert":true}';
    const responses = await Promise.all([
      send('rechazo-ausente', 'ping', body, null),
      send('rechazo-invalida', 'ping', body, 'sha256=' + '0'.repeat(64)),
      send('rechazo-alterado', 'ping', '{ "cert": true }', signature(body)),
    ]);
    expect(responses.map(response => response.status)).toEqual([401, 401, 401]);
  });

  it('aísla repositorio, instalación y proyecto, preservando el vínculo', async () => {
    const repository = { id: Number(scope.repo) };
    const installation = { id: Number(scope.installation) };
    const valid = JSON.stringify({ repository, installation });
    expect((await send('autorizado', 'push', valid, signature(valid), scope.project)).status).toBe(202);
    const cases = [
      { repository },
      { repository, installation: { id: installation.id + 1 } },
      { repository: { id: repository.id + 1 }, installation },
      { installation },
    ];
    for (const [index, payload] of cases.entries()) {
      const body = JSON.stringify(payload);
      expect((await send('rechazo-alcance-' + index, 'push', body, signature(body))).status).toBe(403);
    }
    expect((await send('rechazo-proyecto', 'push', valid, signature(valid), randomUUID())).status).toBe(403);
    const counts = await admin.query(
      "SELECT count(*)::int AS events, (SELECT count(*)::int FROM traceflow.audit_log " +
      "WHERE payload_diff->>'deliveryId' LIKE $1) AS audit FROM traceflow.github_event WHERE delivery_id LIKE $1",
      [prefix + 'rechazo-%'],
    );
    expect(counts.rows[0]).toEqual({ events: 0, audit: 0 });
    expect((await admin.query(
      "SELECT validation_status FROM traceflow.github_integration WHERE project_id = $1", [scope.project],
    )).rows[0].validation_status).toBe('VALIDATED');
  });
});
