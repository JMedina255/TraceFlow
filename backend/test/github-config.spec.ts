import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AuthenticatedUser } from '../src/common/types/index.js';
import { DatabaseService } from '../src/database/database.service.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { MockGitHubApiClient } from '../src/modules/github/github-api.client.js';
import { ACTIVATION_GITHUB_APP_PERMISSIONS } from '../src/modules/github/github-diagnostics.js';
import {
  evaluateGitConfigDimensions,
  GIT_STRATEGY_CONTRACTS,
  resolveSuggestedGitStrategy,
  validateBranchDependencyGraph,
  validateGitBranchName,
  validateTempGitConfig,
} from '../src/modules/github/github-config-context.js';
import { GitHubRepository } from '../src/modules/github/github.repository.js';
import { GitHubService } from '../src/modules/github/github.service.js';
import { OrganizationsRepository } from '../src/modules/organizations/organizations.repository.js';
import { ProjectPlanningRepository } from '../src/modules/projects/project-planning.repository.js';
import { ProjectsRepository } from '../src/modules/projects/projects.repository.js';

describe('H02-C.2.2: Configuración Git temporal en memoria y sugerencias MIMCP', () => {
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

  beforeEach(() => {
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
  });

  it('mapea estrategias Git conforme a los contratos MIMCP vigentes y valida nombres de rama', () => {
    expect(resolveSuggestedGitStrategy('CASCADA')).toBe('GIT_FLOW');
    expect(resolveSuggestedGitStrategy('SCRUM')).toBe('GITHUB_FLOW');
    expect(resolveSuggestedGitStrategy('SCRUMBAN')).toBe('GIT_FLOW');
    expect(resolveSuggestedGitStrategy('DEVSECOPS')).toBe('TRUNK_BASED');
    expect(resolveSuggestedGitStrategy('SDD')).toBe('SPEC_BRANCH');
    expect(resolveSuggestedGitStrategy('DEVSECOPS', 'GIT_FLOW')).toBe('GIT_FLOW');
    expect(Object.keys(GIT_STRATEGY_CONTRACTS)).toEqual(['GIT_FLOW', 'GITHUB_FLOW', 'TRUNK_BASED', 'SPEC_BRANCH']);

    expect(validateGitBranchName('release/v1.0')).toBeNull();
    expect(validateGitBranchName('feature con espacios')).toContain('espacios');
    expect(validateGitBranchName('main..dev')).toContain('secuencias inválidas');
    expect(validateGitBranchName('refs/main.lock')).toContain('secuencias inválidas');
    expect(validateGitBranchName('HEAD')).toContain('HEAD');
  });

  it('detecta duplicidades, permisos insuficientes, repos vacíos, referencias ECS y cambios metodológicos', () => {
    const invalid = validateTempGitConfig({
      canConfigure: false,
      canReadCatalog: true,
      canPushToSelectedRepo: false,
      hasSelectedRepo: true,
      primaryBranch: 'main',
      existingBranches: [],
      proposedBranches: [
        { name: 'main', ecsPathPrefix: '/ruta-absoluta' },
        { name: 'develop' },
        { name: 'DEVELOP' },
        { name: 'release/v1.0' },
      ],
      strategy: 'TRUNK_BASED',
      ecsReferences: [],
      baselineSnapshotVersion: 1,
      currentSnapshotVersion: 2,
    });

    expect(invalid.valid).toBe(false);
    expect(invalid.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining('duplica la rama principal'),
        expect.stringContaining('duplicado'),
        expect.stringContaining('Ruta ECS inválida'),
      ]),
    );
    expect(invalid.warnings).toEqual(
      expect.arrayContaining([
        expect.stringContaining('escritura en la rama seleccionada'),
        expect.stringContaining('Repositorio vacío'),
        expect.stringContaining('Trunk-Based'),
        expect.stringContaining('v1 -> v2'),
        expect.stringContaining('referencias ECS'),
      ]),
    );

    const validWithExisting = validateTempGitConfig({
      canConfigure: true,
      canReadCatalog: true,
      canPushToSelectedRepo: true,
      hasSelectedRepo: true,
      primaryBranch: 'main',
      existingBranches: ['main', 'develop'],
      proposedBranches: [
        { name: 'develop', ecsPathPrefix: 'src/' },
        { name: 'release/v1.0', ecsPathPrefix: 'docs/' },
      ],
      strategy: 'GIT_FLOW',
      ecsReferences: [{ code: 'ECS-01', name: 'Core', path: 'src/core.ts', source: 'OFFICIAL' }],
    });
    expect(validWithExisting.valid).toBe(true);
    expect(validWithExisting.errors).toEqual([]);
    expect(validWithExisting.warnings).toEqual([
      expect.stringContaining("La rama 'develop' ya existe en GitHub"),
    ]);
  });

  it('expone contexto de configuración en solo lectura con RBAC y DA-06 sin escrituras', async () => {
    await expect(service.getConfigContext('PRJ-001', userPu08Admin)).rejects.toThrow(ForbiddenException);
    await expect(service.getConfigContext('PRJ-001', userExternal)).rejects.toThrow(ForbiddenException);

    const readerCtx = await service.getConfigContext('PRJ-001', userDevReader);
    expect(readerCtx.canConfigure).toBe(false);
    expect(readerCtx.strategies).toHaveLength(4);
    expect(readerCtx.readOnlyNotice).toContain('temporal en memoria');

    const mgrCtx = await service.getConfigContext('PRJ-001', userJoanManager);
    expect(mgrCtx.canConfigure).toBe(true);
    expect(auditService.getAuditChain()).toHaveLength(0);
  });

  it('diferencia validez estructural, compatibilidad metodológica y disponibilidad operativa y detecta referencias residuales main/master', () => {
    const residual = evaluateGitConfigDimensions({
      canConfigure: true,
      canReadCatalog: true,
      canLinkWithAppPermissions: false,
      canPushToSelectedRepo: false,
      hasSelectedRepo: true,
      primaryBranch: 'master',
      primaryBranchExistsRemote: true,
      existingBranches: ['master'],
      proposedBranches: [{ name: 'release/v1.0', baseBranch: 'main' }],
      strategy: 'GIT_FLOW',
      hasConfirmedMethodology: true,
      suggestedStrategy: 'TRUNK_BASED',
      ecsReferences: [{ code: 'ECS-01', name: 'Doc', path: 'docs/a.md', source: 'SNAPSHOT' }],
    });

    expect(residual.structural.valid).toBe(false);
    expect(residual.structural.errors[0]).toContain("residual 'main'");
    expect(residual.methodological.status).toBe('CUSTOM_STRATEGY');
    expect(residual.operational.available).toBe(false);
    expect(residual.operational.canSaveDraft).toBe(false);

    const readOnlyStructValid = evaluateGitConfigDimensions({
      canConfigure: true,
      canReadCatalog: true,
      canLinkWithAppPermissions: false,
      canPushToSelectedRepo: false,
      hasSelectedRepo: true,
      primaryBranch: 'master',
      primaryBranchExistsRemote: false,
      existingBranches: [],
      proposedBranches: [{ name: 'release/v1.0', baseBranch: 'master' }],
      strategy: 'TRUNK_BASED',
      hasConfirmedMethodology: true,
      suggestedStrategy: 'TRUNK_BASED',
      ecsReferences: [{ code: 'ECS-01', name: 'Doc', path: 'docs/a.md', source: 'SNAPSHOT' }],
    });

    expect(readOnlyStructValid.structural.valid).toBe(true);
    expect(readOnlyStructValid.methodological.compatible).toBe(true);
    expect(readOnlyStructValid.operational.canSaveDraft).toBe(true);
    expect(readOnlyStructValid.operational.canConfirmOperational).toBe(false);
  });

  it('guarda borrador en solo lectura/vacío, bloquea confirmación sin push y confirma al habilitar permisos', async () => {
    await githubRepo.saveOrganizationInstallation({
      organizationId: 'c0000001-0000-0000-0000-000000000001',
      installationId: 12345678,
      accountLogin: 'exodo-org',
      accountType: 'Organization',
      targetId: 501,
      permissions: { metadata: 'read', contents: 'read' },
      repositorySelection: 'selected',
      status: 'ACTIVE',
      installedBy: userJoanManager.id,
    });

    (githubClient as any).mockRepositories.push({
      id: 99887766,
      name: 'ReadOnly_Empty',
      full_name: 'exodo-org/ReadOnly_Empty',
      owner: { login: 'exodo-org', id: 501, type: 'Organization' },
      private: false,
      default_branch: 'master',
      visibility: 'public',
      permissions: { pull: true, push: false, admin: false },
      html_url: 'https://github.com/exodo-org/ReadOnly_Empty',
      description: 'Solo lectura',
    });
    githubClient.setMockRepoBranches(99887766, []);

    const savedReadOnly = await service.saveGitConfigDraft('PRJ-001', {
      installationId: 12345678,
      repoId: 99887766,
      repoOwner: 'exodo-org',
      repoName: 'ReadOnly_Empty',
      strategy: 'GITHUB_FLOW',
      primaryBranch: 'master',
      proposedBranches: [{ name: 'feature/base', purpose: 'FEATURE', baseBranch: 'master', protected: false, ecsPathPrefix: 'docs/' }],
      snapshotId: null,
      deliverablesRevisionId: null,
      baseVersion: 0,
      expectedRevision: null,
    }, userJoanManager);

    expect(savedReadOnly.wasIdempotent).toBe(false);
    expect(savedReadOnly.draft.config.primaryBranch).toBe('master');
    expect(savedReadOnly.context.persistence.revalidation.status).toBe('DRAFT_ONLY');

    // Lector no ve borrador ni puede guardar/confirmar
    const readerCtx = await service.getConfigContext('PRJ-001', userDevReader);
    expect(readerCtx.persistence.draft).toBeNull();
    await expect(service.confirmAndLinkGitConfig('PRJ-001', {
      draftRevision: savedReadOnly.draft.id,
      snapshotId: null,
      deliverablesRevisionId: null,
    }, userDevReader)).rejects.toThrow(ForbiddenException);

    // Bloquea confirmación operativa con push=false
    await expect(service.confirmAndLinkGitConfig('PRJ-001', {
      draftRevision: savedReadOnly.draft.id,
      snapshotId: null,
      deliverablesRevisionId: null,
    }, userJoanManager)).rejects.toThrow(ForbiddenException);

    // Repositorio con push=true pero sin ramas también se bloquea operativamente
    const roRepo = (githubClient as any).mockRepositories.find((r: any) => r.id === 99887766);
    roRepo.permissions.push = true;
    await expect(service.confirmAndLinkGitConfig('PRJ-001', {
      draftRevision: savedReadOnly.draft.id,
      snapshotId: null,
      deliverablesRevisionId: null,
    }, userJoanManager)).rejects.toThrow(BadRequestException);

    // Con repo push-ready existente (exodo-org/billetera-fintech-repo, branch main) permite confirmar tras actualizar borrador
    const pushDraft = await service.saveGitConfigDraft('PRJ-001', {
      installationId: 12345678,
      repoId: 9004,
      repoOwner: 'exodo-org',
      repoName: 'billetera-fintech-repo',
      strategy: 'GITHUB_FLOW',
      primaryBranch: 'main',
      proposedBranches: [{ name: 'feature/ok', purpose: 'FEATURE', baseBranch: 'main', protected: false, ecsPathPrefix: 'src/' }],
      snapshotId: null,
      deliverablesRevisionId: null,
      baseVersion: 0,
      expectedRevision: savedReadOnly.draft.id,
    }, userJoanManager);

    const confirmed = await service.confirmAndLinkGitConfig('PRJ-001', {
      draftRevision: pushDraft.draft.id,
      snapshotId: null,
      deliverablesRevisionId: null,
    }, userJoanManager);

    expect(confirmed.wasIdempotent).toBe(false);
    expect(confirmed.wasMock).toBe(true);
    expect(confirmed.confirmed.version).toBe(1);
    expect(confirmed.context.persistence.clientMode).toBe('mock');
    expect(confirmed.context.persistence.realLinkAccredited).toBe(false);
    expect(confirmed.integration?.validation_status).toBe('VALIDATED');
    expect(confirmed.integration?.repo_full_name).toBe('exodo-org/billetera-fintech-repo');

    // El modo mock nunca acredita vinculación real ni habilita activación en diagnóstico ni en desarrollo
    const diagAfterMock = await service.getDiagnostics('PRJ-001', userJoanManager);
    expect(diagAfterMock.state).toBe('MOCK');
    expect(diagAfterMock.capabilities.linkRepository.enabled).toBe(false);
    expect(diagAfterMock.capabilities.writeOperations.enabled).toBe(false);
    expect(diagAfterMock.capabilities.projectActivation.enabled).toBe(false);

    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    try {
      const revalDevMock = await service.revalidateGitConfig('PRJ-001', userJoanManager);
      expect(revalDevMock.context.persistence.realLinkAccredited).toBe(false);
      const setupDev = await planningRepo.findSetupByProjectId('b0000001-0000-0000-0000-000000000001');
      expect(setupDev?.github_completed).toBe(false);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }

    // Idempotencia de confirmación sin duplicar versión ni error de conflicto
    const again = await service.confirmAndLinkGitConfig('PRJ-001', {
      draftRevision: pushDraft.draft.id,
      snapshotId: null,
      deliverablesRevisionId: null,
    }, userJoanManager);
    expect(again.wasIdempotent).toBe(true);

    // No se puede confirmar borrador inexistente (anti-bypass)
    await expect(service.confirmAndLinkGitConfig('PRJ-001', {
      draftRevision: '00000000-0000-0000-0000-000000000000',
      snapshotId: null,
      deliverablesRevisionId: null,
    }, userJoanManager)).rejects.toThrow(ConflictException);
  });

  it('H02-C.2.4: soporta desvinculación lógica UNLINKED, re-vinculación v2, historial descendente y resumen de ramas en solo lectura', async () => {
    await githubRepo.saveOrganizationInstallation({
      organizationId: 'c0000001-0000-0000-0000-000000000001',
      installationId: 12345678,
      accountLogin: 'exodo-org',
      accountType: 'Organization',
      targetId: 501,
      repositorySelection: 'all',
      permissions: { metadata: 'read', contents: 'write', pull_requests: 'write', issues: 'write' },
      status: 'ACTIVE',
    });

    const draftV1 = await service.saveGitConfigDraft('PRJ-001', {
      installationId: 12345678,
      repoId: 9004,
      repoOwner: 'exodo-org',
      repoName: 'billetera-fintech-repo',
      strategy: 'GITHUB_FLOW',
      primaryBranch: 'main',
      proposedBranches: [
        { name: 'develop', purpose: 'INTEGRATION', baseBranch: 'main', protected: true, ecsPathPrefix: 'src/' },
        { name: 'feature/auth-jwt', purpose: 'FEATURE', baseBranch: 'main', protected: false, ecsPathPrefix: 'src/auth/' },
      ],
      snapshotId: null,
      deliverablesRevisionId: null,
      baseVersion: 0,
      expectedRevision: null,
    }, userJoanManager);

    githubClient.setMockRepoBranches(9004, ['main', 'develop']);

    const v1 = await service.confirmAndLinkGitConfig('PRJ-001', {
      draftRevision: draftV1.draft.id,
      snapshotId: null,
      deliverablesRevisionId: null,
    }, userJoanManager);

    expect(v1.confirmed.version).toBe(1);
    expect(v1.context.persistence.history).toHaveLength(1);
    expect(v1.context.persistence.branchSyncSummary).toEqual(
      expect.objectContaining({
        readOnly: true,
        repoFullName: 'exodo-org/billetera-fintech-repo',
        primaryBranch: 'main',
        primaryBranchExistsRemote: true,
        proposedTotal: 2,
        proposedExistingRemote: 1,
        proposedPendingCreation: 1,
      }),
    );

    // En development + mock, validateIntegrationAccess tampoco acredita github_completed=true
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    try {
      const validated = await service.validateIntegrationAccess('PRJ-001', userJoanManager);
      expect(validated.validation_status).toBe('VALIDATED');
      const setupDev = await planningRepo.findSetupByProjectId('b0000001-0000-0000-0000-000000000001');
      expect(setupDev?.github_completed).toBe(false);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }

    // Desvinculación lógica: conserva revisión v1 en historial pero reporta UNLINKED en revalidación y aviso
    const unlinked = await service.unlinkRepository('PRJ-001', userJoanManager);
    expect(unlinked.validation_status).toBe('UNLINKED');

    const ctxAfterUnlink = await service.getConfigContext('PRJ-001', userJoanManager);
    expect(ctxAfterUnlink.persistence.linkedIntegration).toBeNull();
    expect(ctxAfterUnlink.persistence.realLinkAccredited).toBe(false);
    expect(ctxAfterUnlink.persistence.revalidation.status).toBe('OPERATIONAL_BLOCKED');
    expect(ctxAfterUnlink.persistence.revalidation.checks.unlinkedIntegration).toBe(true);
    expect(ctxAfterUnlink.readOnlyNotice).toContain('UNLINKED');

    // Tras desvincular, permite guardar borrador sobre otro repositorio (baseVersion=1) y confirmar v2
    (githubClient as any).mockRepositories.push({
      id: 99887767,
      name: 'erp-core-repo',
      full_name: 'exodo-org/erp-core-repo',
      owner: { login: 'exodo-org', id: 501, type: 'Organization' },
      private: false,
      default_branch: 'main',
      visibility: 'public',
      permissions: { pull: true, push: true, admin: true },
      html_url: 'https://github.com/exodo-org/erp-core-repo',
      description: 'ERP Core',
    });
    githubClient.setMockRepoBranches(99887767, ['main']);

    const draftV2 = await service.saveGitConfigDraft('PRJ-001', {
      installationId: 12345678,
      repoId: 99887767,
      repoOwner: 'exodo-org',
      repoName: 'erp-core-repo',
      strategy: 'TRUNK_BASED',
      primaryBranch: 'main',
      proposedBranches: [
        { name: 'release/v1.0', purpose: 'RELEASE', baseBranch: 'main', protected: true, ecsPathPrefix: 'src/' },
      ],
      snapshotId: null,
      deliverablesRevisionId: null,
      baseVersion: 1,
      expectedRevision: null,
    }, userJoanManager);

    const v2 = await service.confirmAndLinkGitConfig('PRJ-001', {
      draftRevision: draftV2.draft.id,
      snapshotId: null,
      deliverablesRevisionId: null,
    }, userJoanManager);

    expect(v2.confirmed.version).toBe(2);
    expect(v2.integration?.repo_full_name).toBe('exodo-org/erp-core-repo');
    expect(v2.context.persistence.history.map((h) => h.version)).toEqual([2, 1]);
    expect(v2.context.persistence.history[0].repoFullName).toBe('exodo-org/erp-core-repo');
    expect(v2.context.persistence.history[1].repoFullName).toBe('exodo-org/billetera-fintech-repo');
  });

  it('valida grafo de dependencias de ramas, ciclos, prefijos ECS y permisos de activación (ACT-05)', () => {
    expect(ACTIVATION_GITHUB_APP_PERMISSIONS).toEqual({
      metadata: 'read',
      contents: 'write',
      pull_requests: 'read',
    });

    const baseConfig = {
      installationId: 187993171,
      accountLogin: 'JMedina255',
      repoId: 1479802079,
      repoOwner: 'JMedina255',
      repoName: 'TraceFlow_SCM_Sandbox',
      repoFullName: 'JMedina255/TraceFlow_SCM_Sandbox',
      repoDefaultBranch: 'traceflow-mvp',
      repoVisibility: 'private' as const,
      repoPermissions: { pull: true, push: false, admin: false },
      repoEmptyAtEvaluation: false,
      existingBranchesSample: ['traceflow-mvp', 'develop'],
      strategy: 'GIT_FLOW' as const,
      primaryBranch: 'traceflow-mvp',
      proposedBranches: [
        { name: 'develop', purpose: 'INTEGRATION' as const, baseBranch: 'traceflow-mvp', protected: true, ecsPathPrefix: 'src/' },
        { name: 'feature/login', purpose: 'FEATURE' as const, baseBranch: 'develop', protected: false, ecsPathPrefix: 'src/auth/' },
      ],
      sourceSnapshotId: 'snap-1',
      sourceSnapshotVersion: 1,
      sourceDeliverablesRevisionId: 'deliv-1',
      sourceDeliverablesVersion: 1,
    };

    const ecsRefs = [{ code: 'ECS-01', name: 'Auth', path: 'src/auth/login.ts', source: 'OFFICIAL' as const }];
    const ok = validateBranchDependencyGraph(baseConfig, ecsRefs);
    expect(ok.valid).toBe(true);
    expect(ok.nodes).toHaveLength(2);

    const cyclic = validateBranchDependencyGraph({
      ...baseConfig,
      proposedBranches: [
        { name: 'rama-a', purpose: 'FEATURE', baseBranch: 'rama-b', protected: false, ecsPathPrefix: '' },
        { name: 'rama-b', purpose: 'FEATURE', baseBranch: 'rama-a', protected: false, ecsPathPrefix: '' },
      ],
    }, ecsRefs);
    expect(cyclic.valid).toBe(false);
    expect(cyclic.errorCode).toBe('GITHUB_BRANCH_DEPENDENCY_CYCLE');

    const badEcs = validateBranchDependencyGraph({
      ...baseConfig,
      proposedBranches: [
        { name: 'feature/bad-ecs', purpose: 'FEATURE', baseBranch: 'traceflow-mvp', protected: false, ecsPathPrefix: 'docs/manual/' },
      ],
    }, ecsRefs);
    expect(badEcs.valid).toBe(false);
    expect(badEcs.errorCode).toBe('GITHUB_BRANCH_ECS_DEPENDENCY_INVALID');
  });
});
