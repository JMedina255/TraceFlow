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
import { validateAndNormalizeDeliverablesConfig, type DeliverableConfigItem } from '../src/modules/projects/deliverables/validate-deliverables.js';
import type { ProjectMethodologySnapshotEntity } from '../src/modules/projects/mimcp/persistence/methodology-persistence.types.js';
import { calendarDay } from '../src/modules/projects/planning/shared/schedule.js';
import { validatePlanning } from '../src/modules/projects/planning/validate-planning.js';
import type { ProjectEntity } from '../src/modules/projects/projects.repository.js';
import { validateAndNormalizeTeamConfig } from '../src/modules/projects/team/validate-team.js';
import type { ProjectDirectoryAccount } from '../src/modules/users/users.repository.js';
import { assertCertLease, assertCertServer, certAdminConfig, CERT_DATABASE, requireCertRuntime } from './helpers/cert-target.js';

const sha = (value: string) => createHash('sha256').update(value).digest('hex');

describe('ACT-10 · cierre Fase II: concurrencia, rollback, metodología real, DA-06 y degradación en CERT', { timeout: 60000 }, () => {
  const tag = randomBytes(5).toString('hex');
  const organization = randomUUID();
  const password = randomBytes(32).toString('hex');
  const webhookSecret = randomBytes(32).toString('hex');
  const installationId = randomInt(400_000_000_000, 490_000_000_000);
  const accountId = randomInt(500_000_000_000, 590_000_000_000);
  const firstRepoId = randomInt(600_000_000_000, 690_000_000_000);
  const owner = 'cert-a10-' + tag;
  const branch = 'rama-cert';
  const permissions = { metadata: 'read', contents: 'write', pull_requests: 'read' };

  const subjects = {
    manager: { id: randomUUID(), role: 9, membership: 'OWNER', canCreate: true },
    requester: { id: randomUUID(), role: 1, membership: 'MEMBER', canCreate: false },
    dev: { id: randomUUID(), role: 6, membership: 'MEMBER', canCreate: false },
  };
  type Actor = keyof typeof subjects;
  const userIds = Object.values(subjects).map((u) => u.id);
  const email = (actor: Actor) => `act10-${tag}-${actor}@example.invalid`;
  const cookies = new Map<Actor, string>();

  const makeFixture = (suffix: string, offset: number) => ({
    id: randomUUID(),
    code: `PRJ-A10-${tag.toUpperCase()}-${suffix}`,
    snapshot: randomUUID(),
    plan: randomUUID(),
    team: randomUUID(),
    deliverables: randomUUID(),
    ecs: randomUUID(),
    github: randomUUID(),
    revision: randomUUID(),
    repo: `repo-${suffix.toLowerCase()}`,
    repoId: firstRepoId + offset,
  });

  const fixtures = {
    rollback: makeFixture('RB', 0),
    concurrent: makeFixture('CC', 1),
    unconfirmedMeth: makeFixture('UM', 2),
  };
  const projectIds = Object.values(fixtures).map((f) => f.id);

  let db: pg.Client;
  let app: INestApplication;
  let seeded = false;
  let initialAuditHashes: string[] = [];

  function setWriteEvidence(valid = true) {
    const nowMs = Date.now();
    const list = [fixtures.rollback, fixtures.concurrent].map((f) => ({
      installationId,
      repositoryId: f.repoId,
      ref: `refs/heads/${branch}`,
      operation: 'UPDATE_REF',
      verifiedAt: new Date(nowMs - (valid ? 1000 : 120_000)).toISOString(),
      expiresAt: new Date(nowMs + (valid ? 900_000 : -1000)).toISOString(),
    }));
    vi.stubEnv('GITHUB_REF_OPERATION_EVIDENCE', JSON.stringify(list));
  }

  function repoPayload(repoName: string, repoId: number) {
    return {
      id: repoId,
      owner: { login: owner, id: accountId, type: 'User' },
      name: repoName,
      full_name: `${owner}/${repoName}`,
      private: true,
      visibility: 'private',
      default_branch: branch,
      permissions: { pull: true, push: false, admin: false },
    };
  }

  function fakeGitHub(input: Parameters<typeof fetch>[0], options?: RequestInit) {
    const url = new URL(String(input));
    const method = options?.method ?? 'GET';
    if (url.origin !== 'https://api.github.com') {
      throw new Error(`Transporte externo imprevisto: ${url.origin}`);
    }
    if (method === 'POST' && url.pathname === `/app/installations/${installationId}/access_tokens`) {
      return Response.json(
        { token: 'fixture-act10-only', expires_at: new Date(Date.now() + 3600_000).toISOString(), permissions },
        { status: 201 },
      );
    }
    if (method !== 'GET') throw new Error(`Mutación remota inesperada: ${method} ${url.pathname}`);
    if (url.pathname === '/app') {
      return Response.json({ id: 987654321, slug: 'traceflow-scm-dev', name: 'TraceFlow-SCM-Dev', permissions, events: ['push', 'pull_request'] });
    }
    if (url.pathname === '/app/hook/config') {
      return Response.json({ url: 'https://webhook.example.invalid/api/v1/github/webhook', content_type: 'json', insecure_ssl: '0', secret: '********' });
    }
    if (url.pathname === `/app/installations/${installationId}`) {
      return Response.json({
        id: installationId,
        account: { login: owner, id: accountId, type: 'User' },
        repository_selection: 'selected',
        permissions,
        events: ['push', 'pull_request'],
        suspended_at: null,
      });
    }
    if (url.pathname === '/installation/repositories') {
      return Response.json({ repositories: Object.values(fixtures).map((f) => repoPayload(f.repo, f.repoId)) });
    }
    for (const f of Object.values(fixtures)) {
      const rp = `/repos/${owner}/${f.repo}`;
      if (url.pathname === rp) return Response.json(repoPayload(f.repo, f.repoId));
      if (url.pathname === `${rp}/branches/${branch}`) return Response.json({ name: branch, protected: false, commit: { sha: 'c'.repeat(40) } });
      if (url.pathname === `${rp}/rules/branches/${branch}`) return Response.json([]);
    }
    throw new Error(`Ruta GitHub no contemplada: ${url.pathname}`);
  }

  async function verifyAuditChain(): Promise<string[]> {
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
    return rows.map((row) => row.curr_log_hash);
  }

  async function seedFullProject(f: typeof fixtures['rollback'], templateId: string, audit: AuditService, confirmedMeth = true) {
    const manager = subjects.manager.id;
    const dev = subjects.dev.id;
    const now = new Date();
    const methodologyCode = `CERT-A10-${tag}`;

    await db.query(
      "INSERT INTO traceflow.project(id,code,project_key,name,client_name,organization_id,status,created_by,manager_id) VALUES($1,$2,$2,$3,'CERT',$4,'BORRADOR',$5,$5)",
      [f.id, f.code, `Proyecto ACT-10 ${f.code}`, organization, manager],
    );
    await db.query(
      'INSERT INTO traceflow.user_project_assignment(user_id,project_id) VALUES($1,$2),($3,$2),($4,$2) ON CONFLICT DO NOTHING',
      [manager, f.id, dev, subjects.requester.id],
    );
    await db.query(
      'INSERT INTO traceflow.project_setup(project_id,wizard_step,identity_completed,team_completed,methodology_completed,github_completed,validation_completed,last_saved_by) VALUES($1,4,true,true,$2,$2,$2,$3)',
      [f.id, confirmedMeth, manager],
    );

    if (!confirmedMeth) {
      await db.query(
        `UPDATE traceflow.project_setup SET draft_payload = $2::jsonb WHERE project_id = $1`,
        [f.id, JSON.stringify({ mimcp: { templateId } })],
      );
      return;
    }

    const gate = {
      id: randomUUID(),
      milestoneCode: 'HITO-REQ',
      milestoneName: 'Compuerta',
      description: '',
      phaseCode: 'FASE-REQ',
      targetDate: '2026-12-21',
      isFormalGate: true,
      requiredDeliverables: ['DEL-GATE'],
      dependencies: [],
    };
    const catalog = ['DEL-GATE', 'DEL-BASE'].map((code) => ({
      id: randomUUID(),
      deliverableCode: code,
      deliverableName: code,
      description: '',
      phaseCode: gate.phaseCode,
      candidateEcsType: 'DOCUMENTO' as const,
      suggestedPath: 'docs/requisito.md',
      isBaselineItem: code === 'DEL-BASE',
      estimatedDueDate: '2026-12-20',
      responsibleRole: 'DEVELOPER',
      raci: { accountable: 'PROJECT_LEAD', responsible: ['DEVELOPER'], consulted: [], informed: [] },
    }));
    const phase = {
      id: randomUUID(),
      phaseCode: gate.phaseCode,
      phaseName: 'Requisitos',
      description: '',
      relativeOrder: 1,
      startDate: '2026-12-16',
      endDate: '2026-12-23',
      durationDays: 8,
      durationPercentage: 100,
      isConcurrent: false,
      dependencies: [],
      milestones: [gate],
      deliverables: catalog,
    };
    const snapshot: ProjectMethodologySnapshotEntity = {
      id: f.snapshot,
      projectId: f.id,
      templateId,
      snapshotVersion: 1,
      projectCode: f.code,
      methodologyCode,
      planningModel: 'TIMEBOXED_SPRINTS',
      parameters: { startDate: phase.startDate, endDate: phase.endDate, totalDurationDays: 8, teamSize: 2, requiresFormalCCB: true },
      planSummary: {},
      phasesSnapshot: [phase],
      milestonesSnapshot: [gate],
      deliverablesSnapshot: catalog,
      suggestedEcsSnapshot: [],
      rolesSnapshot: [],
      wbsSnapshot: [],
      scmGovernanceSnapshot: {},
      deterministicHash: sha(f.snapshot),
      isCurrent: true,
      createdBy: manager,
      createdAt: now,
    };
    await db.query(
      'INSERT INTO traceflow.project_methodology_snapshot(id,project_id,template_id,project_code,methodology_code,planning_model,' +
        'parameters,plan_summary,phases_snapshot,milestones_snapshot,deliverables_snapshot,suggested_ecs_snapshot,roles_snapshot,' +
        'wbs_snapshot,scm_governance_snapshot,deterministic_hash,created_by) ' +
        "VALUES($1,$2,$3,$4,$5,$6,$7,'{}',$8,$9,$10,'[]','[]','[]','{}',$11,$12)",
      [f.snapshot, f.id, templateId, f.code, methodologyCode, snapshot.planningModel, JSON.stringify(snapshot.parameters), JSON.stringify([phase]), JSON.stringify([gate]), JSON.stringify(catalog), snapshot.deterministicHash, manager],
    );
    await db.query(
      "INSERT INTO traceflow.project_methodology(project_id,methodology_type,current_snapshot_id,active_template_id) VALUES($1,'SCRUM',$2,$3)",
      [f.id, f.snapshot, templateId],
    );

    const act1 = { code: 'ACT-' + randomUUID(), name: 'Análisis', phaseCode: phase.phaseCode, requestedStart: calendarDay(phase.startDate), duration: 1, dependencies: [] };
    const act2 = { ...act1, code: 'ACT-' + randomUUID(), name: 'Revisión', dependencies: [act1.code] };
    const planned = validatePlanning(snapshot, [act1, act2]);
    await db.query(
      'INSERT INTO traceflow.project_planning_revision(id,snapshot_id,base_version,version,activities,content_hash,actor_id) VALUES($1,$2,0,1,$3,$4,$5)',
      [f.plan, f.snapshot, JSON.stringify(planned.activities), planned.hash, manager],
    );
    const planningState = {
      snapshotId: f.snapshot,
      draft: null,
      confirmed: { id: f.plan, snapshotId: f.snapshot, baseVersion: 0, version: 1, activities: planned.activities, contentHash: planned.hash, actorId: manager, updatedAt: now.toISOString() },
    };
    await db.query("INSERT INTO traceflow.project_team_role(project_id,user_id,role_id,status) VALUES($1,$2,6,'ACTIVE')", [f.id, dev]);
    const accounts: ProjectDirectoryAccount[] = [
      { id: manager, code: 'MGR', name: 'Jefe', position: null, profiles: ['PU-09'], accountActive: true, membershipActive: true, projectAssigned: true },
      { id: dev, code: 'DEV', name: 'Dev', position: null, profiles: ['PU-06'], accountActive: true, membershipActive: true, projectAssigned: true },
    ];
    const teamResult = validateAndNormalizeTeamConfig({
      snapshot,
      planning: planningState,
      managerId: manager,
      accounts,
      assignments: [{ userId: dev, roleCodes: ['PU-06'], functionalTitle: 'Dev', responsibilityIds: [], customResponsibility: '', activityCodes: [act1.code, act2.code], deliverableLinks: [] }],
      invitations: [],
    });
    await db.query(
      'INSERT INTO traceflow.project_team_revision(id,project_id,snapshot_id,planning_revision_id,base_version,version,config,content_hash,actor_id) VALUES($1,$2,$3,$4,0,1,$5,$6,$7)',
      [f.team, f.id, f.snapshot, f.plan, JSON.stringify(teamResult.config), teamResult.hash, manager],
    );
    const teamConfig = {
      snapshotId: f.snapshot,
      planningRevisionId: f.plan,
      draft: null,
      revalidation: { required: false, reasons: [] },
      confirmed: { id: f.team, projectId: f.id, snapshotId: f.snapshot, planningRevisionId: f.plan, baseVersion: 0, version: 1, config: teamResult.config, contentHash: teamResult.hash, actorId: manager, updatedAt: now.toISOString() },
    };
    const ecsCode = `ECS-A10-${f.code}`;
    await db.query(
      "INSERT INTO traceflow.config_item(id,project_id,code,name,item_type,current_library,current_version,file_path,sha256_checksum) VALUES($1,$2,$3,'Documento ACT-10','DOCUMENT','MAESTRA','1.0.0','docs/requisito.md',$4)",
      [f.ecs, f.id, ecsCode, sha(f.ecs)],
    );
    const items: DeliverableConfigItem[] = catalog.map((item) => ({
      key: 'SNAPSHOT_PROPOSAL:' + item.deliverableCode,
      code: item.deliverableCode,
      name: item.deliverableName,
      description: '',
      origin: 'SNAPSHOT_PROPOSAL',
      requirement: item.deliverableCode === 'DEL-GATE' ? 'MANDATORY_GATE' : 'MANDATORY_BASELINE',
      isMandatory: true,
      ecsType: 'DOCUMENTO',
      phaseCode: gate.phaseCode,
      dueDate: item.estimatedDueDate,
      suggestedPath: 'docs/requisito.md',
      milestoneCodes: item.deliverableCode === 'DEL-GATE' ? [gate.milestoneCode] : [],
      activityCodes: item.deliverableCode === 'DEL-GATE' ? [act2.code] : [],
      accountableUserId: manager,
      responsibleUserId: dev,
      ecsMode: item.deliverableCode === 'DEL-GATE' ? 'OFFICIAL' : 'NONE',
      ecsCode: '',
      ecsName: '',
      ecsItemType: '',
      ecsPath: '',
      officialEcsId: item.deliverableCode === 'DEL-GATE' ? f.ecs : null,
      officialDeliverableId: null,
    }));
    const delivNorm = validateAndNormalizeDeliverablesConfig({
      project: { id: f.id, code: f.code, project_key: f.code, name: f.code, description: '', client_name: 'CERT', status: 'BORRADOR', organization_id: organization, manager_id: manager, created_at: now.toISOString(), updated_at: now.toISOString() } as ProjectEntity,
      snapshot,
      planning: planningState,
      teamConfig,
      accounts,
      teamRoles: [{ id: randomUUID(), project_id: f.id, user_id: dev, role_id: 6, role_code: 'PU-06', is_lead: false, status: 'ACTIVE', assigned_at: now.toISOString(), updated_at: now.toISOString() }],
      officialPhases: [],
      officialMilestones: [],
      officialDeliverables: [],
      officialEcs: [{ id: f.ecs, code: ecsCode, name: 'Documento ACT-10', item_type: 'DOCUMENT', file_path: 'docs/requisito.md' }],
      items,
    });
    await db.query(
      'INSERT INTO traceflow.project_deliverables_revision(id,project_id,snapshot_id,planning_revision_id,team_revision_id,base_version,version,config,content_hash,actor_id) VALUES($1,$2,$3,$4,$5,0,1,$6,$7,$8)',
      [f.deliverables, f.id, f.snapshot, f.plan, f.team, JSON.stringify(delivNorm.config), delivNorm.hash, manager],
    );

    const fullName = `${owner}/${f.repo}`;
    const gitConfig: PersistedGitHubConfig = {
      installationId,
      accountLogin: owner,
      repoId: f.repoId,
      repoOwner: owner,
      repoName: f.repo,
      repoFullName: fullName,
      repoDefaultBranch: branch,
      repoVisibility: 'private',
      repoPermissions: repoPayload(f.repo, f.repoId).permissions,
      repoEmptyAtEvaluation: false,
      existingBranchesSample: [branch],
      strategy: 'GITHUB_FLOW',
      primaryBranch: branch,
      proposedBranches: [],
      sourceSnapshotId: f.snapshot,
      sourceSnapshotVersion: 1,
      sourceDeliverablesRevisionId: f.deliverables,
      sourceDeliverablesVersion: 1,
    };
    const gitHash = computeGitConfigHash(gitConfig);
    await db.query(
      "INSERT INTO traceflow.github_integration(id,project_id,integration_mode,repo_owner,repo_name,repo_full_name,github_repo_id,installation_id,default_branch,permissions,validation_status) VALUES($1,$2,'LINK_EXISTING',$3,$4,$5,$6,$7,$8,$9,'VALIDATED')",
      [f.github, f.id, owner, f.repo, fullName, f.repoId, installationId, branch, JSON.stringify(gitConfig.repoPermissions)],
    );
    await db.query(
      'INSERT INTO traceflow.project_github_config_revision(id,project_id,snapshot_id,deliverables_revision_id,github_integration_id,base_version,version,installation_id,github_repo_id,repo_full_name,config,content_hash,actor_id) VALUES($1,$2,$3,$4,$5,0,1,$6,$7,$8,$9,$10,$11)',
      [f.revision, f.id, f.snapshot, f.deliverables, f.github, installationId, f.repoId, fullName, JSON.stringify(gitConfig), gitHash, manager],
    );
    await audit.logEvent(
      {
        eventCode: 'PROJECT_GIT_CONFIG_CONFIRMED',
        actorUserId: manager,
        actorRole: 'PU-09',
        operation: 'CONFIRM_GIT_CONFIG',
        entityName: 'project_github_config_revision',
        entityId: f.revision,
        projectId: f.id,
        resultStatus: 'SUCCESS',
        payloadDiff: { githubIntegrationId: f.github, contentHash: gitHash, simulatedMode: false, realLinkAccredited: true },
      },
      db,
    );
    await db.query(
      "INSERT INTO traceflow.github_event(delivery_id,event_type,installation_id,github_repo_id,project_id,payload,processing_status,correlation_status,attempts,processed_at) VALUES($1,'push',$2,$3,$4,$5::jsonb,'PROCESSED','AUTORIZADO',1,NOW())",
      [`act10-${tag}-${f.repo}`, installationId, f.repoId, f.id, JSON.stringify({ repository: { id: f.repoId, full_name: fullName } })],
    );
  }

  beforeAll(async () => {
    const runtime = requireCertRuntime();
    expect(process.env.TRACEFLOW_CERT_NONDESTRUCTIVE).toBe('true');
    expect(process.env.ALLOW_DESTRUCTIVE_DATABASE_RESET).toBe('false');
    db = new pg.Client({ ...certAdminConfig(), database: CERT_DATABASE });
    await db.connect();
    await assertCertServer(db, CERT_DATABASE);
    await assertCertLease(db, runtime.lockPid, runtime.appUser);
    initialAuditHashes = await verifyAuditChain();

    const role = quoteSqlIdentifier(runtime.appUser);
    await db.query(
      `GRANT CONNECT, TEMP ON DATABASE ${quoteSqlIdentifier(CERT_DATABASE)} TO ${role}; ` +
        `GRANT USAGE ON SCHEMA traceflow TO ${role}; ` +
        `GRANT SELECT ON ALL TABLES IN SCHEMA traceflow TO ${role}; ` +
        `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA traceflow TO ${role}; ` +
        `GRANT INSERT, UPDATE ON traceflow.user_session, traceflow.project, traceflow.project_setup, traceflow.change_request, traceflow.github_integration TO ${role}; ` +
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
    setWriteEvidence(true);
    vi.stubGlobal('fetch', async (input: Parameters<typeof fetch>[0], options?: RequestInit) => fakeGitHub(input, options));

    app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new HttpExceptionFilter());
    app.use(cookieParser());
    await app.listen(0, '127.0.0.1');
    expect(app.get('IGitHubApiClient')).toBeInstanceOf(HttpGitHubApiClient);

    const passHash = await app.get(AuthService).hashPassword(password);
    const templateId = `cert-act10-${tag}`;
    await db.query('BEGIN');
    try {
      await db.query("INSERT INTO traceflow.organization(id,code,name,slug) VALUES($1,$2,'Organización CERT ACT-10',$3)", [
        organization,
        `ORG-A10-${tag}`,
        `a10-${tag}`,
      ]);
      for (const [idx, [name, u]] of Object.entries(subjects).entries()) {
        await db.query(
          'INSERT INTO traceflow.app_user(id,code,username,email,password_hash,full_name,can_create_projects) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [u.id, `USR-A10-${tag}-${idx}`, `a10-${tag}-${idx}`, email(name as Actor), passHash, `CERT ${name}`, u.canCreate],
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
        "INSERT INTO traceflow.methodology_template(id,code,name,version,category,planning_model,description,historical_mapping,content_hash,is_active) VALUES($1,$2,'SCRUM Confirmada ACT-10','1','AGIL','TIMEBOXED_SPRINTS','Fixture CERT ACT-10','SCRUM',$3,false)",
        [templateId, `CERT-A10-${tag}`, sha(templateId)],
      );
      const auditSvc = app.get(AuditService);
      await seedFullProject(fixtures.rollback, templateId, auditSvc, true);
      await seedFullProject(fixtures.concurrent, templateId, auditSvc, true);
      await seedFullProject(fixtures.unconfirmedMeth, templateId, auditSvc, false);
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
      const role = quoteSqlIdentifier(requireCertRuntime().appUser);
      await db.query(`REVOKE ALL ON DATABASE ${quoteSqlIdentifier(CERT_DATABASE)} FROM ${role}`).catch(() => undefined);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      if (db) await db.end();
    }
  });

  it('expone la metodología confirmada en GET /projects y omite borradores no confirmados', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/projects?organizationId=${organization}`)
      .set('Cookie', cookies.get('manager')!)
      .expect(200);
    const byCode = new Map((res.body.data as any[]).map((p) => [p.code, p]));
    expect(byCode.get(fixtures.concurrent.code)?.methodology_type).toBe('SCRUM Confirmada ACT-10');
    expect(byCode.get(fixtures.unconfirmedMeth.code)?.methodology_type).toBeNull();
  });

  it('garantiza rollback transaccional íntegro ante fallo de auditoría sin mutar estado ni DA-04', async () => {
    const auditService = app.get(AuditService);
    const spy = vi.spyOn(auditService, 'logEvent').mockRejectedValueOnce(new Error('SIMULATED_AUDIT_TX_FAILURE'));

    const res = await request(app.getHttpServer())
      .post(`/api/v1/projects/${fixtures.rollback.code}/activate`)
      .set('Cookie', cookies.get('manager')!);
    expect(res.status).toBe(500);
    spy.mockRestore();

    const { rows: [prjRow] } = await db.query('SELECT status FROM traceflow.project WHERE id=$1', [fixtures.rollback.id]);
    const { rows: [setupRow] } = await db.query('SELECT wizard_completed, wizard_step, draft_payload FROM traceflow.project_setup WHERE project_id=$1', [fixtures.rollback.id]);
    const { rows: [audRow] } = await db.query(
      "SELECT COUNT(*)::int AS cnt FROM traceflow.audit_log WHERE project_id=$1 AND event_code='EVT-PRJ-SCM-ACTIVATED'",
      [fixtures.rollback.id],
    );
    expect(prjRow.status).toBe('BORRADOR');
    expect(setupRow.wizard_completed).toBe(false);
    expect(setupRow.wizard_step).toBe(4);
    expect(setupRow.draft_payload?.da04).toBeUndefined();
    expect(audRow.cnt).toBe(0);
  });

  it('serializa activaciones concurrentes (FOR UPDATE) con un único evento SHA-256, y aplica DA-06 y degradación live', async () => {
    const [resA, resB] = await Promise.all([
      request(app.getHttpServer()).post(`/api/v1/projects/${fixtures.concurrent.code}/activate`).set('Cookie', cookies.get('manager')!),
      request(app.getHttpServer()).post(`/api/v1/projects/${fixtures.concurrent.code}/activate`).set('Cookie', cookies.get('manager')!),
    ]);
    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);
    const idempotentFlags = [Boolean(resA.body.data.wasIdempotent), Boolean(resB.body.data.wasIdempotent)].sort();
    expect(idempotentFlags).toEqual([false, true]);

    const { rows: [audCount] } = await db.query(
      "SELECT COUNT(*)::int AS cnt, MIN(actor_role) AS actor_role, MIN(payload_diff->>'newStatus') AS new_status FROM traceflow.audit_log WHERE project_id=$1 AND event_code='EVT-PRJ-SCM-ACTIVATED'",
      [fixtures.concurrent.id],
    );
    expect(audCount.cnt).toBe(1);
    expect(audCount.actor_role).toBe('PU-09');
    expect(audCount.new_status).toBe('ACTIVO');

    // Degradación operativa por expiración de evidencia UPDATE_REF en proyecto ya ACTIVO
    setWriteEvidence(false);
    try {
      const degraded = await request(app.getHttpServer())
        .get(`/api/v1/projects/${fixtures.concurrent.code}/setup/activation-eligibility`)
        .set('Cookie', cookies.get('manager')!)
        .expect(200);
      expect(degraded.body.data.overallEligible).toBe(false);
      expect(degraded.body.data.impediments.some((i: any) => i.key === 'github')).toBe(true);

      await request(app.getHttpServer())
        .post(`/api/v1/projects/${fixtures.concurrent.code}/activate`)
        .set('Cookie', cookies.get('manager')!)
        .expect(412);
    } finally {
      setWriteEvidence(true);
    }

    // Bloqueo dinámico DA-06 al suspender membresía organizacional
    await db.query("UPDATE traceflow.organization_member SET status='SUSPENDED' WHERE organization_id=$1 AND user_id=$2", [
      organization,
      subjects.manager.id,
    ]);
    try {
      await request(app.getHttpServer())
        .get(`/api/v1/projects/${fixtures.concurrent.code}/setup/activation-eligibility`)
        .set('Cookie', cookies.get('manager')!)
        .expect(403);
      await request(app.getHttpServer())
        .post(`/api/v1/projects/${fixtures.concurrent.code}/activate`)
        .set('Cookie', cookies.get('manager')!)
        .expect(403);
    } finally {
      await db.query("UPDATE traceflow.organization_member SET status='ACTIVE' WHERE organization_id=$1 AND user_id=$2", [
        organization,
        subjects.manager.id,
      ]);
    }

    const finalHashes = await verifyAuditChain();
    expect(finalHashes.slice(0, initialAuditHashes.length)).toEqual(initialAuditHashes);
  });
});
