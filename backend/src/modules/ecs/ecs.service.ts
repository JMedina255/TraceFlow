import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  PreconditionFailedException,
  forwardRef,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import type { AuthenticatedUser } from '../../common/types/index.js';
import { normalizeProjectStatus } from '../../common/types/index.js';
import { DatabaseService } from '../../database/database.service.js';
import { AuditService } from '../audit/audit.service.js';
import type {
  GitHubCommitDiffFile,
  GitHubCommitHistoryItem,
  GitHubCompareCommitsResult,
  GitHubRepoTreeEntry,
  IGitHubApiClient,
} from '../github/github-api.client.js';
import type { GitHubBranchSummary } from '../github/github.entity.js';
import type { GitHubConfigRevision } from '../github/github-config-context.js';
import { GitHubRepository } from '../github/github.repository.js';
import { OrganizationsRepository } from '../organizations/organizations.repository.js';
import { ProjectPlanningRepository } from '../projects/project-planning.repository.js';
import { ProjectsRepository, type ProjectEntity } from '../projects/projects.repository.js';
import { UsersRepository, type ProjectDirectoryAccount } from '../users/users.repository.js';
import type { CreateBaselineDto, CreateEcsDto, MarkBaselineObsoleteDto, UpdateEcsDto } from './dtos/ecs.dto.js';
import { EcsRepository, type EcsInventoryRow } from './ecs.repository.js';

const READ_ALLOWED_ROLES = new Set(['PU-02', 'PU-03', 'PU-04', 'PU-05', 'PU-06', 'PU-07', 'PU-09']);
const WRITE_ALLOWED_ROLES = new Set(['PU-05', 'PU-09']);

export interface InternalScmMemberPermission {
  userId: string;
  code: string;
  name: string;
  accountActive: boolean;
  membershipActive: boolean;
  projectAssigned: boolean;
  profiles: string[];
  projectRoles: Array<{ roleCode: string; title: string | null; isLead: boolean }>;
  internalPermissions: {
    canReadEcs: boolean;
    canRegisterOrBindEcs: boolean;
    canOperateLibrariesCheckOutIn: boolean;
    canFreezeBaseline: boolean;
    canAssessImpact: boolean;
    canSubmitRfc: boolean;
  };
}

export interface LibrarySummary {
  total: number;
  TRABAJO: number;
  SOPORTE: number;
  MAESTRA: number;
  locked: number;
}

@Injectable()
export class EcsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(EcsRepository) private readonly ecsRepo: EcsRepository,
    @Inject(ProjectsRepository) private readonly projectsRepo: ProjectsRepository,
    @Inject(ProjectPlanningRepository) private readonly planningRepo: ProjectPlanningRepository,
    @Inject(forwardRef(() => OrganizationsRepository)) private readonly orgRepo: OrganizationsRepository,
    @Inject(forwardRef(() => UsersRepository)) private readonly usersRepo: UsersRepository,
    @Inject(forwardRef(() => GitHubRepository)) private readonly githubRepo: GitHubRepository,
    @Inject('IGitHubApiClient') private readonly githubClient: IGitHubApiClient,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  private normalizeRepoPath(rawPath: string): string {
    const cleaned = rawPath.trim().replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
    if (!cleaned || cleaned.includes('..') || /[\0\r\n]/.test(cleaned)) {
      throw new BadRequestException('La ruta del recurso en repositorio no es válida o contiene segmentos prohibidos.');
    }
    if (!/^[a-zA-Z0-9._\-/]+$/.test(cleaned)) {
      throw new BadRequestException('La ruta del recurso contiene caracteres no permitidos.');
    }
    return cleaned;
  }

  private normalizeCode(rawCode: string): string {
    const cleaned = rawCode.trim();
    if (!cleaned || !/^[a-zA-Z0-9._-]+$/.test(cleaned)) {
      throw new BadRequestException('El código del ECS solo admite caracteres alfanuméricos, puntos, guiones y guion bajo.');
    }
    return cleaned;
  }

  private computeChecksum(projectId: string, code: string, filePath: string, version: string): string {
    return crypto.createHash('sha256').update(`${projectId}|${code}|${filePath}|${version}`).digest('hex');
  }

  private async assertReadAccess(projectIdOrCode: string, caller: AuthenticatedUser): Promise<ProjectEntity> {
    if (caller.activeRoleId === 'PU-08') {
      throw new ForbiddenException('Violación SoD: El administrador del sistema (PU-08) no opera sobre ECS ni gestión SCM.');
    }
    if (!READ_ALLOWED_ROLES.has(caller.activeRoleId)) {
      throw new ForbiddenException(
        `Acceso denegado: El perfil '${caller.activeRoleId}' no tiene acceso al módulo de Gestión de Configuración (ECS).`,
      );
    }
    const project = await this.projectsRepo.findByIdOrCode(projectIdOrCode);
    if (!project) {
      throw new NotFoundException(`Proyecto '${projectIdOrCode}' no encontrado.`);
    }

    const isPg = this.db.getDatabaseMode() === 'postgres';
    if (isPg && !project.organization_id) {
      throw new ForbiddenException(`Acceso denegado (DA-02): El proyecto '${project.code}' carece de organización válida.`);
    }
    if (project.organization_id) {
      const member = await this.orgRepo.findMember(project.organization_id, caller.id);
      if (!member || member.status !== 'ACTIVE') {
        throw new ForbiddenException(
          `Acceso denegado (DA-06): Membresía inactiva o ausente en la organización del proyecto '${project.code}'.`,
        );
      }
    }

    const dynamicAssignments = await this.projectsRepo.findUserProjectAssignments(caller.id);
    const hasAccess =
      caller.assignedProjectIds.includes(project.id) ||
      caller.assignedProjectIds.includes(project.code) ||
      dynamicAssignments.includes(project.id) ||
      project.manager_id === caller.id ||
      project.architect_id === caller.id ||
      project.librarian_id === caller.id ||
      project.created_by === caller.id;

    if (!hasAccess) {
      throw new ForbiddenException(
        `Aislamiento multitenant: El usuario '${caller.code}' no pertenece al equipo ni tiene acceso al proyecto '${project.code}'.`,
      );
    }

    return project;
  }

  private async assertWriteAccessAndDa04(
    projectIdOrCode: string,
    caller: AuthenticatedUser,
  ): Promise<{
    project: ProjectEntity;
    gitConfig: GitHubConfigRevision | null;
    repoOwner: string | null;
    repoName: string | null;
    installationId: number | null;
    primaryBranch: string | null;
  }> {
    const project = await this.assertReadAccess(projectIdOrCode, caller);

    if (!WRITE_ALLOWED_ROLES.has(caller.activeRoleId)) {
      throw new ForbiddenException(
        `Violación RBAC/SoD: Solo el Bibliotecario SCM (PU-05) o el Jefe de Proyecto asignado (PU-09) pueden registrar o vincular ECS. Rol activo: '${caller.activeRoleId}'.`,
      );
    }
    if (caller.activeRoleId === 'PU-09' && (project.manager_id || project.created_by) !== caller.id) {
      throw new ForbiddenException(
        `Solo el Jefe de Proyecto asignado a '${project.code}' puede realizar cambios de configuración iniciales.`,
      );
    }

    const rawStatus = (project.status || '').trim().toUpperCase();
    const isPg = this.db.getDatabaseMode() === 'postgres';
    if (isPg) {
      if (rawStatus !== 'ACTIVO') {
        throw new PreconditionFailedException({
          code: 'DA04_PROJECT_NOT_ACTIVE',
          message: `Operación bloqueada (DA-04 / RN-12): El proyecto '${project.code}' debe estar ACTIVO tras activación SCM para registrar o vincular ECS (estado actual: '${project.status}').`,
        });
      }

      const [setup, integration] = await Promise.all([
        this.planningRepo.findSetupByProjectId(project.id),
        this.githubRepo.findByProjectId(project.id),
      ]);

      const da04Persisted = Boolean(
        setup?.wizard_completed &&
          setup?.validation_completed &&
          setup?.github_completed &&
          setup?.draft_payload?.da04?.da04Confirmed === true,
      );
      if (!da04Persisted) {
        throw new PreconditionFailedException({
          code: 'DA04_ACTIVATION_RECORD_REQUIRED',
          message: `Operación bloqueada (DA-04): El proyecto '${project.code}' carece de acreditación DA-04 vigente.`,
        });
      }
      if (!integration || integration.validation_status !== 'VALIDATED') {
        throw new PreconditionFailedException({
          code: 'DA04_GITHUB_UNLINKED_OR_INVALID',
          message: `Operación bloqueada (DA-04): El vínculo GitHub del proyecto '${project.code}' no está VALIDATED (${integration?.validation_status || 'SIN_VINCULO'}).`,
        });
      }

      const installation = project.organization_id
        ? await this.githubRepo.findInstallationByOrgAndId(
            project.organization_id,
            Number(integration.installation_id),
          )
        : null;
      if (!installation || installation.status !== 'ACTIVE') {
        throw new PreconditionFailedException({
          code: 'DA04_INSTALLATION_INACTIVE',
          message: `Operación bloqueada (DA-04): La instalación GitHub del proyecto '${project.code}' no está activa.`,
        });
      }

      const hasRevs = await this.githubRepo.hasGitHubConfigRevisions();
      const revs = hasRevs ? await this.githubRepo.findGitConfigRevisions(project.id, false) : null;
      const confirmedGit = revs?.confirmed ?? null;
      const liveConfirmed = confirmedGit
        ? await this.githubRepo.hasLiveGitConfigConfirmation(confirmedGit, integration.id)
        : false;
      if (!confirmedGit || confirmedGit.githubIntegrationId !== integration.id || !liveConfirmed) {
        throw new PreconditionFailedException({
          code: 'DA04_LIVE_CONFIRMATION_REQUIRED',
          message: `Operación bloqueada (DA-04): El vínculo GitHub del proyecto '${project.code}' requiere confirmación live vigente.`,
        });
      }

      return {
        project,
        gitConfig: confirmedGit,
        repoOwner: integration.repo_owner,
        repoName: integration.repo_name,
        installationId: Number(integration.installation_id),
        primaryBranch: integration.default_branch,
      };
    }

    if (rawStatus !== 'ACTIVO' && rawStatus !== 'ACTIVE') {
      throw new PreconditionFailedException({
        code: 'DA04_PROJECT_NOT_ACTIVE',
        message: `El proyecto '${project.code}' debe estar ACTIVO para gestionar ECS.`,
      });
    }

    return {
      project,
      gitConfig: null,
      repoOwner: null,
      repoName: null,
      installationId: null,
      primaryBranch: 'main',
    };
  }

  private async loadGitHubContext(project: ProjectEntity) {
    const [integration, hasRevs] = await Promise.all([
      this.githubRepo.findByProjectId(project.id),
      this.githubRepo.hasGitHubConfigRevisions(),
    ]);
    const revs = hasRevs ? await this.githubRepo.findGitConfigRevisions(project.id, false) : null;
    const confirmedGit = revs?.confirmed ?? null;
    const isLinked = Boolean(integration && integration.validation_status === 'VALIDATED');

    const installation =
      isLinked && project.organization_id
        ? await this.githubRepo.findInstallationByOrgAndId(
            project.organization_id,
            Number(integration!.installation_id),
          )
        : null;
    const installationActive = Boolean(installation && installation.status === 'ACTIVE');

    return {
      linked: isLinked && installationActive,
      validationStatus: integration?.validation_status ?? 'UNLINKED',
      installationActive,
      installationId: integration ? Number(integration.installation_id) : null,
      repoOwner: integration?.repo_owner ?? null,
      repoName: integration?.repo_name ?? null,
      repositoryFullName: integration?.repo_full_name ?? null,
      primaryBranch: confirmedGit?.config.primaryBranch ?? integration?.default_branch ?? null,
      strategy: confirmedGit?.config.strategy ?? null,
      proposedBranches: confirmedGit?.config.proposedBranches ?? [],
    };
  }

  private resolveTargetBranch(
    row: EcsInventoryRow,
    primaryBranch: string | null,
    proposedBranches: Array<{ name: string; ecsPathPrefix?: string }>,
  ): string | null {
    if (row.bound_branch) return row.bound_branch;
    const normalizedPath = row.file_path.replace(/^\/+/, '').toLowerCase();
    const matched = proposedBranches.find(
      (b) => b.ecsPathPrefix && normalizedPath.startsWith(b.ecsPathPrefix.replace(/^\/+/, '').toLowerCase()),
    );
    return matched?.name ?? primaryBranch ?? null;
  }

  private buildLibrarySummary(items: EcsInventoryRow[]): LibrarySummary {
    return {
      total: items.length,
      TRABAJO: items.filter((i) => i.current_library === 'TRABAJO').length,
      SOPORTE: items.filter((i) => i.current_library === 'SOPORTE').length,
      MAESTRA: items.filter((i) => i.current_library === 'MAESTRA').length,
      locked: items.filter((i) => i.is_locked).length,
    };
  }

  private async buildInternalGovernance(project: ProjectEntity): Promise<{
    scope: 'INTERNAL_SCM_TRACEFLOW';
    note: string;
    members: InternalScmMemberPermission[];
  }> {
    if (!project.organization_id || this.db.getDatabaseMode() !== 'postgres') {
      return {
        scope: 'INTERNAL_SCM_TRACEFLOW',
        note: 'Los permisos internos SCM provienen exclusivamente de la matriz TraceFlow (PU-01..PU-09) y no dependen de permisos remotos GitHub.',
        members: [],
      };
    }

    const [accounts, teamRoles] = await Promise.all([
      this.usersRepo.findProjectDirectoryAccounts(project.organization_id, project.id),
      this.planningRepo.findTeamRolesByProjectId(project.id),
    ]);

    const rolesByUser = new Map<string, Array<{ roleCode: string; title: string | null; isLead: boolean }>>();
    for (const tr of teamRoles) {
      if (tr.status !== 'ACTIVE' || !tr.role_code) continue;
      const list = rolesByUser.get(tr.user_id) ?? [];
      list.push({ roleCode: tr.role_code, title: tr.functional_title ?? null, isLead: tr.is_lead });
      rolesByUser.set(tr.user_id, list);
    }

    const members: InternalScmMemberPermission[] = accounts
      .filter(
        (acc) =>
          (acc.projectAssigned || rolesByUser.has(acc.id) || acc.id === project.manager_id) &&
          !acc.profiles.includes('PU-08'),
      )
      .map((acc: ProjectDirectoryAccount) => {
        const assignedRoles = rolesByUser.get(acc.id) ?? [];
        const effectiveRoles = new Set([
          ...acc.profiles,
          ...assignedRoles.map((r) => r.roleCode),
          ...(acc.id === project.manager_id ? ['PU-09'] : []),
        ]);
        const isActive = acc.accountActive && acc.membershipActive;
        const canReadEcs =
          isActive &&
          [...effectiveRoles].some((code) => READ_ALLOWED_ROLES.has(code));
        return {
          userId: acc.id,
          code: acc.code,
          name: acc.name,
          accountActive: acc.accountActive,
          membershipActive: acc.membershipActive,
          projectAssigned: acc.projectAssigned || acc.id === project.manager_id,
          profiles: acc.profiles,
          projectRoles: assignedRoles,
          internalPermissions: {
            canReadEcs,
            canRegisterOrBindEcs:
              isActive && (effectiveRoles.has('PU-05') || (effectiveRoles.has('PU-09') && acc.id === project.manager_id)),
            canOperateLibrariesCheckOutIn: isActive && effectiveRoles.has('PU-05'),
            canFreezeBaseline: isActive && effectiveRoles.has('PU-05'),
            canAssessImpact: isActive && effectiveRoles.has('PU-03'),
            canSubmitRfc: isActive && effectiveRoles.has('PU-01'),
          },
        };
      });

    return {
      scope: 'INTERNAL_SCM_TRACEFLOW',
      note: 'Permisos internos SCM definidos por TraceFlow (SoD/RBAC). Los permisos remotos de GitHub se consultan aparte para diagnóstico de repositorio.',
      members,
    };
  }

  async getProjectEcsInventory(projectIdOrCode: string, caller: AuthenticatedUser) {
    const project = await this.assertReadAccess(projectIdOrCode, caller);
    const [rawItems, ghCtx, governance] = await Promise.all([
      this.ecsRepo.findInventoryByProject(project.id),
      this.loadGitHubContext(project),
      this.buildInternalGovernance(project),
    ]);

    const items = rawItems.map((row) => {
      const targetBranch = this.resolveTargetBranch(row, ghCtx.primaryBranch, ghCtx.proposedBranches);
      const resourceKind =
        row.bound_resource_kind ?? (row.file_path.endsWith('/') || !row.file_path.includes('.') ? 'DIRECTORY' : 'FILE');
      return {
        ...row,
        registered_version: row.current_version,
        authorized_version: row.authorized_version ?? null,
        target_branch: targetBranch,
        resource_kind: resourceKind,
        github_repo_full_name: ghCtx.repositoryFullName,
        github_url:
          ghCtx.repositoryFullName && targetBranch
            ? `https://github.com/${ghCtx.repositoryFullName}/blob/${encodeURIComponent(targetBranch)}/${row.file_path}`
            : null,
      };
    });

    const callerMember = governance.members.find((m) => m.userId === caller.id);
    const canWriteInRole = WRITE_ALLOWED_ROLES.has(caller.activeRoleId);
    const isProjectActive = (project.status || '').trim().toUpperCase() === 'ACTIVO';

    return {
      project: {
        id: project.id,
        code: project.code,
        name: project.name,
        status: normalizeProjectStatus(project.status),
        rawStatus: project.status,
      },
      permissions: {
        activeRoleId: caller.activeRoleId,
        canRegisterOrEdit:
          canWriteInRole &&
          isProjectActive &&
          ghCtx.linked &&
          (caller.activeRoleId === 'PU-05' || project.manager_id === caller.id || project.created_by === caller.id),
        directVersionEditAllowed: false,
        internalMemberSummary: callerMember ?? null,
      },
      librarySummary: this.buildLibrarySummary(rawItems),
      githubContext: {
        linked: ghCtx.linked,
        validationStatus: ghCtx.validationStatus,
        repositoryFullName: ghCtx.repositoryFullName,
        primaryBranch: ghCtx.primaryBranch,
        strategy: ghCtx.strategy,
        proposedBranches: ghCtx.proposedBranches,
      },
      governance,
      items,
    };
  }

  async getGitHubResources(
    projectIdOrCode: string,
    caller: AuthenticatedUser,
    options: { branch?: string; q?: string } = {},
  ) {
    const project = await this.assertReadAccess(projectIdOrCode, caller);
    const ghCtx = await this.loadGitHubContext(project);

    if (!ghCtx.linked || !ghCtx.repoOwner || !ghCtx.repoName || !ghCtx.installationId) {
      return {
        linked: false,
        remoteStatus: 'UNLINKED' as const,
        warning: `El proyecto '${project.code}' no dispone de un repositorio GitHub VALIDATED activo.`,
        repositoryFullName: ghCtx.repositoryFullName,
        primaryBranch: ghCtx.primaryBranch,
        selectedBranch: null,
        branches: [],
        proposedBranches: ghCtx.proposedBranches,
        resources: [] as GitHubRepoTreeEntry[],
      };
    }

    const requestedBranch = options.branch?.trim() || ghCtx.primaryBranch || 'main';
    let branches: Array<{ name: string; commitSha: string; protected: boolean }> = [];
    let resources: GitHubRepoTreeEntry[] = [];
    let truncated = false;
    let remoteStatus: 'AVAILABLE' | 'DEGRADED' = 'AVAILABLE';
    let warning: string | null = null;

    try {
      const [branchResult, treeResult] = await Promise.all([
        this.githubClient.listBranches(ghCtx.repoOwner, ghCtx.repoName, ghCtx.installationId, 1, 50),
        this.githubClient.listRepositoryPaths
          ? this.githubClient.listRepositoryPaths(ghCtx.repoOwner, ghCtx.repoName, requestedBranch, ghCtx.installationId)
          : Promise.resolve({ branch: requestedBranch, truncated: false, entries: [] }),
      ]);
      branches = branchResult.branches;
      resources = treeResult.entries;
      truncated = treeResult.truncated;
    } catch (error) {
      remoteStatus = 'DEGRADED';
      warning =
        error instanceof Error
          ? `No fue posible consultar el árbol remoto de GitHub en solo lectura: ${error.message}`
          : 'Conexión degradada al consultar GitHub en solo lectura.';
    }

    const q = options.q?.trim().toLowerCase() || '';
    const filteredResources = q ? resources.filter((entry) => entry.path.toLowerCase().includes(q)) : resources;

    return {
      linked: true,
      remoteStatus,
      warning,
      repositoryFullName: ghCtx.repositoryFullName,
      primaryBranch: ghCtx.primaryBranch,
      selectedBranch: requestedBranch,
      branches,
      proposedBranches: ghCtx.proposedBranches,
      truncated,
      resources: filteredResources,
    };
  }

  async getGovernanceSummary(projectIdOrCode: string, caller: AuthenticatedUser) {
    const project = await this.assertReadAccess(projectIdOrCode, caller);
    const [rawItems, governance, ghCtx] = await Promise.all([
      this.ecsRepo.findInventoryByProject(project.id),
      this.buildInternalGovernance(project),
      this.loadGitHubContext(project),
    ]);
    return {
      project: { id: project.id, code: project.code, name: project.name, status: normalizeProjectStatus(project.status) },
      librarySummary: this.buildLibrarySummary(rawItems),
      libraryPolicies: [
        { library: 'TRABAJO', label: 'Biblioteca de Trabajo', custodian: 'Desarrollador (PU-06) / Registro inicial', mutableDirect: true, description: 'Área de desarrollo controlado antes de promoción formal.' },
        { library: 'SOPORTE', label: 'Biblioteca de Soporte / Calidad', custodian: 'Bibliotecario SCM (PU-05) / QA (PU-07)', mutableDirect: false, description: 'Requiere RFC/ECN y certificación técnica; edición directa de versión prohibida.' },
        { library: 'MAESTRA', label: 'Biblioteca Maestra / Producción', custodian: 'Bibliotecario SCM (PU-05)', mutableDirect: false, description: 'Línea base oficial inmutable; solo evoluciona por ECN autorizada y Check-In.' },
      ],
      governance,
      githubContext: {
        linked: ghCtx.linked,
        repositoryFullName: ghCtx.repositoryFullName,
        primaryBranch: ghCtx.primaryBranch,
      },
    };
  }

  async getEcsDetail(projectIdOrCode: string, ecsIdOrCode: string, caller: AuthenticatedUser) {
    const project = await this.assertReadAccess(projectIdOrCode, caller);
    const item = await this.ecsRepo.findByIdOrCodeInProject(project.id, ecsIdOrCode);
    if (!item) {
      throw new NotFoundException(`Elemento de Configuración '${ecsIdOrCode}' no encontrado en el proyecto '${project.code}'.`);
    }

    const [versions, pathHistory, relatedRfcs, ghCtx, governance] = await Promise.all([
      this.ecsRepo.findVersions(item.id),
      this.ecsRepo.findPathHistory(item.id),
      this.ecsRepo.findRelatedRfcs(project.id, item.id),
      this.loadGitHubContext(project),
      this.buildInternalGovernance(project),
    ]);

    const targetBranch = this.resolveTargetBranch(item, ghCtx.primaryBranch, ghCtx.proposedBranches);
    const resourceKind =
      item.bound_resource_kind ?? (item.file_path.endsWith('/') || !item.file_path.includes('.') ? 'DIRECTORY' : 'FILE');

    let remoteStatus: 'AVAILABLE' | 'DEGRADED' | 'UNLINKED' = ghCtx.linked ? 'AVAILABLE' : 'UNLINKED';
    let remoteError: string | null = ghCtx.linked
      ? null
      : 'Proyecto sin integración GitHub VALIDATED activa para consultar commits remotos.';
    let remoteCommits: GitHubCommitHistoryItem[] = [];
    let branchState: { name: string; sha: string; protected: boolean | null } | null = null;

    if (ghCtx.linked && ghCtx.repoOwner && ghCtx.repoName && ghCtx.installationId && targetBranch) {
      try {
        const [commitsRes, branchRes] = await Promise.all([
          this.githubClient.listCommits
            ? this.githubClient.listCommits(
                ghCtx.repoOwner,
                ghCtx.repoName,
                targetBranch,
                ghCtx.installationId,
                item.file_path,
                15,
              )
            : Promise.resolve([]),
          this.githubClient
            .getBranch(ghCtx.repoOwner, ghCtx.repoName, targetBranch, ghCtx.installationId)
            .catch(() => null),
        ]);
        remoteCommits = commitsRes;
        if (branchRes) {
          branchState = {
            name: branchRes.name,
            sha: branchRes.sha,
            protected: branchRes.protected ?? null,
          };
        }
      } catch (error) {
        remoteStatus = 'DEGRADED';
        remoteError =
          error instanceof Error
            ? `No fue posible consultar el historial remoto en GitHub: ${error.message}`
            : 'Conexión degradada al consultar commits remotos en GitHub.';
      }
    }

    const latestCommit = remoteCommits[0] ?? null;
    const latestAuthorized = versions.find((v) => v.storage_status === 'COMMITTED') ?? null;

    return {
      project: {
        id: project.id,
        code: project.code,
        name: project.name,
        status: normalizeProjectStatus(project.status),
      },
      item: {
        ...item,
        registered_version: item.current_version,
        authorized_version: latestAuthorized?.version_number ?? item.authorized_version ?? null,
        target_branch: targetBranch,
        resource_kind: resourceKind,
        github_repo_full_name: ghCtx.repositoryFullName,
        github_url:
          ghCtx.repositoryFullName && targetBranch
            ? `https://github.com/${ghCtx.repositoryFullName}/blob/${encodeURIComponent(targetBranch)}/${item.file_path}`
            : null,
      },
      versionSummary: {
        registeredVersion: item.current_version,
        registeredChecksum: item.sha256_checksum,
        authorizedVersion: latestAuthorized?.version_number ?? null,
        authorizedChecksum: latestAuthorized?.sha256_checksum ?? null,
        authorizedAt: latestAuthorized?.created_at ?? null,
        latestRemoteCommitSha: latestCommit?.sha ?? null,
        latestRemoteCommitShortSha: latestCommit?.shortSha ?? null,
        latestRemoteCommitMessage: latestCommit?.message ?? null,
        latestRemoteCommitAuthor: latestCommit?.authorName ?? null,
        latestRemoteCommitDate: latestCommit?.date ?? null,
        latestRemoteCommitUrl: latestCommit?.htmlUrl ?? null,
        hasControlledVersionRecord: Boolean(latestAuthorized),
        versionMismatchWarning:
          !latestAuthorized
            ? 'Este ECS cuenta con versión inicial registrada pero aún no posee versión autorizada mediante Check-In formal (ECN).'
            : null,
      },
      versions,
      pathHistory,
      relatedRfcs,
      remoteStatus,
      remoteError,
      remoteCommits,
      branchContext: {
        targetBranch,
        branchState,
        strategy: ghCtx.strategy,
        proposedBranches: ghCtx.proposedBranches,
      },
      governance,
    };
  }

  private async validateAuthorAssignment(project: ProjectEntity, authorId: string): Promise<ProjectDirectoryAccount> {
    if (!project.organization_id || this.db.getDatabaseMode() !== 'postgres') {
      throw new BadRequestException('La asignación de responsable de ECS requiere entorno PostgreSQL organizacional.');
    }
    const accounts = await this.usersRepo.findProjectDirectoryAccounts(project.organization_id, project.id);
    const target = accounts.find((acc) => acc.id === authorId);
    if (!target) {
      throw new BadRequestException(`El usuario '${authorId}' no pertenece a la organización propietaria del proyecto.`);
    }
    if (!target.accountActive || !target.membershipActive) {
      throw new ForbiddenException(`El usuario '${target.code}' no cuenta con membresía activa DA-06.`);
    }
    if (target.profiles.includes('PU-08')) {
      throw new ForbiddenException('Violación SoD: El Administrador del Sistema (PU-08) no puede ser responsable de un ECS.');
    }
    if (!target.projectAssigned && target.id !== project.manager_id && target.id !== project.librarian_id) {
      throw new BadRequestException(`El usuario '${target.code}' debe estar asignado al proyecto '${project.code}'.`);
    }
    return target;
  }

  async createEcs(
    projectIdOrCode: string,
    dto: CreateEcsDto,
    caller: AuthenticatedUser,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const ctx = await this.assertWriteAccessAndDa04(projectIdOrCode, caller);
    const code = this.normalizeCode(dto.code);
    const filePath = this.normalizeRepoPath(dto.filePath);
    const requestedLib = dto.currentLibrary ?? 'TRABAJO';
    if (requestedLib !== 'TRABAJO' && caller.activeRoleId !== 'PU-05') {
      throw new ForbiddenException({
        code: 'LIBRARY_CUSTODY_PU05_REQUIRED',
        message: `Solo el Bibliotecario SCM (PU-05) puede clasificar un registro inicial directamente en '${requestedLib}'.`,
      });
    }

    const existingItems = await this.ecsRepo.findInventoryByProject(ctx.project.id);
    if (existingItems.some((item) => item.code.toUpperCase() === code.toUpperCase())) {
      throw new ConflictException(`Ya existe un ECS con el código '${code}' en el proyecto '${ctx.project.code}'.`);
    }

    const authorId = dto.authorId?.trim() || caller.id;
    if (this.db.getDatabaseMode() === 'postgres') {
      await this.validateAuthorAssignment(ctx.project, authorId);
    }

    const targetBranch = dto.targetBranch?.trim() || ctx.primaryBranch || 'main';
    const resourceKind = dto.resourceKind ?? 'FILE';
    const initialVersion = '1.0.0';
    const ecsId = crypto.randomUUID();
    const checksum = this.computeChecksum(ctx.project.id, code, filePath, initialVersion);

    const created = await this.db.transaction(async (client) => {
      const saved = await this.ecsRepo.createConfigItem(
        {
          id: ecsId,
          projectId: ctx.project.id,
          code,
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
          itemType: dto.itemType,
          currentLibrary: requestedLib,
          currentVersion: initialVersion,
          filePath,
          sha256Checksum: checksum,
          authorId,
        },
        client,
      );

      await this.auditService.logEvent(
        {
          eventCode: 'EVT-ECS-REGISTERED',
          actorUserId: caller.id,
          actorRole: caller.activeRoleId,
          operation: 'REGISTER_ECS_GCS',
          entityName: 'config_item',
          entityId: saved.id,
          projectId: ctx.project.id,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            code: saved.code,
            name: saved.name,
            itemType: saved.item_type,
            currentLibrary: saved.current_library,
            registeredVersion: saved.current_version,
            filePath: saved.file_path,
            targetBranch,
            resourceKind,
            repositoryFullName: ctx.repoOwner && ctx.repoName ? `${ctx.repoOwner}/${ctx.repoName}` : null,
            authorId,
            sha256Checksum: checksum,
          },
          ipAddress,
          userAgent,
        },
        client,
      );

      return saved;
    });

    return {
      ...created,
      target_branch: targetBranch,
      resource_kind: resourceKind,
    };
  }

  async updateEcs(
    projectIdOrCode: string,
    ecsIdOrCode: string,
    dto: UpdateEcsDto,
    caller: AuthenticatedUser,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const ctx = await this.assertWriteAccessAndDa04(projectIdOrCode, caller);
    const existing = await this.ecsRepo.findByIdOrCodeInProject(ctx.project.id, ecsIdOrCode);
    if (!existing) {
      throw new NotFoundException(`ECS '${ecsIdOrCode}' no encontrado en el proyecto '${ctx.project.code}'.`);
    }

    if (dto.currentVersion !== undefined && dto.currentVersion !== existing.current_version) {
      throw new ForbiddenException({
        code: 'DIRECT_CONTROLLED_VERSION_CHANGE_FORBIDDEN',
        message:
          'No se permite modificar directamente la versión controlada de un ECS; toda evolución de versión debe tramitarse mediante RFC/ECN y Check-In formal.',
      });
    }

    if (dto.currentLibrary !== undefined && dto.currentLibrary !== existing.current_library) {
      throw new ForbiddenException({
        code: 'DIRECT_LIBRARY_PROMOTION_FORBIDDEN',
        message:
          'La promoción o traslado directo entre bibliotecas (TRABAJO, SOPORTE, MAESTRA) requiere orden de cambio ECN y Check-In formal.',
      });
    }

    if (existing.is_locked) {
      throw new ConflictException({
        code: 'ECS_LOCKED_FOR_CHANGE',
        message: `El ECS '${existing.code}' se encuentra bloqueado (sync_lock activo) por una orden de cambio en ejecución.`,
      });
    }

    const nextFilePath = dto.filePath !== undefined ? this.normalizeRepoPath(dto.filePath) : existing.file_path;
    const pathChanged = nextFilePath !== existing.file_path;
    const nextBranch =
      dto.targetBranch !== undefined ? dto.targetBranch.trim() : existing.bound_branch ?? ctx.primaryBranch ?? 'main';
    const nextKind = dto.resourceKind ?? existing.bound_resource_kind ?? 'FILE';

    if (dto.authorId !== undefined && dto.authorId !== null && dto.authorId.trim() !== '' && this.db.getDatabaseMode() === 'postgres') {
      await this.validateAuthorAssignment(ctx.project, dto.authorId.trim());
    }

    const nextAuthorId =
      dto.authorId === undefined ? existing.author_id : dto.authorId === null || dto.authorId.trim() === '' ? null : dto.authorId.trim();
    const nextChecksum = pathChanged
      ? this.computeChecksum(ctx.project.id, existing.code, nextFilePath, existing.current_version)
      : existing.sha256_checksum;

    const updated = await this.db.transaction(async (client) => {
      const saved = await this.ecsRepo.updateConfigItemMetadata(
        existing.id,
        {
          name: dto.name !== undefined ? dto.name.trim() : undefined,
          description: dto.description !== undefined ? dto.description.trim() || null : undefined,
          itemType: dto.itemType,
          filePath: pathChanged ? nextFilePath : undefined,
          sha256Checksum: pathChanged ? nextChecksum : undefined,
          authorId: dto.authorId !== undefined ? nextAuthorId : undefined,
        },
        client,
      );

      if (pathChanged) {
        const syntheticBindSha = crypto
          .createHash('sha256')
          .update(`BIND:${existing.id}:${existing.file_path}:${nextFilePath}:${Date.now()}`)
          .digest('hex')
          .slice(0, 40);
        await this.ecsRepo.insertPathHistory(
          {
            configItemId: existing.id,
            projectId: ctx.project.id,
            oldPath: existing.file_path,
            newPath: nextFilePath,
            gitCommitSha: syntheticBindSha,
          },
          client,
        );
      }

      const bindingChanged =
        pathChanged ||
        (dto.targetBranch !== undefined && dto.targetBranch.trim() !== (existing.bound_branch ?? '')) ||
        (dto.resourceKind !== undefined && dto.resourceKind !== (existing.bound_resource_kind ?? 'FILE'));

      await this.auditService.logEvent(
        {
          eventCode: bindingChanged ? 'EVT-ECS-GITHUB-LINKED' : 'EVT-ECS-UPDATED',
          actorUserId: caller.id,
          actorRole: caller.activeRoleId,
          operation: bindingChanged ? 'BIND_ECS_GITHUB_RESOURCE' : 'UPDATE_ECS_METADATA',
          entityName: 'config_item',
          entityId: existing.id,
          projectId: ctx.project.id,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            code: existing.code,
            previousName: existing.name,
            newName: saved.name,
            previousFilePath: existing.file_path,
            filePath: nextFilePath,
            targetBranch: nextBranch,
            resourceKind: nextKind,
            previousAuthorId: existing.author_id,
            authorId: nextAuthorId,
            sha256Checksum: nextChecksum,
          },
          ipAddress,
          userAgent,
        },
        client,
      );

      return saved;
    });

    return {
      ...updated,
      target_branch: nextBranch,
      resource_kind: nextKind,
    };
  }

  // =========================================================================
  // GCS-06 · GESTIÓN DE LÍNEAS BASE CONGELADAS E INMUTABILIDAD (CU-20, RN-02)
  // =========================================================================

  private async assertBaselineCustodyAndDa04(projectIdOrCode: string, caller: AuthenticatedUser) {
    const project = await this.assertReadAccess(projectIdOrCode, caller);
    if (caller.activeRoleId !== 'PU-05') {
      throw new ForbiddenException({
        code: 'BASELINE_CUSTODY_PU05_REQUIRED',
        message: `Violación RBAC/SoD (CU-20): Solo el Bibliotecario SCM (PU-05) puede crear, congelar o marcar obsoleta una Línea Base. Rol activo: '${caller.activeRoleId}'.`,
      });
    }

    const rawStatus = (project.status || '').trim().toUpperCase();
    const isPg = this.db.getDatabaseMode() === 'postgres';
    if (isPg) {
      if (rawStatus !== 'ACTIVO') {
        throw new PreconditionFailedException({
          code: 'DA04_PROJECT_NOT_ACTIVE',
          message: `Operación bloqueada (DA-04): El proyecto '${project.code}' debe estar ACTIVO para congelar líneas base.`,
        });
      }
      const [setup, integration] = await Promise.all([
        this.planningRepo.findSetupByProjectId(project.id),
        this.githubRepo.findByProjectId(project.id),
      ]);
      const da04Persisted = Boolean(
        setup?.wizard_completed &&
          setup?.validation_completed &&
          setup?.github_completed &&
          setup?.draft_payload?.da04?.da04Confirmed === true,
      );
      if (!da04Persisted || !integration || integration.validation_status !== 'VALIDATED') {
        throw new PreconditionFailedException({
          code: 'DA04_GITHUB_UNLINKED_OR_INVALID',
          message: `Operación bloqueada (DA-04): El proyecto '${project.code}' requiere acreditación DA-04 e integración GitHub VALIDATED.`,
        });
      }
    }

    return project;
  }

  async getProjectBaselines(projectIdOrCode: string, caller: AuthenticatedUser) {
    const project = await this.assertReadAccess(projectIdOrCode, caller);
    const [baselines, eligibleVersions, ghCtx] = await Promise.all([
      this.ecsRepo.findBaselinesByProject(project.id),
      this.ecsRepo.findEligibleVersionsForBaseline(project.id),
      this.loadGitHubContext(project),
    ]);

    const itemsByBaseline = new Map<string, Awaited<ReturnType<EcsRepository['findBaselineItems']>>>();
    await Promise.all(
      baselines.map(async (b) => {
        const items = await this.ecsRepo.findBaselineItems(b.id);
        itemsByBaseline.set(b.id, items);
      }),
    );

    const isProjectActive = (project.status || '').trim().toUpperCase() === 'ACTIVO';
    const eligibleForFreeze = eligibleVersions.filter(
      (v) => v.storage_status === 'COMMITTED' && (v.current_library === 'MAESTRA' || v.current_library === 'SOPORTE'),
    );

    return {
      project: {
        id: project.id,
        code: project.code,
        name: project.name,
        status: normalizeProjectStatus(project.status),
        rawStatus: project.status,
      },
      permissions: {
        activeRoleId: caller.activeRoleId,
        canManageBaselines: caller.activeRoleId === 'PU-05' && isProjectActive && ghCtx.linked,
        frozenBaselinesImmutable: true,
      },
      baselines: baselines.map((b) => ({
        ...b,
        items: itemsByBaseline.get(b.id) ?? [],
      })),
      eligibleVersions: eligibleForFreeze,
      allVersionsCount: eligibleVersions.length,
    };
  }

  async getBaselineDetail(projectIdOrCode: string, baselineIdOrCode: string, caller: AuthenticatedUser) {
    const project = await this.assertReadAccess(projectIdOrCode, caller);
    const baseline = await this.ecsRepo.findBaselineByIdOrCodeInProject(project.id, baselineIdOrCode);
    if (!baseline) {
      throw new NotFoundException(`Línea base '${baselineIdOrCode}' no encontrada en el proyecto '${project.code}'.`);
    }
    const items = await this.ecsRepo.findBaselineItems(baseline.id);
    return {
      project: {
        id: project.id,
        code: project.code,
        name: project.name,
        status: normalizeProjectStatus(project.status),
      },
      baseline: {
        ...baseline,
        items,
      },
    };
  }

  async createBaseline(
    projectIdOrCode: string,
    dto: CreateBaselineDto,
    caller: AuthenticatedUser,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const project = await this.assertBaselineCustodyAndDa04(projectIdOrCode, caller);
    const code = this.normalizeCode(dto.code);
    const versionLabel = dto.versionLabel.trim();
    const uniqueVersionIds = [...new Set(dto.ecsVersionIds)];

    const [existingBaselines, allProjectVersions] = await Promise.all([
      this.ecsRepo.findBaselinesByProject(project.id),
      this.ecsRepo.findEligibleVersionsForBaseline(project.id),
    ]);

    if (existingBaselines.some((b) => b.code.toUpperCase() === code.toUpperCase())) {
      throw new ConflictException(`Ya existe una línea base con el código '${code}' en el proyecto '${project.code}'.`);
    }
    if (existingBaselines.some((b) => b.version_label.toLowerCase() === versionLabel.toLowerCase())) {
      throw new ConflictException(`La etiqueta de versión '${versionLabel}' ya está asignada a otra línea base del proyecto.`);
    }

    const versionMap = new Map(allProjectVersions.map((v) => [v.version_id, v]));
    const selectedVersions = uniqueVersionIds.map((vid) => {
      const found = versionMap.get(vid);
      if (!found) {
        throw new BadRequestException(`La versión ECS '${vid}' no pertenece al proyecto '${project.code}' o no existe.`);
      }
      if (found.storage_status !== 'COMMITTED') {
        throw new PreconditionFailedException({
          code: 'BASELINE_VERSION_NOT_COMMITTED',
          message: `El ECS '${found.ecs_code}' (${found.version_number}) no posee almacenamiento COMMITTED autorizado para congelar Línea Base.`,
        });
      }
      if (found.current_library !== 'MAESTRA' && found.current_library !== 'SOPORTE') {
        throw new PreconditionFailedException({
          code: 'BASELINE_LIBRARY_ELIGIBILITY_REQUIRED',
          message: `CU-20 / RN-09: El ECS '${found.ecs_code}' está en biblioteca '${found.current_library}' y debe promoverse a SOPORTE o MAESTRA mediante Check-In antes de congelarse en Línea Base.`,
        });
      }
      return found;
    });

    const seenEcsIds = new Set<string>();
    for (const ver of selectedVersions) {
      if (seenEcsIds.has(ver.ecs_id)) {
        throw new ConflictException(`No se pueden incluir dos versiones distintas del mismo ECS ('${ver.ecs_code}') en la misma Línea Base.`);
      }
      seenEcsIds.add(ver.ecs_id);
    }

    const baselineId = crypto.randomUUID();
    const saved = await this.db.transaction(async (client) => {
      const created = await this.ecsRepo.createBaselineWithItems(
        {
          id: baselineId,
          projectId: project.id,
          code,
          name: dto.name.trim(),
          versionLabel,
          frozenBy: caller.id,
          ecsVersionIds: uniqueVersionIds,
        },
        client,
      );

      await this.auditService.logEvent(
        {
          eventCode: 'EVT-BSL-FROZEN',
          actorUserId: caller.id,
          actorRole: caller.activeRoleId,
          operation: 'FREEZE_BASELINE_CU20',
          entityName: 'baseline',
          entityId: created.id,
          projectId: project.id,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            code: created.code,
            name: created.name,
            versionLabel: created.version_label,
            status: created.status,
            itemCount: selectedVersions.length,
            ecsVersions: selectedVersions.map((v) => ({
              ecsId: v.ecs_id,
              ecsCode: v.ecs_code,
              versionId: v.version_id,
              versionNumber: v.version_number,
              checksum: v.sha256_checksum,
            })),
          },
          ipAddress,
          userAgent,
        },
        client,
      );

      return created;
    });

    const items = await this.ecsRepo.findBaselineItems(saved.id);
    return {
      ...saved,
      items,
    };
  }

  async markBaselineObsolete(
    projectIdOrCode: string,
    baselineIdOrCode: string,
    dto: MarkBaselineObsoleteDto,
    caller: AuthenticatedUser,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const project = await this.assertBaselineCustodyAndDa04(projectIdOrCode, caller);
    const existing = await this.ecsRepo.findBaselineByIdOrCodeInProject(project.id, baselineIdOrCode);
    if (!existing) {
      throw new NotFoundException(`Línea base '${baselineIdOrCode}' no encontrada en el proyecto '${project.code}'.`);
    }
    if (existing.status === 'OBSOLETA') {
      throw new ConflictException(`La línea base '${existing.code}' ya se encuentra marcada como OBSOLETA.`);
    }

    const updated = await this.db.transaction(async (client) => {
      const res = await this.ecsRepo.markBaselineObsolete(existing.id, client);
      await this.auditService.logEvent(
        {
          eventCode: 'EVT-BSL-OBSOLETED',
          actorUserId: caller.id,
          actorRole: caller.activeRoleId,
          operation: 'OBSOLETE_BASELINE_CU20',
          entityName: 'baseline',
          entityId: existing.id,
          projectId: project.id,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            code: existing.code,
            versionLabel: existing.version_label,
            previousStatus: existing.status,
            newStatus: res.status,
            reason: dto.reason?.trim() || 'Superada por nueva línea base',
          },
          ipAddress,
          userAgent,
        },
        client,
      );
      return res;
    });

    return updated;
  }

  // =========================================================================
  // GCS-07 · COMPARACIÓN ENTRE VERSIONES Y COMMITS (SOLO LECTURA GITHUB)
  // =========================================================================

  async compareVersionsAndCommits(
    projectIdOrCode: string,
    caller: AuthenticatedUser,
    params: { baseRef?: string; headRef?: string; ecsId?: string },
  ) {
    const project = await this.assertReadAccess(projectIdOrCode, caller);
    const [ghCtx, inventory] = await Promise.all([
      this.loadGitHubContext(project),
      this.ecsRepo.findInventoryByProject(project.id),
    ]);

    const selectedEcs = params.ecsId
      ? inventory.find((i) => i.id === params.ecsId || i.code === params.ecsId) ?? null
      : null;

    const [controlledVersions, pathHistory] = selectedEcs
      ? await Promise.all([this.ecsRepo.findVersions(selectedEcs.id), this.ecsRepo.findPathHistory(selectedEcs.id)])
      : [[], []];

    let remoteStatus: 'AVAILABLE' | 'DEGRADED' | 'UNLINKED' = ghCtx.linked ? 'AVAILABLE' : 'UNLINKED';
    let remoteError: string | null = ghCtx.linked
      ? null
      : 'Proyecto sin vínculo GitHub VALIDATED activo para comparar commits o ramas.';
    let branches: GitHubBranchSummary[] = [];
    let commits: GitHubCommitHistoryItem[] = [];
    let comparison: GitHubCompareCommitsResult | null = null;
    let resolvedBase = params.baseRef?.trim() || '';
    let resolvedHead = params.headRef?.trim() || '';

    if (ghCtx.linked && ghCtx.repoOwner && ghCtx.repoName && ghCtx.installationId) {
      try {
        const branchList = await this.githubClient.listBranches(
          ghCtx.repoOwner,
          ghCtx.repoName,
          ghCtx.installationId,
          1,
          50,
        );
        branches = branchList.branches;

        const queryBranch = resolvedHead || ghCtx.primaryBranch || branches[0]?.name || 'main';
        if (this.githubClient.listCommits) {
          commits = await this.githubClient.listCommits(
            ghCtx.repoOwner,
            ghCtx.repoName,
            queryBranch,
            ghCtx.installationId,
            selectedEcs?.file_path,
            20,
          );
        }

        if (!resolvedHead) {
          resolvedHead = commits[0]?.sha || ghCtx.primaryBranch || '';
        }
        if (!resolvedBase) {
          resolvedBase = commits[1]?.sha || commits[0]?.sha || ghCtx.primaryBranch || '';
        }

        if (resolvedBase && resolvedHead && this.githubClient.compareRefs) {
          comparison = await this.githubClient.compareRefs(
            ghCtx.repoOwner,
            ghCtx.repoName,
            resolvedBase,
            resolvedHead,
            ghCtx.installationId,
          );
        }
      } catch (error) {
        remoteStatus = 'DEGRADED';
        remoteError =
          error instanceof Error
            ? `No fue posible ejecutar la comparación remota en GitHub: ${error.message}`
            : 'Conexión degradada al comparar referencias en GitHub.';
      }
    }

    const diffFiles: GitHubCommitDiffFile[] = comparison?.files ?? [];
    const summary = {
      added: diffFiles.filter((f) => f.status === 'added').length,
      modified: diffFiles.filter((f) => f.status === 'modified' || f.status === 'changed').length,
      removed: diffFiles.filter((f) => f.status === 'removed').length,
      renamed: diffFiles.filter((f) => f.status === 'renamed' || f.status === 'copied').length,
      totalFiles: diffFiles.length,
    };

    return {
      project: {
        id: project.id,
        code: project.code,
        name: project.name,
        status: normalizeProjectStatus(project.status),
      },
      policyInvariant: {
        remoteCommitsAutoAuthorizeVersions: false,
        message:
          'Los commits remotos son evidencia técnica de solo lectura; ninguna diferencia o commit se convierte automáticamente en versión autorizada sin RFC/ECN y Check-In formal.',
      },
      githubContext: {
        linked: ghCtx.linked,
        repositoryFullName: ghCtx.repositoryFullName,
        primaryBranch: ghCtx.primaryBranch,
      },
      selectedEcs: selectedEcs
        ? {
            id: selectedEcs.id,
            code: selectedEcs.code,
            name: selectedEcs.name,
            filePath: selectedEcs.file_path,
            registeredVersion: selectedEcs.current_version,
            authorizedVersion: selectedEcs.authorized_version ?? null,
          }
        : null,
      remoteStatus,
      remoteError,
      branches,
      recentCommits: commits,
      baseRef: resolvedBase || null,
      headRef: resolvedHead || null,
      summary,
      comparison,
      controlledVersions,
      pathHistory,
    };
  }

  // =========================================================================
  // GCS-08 / GCS-09 · TRAZABILIDAD BIDIRECCIONAL ECS ↔ RFC ↔ ECN ↔ BASELINE
  // =========================================================================

  async getProjectTraceability(
    projectIdOrCode: string,
    caller: AuthenticatedUser,
    filters: { ecsId?: string; rfcId?: string } = {},
  ) {
    const project = await this.assertReadAccess(projectIdOrCode, caller);
    const [inventory, baselines, traceData, ghCtx] = await Promise.all([
      this.ecsRepo.findInventoryByProject(project.id),
      this.ecsRepo.findBaselinesByProject(project.id),
      this.ecsRepo.findProjectTraceabilityData(project.id),
      this.loadGitHubContext(project),
    ]);

    const filterEcs = filters.ecsId?.trim();
    const filterRfc = filters.rfcId?.trim();

    const matchedEcs = filterEcs
      ? inventory.find((i) => i.id === filterEcs || i.code.toUpperCase() === filterEcs.toUpperCase()) ?? null
      : null;

    const filteredRfcs = traceData.rfcs.filter((r: any) => {
      if (filterRfc && r.id !== filterRfc && r.code.toUpperCase() !== filterRfc.toUpperCase()) return false;
      if (matchedEcs && r.target_ecs_id !== matchedEcs.id) return false;
      return true;
    });

    const filteredOrders = traceData.changeOrders.filter((co: any) => {
      if (matchedEcs && co.ecs_id !== matchedEcs.id) return false;
      if (filterRfc && co.rfc_id !== filterRfc && co.rfc_code.toUpperCase() !== filterRfc.toUpperCase()) return false;
      return true;
    });

    const filteredBaselineLinks = traceData.baselineLinks.filter((bl: any) => {
      if (matchedEcs && bl.ecs_id !== matchedEcs.id) return false;
      return true;
    });

    const matrices = inventory
      .filter((item) => !matchedEcs || item.id === matchedEcs.id)
      .map((item) => {
        const itemRfcs = filteredRfcs.filter((r: any) => r.target_ecs_id === item.id);
        const itemEcns = filteredOrders.filter((co: any) => co.ecs_id === item.id);
        const itemBaselines = filteredBaselineLinks.filter((bl: any) => bl.ecs_id === item.id);
        return {
          ecsId: item.id,
          ecsCode: item.code,
          ecsName: item.name,
          currentLibrary: item.current_library,
          registeredVersion: item.current_version,
          authorizedVersion: item.authorized_version ?? null,
          filePath: item.file_path,
          targetBranch: item.bound_branch ?? ghCtx.primaryBranch ?? null,
          rfcs: itemRfcs,
          changeOrders: itemEcns,
          baselines: itemBaselines,
        };
      })
      .filter((row) => !filterRfc || row.rfcs.length > 0 || row.changeOrders.length > 0);

    return {
      project: {
        id: project.id,
        code: project.code,
        name: project.name,
        status: normalizeProjectStatus(project.status),
      },
      githubContext: {
        linked: ghCtx.linked,
        repositoryFullName: ghCtx.repositoryFullName,
        primaryBranch: ghCtx.primaryBranch,
      },
      summary: {
        totalEcs: inventory.length,
        totalBaselines: baselines.length,
        frozenBaselines: baselines.filter((b) => b.status === 'CONGELADA').length,
        totalRfcs: traceData.rfcs.length,
        totalChangeOrders: traceData.changeOrders.length,
        totalGitHubEvents: traceData.githubEvents.length,
        totalAuditEntries: traceData.audits.length,
      },
      matrices,
      rfcs: filteredRfcs,
      changeOrders: filteredOrders,
      baselines,
      githubEvents: traceData.githubEvents,
      audits: traceData.audits,
    };
  }
}
