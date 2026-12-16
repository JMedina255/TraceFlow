import 'reflect-metadata';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { quoteSqlIdentifier } from '../src/common/guards/test-isolation.guard.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { validateAndNormalizeDeliverablesConfig } from '../src/modules/projects/deliverables/validate-deliverables.js';
import type { DeliverableConfigItem } from '../src/modules/projects/deliverables/validate-deliverables.js';
import type { ProjectMethodologySnapshotEntity } from '../src/modules/projects/mimcp/persistence/methodology-persistence.types.js';
import { calendarDay } from '../src/modules/projects/planning/shared/schedule.js';
import { validatePlanning } from '../src/modules/projects/planning/validate-planning.js';
import type { PlanningState, TeamConfigurationState } from '../src/modules/projects/project-planning.repository.js';
import type { ProjectEntity } from '../src/modules/projects/projects.repository.js';
import type { ProjectDirectoryAccount } from '../src/modules/users/users.repository.js';
import { assertCertLease, assertCertServer, certAdminConfig, CERT_DATABASE, requireCertRuntime } from './helpers/cert-target.js';

const scenarios = ['ready', 'noSnapshot', 'draftPlan', 'stalePlan', 'dependency', 'draftDeliverables',
  'staleDeliverables', 'missingGate', 'missingBaseline', 'optionalBaseline', 'missingActivity', 'foreignEcs', 'movedEcs',
  'missingRaci'] as const;
type Scenario = typeof scenarios[number];
const sha = (value: string) => createHash('sha256').update(value).digest('hex');

describe('ACT-03 · elegibilidad de metodología, planificación y entregables en CERT', { timeout: 40000 }, () => {
  const tag = randomBytes(5).toString('hex');
  const organization = randomUUID();
  const external = randomUUID();
  const password = randomBytes(32).toString('hex');
  const identities = {
    manager: { id: randomUUID(), role: 9, org: organization, membership: 'OWNER' },
    dev: { id: randomUUID(), role: 6, org: organization, membership: 'MEMBER' },
    admin: { id: randomUUID(), role: 8, org: organization, membership: 'ADMIN' },
    peer: { id: randomUUID(), role: 9, org: organization, membership: 'ADMIN' },
    externalManager: { id: randomUUID(), role: 9, org: external, membership: 'OWNER' },
  };
  type Actor = keyof typeof identities;
  const userIds = Object.values(identities).map(user => user.id);
  const email = (actor: Actor) => `act03-${tag}-${actor}@example.invalid`;
  const cookies = new Map<Actor, string>();
  const templateId = 'cert-act03-' + tag;
  const methodologyCode = 'CERT-ACT03-' + tag;
  const foreignProjectId = randomUUID();
  const foreignEcsId = randomUUID();
  const fixtures = Object.fromEntries(scenarios.map((scenario, index) => [scenario, {
    id: randomUUID(), code: `PRJ-A03-${tag.toUpperCase()}-${index}`, snapshot: randomUUID(),
    plan: randomUUID(), team: randomUUID(), deliverables: randomUUID(), ecs: randomUUID(),
  }])) as Record<Scenario, {
    id: string; code: string; snapshot: string; plan: string; team: string; deliverables: string; ecs: string;
  }>;
  const projectIds = [...Object.values(fixtures).map(project => project.id), foreignProjectId];
  let db: pg.Client;
  let app: INestApplication;
  let seeded = false;
  let priorAudit: string[];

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

  async function createProject(id: string, code: string, ownerOrg: string, manager: string) {
    await db.query(
      "INSERT INTO traceflow.project(id,code,project_key,name,client_name,organization_id,status,created_by,manager_id) " +
      "VALUES($1,$2,$2,'Elegibilidad ACT-03','CERT',$3,'BORRADOR',$4,$4)", [id, code, ownerOrg, manager],
    );
  }

  async function createEcs(projectId: string, ecsId: string, filePath: string) {
    await db.query(
      "INSERT INTO traceflow.config_item(id,project_id,code,name,item_type,file_path,sha256_checksum) " +
      "VALUES($1,$2,'ECS-ACT03','Documento técnico','DOCUMENT',$3,$4)", [ecsId, projectId, filePath, sha(filePath)],
    );
  }

  async function seedProject(scenario: Scenario) {
    const fixture = fixtures[scenario];
    const manager = identities.manager.id;
    const dev = identities.dev.id;
    const now = new Date();
    await createProject(fixture.id, fixture.code, organization, manager);
    await db.query(
      'INSERT INTO traceflow.project_setup(project_id,team_completed,methodology_completed,validation_completed,wizard_step,last_saved_by) ' +
      'VALUES($1,true,true,true,4,$2)', [fixture.id, manager],
    );
    if (scenario === 'noSnapshot') {
      await db.query("INSERT INTO traceflow.project_methodology(project_id,methodology_type) VALUES($1,'SCRUM')", [fixture.id]);
      return;
    }

    const gate = {
      id: randomUUID(), milestoneCode: 'HITO-REQ', milestoneName: 'Compuerta de requisitos', description: '',
      phaseCode: 'FASE-REQ', targetDate: '2026-12-21', isFormalGate: true, requiredDeliverables: ['DEL-GATE'], dependencies: [],
    };
    const catalog = ['DEL-GATE', 'DEL-BASE', 'DEL-OPT'].map(code => ({
      id: randomUUID(), deliverableCode: code, deliverableName: code, description: '',
      phaseCode: gate.phaseCode, candidateEcsType: 'DOCUMENTO' as const, suggestedPath: '',
      isBaselineItem: code === 'DEL-BASE', estimatedDueDate: '2026-12-20', responsibleRole: 'DEVELOPER',
      raci: { accountable: 'PROJECT_LEAD', responsible: ['DEVELOPER'], consulted: [], informed: [] },
    }));
    const phase = {
      id: randomUUID(), phaseCode: gate.phaseCode, phaseName: 'Requisitos', description: '', relativeOrder: 1,
      startDate: '2026-12-16', endDate: '2026-12-23', durationDays: 8, durationPercentage: 100,
      isConcurrent: false, dependencies: [], milestones: [gate], deliverables: catalog,
    };
    const snapshot: ProjectMethodologySnapshotEntity = {
      id: fixture.snapshot, projectId: fixture.id, templateId, snapshotVersion: 1, projectCode: fixture.code,
      methodologyCode, planningModel: 'TIMEBOXED_SPRINTS',
      parameters: { startDate: phase.startDate, endDate: phase.endDate, totalDurationDays: 8, teamSize: 2, requiresFormalCCB: true },
      planSummary: {}, phasesSnapshot: [phase], milestonesSnapshot: [gate], deliverablesSnapshot: catalog,
      suggestedEcsSnapshot: [], rolesSnapshot: [], wbsSnapshot: [], scmGovernanceSnapshot: {},
      deterministicHash: sha(fixture.snapshot), isCurrent: true, createdBy: manager, createdAt: now,
    };
    await db.query(
      'INSERT INTO traceflow.project_methodology_snapshot(id,project_id,template_id,project_code,methodology_code,planning_model,' +
      'parameters,plan_summary,phases_snapshot,milestones_snapshot,deliverables_snapshot,suggested_ecs_snapshot,roles_snapshot,' +
      'wbs_snapshot,scm_governance_snapshot,deterministic_hash,created_by) ' +
      "VALUES($1,$2,$3,$4,$5,$6,$7,'{}',$8,$9,$10,'[]','[]','[]','{}',$11,$12)",
      [fixture.snapshot, fixture.id, templateId, fixture.code, methodologyCode, snapshot.planningModel,
        JSON.stringify(snapshot.parameters), JSON.stringify([phase]), JSON.stringify([gate]), JSON.stringify(catalog),
        snapshot.deterministicHash, manager],
    );
    await db.query(
      "INSERT INTO traceflow.project_methodology(project_id,methodology_type,current_snapshot_id,active_template_id) VALUES($1,'SCRUM',$2,$3)",
      [fixture.id, fixture.snapshot, templateId],
    );
    const first = {
      code: 'ACT-' + randomUUID(), name: 'Preparar requisitos', phaseCode: phase.phaseCode,
      requestedStart: calendarDay(phase.startDate), duration: 1, dependencies: [],
    };
    const second = { ...first, code: 'ACT-' + randomUUID(), name: 'Revisar requisitos', dependencies: [first.code] };
    const original = validatePlanning(snapshot, [first, second]);
    const oldPlanId = scenario === 'stalePlan' ? randomUUID() : fixture.plan;
    const activities = original.activities.map(activity => scenario === 'dependency' && activity.code === second.code
      ? { ...activity, dependencies: ['ACT-AUSENTE'] } : activity);
    await db.query(
      'INSERT INTO traceflow.project_planning_revision(id,snapshot_id,base_version,version,activities,content_hash,actor_id) ' +
      'VALUES($1,$2,0,$3,$4,$5,$6)',
      [oldPlanId, fixture.snapshot, scenario === 'draftPlan' ? null : 1, JSON.stringify(activities), original.hash, manager],
    );
    if (scenario === 'stalePlan') {
      const newer = validatePlanning(snapshot, [first, { ...second, duration: 2 }]);
      await db.query(
        'INSERT INTO traceflow.project_planning_revision(id,snapshot_id,base_version,version,activities,content_hash,actor_id) ' +
        'VALUES($1,$2,1,2,$3,$4,$5)', [fixture.plan, fixture.snapshot, JSON.stringify(newer.activities), newer.hash, manager],
      );
    }
    if (scenario === 'draftPlan') return;
    const planning: PlanningState = {
      snapshotId: fixture.snapshot, draft: null, confirmed: {
        id: oldPlanId, snapshotId: fixture.snapshot, baseVersion: 0, version: 1, activities: original.activities,
        contentHash: original.hash, actorId: manager, updatedAt: now.toISOString(),
      },
    };
    await db.query("INSERT INTO traceflow.project_team_role(project_id,user_id,role_id,status) VALUES($1,$2,6,'ACTIVE')",
      [fixture.id, dev]);
    const config = {
      assignments: [{ userId: dev, roleCodes: ['PU-06' as const], functionalTitle: '', responsibilityIds: [],
        customResponsibility: '', activityCodes: [], deliverableLinks: [] }],
      invitations: [],
      coverage: { evaluationStatus: 'EVALUATED' as const, pendingMandatoryResponsibilities: [], pendingDeliverables: [],
        coveredActivitiesCount: 0, totalActivitiesCount: 2 },
    };
    await db.query(
      'INSERT INTO traceflow.project_team_revision(id,project_id,snapshot_id,planning_revision_id,base_version,version,config,content_hash,actor_id) ' +
      'VALUES($1,$2,$3,$4,0,1,$5,$6,$7)', [fixture.team, fixture.id, fixture.snapshot, oldPlanId, JSON.stringify(config), sha(fixture.team), manager],
    );
    const teamConfig: TeamConfigurationState = {
      snapshotId: fixture.snapshot, planningRevisionId: oldPlanId, draft: null, revalidation: { required: false, reasons: [] },
      confirmed: { id: fixture.team, projectId: fixture.id, snapshotId: fixture.snapshot, planningRevisionId: oldPlanId,
        baseVersion: 0, version: 1, config, contentHash: sha(fixture.team), actorId: manager, updatedAt: now.toISOString() },
    };
    const items: DeliverableConfigItem[] = catalog.filter(item => scenario !== 'missingBaseline' || !item.isBaselineItem)
      .map(item => ({
        key: 'SNAPSHOT_PROPOSAL:' + item.deliverableCode,
        code: item.deliverableCode, name: item.deliverableName, description: '', origin: 'SNAPSHOT_PROPOSAL',
        requirement: item.deliverableCode === 'DEL-GATE' ? 'MANDATORY_GATE'
          : item.isBaselineItem && scenario !== 'optionalBaseline' ? 'MANDATORY_BASELINE' : 'OPTIONAL',
        isMandatory: item.deliverableCode === 'DEL-GATE' || (item.isBaselineItem && scenario !== 'optionalBaseline'),
        ecsType: 'DOCUMENTO', phaseCode: gate.phaseCode, dueDate: item.estimatedDueDate, suggestedPath: '',
        milestoneCodes: item.deliverableCode === 'DEL-GATE' ? [gate.milestoneCode] : [],
        activityCodes: item.deliverableCode === 'DEL-GATE' ? [second.code] : [],
        accountableUserId: item.deliverableCode === 'DEL-OPT' ? '' : manager,
        responsibleUserId: item.deliverableCode === 'DEL-OPT' || (item.deliverableCode === 'DEL-GATE' && scenario === 'missingRaci') ? '' : dev,
        ecsMode: item.deliverableCode === 'DEL-GATE' ? 'OFFICIAL' : 'NONE', ecsCode: '', ecsName: '',
        ecsItemType: '', ecsPath: '', officialEcsId: item.deliverableCode === 'DEL-GATE' ? fixture.ecs : null,
        officialDeliverableId: null,
      }));
    const oldEcs = { id: fixture.ecs, code: 'ECS-ACT03', name: 'Documento técnico', item_type: 'DOCUMENT', file_path: 'docs/requisitos.md' };
    await createEcs(fixture.id, fixture.ecs, scenario === 'movedEcs' ? 'docs/requisitos-v2.md' : oldEcs.file_path);
    const project: ProjectEntity = { id: fixture.id, code: fixture.code, project_key: fixture.code, name: 'ACT-03',
      description: '', client_name: 'CERT', status: 'BORRADOR', organization_id: organization, manager_id: manager,
      created_at: now.toISOString(), updated_at: now.toISOString() };
    const accounts: ProjectDirectoryAccount[] = [
      { id: manager, code: 'MANAGER', name: 'Jefe', position: null, profiles: ['PU-09'], accountActive: true, membershipActive: true, projectAssigned: false },
      { id: dev, code: 'DEV', name: 'Desarrollador', position: null, profiles: ['PU-06'], accountActive: true, membershipActive: true, projectAssigned: false },
    ];
    const normalized = validateAndNormalizeDeliverablesConfig({
      project, snapshot, planning, teamConfig, accounts, teamRoles: [], officialPhases: [], officialMilestones: [],
      officialDeliverables: [], officialEcs: [oldEcs], items,
    });
    const persistedItems = normalized.config.items.flatMap(item => {
      if (item.code !== 'DEL-GATE') return [item];
      if (scenario === 'missingGate') return [];
      if (scenario === 'foreignEcs') return [{ ...item, officialEcsId: foreignEcsId }];
      if (scenario === 'missingActivity') return [{ ...item, activityCodes: ['ACT-AUSENTE'] }];
      return [item];
    });
    await db.query(
      'INSERT INTO traceflow.project_deliverables_revision(id,project_id,snapshot_id,planning_revision_id,team_revision_id,' +
      'base_version,version,config,content_hash,actor_id) VALUES($1,$2,$3,$4,$5,0,$6,$7,$8,$9)',
      [fixture.deliverables, fixture.id, fixture.snapshot, oldPlanId, scenario === 'staleDeliverables' ? null : fixture.team,
        scenario === 'draftDeliverables' ? null : 1, JSON.stringify({ ...normalized.config, items: persistedItems }), normalized.hash, manager],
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
    priorAudit = await auditChain();
    const role = quoteSqlIdentifier(runtime.appUser);
    await db.query(
      'GRANT USAGE ON SCHEMA traceflow TO ' + role + '; GRANT SELECT ON ALL TABLES IN SCHEMA traceflow TO ' + role +
      '; GRANT INSERT,UPDATE ON traceflow.user_session TO ' + role +
      '; GRANT EXECUTE ON FUNCTION traceflow.append_audit_log TO ' + role,
    );
    Object.assign(process.env, { GITHUB_CLIENT_MODE: 'mock', ALLOW_MOCK_GITHUB: 'true', GITHUB_WEBHOOK_SECRET: '' });
    app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    await app.listen(0, '127.0.0.1');
    const hash = await app.get(AuthService).hashPassword(password);
    await db.query('BEGIN');
    try {
      await db.query(
        'INSERT INTO traceflow.methodology_template(id,code,name,version,category,planning_model,description,historical_mapping,content_hash,is_active) ' +
        "VALUES($1,$2,'Plantilla sintética ACT-03','1','AGIL','TIMEBOXED_SPRINTS','Fixture de CERT','SCRUM',$3,false)",
        [templateId, methodologyCode, sha(templateId)],
      );
      for (const [index, org] of [organization, external].entries()) {
        await db.query("INSERT INTO traceflow.organization(id,code,name,slug) VALUES($1,$2,'Organización CERT ACT-03',$3)",
          [org, `ORG-A03-${tag}-${index}`, `a03-${tag}-${index}`]);
      }
      for (const [index, [name, user]] of Object.entries(identities).entries()) {
        await db.query('INSERT INTO traceflow.app_user(id,code,username,email,password_hash,full_name) VALUES($1,$2,$3,$4,$5,$6)',
          [user.id, `USR-A03-${tag}-${index}`, `a03-${tag}-${index}`, email(name as Actor), hash, 'CERT ACT-03 ' + name]);
        await db.query('INSERT INTO traceflow.user_role_assignment(user_id,role_id,is_primary) VALUES($1,$2,true)',
          [user.id, user.role]);
        await db.query('INSERT INTO traceflow.organization_member(organization_id,user_id,role_in_org) VALUES($1,$2,$3)',
          [user.org, user.id, user.membership]);
      }
      await createProject(foreignProjectId, `PRJ-A03-${tag.toUpperCase()}-EXT`, external, identities.externalManager.id);
      await createEcs(foreignProjectId, foreignEcsId, 'docs/externo.md');
      for (const scenario of scenarios) await seedProject(scenario);
      await db.query('COMMIT');
      seeded = true;
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
    for (const actor of ['manager', 'admin', 'peer', 'externalManager'] as const) {
      const response = await request(app.getHttpServer()).post('/api/v1/auth/login')
        .send({ email: email(actor), password }).expect(200);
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
      if (db) await db.end();
    }
  });

  async function persistedState() {
    const { rows: [state] } = await db.query(
      "SELECT (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM traceflow.project t WHERE id=ANY($1::uuid[])) AS projects," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY project_id) FROM traceflow.project_setup t WHERE project_id=ANY($1::uuid[])) AS setup," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM traceflow.project_methodology t WHERE project_id=ANY($1::uuid[])) AS pointers," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM traceflow.project_methodology_snapshot t WHERE project_id=ANY($1::uuid[])) AS snapshots," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM traceflow.project_planning_revision t JOIN traceflow.project_methodology_snapshot s " +
      "ON s.id=t.snapshot_id WHERE s.project_id=ANY($1::uuid[])) AS planning," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM traceflow.project_team_revision t WHERE project_id=ANY($1::uuid[])) AS team," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM traceflow.project_deliverables_revision t WHERE project_id=ANY($1::uuid[])) AS deliverables," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM traceflow.config_item t WHERE project_id=ANY($1::uuid[])) AS ecs," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM traceflow.user_session t WHERE user_id=ANY($2::uuid[])) AS sessions," +
      "(SELECT curr_log_hash FROM traceflow.audit_log ORDER BY sequence_number DESC LIMIT 1) AS audit", [projectIds, userIds],
    );
    return state;
  }

  async function check(scenario: Scenario, status: number, actor: Actor | null = 'manager') {
    const before = await persistedState();
    const call = request(app.getHttpServer()).get(`/api/v1/projects/${fixtures[scenario].code}/setup/methodology-eligibility`);
    if (actor) call.set('Cookie', cookies.get(actor)!);
    const response = await call.expect(status);
    expect(await persistedState()).toEqual(before);
    return response.body;
  }

  it('acepta el conjunto vigente con dependencias, compuerta, línea base, RACI y ECS oficial', async () => {
    const fixture = fixtures.ready;
    expect((await check('ready', 200)).data).toEqual({
      eligible: true, projectId: fixture.id, snapshotId: fixture.snapshot, planningRevisionId: fixture.plan,
      teamRevisionId: fixture.team, deliverablesRevisionId: fixture.deliverables, requiredDeliverables: 2,
    });
  });

  it.each([
    ['noSnapshot', 'METHODOLOGY_UNCONFIRMED'],
    ['draftPlan', 'PLANNING_UNCONFIRMED'],
    ['stalePlan', 'TEAM_REVALIDATION_REQUIRED'],
    ['dependency', 'PLANNING_INCONSISTENT'],
    ['draftDeliverables', 'DELIVERABLES_UNCONFIRMED'],
    ['staleDeliverables', 'DELIVERABLES_REVALIDATION_REQUIRED'],
    ['missingGate', 'DELIVERABLES_REVALIDATION_REQUIRED'],
    ['missingBaseline', 'DELIVERABLES_INCONSISTENT'],
    ['optionalBaseline', 'DELIVERABLES_INCONSISTENT'],
    ['missingActivity', 'DELIVERABLES_INCONSISTENT'],
    ['foreignEcs', 'DELIVERABLES_REVALIDATION_REQUIRED'],
    ['movedEcs', 'DELIVERABLES_INCONSISTENT'],
    ['missingRaci', 'TEAM_RACI_INCOMPLETE'],
  ] as const)('rechaza %s con 412 y %s', async (scenario, code) => {
    expect(await check(scenario, 412)).toMatchObject({ code });
  });

  it('devuelve 403 a PU-08, al PU-09 no responsable y al PU-09 de otra organización', async () => {
    for (const actor of ['admin', 'peer', 'externalManager'] as const) await check('ready', 403, actor);
    await check('ready', 401, null);
    await db.query("UPDATE traceflow.organization_member SET status='SUSPENDED' WHERE user_id=$1", [identities.manager.id]);
    await check('ready', 403);
    await db.query("UPDATE traceflow.organization_member SET status='ACTIVE' WHERE user_id=$1", [identities.manager.id]);
    await check('ready', 200);
  });

  it('preserva la cadena SHA-256 y registra únicamente los inicios de sesión de la fixture', async () => {
    const final = await auditChain();
    expect(final.slice(0, priorAudit.length)).toEqual(priorAudit);
    expect(final).toHaveLength(priorAudit.length + cookies.size);
  });
});
