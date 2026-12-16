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
import type { NormalizedTeamAssignment } from '../src/modules/projects/team/validate-team.js';
import { assertCertLease, assertCertServer, certAdminConfig, CERT_DATABASE, requireCertRuntime } from './helpers/cert-target.js';

const cases = ['ready', 'noTeam', 'noPlanning', 'missingR', 'missingA', 'duplicateA', 'missingResponsibility',
  'staleTeam', 'staleDeliverables'] as const;
type Scenario = typeof cases[number];
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

describe('ACT-02 · elegibilidad del equipo en CERT', { timeout: 40000 }, () => {
  const tag = randomBytes(5).toString('hex');
  const organization = randomUUID();
  const otherOrganization = randomUUID();
  const password = randomBytes(32).toString('hex');
  const people = {
    manager: { id: randomUUID(), role: 9, org: organization, memberRole: 'OWNER' },
    dev: { id: randomUUID(), role: 6, org: organization, memberRole: 'MEMBER' },
    admin: { id: randomUUID(), role: 8, org: organization, memberRole: 'ADMIN' },
    peer: { id: randomUUID(), role: 9, org: organization, memberRole: 'ADMIN' },
    outsider: { id: randomUUID(), role: 9, org: otherOrganization, memberRole: 'OWNER' },
  };
  const userIds = Object.values(people).map(person => person.id);
  const projects = Object.fromEntries(cases.map((scenario, index) => [scenario, {
    id: randomUUID(), code: `PRJ-A02-${tag.toUpperCase()}-${index}`, snapshot: randomUUID(),
    plan: randomUUID(), team: randomUUID(), deliverables: randomUUID(),
  }])) as Record<Scenario, { id: string; code: string; snapshot: string; plan: string; team: string; deliverables: string }>;
  const projectIds = Object.values(projects).map(project => project.id);
  const loginEmail = (name: keyof typeof people) => `act02-${tag}-${name}@example.invalid`;
  const cookies = new Map<keyof typeof people, string>();
  let admin: pg.Client;
  let app: INestApplication;
  let seeded = false;
  let priorAudit: string[];

  async function verifyAudit() {
    const { rows } = await admin.query<{ prev_log_hash: string; curr_log_hash: string; canonical: string }>(
      "SELECT prev_log_hash,curr_log_hash,prev_log_hash||timestamp::text||COALESCE(actor_user_id::text,'ANONYMOUS')||" +
      "operation||COALESCE(payload_diff::text,'{}') AS canonical FROM traceflow.audit_log ORDER BY sequence_number",
    );
    let previous = '0'.repeat(64);
    for (const row of rows) {
      expect(row.prev_log_hash).toBe(previous);
      expect(row.curr_log_hash).toBe(digest(row.canonical));
      previous = row.curr_log_hash;
    }
    return rows.map(row => row.curr_log_hash);
  }

  async function seedProject(scenario: Scenario, template: { id: string; code: string; planning_model: string }) {
    const project = projects[scenario];
    const manager = people.manager.id;
    const obligatoryCode = 'DEL-REQ';
    const optionalCode = 'DEL-OPT';
    const responsibility = { roleIdentifier: 'PROJECT_LEAD', roleName: 'Jefe de proyecto', isMandatory: true,
      canBeShared: false, suggestedScmProfile: 'PU-09' };
    const deliverableCatalog = [
      { deliverableCode: obligatoryCode, deliverableName: 'Entregable exigible' },
      { deliverableCode: optionalCode, deliverableName: 'Entregable opcional' },
    ];
    const phase = { phaseCode: 'PLAN', phaseName: 'Planificación', startDate: '2026-12-16', endDate: '2026-12-17',
      milestones: [{ milestoneCode: 'GATE', isFormalGate: true, requiredDeliverables: [obligatoryCode] }],
      deliverables: deliverableCatalog };
    const confirmed = scenario === 'noPlanning' ? null : 1;
    const basePlan = scenario === 'staleTeam' ? randomUUID() : project.plan;
    await admin.query(
      "INSERT INTO traceflow.project(id,code,project_key,name,client_name,organization_id,status,created_by,manager_id) " +
      "VALUES($1,$2,$2,'Equipo ACT-02','CERT',$3,'BORRADOR',$4,$4)", [project.id, project.code, organization, manager],
    );
    await admin.query(
      'INSERT INTO traceflow.project_setup(project_id,team_completed,wizard_step,last_saved_by) VALUES($1,true,4,$2)',
      [project.id, manager],
    );
    await admin.query(
      'INSERT INTO traceflow.project_methodology_snapshot(id,project_id,template_id,project_code,methodology_code,planning_model,' +
      'parameters,plan_summary,phases_snapshot,milestones_snapshot,deliverables_snapshot,suggested_ecs_snapshot,roles_snapshot,' +
      'wbs_snapshot,scm_governance_snapshot,deterministic_hash,created_by) ' +
      "VALUES($1,$2,$3,$4,$5,$6,'{}','{}',$7,$8,$9,'[]',$10,'[]','{}',$11,$12)",
      [project.snapshot, project.id, template.id, project.code, template.code, template.planning_model, JSON.stringify([phase]),
        JSON.stringify(phase.milestones), JSON.stringify(deliverableCatalog), JSON.stringify([responsibility]), digest(project.code), manager],
    );
    await admin.query(
      "INSERT INTO traceflow.project_methodology(project_id,methodology_type,current_snapshot_id,active_template_id) VALUES($1,'SCRUM',$2,$3)",
      [project.id, project.snapshot, template.id],
    );
    await admin.query(
      "INSERT INTO traceflow.project_planning_revision(id,snapshot_id,base_version,version,activities,content_hash,actor_id) " +
      "VALUES($1,$2,0,$3,'[]',$4,$5)", [basePlan, project.snapshot, confirmed, digest(basePlan), manager],
    );
    if (scenario === 'staleTeam') {
      await admin.query(
        "INSERT INTO traceflow.project_planning_revision(id,snapshot_id,base_version,version,activities,content_hash,actor_id) " +
        "VALUES($1,$2,1,2,'[]',$3,$4)", [project.plan, project.snapshot, digest(project.plan), manager],
      );
    }
    await admin.query(
      "INSERT INTO traceflow.project_team_role(project_id,user_id,role_id,status) VALUES($1,$2,6,'ACTIVE')",
      [project.id, people.dev.id],
    );
    const assignment = (userId: string): NormalizedTeamAssignment => ({
      userId, roleCodes: [], responsibilityIds: [], activityCodes: [], functionalTitle: '', customResponsibility: '',
      deliverableLinks: [],
    });
    const lead = assignment(manager);
    if (scenario !== 'missingResponsibility') lead.responsibilityIds.push(responsibility.roleIdentifier);
    lead.deliverableLinks.push({ deliverableCode: obligatoryCode, raciRole: 'ACCOUNTABLE' });
    const dev = assignment(people.dev.id);
    dev.roleCodes.push('PU-06');
    dev.deliverableLinks.push({
      deliverableCode: obligatoryCode, raciRole: scenario === 'duplicateA' ? 'ACCOUNTABLE' : 'RESPONSIBLE',
    });
    const team = { assignments: [lead, dev], invitations: [], coverage: { pendingMandatoryResponsibilities: [] } };
    await admin.query(
      'INSERT INTO traceflow.project_team_revision(id,project_id,snapshot_id,planning_revision_id,base_version,version,' +
      'config,content_hash,actor_id) VALUES($1,$2,$3,$4,0,$5,$6,$7,$8)',
      [project.team, project.id, project.snapshot, basePlan, scenario === 'noTeam' ? null : 1,
        JSON.stringify(team), digest(project.team), manager],
    );
    const items = [
      { code: obligatoryCode, requirement: 'MANDATORY_GATE', isMandatory: true, ecsMode: 'NONE',
        responsibleUserId: scenario === 'missingR' ? '' : dev.userId,
        accountableUserId: scenario === 'missingA' ? '' : lead.userId },
      { code: optionalCode, requirement: 'OPTIONAL', isMandatory: false, ecsMode: 'NONE',
        responsibleUserId: '', accountableUserId: '' },
    ];
    await admin.query(
      'INSERT INTO traceflow.project_deliverables_revision(id,project_id,snapshot_id,planning_revision_id,team_revision_id,' +
      'base_version,version,config,content_hash,actor_id) VALUES($1,$2,$3,$4,$5,0,1,$6,$7,$8)',
      [project.deliverables, project.id, project.snapshot, basePlan, scenario === 'staleDeliverables' ? null : project.team,
        JSON.stringify({ items }), digest(project.deliverables), manager],
    );
  }

  beforeAll(async () => {
    const runtime = requireCertRuntime();
    expect(process.env.TRACEFLOW_CERT_NONDESTRUCTIVE).toBe('true');
    expect(process.env.ALLOW_DESTRUCTIVE_DATABASE_RESET).toBe('false');
    admin = new pg.Client({ ...certAdminConfig(), database: CERT_DATABASE });
    await admin.connect();
    await assertCertServer(admin, CERT_DATABASE);
    await assertCertLease(admin, runtime.lockPid, runtime.appUser);
    const role = quoteSqlIdentifier(runtime.appUser);
    priorAudit = await verifyAudit();
    expect(priorAudit.length).toBeGreaterThan(0);
    await admin.query(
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
    await admin.query('BEGIN');
    try {
      const { rows: [template] } = await admin.query<{ id: string; code: string; planning_model: string }>(
        'INSERT INTO traceflow.methodology_template(id,code,name,version,category,planning_model,description,' +
        "historical_mapping,content_hash,is_active) VALUES($1,$2,'Plantilla sintética ACT-02','1','AGIL'," +
        "'TIMEBOXED_SPRINTS','Fixture de CERT','SCRUM',$3,false) RETURNING id,code,planning_model",
        ['cert-act02-' + tag, 'CERT-ACT02-' + tag, digest(tag)],
      );
      for (const [index, [name, person]] of Object.entries(people).entries()) {
        await admin.query(
          'INSERT INTO traceflow.app_user(id,code,username,email,password_hash,full_name) VALUES($1,$2,$3,$4,$5,$6)',
          [person.id, `USR-A02-${tag}-${index}`, `a02-${tag}-${name}`, loginEmail(name as keyof typeof people), hash, 'ACT-02 ' + name],
        );
        await admin.query(
          'INSERT INTO traceflow.user_role_assignment(user_id,role_id,is_primary) VALUES($1,$2,true)', [person.id, person.role],
        );
      }
      for (const [index, org] of [organization, otherOrganization].entries()) {
        await admin.query(
          "INSERT INTO traceflow.organization(id,code,name,slug) VALUES($1,$2,'Organización sintética ACT-02',$3)",
          [org, `ORG-A02-${tag}-${index}`, `a02-${tag}-${index}`],
        );
      }
      for (const person of Object.values(people)) {
        await admin.query(
          'INSERT INTO traceflow.organization_member(organization_id,user_id,role_in_org) VALUES($1,$2,$3)',
          [person.org, person.id, person.memberRole],
        );
      }
      for (const scenario of cases) await seedProject(scenario, template);
      await admin.query('COMMIT');
      seeded = true;
    } catch (error) {
      await admin.query('ROLLBACK');
      throw error;
    }
    for (const name of ['manager', 'admin', 'peer', 'outsider'] as const) {
      const loggedIn = await request(app.getHttpServer()).post('/api/v1/auth/login')
        .send({ email: loginEmail(name), password }).expect(200);
      const cookie = loggedIn.headers['set-cookie']?.[0]?.split(';')[0];
      expect(cookie).toMatch(/^tf_session=/);
      cookies.set(name, cookie);
    }
  });

  afterAll(async () => {
    try {
      if (app) await app.close();
      if (seeded) {
        await admin.query('BEGIN');
        try {
          await admin.query('UPDATE traceflow.user_session SET is_revoked=true WHERE user_id=ANY($1::uuid[])', [userIds]);
          await admin.query("UPDATE traceflow.user_invitation SET status='CANCELLED' WHERE project_id=ANY($1::uuid[]) AND status='PENDING'", [projectIds]);
          await admin.query("UPDATE traceflow.organization_member SET status='SUSPENDED' WHERE user_id=ANY($1::uuid[])", [userIds]);
          await admin.query("UPDATE traceflow.app_user SET status='INACTIVE' WHERE id=ANY($1::uuid[])", [userIds]);
          await admin.query("UPDATE traceflow.organization SET status='ARCHIVED' WHERE id=ANY($1::uuid[])", [[organization, otherOrganization]]);
          await admin.query('COMMIT');
        } catch (error) {
          await admin.query('ROLLBACK');
          throw error;
        }
      }
    } finally {
      if (admin) await admin.end();
    }
  });

  async function currentState() {
    const { rows: [state] } = await admin.query(
      "SELECT (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM traceflow.project t WHERE id=ANY($1::uuid[])) AS projects," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY project_id) FROM traceflow.project_setup t WHERE project_id=ANY($1::uuid[])) AS setup," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM traceflow.project_methodology_snapshot t WHERE project_id=ANY($1::uuid[])) AS methodology," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM traceflow.project_planning_revision t " +
      "JOIN traceflow.project_methodology_snapshot s ON s.id=t.snapshot_id WHERE s.project_id=ANY($1::uuid[])) AS planning," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM traceflow.project_team_revision t WHERE project_id=ANY($1::uuid[])) AS team," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM traceflow.project_deliverables_revision t WHERE project_id=ANY($1::uuid[])) AS deliverables," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM traceflow.project_team_role t WHERE project_id=ANY($1::uuid[])) AS roles," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM traceflow.user_invitation t WHERE project_id=ANY($1::uuid[])) AS invitations," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM traceflow.user_session t WHERE user_id=ANY($2::uuid[])) AS sessions," +
      "(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM traceflow.organization_member t WHERE user_id=ANY($2::uuid[])) AS members," +
      "(SELECT curr_log_hash FROM traceflow.audit_log ORDER BY sequence_number DESC LIMIT 1) AS audit",
      [projectIds, userIds],
    );
    return state;
  }

  async function check(scenario: Scenario, status: number, actor: keyof typeof people | null = 'manager') {
    const before = await currentState();
    const query = request(app.getHttpServer()).get(`/api/v1/projects/${projects[scenario].code}/setup/team-eligibility`);
    if (actor) query.set('Cookie', cookies.get(actor)!);
    const response = await query.expect(status);
    expect(await currentState()).toEqual(before);
    return response.body;
  }

  it('acepta al PU-09 responsable con referencias confirmadas y cubre solo el entregable exigible', async () => {
    const project = projects.ready;
    expect((await check('ready', 200)).data).toEqual({
      eligible: true, projectId: project.id, teamRevisionId: project.team, snapshotId: project.snapshot,
      planningRevisionId: project.plan, deliverablesRevisionId: project.deliverables, requiredDeliverables: 1,
    });
  });

  it.each([
    ['noTeam', 'TEAM_UNCONFIRMED'],
    ['noPlanning', 'TEAM_METHODOLOGY_OR_PLANNING_UNCONFIRMED'],
    ['missingR', 'TEAM_RACI_INCOMPLETE'],
    ['missingA', 'TEAM_RACI_INCOMPLETE'],
    ['duplicateA', 'TEAM_INVALID'],
    ['missingResponsibility', 'TEAM_RESPONSIBILITIES_MISSING'],
    ['staleTeam', 'TEAM_REVALIDATION_REQUIRED'],
    ['staleDeliverables', 'TEAM_DELIVERABLES_REVALIDATION_REQUIRED'],
  ] as const)('bloquea el escenario %s con %s', async (scenario, code) => {
    expect(await check(scenario, 412)).toMatchObject({ code });
  });

  it('bloquea invitación pendiente y excluye la invitación cancelada', async () => {
    const invitation = randomUUID();
    await admin.query(
      "INSERT INTO traceflow.user_invitation(id,channel,email,organization_id,project_id,intended_role_id,invited_by) " +
      "VALUES($1,'EMAIL',$2,$3,$4,6,$5)",
      [invitation, `pending-${tag}@example.invalid`, organization, projects.ready.id, people.manager.id],
    );
    expect(await check('ready', 412)).toMatchObject({ code: 'TEAM_PENDING_INVITATIONS', count: 1 });
    await admin.query("UPDATE traceflow.user_invitation SET status='CANCELLED' WHERE id=$1", [invitation]);
    await check('ready', 200);
  });

  it('bloquea pérdida de membresía, perfil efectivo y conflictos SoD del equipo activo', async () => {
    await admin.query("UPDATE traceflow.organization_member SET status='SUSPENDED' WHERE user_id=$1", [people.dev.id]);
    expect(await check('ready', 412)).toMatchObject({ code: 'TEAM_REVALIDATION_REQUIRED' });
    await admin.query("UPDATE traceflow.organization_member SET status='ACTIVE' WHERE user_id=$1", [people.dev.id]);
    await admin.query("UPDATE traceflow.user_role_assignment SET status='INACTIVE' WHERE user_id=$1 AND role_id=6", [people.dev.id]);
    expect(await check('ready', 412)).toMatchObject({ code: 'TEAM_REVALIDATION_REQUIRED' });
    await admin.query("UPDATE traceflow.user_role_assignment SET status='ACTIVE' WHERE user_id=$1 AND role_id=6", [people.dev.id]);
    await admin.query('INSERT INTO traceflow.user_role_assignment(user_id,role_id) VALUES($1,7)', [people.dev.id]);
    await admin.query(
      "INSERT INTO traceflow.project_team_role(project_id,user_id,role_id,status) VALUES($1,$2,7,'ACTIVE')",
      [projects.ready.id, people.dev.id],
    );
    expect(await check('ready', 412)).toMatchObject({ code: 'TEAM_INVALID', reasons: [expect.stringMatching(/SoD/)] });
    await admin.query(
      "UPDATE traceflow.project_team_role SET status='INACTIVE' WHERE project_id=$1 AND user_id=$2 AND role_id=7",
      [projects.ready.id, people.dev.id],
    );
    await check('ready', 200);
  });

  it('deniega anónimo, PU-08, PU-09 ajenos y jefe suspendido con el contrato HTTP', async () => {
    await check('ready', 401, null);
    for (const actor of ['admin', 'peer', 'outsider'] as const) await check('ready', 403, actor);
    await admin.query("UPDATE traceflow.organization_member SET status='SUSPENDED' WHERE user_id=$1", [people.manager.id]);
    await check('ready', 403);
    await admin.query("UPDATE traceflow.organization_member SET status='ACTIVE' WHERE user_id=$1", [people.manager.id]);
    await check('ready', 200);
  });

  it('mantiene íntegra la auditoría SHA-256 y añade solo las cuatro autenticaciones', async () => {
    const final = await verifyAudit();
    expect(final.slice(0, priorAudit.length)).toEqual(priorAudit);
    expect(final).toHaveLength(priorAudit.length + cookies.size);
  });
});
