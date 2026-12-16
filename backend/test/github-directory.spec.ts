import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../src/common/types/index.js';
import { DatabaseService } from '../src/database/database.service.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { HttpGitHubApiClient, MockGitHubApiClient } from '../src/modules/github/github-api.client.js';
import { GitHubRepository } from '../src/modules/github/github.repository.js';
import { GitHubService } from '../src/modules/github/github.service.js';
import { OrganizationsRepository } from '../src/modules/organizations/organizations.repository.js';
import { ProjectPlanningRepository } from '../src/modules/projects/project-planning.repository.js';
import { ProjectsRepository } from '../src/modules/projects/projects.repository.js';

describe('H02-C.2.1: Directorio de repositorios reales en solo lectura', () => {
  let db: DatabaseService;
  let orgsRepo: OrganizationsRepository;
  let projectsRepo: ProjectsRepository;
  let planningRepo: ProjectPlanningRepository;
  let githubRepo: GitHubRepository;
  let githubClient: MockGitHubApiClient;
  let auditService: AuditService;
  let service: GitHubService;

  const userJoanManager: AuthenticatedUser = {
    id: 'a0000001-0000-0000-0000-000000000001',
    code: 'USR-001',
    username: 'jmedina',
    email: 'jmedina@exodo.pe',
    fullName: 'Joan Cristian Medina Quispe',
    organization: 'ÉXODO S.A.C.',
    position: 'Director de Calidad',
    activeRoleId: 'PU-02',
    allowedRoleIds: ['PU-01', 'PU-02'],
    assignedProjectIds: ['PRJ-001'],
  };

  const userDevReader: AuthenticatedUser = {
    id: 'a0000001-0000-0000-0000-000000000002',
    code: 'USR-002',
    username: 'rantayhua',
    email: 'rantayhua@exodo.pe',
    fullName: 'Renzo Antonio Antayhua Mamani',
    organization: 'ÉXODO S.A.C.',
    position: 'Arquitecto de Software',
    activeRoleId: 'PU-03',
    allowedRoleIds: ['PU-03', 'PU-06'],
    assignedProjectIds: ['PRJ-001'],
  };

  const userPu08Admin: AuthenticatedUser = {
    id: 'a0000001-0000-0000-0000-000000000008',
    code: 'USR-008',
    username: 'sysadmin',
    email: 'admin@exodo.pe',
    fullName: 'Administrador Global',
    organization: 'ÉXODO S.A.C.',
    position: 'Admin',
    activeRoleId: 'PU-08',
    allowedRoleIds: ['PU-08'],
    assignedProjectIds: [],
  };

  const userExternal: AuthenticatedUser = {
    id: 'a0000001-0000-0000-0000-000000000099',
    code: 'USR-099',
    username: 'externo',
    email: 'externo@inca.pe',
    fullName: 'Externo Inca',
    organization: 'INCA S.A.C.',
    position: 'Gestor',
    activeRoleId: 'PU-09',
    allowedRoleIds: ['PU-09'],
    assignedProjectIds: [],
  };

  beforeEach(async () => {
    db = new DatabaseService('mock');
    auditService = new AuditService(db);
    orgsRepo = new OrganizationsRepository(db, new AuthRepository(db));
    projectsRepo = new ProjectsRepository(db);
    planningRepo = new ProjectPlanningRepository(db);
    githubRepo = new GitHubRepository(db);
    githubClient = new MockGitHubApiClient();
    service = new GitHubService(
      db,
      projectsRepo,
      orgsRepo,
      planningRepo,
      githubRepo,
      githubClient,
      auditService,
    );

    await githubRepo.saveOrganizationInstallation({
      organizationId: 'c0000001-0000-0000-0000-000000000001',
      installationId: 12345678,
      accountLogin: 'exodo-org',
      accountType: 'Organization',
      targetId: 501,
      permissions: { metadata: 'read', contents: 'write', pull_requests: 'write', issues: 'write' },
      status: 'ACTIVE',
      installedBy: userJoanManager.id,
    });
  });

  it('lista instalaciones y repositorios con indicadores, búsqueda, filtros, paginación y aislamiento de códigos', async () => {
    await githubRepo.saveIntegration({
      projectId: 'b0000001-0000-0000-0000-000000000001', // PRJ-001
      integrationMode: 'LINK_EXISTING',
      repoOwner: 'JMedina255',
      repoName: 'TraceFlow',
      repoFullName: 'JMedina255/TraceFlow',
      githubRepoId: 101010101,
      defaultBranch: 'main',
      installationId: 12345678,
      visibility: 'private',
      permissions: { push: true, pull: true, admin: true },
      validationStatus: 'VALIDATED',
    });
    await githubRepo.saveIntegration({
      projectId: 'b0000001-0000-0000-0000-000000000099', // proyecto ajeno
      integrationMode: 'LINK_EXISTING',
      repoOwner: 'exodo-org',
      repoName: 'traceflow-mobile',
      repoFullName: 'exodo-org/traceflow-mobile',
      githubRepoId: 9002,
      defaultBranch: 'main',
      installationId: 12345678,
      visibility: 'private',
      permissions: { push: true, pull: true, admin: false },
      validationStatus: 'VALIDATED',
    });

    const page1 = await service.getRepositoriesDirectory('PRJ-001', { page: 1, pageSize: 2 }, userJoanManager);
    expect(page1.indicators).toMatchObject({
      totalInstallations: 1,
      reachableInstallations: 1,
      totalRepositories: 6,
      filteredRepositories: 6,
      linkedCurrentCount: 1,
      linkedOtherCount: 1,
      pushReadyCount: 0,
      readOnlyCount: 1,
    });
    expect(page1.pagination).toMatchObject({ page: 1, pageSize: 2, totalItems: 6, totalPages: 3 });
    expect(page1.items).toHaveLength(2);
    expect(page1.items[0].linkStatus).toBe('LINKED_CURRENT');
    expect(page1.items[0]).toMatchObject({ effectiveAccess: 'SIMULATED', canLinkWithCurrentPermissions: false });
    expect(page1.items[0].linkedProjectCode).toBe('PRJ-001');

    const page2 = await service.getRepositoriesDirectory('PRJ-001', { page: 2, pageSize: 2 }, userJoanManager);
    expect(page2.items).toHaveLength(2);
    const otherRepo = page2.items.find((i) => i.id === 9002);
    expect(otherRepo?.linkStatus).toBe('LINKED_OTHER');
    expect(otherRepo?.linkedProjectCode).toBeNull();
    expect(otherRepo?.canLinkWithCurrentPermissions).toBe(false);

    const readOnlyFilter = await service.getRepositoriesDirectory(
      'PRJ-001',
      { permission: 'READ_ONLY', q: 'solo-lectura' },
      userDevReader,
    );
    expect(readOnlyFilter.canConfigure).toBe(false);
    expect(readOnlyFilter.items).toHaveLength(1);
    expect(readOnlyFilter.items[0]).toMatchObject({
      fullName: 'exodo-org/repositorio-solo-lectura',
      effectiveAccess: 'READ_ONLY',
      canLinkWithCurrentPermissions: false,
    });
    expect(auditService.getAuditChain()).toHaveLength(0);
  });

  it('consulta ramas y último commit en solo lectura aun cuando la instalación solo posee contents:read', async () => {
    githubClient.addMockInstallation({
      id: 187993171,
      account: { login: 'JMedina255', id: 127976668, type: 'User' },
      repository_selection: 'selected',
      permissions: { metadata: 'read', contents: 'read', pull_requests: 'read' },
    });
    await githubRepo.saveOrganizationInstallation({
      organizationId: 'c0000001-0000-0000-0000-000000000001',
      installationId: 187993171,
      accountLogin: 'JMedina255',
      accountType: 'User',
      targetId: 127976668,
      permissions: { metadata: 'read', contents: 'read', pull_requests: 'read' },
      status: 'ACTIVE',
      installedBy: userJoanManager.id,
    });
    githubClient.addMockRepository({
      id: 1479802079,
      name: 'TraceFlow_SCM_Sandbox',
      full_name: 'JMedina255/TraceFlow_SCM_Sandbox',
      owner: { login: 'JMedina255', id: 127976668, type: 'User' },
      private: false,
      default_branch: 'master',
      visibility: 'public',
      permissions: { pull: true, push: false, admin: false },
      html_url: 'https://github.com/JMedina255/TraceFlow_SCM_Sandbox',
      description: 'Sandbox de solo lectura',
    });

    const dir = await service.getRepositoriesDirectory(
      'PRJ-001',
      { installationId: 187993171, q: 'Sandbox' },
      userDevReader,
    );
    expect(dir.items).toHaveLength(1);
    expect(dir.items[0]).toMatchObject({
      fullName: 'JMedina255/TraceFlow_SCM_Sandbox',
      defaultBranch: 'master',
      visibility: 'public',
      effectiveAccess: 'READ_ONLY',
      canLinkWithCurrentPermissions: false,
    });

    const branches = await service.getRepositoryBranches(
      'PRJ-001',
      'JMedina255',
      'TraceFlow_SCM_Sandbox',
      { installationId: 187993171, page: 1, pageSize: 2 },
      userDevReader,
    );
    expect(branches.defaultBranch).toBe('master');
    expect(branches.branches.map((b) => b.name)).toEqual(['master', 'develop']);
    expect(branches.pagination.hasMore).toBe(true);

    const lastCommit = await service.getRepositoryLastCommit(
      'PRJ-001',
      'JMedina255',
      'TraceFlow_SCM_Sandbox',
      { installationId: 187993171, branch: 'master' },
      userDevReader,
    );
    expect(lastCommit).toMatchObject({
      repoFullName: 'JMedina255/TraceFlow_SCM_Sandbox',
      branch: 'master',
      filesCount: 1,
    });
    expect(JSON.stringify(lastCommit)).not.toMatch(/gh[ps]_|BEGIN .*PRIVATE KEY/i);
    expect(auditService.getAuditChain()).toHaveLength(0);
  });

  it('pagina colaboradores y aplica RBAC, DA-06, SEC-04 y alcance antes de consultar GitHub', async () => {
    const read = (page: number, user = userDevReader) =>
      service.getRepositoryCollaborators('PRJ-001', 'EXODO-ORG', 'pasarela-core', {
        installationId: 12345678, page, pageSize: 1,
      }, user);
    const collaboratorQuery = vi.spyOn(githubClient, 'listCollaborators');
    expect(await read(1)).toMatchObject({
      repoFullName: 'exodo-org/pasarela-core',
      collaborators: [{ login: 'responsable-scm', roleName: 'admin', permissions: { admin: true } }],
      pagination: { page: 1, pageSize: 1, hasMore: true },
    });
    expect(await read(2)).toMatchObject({
      collaborators: [{ login: 'lector-scm', roleName: 'read', permissions: { push: false } }],
      pagination: { page: 2, pageSize: 1, hasMore: false },
    });
    expect(await read(3)).toMatchObject({ collaborators: [] });
    expect(collaboratorQuery).toHaveBeenNthCalledWith(1, 'exodo-org', 'pasarela-core', 12345678, 1, 1);
    collaboratorQuery.mockClear();

    await expect(read(1, userPu08Admin)).rejects.toThrow(ForbiddenException);
    await expect(read(1, userExternal)).rejects.toThrow(ForbiddenException);
    const catalogQuery = vi.spyOn(githubClient, 'listInstallationRepositories');
    const catalog = await githubClient.listInstallationRepositories(12345678);
    catalogQuery.mockResolvedValueOnce(catalog.filter(item => item.name !== 'pasarela-core'));
    await expect(read(1)).rejects.toThrow(/no está autorizado en el catálogo/);

    const installation = await githubClient.getInstallation(12345678);
    const installationQuery = vi.spyOn(githubClient, 'getInstallation');
    installationQuery.mockResolvedValueOnce({ ...installation, account: { ...installation.account, id: 9999 } });
    await expect(read(1)).rejects.toThrow(/SEC-04/);
    installationQuery.mockResolvedValueOnce({ ...installation, suspended_at: '2026-12-14T18:00:00Z' });
    await expect(read(1)).rejects.toThrow(/suspendida en GitHub/);
    expect(collaboratorQuery).not.toHaveBeenCalled();
    expect(auditService.getAuditChain()).toHaveLength(0);
  });

  it('proyecta solo los datos de colaboradores permitidos y usa el Link de GitHub para paginar', async () => {
    const live = new HttpGitHubApiClient();
    const token = vi.spyOn(live, 'getInstallationAccessToken').mockResolvedValue({ token: 'synthetic', expiresAt: '' });
    const body = [{
      login: 'example', role_name: 'custom-role', permissions: { pull: true, push: false, experimental: true },
      email: 'hidden@example.test', id: 99,
    }];
    const githubFetch = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(body, { headers: { link: '<https://api.github.com/repositories/99/collaborators?page=3>; rel="next"' } }))
      .mockResolvedValueOnce(Response.json([{ login: 'other' }]))
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    vi.stubGlobal('fetch', githubFetch);
    try {
      expect(await live.listCollaborators('owner', 'repo', 7, 2, 1)).toEqual({
        collaborators: [{ login: 'example', roleName: 'custom-role', permissions: { pull: true, push: false } }], hasMore: true,
      });
      expect(await live.listCollaborators('owner', 'repo', 7, 3, 1)).toEqual({
        collaborators: [{ login: 'other', roleName: null, permissions: {} }], hasMore: false,
      });
      await expect(live.listCollaborators('owner', 'repo', 7, 3, 1)).rejects.toMatchObject({ status: 403 });
      expect(token).toHaveBeenCalledWith(7);
      expect(githubFetch).toHaveBeenNthCalledWith(1, 'https://api.github.com/repos/owner/repo/collaborators?per_page=1&page=2',
        expect.objectContaining({ redirect: 'error', headers: expect.objectContaining({ Authorization: 'token synthetic' }) }));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('maneja instalación vacía, permisos insuficientes y bloquea RBAC / DA-06', async () => {
    githubClient.addMockInstallation({
      id: 999999,
      account: { login: 'exodo-empty', id: 502, type: 'Organization' },
      repository_selection: 'selected',
      permissions: { metadata: 'read' }, // falta contents:read
    });
    await githubRepo.saveOrganizationInstallation({
      organizationId: 'c0000001-0000-0000-0000-000000000001',
      installationId: 999999,
      accountLogin: 'exodo-empty',
      accountType: 'Organization',
      targetId: 502,
      permissions: { metadata: 'read' },
      status: 'ACTIVE',
      installedBy: userJoanManager.id,
    });

    const insufficient = await service.getRepositoriesDirectory('PRJ-001', { installationId: 999999 }, userJoanManager);
    expect(insufficient.state).toBe('INSUFFICIENT_PERMISSIONS');
    expect(insufficient.items).toEqual([]);

    await expect(
      service.getRepositoryBranches('PRJ-001', 'JMedina255', 'TraceFlow', { installationId: 999999 }, userJoanManager),
    ).rejects.toThrow(ForbiddenException);

    await expect(service.getRepositoriesDirectory('PRJ-001', {}, userPu08Admin)).rejects.toThrow(ForbiddenException);
    await expect(service.getRepositoriesDirectory('PRJ-001', {}, userExternal)).rejects.toThrow(ForbiddenException);
    await expect(
      service.getRepositoriesDirectory('PRJ-001', { installationId: 77777777 }, userJoanManager),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      service.getRepositoryBranches('PRJ-001', 'JMedina255', 'NoExiste', { installationId: 12345678 }, userJoanManager),
    ).rejects.toThrow(NotFoundException);
  });
});
