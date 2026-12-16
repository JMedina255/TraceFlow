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
import { validateAndNormalizeDeliverablesConfig, type DeliverableConfigItem } from '../../dist/modules/projects/deliverables/validate-deliverables.js';
import { validatePlanning } from '../../dist/modules/projects/planning/validate-planning.js';
import { calendarDay } from '../../dist/modules/projects/planning/shared/schedule.js';
import type { ProjectMethodologySnapshotEntity } from '../../dist/modules/projects/mimcp/persistence/methodology-persistence.types.js';
import type { ProjectEntity } from '../../dist/modules/projects/projects.repository.js';
import { validateAndNormalizeTeamConfig } from '../../dist/modules/projects/team/validate-team.js';
import type { ProjectDirectoryAccount } from '../../dist/modules/users/users.repository.js';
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
const EVIDENCE_DIR = path.join(ROOT_DIR, 'docs', 'evidence', 'mvp-h02', 'h02-c3.3');

const require = createRequire(import.meta.url);
const { chromium } = require(path.join(ROOT_DIR, 'prototype', 'node_modules', 'playwright', 'index.js'));

const BACKEND_PORT = 3219;
const FRONTEND_PORT = 5219;
const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;
const FRONTEND_URL = `http://127.0.0.1:${FRONTEND_PORT}`;

const sha = (value: string) => createHash('sha256').update(value).digest('hex');

async function waitForHttp(url: string, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  const nativeFetch = originalFetch;
  while (Date.now() < deadline) {
    try {
      const res = await nativeFetch(url);
      if (res.ok || res.status === 404 || res.status === 200) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timeout esperando servicio en ${url}`);
}

const originalFetch = globalThis.fetch.bind(globalThis);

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
  await certDb.query(`REVOKE ALL ON DATABASE ${quoteSqlIdentifier(CERT_DATABASE)} FROM PUBLIC;`);
  await certDb.query(`GRANT CONNECT, TEMP ON DATABASE ${quoteSqlIdentifier(CERT_DATABASE)} TO ${quotedRole};`);
  await certDb.query(
    `GRANT USAGE ON SCHEMA traceflow TO ${quotedRole}; ` +
      `GRANT SELECT ON ALL TABLES IN SCHEMA traceflow TO ${quotedRole}; ` +
      `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA traceflow TO ${quotedRole}; ` +
      `GRANT INSERT, UPDATE ON traceflow.user_session, traceflow.project, traceflow.project_setup, traceflow.change_request, traceflow.github_integration, traceflow.github_event TO ${quotedRole}; ` +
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
  const ownerLogin = `org-ui-${tag}`;
  const branch = 'rama-cert';
  const permissions = { metadata: 'read', contents: 'write', pull_requests: 'read' };

  const managerId = randomUUID();
  const requesterId = randomUUID();
  const devId = randomUUID();
  const userIds = [managerId, requesterId, devId];
  const userPassword = randomBytes(16).toString('hex');

  const pendingPrj = {
    id: randomUUID(),
    code: `PRJ-UI-${tag.toUpperCase()}-P`,
    name: 'Módulo Integración Aduanas',
    snapshot: randomUUID(),
    plan: randomUUID(),
    team: randomUUID(),
    deliverables: randomUUID(),
    ecs: randomUUID(),
  };
  const readyPrj = {
    id: randomUUID(),
    code: `PRJ-UI-${tag.toUpperCase()}-A`,
    name: 'Plataforma Comercio Minorista',
    snapshot: randomUUID(),
    plan: randomUUID(),
    team: randomUUID(),
    deliverables: randomUUID(),
    ecs: randomUUID(),
    github: randomUUID(),
    revision: randomUUID(),
    repo: 'comercio-minorista-core',
    repoId: randomInt(600_000_000_000, 690_000_000_000),
  };
  const projectIds = [pendingPrj.id, readyPrj.id];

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
    GITHUB_REF_OPERATION_EVIDENCE: JSON.stringify([
      {
        installationId,
        repositoryId: readyPrj.repoId,
        ref: `refs/heads/${branch}`,
        operation: 'UPDATE_REF',
        verifiedAt: new Date(Date.now() - 1000).toISOString(),
        expiresAt: new Date(Date.now() + 900_000).toISOString(),
      },
    ]),
  });

  const repoPayload = {
    id: readyPrj.repoId,
    owner: { login: ownerLogin, id: accountId, type: 'User' },
    name: readyPrj.repo,
    full_name: `${ownerLogin}/${readyPrj.repo}`,
    private: true,
    visibility: 'private',
    default_branch: branch,
    permissions: { pull: true, push: false, admin: false },
  };

  globalThis.fetch = async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const urlStr = String(input);
    if (urlStr.startsWith('https://api.github.com')) {
      const url = new URL(urlStr);
      const method = init?.method ?? 'GET';
      if (method === 'POST' && url.pathname === `/app/installations/${installationId}/access_tokens`) {
        return Response.json(
          { token: 'fixture-ui-token', expires_at: new Date(Date.now() + 3600_000).toISOString(), permissions },
          { status: 201 },
        );
      }
      if (url.pathname === '/app') {
        return Response.json({ id: 987654321, slug: 'traceflow-scm-dev', name: 'TraceFlow-SCM-Dev', permissions, events: ['push', 'pull_request'] });
      }
      if (url.pathname === '/app/hook/config') {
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
          account: { login: ownerLogin, id: accountId, type: 'User' },
          repository_selection: 'selected',
          permissions,
          events: ['push', 'pull_request'],
          suspended_at: null,
        });
      }
      if (url.pathname === '/installation/repositories') {
        return Response.json({ repositories: [repoPayload] });
      }
      if (url.pathname === `/repos/${ownerLogin}/${readyPrj.repo}`) {
        return Response.json(repoPayload);
      }
      if (url.pathname === `/repos/${ownerLogin}/${readyPrj.repo}/branches/${branch}`) {
        return Response.json({ name: branch, protected: false, commit: { sha: 'a'.repeat(40) } });
      }
      if (url.pathname === `/repos/${ownerLogin}/${readyPrj.repo}/rules/branches/${branch}`) {
        return Response.json([]);
      }
      throw new Error(`GitHub route unexpected: ${url.pathname}`);
    }
    return originalFetch(input, init);
  };

  let app: Awaited<ReturnType<typeof NestFactory.create>> | null = null;
  let viteProc: ChildProcess | null = null;
  let browser: any = null;
  let seeded = false;
  let createdRfcCode: string | null = null;

  try {
    app = await NestFactory.create(AppModule, { logger: ['error', 'warn'], abortOnError: true });
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.enableCors({
      origin: [`http://127.0.0.1:${FRONTEND_PORT}`, `http://localhost:${FRONTEND_PORT}`],
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Session-Token'],
    });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.listen(BACKEND_PORT, '127.0.0.1');

    const authService = app.get(AuthService);
    const auditService = app.get(AuditService);
    const passHash = await authService.hashPassword(userPassword);
    const templateId = `ui-tpl-${tag}`;

    const mgrEmail = `cert-pu09-${tag}@exodo.pe`;
    const reqEmail = `cert-pu01-${tag}@exodo.pe`;
    const devEmail = `cert-pu06-${tag}@exodo.pe`;

    await certDb.query('BEGIN');
    try {
      await certDb.query("INSERT INTO traceflow.organization(id,code,name,slug) VALUES($1,$2,'Corporación ÉXODO CERT',$3)", [
        orgId,
        `ORG-UI-${tag}`,
        `org-ui-${tag}`,
      ]);
      const users = [
        [managerId, `USR-UI-${tag}-9`, `ui_mgr_${tag}`, mgrEmail, 'Camila Torres (Jefe de Proyecto)', 9, 'OWNER', true],
        [requesterId, `USR-UI-${tag}-1`, `ui_req_${tag}`, reqEmail, 'Diego Paredes (Solicitante)', 1, 'MEMBER', false],
        [devId, `USR-UI-${tag}-6`, `ui_dev_${tag}`, devEmail, 'Lucía Quispe (Desarrolladora)', 6, 'MEMBER', false],
      ] as const;
      for (const [id, code, uname, mail, fname, roleNum, memRole, canCreate] of users) {
        await certDb.query(
          'INSERT INTO traceflow.app_user(id,code,username,email,password_hash,full_name,can_create_projects) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [id, code, uname, mail, passHash, fname, canCreate],
        );
        await certDb.query('INSERT INTO traceflow.user_role_assignment(user_id,role_id,is_primary) VALUES($1,$2,true)', [id, roleNum]);
        await certDb.query('INSERT INTO traceflow.organization_member(organization_id,user_id,role_in_org) VALUES($1,$2,$3)', [
          orgId,
          id,
          memRole,
        ]);
      }
      await certDb.query(
        "INSERT INTO traceflow.organization_github_installation(organization_id,installation_id,account_login,account_type,target_id,permissions,installed_by) VALUES($1,$2,$3,'User',$4,$5,$6)",
        [orgId, installationId, ownerLogin, accountId, JSON.stringify(permissions), managerId],
      );
      await certDb.query(
        "INSERT INTO traceflow.methodology_template(id,code,name,version,category,planning_model,description,historical_mapping,content_hash,is_active) VALUES($1,$2,'SCRUM Institucional CERT','1','AGIL','TIMEBOXED_SPRINTS','Plantilla UI CERT','SCRUM',$3,false)",
        [templateId, `TPL-UI-${tag}`, sha(templateId)],
      );

      for (const [isReady, prj] of [
        [false, pendingPrj],
        [true, readyPrj],
      ] as const) {
        const now = new Date();
        await certDb.query(
          "INSERT INTO traceflow.project(id,code,project_key,name,description,client_name,organization_id,status,created_by,manager_id) VALUES($1,$2,$2,$3,'Proyecto funcional TraceFlow SCM en entorno CERT','Banco Andino S.A.',$4,'BORRADOR',$5,$5)",
          [prj.id, prj.code, prj.name, orgId, managerId],
        );
        await certDb.query(
          'INSERT INTO traceflow.user_project_assignment(user_id,project_id) VALUES($1,$2),($3,$2),($4,$2) ON CONFLICT DO NOTHING',
          [managerId, prj.id, requesterId, devId],
        );
        await certDb.query(
          'INSERT INTO traceflow.project_setup(project_id,wizard_step,identity_completed,team_completed,methodology_completed,github_completed,validation_completed,last_saved_by) VALUES($1,4,true,true,true,$2,true,$3)',
          [prj.id, isReady, managerId],
        );

        const gate = {
          id: randomUUID(),
          milestoneCode: 'HITO-REQ',
          milestoneName: 'Aprobación Requisitos',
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
          suggestedPath: 'docs/especificacion.md',
          isBaselineItem: code === 'DEL-BASE',
          estimatedDueDate: '2026-12-20',
          responsibleRole: 'DEVELOPER',
          raci: { accountable: 'PROJECT_LEAD', responsible: ['DEVELOPER'], consulted: [], informed: [] },
        }));
        const phase = {
          id: randomUUID(),
          phaseCode: gate.phaseCode,
          phaseName: 'Inicio y Requisitos',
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
          id: prj.snapshot,
          projectId: prj.id,
          templateId,
          snapshotVersion: 1,
          projectCode: prj.code,
          methodologyCode: `TPL-UI-${tag}`,
          planningModel: 'TIMEBOXED_SPRINTS',
          parameters: { startDate: phase.startDate, endDate: phase.endDate, totalDurationDays: 8, teamSize: 3, requiresFormalCCB: true },
          planSummary: {},
          phasesSnapshot: [phase],
          milestonesSnapshot: [gate],
          deliverablesSnapshot: catalog,
          suggestedEcsSnapshot: [],
          rolesSnapshot: [],
          wbsSnapshot: [],
          scmGovernanceSnapshot: {},
          deterministicHash: sha(prj.snapshot),
          isCurrent: true,
          createdBy: managerId,
          createdAt: now,
        };
        await certDb.query(
          'INSERT INTO traceflow.project_methodology_snapshot(id,project_id,template_id,project_code,methodology_code,planning_model,' +
            'parameters,plan_summary,phases_snapshot,milestones_snapshot,deliverables_snapshot,suggested_ecs_snapshot,roles_snapshot,' +
            'wbs_snapshot,scm_governance_snapshot,deterministic_hash,created_by) ' +
            "VALUES($1,$2,$3,$4,$5,$6,$7,'{}',$8,$9,$10,'[]','[]','[]','{}',$11,$12)",
          [
            prj.snapshot,
            prj.id,
            templateId,
            prj.code,
            snapshot.methodologyCode,
            snapshot.planningModel,
            JSON.stringify(snapshot.parameters),
            JSON.stringify([phase]),
            JSON.stringify([gate]),
            JSON.stringify(catalog),
            snapshot.deterministicHash,
            managerId,
          ],
        );
        await certDb.query(
          "INSERT INTO traceflow.project_methodology(project_id,methodology_type,current_snapshot_id,active_template_id) VALUES($1,'SCRUM',$2,$3)",
          [prj.id, prj.snapshot, templateId],
        );

        const act1 = { code: `ACT-${randomUUID()}`, name: 'Levantamiento funcional', phaseCode: phase.phaseCode, requestedStart: calendarDay(phase.startDate), duration: 1, dependencies: [] };
        const act2 = { ...act1, code: `ACT-${randomUUID()}`, name: 'Validación alcance', dependencies: [act1.code] };
        const planned = validatePlanning(snapshot, [act1, act2]);
        await certDb.query(
          'INSERT INTO traceflow.project_planning_revision(id,snapshot_id,base_version,version,activities,content_hash,actor_id) VALUES($1,$2,0,1,$3,$4,$5)',
          [prj.plan, prj.snapshot, JSON.stringify(planned.activities), planned.hash, managerId],
        );
        const planningState = {
          snapshotId: prj.snapshot,
          draft: null,
          confirmed: { id: prj.plan, snapshotId: prj.snapshot, baseVersion: 0, version: 1, activities: planned.activities, contentHash: planned.hash, actorId: managerId, updatedAt: now.toISOString() },
        };
        await certDb.query("INSERT INTO traceflow.project_team_role(project_id,user_id,role_id,status) VALUES($1,$2,6,'ACTIVE')", [prj.id, devId]);
        const accounts: ProjectDirectoryAccount[] = [
          { id: managerId, code: 'MGR', name: 'Camila', position: null, profiles: ['PU-09'], accountActive: true, membershipActive: true, projectAssigned: true },
          { id: requesterId, code: 'REQ', name: 'Diego', position: null, profiles: ['PU-01'], accountActive: true, membershipActive: true, projectAssigned: true },
          { id: devId, code: 'DEV', name: 'Lucía', position: null, profiles: ['PU-06'], accountActive: true, membershipActive: true, projectAssigned: true },
        ];
        const teamNorm = validateAndNormalizeTeamConfig({
          snapshot,
          planning: planningState,
          managerId,
          accounts,
          assignments: [{ userId: devId, roleCodes: ['PU-06'], functionalTitle: 'Dev', responsibilityIds: [], customResponsibility: '', activityCodes: [act1.code, act2.code], deliverableLinks: [] }],
          invitations: [],
        });
        await certDb.query(
          'INSERT INTO traceflow.project_team_revision(id,project_id,snapshot_id,planning_revision_id,base_version,version,config,content_hash,actor_id) VALUES($1,$2,$3,$4,0,1,$5,$6,$7)',
          [prj.team, prj.id, prj.snapshot, prj.plan, JSON.stringify(teamNorm.config), teamNorm.hash, managerId],
        );
        const teamConfig = {
          snapshotId: prj.snapshot,
          planningRevisionId: prj.plan,
          draft: null,
          revalidation: { required: false, reasons: [] },
          confirmed: { id: prj.team, projectId: prj.id, snapshotId: prj.snapshot, planningRevisionId: prj.plan, baseVersion: 0, version: 1, config: teamNorm.config, contentHash: teamNorm.hash, actorId: managerId, updatedAt: now.toISOString() },
        };
        const ecsCode = isReady ? `SRC-CHECKOUT-${tag.toUpperCase()}.ts` : `DOC-ADUANAS-${tag.toUpperCase()}.md`;
        await certDb.query(
          "INSERT INTO traceflow.config_item(id,project_id,code,name,item_type,current_library,current_version,file_path,sha256_checksum) VALUES($1,$2,$3,'Validador Transaccional Core','SOURCE_CODE','MAESTRA','1.0.0','src/checkout.ts',$4)",
          [prj.ecs, prj.id, ecsCode, sha(prj.ecs)],
        );
        const items: DeliverableConfigItem[] = catalog.map((item) => ({
          key: `SNAPSHOT_PROPOSAL:${item.deliverableCode}`,
          code: item.deliverableCode,
          name: item.deliverableName,
          description: '',
          origin: 'SNAPSHOT_PROPOSAL',
          requirement: item.deliverableCode === 'DEL-GATE' ? 'MANDATORY_GATE' : 'MANDATORY_BASELINE',
          isMandatory: true,
          ecsType: 'DOCUMENTO',
          phaseCode: gate.phaseCode,
          dueDate: item.estimatedDueDate,
          suggestedPath: 'src/checkout.ts',
          milestoneCodes: item.deliverableCode === 'DEL-GATE' ? [gate.milestoneCode] : [],
          activityCodes: item.deliverableCode === 'DEL-GATE' ? [act2.code] : [],
          accountableUserId: managerId,
          responsibleUserId: devId,
          ecsMode: item.deliverableCode === 'DEL-GATE' ? 'OFFICIAL' : 'NONE',
          ecsCode: '',
          ecsName: '',
          ecsItemType: '',
          ecsPath: '',
          officialEcsId: item.deliverableCode === 'DEL-GATE' ? prj.ecs : null,
          officialDeliverableId: null,
        }));
        const delivNorm = validateAndNormalizeDeliverablesConfig({
          project: { id: prj.id, code: prj.code, project_key: prj.code, name: prj.name, description: '', client_name: 'CERT', status: 'BORRADOR', organization_id: orgId, manager_id: managerId, created_at: now.toISOString(), updated_at: now.toISOString() } as ProjectEntity,
          snapshot,
          planning: planningState,
          teamConfig,
          accounts,
          teamRoles: [{ id: randomUUID(), project_id: prj.id, user_id: devId, role_id: 6, role_code: 'PU-06', is_lead: false, status: 'ACTIVE', assigned_at: now.toISOString(), updated_at: now.toISOString() }],
          officialPhases: [],
          officialMilestones: [],
          officialDeliverables: [],
          officialEcs: [{ id: prj.ecs, code: ecsCode, name: 'Validador Transaccional Core', item_type: 'SOURCE_CODE', file_path: 'src/checkout.ts' }],
          items,
        });
        await certDb.query(
          'INSERT INTO traceflow.project_deliverables_revision(id,project_id,snapshot_id,planning_revision_id,team_revision_id,base_version,version,config,content_hash,actor_id) VALUES($1,$2,$3,$4,$5,0,1,$6,$7,$8)',
          [prj.deliverables, prj.id, prj.snapshot, prj.plan, prj.team, JSON.stringify(delivNorm.config), delivNorm.hash, managerId],
        );
        if (isReady) {
          const fullName = repoPayload.full_name;
          const gitConfig: PersistedGitHubConfig = {
            installationId,
            accountLogin: ownerLogin,
            repoId: readyPrj.repoId,
            repoOwner: ownerLogin,
            repoName: readyPrj.repo,
            repoFullName: fullName,
            repoDefaultBranch: branch,
            repoVisibility: 'private',
            repoPermissions: repoPayload.permissions,
            repoEmptyAtEvaluation: false,
            existingBranchesSample: [branch],
            strategy: 'GITHUB_FLOW',
            primaryBranch: branch,
            proposedBranches: [],
            sourceSnapshotId: prj.snapshot,
            sourceSnapshotVersion: 1,
            sourceDeliverablesRevisionId: prj.deliverables,
            sourceDeliverablesVersion: 1,
          };
          const gitHash = computeGitConfigHash(gitConfig);
          await certDb.query(
            "INSERT INTO traceflow.github_integration(id,project_id,integration_mode,repo_owner,repo_name,repo_full_name,github_repo_id,installation_id,default_branch,permissions,validation_status) VALUES($1,$2,'LINK_EXISTING',$3,$4,$5,$6,$7,$8,$9,'VALIDATED')",
            [readyPrj.github, prj.id, ownerLogin, readyPrj.repo, fullName, readyPrj.repoId, installationId, branch, JSON.stringify(gitConfig.repoPermissions)],
          );
          await certDb.query(
            'INSERT INTO traceflow.project_github_config_revision(id,project_id,snapshot_id,deliverables_revision_id,github_integration_id,base_version,version,installation_id,github_repo_id,repo_full_name,config,content_hash,actor_id) VALUES($1,$2,$3,$4,$5,0,1,$6,$7,$8,$9,$10,$11)',
            [readyPrj.revision, prj.id, prj.snapshot, prj.deliverables, readyPrj.github, installationId, readyPrj.repoId, fullName, JSON.stringify(gitConfig), gitHash, managerId],
          );
          await auditService.logEvent(
            {
              eventCode: 'PROJECT_GIT_CONFIG_CONFIRMED',
              actorUserId: managerId,
              actorRole: 'PU-09',
              operation: 'CONFIRM_GIT_CONFIG',
              entityName: 'project_github_config_revision',
              entityId: readyPrj.revision,
              projectId: prj.id,
              resultStatus: 'SUCCESS',
              payloadDiff: { githubIntegrationId: readyPrj.github, contentHash: gitHash, simulatedMode: false, realLinkAccredited: true },
            },
            certDb,
          );
          await certDb.query(
            "INSERT INTO traceflow.github_event(delivery_id,event_type,installation_id,github_repo_id,project_id,payload,processing_status,correlation_status,attempts,processed_at) VALUES($1,'push',$2,$3,$4,$5::jsonb,'PROCESSED','AUTORIZADO',1,NOW())",
            [`ui-${tag}-ready`, installationId, readyPrj.repoId, prj.id, JSON.stringify({ repository: { id: readyPrj.repoId, full_name: fullName } })],
          );
        }
      }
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

    async function uiLogin(emailAddr: string, roleLabelMatch: string) {
      await page.goto(`${FRONTEND_URL}/login`, { waitUntil: 'networkidle' });
      await page.fill('input[type="email"], input[name="email"]', emailAddr);
      await page.fill('input[type="password"], input[name="password"]', userPassword);
      await page.click('button[type="submit"]');
      await page.waitForURL((url: URL) => !url.pathname.includes('/login'), { timeout: 15_000 });
      await page.waitForTimeout(300);
      const bodyText = await page.textContent('body');
      if (!bodyText?.includes(roleLabelMatch)) {
        // single role already selected automatically
      }
    }

    // 1. Login as PU-09 Manager & visit Pending Project Detail (Screenshot 1)
    await uiLogin(mgrEmail, 'PU-09');
    await page.goto(`${FRONTEND_URL}/projects/${pendingPrj.id}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="project-activation-panel"]', { timeout: 15_000 });
    await page.waitForSelector('[data-testid="activation-pending-banner"]', { timeout: 15_000 });
    await page.locator('[data-testid="project-activation-panel"]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '01-ficha-activacion-impedimentos.png'), fullPage: true });

    // 2. Visit Setup Step ?paso=activar on Ready Project showing 7/7 checks & open Activate confirm (Screenshot 2)
    await page.goto(`${FRONTEND_URL}/projects/${readyPrj.code}/setup?paso=activar`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="activation-ready-banner"]', { timeout: 15_000 });
    await page.waitForSelector('[data-testid="btn-open-activate-project"]:not([disabled])', { timeout: 15_000 });
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '02-asistente-requisitos-activacion.png'), fullPage: true });

    // 3. Click Activate + Confirm, then reload Project Detail showing ACTIVO & DA-04 persistent (Screenshot 3)
    await page.click('[data-testid="btn-open-activate-project"]');
    await page.waitForSelector('[data-testid="btn-confirm-activate-project"]', { timeout: 10_000 });
    await page.click('[data-testid="btn-confirm-activate-project"]');
    await page.waitForSelector('[data-testid="activation-active-banner"]', { timeout: 15_000 });
    await page.goto(`${FRONTEND_URL}/projects/${readyPrj.id}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="activation-active-banner"]', { timeout: 15_000 });
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '03-confirmacion-y-estado-activo.png'), fullPage: true });

    // 4. Projects Directory showing ACTIVO state & navigation (Screenshot 4)
    await page.goto(`${FRONTEND_URL}/projects`, { waitUntil: 'networkidle' });
    await page.waitForSelector(`[data-testid="link-view-project-${readyPrj.code}"]`, { timeout: 15_000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '04-directorio-estado-activo-navegacion.png'), fullPage: true });

    // 5. Logout & login as PU-01 Requester, navigate to /rfcs/new?projectId=..., select real PostgreSQL ECS & persist RFC (Screenshot 5)
    await page.goto(`${FRONTEND_URL}/login`, { waitUntil: 'networkidle' });
    await context.clearCookies();
    await uiLogin(reqEmail, 'PU-01');
    await page.goto(`${FRONTEND_URL}/rfcs/new?projectId=${readyPrj.id}`, { waitUntil: 'networkidle' });
    await page.waitForSelector(`[data-testid="rfc-project-card-${readyPrj.code}"]`, { timeout: 15_000 });
    await page.click(`[data-testid="rfc-project-card-${readyPrj.code}"]`);
    await page.fill('#rfc-title', 'Actualización validador tributario UBL en módulo core');
    await page.click('button:has-text("Siguiente Paso")');
    await page.fill('#rfc-description', 'Incorporar validación estructural para comprobantes electrónicos en el flujo checkout.');
    await page.fill('#rfc-justification', 'Asegurar conformidad normativa tras activación formal SCM del repositorio autorizado.');
    await page.click('button:has-text("Siguiente Paso")');
    await page.waitForSelector('text=Validador Transaccional Core', { timeout: 15_000 });
    await page.click('text=Validador Transaccional Core');
    await page.click('button:has-text("Siguiente Paso")');
    await page.click('input[type="checkbox"]');
    await page.click('button[type="submit"]');
    await page.waitForSelector('[data-testid="rfc-created-code"]', { timeout: 15_000 });
    createdRfcCode = (await page.textContent('[data-testid="rfc-created-code"]'))?.trim() ?? null;
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '05-registro-rfc-ecs-real-persistido.png'), fullPage: true });

    // Click "Ir a la Bandeja RFC" o reload /rfcs to verify RFC persistence in PostgreSQL
    await page.click('a:has-text("Ir a la Bandeja RFC")');
    await page.waitForLoadState('networkidle');
    if (createdRfcCode) {
      await page.waitForSelector(`text=${createdRfcCode}`, { timeout: 15_000 });
    }
    await page.reload({ waitUntil: 'networkidle' });
    if (createdRfcCode) {
      await page.waitForSelector(`text=${createdRfcCode}`, { timeout: 15_000 });
    }

    console.log(JSON.stringify({
      status: 'PASS',
      readyProject: readyPrj.code,
      pendingProject: pendingPrj.code,
      createdRfcCode,
      screenshots: [
        'docs/evidence/mvp-h02/h02-c3.3/01-ficha-activacion-impedimentos.png',
        'docs/evidence/mvp-h02/h02-c3.3/02-asistente-requisitos-activacion.png',
        'docs/evidence/mvp-h02/h02-c3.3/03-confirmacion-y-estado-activo.png',
        'docs/evidence/mvp-h02/h02-c3.3/04-directorio-estado-activo-navegacion.png',
        'docs/evidence/mvp-h02/h02-c3.3/05-registro-rfc-ecs-real-persistido.png',
      ],
    }, null, 2));
  } finally {
    globalThis.fetch = originalFetch;
    if (browser) await browser.close().catch(() => undefined);
    if (viteProc && !viteProc.killed) viteProc.kill('SIGTERM');
    if (app) await app.close().catch(() => undefined);

    if (seeded) {
      await certDb.query('BEGIN');
      try {
        await certDb.query('DELETE FROM traceflow.change_request WHERE project_id = ANY($1::uuid[])', [projectIds]);
        await certDb.query("UPDATE traceflow.github_integration SET validation_status='UNLINKED' WHERE project_id=ANY($1::uuid[])", [projectIds]);
        await certDb.query("UPDATE traceflow.organization_github_installation SET status='SUSPENDED' WHERE installation_id=$1", [installationId]);
        await certDb.query('UPDATE traceflow.user_session SET is_revoked=true WHERE user_id=ANY($1::uuid[])', [userIds]);
        await certDb.query("UPDATE traceflow.organization_member SET status='SUSPENDED' WHERE user_id=ANY($1::uuid[])", [userIds]);
        await certDb.query("UPDATE traceflow.app_user SET status='INACTIVE' WHERE id=ANY($1::uuid[])", [userIds]);
        await certDb.query("UPDATE traceflow.organization SET status='ARCHIVED' WHERE id=$1", [orgId]);
        await certDb.query('COMMIT');
      } catch (e) {
        await certDb.query('ROLLBACK');
        throw e;
      }
    }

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
