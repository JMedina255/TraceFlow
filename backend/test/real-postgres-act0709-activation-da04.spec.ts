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
import { validatePlanning } from '../src/modules/projects/planning/validate-planning.js';
import { calendarDay } from '../src/modules/projects/planning/shared/schedule.js';
import type { ProjectMethodologySnapshotEntity } from '../src/modules/projects/mimcp/persistence/methodology-persistence.types.js';
import type { ProjectEntity } from '../src/modules/projects/projects.repository.js';
import { validateAndNormalizeTeamConfig } from '../src/modules/projects/team/validate-team.js';
import type { ProjectDirectoryAccount } from '../src/modules/users/users.repository.js';
import { assertCertLease, assertCertServer, certAdminConfig, CERT_DATABASE, requireCertRuntime } from './helpers/cert-target.js';

const sha = (value: string) => createHash('sha256').update(value).digest('hex');

describe('ACT-07 / ACT-09 · activación SCM, DA-04, idempotencia, RFC y revocación en CERT', { timeout: 60000 }, () => {
  const tag = randomBytes(5).toString('hex');
  const organization = randomUUID();
  const externalOrg = randomUUID();
  const password = randomBytes(32).toString('hex');
  const webhookSecret = randomBytes(32).toString('hex');
  const installationId = randomInt(400_000_000_000, 490_000_000_000);
  const accountId = randomInt(500_000_000_000, 590_000_000_000);
  const firstRepoId = randomInt(600_000_000_000, 690_000_000_000);
  const owner = 'cert-a0709-' + tag;
  const branch = 'rama-cert';
  const permissions = { metadata: 'read', contents: 'write', pull_requests: 'read' };

  const subjects = {
    manager: { id: randomUUID(), role: 9, org: organization, membership: 'OWNER', canCreate: true },
    requester: { id: randomUUID(), role: 1, org: organization, membership: 'MEMBER', canCreate: false },
    dev: { id: randomUUID(), role: 6, org: organization, membership: 'MEMBER', canCreate: false },
    admin: { id: randomUUID(), role: 8, org: organization, membership: 'ADMIN', canCreate: false },
    foreign: { id: randomUUID(), role: 9, org: externalOrg, membership: 'OWNER', canCreate: true },
  };
  type Actor = keyof typeof subjects;
  const userIds = Object.values(subjects).map((u) => u.id);
  const email = (actor: Actor) => `act0709-${tag}-${actor}@example.invalid`;
  const cookies = new Map<Actor, string>();

  const fixtures = {
    ready: {
      id: randomUUID(),
      code: `PRJ-A0709-${tag.toUpperCase()}-R`,
      snapshot: randomUUID(),
      plan: randomUUID(),
      team: randomUUID(),
      deliverables: randomUUID(),
      ecs: randomUUID(),
      github: randomUUID(),
      revision: randomUUID(),
      repo: 'repo-ready',
      repoId: firstRepoId,
    },
    incomplete: {
      id: randomUUID(),
      code: `PRJ-A0709-${tag.toUpperCase()}-I`,
      snapshot: randomUUID(),
      plan: randomUUID(),
      team: randomUUID(),
      deliverables: randomUUID(),
      ecs: randomUUID(),
      github: randomUUID(),
      revision: randomUUID(),
      repo: 'repo-incomplete',
      repoId: firstRepoId + 1,
    },
  };
  const projectIds = [fixtures.ready.id, fixtures.incomplete.id];
  let webhookActive = true;
  let db: pg.Client;
  let app: INestApplication;
  let seeded = false;
  let createdRfcId: string | null = null;
  let initialAuditHashes: string[] = [];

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
      throw new Error(`Transporte externo imprevisto en CERT: ${url.origin}`);
    }
    if (method === 'POST' && url.pathname === `/app/installations/${installationId}/access_tokens`) {
      return Response.json(
        {
          token: 'fixture-act0709-only',
          expires_at: new Date(Date.now() + 60 * 60_000).toISOString(),
          permissions,
        },
        { status: 201 },
      );
    }
    if (method !== 'GET') {
      throw new Error(`Mutación remota inesperada en CERT: ${method} ${url.pathname}`);
    }
    if (url.pathname === '/app') {
      return Response.json({
        id: 987654321,
        slug: 'traceflow-scm-dev',
        name: 'TraceFlow-SCM-Dev',
        permissions,
        events: ['push', 'pull_request'],
      });
    }
    if (url.pathname === '/app/hook/config') {
      if (!webhookActive) return Response.json({}, { status: 404 });
      return Response.json({
        url: 'https://webhook.example.invalid/api/v1/github/webhook',
        content_type: 'json',
        insecure_ssl: '0',
        secret: '********',
      });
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
      return Response.json({
        repositories: [
          repoPayload(fixtures.ready.repo, fixtures.ready.repoId),
          repoPayload(fixtures.incomplete.repo, fixtures.incomplete.repoId),
        ],
      });
    }
    for (const fixture of Object.values(fixtures)) {
      const repoPath = `/repos/${owner}/${fixture.repo}`;
      if (url.pathname === repoPath) return Response.json(repoPayload(fixture.repo, fixture.repoId));
      if (url.pathname === `${repoPath}/branches/${branch}`) {
        return Response.json({ name: branch, protected: false, commit: { sha: 'c'.repeat(40) } });
      }
      if (url.pathname === `${repoPath}/rules/branches/${branch}`) {
        return Response.json([]);
      }
    }
    throw new Error(`Ruta GitHub mock no contemplada: ${url.pathname}`);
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

  async function seedFixtureProject(kind: 'ready' | 'incomplete', templateId: string, audit: AuditService) {
    const f = fixtures[kind];
    const manager = subjects.manager.id;
    const dev = subjects.dev.id;
    const now = new Date();
    const methodologyCode = `CERT-A0709-${tag}`;

    await db.query(
      "INSERT INTO traceflow.project(id,code,project_key,name,client_name,organization_id,status,created_by,manager_id) VALUES($1,$2,$2,$3,'CERT',$4,'BORRADOR',$5,$5)",
      [f.id, f.code, `Proyecto ${kind} ACT-07/09`, organization, manager],
    );
    await db.query(
      'INSERT INTO traceflow.user_project_assignment(user_id,project_id) VALUES($1,$2),($3,$2),($4,$2) ON CONFLICT DO NOTHING',
      [manager, f.id, dev, subjects.requester.id],
    );
    await db.query(
      'INSERT INTO traceflow.project_setup(project_id,wizard_step,identity_completed,team_completed,methodology_completed,github_completed,validation_completed,last_saved_by) VALUES($1,4,true,true,true,$2,true,$3)',
      [f.id, kind === 'ready', manager],
    );

    const gate = {
      id: randomUUID(),
      milestoneCode: 'HITO-REQ',
      milestoneName: 'Compuerta requisitos',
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
      [
        f.snapshot,
        f.id,
        templateId,
        f.code,
        methodologyCode,
        snapshot.planningModel,
        JSON.stringify(snapshot.parameters),
        JSON.stringify([phase]),
        JSON.stringify([gate]),
        JSON.stringify(catalog),
        snapshot.deterministicHash,
        manager,
      ],
    );
    await db.query(
      "INSERT INTO traceflow.project_methodology(project_id,methodology_type,current_snapshot_id,active_template_id) VALUES($1,'SCRUM',$2,$3)",
      [f.id, f.snapshot, templateId],
    );

    const act1 = {
      code: 'ACT-' + randomUUID(),
      name: 'Preparar especificación',
      phaseCode: phase.phaseCode,
      requestedStart: calendarDay(phase.startDate),
      duration: 1,
      dependencies: [],
    };
    const act2 = { ...act1, code: 'ACT-' + randomUUID(), name: 'Validar especificación', dependencies: [act1.code] };
    const planned = validatePlanning(snapshot, [act1, act2]);
    await db.query(
      'INSERT INTO traceflow.project_planning_revision(id,snapshot_id,base_version,version,activities,content_hash,actor_id) VALUES($1,$2,0,1,$3,$4,$5)',
      [f.plan, f.snapshot, JSON.stringify(planned.activities), planned.hash, manager],
    );

    const accounts: ProjectDirectoryAccount[] = [
      { id: manager, code: 'MGR', name: 'Jefe', position: null, profiles: ['PU-09'], accountActive: true, membershipActive: true, projectAssigned: true },
      { id: dev, code: 'DEV', name: 'Dev', position: null, profiles: ['PU-06'], accountActive: true, membershipActive: true, projectAssigned: true },
    ];
    await db.query("INSERT INTO traceflow.project_team_role(project_id,user_id,role_id,status) VALUES($1,$2,6,'ACTIVE')", [f.id, dev]);
    const planningState = {
      snapshotId: f.snapshot,
      draft: null,
      confirmed: {
        id: f.plan,
        snapshotId: f.snapshot,
        baseVersion: 0,
        version: 1,
        activities: planned.activities,
        contentHash: planned.hash,
        actorId: manager,
        updatedAt: now.toISOString(),
      },
    };
    const teamResult = validateAndNormalizeTeamConfig({
      snapshot,
      planning: planningState,
      managerId: manager,
      accounts,
      assignments: [
        {
          userId: dev,
          roleCodes: ['PU-06'],
          functionalTitle: 'Dev',
          responsibilityIds: [],
          customResponsibility: '',
          activityCodes: [act1.code, act2.code],
          deliverableLinks: [],
        },
      ],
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
      confirmed: {
        id: f.team,
        projectId: f.id,
        snapshotId: f.snapshot,
        planningRevisionId: f.plan,
        baseVersion: 0,
        version: 1,
        config: teamResult.config,
        contentHash: teamResult.hash,
        actorId: manager,
        updatedAt: now.toISOString(),
      },
    };

    const ecsCode = `ECS-A0709-${kind.toUpperCase()}-${tag.toUpperCase()}`;
    await db.query(
      "INSERT INTO traceflow.config_item(id,project_id,code,name,item_type,current_library,current_version,file_path,sha256_checksum) VALUES($1,$2,$3,'Documento Base ACT-07','DOCUMENT','MAESTRA','1.0.0','docs/requisito.md',$4)",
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
    const delivNormalized = validateAndNormalizeDeliverablesConfig({
      project: {
        id: f.id,
        code: f.code,
        project_key: f.code,
        name: f.code,
        description: '',
        client_name: 'CERT',
        status: 'BORRADOR',
        organization_id: organization,
        manager_id: manager,
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
      } as ProjectEntity,
      snapshot,
      planning: planningState,
      teamConfig,
      accounts,
      teamRoles: [{ id: randomUUID(), project_id: f.id, user_id: dev, role_id: 6, role_code: 'PU-06', is_lead: false, status: 'ACTIVE', assigned_at: now.toISOString(), updated_at: now.toISOString() }],
      officialPhases: [],
      officialMilestones: [],
      officialDeliverables: [],
      officialEcs: [{ id: f.ecs, code: ecsCode, name: 'Documento Base ACT-07', item_type: 'DOCUMENT', file_path: 'docs/requisito.md' }],
      items,
    });
    await db.query(
      'INSERT INTO traceflow.project_deliverables_revision(id,project_id,snapshot_id,planning_revision_id,team_revision_id,base_version,version,config,content_hash,actor_id) VALUES($1,$2,$3,$4,$5,0,1,$6,$7,$8)',
      [f.deliverables, f.id, f.snapshot, f.plan, f.team, JSON.stringify(delivNormalized.config), delivNormalized.hash, manager],
    );

    if (kind === 'ready') {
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
        [`act0709-${tag}-ready`, installationId, f.repoId, f.id, JSON.stringify({ repository: { id: f.repoId, full_name: fullName } })],
      );
    }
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
    vi.stubEnv(
      'GITHUB_REF_OPERATION_EVIDENCE',
      JSON.stringify([
        {
          installationId,
          repositoryId: fixtures.ready.repoId,
          ref: `refs/heads/${branch}`,
          operation: 'UPDATE_REF',
          verifiedAt: new Date(Date.now() - 1000).toISOString(),
          expiresAt: new Date(Date.now() + 900_000).toISOString(),
        },
      ]),
    );
    vi.stubGlobal('fetch', async (input: Parameters<typeof fetch>[0], options?: RequestInit) => fakeGitHub(input, options));

    app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new HttpExceptionFilter());
    app.use(cookieParser());
    await app.listen(0, '127.0.0.1');
    expect(app.get('IGitHubApiClient')).toBeInstanceOf(HttpGitHubApiClient);

    const passHash = await app.get(AuthService).hashPassword(password);
    const templateId = `cert-act0709-${tag}`;
    await db.query('BEGIN');
    try {
      for (const [idx, org] of [organization, externalOrg].entries()) {
        await db.query("INSERT INTO traceflow.organization(id,code,name,slug) VALUES($1,$2,'Organización CERT ACT-0709',$3)", [
          org,
          `ORG-A0709-${tag}-${idx}`,
          `a0709-${tag}-${idx}`,
        ]);
      }
      for (const [idx, [name, u]] of Object.entries(subjects).entries()) {
        await db.query(
          'INSERT INTO traceflow.app_user(id,code,username,email,password_hash,full_name,can_create_projects) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [u.id, `USR-A0709-${tag}-${idx}`, `a0709-${tag}-${idx}`, email(name as Actor), passHash, `CERT ${name}`, u.canCreate],
        );
        await db.query('INSERT INTO traceflow.user_role_assignment(user_id,role_id,is_primary) VALUES($1,$2,true)', [u.id, u.role]);
        await db.query('INSERT INTO traceflow.organization_member(organization_id,user_id,role_in_org) VALUES($1,$2,$3)', [
          u.org,
          u.id,
          u.membership,
        ]);
      }
      await db.query(
        "INSERT INTO traceflow.organization_github_installation(organization_id,installation_id,account_login,account_type,target_id,permissions,installed_by) VALUES($1,$2,$3,'User',$4,$5,$6)",
        [organization, installationId, owner, accountId, JSON.stringify(permissions), subjects.manager.id],
      );
      await db.query(
        "INSERT INTO traceflow.methodology_template(id,code,name,version,category,planning_model,description,historical_mapping,content_hash,is_active) VALUES($1,$2,'Plantilla ACT-0709','1','AGIL','TIMEBOXED_SPRINTS','Fixture CERT','SCRUM',$3,false)",
        [templateId, `CERT-A0709-${tag}`, sha(templateId)],
      );
      await seedFixtureProject('ready', templateId, app.get(AuditService));
      await seedFixtureProject('incomplete', templateId, app.get(AuditService));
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
          if (createdRfcId) {
            await db.query('DELETE FROM traceflow.change_request WHERE id = $1', [createdRfcId]);
          }
          await db.query("UPDATE traceflow.github_integration SET validation_status='UNLINKED' WHERE project_id=ANY($1::uuid[])", [projectIds]);
          await db.query("UPDATE traceflow.organization_github_installation SET status='SUSPENDED' WHERE installation_id=$1", [installationId]);
          await db.query('UPDATE traceflow.user_session SET is_revoked=true WHERE user_id=ANY($1::uuid[])', [userIds]);
          await db.query("UPDATE traceflow.organization_member SET status='SUSPENDED' WHERE user_id=ANY($1::uuid[])", [userIds]);
          await db.query("UPDATE traceflow.app_user SET status='INACTIVE' WHERE id=ANY($1::uuid[])", [userIds]);
          await db.query("UPDATE traceflow.organization SET status='ARCHIVED' WHERE id=ANY($1::uuid[])", [[organization, externalOrg]]);
          await db.query('COMMIT');
        } catch (err) {
          await db.query('ROLLBACK');
          throw err;
        }
      }
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      if (db) await db.end();
    }
  });

  it('aplica RBAC PU-09, SoD PU-08 y DA-06, reporta impedimentos y rechaza activación HTTP 412 sin precondiciones', async () => {
    await request(app.getHttpServer()).get(`/api/v1/projects/${fixtures.ready.code}/setup/activation-eligibility`).expect(401);
    await request(app.getHttpServer())
      .get(`/api/v1/projects/${fixtures.ready.code}/setup/activation-eligibility`)
      .set('Cookie', cookies.get('requester')!)
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/projects/${fixtures.ready.code}/activate`)
      .set('Cookie', cookies.get('admin')!)
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/projects/${fixtures.ready.code}/activate`)
      .set('Cookie', cookies.get('foreign')!)
      .expect(403);

    // Proyecto incompleto (sin integración GitHub): reporta impedimentos y bloquea activación 412 sin mutar BD
    const incompleteElig = await request(app.getHttpServer())
      .get(`/api/v1/projects/${fixtures.incomplete.code}/setup/activation-eligibility`)
      .set('Cookie', cookies.get('manager')!)
      .expect(200);
    expect(incompleteElig.body.data.overallEligible).toBe(false);
    expect(incompleteElig.body.data.impediments.some((i: any) => i.key === 'github')).toBe(true);

    const rejectActivate = await request(app.getHttpServer())
      .post(`/api/v1/projects/${fixtures.incomplete.code}/activate`)
      .set('Cookie', cookies.get('manager')!)
      .expect(412);
    expect(rejectActivate.body.code).toBe('PROJECT_ACTIVATION_PRECONDITIONS_FAILED');
    const rowAfterReject = await db.query('SELECT status FROM traceflow.project WHERE id=$1', [fixtures.incomplete.id]);
    expect(rowAfterReject.rows[0].status).toBe('BORRADOR');

    // Solicitud RFC antes de activar -> rechazado 403 DA-04
    const preRfc = await request(app.getHttpServer())
      .post('/api/v1/rfcs')
      .set('Cookie', cookies.get('requester')!)
      .send({
        projectId: fixtures.ready.code,
        targetEcsId: fixtures.ready.ecs,
        title: 'RFC previo a activación formal SCM',
        description: 'Intento de radicar RFC antes de que el proyecto transicione a ACTIVO.',
        justification: 'Validar compuerta DA-04 fail-closed previa a activación.',
        priority: 'MEDIA',
      })
      .expect(403);
    expect(preRfc.body.code).toBe('DA04_PROJECT_NOT_ACTIVE');

    // Con webhook deshabilitado en GitHub: la elegibilidad falla y bloquea activación 412
    webhookActive = false;
    try {
      await request(app.getHttpServer())
        .post(`/api/v1/projects/${fixtures.ready.code}/activate`)
        .set('Cookie', cookies.get('manager')!)
        .expect(412);
    } finally {
      webhookActive = true;
    }
  });

  it('activa proyecto a ACTIVO con DA-04, mantiene idempotencia, habilita RFC y bloquea inmediatamente tras desvincular GitHub', async () => {
    const eligRes = await request(app.getHttpServer())
      .get(`/api/v1/projects/${fixtures.ready.code}/setup/activation-eligibility`)
      .set('Cookie', cookies.get('manager')!)
      .expect(200);
    expect(eligRes.body.data).toMatchObject({
      overallEligible: true,
      alreadyActive: false,
      da04Confirmed: false,
      summary: { passedCount: 7, totalCount: 7, pendingCount: 0 },
    });

    const act1 = await request(app.getHttpServer())
      .post(`/api/v1/projects/${fixtures.ready.code}/activate`)
      .set('Cookie', cookies.get('manager')!)
      .expect(200);
    expect(act1.body.data).toMatchObject({
      activated: true,
      alreadyActive: false,
      wasIdempotent: false,
      project: { id: fixtures.ready.id, status: 'ACTIVO' },
      setup: { wizard_step: 5, wizard_completed: true, validation_completed: true, github_completed: true },
    });
    expect(act1.body.data.setup.draft_payload.da04.da04Confirmed).toBe(true);

    // Idempotencia de segunda llamada cuando sigue elegible
    const act2 = await request(app.getHttpServer())
      .post(`/api/v1/projects/${fixtures.ready.code}/activate`)
      .set('Cookie', cookies.get('manager')!)
      .expect(200);
    expect(act2.body.data).toMatchObject({ activated: true, alreadyActive: true, wasIdempotent: true });

    // Creación de RFC autorizada (PU-01 + DA-04 vigente)
    const rfcRes = await request(app.getHttpServer())
      .post('/api/v1/rfcs')
      .set('Cookie', cookies.get('requester')!)
      .send({
        projectId: fixtures.ready.code,
        targetEcsId: fixtures.ready.ecs,
        title: 'Actualización de especificación tras activación SCM',
        description: 'Cambio controlado de especificación funcional una vez activado el proyecto.',
        justification: 'Validar flujo end-to-end ACT-07 / ACT-09 con persistencia real DA-04.',
        priority: 'ALTA',
      });
    expect(rfcRes.status, JSON.stringify(rfcRes.body)).toBe(201);
    createdRfcId = rfcRes.body.data.id;
    expect(rfcRes.body.data.status).toBe('REGISTRADA');

    // Si se desactiva el webhook -> activation-eligibility reporta bloqueo inmediato y rechaza re-activación 412
    webhookActive = false;
    try {
      const degraded = await request(app.getHttpServer())
        .get(`/api/v1/projects/${fixtures.ready.code}/setup/activation-eligibility`)
        .set('Cookie', cookies.get('manager')!)
        .expect(200);
      expect(degraded.body.data.overallEligible).toBe(false);
      await request(app.getHttpServer())
        .post(`/api/v1/projects/${fixtures.ready.code}/activate`)
        .set('Cookie', cookies.get('manager')!)
        .expect(412);
    } finally {
      webhookActive = true;
    }

    // Al desvincular GitHub -> la creación de nuevas RFCs queda inmediatamente bloqueada (ACT-09)
    await request(app.getHttpServer())
      .post(`/api/v1/projects/${fixtures.ready.code}/github/unlink`)
      .set('Cookie', cookies.get('manager')!)
      .expect(201);

    const blockedAfterUnlink = await request(app.getHttpServer())
      .post('/api/v1/rfcs')
      .set('Cookie', cookies.get('requester')!)
      .send({
        projectId: fixtures.ready.code,
        targetEcsId: fixtures.ready.ecs,
        title: 'Intento post desvinculación GitHub',
        description: 'Esta solicitud debe ser bloqueada al perder el vínculo GitHub VALIDATED.',
        justification: 'Acreditar bloqueo automático por pérdida de vínculo en ACT-09.',
        priority: 'MEDIA',
      })
      .expect(403);
    expect(blockedAfterUnlink.body.code).toBe('DA04_GITHUB_UNLINKED_OR_INVALID');

    const finalAuditHashes = await verifyAuditChain();
    expect(finalAuditHashes.slice(0, initialAuditHashes.length)).toEqual(initialAuditHashes);
  });
});
