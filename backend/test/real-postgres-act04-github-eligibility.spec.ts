import 'reflect-metadata';
import { createHash, generateKeyPairSync, randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { quoteSqlIdentifier } from '../src/common/guards/test-isolation.guard.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { HttpGitHubApiClient } from '../src/modules/github/github-api.client.js';
import type { PersistedGitHubConfig } from '../src/modules/github/github-config-context.js';
import { assertCertLease, assertCertServer, certAdminConfig, CERT_DATABASE, requireCertRuntime } from './helpers/cert-target.js';

const cases = ['ready', 'unlinked', 'unconfirmed', 'mismatch', 'simulated', 'unaudited', 'stale', 'foreignInstallation'] as const;
type Scenario = typeof cases[number];
const sha = (value: string) => createHash('sha256').update(value).digest('hex');

describe('ACT-04 · elegibilidad GitHub por API y PostgreSQL CERT', { timeout: 40000 }, () => {
  const tag = randomBytes(5).toString('hex');
  const organization = randomUUID();
  const external = randomUUID();
  const password = randomBytes(32).toString('hex');
  const installationId = randomInt(400_000_000_000, 490_000_000_000);
  const accountId = randomInt(500_000_000_000, 590_000_000_000);
  const firstRepoId = randomInt(600_000_000_000, 690_000_000_000);
  const owner = 'cert-a04-' + tag;
  const branch = 'rama-cert';
  const ref = 'refs/heads/' + branch;
  const permissions = { metadata: 'read', contents: 'write', pull_requests: 'read' };
  const subjects = {
    manager: { id: randomUUID(), role: 9, org: organization, membership: 'OWNER' },
    admin: { id: randomUUID(), role: 8, org: organization, membership: 'ADMIN' },
    peer: { id: randomUUID(), role: 9, org: organization, membership: 'ADMIN' },
    foreign: { id: randomUUID(), role: 9, org: external, membership: 'OWNER' },
  };
  type Actor = keyof typeof subjects;
  const userIds = Object.values(subjects).map(person => person.id);
  const email = (actor: Actor) => `act04-${tag}-${actor}@example.invalid`;
  const cookies = new Map<Actor, string>();
  const fixtures = Object.fromEntries(cases.map((scenario, index) => [scenario, {
    id: randomUUID(), code: `PRJ-A04-${tag.toUpperCase()}-${index}`, github: randomUUID(),
    revision: randomUUID(), snapshot: randomUUID(), deliverables: randomUUID(), repo: `repo-${index}`, repoId: firstRepoId + index,
  }])) as Record<Scenario, {
    id: string; code: string; github: string; revision: string; snapshot: string; deliverables: string; repo: string; repoId: number;
  }>;
  const projectIds = Object.values(fixtures).map(project => project.id);
  type RemoteState = 'ok' | 'suspended' | 'wrongAccount' | 'catalogRevoked' | 'repoForbidden' | 'readOnly' |
    'unavailable' | 'timeout' | 'branchMissing' | 'badBranch' | 'rulesUnavailable';
  let remoteState: RemoteState = 'ok';
  const calls: string[] = [];
  let db: pg.Client;
  let app: INestApplication;
  let seeded = false;
  let initialAudit: string[];
  let syntheticAuditCount = 0;

  function repoResponse(fixture: typeof fixtures['ready']) {
    return { id: fixture.repoId, owner: { login: owner, id: accountId, type: 'User' }, name: fixture.repo,
      full_name: `${owner}/${fixture.repo}`, private: true, visibility: 'private', default_branch: branch,
      permissions: { pull: true, push: false, admin: false } };
  }

  function fakeGitHub(input: Parameters<typeof fetch>[0], options?: RequestInit) {
    const url = new URL(String(input));
    const method = options?.method ?? 'GET';
    if (url.origin !== 'https://api.github.com') throw new Error('Transporte externo imprevisto en CERT.');
    calls.push(method + ' ' + url.pathname);
    if (method === 'POST' && url.pathname === `/app/installations/${installationId}/access_tokens`) {
      return Response.json({
        token: 'fixture-act04-only', expires_at: new Date(Date.now() + 60 * 60_000).toISOString(), permissions,
      }, { status: 201 });
    }
    if (method !== 'GET') throw new Error('ACT-04 intentó una mutación externa.');
    if (url.pathname === `/app/installations/${installationId}`) {
      if (remoteState === 'unavailable') return Response.json({}, { status: 503 });
      if (remoteState === 'timeout') throw new DOMException('Timeout CERT', 'TimeoutError');
      return Response.json({
        id: installationId, account: { login: owner, id: remoteState === 'wrongAccount' ? accountId + 1 : accountId, type: 'User' },
        repository_selection: 'selected', permissions: remoteState === 'readOnly' ? { ...permissions, contents: 'read' } : permissions,
        suspended_at: remoteState === 'suspended' ? new Date().toISOString() : null,
      });
    }
    if (url.pathname === '/installation/repositories') {
      return Response.json({ repositories: remoteState === 'catalogRevoked' ? [] : Object.values(fixtures).map(repoResponse) });
    }
    for (const fixture of Object.values(fixtures)) {
      const path = `/repos/${owner}/${fixture.repo}`;
      if (url.pathname === path) {
        return remoteState === 'repoForbidden' ? Response.json({}, { status: 403 }) : Response.json(repoResponse(fixture));
      }
      if (url.pathname === path + '/branches/' + branch) {
        if (remoteState === 'branchMissing') return Response.json({}, { status: 404 });
        return Response.json({ name: branch, protected: false,
          commit: { sha: remoteState === 'badBranch' ? '' : 'a'.repeat(40) } });
      }
      if (url.pathname === path + '/rules/branches/' + branch) {
        return remoteState === 'rulesUnavailable' ? Response.json({}, { status: 503 }) : Response.json([]);
      }
    }
    throw new Error('Consulta externa fuera de la referencia objetivo.');
  }

  async function auditChain() {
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
    return rows.map(row => row.curr_log_hash);
  }

  async function seedProject(scenario: Scenario, template: string, audit: AuditService) {
    const f = fixtures[scenario];
    const manager = subjects.manager.id;
    const install = scenario === 'foreignInstallation' ? installationId + 1 : installationId;
    const fullName = `${owner}/${f.repo}`;
    const hash = sha(f.revision);
    const version = scenario === 'unconfirmed' ? null : 1;
    const config: PersistedGitHubConfig = {
      installationId: install, accountLogin: owner, repoId: f.repoId, repoOwner: owner, repoName: f.repo, repoFullName: fullName,
      repoDefaultBranch: branch, repoVisibility: 'private', repoPermissions: repoResponse(f).permissions,
      repoEmptyAtEvaluation: false, existingBranchesSample: [branch], strategy: 'GITHUB_FLOW',
      primaryBranch: scenario === 'mismatch' ? 'otra-rama' : branch, proposedBranches: [],
      sourceSnapshotId: f.snapshot, sourceSnapshotVersion: 1, sourceDeliverablesRevisionId: f.deliverables, sourceDeliverablesVersion: 1,
    };
    await db.query(
      "INSERT INTO traceflow.project(id,code,project_key,name,client_name,organization_id,status,created_by,manager_id) " +
      "VALUES($1,$2,$2,'Integración ACT-04','CERT',$3,'BORRADOR',$4,$4)", [f.id, f.code, organization, manager],
    );
    await db.query(
      'INSERT INTO traceflow.project_setup(project_id,github_completed,wizard_step,last_saved_by) VALUES($1,true,4,$2)',
      [f.id, manager],
    );
    await db.query(
      'INSERT INTO traceflow.project_methodology_snapshot(id,project_id,template_id,project_code,methodology_code,planning_model,' +
      'parameters,plan_summary,phases_snapshot,milestones_snapshot,deliverables_snapshot,suggested_ecs_snapshot,roles_snapshot,' +
      'wbs_snapshot,scm_governance_snapshot,deterministic_hash,created_by) ' +
      "VALUES($1,$2,$3,$4,$5,'TIMEBOXED_SPRINTS','{}','{}','[]','[]','[]','[]','[]','[]','{}',$6,$7)",
      [f.snapshot, f.id, template, f.code, 'CERT-ACT04-' + tag, sha(f.snapshot), manager],
    );
    await db.query(
      "INSERT INTO traceflow.project_methodology(project_id,methodology_type,current_snapshot_id,active_template_id) VALUES($1,'SCRUM',$2,$3)",
      [f.id, f.snapshot, template],
    );
    await db.query(
      'INSERT INTO traceflow.project_deliverables_revision(id,project_id,snapshot_id,base_version,version,config,content_hash,actor_id) ' +
      "VALUES($1,$2,$3,0,1,'{\"items\":[]}'::jsonb,$4,$5)", [f.deliverables, f.id, f.snapshot, sha(f.deliverables), manager],
    );
    if (scenario === 'stale') {
      await db.query(
        'INSERT INTO traceflow.project_deliverables_revision(project_id,snapshot_id,base_version,version,config,content_hash,actor_id) ' +
        "VALUES($1,$2,1,2,'{\"items\":[]}'::jsonb,$3,$4)", [f.id, f.snapshot, sha(f.id), manager],
      );
    }
    await db.query(
      'INSERT INTO traceflow.github_integration(id,project_id,integration_mode,repo_owner,repo_name,repo_full_name,github_repo_id,' +
      'installation_id,default_branch,permissions,validation_status) ' +
      "VALUES($1,$2,'LINK_EXISTING',$3,$4,$5,$6,$7,$8,$9,$10)",
      [f.github, f.id, owner, f.repo, fullName, f.repoId, install, branch, JSON.stringify(config.repoPermissions),
        scenario === 'unlinked' ? 'UNLINKED' : 'VALIDATED'],
    );
    await db.query(
      'INSERT INTO traceflow.project_github_config_revision(id,project_id,snapshot_id,deliverables_revision_id,github_integration_id,' +
      'base_version,version,installation_id,github_repo_id,repo_full_name,config,content_hash,actor_id) ' +
      'VALUES($1,$2,$3,$4,$5,0,$6,$7,$8,$9,$10,$11,$12)',
      [f.revision, f.id, f.snapshot, f.deliverables, version ? f.github : null,
        version, install, f.repoId, fullName, JSON.stringify(config), hash, manager],
    );
    if (version && scenario !== 'unaudited') {
      await audit.logEvent({
        eventCode: 'PROJECT_GIT_CONFIG_CONFIRMED', actorUserId: manager, actorRole: 'PU-09', operation: 'CONFIRM_GIT_CONFIG',
        entityName: 'project_github_config_revision', entityId: f.revision, projectId: f.id, resultStatus: 'SUCCESS',
        payloadDiff: { githubIntegrationId: f.github, contentHash: hash, simulatedMode: scenario === 'simulated',
          realLinkAccredited: scenario !== 'simulated' },
      }, db);
      syntheticAuditCount++;
    }
  }

  function setEvidence(age: 'active' | 'expired' | 'otherRef' = 'active') {
    const base = Date.now();
    vi.stubEnv('GITHUB_REF_OPERATION_EVIDENCE', JSON.stringify([
      { installationId, repositoryId: fixtures.ready.repoId,
        ref: age === 'otherRef' ? 'refs/heads/otra-rama' : ref, operation: 'UPDATE_REF',
        verifiedAt: new Date(base - (age === 'expired' ? 120000 : 1000)).toISOString(),
        expiresAt: new Date(base + (age === 'expired' ? -1000 : 900000)).toISOString() },
      { installationId, repositoryId: fixtures.stale.repoId, ref, operation: 'UPDATE_REF',
        verifiedAt: new Date(base - 1000).toISOString(), expiresAt: new Date(base + 900000).toISOString() },
    ]));
  }

  beforeAll(async () => {
    const runtime = requireCertRuntime();
    expect(process.env.TRACEFLOW_CERT_NONDESTRUCTIVE).toBe('true');
    expect(process.env.ALLOW_DESTRUCTIVE_DATABASE_RESET).toBe('false');
    db = new pg.Client({ ...certAdminConfig(), database: CERT_DATABASE });
    await db.connect();
    await assertCertServer(db, CERT_DATABASE);
    await assertCertLease(db, runtime.lockPid, runtime.appUser);
    initialAudit = await auditChain();
    const role = quoteSqlIdentifier(runtime.appUser);
    await db.query(
      'GRANT USAGE ON SCHEMA traceflow TO ' + role + '; GRANT SELECT ON ALL TABLES IN SCHEMA traceflow TO ' + role +
      '; GRANT INSERT,UPDATE ON traceflow.user_session TO ' + role +
      '; GRANT EXECUTE ON FUNCTION traceflow.append_audit_log TO ' + role,
    );
    const key = generateKeyPairSync('rsa', { modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
    vi.stubEnv('GITHUB_CLIENT_MODE', 'live');
    vi.stubEnv('ALLOW_MOCK_GITHUB', 'false');
    vi.stubEnv('GITHUB_APP_ID', '987654321');
    vi.stubEnv('GITHUB_APP_PRIVATE_KEY', key.privateKey);
    vi.stubEnv('GITHUB_WEBHOOK_SECRET', '');
    vi.stubGlobal('fetch', async (input: Parameters<typeof fetch>[0], options?: RequestInit) => fakeGitHub(input, options));
    app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    await app.listen(0, '127.0.0.1');
    expect(app.get('IGitHubApiClient')).toBeInstanceOf(HttpGitHubApiClient);
    const hash = await app.get(AuthService).hashPassword(password);
    const template = 'cert-act04-' + tag;
    await db.query('BEGIN');
    try {
      for (const [index, org] of [organization, external].entries()) {
        await db.query("INSERT INTO traceflow.organization(id,code,name,slug) VALUES($1,$2,'Organización CERT ACT-04',$3)",
          [org, `ORG-A04-${tag}-${index}`, `a04-${tag}-${index}`]);
      }
      for (const [index, [name, user]] of Object.entries(subjects).entries()) {
        await db.query('INSERT INTO traceflow.app_user(id,code,username,email,password_hash,full_name) VALUES($1,$2,$3,$4,$5,$6)',
          [user.id, `USR-A04-${tag}-${index}`, `a04-${tag}-${index}`, email(name as Actor), hash, 'CERT ACT-04 ' + name]);
        await db.query('INSERT INTO traceflow.user_role_assignment(user_id,role_id,is_primary) VALUES($1,$2,true)', [user.id, user.role]);
        await db.query('INSERT INTO traceflow.organization_member(organization_id,user_id,role_in_org) VALUES($1,$2,$3)',
          [user.org, user.id, user.membership]);
      }
      await db.query(
        'INSERT INTO traceflow.organization_github_installation(organization_id,installation_id,account_login,account_type,target_id,permissions,installed_by) ' +
        "VALUES($1,$2,$3,'User',$4,$5,$6),($7,$8,$3,'User',$4,$5,$9)",
        [organization, installationId, owner, accountId, JSON.stringify(permissions), subjects.manager.id,
          external, installationId + 1, subjects.foreign.id],
      );
      await db.query(
        'INSERT INTO traceflow.methodology_template(id,code,name,version,category,planning_model,description,historical_mapping,content_hash,is_active) ' +
        "VALUES($1,$2,'Plantilla sintética ACT-04','1','AGIL','TIMEBOXED_SPRINTS','Fixture de CERT','SCRUM',$3,false)",
        [template, 'CERT-ACT04-' + tag, sha(template)],
      );
      for (const scenario of cases) await seedProject(scenario, template, app.get(AuditService));
      await db.query('COMMIT');
      seeded = true;
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
    for (const actor of Object.keys(subjects) as Actor[]) {
      const response = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: email(actor), password }).expect(200);
      const session = response.headers['set-cookie']?.[0]?.split(';')[0];
      expect(session).toMatch(/^tf_session=/);
      cookies.set(actor, session);
    }
  });

  afterAll(async () => {
    try {
      if (app) await app.close();
      if (seeded) {
        await db.query('BEGIN');
        try {
          await db.query("UPDATE traceflow.github_integration SET validation_status='UNLINKED' WHERE project_id=ANY($1::uuid[])", [projectIds]);
          await db.query("UPDATE traceflow.organization_github_installation SET status='SUSPENDED' WHERE installation_id=ANY($1::bigint[])",
            [[installationId, installationId + 1]]);
          await db.query('UPDATE traceflow.user_session SET is_revoked=true WHERE user_id=ANY($1::uuid[])', [userIds]);
          await db.query("UPDATE traceflow.organization_member SET status='SUSPENDED' WHERE user_id=ANY($1::uuid[])", [userIds]);
          await db.query("UPDATE traceflow.app_user SET status='INACTIVE' WHERE id=ANY($1::uuid[])", [userIds]);
          await db.query("UPDATE traceflow.organization SET status='ARCHIVED' WHERE id=ANY($1::uuid[])", [[organization, external]]);
          await db.query('COMMIT');
        } catch (error) {
          await db.query('ROLLBACK');
          throw error;
        }
      }
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      if (db) await db.end();
    }
  });

  async function state() {
    const { rows: [row] } = await db.query(
      "SELECT (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM traceflow.project t WHERE id=ANY($1::uuid[])) AS projects," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY project_id) FROM traceflow.project_setup t WHERE project_id=ANY($1::uuid[])) AS setup," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM traceflow.github_integration t WHERE project_id=ANY($1::uuid[])) AS links," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM traceflow.project_github_config_revision t WHERE project_id=ANY($1::uuid[])) AS revisions," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM traceflow.organization_github_installation t WHERE installation_id=ANY($3::bigint[])) AS installations," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM traceflow.user_session t WHERE user_id=ANY($2::uuid[])) AS sessions," +
      "(SELECT curr_log_hash FROM traceflow.audit_log ORDER BY sequence_number DESC LIMIT 1) AS audit",
      [projectIds, userIds, [installationId, installationId + 1]],
    );
    return row;
  }

  async function check(scenario: Scenario, status: number, actor: Actor | null = 'manager') {
    const before = await state();
    const call = request(app.getHttpServer()).get(`/api/v1/projects/${fixtures[scenario].code}/setup/github-eligibility`);
    if (actor) call.set('Cookie', cookies.get(actor)!);
    const response = await call.expect(status);
    expect(await state()).toEqual(before);
    return response.body;
  }

  it('acepta la confirmación live cuando el transporte controlado verifica el ámbito y la evidencia exacta', async () => {
    setEvidence();
    const f = fixtures.ready;
    const response = await check('ready', 200);
    expect(response.data).toMatchObject({ eligible: true, projectId: f.id, mode: 'live', silentFallbackAllowed: false,
      integrationId: f.github, revisionId: f.revision, revisionVersion: 1, installationId, repositoryId: f.repoId, branch });
    expect(Date.parse(response.data.evidenceExpiresAt)).toBeGreaterThan(Date.now());
    expect(calls.filter(value => value.startsWith('POST '))).toEqual([`POST /app/installations/${installationId}/access_tokens`]);
    expect(calls).toContain(`GET /repos/${owner}/${f.repo}/branches/${branch}`);
    expect(calls).not.toContain(`GET /repos/${owner}/${f.repo}/branches`);
  });

  it.each([
    ['unlinked', 'GITHUB_LINK_NOT_VALIDATED'],
    ['unconfirmed', 'GITHUB_REVISION_UNCONFIRMED'],
    ['mismatch', 'GITHUB_REVISION_MISMATCH'],
    ['simulated', 'GITHUB_LIVE_CONFIRMATION_REQUIRED'],
    ['unaudited', 'GITHUB_LIVE_CONFIRMATION_REQUIRED'],
    ['foreignInstallation', 'GITHUB_REMOTE_UNVERIFIED'],
  ] as const)('rechaza %s sin consultar GitHub', async (scenario, code) => {
    const before = calls.length;
    expect(await check(scenario, 412)).toMatchObject({ code });
    expect(calls).toHaveLength(before);
  });

  it('rechaza un cliente mock aunque esté cargada evidencia de escritura', async () => {
    setEvidence();
    const before = calls.length;
    const client = app.get<HttpGitHubApiClient>('IGitHubApiClient');
    Object.defineProperty(client, 'isMock', { value: true, configurable: true });
    try {
      expect(await check('ready', 412)).toMatchObject({ code: 'GITHUB_LIVE_REQUIRED' });
      expect(calls).toHaveLength(before);
    } finally {
      Object.defineProperty(client, 'isMock', { value: false, configurable: true });
    }
  });

  it('rechaza una revisión confirmada contra entregables obsoletos', async () => {
    expect(await check('stale', 412)).toMatchObject({ code: 'GITHUB_REVISION_STALE' });
  });

  it('bloquea una instalación suspendida localmente sin iniciar la consulta remota', async () => {
    const before = calls.length;
    await db.query("UPDATE traceflow.organization_github_installation SET status='SUSPENDED' WHERE installation_id=$1", [installationId]);
    try {
      expect(await check('ready', 412)).toMatchObject({ code: 'GITHUB_REMOTE_UNVERIFIED' });
      expect(calls).toHaveLength(before);
    } finally {
      await db.query("UPDATE traceflow.organization_github_installation SET status='ACTIVE' WHERE installation_id=$1", [installationId]);
    }
  });

  it.each([
    'suspended', 'wrongAccount', 'catalogRevoked', 'repoForbidden', 'unavailable', 'timeout', 'branchMissing', 'badBranch', 'rulesUnavailable',
  ] as const)('bloquea %s sin recurrir a otro cliente', async failure => {
    setEvidence();
    remoteState = failure;
    try {
      expect(await check('ready', 412)).toMatchObject({ code: 'GITHUB_REMOTE_UNVERIFIED' });
    } finally {
      remoteState = 'ok';
    }
  });

  it('exige derecho efectivo de escritura y descarta acreditación caducada o referida a otra rama', async () => {
    setEvidence();
    remoteState = 'readOnly';
    try {
      expect(await check('ready', 412)).toMatchObject({ code: 'GITHUB_WRITE_EVIDENCE_REQUIRED' });
    } finally {
      remoteState = 'ok';
    }
    for (const age of ['expired', 'otherRef'] as const) {
      const before = calls.length;
      setEvidence(age);
      expect(await check('ready', 412)).toMatchObject({ code: 'GITHUB_WRITE_EVIDENCE_REQUIRED' });
      expect(calls.slice(before).some(url => url.includes('/branches/'))).toBe(false);
    }
    setEvidence();
    await check('ready', 200);
  });

  it('devuelve 403 a PU-08, PU-09 no responsable y PU-09 de otra organización', async () => {
    const before = calls.length;
    for (const actor of ['admin', 'peer', 'foreign'] as const) await check('ready', 403, actor);
    await check('ready', 401, null);
    await db.query("UPDATE traceflow.organization_member SET status='SUSPENDED' WHERE user_id=$1", [subjects.manager.id]);
    try {
      await check('ready', 403);
    } finally {
      await db.query("UPDATE traceflow.organization_member SET status='ACTIVE' WHERE user_id=$1", [subjects.manager.id]);
    }
    expect(calls).toHaveLength(before);
  });

  it('conserva la cadena SHA-256 y solo añade los eventos de preparación y autenticación de CERT', async () => {
    const final = await auditChain();
    expect(final.slice(0, initialAudit.length)).toEqual(initialAudit);
    expect(final).toHaveLength(initialAudit.length + syntheticAuditCount + cookies.size);
  });
});
