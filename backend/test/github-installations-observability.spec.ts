/**
 * TraceFlow SCM — Pruebas unitarias H02-C.3.2
 * Instalaciones organizacionales GitHub, protección cross-org (DA-06),
 * idempotencia, diferenciación mock/live y observabilidad solo lectura de eventos/webhooks.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../src/database/database.service.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { OrganizationsRepository } from '../src/modules/organizations/organizations.repository.js';
import { ProjectsRepository } from '../src/modules/projects/projects.repository.js';
import { ProjectPlanningRepository } from '../src/modules/projects/project-planning.repository.js';
import { GitHubRepository } from '../src/modules/github/github.repository.js';
import { GitHubService } from '../src/modules/github/github.service.js';
import { MockGitHubApiClient, type IGitHubApiClient } from '../src/modules/github/github-api.client.js';
import type { AuthenticatedUser } from '../src/common/types/index.js';

describe('TraceFlow SCM — H02-C.3.2: Instalaciones organizacionales y observabilidad GitHub', () => {
  let db: DatabaseService;
  let auditService: AuditService;
  let authRepo: AuthRepository;
  let orgsRepo: OrganizationsRepository;
  let projectsRepo: ProjectsRepository;
  let planningRepo: ProjectPlanningRepository;
  let githubRepo: GitHubRepository;
  let githubClient: MockGitHubApiClient;
  let githubService: GitHubService;

  const userJoanOwner: AuthenticatedUser = {
    id: 'a0000001-0000-0000-0000-000000000001',
    code: 'USR-001',
    username: 'jmedina',
    email: 'jmedina@exodo.pe',
    fullName: 'Joan Cristian Medina Quispe',
    organization: 'ÉXODO S.A.C.',
    position: 'Director de Calidad',
    activeRoleId: 'PU-09',
    allowedRoleIds: ['PU-01', 'PU-02', 'PU-09'],
    assignedProjectIds: ['PRJ-001', 'PRJ-TEST-01'],
  };

  const userRenzoDev: AuthenticatedUser = {
    id: 'a0000001-0000-0000-0000-000000000002',
    code: 'USR-002',
    username: 'rantayhua',
    email: 'rantayhua@exodo.pe',
    fullName: 'Renzo Antonio Antayhua Mamani',
    organization: 'ÉXODO S.A.C.',
    position: 'Arquitecto de Software',
    activeRoleId: 'PU-03',
    allowedRoleIds: ['PU-03'],
    assignedProjectIds: ['PRJ-TEST-01'],
  };

  const userPlatformAdminPu08: AuthenticatedUser = {
    id: 'a0000001-0000-0000-0000-000000000008',
    code: 'USR-008',
    username: 'admin_plat',
    email: 'admin@exodo.pe',
    fullName: 'Admin Plataforma PU08',
    organization: 'ÉXODO S.A.C.',
    position: 'Administrador de Plataforma',
    activeRoleId: 'PU-08',
    allowedRoleIds: ['PU-08'],
    assignedProjectIds: [],
  };

  const userExterno: AuthenticatedUser = {
    id: 'a0000001-0000-0000-0000-000000000099',
    code: 'USR-099',
    username: 'cexterno',
    email: 'cexterno@otra.pe',
    fullName: 'Carlos Externo',
    organization: 'OTRA S.A.C.',
    position: 'Owner Externo',
    activeRoleId: 'PU-09',
    allowedRoleIds: ['PU-09'],
    assignedProjectIds: ['PRJ-OTRA-01'],
  };

  const projectTestId = 'b0000001-0000-0000-0000-000000000010';
  const projectOtraId = 'b0000001-0000-0000-0000-000000000099';
  const orgOtraId = '00000000-0000-0000-0000-000000000099';

  beforeEach(async () => {
    db = new DatabaseService('mock');
    auditService = new AuditService(db);
    authRepo = new AuthRepository(db);
    orgsRepo = new OrganizationsRepository(db, authRepo);
    projectsRepo = new ProjectsRepository(db);
    planningRepo = new ProjectPlanningRepository(db);
    githubRepo = new GitHubRepository(db);
    githubClient = new MockGitHubApiClient();

    (authRepo as any).mockUsers.push(
      {
        id: userPlatformAdminPu08.id,
        code: userPlatformAdminPu08.code,
        username: userPlatformAdminPu08.username,
        email: userPlatformAdminPu08.email,
        password_hash: 'mock_hash',
        full_name: userPlatformAdminPu08.fullName,
        organization: userPlatformAdminPu08.organization,
        position: userPlatformAdminPu08.position,
        status: 'ACTIVE',
        primary_role_code: 'PU-08',
        assigned_role_codes: ['PU-08'],
        assigned_project_codes: [],
      },
      {
        id: userExterno.id,
        code: userExterno.code,
        username: userExterno.username,
        email: userExterno.email,
        password_hash: 'mock_hash',
        full_name: userExterno.fullName,
        organization: userExterno.organization,
        position: userExterno.position,
        status: 'ACTIVE',
        primary_role_code: 'PU-09',
        assigned_role_codes: ['PU-09'],
        assigned_project_codes: ['PRJ-OTRA-01'],
      },
    );

    // Agregar segunda organización + proyecto para pruebas negativas DA-06 cross-org
    (orgsRepo as any).organizations.push({
      id: orgOtraId,
      code: 'ORG-OTRA',
      name: 'Organización Externa S.A.C.',
      slug: 'org-otra',
      status: 'ACTIVE',
      created_by: userExterno.id,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    (orgsRepo as any).members.push({
      id: 'mem-otra-1',
      organization_id: orgOtraId,
      user_id: userExterno.id,
      role_in_org: 'OWNER',
      status: 'ACTIVE',
      joined_at: new Date().toISOString(),
    });

    const orgExodo = await orgsRepo.findByIdOrSlugOrCode('ORG-EXODO');
    (projectsRepo as any).projects.push(
      {
        id: projectTestId,
        code: 'PRJ-TEST-01',
        name: 'Proyecto Test C3.2',
        description: 'Proyecto de pruebas C3.2',
        organization_id: orgExodo!.id,
        status: 'BORRADOR',
        manager_id: userJoanOwner.id,
        created_by: userJoanOwner.id,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: projectOtraId,
        code: 'PRJ-OTRA-01',
        name: 'Proyecto Externo',
        description: 'Proyecto externo C3.2',
        organization_id: orgOtraId,
        status: 'BORRADOR',
        manager_id: userExterno.id,
        created_by: userExterno.id,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    );
    (projectsRepo as any).mockAssignments.push(
      {
        user_id: userJoanOwner.id,
        project_id: projectTestId,
        assigned_at: new Date().toISOString(),
      },
      {
        user_id: userRenzoDev.id,
        project_id: projectTestId,
        assigned_at: new Date().toISOString(),
      },
      {
        user_id: userExterno.id,
        project_id: projectOtraId,
        assigned_at: new Date().toISOString(),
      },
    );

    githubService = new GitHubService(
      db,
      projectsRepo,
      orgsRepo,
      planningRepo,
      githubRepo,
      githubClient,
      auditService,
    );
  });

  it('C3.2-RBAC-01: bloquea PU-08 y usuarios externos DA-06 al consultar o registrar instalaciones', async () => {
    await expect(
      githubService.getProjectInstallations('PRJ-TEST-01', userPlatformAdminPu08),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      githubService.getOrganizationInstallations('ORG-EXODO', userPlatformAdminPu08),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      githubService.registerProjectOrganizationInstallation(
        'PRJ-TEST-01',
        { installationId: 12345678 },
        userPlatformAdminPu08,
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      githubService.getProjectInstallations('PRJ-TEST-01', userExterno),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      githubService.registerProjectOrganizationInstallation(
        'PRJ-TEST-01',
        { installationId: 12345678 },
        userRenzoDev,
      ),
    ).rejects.toThrow(ForbiddenException);

    const readOnlyView = await githubService.getProjectInstallations('PRJ-TEST-01', userRenzoDev);
    expect(readOnlyView.canRegister).toBe(false);
    expect(readOnlyView.mode).toBe('mock');
    expect(readOnlyView.realInstallationAccreditationPossible).toBe(false);
  });

  it('C3.2-VAL-01: impide asociación cross-org (409), login esperado distinto (400), suspendida (400) y sin contents:read (403)', async () => {
    // 87654321 ya pertenece a ORG-OTRA
    await githubService.registerOrganizationInstallation('ORG-OTRA', 87654321, userExterno);

    await expect(
      githubService.registerProjectOrganizationInstallation(
        'PRJ-TEST-01',
        { installationId: 87654321 },
        userJoanOwner,
      ),
    ).rejects.toThrow(ConflictException);

    // Cuenta esperada no coincide
    githubClient.addMockInstallation({
      id: 777001,
      account: { login: 'real-owner-github', id: 7771, type: 'Organization' },
      repository_selection: 'selected',
      permissions: { metadata: 'read', contents: 'read' },
    });
    await expect(
      githubService.registerProjectOrganizationInstallation(
        'PRJ-TEST-01',
        { installationId: 777001, expectedAccountLogin: 'cuenta-distinta' },
        userJoanOwner,
      ),
    ).rejects.toThrow(BadRequestException);

    // Instalación suspendida
    githubClient.addMockInstallation({
      id: 777002,
      account: { login: 'exodo-suspendida', id: 7772, type: 'Organization' },
      repository_selection: 'selected',
      permissions: { metadata: 'read', contents: 'write' },
      suspended_at: '2026-12-01T10:00:00.000Z',
    });
    await expect(
      githubService.registerProjectOrganizationInstallation(
        'PRJ-TEST-01',
        { installationId: 777002 },
        userJoanOwner,
      ),
    ).rejects.toThrow(BadRequestException);

    // Sin permiso mínimo contents:read
    githubClient.addMockInstallation({
      id: 777003,
      account: { login: 'exodo-sin-contents', id: 7773, type: 'Organization' },
      repository_selection: 'selected',
      permissions: { metadata: 'read' },
    });
    await expect(
      githubService.registerProjectOrganizationInstallation(
        'PRJ-TEST-01',
        { installationId: 777003 },
        userJoanOwner,
      ),
    ).rejects.toThrow(ForbiddenException);

    // Inexistente en GitHub -> 404
    await expect(
      githubService.registerProjectOrganizationInstallation(
        'PRJ-TEST-01',
        { installationId: 999888777 },
        userJoanOwner,
      ),
    ).rejects.toThrow(NotFoundException);
  });

  it('C3.2-IDEM-01: registro idempotente, auditoría SHA-256 y diferenciación estricta mock vs live', async () => {
    githubClient.addMockInstallation({
      id: 44556677,
      account: { login: 'Exodo-Org-Dev', id: 4455, type: 'Organization' },
      repository_selection: 'selected',
      permissions: { metadata: 'read', contents: 'write' },
    });

    const first = await githubService.registerProjectOrganizationInstallation(
      'PRJ-TEST-01',
      { installationId: 44556677, expectedAccountLogin: 'exodo-org-dev' },
      userJoanOwner,
    );
    expect(first.wasIdempotent).toBe(false);
    expect(first.simulatedMode).toBe(true);
    expect(first.realInstallationAccredited).toBe(false);
    expect(first.installation.accountLogin).toBe('Exodo-Org-Dev');

    // Repetición idempotente no genera segundo audit_log
    const second = await githubService.registerProjectOrganizationInstallation(
      'PRJ-TEST-01',
      { installationId: 44556677, expectedAccountLogin: 'Exodo-Org-Dev' },
      userJoanOwner,
    );
    expect(second.wasIdempotent).toBe(true);
    expect(second.realInstallationAccredited).toBe(false);

    const regs = auditService
      .getAuditChain()
      .filter((a) => a.eventCode === 'GITHUB_INSTALLATION_REGISTERED');
    expect(regs).toHaveLength(1);
    expect(regs[0].payloadDiff.simulatedMode).toBe(true);
    expect(regs[0].payloadDiff.realInstallationAccredited).toBe(false);

    // En modo live (isMock = false), la instalación verificada sí acredita realInstallationAccredited
    const liveStubClient: IGitHubApiClient = {
      ...githubClient,
      isMock: false,
      generateAppJwt: () => 'jwt',
      probeAppConnection: async () => ({
        ok: true,
        state: 'AUTHENTICATED',
        reason: null,
        app: {
          id: 999,
          slug: 'traceflow-live-test',
          name: 'TraceFlow Live Test',
          htmlUrl: null,
          permissions: { metadata: 'read', contents: 'write' },
        },
      }),
      getAppWebhookConfig: githubClient.getAppWebhookConfig.bind(githubClient),
      getInstallationAccessToken: githubClient.getInstallationAccessToken.bind(githubClient),
      getInstallation: async (id: number) => githubClient.getInstallation(id),
      listInstallationRepositories: githubClient.listInstallationRepositories.bind(githubClient),
      listBranches: githubClient.listBranches.bind(githubClient),
      listCollaborators: githubClient.listCollaborators.bind(githubClient),
      getRepository: githubClient.getRepository.bind(githubClient),
      getBranch: githubClient.getBranch.bind(githubClient),
      getBranchRules: githubClient.getBranchRules.bind(githubClient),
      getCommit: githubClient.getCommit.bind(githubClient),
      validateRepoDraft: githubClient.validateRepoDraft.bind(githubClient),
    };
    const liveService = new GitHubService(
      db,
      projectsRepo,
      orgsRepo,
      planningRepo,
      githubRepo,
      liveStubClient,
      auditService,
    );

    const listedLive = await liveService.getProjectInstallations('PRJ-TEST-01', userJoanOwner);
    expect(listedLive.mode).toBe('live');
    expect(listedLive.realInstallationAccreditationPossible).toBe(true);
    const liveEntry = listedLive.items.find((i) => i.installationId === 44556677);
    expect(liveEntry?.simulatedMode).toBe(false);
    expect(liveEntry?.realInstallationAccredited).toBe(true);
  });

  it('C3.2-OBS-01: consulta eventos GitHub aislados por proyecto, redactados y con diagnóstico webhook solo lectura', async () => {
    await githubRepo.saveEvent({
      deliveryId: 'deliv-prj-test-1',
      eventType: 'push',
      installationId: 12345678,
      githubRepoId: 9001,
      projectId: projectTestId,
      status: 'PROCESSED',
      correlationStatus: 'AUTORIZADO',
      payload: {
        ref: 'refs/heads/main',
        before: '111111111111',
        after: '222222222222',
        repository: { full_name: 'exodo-org/pasarela-core' },
        sender: { login: 'jmedina' },
        commits: [{ message: 'feat: cierre hito C3.2 con token ghp_secret1234567890' }],
      },
    });
    await githubRepo.saveEvent({
      deliveryId: 'deliv-prj-test-2',
      eventType: 'push',
      installationId: 12345678,
      githubRepoId: 9001,
      projectId: projectTestId,
      status: 'FAILED',
      correlationStatus: 'OUT_OF_BAND',
      payload: {
        ref: 'refs/heads/hotfix',
        repository: { full_name: 'exodo-org/pasarela-core' },
        sender: { login: 'intruder' },
        commits: [],
      },
    });
    // Evento de otro proyecto no debe filtrarse hacia PRJ-TEST-01
    await githubRepo.saveEvent({
      deliveryId: 'deliv-otro-1',
      eventType: 'push',
      installationId: 87654321,
      githubRepoId: 9999,
      projectId: projectOtraId,
      status: 'PROCESSED',
      payload: { repository: { full_name: 'otra-org/otro-repo' } },
    });

    const eventsView = await githubService.getProjectEvents(
      'PRJ-TEST-01',
      { page: 1, pageSize: 10 },
      userJoanOwner,
    );
    expect(eventsView.mode).toBe('mock');
    expect(eventsView.counts.total).toBe(2);
    expect(eventsView.counts.processed).toBe(1);
    expect(eventsView.counts.failed).toBe(1);
    expect(eventsView.items.map((i) => i.deliveryId)).not.toContain('deliv-otro-1');
    expect(eventsView.items.find((i) => i.deliveryId === 'deliv-prj-test-1')?.payloadSummary.headCommitMessage).toContain(
      '[TOKEN_REDACTADO]',
    );
    expect(eventsView.webhookDiagnostics.endpointPath).toBe('/api/v1/github/webhook');
    expect(eventsView.webhookDiagnostics.webhookReadinessState).toBe('BLOCKED_MOCK_MODE');
    expect(eventsView.webhookDiagnostics.webhooksOperational).toBe(false);
    expect(eventsView.webhookDiagnostics.realWebhookAccredited).toBe(false);

    // Filtro por status y error ante status inválido
    const failedOnly = await githubService.getProjectEvents(
      'PRJ-TEST-01',
      { status: 'FAILED' },
      userRenzoDev,
    );
    expect(failedOnly.items).toHaveLength(1);
    expect(failedOnly.items[0].deliveryId).toBe('deliv-prj-test-2');

    await expect(
      githubService.getProjectEvents('PRJ-TEST-01', { status: 'INVALIDO' }, userJoanOwner),
    ).rejects.toThrow(BadRequestException);

    // PU-08 y externos rechazados también en observabilidad
    await expect(
      githubService.getProjectEvents('PRJ-TEST-01', {}, userPlatformAdminPu08),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      githubService.getProjectEvents('PRJ-TEST-01', {}, userExterno),
    ).rejects.toThrow(ForbiddenException);
  });
});
