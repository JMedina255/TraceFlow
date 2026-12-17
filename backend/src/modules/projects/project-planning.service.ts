import {
  Injectable,
  Inject,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  BadRequestException,
  PreconditionFailedException,
} from '@nestjs/common';
import pg from 'pg';
import { DatabaseService } from '../../database/database.service.js';
import { ProjectsRepository, ProjectEntity } from './projects.repository.js';
import { OrganizationsRepository } from '../organizations/organizations.repository.js';
import { AuthRepository } from '../auth/auth.repository.js';
import { AuditService } from '../audit/audit.service.js';
import { UsersRepository } from '../users/users.repository.js';
import type { ProjectDirectoryAccount } from '../users/users.repository.js';
import {
  ProjectPlanningRepository,
  ProjectTeamRoleEntity,
  ProjectMethodologyEntity,
  ProjectPhaseEntity,
  ProjectMilestoneEntity,
  ProjectDeliverableEntity,
  ProjectSetupEntity,
  PlanningState,
  PlanningRevision,
  CANONICAL_APP_ROLES,
} from './project-planning.repository.js';
import type { AuthenticatedUser, CanonicalRoleId } from '../../common/types/index.js';
import type { AssignTeamRoleDto } from './dtos/assign-team-role.dto.js';
import type { ConfigureMethodologyDto } from './dtos/configure-methodology.dto.js';
import type { CreatePhaseDto } from './dtos/create-phase.dto.js';
import type { CreateMilestoneDto } from './dtos/create-milestone.dto.js';
import type { CreateDeliverableDto } from './dtos/create-deliverable.dto.js';
import type {
  ConfirmMethodologySnapshotDto,
  SaveDraftProgressDto,
  SaveStep2TeamDto,
  SaveStep3MethodologyDto,
} from './dtos/project-setup.dto.js';
import type { ConfirmDeliverablesDto, SaveDeliverablesDraftDto } from './dtos/deliverables-draft.dto.js';
import { MethodologyCatalogService } from './mimcp/catalog/methodology-catalog.service.js';
import { ProjectPlanGeneratorService } from './mimcp/generator/project-plan-generator.service.js';
import { MethodologyPersistenceRepository } from './mimcp/persistence/methodology-persistence.repository.js';
import type { MethodologicalRoleSpec, MethodologyTemplateContract } from './mimcp/contracts/methodology-template.contract.js';
import type {
  GeneratedProjectPlan,
  GeneratePlanInputParams,
} from './mimcp/contracts/plan-generation.contract.js';
import type { PreviewMethodologyDto } from './mimcp/dtos/preview-methodology.dto.js';
import type { ProjectMethodologySnapshotEntity } from './mimcp/persistence/methodology-persistence.types.js';
import type { ConfirmPlanningDto, SavePlanningDraftDto } from './dtos/planning-draft.dto.js';
import type { ConfirmTeamDto, SaveTeamDraftDto } from './dtos/team-draft.dto.js';
import { validatePlanning } from './planning/validate-planning.js';
import { buildSchedule, originalActivities } from './planning/shared/schedule.js';
import {
  buildDeliverablesDirectory,
  type DeliverablesDirectoryResponse,
} from './deliverables/build-deliverables-directory.js';
import {
  assertRequiredBaselineDeliverables,
  evaluateDeliverablesRevalidation,
  validateAndNormalizeDeliverablesConfig,
  type DeliverablesConfigurationState,
  type DeliverablesRevision,
} from './deliverables/validate-deliverables.js';
import {
  evaluateTeamRevalidation,
  validateAndNormalizeTeamConfig,
  validateSodRoleCombination,
} from './team/validate-team.js';
import type { TeamConfigurationState, TeamRevision } from './project-planning.repository.js';

@Injectable()
export class ProjectPlanningService {
  private readonly catalogService: MethodologyCatalogService;
  private readonly planGenerator: ProjectPlanGeneratorService;
  private readonly persistenceRepo: MethodologyPersistenceRepository;
  private readonly usersRepo: UsersRepository;

  constructor(
    @Inject(DatabaseService)
    private readonly db: DatabaseService,
    @Inject(ProjectsRepository)
    private readonly projectsRepo: ProjectsRepository,
    @Inject(OrganizationsRepository)
    private readonly orgRepo: OrganizationsRepository,
    @Inject(AuthRepository)
    private readonly authRepo: AuthRepository,
    @Inject(ProjectPlanningRepository)
    private readonly planningRepo: ProjectPlanningRepository,
    @Inject(AuditService)
    private readonly auditService: AuditService,
    @Inject(MethodologyCatalogService)
    catalogService?: MethodologyCatalogService,
    @Inject(ProjectPlanGeneratorService)
    planGenerator?: ProjectPlanGeneratorService,
    @Inject(MethodologyPersistenceRepository)
    persistenceRepo?: MethodologyPersistenceRepository,
    @Inject(UsersRepository)
    usersRepo?: UsersRepository,
  ) {
    this.catalogService = catalogService ?? new MethodologyCatalogService();
    this.usersRepo = usersRepo ?? new UsersRepository(db, authRepo);
    this.planGenerator =
      planGenerator ?? new ProjectPlanGeneratorService(this.catalogService);
    this.persistenceRepo =
      persistenceRepo ?? new MethodologyPersistenceRepository(this.db);
  }

  // ==========================================================================
  // MÉTODOS DE APOYO Y VALIDACIÓN DE SEGURIDAD
  // ==========================================================================
  private async getAuthorizedProject(
    projectIdOrCode: string,
    callerUser: AuthenticatedUser
  ): Promise<ProjectEntity> {
    const project = await this.projectsRepo.findByIdOrCode(projectIdOrCode);
    if (!project) {
      throw new NotFoundException(`Proyecto '${projectIdOrCode}' no encontrado.`);
    }

    if (this.db.getDatabaseMode() === 'postgres' && !project.organization_id) {
      throw new ForbiddenException(
        `Acceso denegado: El proyecto '${project.code}' no tiene organización asignada (DA-02).`
      );
    }

    // 1. Validar pertenencia del usuario a la organización propietaria
    let member: any = null;
    if (project.organization_id) {
      member = await this.orgRepo.findMember(project.organization_id, callerUser.id);
      if (!member || member.status !== 'ACTIVE') {
        throw new ForbiddenException(
          `Acceso denegado (DA-06): El usuario '${callerUser.code}' no es miembro activo de la organización propietaria.`
        );
      }
    }

    // 2. Validar autorización específica sobre el proyecto (H03-R04 / H04A Precondición de Seguridad)
    let isAuthorizedForProject = false;

    // Roles institucionales globales de la organización (OWNER, ADMIN, AUDITOR, PU-08, PU-09)
    if (
      (member && ['OWNER', 'ADMIN', 'AUDITOR'].includes(member.role_in_org)) ||
      callerUser.activeRoleId === 'PU-08' ||
      callerUser.activeRoleId === 'PU-09'
    ) {
      isAuthorizedForProject = true;
    }

    // Creador o Gestor designado del proyecto
    if (project.created_by === callerUser.id || project.manager_id === callerUser.id) {
      isAuthorizedForProject = true;
    }

    // Integrante explícitamente asignado al proyecto en base de datos PostgreSQL
    // (H04A: Se valida asignación real persistida en BD; tener activeRoleId PU-02 no otorga acceso transversal)
    if (!isAuthorizedForProject) {
      const assignments = await this.projectsRepo.findUserProjectAssignments(callerUser.id);
      if (assignments.includes(project.id) || assignments.includes(project.code)) {
        isAuthorizedForProject = true;
      } else {
        const teamRoles = await this.planningRepo.findTeamRolesByProjectId(project.id);
        if (teamRoles.some((tr) => tr.user_id === callerUser.id && tr.status === 'ACTIVE')) {
          isAuthorizedForProject = true;
        }
      }
    }

    // En modo mock desacoplado, permitir asignaciones declaradas en sesión si no hay BD relacional
    if (!isAuthorizedForProject && this.db.getDatabaseMode() === 'mock') {
      if (
        callerUser.assignedProjectIds?.includes(project.id) ||
        callerUser.assignedProjectIds?.includes(project.code)
      ) {
        isAuthorizedForProject = true;
      }
    }

    if (!isAuthorizedForProject) {
      throw new ForbiddenException(
        `Acceso denegado: El usuario '${callerUser.code}' no está asignado al proyecto '${project.code}' ni cuenta con permisos de gestión.`
      );
    }

    return project;
  }

  private async assertAdminOrManager(
    project: ProjectEntity,
    callerUser: AuthenticatedUser
  ): Promise<void> {
    if (!project.organization_id) return;

    const member = await this.orgRepo.findMember(project.organization_id, callerUser.id);
    const isOrgAdmin = member && ['OWNER', 'ADMIN'].includes(member.role_in_org);

    // H04A Precondición de Seguridad: Un usuario con rol activo PU-02 NO es gestor automático
    // de todos los proyectos de su organización. Debe ser el creador, el manager_id designado,
    // o contar con una asignación activa específica como PU-02 en project_team_role para este proyecto.
    let isProjectManager =
      project.created_by === callerUser.id || project.manager_id === callerUser.id;

    if (!isProjectManager && callerUser.activeRoleId === 'PU-02') {
      const teamRoles = await this.planningRepo.findTeamRolesByProjectId(project.id);
      isProjectManager = teamRoles.some(
        (tr) =>
          tr.user_id === callerUser.id &&
          (tr.role_code === 'PU-02' || tr.role_id === 2) &&
          tr.status === 'ACTIVE'
      );
    }

    if (!isOrgAdmin && !isProjectManager) {
      throw new ForbiddenException(
        `Acceso denegado: Se requiere rol de Propietario/Administrador de la organización o Gestor asignado del proyecto (PU-02) para modificar la configuración.`
      );
    }
  }

  private async assertMethodologyConfigAuthorization(
    project: ProjectEntity,
    caller: AuthenticatedUser,
    versioned: boolean,
    initialized: boolean,
    client?: pg.PoolClient,
  ): Promise<void> {
    if (client) {
      const member = project.organization_id
        ? await this.orgRepo.findMember(project.organization_id, caller.id, client)
        : null;
      if (member?.status !== 'ACTIVE') {
        throw new ForbiddenException('Acceso denegado (DA-06): se requiere membresía activa.');
      }
    }
    const responsible = (project.manager_id || project.created_by) === caller.id;
    if (caller.activeRoleId === 'PU-09') {
      const live = await this.authRepo.findById(caller.id, client);
      if (live?.status === 'ACTIVE') {
        if (responsible && (initialized || live.can_create_projects)) return;
        if (!live.can_create_projects) {
          throw new ForbiddenException('Acceso denegado (MIMCP): no posee autorización formal vigente (can_create_projects = true requerido para inicializar).');
        }
      }
      throw new ForbiddenException('Acceso denegado (MIMCP): se requiere ser responsable del proyecto.');
    }
    // H03 conserva la gestión canónica asignada en el esquema previo a MIMCP.
    if (!versioned && caller.activeRoleId === 'PU-02') {
      if (responsible) return;
      const roles = await this.planningRepo.findTeamRolesByProjectId(project.id, client);
      if (roles.some((role) => role.user_id === caller.id && role.status === 'ACTIVE' &&
        (role.role_code === 'PU-02' || role.role_id === 2))) return;
    }
    throw new ForbiddenException(
      `Acceso denegado: El rol '${caller.activeRoleId}' no cuenta con permisos para inicializar ni configurar metodologías de proyecto.`
    );
  }

  private getAuthorizedMethodologyProject(id: string, caller: AuthenticatedUser): Promise<ProjectEntity> {
    if (caller.activeRoleId === 'PU-08') {
      throw new ForbiddenException('Acceso denegado: el perfil administrativo no opera metodologías de proyecto.');
    }
    return this.getAuthorizedProject(id, caller);
  }

  private async hasVersionedMethodology(client?: pg.PoolClient): Promise<boolean> {
    if (this.db.getDatabaseMode() !== 'postgres') return false;
    const sql = `SELECT to_regclass('traceflow.methodology_template') IS NOT NULL AS catalog,
                        to_regclass('traceflow.project_methodology_snapshot') IS NOT NULL AS snapshots`;
    const { rows: [schema] } = client ? await client.query(sql) : await this.db.query(sql);
    if (schema.catalog !== schema.snapshots) throw new Error('Esquema MIMCP incompleto.');
    return schema.snapshots;
  }

  private resolveMethodologyTemplate(dto: ConfigureMethodologyDto): MethodologyTemplateContract {
    if (dto.templateId == null && dto.templateCode == null && dto.methodologyType == null) {
      throw new BadRequestException('Debe especificar al menos uno de: methodologyType, templateId o templateCode.');
    }
    const byId = dto.templateId == null ? undefined : this.catalogService.getTemplateById(dto.templateId);
    const byCode = dto.templateCode == null ? undefined : this.catalogService.getTemplateByCode(dto.templateCode);
    const historical = dto.methodologyType == null
      ? undefined : this.catalogService.mapHistoricalMethodology(dto.methodologyType);
    const template = byId ?? byCode ?? historical;
    if (!template || byId === null || byCode === null || historical === null) {
      throw new NotFoundException('Plantilla metodológica no encontrada para los parámetros especificados.');
    }
    if ((byId && byCode && byId.id !== byCode.id) ||
      (historical && historical.id !== template.id && template.historicalMapping !== dto.methodologyType)) {
      throw new BadRequestException('Los selectores metodológicos identifican plantillas distintas.');
    }
    return template;
  }

  // ==========================================================================
  // H03.1 — GESTIÓN DE EQUIPOS Y ROLES DE PROYECTO (project_team_role)
  // ==========================================================================
  async assignTeamRole(
    projectIdOrCode: string,
    dto: AssignTeamRoleDto,
    callerUser: AuthenticatedUser,
    client?: pg.PoolClient | null
  ): Promise<ProjectTeamRoleEntity> {
    if (callerUser.activeRoleId === 'PU-08') {
      throw new ForbiddenException('Acceso denegado: el perfil administrativo PU-08 no opera proyectos.');
    }
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    await this.assertAdminOrManager(project, callerUser);

    if (client) {
      return this.executeAssignTeamRole(project, dto, callerUser, client);
    }

    return await this.db.transaction(async (trxClient) => {
      return this.executeAssignTeamRole(project, dto, callerUser, trxClient);
    });
  }

  private async executeAssignTeamRole(
    project: ProjectEntity,
    dto: AssignTeamRoleDto,
    callerUser: AuthenticatedUser,
    client?: pg.PoolClient | null
  ): Promise<ProjectTeamRoleEntity> {
    // 1. Resolver usuario objetivo y validar estado activo
    const targetUser = await this.authRepo.findById(dto.userId);
    if (!targetUser) {
      throw new NotFoundException(`Usuario '${dto.userId}' no registrado en el sistema.`);
    }
    if (targetUser.status !== 'ACTIVE') {
      throw new BadRequestException(
        `El usuario '${targetUser.code}' (${targetUser.username}) no se encuentra activo en el sistema (estado: ${targetUser.status}).`
      );
    }

    // 2. Validar membresía activa en la organización propietaria del proyecto (DA-06)
    if (project.organization_id) {
      const targetMember = await this.orgRepo.findMember(project.organization_id, targetUser.id);
      if (!targetMember || targetMember.status !== 'ACTIVE') {
        throw new ForbiddenException(
          `Violación de segregación institucional (DA-06): El usuario '${targetUser.code}' no es miembro activo de la organización propietaria del proyecto.`
        );
      }
    }

    // 3. Resolver rol funcional canónico (PU-01 a PU-07)
    const role = await this.planningRepo.resolveRole(dto.roleIdOrCode);
    if (!role) {
      throw new BadRequestException(
        `Rol '${dto.roleIdOrCode}' inválido. Debe corresponder a uno de los 7 roles canónicos (PU-01 a PU-07).`
      );
    }
    if (role.code === 'PU-08') {
      throw new ForbiddenException('Violación SoD: no está permitido asignar el rol PU-08 a un equipo de proyecto.');
    }

    // 4. Comprobar que no exista asignación activa duplicada ni conflicto SoD
    const existing = await this.planningRepo.findTeamRole(project.id, targetUser.id, role.id, client);
    if (existing && existing.status === 'ACTIVE') {
      throw new ConflictException(
        `El usuario '${targetUser.code}' ya tiene asignado el rol '${role.code}' (${role.name}) en el proyecto.`
      );
    }
    const existingProjectRoles = await this.planningRepo.findTeamRolesByProjectId(project.id, client ?? undefined);
    const activeRolesForUser = existingProjectRoles
      .filter((item) => item.user_id === targetUser.id && item.status === 'ACTIVE')
      .map((item) => item.role_code as CanonicalRoleId)
      .filter(Boolean);
    validateSodRoleCombination([...activeRolesForUser, role.code as CanonicalRoleId], targetUser.code);

    // 5. Persistencia atómica con compatibilidad en user_project_assignment y auditoría SHA-256
    let teamRole: ProjectTeamRoleEntity;
    if (existing) {
      teamRole = (await this.planningRepo.updateTeamRole(
        existing.id,
        {
          status: 'ACTIVE',
          functional_title: dto.functionalTitle,
          is_lead: dto.isLead,
        },
        client
      ))!;
    } else {
      teamRole = await this.planningRepo.addTeamRole(
        {
          projectId: project.id,
          userId: targetUser.id,
          roleId: role.id,
          functionalTitle: dto.functionalTitle,
          isLead: dto.isLead,
          assignedBy: callerUser.id,
        },
        client
      );
    }

    // Compatibilidad garantizada con user_project_assignment
    await this.projectsRepo.assignUserToProject(targetUser.id, project.id, callerUser.id, client);

    // Con persistencia versionada B4.3, solo la confirmación válida del Paso 2 marca team_completed.
    if (!(await this.planningRepo.hasTeamRevisions(client ?? undefined))) {
      await this.planningRepo.saveSetup(
        project.id,
        {
          team_completed: true,
          last_saved_by: callerUser.id,
        },
        client
      );
    }

    // Auditoría inmutable SHA-256
    await this.auditService.logEvent(
      {
        eventCode: 'PROJECT_TEAM_ROLE_ASSIGNED',
        actorUserId: callerUser.id,
        actorRole: callerUser.activeRoleId,
        operation: 'ASSIGN_TEAM_ROLE',
        entityName: 'project_team_role',
        entityId: teamRole.id,
        projectId: project.id,
        resultStatus: 'SUCCESS',
        payloadDiff: {
          projectId: project.id,
          projectCode: project.code,
          userId: targetUser.id,
          userCode: targetUser.code,
          roleId: role.id,
          roleCode: role.code,
          functionalTitle: dto.functionalTitle,
          isLead: dto.isLead ?? false,
        },
      },
      client
    );

    return {
      ...teamRole,
      role_code: role.code,
      role_name: role.name,
      user_code: targetUser.code,
      user_full_name: targetUser.full_name,
      user_email: targetUser.email,
    };
  }

  async getTeamRoles(
    projectIdOrCode: string,
    callerUser: AuthenticatedUser
  ): Promise<ProjectTeamRoleEntity[]> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    return this.planningRepo.findTeamRolesByProjectId(project.id);
  }

  async updateTeamRoleStatus(
    projectIdOrCode: string,
    roleAssignmentId: string,
    status: 'ACTIVE' | 'INACTIVE',
    callerUser: AuthenticatedUser
  ): Promise<ProjectTeamRoleEntity> {
    if (callerUser.activeRoleId === 'PU-08') {
      throw new ForbiddenException('Acceso denegado: el perfil administrativo PU-08 no opera proyectos.');
    }
    if (!['ACTIVE', 'INACTIVE'].includes(status)) {
      throw new BadRequestException(
        `Estado '${status}' inválido para asignación de rol. Debe ser 'ACTIVE' o 'INACTIVE'.`
      );
    }

    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    await this.assertAdminOrManager(project, callerUser);

    return await this.db.transaction(async (client) => {
      const assignment = await this.planningRepo.findTeamRoleById(roleAssignmentId, client);
      if (!assignment) {
        throw new NotFoundException(`Asignación de rol '${roleAssignmentId}' no encontrada.`);
      }

      if (assignment.project_id !== project.id) {
        throw new ForbiddenException(
          `Violación de aislamiento por proyecto: La asignación '${roleAssignmentId}' no pertenece al proyecto '${project.code}'.`
        );
      }

      if (status === 'ACTIVE' && assignment.role_code) {
        const currentRoles = await this.planningRepo.findTeamRolesByProjectId(project.id, client ?? undefined);
        const activeUserRoles = currentRoles
          .filter((item) => item.user_id === assignment.user_id && item.status === 'ACTIVE' && item.id !== assignment.id)
          .map((item) => item.role_code as CanonicalRoleId)
          .filter(Boolean);
        validateSodRoleCombination(
          [...activeUserRoles, assignment.role_code as CanonicalRoleId],
          assignment.user_code ?? assignment.user_id,
        );
      }

      const updated = await this.planningRepo.updateTeamRole(roleAssignmentId, { status }, client);
      if (!updated) {
        throw new NotFoundException(`Asignación de rol '${roleAssignmentId}' no encontrada al actualizar.`);
      }

      if (status === 'INACTIVE' && client && await this.planningRepo.hasTeamRevisions(client)) {
        const revisions = await this.planningRepo.findTeamRevisions(project.id, false, client);
        if (revisions.confirmed?.config.assignments.some(
          (item) => item.userId === assignment.user_id && item.roleCodes.includes(assignment.role_code as CanonicalRoleId),
        )) {
          await this.planningRepo.invalidateTeamProgress(project.id, client);
        }
      }
      if (status === 'INACTIVE' && client && await this.planningRepo.hasDeliverablesRevisions(client)) {
        const delivRevs = await this.planningRepo.findDeliverablesRevisions(project.id, false, client);
        if (delivRevs.confirmed?.config.items.some(
          (item) => item.accountableUserId === assignment.user_id || item.responsibleUserId === assignment.user_id,
        )) {
          await this.planningRepo.invalidateDeliverablesProgress(project.id, client);
        }
      }

      await this.auditService.logEvent(
        {
          eventCode: 'TEAM_ROLE_STATUS_UPDATED',
          actorUserId: callerUser.id,
          actorRole: callerUser.activeRoleId,
          operation: 'UPDATE_TEAM_ROLE_STATUS',
          entityName: 'project_team_role',
          entityId: updated.id,
          projectId: project.id,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            roleAssignmentId: updated.id,
            previousStatus: assignment.status,
            newStatus: status,
          },
        },
        client
      );

      return updated;
    });
  }

  private async loadTeamConfigurationState(params: {
    project: ProjectEntity;
    snapshotId: string | null;
    planningRevisionId: string | null;
    accounts: ProjectDirectoryAccount[];
    team: ProjectTeamRoleEntity[];
    includeDraft: boolean;
    client?: pg.PoolClient;
  }): Promise<TeamConfigurationState | null> {
    const { project, snapshotId, planningRevisionId, accounts, team, includeDraft, client } = params;
    if (!(await this.planningRepo.hasTeamRevisions(client))) return null;
    const revisions = await this.planningRepo.findTeamRevisions(project.id, includeDraft, client);
    const revalidation = evaluateTeamRevalidation({
      confirmed: revisions.confirmed,
      currentSnapshotId: snapshotId,
      currentPlanningRevisionId: planningRevisionId,
      accounts,
      teamRoles: team,
    });
    return {
      snapshotId,
      planningRevisionId,
      draft: revisions.draft,
      confirmed: revisions.confirmed,
      revalidation,
    };
  }

  private async loadDeliverablesConfigurationState(params: {
    project: ProjectEntity;
    snapshot: ProjectMethodologySnapshotEntity | null;
    planning: PlanningState | null;
    teamConfig: TeamConfigurationState | null;
    accounts: ProjectDirectoryAccount[];
    teamRoles: ProjectTeamRoleEntity[];
    officialEcs: Record<string, unknown>[];
    includeDraft: boolean;
    client?: pg.PoolClient;
  }): Promise<DeliverablesConfigurationState | null> {
    const {
      project, snapshot, planning, teamConfig, accounts, teamRoles, officialEcs, includeDraft, client,
    } = params;
    if (!(await this.planningRepo.hasDeliverablesRevisions(client))) return null;
    const revisions = await this.planningRepo.findDeliverablesRevisions(project.id, includeDraft, client);
    const currentPlanningRevisionId = planning?.confirmed?.id ?? planning?.draft?.id ?? null;
    const activeTeamRev = teamConfig?.confirmed ?? teamConfig?.draft ?? null;
    const currentTeamRevisionId = activeTeamRev?.id ?? null;
    const revalidation = evaluateDeliverablesRevalidation({
      confirmed: revisions.confirmed,
      currentSnapshot: snapshot,
      currentPlanningRevisionId,
      currentTeamRevisionId,
      accounts,
      teamRoles,
      activeTeamRev,
      officialEcs,
      managerId: project.manager_id || project.created_by || null,
    });
    return {
      snapshotId: snapshot?.id ?? null,
      planningRevisionId: currentPlanningRevisionId,
      teamRevisionId: currentTeamRevisionId,
      draft: revisions.draft,
      confirmed: revisions.confirmed,
      revalidation,
    };
  }

  async withScmEligibilityContext<T>(
    id: string,
    caller: AuthenticatedUser,
    check: (context: {
      client: pg.PoolClient; project: ProjectEntity; organizationId: string; accounts: ProjectDirectoryAccount[];
    }) => Promise<T>,
  ): Promise<T> {
    if (caller.activeRoleId !== 'PU-09') {
      throw new ForbiddenException('La validación de elegibilidad SCM requiere el perfil activo PU-09.');
    }
    return this.db.transaction(async (client) => {
      if (!client) {
        throw new PreconditionFailedException('La validación de elegibilidad SCM requiere PostgreSQL.');
      }
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const project = await this.projectsRepo.findByIdOrCode(id, client);
      if (!project) throw new NotFoundException(`Proyecto '${id}' no encontrado.`);
      if (!project.organization_id || project.manager_id !== caller.id) {
        throw new ForbiddenException('La validación de elegibilidad SCM corresponde al jefe del proyecto.');
      }
      const accounts = await this.usersRepo.findProjectDirectoryAccounts(project.organization_id, project.id, client);
      const manager = accounts.find(account => account.id === caller.id);
      if (!manager?.accountActive || !manager.membershipActive || !manager.profiles.includes('PU-09') ||
          manager.profiles.includes('PU-08')) {
        throw new ForbiddenException('Se requiere cuenta, membresía DA-06 y perfil PU-09 vigentes.');
      }
      return check({ client, project, organizationId: project.organization_id, accounts });
    });
  }

  private async loadScmPlanning(project: ProjectEntity, client: pg.PoolClient) {
    const methodology = await this.planningRepo.findMethodologyByProjectId(project.id, client);
    const current = methodology?.current_snapshot_id
      ? await this.persistenceRepo.getCurrentSnapshot(project.id, client) : null;
    const snapshot = current?.id === methodology?.current_snapshot_id ? current : null;
    const planning = snapshot && await this.planningRepo.hasPlanningRevisions(client)
      ? await this.planningRepo.findPlanning(snapshot.id, false, client) : null;
    return { snapshot, planning };
  }

  async inspectScmSetupState(
    project: ProjectEntity,
    accounts: ProjectDirectoryAccount[],
    client: pg.PoolClient,
  ) {
    const [{ snapshot, planning }, setup, team] = await Promise.all([
      this.loadScmPlanning(project, client),
      this.planningRepo.findSetupByProjectId(project.id, client),
      this.planningRepo.findTeamRolesByProjectId(project.id, client),
    ]);
    const teamConfig = snapshot && await this.planningRepo.hasTeamRevisions(client)
      ? await this.loadTeamConfigurationState({
          project,
          snapshotId: snapshot.id,
          planningRevisionId: planning?.confirmed?.id ?? planning?.draft?.id ?? null,
          accounts,
          team,
          includeDraft: false,
          client,
        })
      : null;
    const officialEcs = await this.projectsRepo.findEcsByProjectId(project.id, client);
    const deliverables = snapshot && await this.planningRepo.hasDeliverablesRevisions(client)
      ? await this.loadDeliverablesConfigurationState({
          project,
          snapshot,
          planning,
          teamConfig,
          accounts,
          teamRoles: team,
          officialEcs,
          includeDraft: false,
          client,
        })
      : null;
    return { snapshot, planning, setup, teamConfig, deliverables };
  }

  private validateScmDeliverableRaci(confirmed: DeliverablesRevision, confirmedMembers: ReadonlySet<string>): number {
    const required = confirmed.config.items.filter(item =>
      item.isMandatory || item.requirement === 'MANDATORY_GATE' || item.requirement === 'MANDATORY_BASELINE');
    const missingRaci = required.filter(item =>
      !confirmedMembers.has(item.responsibleUserId) || !confirmedMembers.has(item.accountableUserId));
    if (missingRaci.length > 0) {
      throw new PreconditionFailedException({ code: 'TEAM_RACI_INCOMPLETE', deliverables: missingRaci.map(item => item.code) });
    }
    return required.length;
  }

  async validateScmTeamEligibility(id: string, caller: AuthenticatedUser) {
    return this.withScmEligibilityContext(id, caller, (context) =>
      this.validateScmTeamEligibilityInContext({ ...context, caller }));
  }

  async validateScmTeamEligibilityInContext(context: {
    client: pg.PoolClient;
    project: ProjectEntity;
    organizationId: string;
    accounts: ProjectDirectoryAccount[];
    caller: AuthenticatedUser;
  }) {
    const { client, project, organizationId, accounts, caller } = context;
    const invitations = await this.usersRepo.findPendingProjectInvitations(organizationId, project.id, client);
    if (invitations.length > 0) {
      throw new PreconditionFailedException({ code: 'TEAM_PENDING_INVITATIONS', count: invitations.length });
    }
    const { snapshot, planning } = await this.loadScmPlanning(project, client);
    if (!snapshot || !planning?.confirmed) {
      throw new PreconditionFailedException({ code: 'TEAM_METHODOLOGY_OR_PLANNING_UNCONFIRMED' });
    }
    const team = await this.planningRepo.findTeamRolesByProjectId(project.id, client);
    const teamConfig = await this.loadTeamConfigurationState({
      project, snapshotId: snapshot.id, planningRevisionId: planning.confirmed.id,
      accounts, team, includeDraft: false, client,
    });
    const confirmedTeam = teamConfig?.confirmed;
    if (!confirmedTeam) {
      throw new PreconditionFailedException({ code: 'TEAM_UNCONFIRMED' });
    }
    if (teamConfig.revalidation.required) {
      throw new PreconditionFailedException({ code: 'TEAM_REVALIDATION_REQUIRED', reasons: teamConfig.revalidation.reasons });
    }
    const assignments = confirmedTeam.config.assignments;
    const confirmedMembers = new Set([caller.id, ...assignments.map(member => member.userId)]);
    let missingResponsibilities: string[];
    try {
      if (accounts.some(account => confirmedMembers.has(account.id) && account.profiles.includes('PU-08'))) {
        throw new ForbiddenException('Violación SoD: PU-08 no puede integrar el equipo SCM.');
      }
      const { config } = validateAndNormalizeTeamConfig({
        snapshot, planning, managerId: caller.id, accounts, assignments, invitations: [],
      });
      missingResponsibilities = config.coverage.pendingMandatoryResponsibilities;
      const rolesByUser = new Map<string, string[]>();
      for (const role of team) {
        if (role.status !== 'ACTIVE' || !role.role_code) continue;
        const roles = rolesByUser.get(role.user_id) ?? [];
        roles.push(role.role_code);
        rolesByUser.set(role.user_id, roles);
      }
      for (const roles of rolesByUser.values()) validateSodRoleCombination(roles, 'Equipo activo');
    } catch (error) {
      if (!(error instanceof BadRequestException || error instanceof ForbiddenException)) throw error;
      throw new PreconditionFailedException({ code: 'TEAM_INVALID', reasons: [error.message] });
    }
    if (missingResponsibilities.length > 0) {
      throw new PreconditionFailedException({ code: 'TEAM_RESPONSIBILITIES_MISSING', reasons: missingResponsibilities });
    }
    const deliverables = await this.loadDeliverablesConfigurationState({
      project, snapshot, planning, teamConfig, accounts, teamRoles: team,
      officialEcs: await this.projectsRepo.findEcsByProjectId(project.id, client), includeDraft: false, client,
    });
    if (!deliverables?.confirmed) {
      throw new PreconditionFailedException({ code: 'TEAM_DELIVERABLES_UNCONFIRMED' });
    }
    if (deliverables.revalidation.required) {
      throw new PreconditionFailedException({
        code: 'TEAM_DELIVERABLES_REVALIDATION_REQUIRED', reasons: deliverables.revalidation.reasons,
      });
    }
    return {
      eligible: true, projectId: project.id, teamRevisionId: confirmedTeam.id, snapshotId: snapshot.id,
      planningRevisionId: planning.confirmed.id, deliverablesRevisionId: deliverables.confirmed.id,
      requiredDeliverables: this.validateScmDeliverableRaci(deliverables.confirmed, confirmedMembers),
    };
  }

  async validateScmMethodologyEligibility(id: string, caller: AuthenticatedUser) {
    return this.withScmEligibilityContext(id, caller, (context) =>
      this.validateScmMethodologyEligibilityInContext({ ...context, caller }));
  }

  async validateScmMethodologyEligibilityInContext(context: {
    client: pg.PoolClient;
    project: ProjectEntity;
    accounts: ProjectDirectoryAccount[];
    caller: AuthenticatedUser;
  }) {
    const { client, project, accounts, caller } = context;
    const { snapshot, planning } = await this.loadScmPlanning(project, client);
    if (!snapshot) {
      throw new PreconditionFailedException({ code: 'METHODOLOGY_UNCONFIRMED' });
    }
    if (!planning?.confirmed) {
      throw new PreconditionFailedException({ code: 'PLANNING_UNCONFIRMED' });
    }
    try {
      const { hash } = validatePlanning(snapshot, planning.confirmed.activities);
      if (hash !== planning.confirmed.contentHash) {
        throw new BadRequestException('La planificación confirmada debe coincidir con el cronograma vigente.');
      }
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      throw new PreconditionFailedException({ code: 'PLANNING_INCONSISTENT', reasons: [error.message] });
    }
    const team = await this.planningRepo.findTeamRolesByProjectId(project.id, client);
    const teamConfig = await this.loadTeamConfigurationState({
      project, snapshotId: snapshot.id, planningRevisionId: planning.confirmed.id,
      accounts, team, includeDraft: false, client,
    });
    const confirmedTeam = teamConfig?.confirmed;
    if (!confirmedTeam) {
      throw new PreconditionFailedException({ code: 'TEAM_UNCONFIRMED' });
    }
    if (teamConfig.revalidation.required) {
      throw new PreconditionFailedException({ code: 'TEAM_REVALIDATION_REQUIRED', reasons: teamConfig.revalidation.reasons });
    }
    const officialEcs = await this.projectsRepo.findEcsByProjectId(project.id, client);
    const deliverables = await this.loadDeliverablesConfigurationState({
      project, snapshot, planning, teamConfig, accounts, teamRoles: team, officialEcs, includeDraft: false, client,
    });
    const confirmed = deliverables?.confirmed;
    if (!confirmed) {
      throw new PreconditionFailedException({ code: 'DELIVERABLES_UNCONFIRMED' });
    }
    if (deliverables.revalidation.required) {
      throw new PreconditionFailedException({
        code: 'DELIVERABLES_REVALIDATION_REQUIRED', reasons: deliverables.revalidation.reasons,
      });
    }
    const officialPhases = await this.planningRepo.findPhasesByProjectId(project.id, client);
    const officialMilestones = await this.planningRepo.findMilestonesByProjectId(project.id, client);
    const officialDeliverables = await this.planningRepo.findDeliverablesByProjectId(project.id, client);
    try {
      const { config, hash } = validateAndNormalizeDeliverablesConfig({
        project, snapshot, planning, teamConfig, teamRoles: team, accounts,
        officialPhases, officialMilestones, officialDeliverables, officialEcs, items: confirmed.config.items,
      });
      assertRequiredBaselineDeliverables(snapshot, config.items);
      if (hash !== confirmed.contentHash) {
        throw new BadRequestException('La configuración confirmada de entregables debe revalidar sus referencias vigentes.');
      }
    } catch (error) {
      if (!(error instanceof BadRequestException || error instanceof ForbiddenException || error instanceof NotFoundException)) throw error;
      throw new PreconditionFailedException({ code: 'DELIVERABLES_INCONSISTENT', reasons: [error.message] });
    }
    const confirmedMembers = new Set([caller.id, ...confirmedTeam.config.assignments.map(member => member.userId)]);
    return {
      eligible: true, projectId: project.id, snapshotId: snapshot.id, planningRevisionId: planning.confirmed.id,
      teamRevisionId: confirmedTeam.id, deliverablesRevisionId: confirmed.id,
      requiredDeliverables: this.validateScmDeliverableRaci(confirmed, confirmedMembers),
    };
  }

  async getTeamDirectory(id: string, caller: AuthenticatedUser) {
    const project = await this.getAuthorizedMethodologyProject(id, caller);
    if (!project.organization_id) throw new ForbiddenException('El proyecto requiere una organización propietaria.');
    const methodology = await this.planningRepo.findMethodologyByProjectId(project.id);
    await this.assertMethodologyConfigAuthorization(project, caller, true, Boolean(methodology));
    if (this.db.getDatabaseMode() !== 'postgres') {
      throw new ConflictException('El directorio necesita la API conectada a PostgreSQL.');
    }
    const [accounts, team, invitations, snapshot, setup, hasPlanning] = await Promise.all([
      this.usersRepo.findProjectDirectoryAccounts(project.organization_id, project.id),
      this.planningRepo.findTeamRolesByProjectId(project.id),
      this.usersRepo.findPendingProjectInvitations(project.organization_id, project.id),
      methodology?.current_snapshot_id ? this.persistenceRepo.getCurrentSnapshot(project.id) : null,
      this.planningRepo.findSetupByProjectId(project.id),
      this.planningRepo.hasPlanningRevisions(),
    ]);
    const planning = snapshot && hasPlanning ? await this.planningRepo.findPlanning(snapshot.id, false) : null;
    const planningRevisionId = planning?.confirmed?.id ?? planning?.draft?.id ?? null;
    const teamConfig = await this.loadTeamConfigurationState({
      project,
      snapshotId: snapshot?.id ?? null,
      planningRevisionId,
      accounts,
      team,
      includeDraft: true,
    });
    const teamCompleted = teamConfig
      ? Boolean(teamConfig.confirmed) && !teamConfig.revalidation.required
      : Boolean(setup?.team_completed);
    const activeRoles = new Map<string, { profile?: string; title: string | null }[]>();
    for (const assignment of team) {
      if (assignment.status !== 'ACTIVE') continue;
      const roles = activeRoles.get(assignment.user_id) ?? [];
      roles.push({ profile: assignment.role_code, title: assignment.functional_title ?? null });
      activeRoles.set(assignment.user_id, roles);
    }
    const operational = new Set<string>(CANONICAL_APP_ROLES.map(role => role.code));
    const people = accounts.map(account => ({ ...account, competencies: null, roles: activeRoles.get(account.id) ?? [] }));
    const members = people.filter(person => person.projectAssigned || person.roles.length > 0);
    const candidates = people.filter(person => person.accountActive && person.membershipActive
      && !person.projectAssigned && !person.roles.length && person.profiles.some(code => operational.has(code)));
    const responsibilities = (snapshot?.rolesSnapshot ?? []).map(row => {
      const role = row as unknown as MethodologicalRoleSpec;
      return {
        id: role.roleIdentifier, name: role.roleName, description: role.description,
        profile: role.suggestedScmProfile, isMandatory: role.isMandatory,
        canBeShared: role.canBeShared, raciDefault: role.raciDefault,
      };
    });
    const deliverables = (snapshot?.deliverablesSnapshot ?? []).map(item => ({
      code: item.deliverableCode, name: item.deliverableName, phaseCode: item.phaseCode,
      responsibleRole: item.responsibleRole, raci: item.raci,
    }));
    const rawActivities = snapshot ? (planning?.confirmed?.activities ?? planning?.draft?.activities
      ?? originalActivities(buildSchedule({
        parameters: snapshot.parameters, phases: snapshot.phasesSnapshot,
        cycles: snapshot.cyclesSnapshot ?? undefined, wbs: snapshot.wbsSnapshot,
      }))) : [];
    const activities = rawActivities.map(item => ({
      code: item.code, name: item.name, phaseCode: item.phaseCode, deliverableCode: item.deliverableCode ?? null,
    }));
    return {
      project: {
        id: project.id, code: project.code, name: project.name,
        managerId: project.manager_id || project.created_by || null,
      },
      completedSteps: [
        1,
        ...(teamCompleted ? [2] : []),
        ...(setup?.methodology_completed ? [3] : []),
        ...(setup?.validation_completed ? [4] : []),
        ...(setup?.github_completed ? [5] : []),
        ...((project.status || '').trim().toUpperCase() === 'ACTIVO' &&
          setup?.wizard_completed &&
          setup?.draft_payload?.da04?.da04Confirmed === true
          ? [6]
          : []),
      ],
      methodology: snapshot ? {
        snapshotId: snapshot.id, code: snapshot.methodologyCode, version: snapshot.snapshotVersion,
      } : null,
      members, candidates, invitations, responsibilities, deliverables, activities, teamConfig,
    };
  }

  // ==========================================================================
  // H03.2 — CONFIGURACIÓN DE METODOLOGÍA (project_methodology y snapshots MIMCP)
  // ==========================================================================
  async previewMethodology(
    projectIdOrCode: string,
    dto: PreviewMethodologyDto,
    callerUser: AuthenticatedUser
  ): Promise<GeneratedProjectPlan> {
    const project = await this.getAuthorizedMethodologyProject(projectIdOrCode, callerUser);
    const versioned = await this.hasVersionedMethodology();
    const existing = await this.planningRepo.findMethodologyByProjectId(project.id);
    await this.assertMethodologyConfigAuthorization(project, callerUser, versioned, Boolean(existing));
    const template = this.resolveMethodologyTemplate(dto);
    if (versioned) await this.persistenceRepo.assertActiveTemplate(template.id);

    const sprintWeeks =
      dto.sprintDurationWeeks ??
      dto.iterationDurationWeeks ??
      template.defaultParameters.sprintDurationWeeks ??
      2;
    const startDate = dto.startDate || (project as any).start_date || '2026-08-01';

    const planParams: GeneratePlanInputParams = {
      projectCode: project.code,
      projectName: project.name,
      templateId: template.id,
      templateCode: template.code,
      startDate,
      totalDurationDays: dto.totalDurationDays,
      sprintDurationWeeks: sprintWeeks,
      totalCyclesEstimated: dto.totalCyclesEstimated,
      wipLimitPerDeveloper: dto.wipLimitPerDeveloper,
      estimatedTeamSize: dto.estimatedTeamSize,
      customParameters: dto.customParameters || dto.configurationParams,
    };

    // Previsualización pura determinista: 0 escrituras en base de datos
    return this.planGenerator.generatePlan(planParams);
  }

  async configureMethodology(
    projectIdOrCode: string,
    dto: ConfigureMethodologyDto,
    callerUser: AuthenticatedUser,
  ) {
    const project = await this.getAuthorizedMethodologyProject(projectIdOrCode, callerUser);
    return this.db.transaction((client) => this.applyMethodology(project, dto, callerUser, client));
  }

  async confirmMethodologySnapshot(
    projectIdOrCode: string, dto: SaveStep3MethodologyDto, caller: AuthenticatedUser,
  ) {
    const project = await this.getAuthorizedMethodologyProject(projectIdOrCode, caller);
    const input = dto.methodology;
    if (!dto.confirmation || !input?.templateId || !input.startDate) {
      throw new BadRequestException('Se requieren la plantilla, la fecha de inicio y la vista previa.');
    }
    if (dto.phases?.length || dto.milestones?.length || dto.deliverables?.length) {
      throw new BadRequestException('La confirmación metodológica recibe únicamente los parámetros de la vista previa.');
    }
    const methodology = await this.db.transaction((client) =>
      this.applyMethodology(project, input, caller, client, dto.confirmation));
    return { methodology };
  }

  private async lockMethodologyProject(project: ProjectEntity, client: pg.PoolClient | null) {
    if (!client) return project;
    const { rows: [locked] } = await client.query<Pick<ProjectEntity, 'manager_id' | 'created_by' | 'organization_id'>>(
      'SELECT manager_id, created_by, organization_id FROM traceflow.project WHERE id = $1 FOR UPDATE', [project.id],
    );
    if (!locked) throw new NotFoundException('Proyecto no encontrado.');
    return { ...project, ...locked };
  }

  private async applyMethodology(
    project: ProjectEntity,
    dto: ConfigureMethodologyDto,
    caller: AuthenticatedUser,
    client: pg.PoolClient | null,
    confirmation?: ConfirmMethodologySnapshotDto,
  ) {
    project = await this.lockMethodologyProject(project, client);
    const versioned = await this.hasVersionedMethodology(client ?? undefined);
    const existing = await this.planningRepo.findMethodologyByProjectId(project.id, client ?? undefined);
    await this.assertMethodologyConfigAuthorization(project, caller, versioned || Boolean(confirmation), Boolean(existing), client ?? undefined);
    if (confirmation && (!versioned || !client)) {
      throw new ConflictException('La confirmación requiere persistencia versionada MIMCP.');
    }
    const template = this.resolveMethodologyTemplate(dto);
    const sprintWeeks = dto.sprintDurationWeeks ?? dto.iterationDurationWeeks ??
      template.defaultParameters.sprintDurationWeeks ?? 2;
    const plan = this.planGenerator.generatePlan({
      projectCode: project.code,
      projectName: project.name,
      templateId: template.id,
      templateCode: template.code,
      startDate: dto.startDate || (project as ProjectEntity & { start_date?: string }).start_date || '2026-08-01',
      totalDurationDays: dto.totalDurationDays,
      sprintDurationWeeks: sprintWeeks,
      totalCyclesEstimated: dto.totalCyclesEstimated,
      wipLimitPerDeveloper: dto.wipLimitPerDeveloper,
      estimatedTeamSize: dto.estimatedTeamSize,
      customParameters: dto.customParameters || dto.configurationParams,
    });
    if (confirmation && plan.metadata.deterministicHash !== confirmation.previewHash) {
      throw new ConflictException('La vista previa cambió. Genera una nueva antes de confirmar.');
    }
    const configurationParams = dto.configurationParams || dto.customParameters;
    const result = versioned && client
      ? await this.persistenceRepo.saveProjectPlanSnapshotInTransaction({
          projectId: project.id,
          plan,
          actorUserId: caller.id,
          actorRole: caller.activeRoleId,
          baseSnapshotVersion: confirmation?.baseSnapshotVersion,
        }, client)
      : { snapshot: undefined, wasIdempotent: false };

    let methodology: ProjectMethodologyEntity | null;
    if (versioned && client) {
      const legacyFields = [dto.activePhaseCode ?? null, dto.iterationDurationWeeks ?? null,
        configurationParams ? JSON.stringify(configurationParams) : null, project.id];
      if (!result.wasIdempotent && legacyFields.slice(0, 3).some((value) => value !== null)) {
        await client.query(
          `UPDATE traceflow.project_methodology
           SET active_phase_code = COALESCE($1, active_phase_code),
               iteration_duration_weeks = COALESCE($2, iteration_duration_weeks),
               configuration_params = configuration_params || COALESCE($3::jsonb, '{}'::jsonb),
               updated_at = NOW()
           WHERE project_id = $4 AND
             (($1::varchar IS NOT NULL AND active_phase_code IS DISTINCT FROM $1) OR
              ($2::int IS NOT NULL AND iteration_duration_weeks IS DISTINCT FROM $2) OR
              ($3::jsonb IS NOT NULL AND configuration_params IS DISTINCT FROM configuration_params || $3::jsonb))`,
          legacyFields,
        );
      }
      methodology = await this.planningRepo.findMethodologyByProjectId(project.id, client);
    } else {
      if (versioned || (client && (dto.templateId || dto.templateCode))) {
        throw new ConflictException('La configuración versionada requiere el esquema MIMCP.');
      }
      methodology = await this.planningRepo.saveMethodology({
        projectId: project.id,
        methodologyType: dto.methodologyType || template.historicalMapping,
        iterationDurationWeeks: dto.iterationDurationWeeks ?? sprintWeeks,
        activePhaseCode: dto.activePhaseCode,
        configurationParams,
      }, client);
    }
    if (!methodology) throw new Error('No se encontró la metodología asociada al snapshot.');
    if (!result.wasIdempotent) {
      if (versioned && client && await this.planningRepo.hasPlanningRevisions(client)) {
        await this.planningRepo.invalidatePlanningProgress(project.id, client);
      } else if (!confirmation) {
        await this.planningRepo.saveSetup(project.id, {
          methodology_completed: true,
          last_saved_by: caller.id,
        }, client);
      }
      if (versioned && client && await this.planningRepo.hasTeamRevisions(client)) {
        const teamRevs = await this.planningRepo.findTeamRevisions(project.id, false, client);
        if (teamRevs.confirmed && teamRevs.confirmed.snapshotId !== (methodology.current_snapshot_id ?? null)) {
          await this.planningRepo.invalidateTeamProgress(project.id, client);
        }
      }
      if (versioned && client && await this.planningRepo.hasDeliverablesRevisions(client)) {
        const delivRevs = await this.planningRepo.findDeliverablesRevisions(project.id, false, client);
        if (delivRevs.confirmed && delivRevs.confirmed.snapshotId !== (methodology.current_snapshot_id ?? null)) {
          await this.planningRepo.invalidateDeliverablesProgress(project.id, client);
        }
      }
      if (versioned && client) {
        await this.planningRepo.invalidateGitHubProgressIfNeeded(
          project.id,
          methodology.current_snapshot_id ?? null,
          null,
          client,
        );
      }
      await this.auditService.logEvent({
        eventCode: 'PROJECT_METHODOLOGY_CONFIGURED',
        actorUserId: caller.id,
        actorRole: caller.activeRoleId,
        operation: 'CONFIGURE_METHODOLOGY',
        entityName: 'project_methodology',
        entityId: result.snapshot?.id ?? methodology.id,
        projectId: project.id,
        resultStatus: 'SUCCESS',
        payloadDiff: {
          methodologyType: methodology.methodology_type,
          iterationDurationWeeks: sprintWeeks,
          activePhaseCode: dto.activePhaseCode || null,
        },
      }, client);
    }
    return { ...methodology, ...result };
  }

  async getMethodology(
    projectIdOrCode: string,
    callerUser: AuthenticatedUser
  ): Promise<ProjectMethodologyEntity | null> {
    const project = await this.getAuthorizedMethodologyProject(projectIdOrCode, callerUser);
    const methodology = await this.planningRepo.findMethodologyByProjectId(project.id);
    if (!methodology) return null;

    if (this.db.getDatabaseMode() === 'postgres') {
      try {
        const snapshot = await this.persistenceRepo.getCurrentSnapshot(project.id);
        if (snapshot) {
          return Object.assign(methodology, { snapshot });
        }
      } catch (err: any) {
        if (err?.code !== '42P01') throw err;
      }
    }
    return methodology;
  }

  async getMethodologyWithSnapshot(
    projectIdOrCode: string,
    callerUser: AuthenticatedUser
  ): Promise<any> {
    const project = await this.getAuthorizedMethodologyProject(projectIdOrCode, callerUser);
    const methodology = await this.planningRepo.findMethodologyByProjectId(project.id);

    let snapshot: any = null;
    if (this.db.getDatabaseMode() === 'postgres') {
      try {
        snapshot = await this.persistenceRepo.getCurrentSnapshot(project.id);
      } catch (err: any) {
        if (err?.code !== '42P01') throw err;
      }
    }

    if (!methodology && !snapshot) return null;

    return Object.assign({}, methodology, {
      snapshot,
      methodology,
    });
  }

  async getMethodologyHistory(
    projectIdOrCode: string,
    callerUser: AuthenticatedUser
  ): Promise<any[]> {
    const project = await this.getAuthorizedMethodologyProject(projectIdOrCode, callerUser);
    if (this.db.getDatabaseMode() === 'postgres') {
      return await this.persistenceRepo.getSnapshotHistory(project.id);
    }
    return [];
  }

  async getMethodologySnapshotByVersion(
    projectIdOrCode: string,
    version: number,
    callerUser: AuthenticatedUser
  ): Promise<any> {
    const project = await this.getAuthorizedMethodologyProject(projectIdOrCode, callerUser);
    if (this.db.getDatabaseMode() === 'postgres') {
      return await this.persistenceRepo.getSnapshotByVersion(project.id, version);
    }
    return null;
  }

  // ==========================================================================
  // H03.3 — FASES Y CRONOGRAMA (project_phase)
  // ==========================================================================
  async createPhase(
    projectIdOrCode: string,
    dto: CreatePhaseDto,
    callerUser: AuthenticatedUser
  ): Promise<ProjectPhaseEntity> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    await this.assertAdminOrManager(project, callerUser);

    // Integridad cronológica estricta: fecha fin >= fecha inicio
    if (dto.endDate < dto.startDate) {
      throw new BadRequestException(
        `Inconsistencia cronológica: La fecha de finalización (${dto.endDate}) no puede ser anterior a la fecha de inicio (${dto.startDate}).`
      );
    }

    // Unicidad de código de fase en el proyecto
    const existingCode = await this.planningRepo.findPhaseByCode(project.id, dto.phaseCode);
    if (existingCode) {
      throw new ConflictException(
        `Ya existe una fase registrada con el código '${dto.phaseCode}' en el proyecto.`
      );
    }

    // Unicidad de orden de secuencia en el proyecto
    const phases = await this.planningRepo.findPhasesByProjectId(project.id);
    if (phases.some((p) => p.sequence_order === dto.sequenceOrder)) {
      throw new ConflictException(
        `Ya existe una fase con el número de secuencia ${dto.sequenceOrder} en el proyecto.`
      );
    }

    const phase = await this.planningRepo.createPhase({
      projectId: project.id,
      phaseCode: dto.phaseCode.toUpperCase(),
      name: dto.name,
      sequenceOrder: dto.sequenceOrder,
      startDate: dto.startDate,
      endDate: dto.endDate,
      status: dto.status,
    });

    await this.auditService.logEvent({
      eventCode: 'PROJECT_PHASE_CREATED',
      actorUserId: callerUser.id,
      actorRole: callerUser.activeRoleId,
      operation: 'CREATE_PHASE',
      entityName: 'project_phase',
      entityId: phase.id,
      projectId: project.id,
      resultStatus: 'SUCCESS',
      payloadDiff: {
        phaseCode: phase.phase_code,
        name: phase.name,
        sequenceOrder: phase.sequence_order,
        startDate: phase.start_date,
        endDate: phase.end_date,
      },
    });

    return phase;
  }

  async getPhases(
    projectIdOrCode: string,
    callerUser: AuthenticatedUser
  ): Promise<ProjectPhaseEntity[]> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    return this.planningRepo.findPhasesByProjectId(project.id);
  }

  // ==========================================================================
  // H03.4 — HITOS Y ENTREGABLES (project_milestone, project_deliverable)
  // ==========================================================================
  async createMilestone(
    projectIdOrCode: string,
    dto: CreateMilestoneDto,
    callerUser: AuthenticatedUser
  ): Promise<ProjectMilestoneEntity> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    await this.assertAdminOrManager(project, callerUser);

    // Si se especifica fase, verificar que exista y pertenezca al MISMO proyecto
    if (dto.phaseId) {
      const phase = await this.planningRepo.findPhaseById(dto.phaseId);
      if (!phase) {
        throw new NotFoundException(`Fase referenciada '${dto.phaseId}' no encontrada.`);
      }
      if (phase.project_id !== project.id) {
        throw new BadRequestException(
          `Violación de consistencia de proyecto: La fase referenciada '${phase.phase_code}' no pertenece al proyecto actual.`
        );
      }
    }

    // Unicidad de código de hito en el proyecto
    const existing = await this.planningRepo.findMilestoneByCode(project.id, dto.code);
    if (existing) {
      throw new ConflictException(
        `Ya existe un hito registrado con el código '${dto.code}' en el proyecto.`
      );
    }

    const milestone = await this.planningRepo.createMilestone({
      projectId: project.id,
      phaseId: dto.phaseId,
      code: dto.code.toUpperCase(),
      title: dto.title,
      targetDate: dto.targetDate,
      completionDate: dto.completionDate,
      status: dto.status,
    });

    await this.auditService.logEvent({
      eventCode: 'PROJECT_MILESTONE_CREATED',
      actorUserId: callerUser.id,
      actorRole: callerUser.activeRoleId,
      operation: 'CREATE_MILESTONE',
      entityName: 'project_milestone',
      entityId: milestone.id,
      projectId: project.id,
      resultStatus: 'SUCCESS',
      payloadDiff: {
        code: milestone.code,
        title: milestone.title,
        targetDate: milestone.target_date,
        phaseId: milestone.phase_id,
      },
    });

    return milestone;
  }

  async getMilestones(
    projectIdOrCode: string,
    callerUser: AuthenticatedUser
  ): Promise<ProjectMilestoneEntity[]> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    return this.planningRepo.findMilestonesByProjectId(project.id);
  }

  async createDeliverable(
    projectIdOrCode: string,
    dto: CreateDeliverableDto,
    callerUser: AuthenticatedUser
  ): Promise<ProjectDeliverableEntity> {
    if (callerUser.activeRoleId === 'PU-08') {
      throw new ForbiddenException('Acceso denegado: el perfil administrativo PU-08 no opera proyectos.');
    }
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    await this.assertAdminOrManager(project, callerUser);

    if (dto.associatedEcsId) {
      const projectEcs = await this.projectsRepo.findEcsByProjectId(project.id);
      if (!projectEcs.some((item) => item.id === dto.associatedEcsId)) {
        throw new BadRequestException('Violación de consistencia: El ECS referenciado no pertenece al proyecto actual.');
      }
    }

    // 1. Validar pertenencia de fase al mismo proyecto
    if (dto.phaseId) {
      const phase = await this.planningRepo.findPhaseById(dto.phaseId);
      if (!phase) {
        throw new NotFoundException(`Fase referenciada '${dto.phaseId}' no encontrada.`);
      }
      if (phase.project_id !== project.id) {
        throw new BadRequestException(
          `Violación de consistencia: La fase referenciada no pertenece al proyecto actual.`
        );
      }
    }

    // 2. Validar pertenencia de hito al mismo proyecto
    if (dto.milestoneId) {
      const milestone = await this.planningRepo.findMilestoneById(dto.milestoneId);
      if (!milestone) {
        throw new NotFoundException(`Hito referenciado '${dto.milestoneId}' no encontrado.`);
      }
      if (milestone.project_id !== project.id) {
        throw new BadRequestException(
          `Violación de consistencia: El hito referenciado no pertenece al proyecto actual.`
        );
      }
    }

    // 3. Validar responsable: debe ser usuario registrado y miembro activo del equipo del proyecto
    if (dto.responsibleUserId) {
      const respUser = await this.authRepo.findById(dto.responsibleUserId);
      if (!respUser) {
        throw new NotFoundException(`Usuario responsable '${dto.responsibleUserId}' no encontrado.`);
      }
      const teamRoles = await this.planningRepo.findTeamRolesByProjectId(project.id);
      const isTeamMember = teamRoles.some(
        (tr) => tr.user_id === respUser.id && tr.status === 'ACTIVE'
      );
      if (!isTeamMember) {
        throw new BadRequestException(
          `El usuario responsable '${respUser.code}' (${respUser.username}) no está asignado al equipo activo del proyecto.`
        );
      }
    }

    // 4. Unicidad de código de entregable en el proyecto
    const existing = await this.planningRepo.findDeliverableByCode(project.id, dto.code);
    if (existing) {
      throw new ConflictException(
        `Ya existe un entregable registrado con el código '${dto.code}' en el proyecto.`
      );
    }

    const deliverable = await this.planningRepo.createDeliverable({
      projectId: project.id,
      phaseId: dto.phaseId,
      milestoneId: dto.milestoneId,
      code: dto.code.toUpperCase(),
      name: dto.name,
      description: dto.description,
      expectedType: dto.expectedType,
      status: dto.status,
      responsibleUserId: dto.responsibleUserId,
      targetDate: dto.targetDate,
      associatedEcsId: dto.associatedEcsId || null,
    });

    await this.auditService.logEvent({
      eventCode: 'PROJECT_DELIVERABLE_CREATED',
      actorUserId: callerUser.id,
      actorRole: callerUser.activeRoleId,
      operation: 'CREATE_DELIVERABLE',
      entityName: 'project_deliverable',
      entityId: deliverable.id,
      projectId: project.id,
      resultStatus: 'SUCCESS',
      payloadDiff: {
        code: deliverable.code,
        name: deliverable.name,
        expectedType: deliverable.expected_type,
        responsibleUserId: deliverable.responsible_user_id,
        associatedEcsId: deliverable.associated_ecs_id,
      },
    });

    return deliverable;
  }

  async getDeliverables(
    projectIdOrCode: string,
    callerUser: AuthenticatedUser
  ): Promise<ProjectDeliverableEntity[]> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    return this.planningRepo.findDeliverablesByProjectId(project.id);
  }

  async getDeliverablesDirectory(
    projectIdOrCode: string,
    callerUser: AuthenticatedUser,
  ): Promise<DeliverablesDirectoryResponse> {
    const project = await this.getAuthorizedMethodologyProject(projectIdOrCode, callerUser);
    const [setup, team, methodology, officialPhases, officialMilestones, officialDeliverables, officialEcs] = await Promise.all([
      this.planningRepo.findSetupByProjectId(project.id),
      this.planningRepo.findTeamRolesByProjectId(project.id),
      this.planningRepo.findMethodologyByProjectId(project.id),
      this.planningRepo.findPhasesByProjectId(project.id),
      this.planningRepo.findMilestonesByProjectId(project.id),
      this.planningRepo.findDeliverablesByProjectId(project.id),
      this.projectsRepo.findEcsByProjectId(project.id),
    ]);
    const canReadDraft = callerUser.activeRoleId === 'PU-09'
      && (project.manager_id || project.created_by) === callerUser.id
      && (Boolean(methodology) || callerUser.canCreateProjects);
    const snapshot = methodology?.current_snapshot_id
      ? await this.persistenceRepo.getCurrentSnapshot(project.id)
      : null;
    const [hasPlanning, hasTeam, hasDeliverables] = await Promise.all([
      this.planningRepo.hasPlanningRevisions(),
      this.planningRepo.hasTeamRevisions(),
      this.planningRepo.hasDeliverablesRevisions(),
    ]);
    const planning = snapshot && hasPlanning
      ? await this.planningRepo.findPlanning(snapshot.id, Boolean(canReadDraft))
      : null;
    const accounts = project.organization_id && this.db.getDatabaseMode() === 'postgres'
      ? await this.usersRepo.findProjectDirectoryAccounts(project.organization_id, project.id)
      : [];
    const teamConfig = hasTeam
      ? await this.loadTeamConfigurationState({
        project,
        snapshotId: snapshot?.id ?? null,
        planningRevisionId: planning?.confirmed?.id ?? planning?.draft?.id ?? null,
        accounts,
        team,
        includeDraft: Boolean(canReadDraft),
      })
      : null;
    const deliverablesConfig = hasDeliverables
      ? await this.loadDeliverablesConfigurationState({
        project,
        snapshot,
        planning,
        teamConfig,
        accounts,
        teamRoles: team,
        officialEcs,
        includeDraft: Boolean(canReadDraft),
      })
      : null;
    const teamCompleted = teamConfig
      ? Boolean(teamConfig.confirmed) && !teamConfig.revalidation.required
      : Boolean(setup?.team_completed);
    const methodologyCompleted = planning ? Boolean(planning.confirmed) : Boolean(setup?.methodology_completed);
    const deliverablesCompleted = deliverablesConfig
      ? Boolean(deliverablesConfig.confirmed)
        && !deliverablesConfig.revalidation.required
        && Boolean(snapshot && methodologyCompleted && teamCompleted)
      : Boolean(setup?.validation_completed);
    const completedSteps = [
      1,
      ...(teamCompleted ? [2] : []),
      ...(methodologyCompleted ? [3] : []),
      ...(deliverablesCompleted ? [4] : []),
      ...(setup?.github_completed ? [5] : []),
      ...((project.status || '').trim().toUpperCase() === 'ACTIVO' &&
        setup?.wizard_completed &&
        setup?.draft_payload?.da04?.da04Confirmed === true
        ? [6]
        : []),
    ];
    return buildDeliverablesDirectory({
      project,
      completedSteps,
      canConfigure: Boolean(canReadDraft),
      snapshot,
      planning,
      teamConfig,
      teamRoles: team,
      accounts,
      officialPhases,
      officialMilestones,
      officialDeliverables,
      officialEcs,
      deliverablesConfig,
    });
  }

  // ==========================================================================
  // H03.5 — CONFIGURACIÓN PROGRESIVA Y ASISTENTE (project_setup)
  // ==========================================================================
  async getProjectSetup(
    projectIdOrCode: string,
    callerUser: AuthenticatedUser
  ): Promise<{
    project: ProjectEntity;
    setup: ProjectSetupEntity | null;
    team: ProjectTeamRoleEntity[];
    methodology: ProjectMethodologyEntity | null;
    phases: ProjectPhaseEntity[];
    milestones: ProjectMilestoneEntity[];
    deliverables: ProjectDeliverableEntity[];
    planning: PlanningState | null;
    teamConfig: TeamConfigurationState | null;
    deliverablesConfig: DeliverablesConfigurationState | null;
  }> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    const [setup, team, methodology, phases, milestones, deliverables] = await Promise.all([
      this.planningRepo.findSetupByProjectId(project.id),
      this.planningRepo.findTeamRolesByProjectId(project.id),
      this.planningRepo.findMethodologyByProjectId(project.id),
      this.planningRepo.findPhasesByProjectId(project.id),
      this.planningRepo.findMilestonesByProjectId(project.id),
      this.planningRepo.findDeliverablesByProjectId(project.id),
    ]);

    const canReadMethodologyDraft = callerUser.activeRoleId === 'PU-09'
      && (project.manager_id || project.created_by) === callerUser.id
      && (Boolean(methodology) || callerUser.canCreateProjects);
    let visibleSetup = setup;
    if (setup && Object.hasOwn(setup.draft_payload, 'mimcp') && !canReadMethodologyDraft) {
      const draftPayload = { ...setup.draft_payload };
      delete draftPayload.mimcp;
      visibleSetup = { ...setup, draft_payload: draftPayload };
    }
    const [hasPlanning, hasTeam, hasDeliverables] = callerUser.activeRoleId !== 'PU-08'
      ? await Promise.all([
          this.planningRepo.hasPlanningRevisions(),
          this.planningRepo.hasTeamRevisions(),
          this.planningRepo.hasDeliverablesRevisions(),
        ])
      : [false, false, false];
    const snapshot = callerUser.activeRoleId !== 'PU-08' && methodology?.current_snapshot_id
      && (hasPlanning || hasTeam || hasDeliverables)
      ? await this.persistenceRepo.getCurrentSnapshot(project.id)
      : null;
    const planning = methodology?.current_snapshot_id && hasPlanning
      ? await this.planningRepo.findPlanning(methodology.current_snapshot_id, Boolean(canReadMethodologyDraft))
      : null;
    const accounts = project.organization_id && callerUser.activeRoleId !== 'PU-08' && (hasTeam || hasDeliverables)
      ? await this.usersRepo.findProjectDirectoryAccounts(project.organization_id, project.id)
      : [];
    const teamConfig = hasTeam
      ? await this.loadTeamConfigurationState({
        project,
        snapshotId: methodology?.current_snapshot_id ?? null,
        planningRevisionId: planning?.confirmed?.id ?? planning?.draft?.id ?? null,
        accounts,
        team,
        includeDraft: Boolean(canReadMethodologyDraft),
      })
      : null;
    const officialEcs = hasDeliverables ? await this.projectsRepo.findEcsByProjectId(project.id) : [];
    const deliverablesConfig = hasDeliverables
      ? await this.loadDeliverablesConfigurationState({
        project,
        snapshot,
        planning,
        teamConfig,
        accounts,
        teamRoles: team,
        officialEcs,
        includeDraft: Boolean(canReadMethodologyDraft),
      })
      : null;
    if (visibleSetup && planning) {
      const confirmed = Boolean(planning.confirmed);
      visibleSetup = { ...visibleSetup, methodology_completed: confirmed,
        wizard_step: confirmed ? Math.max(visibleSetup.wizard_step, 4) : Math.min(visibleSetup.wizard_step, 3) };
    }
    if (visibleSetup && teamConfig) {
      visibleSetup = {
        ...visibleSetup,
        team_completed: Boolean(teamConfig.confirmed) && !teamConfig.revalidation.required,
      };
    }
    if (visibleSetup && deliverablesConfig) {
      const deliverablesCompleted = Boolean(deliverablesConfig.confirmed)
        && !deliverablesConfig.revalidation.required
        && Boolean(visibleSetup.methodology_completed && visibleSetup.team_completed);
      visibleSetup = { ...visibleSetup, validation_completed: deliverablesCompleted };
    }

    return {
      project,
      setup: visibleSetup,
      team,
      methodology,
      phases,
      milestones,
      deliverables,
      planning,
      teamConfig,
      deliverablesConfig,
    };
  }

  async saveStep2Team(
    projectIdOrCode: string,
    dto: SaveStep2TeamDto,
    callerUser: AuthenticatedUser
  ): Promise<{ team: ProjectTeamRoleEntity[]; setup: ProjectSetupEntity }> {
    if (callerUser.activeRoleId === 'PU-08') {
      throw new ForbiddenException('Acceso denegado: el perfil administrativo PU-08 no opera proyectos.');
    }
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    await this.assertAdminOrManager(project, callerUser);

    const members = dto.members ?? [];
    if (members.length === 0) {
      throw new BadRequestException('Se debe especificar al menos un integrante del equipo.');
    }

    const planningSnapshot = this.planningRepo.snapshotMockState();
    const assignmentSnapshot = this.projectsRepo.snapshotMockAssignments();

    return await this.db.transaction(async (client) => {
      if (client && await this.planningRepo.hasTeamRevisions(client)) {
        throw new ConflictException('Guarda un borrador del equipo y confirma la versión vigente del Paso 2.');
      }
      try {
        const assignedRoles: ProjectTeamRoleEntity[] = [];
        for (const memberDto of members) {
          try {
            const assigned = await this.executeAssignTeamRole(project, memberDto, callerUser, client);
            assignedRoles.push(assigned);
          } catch (err) {
            if (err instanceof ConflictException) {
              const role = await this.planningRepo.resolveRole(memberDto.roleIdOrCode);
              if (role) {
                const existing = await this.planningRepo.findTeamRole(project.id, memberDto.userId, role.id);
                if (existing) {
                  assignedRoles.push(existing);
                  continue;
                }
              }
            }
            throw err;
          }
        }

        const setup = await this.planningRepo.saveSetup(
          project.id,
          {
            wizard_step: 3,
            team_completed: true,
            last_saved_by: callerUser.id,
          },
          client
        );

        return {
          team: assignedRoles,
          setup,
        };
      } catch (error) {
        if (this.db.getDatabaseMode() === 'mock') {
          this.planningRepo.restoreMockState(planningSnapshot);
          this.projectsRepo.restoreMockAssignments(assignmentSnapshot);
        }
        throw error;
      }
    });
  }

  async saveStep3MethodologyPlanning(
    projectIdOrCode: string,
    dto: SaveStep3MethodologyDto,
    callerUser: AuthenticatedUser
  ): Promise<{
    methodology: ProjectMethodologyEntity;
    phases: ProjectPhaseEntity[];
    milestones: ProjectMilestoneEntity[];
    deliverables: ProjectDeliverableEntity[];
    setup: ProjectSetupEntity;
  }> {
    const project = await this.getAuthorizedMethodologyProject(projectIdOrCode, callerUser);
    const input = dto.methodology;
    if (!input) throw new BadRequestException('La metodología es obligatoria.');
    return this.db.transaction(async (client) => {
      if (client && await this.planningRepo.hasPlanningRevisions(client)) {
        throw new ConflictException('Guarda un borrador y confirma la planificación del snapshot vigente.');
      }
      const methodology = await this.applyMethodology(project, {
        ...input,
        methodologyType: input.methodologyType ?? (input.templateId || input.templateCode ? undefined : 'SCRUM'),
      }, callerUser, client);
      if (dto.deliverables?.some(({ status }) => status === 'ACCEPTED')) {
        throw new BadRequestException('El paso metodológico no puede aprobar entregables.');
      }

      // 2. Guardar Fases si fueron proporcionadas
      const createdPhases: ProjectPhaseEntity[] = [];
      if (dto.phases && dto.phases.length > 0) {
        for (const phaseDto of dto.phases) {
          if (phaseDto.endDate < phaseDto.startDate) {
            throw new BadRequestException(
              `Inconsistencia en fase '${phaseDto.phaseCode}': Fecha fin anterior a fecha inicio.`
            );
          }
          const p = await this.planningRepo.createPhase(
            {
              projectId: project.id,
              phaseCode: phaseDto.phaseCode.toUpperCase(),
              name: phaseDto.name,
              sequenceOrder: phaseDto.sequenceOrder,
              startDate: phaseDto.startDate,
              endDate: phaseDto.endDate,
              status: phaseDto.status,
            },
            client
          );
          createdPhases.push(p);
        }
      }

      // 3. Guardar Hitos si fueron proporcionados
      const createdMilestones: ProjectMilestoneEntity[] = [];
      if (dto.milestones && dto.milestones.length > 0) {
        for (const mDto of dto.milestones) {
          const m = await this.planningRepo.createMilestone(
            {
              projectId: project.id,
              phaseId: mDto.phaseId,
              code: mDto.code.toUpperCase(),
              title: mDto.title,
              targetDate: mDto.targetDate,
              completionDate: mDto.completionDate,
              status: mDto.status,
            },
            client
          );
          createdMilestones.push(m);
        }
      }

      // 4. Guardar Entregables si fueron proporcionados
      const createdDeliverables: ProjectDeliverableEntity[] = [];
      if (dto.deliverables && dto.deliverables.length > 0) {
        for (const dDto of dto.deliverables) {
          const d = await this.planningRepo.createDeliverable(
            {
              projectId: project.id,
              phaseId: dDto.phaseId,
              milestoneId: dDto.milestoneId,
              code: dDto.code.toUpperCase(),
              name: dDto.name,
              description: dDto.description,
              expectedType: dDto.expectedType,
              status: dDto.status,
              responsibleUserId: dDto.responsibleUserId,
              targetDate: dDto.targetDate,
              associatedEcsId: dDto.associatedEcsId,
            },
            client
          );
          createdDeliverables.push(d);
        }
      }

      // 5. Actualizar estado del asistente
      const setup = await this.planningRepo.saveSetup(
        project.id,
        {
          wizard_step: 4,
          methodology_completed: true,
          last_saved_by: callerUser.id,
        },
        client
      );

      // Auditoría SHA-256
      await this.auditService.logEvent(
        {
          eventCode: 'PROJECT_SETUP_STEP3_COMPLETED',
          actorUserId: callerUser.id,
          actorRole: callerUser.activeRoleId,
          operation: 'SAVE_SETUP_STEP_3',
          entityName: 'project_setup',
          entityId: setup.id,
          projectId: project.id,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            methodologyType: methodology.methodology_type,
            phasesCount: createdPhases.length,
            milestonesCount: createdMilestones.length,
            deliverablesCount: createdDeliverables.length,
          },
        },
        client
      );

      return {
        methodology,
        phases: createdPhases,
        milestones: createdMilestones,
        deliverables: createdDeliverables,
        setup,
      };
    });
  }

  private async withPlanning<T>(id: string, snapshotId: string, caller: AuthenticatedUser,
    perform: (client: pg.PoolClient, snapshot: ProjectMethodologySnapshotEntity) => Promise<T>) {
    const project = await this.getAuthorizedMethodologyProject(id, caller);
    return this.db.transaction(async client => {
      const locked = await this.lockMethodologyProject(project, client);
      const existing = await this.planningRepo.findMethodologyByProjectId(project.id, client ?? undefined);
      await this.assertMethodologyConfigAuthorization(locked, caller, true, Boolean(existing), client ?? undefined);
      if (!client || !await this.planningRepo.hasPlanningRevisions(client)) {
        throw new ConflictException('El esquema de planificación versionada no está disponible.');
      }
      const snapshot = await this.persistenceRepo.getCurrentSnapshot(locked.id, client);
      if (!snapshot || snapshot.id !== snapshotId) {
        throw new ConflictException('El snapshot vigente cambió. Recarga la planificación del proyecto.');
      }
      return perform(client, snapshot);
    });
  }

  async savePlanningProgress(id: string, dto: SavePlanningDraftDto, caller: AuthenticatedUser) {
    return this.withPlanning(id, dto.snapshotId, caller, async (client, snapshot) => {
      const state = await this.planningRepo.findPlanning(snapshot.id, true, client);
      if ((state.confirmed?.version ?? 0) !== dto.baseVersion) {
        throw new ConflictException('Hay una planificación confirmada más reciente. Recarga para continuar.');
      }
      const { activities, hash } = validatePlanning(snapshot, dto.activities);
      if (state.draft?.contentHash === hash) return { planning: state, wasIdempotent: true };
      if ((state.draft?.id ?? null) !== dto.expectedRevision) {
        throw new ConflictException('El borrador cambió. Recarga la última revisión antes de continuar.');
      }
      const draft = await this.planningRepo.savePlanningDraft(snapshot.id, dto.baseVersion, activities, hash, caller.id, client);
      await this.auditPlanning('PROJECT_PLANNING_DRAFT_SAVED', draft, snapshot.projectId, caller, client);
      return { planning: { ...state, draft }, wasIdempotent: false };
    });
  }

  async confirmPlanning(id: string, dto: ConfirmPlanningDto, caller: AuthenticatedUser) {
    return this.withPlanning(id, dto.snapshotId, caller, async (client, snapshot) => {
      const state = await this.planningRepo.findPlanning(snapshot.id, true, client);
      if (state.confirmed?.id === dto.draftRevision) {
        const setup = await this.planningRepo.findSetupByProjectId(snapshot.projectId, client);
        return { planning: state, setup, wasIdempotent: true };
      }
      const draft = state.draft;
      if (!draft || draft.id !== dto.draftRevision || draft.baseVersion !== (state.confirmed?.version ?? 0)) {
        throw new ConflictException('La revisión del borrador ya no está vigente. Recarga antes de confirmar.');
      }
      const { hash } = validatePlanning(snapshot, draft.activities);
      if (hash !== draft.contentHash) throw new ConflictException('El contenido del borrador requiere una nueva revisión.');
      const confirmed = await this.planningRepo.confirmPlanningDraft(snapshot.id, draft.id, caller.id, client);
      const setup = await this.planningRepo.saveSetup(snapshot.projectId, {
        wizard_step: 4, methodology_completed: true, last_saved_by: caller.id,
      }, client);
      if (await this.planningRepo.hasTeamRevisions(client ?? undefined)) {
        const teamRevs = await this.planningRepo.findTeamRevisions(snapshot.projectId, false, client ?? undefined);
        if (teamRevs.confirmed && teamRevs.confirmed.planningRevisionId !== confirmed.id && client) {
          await this.planningRepo.invalidateTeamProgress(snapshot.projectId, client);
        }
      }
      if (await this.planningRepo.hasDeliverablesRevisions(client ?? undefined) && client) {
        const delivRevs = await this.planningRepo.findDeliverablesRevisions(snapshot.projectId, false, client);
        if (delivRevs.confirmed && delivRevs.confirmed.planningRevisionId !== confirmed.id) {
          await this.planningRepo.invalidateDeliverablesProgress(snapshot.projectId, client);
        }
      }
      await this.auditPlanning('PROJECT_PLANNING_CONFIRMED', confirmed, snapshot.projectId, caller, client);
      return { planning: { snapshotId: snapshot.id, draft: null, confirmed }, setup, wasIdempotent: false };
    });
  }

  private async withTeamContext<T>(id: string, caller: AuthenticatedUser,
    perform: (client: pg.PoolClient, context: {
      project: ProjectEntity;
      snapshot: ProjectMethodologySnapshotEntity | null;
      planning: PlanningState | null;
      planningRevisionId: string | null;
      accounts: Awaited<ReturnType<UsersRepository['findProjectDirectoryAccounts']>>;
      team: ProjectTeamRoleEntity[];
    }) => Promise<T>) {
    const project = await this.getAuthorizedMethodologyProject(id, caller);
    return this.db.transaction(async (client) => {
      if (!client || !(await this.planningRepo.hasTeamRevisions(client))) {
        throw new ConflictException('El esquema de configuración versionada del equipo no está disponible.');
      }
      const locked = await this.lockMethodologyProject(project, client);
      if (!locked.organization_id) throw new ForbiddenException('El proyecto requiere una organización propietaria.');
      const existing = await this.planningRepo.findMethodologyByProjectId(locked.id, client);
      await this.assertMethodologyConfigAuthorization(locked, caller, true, Boolean(existing), client);
      const snapshot = existing?.current_snapshot_id ? await this.persistenceRepo.getCurrentSnapshot(locked.id, client) : null;
      const hasPlanning = snapshot ? await this.planningRepo.hasPlanningRevisions(client) : false;
      const planning = snapshot && hasPlanning ? await this.planningRepo.findPlanning(snapshot.id, true, client) : null;
      const planningRevisionId = planning?.confirmed?.id ?? planning?.draft?.id ?? null;
      const [accounts, team] = await Promise.all([
        this.usersRepo.findProjectDirectoryAccounts(locked.organization_id, locked.id, client),
        this.planningRepo.findTeamRolesByProjectId(locked.id, client),
      ]);
      return perform(client, { project: locked, snapshot, planning, planningRevisionId, accounts, team });
    });
  }

  async saveTeamDraftProgress(id: string, dto: SaveTeamDraftDto, caller: AuthenticatedUser) {
    return this.withTeamContext(id, caller, async (client, ctx) => {
      const { project, snapshot, planning, planningRevisionId, accounts, team } = ctx;
      const currentSnapshotId = snapshot?.id ?? null;
      if (dto.snapshotId !== currentSnapshotId || dto.planningRevisionId !== planningRevisionId) {
        throw new ConflictException('La versión de metodología o planificación cambió. Recarga el equipo antes de continuar.');
      }
      const revisions = await this.planningRepo.findTeamRevisions(project.id, true, client);
      if ((revisions.confirmed?.version ?? 0) !== dto.baseVersion) {
        throw new ConflictException('Hay una configuración del equipo confirmada más reciente. Recarga para continuar.');
      }
      const { config, hash } = validateAndNormalizeTeamConfig({
        snapshot,
        planning,
        managerId: project.manager_id || project.created_by || null,
        accounts,
        assignments: dto.assignments.map(item => ({
          ...item,
          functionalTitle: item.functionalTitle ?? '',
          customResponsibility: item.customResponsibility ?? '',
        })),
        invitations: dto.invitations.map(item => ({
          ...item,
          functionalTitle: item.functionalTitle ?? '',
          notes: item.notes ?? '',
        })),
      });
      if (revisions.draft?.contentHash === hash && revisions.draft.snapshotId === currentSnapshotId
        && revisions.draft.planningRevisionId === planningRevisionId) {
        const teamConfig = await this.loadTeamConfigurationState({
          project, snapshotId: currentSnapshotId, planningRevisionId, accounts, team, includeDraft: true, client,
        });
        return { teamConfig, wasIdempotent: true };
      }
      if ((revisions.draft?.id ?? null) !== dto.expectedRevision) {
        throw new ConflictException('El borrador del equipo cambió. Recarga la última revisión antes de continuar.');
      }
      const draft = await this.planningRepo.saveTeamDraft({
        projectId: project.id,
        snapshotId: currentSnapshotId,
        planningRevisionId,
        baseVersion: dto.baseVersion,
        config,
        hash,
        actorId: caller.id,
      }, client);
      await this.auditTeam('PROJECT_TEAM_DRAFT_SAVED', draft, caller, client);
      const revalidation = evaluateTeamRevalidation({
        confirmed: revisions.confirmed, currentSnapshotId, currentPlanningRevisionId: planningRevisionId, accounts, teamRoles: team,
      });
      return {
        teamConfig: {
          snapshotId: currentSnapshotId, planningRevisionId, draft, confirmed: revisions.confirmed, revalidation,
        },
        wasIdempotent: false,
      };
    });
  }

  async confirmTeamConfiguration(id: string, dto: ConfirmTeamDto, caller: AuthenticatedUser) {
    return this.withTeamContext(id, caller, async (client, ctx) => {
      const { project, snapshot, planning, planningRevisionId, accounts, team } = ctx;
      const currentSnapshotId = snapshot?.id ?? null;
      const revisions = await this.planningRepo.findTeamRevisions(project.id, true, client);
      if (revisions.confirmed?.id === dto.draftRevision) {
        const [setup, invitations] = await Promise.all([
          this.planningRepo.findSetupByProjectId(project.id, client),
          this.usersRepo.findPendingProjectInvitations(project.organization_id!, project.id, client),
        ]);
        const revalidation = evaluateTeamRevalidation({
          confirmed: revisions.confirmed, currentSnapshotId, currentPlanningRevisionId: planningRevisionId, accounts, teamRoles: team,
        });
        return {
          teamConfig: {
            snapshotId: currentSnapshotId, planningRevisionId, draft: revisions.draft, confirmed: revisions.confirmed, revalidation,
          },
          team,
          invitations,
          setup,
          wasIdempotent: true,
        };
      }
      if (dto.snapshotId !== currentSnapshotId || dto.planningRevisionId !== planningRevisionId) {
        throw new ConflictException('La versión de metodología o planificación cambió. Recarga el equipo antes de confirmar.');
      }
      const draft = revisions.draft;
      if (!draft || draft.id !== dto.draftRevision || draft.baseVersion !== (revisions.confirmed?.version ?? 0)) {
        throw new ConflictException('La revisión del borrador del equipo ya no está vigente. Recarga antes de confirmar.');
      }
      if (draft.snapshotId !== currentSnapshotId || draft.planningRevisionId !== planningRevisionId) {
        throw new ConflictException('El borrador corresponde a otra versión de metodología o planificación. Guarda nuevamente.');
      }
      const { config, hash } = validateAndNormalizeTeamConfig({
        snapshot,
        planning,
        managerId: project.manager_id || project.created_by || null,
        accounts,
        assignments: draft.config.assignments,
        invitations: draft.config.invitations,
      });
      if (hash !== draft.contentHash) {
        throw new ConflictException('El contenido del borrador requiere una nueva revisión antes de confirmar.');
      }

      const desiredRoles = new Map<string, { userId: string; roleCode: CanonicalRoleId; functionalTitle: string }>();
      for (const item of config.assignments) {
        for (const roleCode of item.roleCodes) {
          desiredRoles.set(`${item.userId}:${roleCode}`, {
            userId: item.userId, roleCode, functionalTitle: item.functionalTitle,
          });
        }
      }
      for (const existing of team) {
        if (existing.status !== 'ACTIVE') continue;
        const key = `${existing.user_id}:${existing.role_code}`;
        if (!desiredRoles.has(key)) {
          await this.planningRepo.updateTeamRole(existing.id, { status: 'INACTIVE' }, client);
        }
      }
      for (const entry of desiredRoles.values()) {
        const role = await this.planningRepo.resolveRole(entry.roleCode);
        if (!role) throw new BadRequestException(`Rol '${entry.roleCode}' no encontrado.`);
        const existing = await this.planningRepo.findTeamRole(project.id, entry.userId, role.id, client);
        if (existing) {
          await this.planningRepo.updateTeamRole(existing.id, {
            status: 'ACTIVE',
            functional_title: entry.functionalTitle || existing.functional_title,
          }, client);
        } else {
          await this.planningRepo.addTeamRole({
            projectId: project.id,
            userId: entry.userId,
            roleId: role.id,
            functionalTitle: entry.functionalTitle || undefined,
            isLead: false,
            assignedBy: caller.id,
          }, client);
        }
        await this.projectsRepo.assignUserToProject(entry.userId, project.id, caller.id, client);
      }

      const org = project.organization_id ? await this.orgRepo.findByIdOrSlugOrCode(project.organization_id) : null;
      for (const inv of config.invitations) {
        const role = await this.authRepo.resolveRoleByCode(inv.intendedProfile, client);
        if (!role) throw new BadRequestException(`El perfil '${inv.intendedProfile}' no es válido.`);
        const duplicate = await this.usersRepo.findDuplicatePendingInvitation({
          channel: inv.channel,
          recipient: inv.recipient,
          organizationId: project.organization_id,
          projectId: project.id,
          intendedRoleId: role.id,
        }, client);
        if (duplicate) {
          throw new ConflictException(`Ya existe una invitación pendiente para '${inv.recipient}' con el perfil '${role.code}'.`);
        }
        await this.usersRepo.createInvitation({
          channel: inv.channel,
          email: inv.channel === 'EMAIL' ? inv.recipient : null,
          githubUsername: inv.channel === 'GITHUB' ? inv.recipient : null,
          organizationId: project.organization_id,
          organizationCode: org?.code ?? null,
          organizationName: org?.name ?? null,
          projectId: project.id,
          intendedRoleId: role.id,
          intendedRoleCode: role.code,
          intendedRoleName: role.name,
          invitedBy: caller.id,
          invitedByCode: caller.code,
          invitedByName: caller.fullName,
          notes: inv.notes || inv.functionalTitle || null,
          expiresAt: null,
        }, client);
      }

      const confirmed = await this.planningRepo.confirmTeamDraft(project.id, draft.id, caller.id, client);
      const setup = await this.planningRepo.saveSetup(project.id, {
        team_completed: true, wizard_step: 3, last_saved_by: caller.id,
      }, client);
      if (await this.planningRepo.hasDeliverablesRevisions(client)) {
        const delivRevs = await this.planningRepo.findDeliverablesRevisions(project.id, false, client);
        if (delivRevs.confirmed && delivRevs.confirmed.teamRevisionId !== confirmed.id) {
          await this.planningRepo.invalidateDeliverablesProgress(project.id, client);
        }
      }
      await this.auditTeam('PROJECT_TEAM_CONFIRMED', confirmed, caller, client);
      const [updatedTeam, updatedInvitations] = await Promise.all([
        this.planningRepo.findTeamRolesByProjectId(project.id, client),
        this.usersRepo.findPendingProjectInvitations(project.organization_id!, project.id, client),
      ]);
      return {
        teamConfig: {
          snapshotId: currentSnapshotId,
          planningRevisionId,
          draft: null,
          confirmed,
          revalidation: { required: false, reasons: [] },
        },
        team: updatedTeam,
        invitations: updatedInvitations,
        setup,
        wasIdempotent: false,
      };
    });
  }

  private async auditTeam(eventCode: string, row: TeamRevision, caller: AuthenticatedUser, client: pg.PoolClient) {
    await this.auditService.logEvent({
      eventCode, actorUserId: caller.id, actorRole: caller.activeRoleId, operation: eventCode,
      entityName: 'project_team_revision', entityId: row.id, projectId: row.projectId, resultStatus: 'SUCCESS',
      payloadDiff: {
        snapshotId: row.snapshotId,
        planningRevisionId: row.planningRevisionId,
        baseVersion: row.baseVersion,
        version: row.version,
        contentHash: row.contentHash,
        assignmentsCount: row.config.assignments.length,
        invitationsCount: row.config.invitations.length,
        evaluationStatus: row.config.coverage.evaluationStatus,
      },
    }, client);
  }

  private async auditPlanning(eventCode: string, row: PlanningRevision, projectId: string, caller: AuthenticatedUser, client: pg.PoolClient) {
    await this.auditService.logEvent({
      eventCode, actorUserId: caller.id, actorRole: caller.activeRoleId, operation: eventCode,
      entityName: 'project_planning_revision', entityId: row.id, projectId, resultStatus: 'SUCCESS',
      payloadDiff: { snapshotId: row.snapshotId, baseVersion: row.baseVersion, version: row.version, contentHash: row.contentHash,
        activitiesCount: row.activities.length },
    }, client);
  }

  private async withDeliverablesContext<T>(id: string, caller: AuthenticatedUser,
    perform: (client: pg.PoolClient, context: {
      project: ProjectEntity;
      snapshot: ProjectMethodologySnapshotEntity | null;
      planning: PlanningState | null;
      planningRevisionId: string | null;
      teamConfig: TeamConfigurationState | null;
      teamRevisionId: string | null;
      accounts: Awaited<ReturnType<UsersRepository['findProjectDirectoryAccounts']>>;
      team: ProjectTeamRoleEntity[];
      officialPhases: ProjectPhaseEntity[];
      officialMilestones: ProjectMilestoneEntity[];
      officialDeliverables: ProjectDeliverableEntity[];
      officialEcs: Record<string, unknown>[];
    }) => Promise<T>) {
    const project = await this.getAuthorizedMethodologyProject(id, caller);
    return this.db.transaction(async (client) => {
      if (!client || !(await this.planningRepo.hasDeliverablesRevisions(client))) {
        throw new ConflictException('El esquema de configuración versionada de entregables no está disponible.');
      }
      const locked = await this.lockMethodologyProject(project, client);
      if (!locked.organization_id) throw new ForbiddenException('El proyecto requiere una organización propietaria.');
      const existing = await this.planningRepo.findMethodologyByProjectId(locked.id, client);
      await this.assertMethodologyConfigAuthorization(locked, caller, true, Boolean(existing), client);
      const snapshot = existing?.current_snapshot_id ? await this.persistenceRepo.getCurrentSnapshot(locked.id, client) : null;
      const [hasPlanning, hasTeam] = await Promise.all([
        this.planningRepo.hasPlanningRevisions(client),
        this.planningRepo.hasTeamRevisions(client),
      ]);
      const planning = snapshot && hasPlanning ? await this.planningRepo.findPlanning(snapshot.id, true, client) : null;
      const planningRevisionId = planning?.confirmed?.id ?? planning?.draft?.id ?? null;
      const [accounts, team, officialPhases, officialMilestones, officialDeliverables, officialEcs] = await Promise.all([
        this.usersRepo.findProjectDirectoryAccounts(locked.organization_id, locked.id, client),
        this.planningRepo.findTeamRolesByProjectId(locked.id, client),
        this.planningRepo.findPhasesByProjectId(locked.id, client),
        this.planningRepo.findMilestonesByProjectId(locked.id, client),
        this.planningRepo.findDeliverablesByProjectId(locked.id, client),
        this.projectsRepo.findEcsByProjectId(locked.id, client),
      ]);
      const teamConfig = hasTeam
        ? await this.loadTeamConfigurationState({
          project: locked,
          snapshotId: snapshot?.id ?? null,
          planningRevisionId,
          accounts,
          team,
          includeDraft: true,
          client,
        })
        : null;
      const teamRevisionId = (teamConfig?.confirmed ?? teamConfig?.draft)?.id ?? null;
      return perform(client, {
        project: locked,
        snapshot,
        planning,
        planningRevisionId,
        teamConfig,
        teamRevisionId,
        accounts,
        team,
        officialPhases,
        officialMilestones,
        officialDeliverables,
        officialEcs,
      });
    });
  }

  async saveDeliverablesDraftProgress(id: string, dto: SaveDeliverablesDraftDto, caller: AuthenticatedUser) {
    return this.withDeliverablesContext(id, caller, async (client, ctx) => {
      const {
        project, snapshot, planning, planningRevisionId, teamConfig, teamRevisionId,
        accounts, team, officialPhases, officialMilestones, officialDeliverables, officialEcs,
      } = ctx;
      const currentSnapshotId = snapshot?.id ?? null;
      if (
        dto.snapshotId !== currentSnapshotId
        || dto.planningRevisionId !== planningRevisionId
        || dto.teamRevisionId !== teamRevisionId
      ) {
        throw new ConflictException(
          'La versión de metodología, planificación o equipo cambió. Recarga el directorio de entregables antes de continuar.',
        );
      }
      const revisions = await this.planningRepo.findDeliverablesRevisions(project.id, true, client);
      if ((revisions.confirmed?.version ?? 0) !== dto.baseVersion) {
        throw new ConflictException('Hay una configuración confirmada de entregables más reciente. Recarga para continuar.');
      }
      const { config, hash } = validateAndNormalizeDeliverablesConfig({
        project,
        snapshot,
        planning,
        teamConfig,
        teamRoles: team,
        accounts,
        officialPhases,
        officialMilestones,
        officialDeliverables,
        officialEcs,
        items: dto.items,
      });
      if (
        revisions.draft?.contentHash === hash
        && revisions.draft.snapshotId === currentSnapshotId
        && revisions.draft.planningRevisionId === planningRevisionId
        && revisions.draft.teamRevisionId === teamRevisionId
      ) {
        const deliverablesConfig = await this.loadDeliverablesConfigurationState({
          project, snapshot, planning, teamConfig, accounts, teamRoles: team, officialEcs, includeDraft: true, client,
        });
        return { deliverablesConfig, wasIdempotent: true };
      }
      if ((revisions.draft?.id ?? null) !== dto.expectedRevision) {
        throw new ConflictException('El borrador de entregables y ECS cambió. Recarga la última revisión antes de continuar.');
      }
      const draft = await this.planningRepo.saveDeliverablesDraft({
        projectId: project.id,
        snapshotId: currentSnapshotId,
        planningRevisionId,
        teamRevisionId,
        baseVersion: dto.baseVersion,
        config,
        hash,
        actorId: caller.id,
      }, client);
      await this.auditDeliverables('PROJECT_DELIV_DRAFT_SAVED', draft, caller, client);
      const activeTeamRev = teamConfig?.confirmed ?? teamConfig?.draft ?? null;
      const revalidation = evaluateDeliverablesRevalidation({
        confirmed: revisions.confirmed,
        currentSnapshot: snapshot,
        currentPlanningRevisionId: planningRevisionId,
        currentTeamRevisionId: teamRevisionId,
        accounts,
        teamRoles: team,
        activeTeamRev,
        officialEcs,
        managerId: project.manager_id || project.created_by || null,
      });
      return {
        deliverablesConfig: {
          snapshotId: currentSnapshotId,
          planningRevisionId,
          teamRevisionId,
          draft,
          confirmed: revisions.confirmed,
          revalidation,
        },
        wasIdempotent: false,
      };
    });
  }

  async confirmDeliverablesConfiguration(id: string, dto: ConfirmDeliverablesDto, caller: AuthenticatedUser) {
    return this.withDeliverablesContext(id, caller, async (client, ctx) => {
      const {
        project, snapshot, planning, planningRevisionId, teamConfig, teamRevisionId,
        accounts, team, officialPhases, officialMilestones, officialDeliverables, officialEcs,
      } = ctx;
      const currentSnapshotId = snapshot?.id ?? null;
      const revisions = await this.planningRepo.findDeliverablesRevisions(project.id, true, client);
      const activeTeamRev = teamConfig?.confirmed ?? teamConfig?.draft ?? null;
      if (revisions.confirmed?.id === dto.draftRevision) {
        const setup = await this.planningRepo.findSetupByProjectId(project.id, client);
        const revalidation = evaluateDeliverablesRevalidation({
          confirmed: revisions.confirmed,
          currentSnapshot: snapshot,
          currentPlanningRevisionId: planningRevisionId,
          currentTeamRevisionId: teamRevisionId,
          accounts,
          teamRoles: team,
          activeTeamRev,
          officialEcs,
          managerId: project.manager_id || project.created_by || null,
        });
        return {
          deliverablesConfig: {
            snapshotId: currentSnapshotId,
            planningRevisionId,
            teamRevisionId,
            draft: revisions.draft,
            confirmed: revisions.confirmed,
            revalidation,
          },
          setup,
          wasIdempotent: true,
        };
      }
      if (
        dto.snapshotId !== currentSnapshotId
        || dto.planningRevisionId !== planningRevisionId
        || dto.teamRevisionId !== teamRevisionId
      ) {
        throw new ConflictException(
          'La versión de metodología, planificación o equipo cambió. Recarga el directorio antes de confirmar.',
        );
      }
      const draft = revisions.draft;
      if (!draft || draft.id !== dto.draftRevision || draft.baseVersion !== (revisions.confirmed?.version ?? 0)) {
        throw new ConflictException('La revisión del borrador de entregables ya no está vigente. Recarga antes de confirmar.');
      }
      if (
        draft.snapshotId !== currentSnapshotId
        || draft.planningRevisionId !== planningRevisionId
        || draft.teamRevisionId !== teamRevisionId
      ) {
        throw new ConflictException(
          'El borrador corresponde a otra versión de metodología, planificación o equipo. Guarda nuevamente.',
        );
      }
      const { hash } = validateAndNormalizeDeliverablesConfig({
        project,
        snapshot,
        planning,
        teamConfig,
        teamRoles: team,
        accounts,
        officialPhases,
        officialMilestones,
        officialDeliverables,
        officialEcs,
        items: draft.config.items,
      });
      if (hash !== draft.contentHash) {
        throw new ConflictException('El contenido del borrador requiere una nueva revisión antes de confirmar.');
      }

      const confirmed = await this.planningRepo.confirmDeliverablesDraft(project.id, draft.id, caller.id, client);
      const prerequisitesConfirmed = Boolean(
        snapshot
        && planning?.confirmed
        && teamConfig?.confirmed
        && !teamConfig.revalidation.required,
      );
      const setup = await this.planningRepo.saveSetup(project.id, {
        validation_completed: prerequisitesConfirmed,
        wizard_step: 4,
        last_saved_by: caller.id,
      }, client);
      await this.planningRepo.invalidateGitHubProgressIfNeeded(
        project.id,
        currentSnapshotId,
        confirmed.id,
        client,
      );
      await this.auditDeliverables('PROJECT_DELIV_CONFIRMED', confirmed, caller, client);
      return {
        deliverablesConfig: {
          snapshotId: currentSnapshotId,
          planningRevisionId,
          teamRevisionId,
          draft: null,
          confirmed,
          revalidation: { required: false, reasons: [] },
        },
        setup,
        wasIdempotent: false,
      };
    });
  }

  private async auditDeliverables(
    eventCode: string,
    row: DeliverablesRevision,
    caller: AuthenticatedUser,
    client: pg.PoolClient,
  ) {
    await this.auditService.logEvent({
      eventCode,
      actorUserId: caller.id,
      actorRole: caller.activeRoleId,
      operation: eventCode,
      entityName: 'project_deliverables_revision',
      entityId: row.id,
      projectId: row.projectId,
      resultStatus: 'SUCCESS',
      payloadDiff: {
        snapshotId: row.snapshotId,
        planningRevisionId: row.planningRevisionId,
        teamRevisionId: row.teamRevisionId,
        baseVersion: row.baseVersion,
        version: row.version,
        contentHash: row.contentHash,
        deliverablesCount: row.config.summary.total,
        linkedEcsCount: row.config.summary.linkedEcsCount,
        officialEcsCount: row.config.summary.officialEcsCount,
        candidateEcsCount: row.config.summary.suggestedEcsCount + row.config.summary.newCandidateEcsCount,
      },
    }, client);
  }

  async saveDraftProgress(
    projectIdOrCode: string,
    dto: SaveDraftProgressDto,
    callerUser: AuthenticatedUser
  ): Promise<ProjectSetupEntity> {
    if (dto.draftPayload && ['team', 'teamDraft', 'team_completed'].some((key) => Object.hasOwn(dto.draftPayload!, key))) {
      throw new BadRequestException('Guarda la configuración del equipo mediante teamDraft y confirma el Paso 2.');
    }
    if (dto.draftPayload && ['deliverables', 'deliverablesDraft', 'validation_completed'].some((key) => Object.hasOwn(dto.draftPayload!, key))) {
      throw new BadRequestException('Guarda la configuración de entregables mediante deliverablesDraft y confirma el Paso 4.');
    }
    if (
      dto.draftPayload &&
      ['github', 'githubDraft', 'githubConfig', 'github_completed', 'githubIntegration', 'wizard_completed'].some((key) =>
        Object.hasOwn(dto.draftPayload!, key),
      )
    ) {
      throw new BadRequestException('Guarda y confirma la configuración Git desde el flujo versionado de GitHub.');
    }
    const isMethodologyDraft = dto.draftPayload && Object.hasOwn(dto.draftPayload, 'mimcp');
    const project = await (isMethodologyDraft
      ? this.getAuthorizedMethodologyProject(projectIdOrCode, callerUser)
      : this.getAuthorizedProject(projectIdOrCode, callerUser));
    await this.assertAdminOrManager(project, callerUser);

    if (isMethodologyDraft || (dto.wizardStep ?? 0) > 3) {
      return this.db.transaction(async (client) => {
        const locked = await this.lockMethodologyProject(project, client);
        const existing = await this.planningRepo.findMethodologyByProjectId(locked.id, client ?? undefined);
        if (isMethodologyDraft) {
          await this.assertMethodologyConfigAuthorization(locked, callerUser, true, Boolean(existing), client ?? undefined);
        }
        const planning = (dto.wizardStep ?? 0) > 3 && client && await this.planningRepo.hasPlanningRevisions(client) && existing?.current_snapshot_id
          ? await this.planningRepo.findPlanning(existing.current_snapshot_id, false, client) : null;
        if ((dto.wizardStep ?? 0) > 3 && client && await this.planningRepo.hasPlanningRevisions(client)) {
          if (!planning?.confirmed) throw new ConflictException('Confirma la planificación antes de avanzar al Paso 4.');
        }
        if ((dto.wizardStep ?? 0) > 4 && client && await this.planningRepo.hasTeamRevisions(client)) {
          const [accounts, team] = await Promise.all([
            locked.organization_id ? this.usersRepo.findProjectDirectoryAccounts(locked.organization_id, locked.id, client) : [],
            this.planningRepo.findTeamRolesByProjectId(locked.id, client),
          ]);
          const teamConfig = await this.loadTeamConfigurationState({
            project: locked,
            snapshotId: existing?.current_snapshot_id ?? null,
            planningRevisionId: planning?.confirmed?.id ?? planning?.draft?.id ?? null,
            accounts,
            team,
            includeDraft: false,
            client,
          });
          if (!teamConfig?.confirmed || teamConfig.revalidation.required) {
            throw new ConflictException('Confirma y revalida el equipo del Paso 2 antes de avanzar.');
          }
        }
        return this.persistDraftProgress(locked.id, dto, callerUser, client);
      });
    }

    return this.persistDraftProgress(project.id, dto, callerUser);
  }

  private async persistDraftProgress(
    projectId: string, dto: SaveDraftProgressDto, callerUser: AuthenticatedUser, client?: pg.PoolClient | null,
  ): Promise<ProjectSetupEntity> {
    const setup = await this.planningRepo.saveSetup(projectId, {
      wizard_step: dto.wizardStep,
      draft_payload: dto.draftPayload,
      last_saved_by: callerUser.id,
    }, client);

    await this.auditService.logEvent({
      eventCode: 'PROJECT_DRAFT_PROGRESS_SAVED',
      actorUserId: callerUser.id,
      actorRole: callerUser.activeRoleId,
      operation: 'SAVE_DRAFT_PROGRESS',
      entityName: 'project_setup',
      entityId: setup.id,
      projectId,
      resultStatus: 'SUCCESS',
      payloadDiff: {
        wizardStep: setup.wizard_step,
        savedBy: callerUser.code,
      },
    }, client);

    return setup;
  }
}
