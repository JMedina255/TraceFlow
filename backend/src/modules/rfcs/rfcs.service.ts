import {
  Injectable,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
  ConflictException,
  PreconditionFailedException,
  ServiceUnavailableException,
  Inject,
  Optional,
  forwardRef,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import type pg from 'pg';
import { RfcsRepository, RfcEntity } from './rfcs.repository.js';
import { ProjectsRepository, type ProjectEntity } from '../projects/projects.repository.js';
import { ProjectPlanningRepository } from '../projects/project-planning.repository.js';
import { OrganizationsRepository } from '../organizations/organizations.repository.js';
import { GitHubRepository } from '../github/github.repository.js';
import { AuditService } from '../audit/audit.service.js';
import { DatabaseService } from '../../database/database.service.js';
import { CreateRfcDto } from './dtos/create-rfc.dto.js';
import type {
  CastCcbVoteDto,
  CreateImpactAssessmentDto,
  MinorAuthorizationDto,
  ResolveCcbDto,
  ResubmitRfcDto,
  ReviewRfcDto,
} from './dtos/rfc-workflow.dto.js';
import type { AuthenticatedUser } from '../../common/types/index.js';

@Injectable()
export class RfcsService {
  constructor(
    @Inject(RfcsRepository) private readonly rfcsRepo: RfcsRepository,
    @Inject(ProjectsRepository) private readonly projectsRepo: ProjectsRepository,
    @Inject(AuditService) private readonly auditService: AuditService,
    @Optional() @Inject(OrganizationsRepository) private readonly orgRepo?: OrganizationsRepository,
    @Optional() @Inject(DatabaseService) private readonly db?: DatabaseService,
    @Optional() @Inject(forwardRef(() => GitHubRepository)) private readonly githubRepo?: GitHubRepository,
    @Optional() @Inject(ProjectPlanningRepository) private readonly planningRepo?: ProjectPlanningRepository,
  ) {}

  private isPostgresMode(): boolean {
    if (this.db) {
      return this.db.getDatabaseMode() === 'postgres';
    }
    const mode = process.env.DATABASE_MODE;
    return mode === 'postgres' || (!mode && Boolean(process.env.DATABASE_URL));
  }

  private ensureAuthDependency(): OrganizationsRepository {
    if (this.isPostgresMode() && !this.orgRepo) {
      throw new ServiceUnavailableException(
        '[AUTH-ERR / H02-VF] Dependencia de autorización organizacional (OrganizationsRepository) no disponible en modo PostgreSQL.'
      );
    }
    return this.orgRepo!;
  }

  private async runTx<T>(fn: (client: pg.PoolClient | null) => Promise<T>): Promise<T> {
    const canTransact =
      this.db &&
      this.isPostgresMode() &&
      (typeof (this.db as any).isDatabaseConnected !== 'function' || (this.db as any).isDatabaseConnected());
    if (canTransact && this.db) {
      return this.db.transaction(fn);
    }
    return fn(null);
  }

  private async hasUserProjectAccess(user: AuthenticatedUser, projectId: string, projectCode?: string): Promise<boolean> {
    if (
      user.assignedProjectIds.includes(projectId) ||
      (Boolean(projectCode) && user.assignedProjectIds.includes(projectCode!))
    ) {
      return true;
    }
    if (typeof (this.projectsRepo as any).findUserProjectAssignments === 'function') {
      const dynamicIds: string[] = await (this.projectsRepo as any).findUserProjectAssignments(user.id);
      if (dynamicIds.includes(projectId)) return true;
    }
    return false;
  }

  async verifyProjectDa04Active(project: ProjectEntity, isPostgres: boolean): Promise<void> {
    return this.assertProjectDa04Active(project, isPostgres);
  }

  private async assertProjectDa04Active(project: ProjectEntity, isPostgres: boolean): Promise<void> {
    const statusUpper = (project.status || '').toUpperCase();
    if (isPostgres) {
      const allowMockActivation =
        process.env.NODE_ENV === 'test' && process.env.ALLOW_MOCK_GITHUB_ACTIVATION === 'true';
      if (!allowMockActivation) {
        if (!this.githubRepo || !this.planningRepo) {
          throw new ForbiddenException(
            `Operación rechazada (DA-04 / RN-12): El proyecto '${project.code}' no dispone de una integración GitHub validada. ` +
              `Verificación DA-04 no disponible para estado '${project.status}'.`,
          );
        }
        if (statusUpper !== 'ACTIVO') {
          throw new ForbiddenException({
            code: 'DA04_PROJECT_NOT_ACTIVE',
            message:
              `Operación rechazada (DA-04 / RN-12): El proyecto '${project.code}' no dispone de una integración GitHub validada ` +
              `ni activación SCM formal (estado actual: '${project.status}'). Debe activarse formalmente a ACTIVO.`,
          });
        }
        const [setup, integration] = await Promise.all([
          this.planningRepo.findSetupByProjectId(project.id),
          this.githubRepo.findByProjectId(project.id),
        ]);
        if (!integration || integration.validation_status !== 'VALIDATED') {
          throw new ForbiddenException({
            code: 'DA04_GITHUB_UNLINKED_OR_INVALID',
            message:
              `Operación rechazada (DA-04 / RN-12): El proyecto '${project.code}' no dispone de una integración GitHub validada ` +
              `(estado del vínculo: '${integration?.validation_status || 'SIN_VINCULO'}').`,
          });
        }
        const installation = project.organization_id
          ? await this.githubRepo.findInstallationByOrgAndId(
              project.organization_id,
              Number(integration.installation_id),
            )
          : null;
        if (!installation || installation.status !== 'ACTIVE') {
          throw new ForbiddenException({
            code: 'DA04_INSTALLATION_INACTIVE',
            message: `Operación rechazada (DA-04 / RN-12): La instalación GitHub asociada al proyecto '${project.code}' no está activa.`,
          });
        }
        const hasRevisions = await this.githubRepo.hasGitHubConfigRevisions();
        const revisions = hasRevisions ? await this.githubRepo.findGitConfigRevisions(project.id, false) : null;
        const confirmedGit = revisions?.confirmed;
        const hasLiveConfirmation = confirmedGit
          ? await this.githubRepo.hasLiveGitConfigConfirmation(confirmedGit, integration.id)
          : false;
        if (!confirmedGit || confirmedGit.githubIntegrationId !== integration.id || !hasLiveConfirmation) {
          throw new ForbiddenException({
            code: 'DA04_LIVE_CONFIRMATION_REQUIRED',
            message: `Operación rechazada (DA-04 / RN-12): El proyecto '${project.code}' no cuenta con confirmación live vigente del vínculo GitHub (anti-simulación).`,
          });
        }
        const da04Persisted = Boolean(
          setup?.wizard_completed &&
            setup?.validation_completed &&
            setup?.github_completed &&
            setup?.draft_payload?.da04?.da04Confirmed === true,
        );
        if (!da04Persisted) {
          throw new ForbiddenException({
            code: 'DA04_ACTIVATION_RECORD_REQUIRED',
            message: `Operación rechazada (DA-04 / RN-12): El proyecto '${project.code}' carece de acreditación DA-04 vigente de activación SCM.`,
          });
        }
      }
    }
    if (statusUpper !== 'ACTIVE' && statusUpper !== 'ACTIVO') {
      throw new ForbiddenException(
        `Operación rechazada (RN-12 / RN-13): No se pueden operar solicitudes de cambio en proyectos con estado '${project.status}'.`,
      );
    }
  }

  private async assertRfcWriteContext(idOrCode: string, user: AuthenticatedUser): Promise<{ rfc: RfcEntity; project: ProjectEntity }> {
    if (user.activeRoleId === 'PU-08') {
      throw new ForbiddenException('Violación SoD: El Administrador del Sistema (PU-08) no opera sobre expedientes RFC.');
    }
    const isPostgres = this.isPostgresMode();
    if (isPostgres && !this.orgRepo) {
      throw new ServiceUnavailableException(
        '[AUTH-ERR / H02-VF] Dependencia de autorización organizacional (OrganizationsRepository) no disponible en modo PostgreSQL.',
      );
    }
    const rfc = await this.rfcsRepo.findByIdOrCode(idOrCode);
    if (!rfc) {
      throw new NotFoundException(`Expediente de RFC '${idOrCode}' no encontrado.`);
    }
    const project = await this.projectsRepo.findByIdOrCode(rfc.project_id);
    if (!project) {
      throw new NotFoundException(`El proyecto asociado a la RFC '${rfc.code}' no existe.`);
    }
    if (isPostgres && !project.organization_id) {
      throw new ForbiddenException(`Operación rechazada (DA-02): El proyecto '${project.code}' carece de organización válida.`);
    }
    if (this.orgRepo && project.organization_id) {
      const member = await this.orgRepo.findMember(project.organization_id, user.id);
      if (!member || member.status !== 'ACTIVE') {
        throw new ForbiddenException(
          `Acceso denegado (DA-06): El usuario '${user.code}' no tiene membresía activa en la organización del proyecto.`,
        );
      }
    }
    const hasAccess = await this.hasUserProjectAccess(user, project.id, project.code);
    if (!hasAccess) {
      throw new ForbiddenException(`Aislamiento multitenant: El usuario '${user.code}' no está asignado al proyecto '${project.code}'.`);
    }
    await this.assertProjectDa04Active(project, isPostgres);
    return { rfc, project };
  }

  private isRequesterOwner(rfc: RfcEntity, user: AuthenticatedUser): boolean {
    return (
      rfc.requested_by === user.id ||
      rfc.requested_by === user.code ||
      (Boolean(rfc.requester_code) && rfc.requester_code === user.code)
    );
  }

  async getRfcsForUser(user: AuthenticatedUser, projectId?: string): Promise<RfcEntity[]> {
    const isPostgres = this.isPostgresMode();
    if (isPostgres && !this.orgRepo) {
      throw new ServiceUnavailableException(
        '[AUTH-ERR / H02-VF] Dependencia de autorización organizacional (OrganizationsRepository) no disponible en modo PostgreSQL.'
      );
    }

    const all = await this.rfcsRepo.findAll();

    let activeOrgIds: Set<string> | null = null;
    if (this.orgRepo) {
      const activeOrgs = await this.orgRepo.findOrganizationsForUser(user.id);
      activeOrgIds = new Set(activeOrgs.map((o) => o.id));
    }

    const dynamicAssignments =
      typeof (this.projectsRepo as any).findUserProjectAssignments === 'function'
        ? await (this.projectsRepo as any).findUserProjectAssignments(user.id)
        : [];
    const assignedSet = new Set([...user.assignedProjectIds, ...dynamicAssignments]);

    const filtered: RfcEntity[] = [];
    for (const rfc of all) {
      const projectMatches =
        assignedSet.has(rfc.project_id) ||
        (Boolean(rfc.project_code) && assignedSet.has(rfc.project_code!));
      if (!projectMatches) continue;

      if (projectId && rfc.project_id !== projectId && rfc.project_code !== projectId) continue;

      if (this.orgRepo) {
        const prj = await this.projectsRepo.findByIdOrCode(rfc.project_id);
        if (isPostgres && (!prj || !prj.organization_id)) {
          continue;
        }
        if (prj && prj.organization_id) {
          if (activeOrgIds && !activeOrgIds.has(prj.organization_id)) {
            continue;
          }
          const member = await this.orgRepo.findMember(prj.organization_id, user.id);
          if (!member || member.status !== 'ACTIVE') {
            continue;
          }
        }
      }

      if (user.activeRoleId === 'PU-01') {
        if (!this.isRequesterOwner(rfc, user)) {
          continue;
        }
      }

      filtered.push(rfc);
    }

    return filtered;
  }

  async getRfcById(idOrCode: string, user: AuthenticatedUser): Promise<RfcEntity> {
    if (user.activeRoleId === 'PU-08') {
      throw new ForbiddenException('Violación SoD: El Administrador del Sistema (PU-08) no accede a expedientes RFC.');
    }
    const isPostgres = this.isPostgresMode();
    if (isPostgres && !this.orgRepo) {
      throw new ServiceUnavailableException(
        '[AUTH-ERR / H02-VF] Dependencia de autorización organizacional (OrganizationsRepository) no disponible en modo PostgreSQL.'
      );
    }

    const rfc = await this.rfcsRepo.findByIdOrCode(idOrCode);
    if (!rfc) {
      throw new NotFoundException(`Expediente de RFC '${idOrCode}' no encontrado.`);
    }

    const hasProjectAccess = await this.hasUserProjectAccess(user, rfc.project_id, rfc.project_code);
    if (!hasProjectAccess) {
      throw new ForbiddenException(`Acceso no autorizado al proyecto de la RFC '${rfc.code}'.`);
    }

    if (this.orgRepo) {
      const prj = await this.projectsRepo.findByIdOrCode(rfc.project_id);
      if (isPostgres && (!prj || !prj.organization_id)) {
        throw new ForbiddenException(
          `Operación rechazada (DA-02): El proyecto de la RFC '${rfc.code}' no cuenta con una organización válida asignada.`
        );
      }
      if (prj && prj.organization_id) {
        const member = await this.orgRepo.findMember(prj.organization_id, user.id);
        if (!member || member.status !== 'ACTIVE') {
          throw new ForbiddenException(
            `Acceso denegado (DA-06): El usuario '${user.code}' no es miembro activo de la organización propietaria del proyecto. Estado de membresía: '${member?.status || 'NO_MIEMBRO'}'.`
          );
        }
      }
    }

    if (user.activeRoleId === 'PU-01' && !this.isRequesterOwner(rfc, user)) {
      throw new ForbiddenException(
        `Acceso denegado (Ownership SoD): El solicitante '${user.code}' solo puede consultar sus propios expedientes.`
      );
    }

    const workflow = await this.rfcsRepo.findWorkflowDetails(rfc);
    return {
      ...rfc,
      impact_assessment: workflow.impactAssessment,
      minor_authorizations: workflow.minorAuthorizations,
      ccb: workflow.ccb,
      change_order: workflow.changeOrder ?? null,
      history: workflow.history,
    };
  }

  async createRfc(dto: CreateRfcDto, user: AuthenticatedUser, ipAddress?: string, userAgent?: string): Promise<RfcEntity> {
    const isPostgres = this.isPostgresMode();
    if (isPostgres && !this.orgRepo) {
      throw new ServiceUnavailableException(
        '[AUTH-ERR / H02-VF] Dependencia de autorización organizacional (OrganizationsRepository) no disponible en modo PostgreSQL.'
      );
    }

    // 1. Regla SoD-CU-04: Exclusivo Solicitante (PU-01)
    if (user.activeRoleId !== 'PU-01') {
      throw new ForbiddenException(
        `Violación de SoD (CU-04 / RN-01): Solo el Solicitante (PU-01) está facultado para emitir solicitudes de cambio. Rol activo actual: '${user.activeRoleId}'.`
      );
    }

    // 2. Validación de existencia del proyecto
    const project = await this.projectsRepo.findByIdOrCode(dto.projectId);
    if (!project) {
      throw new NotFoundException(`El proyecto '${dto.projectId}' no existe.`);
    }

    // H02-VF / DA-02: Rechazar proyectos sin organización válida en modo PostgreSQL
    if (isPostgres && !project.organization_id) {
      throw new ForbiddenException(
        `Operación rechazada (DA-02): El proyecto '${project.code}' no tiene una organización válida asignada.`
      );
    }

    // H02-VF / DA-06: Validar membresía activa en la organización propietaria del proyecto
    if (this.orgRepo && project.organization_id) {
      const member = await this.orgRepo.findMember(project.organization_id, user.id);
      if (!member || member.status !== 'ACTIVE') {
        throw new ForbiddenException(
          `Acceso denegado (DA-06): El usuario '${user.code}' no es miembro activo de la organización propietaria del proyecto. Estado de membresía: '${member?.status || 'NO_MIEMBRO'}'.`
        );
      }
    }

    // 3. Salvaguarda de Gobernanza SCM (DA-04 / RN-12 / ACT-09):
    // En modo PostgreSQL, la creación de RFC requiere:
    //  a) Estado formal ACTIVO (excluyendo 'ACTIVE' heredado no activado)
    //  b) Acreditación DA-04 persistida en project_setup (wizard_completed, validation_completed, github_completed, da04Confirmed)
    //  c) Integración GitHub vigente en estado VALIDATED + revisión live confirmada + instalación ACTIVE
    // La ruta heredada ALLOW_MOCK_GITHUB_ACTIVATION solo existe en NODE_ENV === 'test' para pruebas de bypass históricas.
    const statusUpper = (project.status || '').toUpperCase();
    if (isPostgres) {
      const allowMockActivation =
        process.env.NODE_ENV === 'test' && process.env.ALLOW_MOCK_GITHUB_ACTIVATION === 'true';
      if (!allowMockActivation) {
        if (!this.githubRepo || !this.planningRepo) {
          throw new ForbiddenException(
            `Operación rechazada (DA-04 / RN-12): El proyecto '${project.code}' no dispone de una integración GitHub validada. ` +
              `Verificación DA-04 no disponible para estado '${project.status}'.`
          );
        }

        if (statusUpper !== 'ACTIVO') {
          throw new ForbiddenException({
            code: 'DA04_PROJECT_NOT_ACTIVE',
            message:
              `Operación rechazada (DA-04 / RN-12): El proyecto '${project.code}' no dispone de una integración GitHub validada ` +
              `ni activación SCM formal (estado actual: '${project.status}'). Debe activarse formalmente a ACTIVO.`,
          });
        }

        const [setup, integration] = await Promise.all([
          this.planningRepo.findSetupByProjectId(project.id),
          this.githubRepo.findByProjectId(project.id),
        ]);

        if (!integration || integration.validation_status !== 'VALIDATED') {
          throw new ForbiddenException({
            code: 'DA04_GITHUB_UNLINKED_OR_INVALID',
            message:
              `Operación rechazada (DA-04 / RN-12): El proyecto '${project.code}' no dispone de una integración GitHub validada ` +
              `(estado del vínculo: '${integration?.validation_status || 'SIN_VINCULO'}').`,
          });
        }

        const installation = project.organization_id
          ? await this.githubRepo.findInstallationByOrgAndId(
              project.organization_id,
              Number(integration.installation_id),
            )
          : null;
        if (!installation || installation.status !== 'ACTIVE') {
          throw new ForbiddenException({
            code: 'DA04_INSTALLATION_INACTIVE',
            message:
              `Operación rechazada (DA-04 / RN-12): La instalación GitHub asociada al proyecto '${project.code}' no está activa.`,
          });
        }

        const hasRevisions = await this.githubRepo.hasGitHubConfigRevisions();
        const revisions = hasRevisions ? await this.githubRepo.findGitConfigRevisions(project.id, false) : null;
        const confirmedGit = revisions?.confirmed;
        const hasLiveConfirmation = confirmedGit
          ? await this.githubRepo.hasLiveGitConfigConfirmation(confirmedGit, integration.id)
          : false;
        if (!confirmedGit || confirmedGit.githubIntegrationId !== integration.id || !hasLiveConfirmation) {
          throw new ForbiddenException({
            code: 'DA04_LIVE_CONFIRMATION_REQUIRED',
            message:
              `Operación rechazada (DA-04 / RN-12): El proyecto '${project.code}' no cuenta con confirmación live vigente del vínculo GitHub (anti-simulación).`,
          });
        }

        const da04Persisted = Boolean(
          setup?.wizard_completed &&
            setup?.validation_completed &&
            setup?.github_completed &&
            setup?.draft_payload?.da04?.da04Confirmed === true,
        );
        if (!da04Persisted) {
          throw new ForbiddenException({
            code: 'DA04_ACTIVATION_RECORD_REQUIRED',
            message:
              `Operación rechazada (DA-04 / RN-12): El proyecto '${project.code}' carece de acreditación DA-04 vigente de activación SCM.`,
          });
        }
      }
    }

    // 4. Reglas SCM de Ciclo de Vida (RN-12 / RN-13): Escritura restringida exclusivamente a proyectos ACTIVO
    if (statusUpper !== 'ACTIVE' && statusUpper !== 'ACTIVO') {
      throw new ForbiddenException(
        `Operación rechazada (RN-12 / RN-13): No se pueden crear solicitudes de cambio en proyectos con estado '${project.status}'. El proyecto debe estar ACTIVO con integración GitHub validada.`
      );
    }

    // 5. Validación de asignación del proyecto
    const hasProjectAccess =
      user.assignedProjectIds.includes(project.code) || user.assignedProjectIds.includes(project.id);
    if (!hasProjectAccess) {
      throw new ForbiddenException(
        `Aislamiento multitenant: El usuario '${user.code}' no tiene asignado el proyecto '${project.code}'.`
      );
    }

    // 5. Validación del Elemento de Configuración (ECS)
    const ecs = await this.rfcsRepo.findEcsByIdOrCode(dto.targetEcsId);
    if (!ecs) {
      throw new NotFoundException(`El Elemento de Configuración (ECS) '${dto.targetEcsId}' no existe.`);
    }

    // 6. Blindaje contra contaminación entre proyectos: El ECS debe pertenecer al mismo proyecto
    const ecsProjectMatches =
      ecs.project_id === project.id || ecs.project_id === project.code || (ecs as any).project_code === project.code;
    if (!ecsProjectMatches) {
      throw new BadRequestException(
        `Violación de Integridad: El ECS '${ecs.code}' pertenece a un proyecto distinto (${ecs.project_id}) al especificado (${project.code}).`
      );
    }

    const id = crypto.randomUUID();
    const code = await this.rfcsRepo.getNextCode();
    const now = new Date().toISOString();

    const entity: RfcEntity = {
      id,
      code,
      project_id: project.code,
      target_ecs_id: ecs.id,
      target_ecs_code: ecs.code,
      title: dto.title.trim(),
      description: dto.description.trim(),
      justification: dto.justification.trim(),
      priority: dto.priority,
      classification: 'PENDIENTE',
      status: 'REGISTRADA',
      requested_by: user.code,
      requester_name: user.fullName,
      created_at: now,
      updated_at: now,
    };

    const saved = await this.runTx(async (client) => {
      const created = await this.rfcsRepo.create(entity, client);
      await this.auditService.logEvent(
        {
          eventCode: 'EVT-RFC-CREATED',
          actorUserId: user.id,
          actorRole: user.activeRoleId,
          operation: 'REGISTRAR_RFC_CU04',
          entityName: 'change_request',
          entityId: created.id,
          projectId: project.code,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            rfcId: created.id,
            code: created.code,
            title: created.title,
            priority: created.priority,
            targetEcsCode: ecs.code,
            status: created.status,
          },
          ipAddress,
          userAgent,
        },
        client ?? undefined,
      );
      return created;
    });

    return saved;
  }

  // =========================================================================
  // RFC-01 (CU-05) · ADMISIÓN, OBSERVACIÓN, DESESTIMACIÓN Y SUBSANACIÓN
  // =========================================================================

  async reviewRfc(
    idOrCode: string,
    dto: ReviewRfcDto,
    user: AuthenticatedUser,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<RfcEntity> {
    if (user.activeRoleId !== 'PU-02') {
      throw new ForbiddenException(
        `Violación RBAC/SoD (CU-05): Solo el Analista/Gestor SCM (PU-02) puede admitir, observar o desestimar RFCs. Rol activo: '${user.activeRoleId}'.`,
      );
    }
    const { rfc, project } = await this.assertRfcWriteContext(idOrCode, user);
    if (this.isRequesterOwner(rfc, user)) {
      throw new ForbiddenException('Violación SoD (CU-05): El solicitante no puede evaluar ni admitir su propia RFC.');
    }
    if (rfc.status !== 'REGISTRADA') {
      throw new ConflictException(
        `Transición no permitida (TB-07 / CU-05): La RFC '${rfc.code}' se encuentra en estado '${rfc.status}' y requiere estado 'REGISTRADA'.`,
      );
    }

    const notes = dto.notes?.trim() || '';
    if ((dto.decision === 'OBSERVE' || dto.decision === 'DISMISS') && notes.length < 10) {
      throw new BadRequestException(
        dto.decision === 'OBSERVE'
          ? 'El pliego de observaciones requiere al menos 10 caracteres descriptivos.'
          : 'El motivo de desestimación requiere al menos 10 caracteres.',
      );
    }

    const nextStatus =
      dto.decision === 'ADMIT' ? 'CLASIFICADA' : dto.decision === 'OBSERVE' ? 'EN_SUBSANACION' : 'DESESTIMADA';
    const eventCode =
      dto.decision === 'ADMIT' ? 'EVT-RFC-ADMITTED' : dto.decision === 'OBSERVE' ? 'EVT-RFC-OBSERVED' : 'EVT-RFC-DISMISSED';

    await this.runTx(async (client) => {
      await this.rfcsRepo.updateChangeRequest(
        rfc.id,
        {
          status: nextStatus,
          observations: dto.decision === 'OBSERVE' ? notes : dto.decision === 'ADMIT' ? notes || null : undefined,
          rejectionReason: dto.decision === 'DISMISS' ? notes : undefined,
          close: dto.decision === 'DISMISS',
        },
        client,
      );

      await this.auditService.logEvent(
        {
          eventCode,
          actorUserId: user.id,
          actorRole: user.activeRoleId,
          operation: `CU05_REVIEW_${dto.decision}`,
          entityName: 'change_request',
          entityId: rfc.id,
          projectId: project.id,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            rfcId: rfc.id,
            code: rfc.code,
            previousStatus: rfc.status,
            newStatus: nextStatus,
            decision: dto.decision,
            reason: notes || 'Admisión formal CU-05',
          },
          ipAddress,
          userAgent,
        },
        client ?? undefined,
      );
    });

    return this.getRfcById(rfc.id, user);
  }

  async resubmitRfc(
    idOrCode: string,
    dto: ResubmitRfcDto,
    user: AuthenticatedUser,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<RfcEntity> {
    if (user.activeRoleId !== 'PU-01') {
      throw new ForbiddenException(
        `Violación RBAC/SoD (CU-04.1): Solo el Solicitante (PU-01) puede subsanar o retirar su solicitud.`,
      );
    }
    const { rfc, project } = await this.assertRfcWriteContext(idOrCode, user);
    if (!this.isRequesterOwner(rfc, user)) {
      throw new ForbiddenException('Ownership SoD: Solo el solicitante titular puede subsanar esta RFC.');
    }
    if (rfc.status !== 'EN_SUBSANACION') {
      throw new ConflictException(
        `Transición no permitida: La RFC '${rfc.code}' está en estado '${rfc.status}' y solo puede subsanarse desde 'EN_SUBSANACION'.`,
      );
    }

    const action = dto.action ?? 'RESUBMIT';
    if (action === 'WITHDRAW') {
      const reason = dto.notes?.trim() || '';
      if (reason.length < 10) {
        throw new BadRequestException('El motivo de retiro voluntario requiere al menos 10 caracteres.');
      }
      await this.runTx(async (client) => {
        await this.rfcsRepo.updateChangeRequest(
          rfc.id,
          { status: 'DESESTIMADA', rejectionReason: `Desistimiento de Solicitante: ${reason}`, close: true },
          client,
        );
        await this.auditService.logEvent(
          {
            eventCode: 'EVT-RFC-DISMISSED',
            actorUserId: user.id,
            actorRole: user.activeRoleId,
            operation: 'CU04_1_WITHDRAW_RFC',
            entityName: 'change_request',
            entityId: rfc.id,
            projectId: project.id,
            resultStatus: 'SUCCESS',
            payloadDiff: { rfcId: rfc.id, code: rfc.code, previousStatus: rfc.status, newStatus: 'DESESTIMADA', reason },
            ipAddress,
            userAgent,
          },
          client ?? undefined,
        );
      });
      return this.getRfcById(rfc.id, user);
    }

    let nextEcsId = rfc.target_ecs_id;
    if (dto.targetEcsId && dto.targetEcsId.trim() !== rfc.target_ecs_id) {
      const ecs = await this.rfcsRepo.findEcsByIdOrCode(dto.targetEcsId.trim());
      if (!ecs) {
        throw new NotFoundException(`El ECS '${dto.targetEcsId}' no existe.`);
      }
      const sameProj = ecs.project_id === project.id || ecs.project_id === project.code || (ecs as any).project_code === project.code;
      if (!sameProj) {
        throw new BadRequestException(`El ECS '${ecs.code}' no pertenece al proyecto '${project.code}'.`);
      }
      nextEcsId = ecs.id;
    }

    await this.runTx(async (client) => {
      await this.rfcsRepo.updateChangeRequest(
        rfc.id,
        {
          title: dto.title?.trim(),
          description: dto.description?.trim(),
          justification: dto.justification?.trim(),
          priority: dto.priority,
          targetEcsId: nextEcsId,
          observations: null,
          status: 'REGISTRADA',
        },
        client,
      );
      await this.auditService.logEvent(
        {
          eventCode: 'EVT-RFC-RESUBMITTED',
          actorUserId: user.id,
          actorRole: user.activeRoleId,
          operation: 'CU04_1_RESUBMIT_RFC',
          entityName: 'change_request',
          entityId: rfc.id,
          projectId: project.id,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            rfcId: rfc.id,
            code: rfc.code,
            previousStatus: rfc.status,
            newStatus: 'REGISTRADA',
            reason: dto.notes?.trim() || 'Subsanación formal remitida por PU-01',
          },
          ipAddress,
          userAgent,
        },
        client ?? undefined,
      );
    });

    return this.getRfcById(rfc.id, user);
  }

  // =========================================================================
  // RFC-02 (CU-06) · ANÁLISIS DE IMPACTO TÉCNICO Y CLASIFICACIÓN
  // =========================================================================

  async submitImpactAssessment(
    idOrCode: string,
    dto: CreateImpactAssessmentDto,
    user: AuthenticatedUser,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<RfcEntity> {
    if (user.activeRoleId !== 'PU-03') {
      throw new ForbiddenException(
        `Violación RBAC/SoD (CU-06): Solo el Arquitecto / Especialista Técnico (PU-03) puede emitir el Informe Técnico de Impacto.`,
      );
    }
    const { rfc, project } = await this.assertRfcWriteContext(idOrCode, user);
    if (this.isRequesterOwner(rfc, user)) {
      throw new ForbiddenException('Violación SoD (CU-06 / SoD-01): El solicitante no puede evaluar el impacto técnico de su propia RFC.');
    }
    if (rfc.status !== 'CLASIFICADA' && rfc.status !== 'EN_ANALISIS_TECNICO') {
      throw new ConflictException(
        `Transición no permitida (CU-06): La RFC '${rfc.code}' debe estar en estado 'CLASIFICADA' o 'EN_ANALISIS_TECNICO' (actual: '${rfc.status}').`,
      );
    }

    const existingDetails = await this.rfcsRepo.findWorkflowDetails(rfc);
    if (existingDetails.impactAssessment) {
      throw new ConflictException(`La RFC '${rfc.code}' ya cuenta con un Informe Técnico de Impacto emitido.`);
    }

    const validatedEcsIds: string[] = [];
    for (const rawId of [...new Set(dto.affectedEcsIds)]) {
      const ecs = await this.rfcsRepo.findEcsByIdOrCode(rawId);
      if (!ecs) {
        throw new BadRequestException(`El ECS '${rawId}' indicado en el análisis no existe.`);
      }
      const sameProj = ecs.project_id === project.id || ecs.project_id === project.code || (ecs as any).project_code === project.code;
      if (!sameProj) {
        throw new BadRequestException(`El ECS '${ecs.code}' pertenece a otro proyecto.`);
      }
      validatedEcsIds.push(ecs.id);
    }

    const assessmentId = crypto.randomUUID();
    await this.runTx(async (client) => {
      await this.rfcsRepo.insertImpactAssessment(
        {
          id: assessmentId,
          rfcId: rfc.id,
          architectId: user.id,
          classification: dto.classification,
          architectureImpact: dto.architectureImpact.trim(),
          dependenciesImpact: dto.dependenciesImpact?.trim() || null,
          affectedEcsIds: validatedEcsIds,
          effortHours: dto.effortHours,
          estimatedCost: dto.estimatedCost,
          estimatedDays: dto.estimatedDays,
          technicalRisk: dto.technicalRisk,
          scopeAffected: Boolean(dto.scopeAffected),
          scheduleAffected: Boolean(dto.scheduleAffected),
          costAffected: Boolean(dto.costAffected),
        },
        client,
      );

      await this.rfcsRepo.updateChangeRequest(
        rfc.id,
        {
          classification: dto.classification,
          status: 'EN_EVALUACION',
        },
        client,
      );

      await this.auditService.logEvent(
        {
          eventCode: 'EVT-RFC-IMPACT-ASSESSED',
          actorUserId: user.id,
          actorRole: user.activeRoleId,
          operation: 'CU06_IMPACT_ASSESSMENT',
          entityName: 'impact_assessment',
          entityId: assessmentId,
          projectId: project.id,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            rfcId: rfc.id,
            code: rfc.code,
            previousStatus: rfc.status,
            newStatus: 'EN_EVALUACION',
            classification: dto.classification,
            technicalRisk: dto.technicalRisk,
            effortHours: dto.effortHours,
            estimatedCost: dto.estimatedCost,
            estimatedDays: dto.estimatedDays,
            affectedEcsCount: validatedEcsIds.length,
          },
          ipAddress,
          userAgent,
        },
        client ?? undefined,
      );
    });

    return this.getRfcById(rfc.id, user);
  }

  // =========================================================================
  // RFC-03 (CU-30) · AUTORIZACIÓN DELEGADA CAMBIO MENOR (DOBLE LLAVE)
  // =========================================================================

  async submitMinorAuthorization(
    idOrCode: string,
    dto: MinorAuthorizationDto,
    user: AuthenticatedUser,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<RfcEntity> {
    if (user.activeRoleId !== 'PU-02' && user.activeRoleId !== 'PU-03') {
      throw new ForbiddenException(
        `Violación RBAC/SoD (CU-30): La Doble Llave delegada exige perfil Gestor (PU-02) o Arquitecto (PU-03). Rol activo: '${user.activeRoleId}'.`,
      );
    }
    const { rfc, project } = await this.assertRfcWriteContext(idOrCode, user);
    if (this.isRequesterOwner(rfc, user)) {
      throw new ForbiddenException('Violación SoD (CU-30 / SoD-01): El solicitante no puede autoautorizar su propia RFC.');
    }
    if (rfc.status !== 'EN_EVALUACION') {
      throw new ConflictException(
        `Transición no permitida (CU-30): La RFC '${rfc.code}' debe estar en 'EN_EVALUACION' (actual: '${rfc.status}').`,
      );
    }
    if (rfc.classification !== 'CAMBIO_MENOR') {
      throw new ConflictException(
        `La RFC '${rfc.code}' está clasificada como '${rfc.classification}'; la Doble Llave aplica exclusivamente a 'CAMBIO_MENOR'.`,
      );
    }

    const details = await this.rfcsRepo.findWorkflowDetails(rfc);
    if (!details.impactAssessment) {
      throw new PreconditionFailedException(`La RFC '${rfc.code}' carece de Informe Técnico de Impacto previo.`);
    }

    const roleName: 'GESTOR' | 'ARQUITECTO' = user.activeRoleId === 'PU-02' ? 'GESTOR' : 'ARQUITECTO';
    const existingKeys = await this.rfcsRepo.findChangeAuthorizationsByRfc(rfc.id);
    if (existingKeys.some((k) => k.authorizer_role === roleName)) {
      throw new ConflictException(`La llave operativa '${roleName}' (${user.activeRoleId}) ya fue emitida para '${rfc.code}'.`);
    }
    if (existingKeys.some((k) => k.authorizer_user_id === user.id)) {
      throw new ForbiddenException(
        'Violación de Doble Llave (CU-30 / ADR-005): La segunda firma debe corresponder a una identidad física distinta.',
      );
    }

    const authId = crypto.randomUUID();
    const justification = dto.justification.trim();

    await this.runTx(async (client) => {
      await this.rfcsRepo.insertChangeAuthorization(
        {
          id: authId,
          rfcId: rfc.id,
          authorizerRole: roleName,
          authorizerRoleId: user.activeRoleId as 'PU-02' | 'PU-03',
          authorizerUserId: user.id,
          decision: dto.decision,
          justification,
        },
        client,
      );

      let nextStatus = rfc.status;
      let nextClassification = rfc.classification;

      if (dto.decision === 'RECHAZADO') {
        nextStatus = 'RECHAZADA';
        await this.rfcsRepo.updateChangeRequest(
          rfc.id,
          { status: 'RECHAZADA', rejectionReason: `Rechazo Doble Llave (${roleName}): ${justification}`, close: true },
          client,
        );
      } else if (dto.decision === 'REESCALADO_CCB') {
        nextClassification = 'CAMBIO_MAYOR';
        await this.rfcsRepo.updateChangeRequest(
          rfc.id,
          { classification: 'CAMBIO_MAYOR', status: 'EN_EVALUACION' },
          client,
        );
      } else if (existingKeys.some((k) => k.authorizer_role !== roleName && k.decision === 'APROBADO')) {
        nextStatus = 'AUTORIZADA';
        await this.rfcsRepo.updateChangeRequest(rfc.id, { status: 'AUTORIZADA' }, client);
      }

      await this.auditService.logEvent(
        {
          eventCode: nextStatus === 'EN_EVALUACION' && nextClassification === 'CAMBIO_MENOR' ? 'EVT-RFC-MINOR-KEY' : 'EVT-RFC-MINOR-DECISION',
          actorUserId: user.id,
          actorRole: user.activeRoleId,
          operation: `CU30_MINOR_KEY_${roleName}`,
          entityName: 'change_authorization',
          entityId: authId,
          projectId: project.id,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            rfcId: rfc.id,
            code: rfc.code,
            authorizerRole: roleName,
            decision: dto.decision,
            previousStatus: rfc.status,
            newStatus: nextStatus,
            newClassification: nextClassification,
            reason: justification,
          },
          ipAddress,
          userAgent,
        },
        client ?? undefined,
      );
    });

    return this.getRfcById(rfc.id, user);
  }

  // =========================================================================
  // RFC-03 (CU-07) · DELIBERACIÓN Y VOTACIÓN COLEGIADA DEL CCB (CAMBIO MAYOR)
  // =========================================================================

  async castCcbVote(
    idOrCode: string,
    dto: CastCcbVoteDto,
    user: AuthenticatedUser,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<RfcEntity> {
    if (user.activeRoleId !== 'PU-04') {
      throw new ForbiddenException(
        `Violación RBAC/SoD (CU-07): Solo miembros del Comité CCB (PU-04) pueden emitir votos colegiados.`,
      );
    }
    const { rfc, project } = await this.assertRfcWriteContext(idOrCode, user);
    if (this.isRequesterOwner(rfc, user)) {
      throw new ForbiddenException('Violación SoD (CU-07 / SoD-05): El solicitante no puede votar sobre su propia RFC.');
    }
    if (rfc.status !== 'EN_EVALUACION' || rfc.classification !== 'CAMBIO_MAYOR') {
      throw new ConflictException(
        `El expediente '${rfc.code}' debe estar en estado 'EN_EVALUACION' y clasificado como 'CAMBIO_MAYOR' para deliberación CCB.`,
      );
    }

    const details = await this.rfcsRepo.findWorkflowDetails(rfc);
    if (!details.impactAssessment) {
      throw new PreconditionFailedException(`La RFC '${rfc.code}' carece de Informe Técnico de Impacto.`);
    }
    if (details.ccb.resolution) {
      throw new ConflictException(`La deliberación CCB para '${rfc.code}' ya cuenta con resolución oficial cerrada.`);
    }
    if (details.ccb.votes.some((v) => v.voter_user_id === user.id)) {
      throw new ConflictException('Votación duplicada prohibida (SoD-05): Ya registraste tu voto irrevocable en esta sesión CCB.');
    }

    const voteId = crypto.randomUUID();
    const justification = dto.justification.trim();

    await this.runTx(async (client) => {
      const session = await this.rfcsRepo.ensureCcbDeliberationSession(rfc.id, user.id, client);
      await this.rfcsRepo.insertCcbVote(
        {
          id: voteId,
          resolutionId: session.id,
          rfcId: rfc.id,
          voterUserId: user.id,
          decision: dto.decision,
          justification,
        },
        client,
      );

      await this.auditService.logEvent(
        {
          eventCode: 'EVT-RFC-CCB-VOTE',
          actorUserId: user.id,
          actorRole: user.activeRoleId,
          operation: 'CU07_CCB_VOTE',
          entityName: 'ccb_vote',
          entityId: voteId,
          projectId: project.id,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            rfcId: rfc.id,
            code: rfc.code,
            resolutionId: session.id,
            decision: dto.decision,
            reason: justification,
          },
          ipAddress,
          userAgent,
        },
        client ?? undefined,
      );
    });

    return this.getRfcById(rfc.id, user);
  }

  async resolveCcb(
    idOrCode: string,
    dto: ResolveCcbDto,
    user: AuthenticatedUser,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<RfcEntity> {
    if (user.activeRoleId !== 'PU-04') {
      throw new ForbiddenException(
        `Violación RBAC/SoD (CU-07): Solo el Comité CCB (PU-04) puede formalizar la resolución colegiada.`,
      );
    }
    const { rfc, project } = await this.assertRfcWriteContext(idOrCode, user);
    if (this.isRequesterOwner(rfc, user)) {
      throw new ForbiddenException('Violación SoD (CU-07): El solicitante no puede resolver su propia RFC en el CCB.');
    }
    if (rfc.status !== 'EN_EVALUACION' || rfc.classification !== 'CAMBIO_MAYOR') {
      throw new ConflictException(
        `La resolución CCB requiere estado 'EN_EVALUACION' y clasificación 'CAMBIO_MAYOR' (actual: ${rfc.status}/${rfc.classification}).`,
      );
    }

    const details = await this.rfcsRepo.findWorkflowDetails(rfc);
    if (!details.impactAssessment) {
      throw new PreconditionFailedException(`La RFC '${rfc.code}' carece de Informe Técnico de Impacto.`);
    }
    if (details.ccb.resolution) {
      throw new ConflictException(`La RFC '${rfc.code}' ya tiene una resolución oficial emitida (${details.ccb.resolution.resolution_code}).`);
    }

    const { tally, requiredQuorum } = details.ccb;
    if (tally.total < requiredQuorum) {
      throw new PreconditionFailedException(
        `Quórum insuficiente (CU-07): Se requieren al menos ${requiredQuorum} votos emitidos (actuales: ${tally.total}).`,
      );
    }
    if (dto.decision === 'AUTORIZADA' && tally.approve <= tally.reject) {
      throw new PreconditionFailedException(
        `Mayoría insuficiente para autorizar (CU-07): votos APROBAR (${tally.approve}) deben superar RECHAZAR (${tally.reject}).`,
      );
    }

    const resolutionId = crypto.randomUUID();
    const resolutionCode = `ACT-CCB-2026-${rfc.id.slice(0, 8).toUpperCase()}`;
    const observations = dto.observations.trim();

    await this.runTx(async (client) => {
      await this.rfcsRepo.insertCcbFinalResolution(
        {
          id: resolutionId,
          rfcId: rfc.id,
          resolutionCode,
          decision: dto.decision,
          votesInFavor: tally.approve,
          votesAgainst: tally.reject,
          votesAbstention: tally.abstain,
          observations,
          resolvedBy: user.id,
        },
        client,
      );

      await this.rfcsRepo.updateChangeRequest(
        rfc.id,
        {
          status: dto.decision,
          rejectionReason: dto.decision === 'RECHAZADA' ? `Resolución CCB ${resolutionCode}: ${observations}` : undefined,
          close: dto.decision === 'RECHAZADA',
        },
        client,
      );

      await this.auditService.logEvent(
        {
          eventCode: 'EVT-RFC-CCB-RESOLVED',
          actorUserId: user.id,
          actorRole: user.activeRoleId,
          operation: 'CU07_CCB_RESOLVE',
          entityName: 'ccb_resolution',
          entityId: resolutionId,
          projectId: project.id,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            rfcId: rfc.id,
            code: rfc.code,
            resolutionCode,
            decision: dto.decision,
            previousStatus: rfc.status,
            newStatus: dto.decision,
            tally,
            reason: observations,
          },
          ipAddress,
          userAgent,
        },
        client ?? undefined,
      );
    });

    return this.getRfcById(rfc.id, user);
  }
}
