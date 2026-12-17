import 'reflect-metadata';
import { ForbiddenException, PreconditionFailedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter.js';
import type { AuthenticatedUser } from '../src/common/types/index.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { OrganizationsRepository } from '../src/modules/organizations/organizations.repository.js';
import { ProjectsRepository } from '../src/modules/projects/projects.repository.js';
import { RfcsRepository } from '../src/modules/rfcs/rfcs.repository.js';
import { RfcsService } from '../src/modules/rfcs/rfcs.service.js';
import { DatabaseService } from '../src/database/database.service.js';
import { ProjectActivationService } from '../src/modules/github/project-activation.service.js';

describe('ACT-07 / ACT-09 · Filtros de error estructurados y salvaguarda DA-04', () => {
  it('HttpExceptionFilter preserva code, impediments y checks en HTTP 412 sin exponer internos', () => {
    const filter = new HttpExceptionFilter();
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({ url: '/api/v1/projects/PRJ-001/activate' }),
      }),
    } as any;

    filter.catch(
      new PreconditionFailedException({
        code: 'PROJECT_ACTIVATION_PRECONDITIONS_FAILED',
        message: 'Precondiciones pendientes.',
        impediments: [{ key: 'webhook', label: 'Webhook RN-12', code: 'GITHUB_WEBHOOK_NOT_CONFIGURED' }],
      }),
      host,
    );

    expect(status).toHaveBeenCalledWith(412);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 412,
        message: 'Precondiciones pendientes.',
        code: 'PROJECT_ACTIVATION_PRECONDITIONS_FAILED',
        impediments: expect.arrayContaining([
          expect.objectContaining({ key: 'webhook', code: 'GITHUB_WEBHOOK_NOT_CONFIGURED' }),
        ]),
      }),
    );
  });

  it('RfcsService bloquea en modo PostgreSQL proyectos ACTIVO sin integración GitHub o sin DA-04, y rechaza bypass fuera de test', async () => {
    const db = new DatabaseService('postgres');
    const authRepo = new AuthRepository(db);
    const orgRepo = new OrganizationsRepository(db, authRepo);
    const projectsRepo = new ProjectsRepository(db);
    const rfcsRepo = new RfcsRepository(db);
    const auditService = new AuditService(db);
    vi.spyOn(auditService, 'logEvent').mockResolvedValue({
      id: 'aud-mock',
      sequenceNumber: 1,
      eventCode: 'EVT-RFC-CREATED',
      currLogHash: 'hash',
      prevLogHash: '0'.repeat(64),
    } as any);

    const project = {
      id: 'b0000001-0000-0000-0000-000000000099',
      code: 'PRJ-DA04-TEST',
      project_key: 'DA04-TST',
      name: 'Proyecto DA-04 Test',
      description: '',
      client_name: 'Cliente',
      status: 'ACTIVO',
      organization_id: 'c0000001-0000-0000-0000-000000000001',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    vi.spyOn(projectsRepo, 'findByIdOrCode').mockResolvedValue(project as any);
    vi.spyOn(orgRepo, 'findMember').mockResolvedValue({
      id: 'm-1',
      organization_id: project.organization_id,
      user_id: 'a0000001-0000-0000-0000-000000000001',
      role_in_org: 'OWNER',
      status: 'ACTIVE',
      joined_at: new Date().toISOString(),
    });
    vi.spyOn(rfcsRepo, 'findEcsByIdOrCode').mockResolvedValue({
      id: 'c0000001-0000-0000-0000-000000000001',
      project_id: project.id,
      code: 'ECS-TEST',
      name: 'ECS Test',
      item_type: 'CODIGO_FUENTE',
      current_library: 'TRABAJO',
      current_version: '1.0.0',
    });
    vi.spyOn(rfcsRepo, 'getNextCode').mockResolvedValue('RFC-2026-9999');
    vi.spyOn(rfcsRepo, 'create').mockImplementation(async (entity) => entity);

    const caller: AuthenticatedUser = {
      id: 'a0000001-0000-0000-0000-000000000001',
      code: 'USR-001',
      username: 'jmedina',
      email: 'jmedina@exodo.pe',
      fullName: 'Joan Medina',
      organization: 'ÉXODO S.A.C.',
      position: 'Solicitante',
      activeRoleId: 'PU-01',
      allowedRoleIds: ['PU-01'],
      assignedProjectIds: [project.id],
    };

    const payload = {
      projectId: project.code,
      targetEcsId: 'ECS-TEST',
      title: 'Prueba de salvaguarda DA-04 estricta',
      description: 'Descripción suficientemente larga para validación.',
      justification: 'Justificación suficientemente larga para validación.',
      priority: 'MEDIA' as const,
    };

    const mockGitHubRepo = {
      findByProjectId: vi.fn().mockResolvedValue({
        id: 'gh-1',
        project_id: project.id,
        installation_id: 187993171,
        validation_status: 'VALIDATED',
      }),
      findInstallationByOrgAndId: vi.fn().mockResolvedValue({
        id: 'inst-1',
        organization_id: project.organization_id,
        installation_id: 187993171,
        status: 'ACTIVE',
      }),
      hasGitHubConfigRevisions: vi.fn().mockResolvedValue(true),
      findGitConfigRevisions: vi.fn().mockResolvedValue({
        confirmed: { id: 'rev-1', projectId: project.id, githubIntegrationId: 'gh-1', contentHash: 'abc' },
      }),
      hasLiveGitConfigConfirmation: vi.fn().mockResolvedValue(true),
    } as any;

    const mockPlanningRepo = {
      findSetupByProjectId: vi.fn().mockResolvedValue({
        id: 'setup-1',
        project_id: project.id,
        wizard_completed: false,
        validation_completed: true,
        github_completed: true,
        draft_payload: {},
      }),
    } as any;

    const service = new RfcsService(
      rfcsRepo,
      projectsRepo,
      auditService,
      orgRepo,
      db,
      mockGitHubRepo,
      mockPlanningRepo,
    );

    // Sin da04Confirmed / wizard_completed -> rechazado 403
    await expect(service.createRfc(payload, caller)).rejects.toThrow(ForbiddenException);

    // En NODE_ENV=development, ALLOW_MOCK_GITHUB_ACTIVATION=true NO debe saltar DA-04
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ALLOW_MOCK_GITHUB_ACTIVATION', 'true');
    try {
      await expect(service.createRfc(payload, caller)).rejects.toThrow(ForbiddenException);
    } finally {
      vi.unstubAllEnvs();
    }

    // Con integración UNLINKED -> rechazado incluso si setup estuviera completo
    mockPlanningRepo.findSetupByProjectId.mockResolvedValue({
      id: 'setup-1',
      project_id: project.id,
      wizard_completed: true,
      validation_completed: true,
      github_completed: true,
      draft_payload: { da04: { da04Confirmed: true } },
    });
    mockGitHubRepo.findByProjectId.mockResolvedValueOnce({
      id: 'gh-1',
      project_id: project.id,
      installation_id: 187993171,
      validation_status: 'UNLINKED',
    });
    await expect(service.createRfc(payload, caller)).rejects.toThrow(/UNLINKED|no dispone de una integración GitHub validada/i);

    // Con estado ACTIVO + VALIDATED + ACTIVE installation + live confirmation + DA-04 -> PERMITIDO
    const created = await service.createRfc(payload, caller);
    expect(created.status).toBe('REGISTRADA');
    expect(created.code).toBe('RFC-2026-9999');
  });

  it('ProjectActivationService reutiliza contexto GitHub dentro de la misma evaluación y diferencia disponible, timeout transitorio y degradación real', async () => {
    const db = new DatabaseService('postgres');
    const project = {
      id: 'b0000001-0000-0000-0000-000000000111',
      code: 'PRJ-ELIG-OPT',
      name: 'Proyecto Optimización Elegibilidad',
      status: 'ACTIVO',
      organization_id: 'c0000001-0000-0000-0000-000000000001',
    };
    const caller: AuthenticatedUser = {
      id: 'a0000001-0000-0000-0000-000000000001',
      code: 'USR-001',
      username: 'jmedina',
      email: 'jmedina@exodo.pe',
      fullName: 'Joan Medina',
      organization: 'ÉXODO S.A.C.',
      position: 'Jefe de Proyecto',
      activeRoleId: 'PU-09',
      allowedRoleIds: ['PU-09'],
      assignedProjectIds: [project.id],
    };
    const setupState = {
      snapshot: { id: 'snap-1', methodologyCode: 'CASCADA', snapshotVersion: 2 },
      planning: { confirmed: { id: 'plan-1', version: 1, activities: [{ code: 'A1' }] } },
      teamConfig: {
        confirmed: { id: 'team-1', config: { assignments: [{ userId: caller.id }, { userId: 'u-dev-1' }] } },
        revalidation: { required: false, reasons: [] },
      },
      deliverables: {
        confirmed: { id: 'deliv-1', config: { items: [{ code: 'D1' }] } },
        revalidation: { required: false, reasons: [] },
      },
      setup: {
        wizard_completed: true,
        validation_completed: true,
        github_completed: true,
        draft_payload: { da04: { da04Confirmed: true } },
      },
    };
    const planningService = {
      withScmEligibilityContext: vi.fn(async (_id, _caller, fn) =>
        fn({ client: {} as any, project, organizationId: project.organization_id, accounts: [] }),
      ),
      inspectScmSetupState: vi.fn().mockResolvedValue(setupState),
      validateScmTeamEligibilityInContext: vi.fn().mockResolvedValue({ teamRevisionId: 'team-1' }),
      validateScmMethodologyEligibilityInContext: vi.fn().mockResolvedValue({ requiredDeliverables: 1, deliverablesRevisionId: 'deliv-1' }),
    } as any;

    const resolvedContext = {
      eligibility: {
        eligible: true,
        projectId: project.id,
        mode: 'live' as const,
        silentFallbackAllowed: false,
        integrationId: 'gh-1',
        revisionId: 'rev-1',
        revisionVersion: 3,
        installationId: 187993171,
        repositoryId: 1499,
        repositoryFullName: 'Org/Repo',
        branch: 'master',
        evidenceExpiresAt: '2027-01-01T00:00:00.000Z',
      },
      scoped: { permissions: { contents: 'write' }, token: { permissions: { contents: 'write' } } },
      capabilities: { writeStatus: 'VERIFIED', verifiedOperations: [] },
      revision: { id: 'rev-1' },
      methodology: { hasConfirmedSnapshot: true, snapshotId: 'snap-1' },
      ecsReferences: [],
    };
    const githubService = {
      validateScmGitHubEligibilityWithContext: vi.fn().mockResolvedValue(resolvedContext),
      validateScmBranchPermissionsAndDependencies: vi.fn().mockResolvedValue({
        strategy: 'GIT_FLOW',
        dependencies: { proposedTotal: 2 },
        warnings: [],
      }),
      validateScmWebhookEligibility: vi.fn().mockResolvedValue({
        operationalState: 'OPERATIONAL_LIVE',
        historicalCertification: {
          certified: true,
          processedCount: 1,
          totalEventsForProject: 1,
          deliveryIds: ['del-1'],
          eventTypes: ['push'],
          latestProcessedAt: '2026-12-16T22:00:00.000Z',
        },
      }),
    } as any;

    const activationService = new ProjectActivationService(
      db,
      {} as any,
      {} as any,
      planningService,
      {} as any,
      githubService,
      {} as any,
    );

    // 1) GitHub disponible: reutiliza contexto y aprueba 7/7
    const okResult = await activationService.evaluateActivationEligibility(project.code, caller);
    expect(okResult.overallEligible).toBe(true);
    expect(okResult.da04Confirmed).toBe(true);
    expect(okResult.summary.passedCount).toBe(7);
    expect(githubService.validateScmGitHubEligibilityWithContext).toHaveBeenCalledTimes(1);
    expect(githubService.validateScmBranchPermissionsAndDependencies).toHaveBeenCalledWith(project, expect.anything(), resolvedContext);
    expect(githubService.validateScmWebhookEligibility).toHaveBeenCalledWith(project, expect.anything(), resolvedContext);
    // Verifica conteo único sin duplicar al jefe de proyecto si también figura en assignments
    expect(okResult.checks.find((c) => c.key === 'team')?.details).toEqual(
      expect.objectContaining({ memberCount: 2 }),
    );

    // 2) Timeout transitorio en webhook -> status PENDING (no BLOCKED) + remoteFailureKind=TIMEOUT
    githubService.validateScmWebhookEligibility.mockRejectedValueOnce(
      new PreconditionFailedException({
        code: 'GITHUB_WEBHOOK_REMOTE_UNVERIFIED',
        operationalState: 'REMOTE_UNVERIFIED',
        remoteFailureKind: 'TIMEOUT',
        remoteHttpStatus: null,
        historicalCertification: { certified: true, processedCount: 1, totalEventsForProject: 1, deliveryIds: ['del-1'], eventTypes: ['push'], latestProcessedAt: null },
      }),
    );
    const timeoutResult = await activationService.evaluateActivationEligibility(project.code, caller);
    expect(timeoutResult.overallEligible).toBe(false);
    const timeoutWebhook = timeoutResult.checks.find((c) => c.key === 'webhook');
    expect(timeoutWebhook?.status).toBe('PENDING');
    expect(timeoutWebhook?.details).toEqual(expect.objectContaining({ remoteFailureKind: 'TIMEOUT' }));
    expect(timeoutWebhook?.summary).toMatch(/Tiempo de espera agotado/i);

    // 3) Rechazo remoto 403 -> status BLOCKED + remoteFailureKind=REMOTE_REJECTION
    githubService.validateScmWebhookEligibility.mockRejectedValueOnce(
      new PreconditionFailedException({
        code: 'GITHUB_WEBHOOK_REMOTE_UNVERIFIED',
        operationalState: 'REMOTE_UNVERIFIED',
        remoteFailureKind: 'REMOTE_REJECTION',
        remoteHttpStatus: 403,
        historicalCertification: { certified: false, processedCount: 0, totalEventsForProject: 0, deliveryIds: [], eventTypes: [], latestProcessedAt: null },
      }),
    );
    const rejectedResult = await activationService.evaluateActivationEligibility(project.code, caller);
    const rejectedWebhook = rejectedResult.checks.find((c) => c.key === 'webhook');
    expect(rejectedWebhook?.status).toBe('BLOCKED');
    expect(rejectedWebhook?.summary).toMatch(/rechazó la consulta.*403/i);

    // 4) Entregas existentes pero ninguna elegible RN-12 -> explicación explícita
    githubService.validateScmWebhookEligibility.mockRejectedValueOnce(
      new PreconditionFailedException({
        code: 'GITHUB_WEBHOOK_DELIVERY_EVIDENCE_REQUIRED',
        operationalState: 'DELIVERY_EVIDENCE_REQUIRED',
        historicalCertification: { certified: false, processedCount: 0, totalEventsForProject: 2, deliveryIds: [], eventTypes: [], latestProcessedAt: null },
      }),
    );
    const nonEligibleResult = await activationService.evaluateActivationEligibility(project.code, caller);
    const nonEligibleWebhook = nonEligibleResult.checks.find((c) => c.key === 'webhook');
    expect(nonEligibleWebhook?.status).toBe('PENDING');
    expect(nonEligibleWebhook?.summary).toMatch(/2 entrega\(s\) registrada\(s\).*NONE/i);
  });
});
