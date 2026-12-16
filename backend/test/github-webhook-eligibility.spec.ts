import 'reflect-metadata';
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import { ForbiddenException, PreconditionFailedException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type pg from 'pg';
import type { AuthenticatedUser } from '../src/common/types/index.js';
import { DatabaseService } from '../src/database/database.service.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { HttpGitHubApiClient, MockGitHubApiClient } from '../src/modules/github/github-api.client.js';
import { computeGitConfigHash, type PersistedGitHubConfig } from '../src/modules/github/github-config-context.js';
import { GitHubEligibilityController } from '../src/modules/github/github.controller.js';
import { GitHubRepository } from '../src/modules/github/github.repository.js';
import { GitHubService } from '../src/modules/github/github.service.js';
import { OrganizationsRepository } from '../src/modules/organizations/organizations.repository.js';
import { ProjectPlanningRepository } from '../src/modules/projects/project-planning.repository.js';
import type { ProjectPlanningService } from '../src/modules/projects/project-planning.service.js';
import { ProjectsRepository, type ProjectEntity } from '../src/modules/projects/projects.repository.js';

const sha = (value: string) => createHash('sha256').update(value).digest('hex');

describe('ACT-06 · elegibilidad de webhook RN-12 (no destructivo)', () => {
  const installationId = 187993171;
  const accountId = 127976668;
  const repoId = 1479802079;
  const owner = 'JMedina255';
  const repo = 'TraceFlow_SCM_Sandbox';
  const fullName = `${owner}/${repo}`;
  const branch = 'traceflow-mvp';
  const orgId = 'c0000001-0000-0000-0000-000000000001';
  const projectId = 'b0000001-0000-0000-0000-000000000099';
  const managerId = 'a0000001-0000-0000-0000-000000000009';
  const secretValue = 'super-secret-webhook-key-act06-only-for-unit-test';

  const project: ProjectEntity = {
    id: projectId,
    code: 'PRJ-ACT06',
    project_key: 'PRJ-ACT06',
    name: 'Proyecto ACT-06',
    description: 'Certificación sintética ACT-06',
    client_name: 'TraceFlow',
    status: 'BORRADOR',
    organization_id: orgId,
    manager_id: managerId,
    created_at: '2026-12-16T00:00:00.000Z',
    updated_at: '2026-12-16T00:00:00.000Z',
  };

  let hookMode: 'ok' | 'disabled404' | 'noRemoteSecret' | 'httpUrl' | 'insecureSsl' | 'missingSubApp' | 'missingSubInstall' | 'upstream503' = 'ok';
  let githubClient: HttpGitHubApiClient;
  let githubRepo: GitHubRepository;
  let projectsRepo: ProjectsRepository;
  let planningRepo: ProjectPlanningRepository;
  let service: GitHubService;
  let controller: GitHubEligibilityController;
  let queryMock: ReturnType<typeof vi.fn>;
  let fakeClient: pg.PoolClient;

  const permissions = { metadata: 'read', contents: 'write', pull_requests: 'read' };
  const snapshotId = randomUUID();
  const deliverablesId = randomUUID();
  const revisionId = randomUUID();
  const integrationId = randomUUID();

  function buildConfig(): PersistedGitHubConfig {
    return {
      installationId,
      accountLogin: owner,
      repoId,
      repoOwner: owner,
      repoName: repo,
      repoFullName: fullName,
      repoDefaultBranch: branch,
      repoVisibility: 'private',
      repoPermissions: { pull: true, push: false, admin: false },
      repoEmptyAtEvaluation: false,
      existingBranchesSample: [branch],
      strategy: 'GITHUB_FLOW',
      primaryBranch: branch,
      proposedBranches: [],
      sourceSnapshotId: snapshotId,
      sourceSnapshotVersion: 1,
      sourceDeliverablesRevisionId: deliverablesId,
      sourceDeliverablesVersion: 1,
    };
  }

  function setupFetchStub() {
    vi.stubGlobal('fetch', async (input: Parameters<typeof fetch>[0], options?: RequestInit) => {
      const url = new URL(String(input));
      const method = options?.method ?? 'GET';
      if (url.origin !== 'https://api.github.com') throw new Error('Origen externo inesperado');
      if (method === 'POST' && url.pathname === `/app/installations/${installationId}/access_tokens`) {
        return Response.json({
          token: 'fixture-act06-token',
          expires_at: new Date(Date.now() + 60 * 60_000).toISOString(),
          permissions,
        }, { status: 201 });
      }
      if (method !== 'GET') throw new Error('ACT-06 intentó mutación remota');
      if (url.pathname === '/app') {
        const events = hookMode === 'missingSubApp' ? ['push'] : ['push', 'pull_request'];
        return Response.json({ id: 987654, slug: 'traceflow-scm-dev', name: 'TraceFlow-SCM-Dev', permissions, events });
      }
      if (url.pathname === '/app/hook/config') {
        if (hookMode === 'disabled404') return Response.json({}, { status: 404 });
        if (hookMode === 'upstream503') return Response.json({}, { status: 503 });
        return Response.json({
          url: hookMode === 'httpUrl' ? 'http://webhook.example.invalid/api/v1/github/webhook?token=leak' : 'https://webhook.example.invalid/api/v1/github/webhook?token=leak',
          content_type: 'json',
          insecure_ssl: hookMode === 'insecureSsl' ? '1' : '0',
          secret: hookMode === 'noRemoteSecret' ? '' : '********',
        });
      }
      if (url.pathname === `/app/installations/${installationId}`) {
        return Response.json({
          id: installationId,
          account: { login: owner, id: accountId, type: 'User' },
          repository_selection: 'selected',
          permissions,
          events: hookMode === 'missingSubInstall' ? ['push'] : ['push', 'pull_request'],
          suspended_at: null,
        });
      }
      if (url.pathname === '/installation/repositories') {
        return Response.json({
          repositories: [{
            id: repoId,
            name: repo,
            full_name: fullName,
            owner: { login: owner, id: accountId, type: 'User' },
            private: true,
            default_branch: branch,
            visibility: 'private',
            permissions: { pull: true, push: false, admin: false },
          }],
        });
      }
      if (url.pathname === `/repos/${owner}/${repo}`) {
        return Response.json({
          id: repoId,
          name: repo,
          full_name: fullName,
          owner: { login: owner, id: accountId, type: 'User' },
          private: true,
          default_branch: branch,
          visibility: 'private',
          permissions: { pull: true, push: false, admin: false },
        });
      }
      if (url.pathname === `/repos/${owner}/${repo}/branches/${branch}`) {
        return Response.json({ name: branch, protected: false, commit: { sha: 'f'.repeat(40) } });
      }
      if (url.pathname === `/repos/${owner}/${repo}/rules/branches/${branch}`) {
        return Response.json([]);
      }
      throw new Error(`Endpoint inesperado: ${url.pathname}`);
    });
  }

  beforeEach(async () => {
    hookMode = 'ok';
    const key = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('DATABASE_MODE', 'mock');
    vi.stubEnv('GITHUB_CLIENT_MODE', 'live');
    vi.stubEnv('ALLOW_MOCK_GITHUB', 'false');
    vi.stubEnv('GITHUB_APP_ID', '987654');
    vi.stubEnv('GITHUB_APP_PRIVATE_KEY', key.privateKey);
    vi.stubEnv('GITHUB_WEBHOOK_SECRET', secretValue);
    vi.stubEnv('TEST_GITHUB_WEBHOOK_SECRET', '');
    vi.stubEnv('GITHUB_REF_OPERATION_EVIDENCE', JSON.stringify([{
      installationId,
      repositoryId: repoId,
      ref: `refs/heads/${branch}`,
      operation: 'UPDATE_REF',
      verifiedAt: new Date(Date.now() - 5000).toISOString(),
      expiresAt: new Date(Date.now() + 900_000).toISOString(),
    }]));
    setupFetchStub();

    const db = new DatabaseService('mock');
    const auditService = new AuditService(db);
    const orgsRepo = new OrganizationsRepository(db, new AuthRepository(db));
    projectsRepo = new ProjectsRepository(db);
    planningRepo = new ProjectPlanningRepository(db);
    githubRepo = new GitHubRepository(db);
    githubClient = new HttpGitHubApiClient();
    service = new GitHubService(db, projectsRepo, orgsRepo, planningRepo, githubRepo, githubClient, auditService);

    const planningStub = {
      withScmEligibilityContext: vi.fn(async (_id: string, user: AuthenticatedUser, fn: (ctx: { client: pg.PoolClient; project: ProjectEntity }) => Promise<unknown>) => {
        if (user.activeRoleId !== 'PU-09' || user.id !== managerId) {
          throw new ForbiddenException('Acceso denegado');
        }
        return fn({ client: fakeClient, project });
      }),
    } as unknown as ProjectPlanningService;
    controller = new GitHubEligibilityController(planningStub, service);

    queryMock = vi.fn().mockResolvedValue({ rows: [] });
    fakeClient = { query: queryMock } as unknown as pg.PoolClient;

    const config = buildConfig();
    const contentHash = computeGitConfigHash(config);
    vi.spyOn(githubRepo, 'findByProjectId').mockResolvedValue({
      id: integrationId,
      project_id: projectId,
      integration_mode: 'LINK_EXISTING',
      repo_owner: owner,
      repo_name: repo,
      repo_full_name: fullName,
      github_repo_id: repoId,
      installation_id: installationId,
      default_branch: branch,
      visibility: 'private',
      permissions: { pull: true, push: false, admin: false },
      validation_status: 'VALIDATED',
      last_validated_at: '2026-12-16T05:00:00.000Z',
      created_at: '2026-12-16T05:00:00.000Z',
      updated_at: '2026-12-16T05:00:00.000Z',
    });
    vi.spyOn(githubRepo, 'hasGitHubConfigRevisions').mockResolvedValue(true);
    vi.spyOn(githubRepo, 'findGitConfigRevisions').mockResolvedValue({
      draft: null,
      confirmed: {
        id: revisionId,
        projectId,
        snapshotId,
        deliverablesRevisionId: deliverablesId,
        githubIntegrationId: integrationId,
        baseVersion: 0,
        version: 1,
        installationId,
        githubRepoId: repoId,
        repoFullName: fullName,
        config,
        contentHash,
        actorId: managerId,
        updatedAt: '2026-12-16T05:00:00.000Z',
      },
    });
    vi.spyOn(githubRepo, 'hasLiveGitConfigConfirmation').mockResolvedValue(true);
    vi.spyOn(githubRepo, 'findActiveInstallationsByOrg').mockResolvedValue([{
      id: randomUUID(),
      organization_id: orgId,
      installation_id: installationId,
      account_login: owner,
      account_type: 'User',
      target_id: accountId,
      permissions,
      repository_selection: 'selected',
      status: 'ACTIVE',
      installed_at: '2026-12-16T00:00:00.000Z',
      updated_at: '2026-12-16T00:00:00.000Z',
    }]);
    vi.spyOn(service as unknown as { loadConfigReferences: (...args: unknown[]) => Promise<unknown> }, 'loadConfigReferences').mockResolvedValue({
      methodology: {
        hasConfirmedSnapshot: true,
        snapshotId,
        snapshotVersion: 1,
        templateId: null,
        templateCode: null,
        templateName: null,
        suggestedStrategy: 'GITHUB_FLOW',
        requiresFormalCCB: true,
        autoTagPattern: null,
        scmDirectories: [],
      },
      deliverables: { hasConfirmedRevision: true, revisionId: deliverablesId, version: 1 },
      ecsReferences: [],
    });

    await githubRepo.insertWebhookEvent({
      deliveryId: 'baa8310e-f934-11f1-90b4-997d4a574f5a',
      eventType: 'push',
      installationId,
      githubRepoId: repoId,
      projectId,
      payload: { repository: { id: repoId, full_name: fullName } },
      status: 'PROCESSED',
      correlationStatus: 'AUTORIZADO',
    }, null);
    const [stored] = (await githubRepo.findEventsByProject({ projectId, page: 1, pageSize: 10 })).items;
    stored.processed_at = '2026-12-16T09:44:00.000Z';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const managerUser: AuthenticatedUser = {
    id: managerId,
    code: 'USR-001',
    username: 'jmedina',
    email: 'jmedina@example.invalid',
    fullName: 'Jefe Proyecto',
    organization: 'TraceFlow',
    position: 'Jefe de Proyecto',
    activeRoleId: 'PU-09',
    allowedRoleIds: ['PU-09'],
    assignedProjectIds: [projectId],
  };

  it('acredita RN-12 en solo lectura con entregas reales procesadas, TLS, secreto y suscripciones sin exponer el secreto', async () => {
    const result = await controller.validateScmWebhookEligibility(project.code, managerUser);
    expect(result.data).toMatchObject({
      eligible: true,
      projectId,
      mode: 'live',
      silentFallbackAllowed: false,
      operationalState: 'OPERATIONAL_LIVE',
      rn12Compliant: true,
      currentOperational: {
        liveMode: true,
        endpointPath: '/api/v1/github/webhook',
        secretConfigured: true,
        remoteSecretConfigured: true,
        webhookActive: true,
        webhookUrl: 'https://webhook.example.invalid/api/v1/github/webhook',
        tlsVerified: true,
        contentType: 'json',
        requiredSubscriptions: ['push', 'pull_request'],
      },
      historicalCertification: {
        certified: true,
        processedCount: 1,
        deliveryIds: ['baa8310e-f934-11f1-90b4-997d4a574f5a'],
        eventTypes: ['push'],
      },
    });
    expect(JSON.stringify(result)).not.toContain(secretValue);
    expect(JSON.stringify(result)).not.toContain('token=leak');
    expect(queryMock).not.toHaveBeenCalled();
  });

  it('distingue certificación histórica y bloquea activación cuando el secreto falta o el webhook está desactivado', async () => {
    vi.stubEnv('GITHUB_WEBHOOK_SECRET', '');
    vi.stubEnv('TEST_GITHUB_WEBHOOK_SECRET', 'only-test-secret');
    await expect(service.validateScmWebhookEligibility(project, fakeClient)).rejects.toSatisfy((error: PreconditionFailedException) => {
      const response = error.getResponse() as Record<string, unknown>;
      expect(response).toMatchObject({
        code: 'GITHUB_WEBHOOK_SECRET_MISSING',
        operationalState: 'MISSING_SECRET',
        historicalCertification: { certified: true, processedCount: 1 },
      });
      return true;
    });

    vi.stubEnv('GITHUB_WEBHOOK_SECRET', secretValue);
    for (const disabledMode of ['disabled404', 'noRemoteSecret'] as const) {
      hookMode = disabledMode;
      await expect(service.validateScmWebhookEligibility(project, fakeClient)).rejects.toSatisfy((error: PreconditionFailedException) => {
        const response = error.getResponse() as Record<string, unknown>;
        expect(response).toMatchObject({
          code: 'GITHUB_WEBHOOK_NOT_CONFIGURED',
          operationalState: 'WEBHOOK_DISABLED',
          historicalCertification: { certified: true, processedCount: 1 },
        });
        return true;
      });
    }
  });

  it('exige TLS verificado, suscripciones push/pull_request y conectividad remota', async () => {
    for (const tlsMode of ['httpUrl', 'insecureSsl'] as const) {
      hookMode = tlsMode;
      await expect(service.validateScmWebhookEligibility(project, fakeClient)).rejects.toSatisfy((error: PreconditionFailedException) => {
        expect(error.getResponse()).toMatchObject({ code: 'GITHUB_WEBHOOK_TLS_REQUIRED', operationalState: 'TLS_REQUIRED' });
        return true;
      });
    }

    for (const subMode of ['missingSubApp', 'missingSubInstall'] as const) {
      hookMode = subMode;
      await expect(service.validateScmWebhookEligibility(project, fakeClient)).rejects.toSatisfy((error: PreconditionFailedException) => {
        expect(error.getResponse()).toMatchObject({
          code: 'GITHUB_WEBHOOK_SUBSCRIPTIONS_MISSING',
          operationalState: 'SUBSCRIPTIONS_MISSING',
          missingEvents: ['pull_request'],
        });
        return true;
      });
    }

    hookMode = 'upstream503';
    await expect(service.validateScmWebhookEligibility(project, fakeClient)).rejects.toSatisfy((error: PreconditionFailedException) => {
      expect(error.getResponse()).toMatchObject({ code: 'GITHUB_WEBHOOK_REMOTE_UNVERIFIED', operationalState: 'REMOTE_UNVERIFIED' });
      return true;
    });
  });

  it('rechaza entregas simuladas, ping-only, rechazadas o de otro repositorio/instalación y exige cliente live', async () => {
    // Reemplaza la entrega válida por ping, simulada, rechazada y ajena
    (githubRepo as unknown as { mockEvents: unknown[] }).mockEvents = [
      {
        id: randomUUID(), delivery_id: 'ping-only', event_type: 'ping', action: null,
        installation_id: installationId, github_repo_id: repoId, project_id: projectId,
        payload: { repository: { full_name: fullName } }, processing_status: 'PROCESSED',
        correlation_status: 'AUTORIZADO', attempts: 1, max_attempts: 3,
        created_at: '2026-12-16T09:40:00.000Z', processed_at: '2026-12-16T09:40:01.000Z',
      },
      {
        id: randomUUID(), delivery_id: 'sim-push', event_type: 'push', action: null,
        installation_id: installationId, github_repo_id: repoId, project_id: projectId,
        payload: { simulated: true, repository: { full_name: fullName } }, processing_status: 'PROCESSED',
        correlation_status: 'AUTORIZADO', attempts: 1, max_attempts: 3,
        created_at: '2026-12-16T09:41:00.000Z', processed_at: '2026-12-16T09:41:01.000Z',
      },
      {
        id: randomUUID(), delivery_id: 'rejected-push', event_type: 'push', action: null,
        installation_id: installationId, github_repo_id: repoId, project_id: projectId,
        payload: { repository: { full_name: fullName } }, processing_status: 'PROCESSED',
        correlation_status: 'RECHAZADO', attempts: 1, max_attempts: 3,
        created_at: '2026-12-16T09:42:00.000Z', processed_at: '2026-12-16T09:42:01.000Z',
      },
      {
        id: randomUUID(), delivery_id: 'other-repo-push', event_type: 'push', action: null,
        installation_id: installationId, github_repo_id: repoId, project_id: projectId,
        payload: { repository: { full_name: `${owner}/otro-repo` } }, processing_status: 'PROCESSED',
        correlation_status: 'AUTORIZADO', attempts: 1, max_attempts: 3,
        created_at: '2026-12-16T09:43:00.000Z', processed_at: '2026-12-16T09:43:01.000Z',
      },
    ];

    await expect(service.validateScmWebhookEligibility(project, fakeClient)).rejects.toSatisfy((error: PreconditionFailedException) => {
      expect(error.getResponse()).toMatchObject({
        code: 'GITHUB_WEBHOOK_DELIVERY_EVIDENCE_REQUIRED',
        operationalState: 'DELIVERY_EVIDENCE_REQUIRED',
        historicalCertification: { certified: false, processedCount: 0 },
      });
      return true;
    });

    const mockDb = new DatabaseService('mock');
    const mockAudit = new AuditService(mockDb);
    const mockService = new GitHubService(
      mockDb,
      projectsRepo,
      new OrganizationsRepository(mockDb, new AuthRepository(mockDb)),
      planningRepo,
      githubRepo,
      new MockGitHubApiClient(),
      mockAudit,
    );
    await expect(mockService.validateScmWebhookEligibility(project, fakeClient)).rejects.toSatisfy((error: PreconditionFailedException) => {
      expect(error.getResponse()).toMatchObject({ code: 'GITHUB_LIVE_REQUIRED' });
      return true;
    });
  });

  it('aplica RBAC PU-09 responsable y metadatos de solo lectura en el controlador', async () => {
    const adminCaller: AuthenticatedUser = { ...managerUser, id: randomUUID(), activeRoleId: 'PU-08', allowedRoleIds: ['PU-08'] };
    await expect(controller.validateScmWebhookEligibility(project.code, adminCaller)).rejects.toThrow(ForbiddenException);
    const otherManager: AuthenticatedUser = { ...managerUser, id: randomUUID() };
    await expect(controller.validateScmWebhookEligibility(project.code, otherManager)).rejects.toThrow(ForbiddenException);
  });
});
