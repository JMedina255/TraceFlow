import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  PreconditionFailedException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../src/common/types/index.js';
import { EcsService } from '../src/modules/ecs/ecs.service.js';

function makeCaller(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    id: 'usr-pu05',
    code: 'USR-009',
    username: 'librarian',
    email: 'librarian@traceflow.local',
    fullName: 'Bibliotecario SCM',
    organization: 'TraceFlow',
    position: 'SCM Librarian',
    activeRoleId: 'PU-05',
    allowedRoleIds: ['PU-05'],
    assignedProjectIds: ['proj-1'],
    canCreateProjects: false,
    ...overrides,
  };
}

function buildMocks(overrides: {
  dbMode?: 'postgres' | 'mock';
  project?: any;
  member?: any;
  setup?: any;
  integration?: any;
  installation?: any;
  confirmedGit?: any;
  inventory?: any[];
  ecsItem?: any;
  versions?: any[];
  accounts?: any[];
  teamRoles?: any[];
  githubClient?: any;
} = {}) {
  const dbMode = overrides.dbMode ?? 'postgres';
  const project = overrides.project ?? {
    id: 'proj-1',
    code: 'PRJ-GCS',
    name: 'Proyecto GCS',
    organization_id: 'org-1',
    status: 'ACTIVO',
    manager_id: 'usr-pu09',
    librarian_id: 'usr-pu05',
    created_by: 'usr-pu09',
  };

  const db = {
    getDatabaseMode: vi.fn(() => dbMode),
    transaction: vi.fn(async (fn: (client: unknown) => Promise<unknown>) => fn({ tx: true })),
  };

  const ecsRepo = {
    findInventoryByProject: vi.fn(async () => overrides.inventory ?? []),
    findByIdOrCodeInProject: vi.fn(async () => overrides.ecsItem ?? null),
    findVersions: vi.fn(async () => overrides.versions ?? []),
    findPathHistory: vi.fn(async () => []),
    findRelatedRfcs: vi.fn(async () => []),
    createConfigItem: vi.fn(async (input: any) => ({
      ...input,
      project_id: input.projectId,
      item_type: input.itemType,
      current_library: input.currentLibrary,
      current_version: input.currentVersion,
      file_path: input.filePath,
      sha256_checksum: input.sha256Checksum,
      is_locked: false,
      author_id: input.authorId,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })),
    updateConfigItemMetadata: vi.fn(async (id: string, patch: any) => ({
      ...(overrides.ecsItem ?? {}),
      id,
      name: patch.name ?? overrides.ecsItem?.name ?? 'Item',
      file_path: patch.filePath ?? overrides.ecsItem?.file_path ?? 'src/a.ts',
      sha256_checksum: patch.sha256Checksum ?? overrides.ecsItem?.sha256_checksum ?? 'abc',
      author_id: patch.authorId !== undefined ? patch.authorId : overrides.ecsItem?.author_id ?? null,
    })),
    insertPathHistory: vi.fn(async (entry: any) => ({ id: 'ph-1', ...entry })),
  };

  const projectsRepo = {
    findByIdOrCode: vi.fn(async () => project),
    findUserProjectAssignments: vi.fn(async () => ['proj-1']),
  };

  const defaultAccounts = overrides.accounts ?? [
    {
      id: 'usr-pu05',
      code: 'USR-009',
      fullName: 'Bibliotecario SCM',
      accountActive: true,
      membershipActive: true,
      projectAssigned: true,
      profiles: ['PU-05'],
    },
    {
      id: 'usr-pu09',
      code: 'USR-013',
      fullName: 'Jefe Proyecto',
      accountActive: true,
      membershipActive: true,
      projectAssigned: true,
      profiles: ['PU-09'],
    },
    {
      id: 'usr-pu06',
      code: 'USR-010',
      fullName: 'Desarrollador',
      accountActive: true,
      membershipActive: true,
      projectAssigned: true,
      profiles: ['PU-06'],
    },
    {
      id: 'usr-pu08',
      code: 'USR-001',
      fullName: 'Admin Sistema',
      accountActive: true,
      membershipActive: true,
      projectAssigned: true,
      profiles: ['PU-08'],
    },
  ];

  const planningRepo = {
    findSetupByProjectId: vi.fn(async () =>
      'setup' in overrides
        ? overrides.setup
        : {
            wizard_completed: true,
            validation_completed: true,
            github_completed: true,
            draft_payload: { da04: { da04Confirmed: true } },
          },
    ),
    findTeamRolesByProjectId: vi.fn(async () => overrides.teamRoles ?? []),
  };

  const orgRepo = {
    findMember: vi.fn(async () =>
      'member' in overrides ? overrides.member : { organization_id: 'org-1', user_id: 'usr-pu05', status: 'ACTIVE' },
    ),
  };

  const usersRepo = {
    findProjectDirectoryAccounts: vi.fn(async () => defaultAccounts),
  };

  const confirmedRevision =
    'confirmedGit' in overrides
      ? overrides.confirmedGit
      : {
          githubIntegrationId: 'ghi-1',
          config: {
            primaryBranch: 'traceflow-mvp',
            strategy: 'CUSTOM',
            proposedBranches: [{ name: 'feature/auth', purpose: 'TRABAJO', ecsPathPrefix: 'src/auth/' }],
          },
        };

  const githubRepo = {
    findByProjectId: vi.fn(async () =>
      'integration' in overrides
        ? overrides.integration
        : {
            id: 'ghi-1',
            project_id: 'proj-1',
            installation_id: 187993171,
            repo_owner: 'JMedina255',
            repo_name: 'TraceFlow_SCM_Sandbox',
            repo_full_name: 'JMedina255/TraceFlow_SCM_Sandbox',
            default_branch: 'traceflow-mvp',
            validation_status: 'VALIDATED',
          },
    ),
    findInstallationByOrgAndId: vi.fn(async () =>
      'installation' in overrides
        ? overrides.installation
        : { id: 'inst-1', installation_id: 187993171, status: 'ACTIVE' },
    ),
    hasGitHubConfigRevisions: vi.fn(async () => true),
    findGitConfigRevisions: vi.fn(async () => ({ draft: null, confirmed: confirmedRevision })),
    hasLiveGitConfigConfirmation: vi.fn(async () => Boolean(confirmedRevision)),
  };

  const githubClient = overrides.githubClient ?? {
    getClientMode: () => 'live_http',
    listBranches: vi.fn(async () => [
      { name: 'traceflow-mvp', sha: 'sha-branch-1', protected: false },
      { name: 'master', sha: 'sha-master-1', protected: true },
    ]),
    listRepositoryPaths: vi.fn(async () => ({
      branch: 'traceflow-mvp',
      rootSha: 'tree-sha-1',
      truncated: false,
      entries: [
        { path: 'src/auth', type: 'tree', sha: 't-1', size: null },
        { path: 'src/auth/login.ts', type: 'blob', sha: 'b-1', size: 512 },
      ],
    })),
    listCommits: vi.fn(async () => [
      {
        sha: 'commit-remote-sha-9999999999999999999999',
        shortSha: 'commit-r',
        message: 'feat(auth): update login flow',
        authorName: 'JMedina255',
        date: '2026-12-16T10:00:00Z',
        htmlUrl: 'https://github.com/JMedina255/TraceFlow_SCM_Sandbox/commit/commit-remote',
      },
    ]),
    getBranch: vi.fn(async () => ({ name: 'traceflow-mvp', sha: 'sha-branch-1', protected: false })),
  };

  const auditService = {
    logEvent: vi.fn(async () => ({ id: 'aud-1', curr_log_hash: 'hash-1' })),
  };

  const service = new EcsService(
    db as any,
    ecsRepo as any,
    projectsRepo as any,
    planningRepo as any,
    orgRepo as any,
    usersRepo as any,
    githubRepo as any,
    githubClient as any,
    auditService as any,
  );

  return { service, ecsRepo, auditService, githubClient };
}

describe('EcsService — GCS-01..05 Gestión de Configuración', () => {
  it('bloquea PU-08 (SoD), PU-01 y membresía inactiva DA-06 en consulta de inventario (GCS-01)', async () => {
    const { service } = buildMocks();

    await expect(
      service.getProjectEcsInventory('proj-1', makeCaller({ activeRoleId: 'PU-08', allowedRoleIds: ['PU-08'] })),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.getProjectEcsInventory('proj-1', makeCaller({ activeRoleId: 'PU-01', allowedRoleIds: ['PU-01'] })),
    ).rejects.toThrow(ForbiddenException);

    const suspended = buildMocks({ member: { organization_id: 'org-1', user_id: 'usr-pu05', status: 'SUSPENDED' } });
    await expect(suspended.service.getProjectEcsInventory('proj-1', makeCaller())).rejects.toThrow(ForbiddenException);
  });

  it('impide registrar/vincular ECS si el proyecto no está ACTIVO con acreditación DA-04 vigente', async () => {
    const { service } = buildMocks({ project: { id: 'proj-1', code: 'PRJ-B', organization_id: 'org-1', status: 'BORRADOR' } });
    await expect(
      service.createEcs(
        'proj-1',
        { code: 'SRC-01', name: 'Login', itemType: 'CODIGO_FUENTE', filePath: 'src/auth/login.ts' },
        makeCaller(),
      ),
    ).rejects.toThrow(PreconditionFailedException);

    const unlinked = buildMocks({ integration: null });
    await expect(
      unlinked.service.createEcs(
        'proj-1',
        { code: 'SRC-01', name: 'Login', itemType: 'CODIGO_FUENTE', filePath: 'src/auth/login.ts' },
        makeCaller(),
      ),
    ).rejects.toThrow(PreconditionFailedException);
  });

  it('aplica RBAC estricto y registra ECS en PostgreSQL con auditoría SHA-256 (GCS-02)', async () => {
    const { service, ecsRepo, auditService } = buildMocks();

    await expect(
      service.createEcs(
        'proj-1',
        { code: 'SRC-01', name: 'Login', itemType: 'CODIGO_FUENTE', filePath: 'src/auth/login.ts' },
        makeCaller({ id: 'usr-pu06', activeRoleId: 'PU-06', allowedRoleIds: ['PU-06'] }),
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.createEcs(
        'proj-1',
        {
          code: 'SRC-01',
          name: 'Login',
          itemType: 'CODIGO_FUENTE',
          currentLibrary: 'MAESTRA',
          filePath: 'src/auth/login.ts',
        },
        makeCaller({ id: 'usr-pu09', activeRoleId: 'PU-09', allowedRoleIds: ['PU-09'] }),
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.createEcs(
        'proj-1',
        { code: 'SRC-01', name: 'Bad path', itemType: 'CODIGO_FUENTE', filePath: '../secrets/env' },
        makeCaller(),
      ),
    ).rejects.toThrow(BadRequestException);

    const created = await service.createEcs(
      'proj-1',
      {
        code: 'SRC-AUTH-01',
        name: 'Servicio Login',
        itemType: 'CODIGO_FUENTE',
        filePath: '/src/auth/login.ts/',
        targetBranch: 'traceflow-mvp',
        resourceKind: 'FILE',
        authorId: 'usr-pu06',
      },
      makeCaller(),
    );

    expect(created.code).toBe('SRC-AUTH-01');
    expect(created.file_path).toBe('src/auth/login.ts');
    expect(created.target_branch).toBe('traceflow-mvp');
    expect(ecsRepo.createConfigItem).toHaveBeenCalledTimes(1);
    expect(auditService.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventCode: 'EVT-ECS-REGISTERED',
        entityName: 'config_item',
        resultStatus: 'SUCCESS',
      }),
      expect.anything(),
    );
  });

  it('prohíbe mutación directa de versión controlada, promoción entre librerías y edición de ECS bloqueado (GCS-03)', async () => {
    const ecsItem = {
      id: 'ecs-1',
      project_id: 'proj-1',
      code: 'SRC-AUTH-01',
      name: 'Servicio Login',
      item_type: 'CODIGO_FUENTE',
      current_library: 'TRABAJO',
      current_version: '1.0.0',
      file_path: 'src/auth/login.ts',
      sha256_checksum: 'sha-orig',
      is_locked: false,
      author_id: 'usr-pu06',
    };
    const { service, ecsRepo, auditService } = buildMocks({ ecsItem });

    await expect(
      service.updateEcs('proj-1', 'ecs-1', { currentVersion: '2.0.0' }, makeCaller()),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.updateEcs('proj-1', 'ecs-1', { currentLibrary: 'MAESTRA' }, makeCaller()),
    ).rejects.toThrow(ForbiddenException);

    const lockedCtx = buildMocks({ ecsItem: { ...ecsItem, is_locked: true } });
    await expect(
      lockedCtx.service.updateEcs('proj-1', 'ecs-1', { name: 'Nuevo Nombre' }, makeCaller()),
    ).rejects.toThrow(ConflictException);

    const updated = await service.updateEcs(
      'proj-1',
      'ecs-1',
      { filePath: 'src/auth/login-v2.ts', targetBranch: 'traceflow-mvp', resourceKind: 'FILE' },
      makeCaller(),
    );

    expect(updated.file_path).toBe('src/auth/login-v2.ts');
    expect(ecsRepo.insertPathHistory).toHaveBeenCalledTimes(1);
    expect(auditService.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventCode: 'EVT-ECS-GITHUB-LINKED' }),
      expect.anything(),
    );
  });

  it('diferencia versión registrada, versión autorizada (ecs_version) y último commit remoto sin fallback silencioso (GCS-03 / GCS-04)', async () => {
    const ecsItem = {
      id: 'ecs-1',
      project_id: 'proj-1',
      code: 'SRC-AUTH-01',
      name: 'Servicio Login',
      item_type: 'CODIGO_FUENTE',
      current_library: 'SOPORTE',
      current_version: '1.1.0',
      file_path: 'src/auth/login.ts',
      sha256_checksum: 'sha-reg-110',
      is_locked: false,
      author_id: 'usr-pu06',
    };
    const versions = [
      { id: 'v-1', version_number: '1.0.0', sha256_checksum: 'sha-aut-100', storage_status: 'COMMITTED', created_at: '2026-12-15T12:00:00Z' },
    ];
    const { service } = buildMocks({ ecsItem, versions });

    const detail = await service.getEcsDetail('proj-1', 'ecs-1', makeCaller({ activeRoleId: 'PU-03' }));
    expect(detail.versionSummary.registeredVersion).toBe('1.1.0');
    expect(detail.versionSummary.authorizedVersion).toBe('1.0.0');
    expect(detail.versionSummary.latestRemoteCommitSha).toBe('commit-remote-sha-9999999999999999999999');
    expect(detail.remoteStatus).toBe('AVAILABLE');
    expect(detail.branchContext.strategy).toBe('CUSTOM');
    expect(detail.branchContext.proposedBranches).toHaveLength(1);

    const degradedClient = {
      getClientMode: () => 'live_http',
      listBranches: vi.fn(async () => []),
      listCommits: vi.fn(async () => {
        throw new Error('GitHub rate limit / network unavailable');
      }),
      getBranch: vi.fn(async () => {
        throw new Error('offline');
      }),
    };
    const degraded = buildMocks({ ecsItem, versions, githubClient: degradedClient });
    const degradedDetail = await degraded.service.getEcsDetail('proj-1', 'ecs-1', makeCaller());
    expect(degradedDetail.remoteStatus).toBe('DEGRADED');
    expect(degradedDetail.versionSummary.latestRemoteCommitSha).toBeNull();
    expect(degradedDetail.remoteError).toContain('GitHub rate limit');
  });

  it('separa permisos internos SCM (PU-01..PU-09) de permisos remotos GitHub y excluye PU-08 (GCS-05)', async () => {
    const { service } = buildMocks();
    const gov = await service.getGovernanceSummary('proj-1', makeCaller({ activeRoleId: 'PU-02' }));

    expect(gov.governance.scope).toBe('INTERNAL_SCM_TRACEFLOW');
    expect(gov.governance.members.some((m) => m.profiles.includes('PU-08'))).toBe(false);
    const librarian = gov.governance.members.find((m) => m.userId === 'usr-pu05');
    const dev = gov.governance.members.find((m) => m.userId === 'usr-pu06');
    expect(librarian?.internalPermissions.canRegisterOrBindEcs).toBe(true);
    expect(dev?.internalPermissions.canRegisterOrBindEcs).toBe(false);
    expect(dev?.internalPermissions.canReadEcs).toBe(true);
  });
});
