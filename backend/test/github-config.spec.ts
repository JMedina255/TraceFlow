import { ForbiddenException } from '@nestjs/common';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AuthenticatedUser } from '../src/common/types/index.js';
import { DatabaseService } from '../src/database/database.service.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { MockGitHubApiClient } from '../src/modules/github/github-api.client.js';
import {
  GIT_STRATEGY_CONTRACTS,
  resolveSuggestedGitStrategy,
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
        expect.stringContaining('solo lectura'),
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
});
