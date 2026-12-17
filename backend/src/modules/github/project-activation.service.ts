import {
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  PreconditionFailedException,
  forwardRef,
} from '@nestjs/common';
import pg from 'pg';
import { DatabaseService } from '../../database/database.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ProjectsRepository, type ProjectEntity } from '../projects/projects.repository.js';
import { ProjectPlanningRepository, type ProjectSetupEntity } from '../projects/project-planning.repository.js';
import { ProjectPlanningService } from '../projects/project-planning.service.js';
import { UsersRepository, type ProjectDirectoryAccount } from '../users/users.repository.js';
import { normalizeProjectStatus, type AuthenticatedUser } from '../../common/types/index.js';
import { GitHubService } from './github.service.js';

export type ActivationCheckKey =
  | 'team'
  | 'methodology'
  | 'planning'
  | 'deliverables'
  | 'github'
  | 'branches'
  | 'webhook';

export interface ActivationCheckItem {
  key: ActivationCheckKey;
  label: string;
  passed: boolean;
  status: 'APPROVED' | 'PENDING' | 'BLOCKED';
  summary: string;
  errorCode: string | null;
  correctiveAction: string | null;
  targetStep: '2' | '3' | '4' | 'github' | null;
  details?: Record<string, unknown>;
}

export interface ActivationImpediment {
  key: ActivationCheckKey | 'status';
  label: string;
  code: string;
  message: string;
  correctiveAction: string;
  targetStep: '2' | '3' | '4' | 'github' | null;
}

export interface ActivationEligibilityResult {
  project: {
    id: string;
    code: string;
    name: string;
    status: string;
    rawStatus: string;
  };
  overallEligible: boolean;
  activatableStatus: boolean;
  alreadyActive: boolean;
  da04Confirmed: boolean;
  checks: ActivationCheckItem[];
  impediments: ActivationImpediment[];
  summary: {
    passedCount: number;
    totalCount: number;
    pendingCount: number;
    checkedAt: string;
  };
  references: {
    snapshotId: string | null;
    planningRevisionId: string | null;
    teamRevisionId: string | null;
    deliverablesRevisionId: string | null;
    githubIntegrationId: string | null;
    githubRevisionId: string | null;
    githubRevisionVersion: number | null;
    repositoryFullName: string | null;
    primaryBranch: string | null;
    webhookOperationalState: string | null;
    historicalCertification: {
      certified: boolean;
      processedCount: number;
      totalEventsForProject?: number;
      deliveryIds: string[];
      eventTypes: string[];
      latestProcessedAt: string | null;
    } | null;
  };
}

interface ExtractedErrorPayload {
  code: string;
  message?: string;
  reasons?: string[];
  missingEvents?: string[];
  missingPermissions?: string[];
  deliverables?: string[];
  branch?: string;
  missingBaseBranch?: string;
  operationalState?: string;
  remoteFailureKind?: 'TIMEOUT' | 'REMOTE_REJECTION' | 'TRANSIENT_REMOTE';
  remoteHttpStatus?: number | null;
  historicalCertification?: {
    certified: boolean;
    processedCount: number;
    totalEventsForProject?: number;
    deliveryIds: string[];
    eventTypes: string[];
    latestProcessedAt: string | null;
  };
  count?: number;
}

const ACTIVATABLE_RAW_STATUSES = new Set([
  'BORRADOR',
  'CONFIGURACION_INICIAL',
  'EN_CONFIGURACION',
  'PENDIENTE_VALIDACION',
  'ACTIVO',
]);

@Injectable()
export class ProjectActivationService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(ProjectsRepository) private readonly projectsRepo: ProjectsRepository,
    @Inject(ProjectPlanningRepository) private readonly planningRepo: ProjectPlanningRepository,
    @Inject(forwardRef(() => ProjectPlanningService)) private readonly planningService: ProjectPlanningService,
    @Inject(UsersRepository) private readonly usersRepo: UsersRepository,
    @Inject(GitHubService) private readonly githubService: GitHubService,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  async evaluateActivationEligibility(
    projectIdOrCode: string,
    caller: AuthenticatedUser,
  ): Promise<ActivationEligibilityResult> {
    return this.planningService.withScmEligibilityContext(
      projectIdOrCode,
      caller,
      async ({ client, project, organizationId, accounts }) =>
        this.evaluateInContext({ client, project, organizationId, accounts, caller }),
    );
  }

  async activateProject(
    projectIdOrCode: string,
    caller: AuthenticatedUser,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<{
    activated: boolean;
    alreadyActive: boolean;
    wasIdempotent: boolean;
    project: ProjectEntity;
    setup: ProjectSetupEntity;
    eligibility: ActivationEligibilityResult;
  }> {
    if (caller.activeRoleId !== 'PU-09') {
      throw new ForbiddenException(
        'La activación formal del proyecto SCM corresponde exclusivamente al perfil activo PU-09 (Jefe de Proyecto).',
      );
    }

    return this.db.transaction(async (client) => {
      if (!client) {
        throw new PreconditionFailedException({
          code: 'POSTGRES_REQUIRED',
          message: 'La activación formal del proyecto SCM requiere conexión activa a PostgreSQL.',
        });
      }

      const lockRes = await client.query<ProjectEntity>(
        'SELECT * FROM traceflow.project WHERE id::text = $1 OR code = $1 LIMIT 1 FOR UPDATE',
        [projectIdOrCode],
      );
      const project = lockRes.rows[0];
      if (!project) {
        throw new NotFoundException(`Proyecto '${projectIdOrCode}' no encontrado.`);
      }
      if (!project.organization_id || project.manager_id !== caller.id) {
        throw new ForbiddenException(
          'La activación formal del proyecto SCM corresponde exclusivamente al jefe del proyecto asignado.',
        );
      }

      const accounts = await this.usersRepo.findProjectDirectoryAccounts(
        project.organization_id,
        project.id,
        client,
      );
      const manager = accounts.find((account) => account.id === caller.id);
      if (
        !manager?.accountActive ||
        !manager.membershipActive ||
        !manager.profiles.includes('PU-09') ||
        manager.profiles.includes('PU-08')
      ) {
        throw new ForbiddenException(
          'Se requiere cuenta activa, membresía DA-06 vigente y perfil PU-09 sin conflicto SoD PU-08.',
        );
      }

      const existingSetup = await this.planningRepo.findSetupByProjectId(project.id, client);
      const eligibility = await this.evaluateInContext({
        client,
        project,
        organizationId: project.organization_id,
        accounts,
        caller,
      });

      if (!eligibility.activatableStatus) {
        throw new PreconditionFailedException({
          code: 'PROJECT_STATUS_NOT_ACTIVATABLE',
          message: `El proyecto '${project.code}' se encuentra en estado '${project.status}', el cual no admite activación SCM.`,
          impediments: eligibility.impediments,
          checks: eligibility.checks,
          summary: eligibility.summary,
        });
      }

      if (!eligibility.overallEligible) {
        throw new PreconditionFailedException({
          code: 'PROJECT_ACTIVATION_PRECONDITIONS_FAILED',
          message: `El proyecto '${project.code}' tiene ${eligibility.impediments.length} precondición(es) pendiente(s) antes de habilitar operaciones SCM.`,
          impediments: eligibility.impediments,
          checks: eligibility.checks,
          summary: eligibility.summary,
        });
      }

      const rawStatus = (project.status || '').trim().toUpperCase();
      const existingDa04 = Boolean(
        existingSetup?.wizard_completed &&
          existingSetup?.validation_completed &&
          existingSetup?.github_completed &&
          existingSetup?.draft_payload?.da04?.da04Confirmed === true,
      );

      if (rawStatus === 'ACTIVO' && existingDa04 && existingSetup) {
        return {
          activated: true,
          alreadyActive: true,
          wasIdempotent: true,
          project: {
            ...project,
            status: normalizeProjectStatus(project.status),
          },
          setup: existingSetup,
          eligibility,
        };
      }

      const updatedProjectRes = await client.query<ProjectEntity>(
        `UPDATE traceflow.project
         SET status = 'ACTIVO',
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [project.id],
      );
      const updatedProject = updatedProjectRes.rows[0];
      const activatedAt = new Date().toISOString();

      const updatedSetup = await this.planningRepo.saveSetup(
        project.id,
        {
          wizard_step: 5,
          wizard_completed: true,
          identity_completed: true,
          team_completed: true,
          methodology_completed: true,
          github_completed: true,
          validation_completed: true,
          draft_payload: {
            da04: {
              da04Confirmed: true,
              activatedAt,
              activatedBy: caller.id,
              activatedByCode: caller.code,
              snapshotId: eligibility.references.snapshotId,
              planningRevisionId: eligibility.references.planningRevisionId,
              teamRevisionId: eligibility.references.teamRevisionId,
              deliverablesRevisionId: eligibility.references.deliverablesRevisionId,
              githubIntegrationId: eligibility.references.githubIntegrationId,
              githubRevisionId: eligibility.references.githubRevisionId,
              githubRevisionVersion: eligibility.references.githubRevisionVersion,
              repositoryFullName: eligibility.references.repositoryFullName,
              primaryBranch: eligibility.references.primaryBranch,
              webhookOperationalState: eligibility.references.webhookOperationalState,
              webhookDeliveryIds: eligibility.references.historicalCertification?.deliveryIds ?? [],
            },
          },
          last_saved_by: caller.id,
        },
        client,
      );

      await this.auditService.logEvent(
        {
          eventCode: 'EVT-PRJ-SCM-ACTIVATED',
          actorUserId: caller.id,
          actorRole: caller.activeRoleId,
          operation: 'ACTIVATE_PROJECT_SCM',
          entityName: 'project',
          entityId: project.id,
          projectId: project.id,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            previousStatus: project.status,
            newStatus: 'ACTIVO',
            da04Confirmed: true,
            snapshotId: eligibility.references.snapshotId,
            planningRevisionId: eligibility.references.planningRevisionId,
            teamRevisionId: eligibility.references.teamRevisionId,
            deliverablesRevisionId: eligibility.references.deliverablesRevisionId,
            githubIntegrationId: eligibility.references.githubIntegrationId,
            githubRevisionId: eligibility.references.githubRevisionId,
            githubRevisionVersion: eligibility.references.githubRevisionVersion,
            repositoryFullName: eligibility.references.repositoryFullName,
            primaryBranch: eligibility.references.primaryBranch,
            webhookOperationalState: eligibility.references.webhookOperationalState,
          },
          ipAddress,
          userAgent,
        },
        client,
      );

      return {
        activated: true,
        alreadyActive: false,
        wasIdempotent: false,
        project: {
          ...updatedProject,
          status: normalizeProjectStatus(updatedProject.status),
        },
        setup: updatedSetup,
        eligibility: {
          ...eligibility,
          project: {
            ...eligibility.project,
            status: 'ACTIVO',
            rawStatus: 'ACTIVO',
          },
          alreadyActive: true,
          da04Confirmed: true,
        },
      };
    });
  }

  private extractErrorPayload(error: unknown): ExtractedErrorPayload {
    if (error instanceof HttpException) {
      const response = error.getResponse();
      if (typeof response === 'object' && response !== null) {
        const obj = response as Record<string, unknown>;
        return {
          code: typeof obj.code === 'string' ? obj.code : 'PRECONDITION_FAILED',
          message: typeof obj.message === 'string' ? obj.message : undefined,
          reasons: Array.isArray(obj.reasons) ? obj.reasons.map(String) : undefined,
          missingEvents: Array.isArray(obj.missingEvents) ? obj.missingEvents.map(String) : undefined,
          missingPermissions: Array.isArray(obj.missingPermissions) ? obj.missingPermissions.map(String) : undefined,
          deliverables: Array.isArray(obj.deliverables) ? obj.deliverables.map(String) : undefined,
          branch: typeof obj.branch === 'string' ? obj.branch : undefined,
          missingBaseBranch: typeof obj.missingBaseBranch === 'string' ? obj.missingBaseBranch : undefined,
          operationalState: typeof obj.operationalState === 'string' ? obj.operationalState : undefined,
          remoteFailureKind:
            obj.remoteFailureKind === 'TIMEOUT' ||
            obj.remoteFailureKind === 'REMOTE_REJECTION' ||
            obj.remoteFailureKind === 'TRANSIENT_REMOTE'
              ? obj.remoteFailureKind
              : undefined,
          remoteHttpStatus: typeof obj.remoteHttpStatus === 'number' ? obj.remoteHttpStatus : null,
          historicalCertification: obj.historicalCertification as ExtractedErrorPayload['historicalCertification'],
          count: typeof obj.count === 'number' ? obj.count : undefined,
        };
      }
      if (typeof response === 'string') {
        return { code: 'FORBIDDEN_OR_PRECONDITION', message: response };
      }
    }
    return {
      code: 'UNEXPECTED_ERROR',
      message: error instanceof Error ? error.message : 'Error inesperado al validar elegibilidad SCM.',
    };
  }

  private describeTeamError(payload: ExtractedErrorPayload): {
    summary: string;
    correctiveAction: string;
    blocked?: boolean;
  } {
    const reasonsText = payload.reasons?.length ? ` (${payload.reasons.join('; ')})` : '';
    switch (payload.code) {
      case 'TEAM_PENDING_INVITATIONS':
        return {
          summary: `Existen ${payload.count ?? 1} invitación(es) pendiente(s) de respuesta en el equipo.`,
          correctiveAction: 'Completa o cancela las invitaciones pendientes en el Paso 2 antes de activar el proyecto.',
        };
      case 'TEAM_METHODOLOGY_OR_PLANNING_UNCONFIRMED':
        return {
          summary: 'El equipo requiere metodología y planificación confirmadas en el Paso 3.',
          correctiveAction: 'Confirma primero la plantilla metodológica y la planificación WBS en el Paso 3.',
        };
      case 'TEAM_UNCONFIRMED':
        return {
          summary: 'Falta confirmar la conformación del equipo y los roles SCM.',
          correctiveAction: 'Asigna las responsabilidades y confirma el equipo en el Paso 2.',
        };
      case 'TEAM_REVALIDATION_REQUIRED':
        return {
          summary: `La configuración del equipo requiere revalidación${reasonsText}.`,
          correctiveAction: 'Abre el Paso 2 (Equipo y roles), revisa las alertas y vuelve a confirmar la versión.',
        };
      case 'TEAM_RESPONSIBILITIES_MISSING':
        return {
          summary: `Faltan responsabilidades obligatorias por cubrir${reasonsText}.`,
          correctiveAction: 'Asigna integrantes activos a todas las responsabilidades obligatorias del catálogo en el Paso 2.',
        };
      case 'TEAM_INVALID':
        return {
          summary: `La conformación del equipo presenta conflictos de gobernanza o SoD${reasonsText}.`,
          correctiveAction: 'Corrige las asignaciones o incompatibilidades SoD en el Paso 2.',
          blocked: payload.message?.includes('PU-08') || payload.reasons?.some((r) => r.includes('PU-08')),
        };
      default:
        return {
          summary: payload.message || 'El equipo aún no cumple los requisitos de elegibilidad SCM.',
          correctiveAction: 'Revisa y confirma la configuración de equipo y roles en el Paso 2.',
        };
    }
  }

  private describeGitHubError(payload: ExtractedErrorPayload): {
    summary: string;
    correctiveAction: string;
  } {
    const reasonsText = payload.reasons?.length ? ` (${payload.reasons.join('; ')})` : '';
    switch (payload.code) {
      case 'GITHUB_LIVE_REQUIRED':
        return {
          summary: 'La activación requiere cliente GitHub live sin simulación ni fallback.',
          correctiveAction: 'Desactiva ALLOW_MOCK_GITHUB y configura las credenciales de la GitHub App en el servidor.',
        };
      case 'GITHUB_LINK_NOT_VALIDATED':
        return {
          summary: 'El proyecto no tiene una vinculación GitHub en estado VALIDATED.',
          correctiveAction: 'Configura la estrategia Git y vincula un repositorio válido en el paso GitHub.',
        };
      case 'GITHUB_REVISION_UNCONFIRMED':
        return {
          summary: 'La configuración de ramas y repositorio GitHub aún no está confirmada.',
          correctiveAction: 'Confirma la revisión de configuración GitHub en la sección GitHub del asistente.',
        };
      case 'GITHUB_LIVE_CONFIRMATION_REQUIRED':
        return {
          summary: 'La revisión GitHub actual carece de confirmación ejecutada en modo live.',
          correctiveAction: 'Reconfirma el vínculo y las ramas en modo GitHub live desde el paso GitHub.',
        };
      case 'GITHUB_WRITE_EVIDENCE_REQUIRED':
        return {
          summary: 'No existe evidencia vigente de escritura acreditada (UPDATE_REF) en el repositorio.',
          correctiveAction: 'Ejecuta o renueva la acreditación de permisos efectivos sobre el repositorio en GitHub.',
        };
      case 'GITHUB_REVISION_STALE':
      case 'GITHUB_REVISION_MISMATCH':
        return {
          summary: `La configuración GitHub requiere revalidación por cambios vigentes${reasonsText}.`,
          correctiveAction: 'Revisa el diagnóstico GitHub y confirma una nueva revisión actualizada.',
        };
      case 'GITHUB_REMOTE_UNVERIFIED':
        if (payload.remoteFailureKind === 'REMOTE_REJECTION') {
          return {
            summary: `GitHub rechazó la verificación remota de instalación o repositorio${payload.remoteHttpStatus ? ` (HTTP ${payload.remoteHttpStatus})` : ''}.`,
            correctiveAction: 'Verifica que la instalación siga activa y con acceso al repositorio en GitHub.',
          };
        }
        return {
          summary:
            payload.remoteFailureKind === 'TIMEOUT'
              ? 'Tiempo de espera agotado al consultar la instalación o repositorio en GitHub API.'
              : 'No se pudo contactar con GitHub API de forma transitoria al verificar el repositorio.',
          correctiveAction: 'Reintenta con «Revalidar»; las operaciones respaldadas por DA-04 siguen vigentes si el vínculo no fue revocado.',
        };
      default:
        return {
          summary: payload.message || `No fue posible validar la integración GitHub (${payload.code}).`,
          correctiveAction: 'Verifica el estado de la instalación, token y repositorio en el paso GitHub.',
        };
    }
  }

  private describeBranchesError(payload: ExtractedErrorPayload): {
    summary: string;
    correctiveAction: string;
  } {
    switch (payload.code) {
      case 'GITHUB_EFFECTIVE_PERMISSIONS_INSUFFICIENT':
        return {
          summary: `Permisos efectivos insuficientes de la GitHub App (${(payload.missingPermissions ?? []).join(', ') || 'requiere contents:write, metadata:read, pull_requests:read'}).`,
          correctiveAction: 'Verifica los permisos otorgados a la instalación en GitHub y actualiza el token.',
        };
      case 'GITHUB_BRANCH_DEPENDENCY_MISSING':
        return {
          summary: `Falta la rama base remota '${payload.missingBaseBranch ?? ''}' requerida por '${payload.branch ?? ''}'.`,
          correctiveAction: 'Crea la rama base en GitHub o ajusta la jerarquía de ramas en la configuración Git.',
        };
      case 'GITHUB_BRANCH_RULE_CONFLICT':
        return {
          summary: `La rama remota '${payload.branch ?? ''}' tiene protección o reglas en conflicto con TraceFlow.`,
          correctiveAction: 'Alinea el estado de protección de la rama en la configuración Git o en GitHub.',
        };
      case 'GITHUB_REMOTE_UNVERIFIED':
        if (payload.remoteFailureKind === 'REMOTE_REJECTION') {
          return {
            summary: `GitHub rechazó la consulta remota de ramas o reglas${payload.remoteHttpStatus ? ` (HTTP ${payload.remoteHttpStatus})` : ''}.`,
            correctiveAction: 'Confirma permisos Metadata/Contents y acceso al repositorio en la GitHub App.',
          };
        }
        return {
          summary:
            payload.remoteFailureKind === 'TIMEOUT'
              ? 'Tiempo de espera agotado al consultar ramas o reglas en GitHub API.'
              : 'Fallo remoto transitorio al verificar ramas y dependencias en GitHub API.',
          correctiveAction: 'Ejecuta «Revalidar» para confirmar el estado actual de las ramas en GitHub.',
        };
      default:
        return {
          summary: payload.reasons?.join('; ') || payload.message || `Error en dependencias o permisos de ramas (${payload.code}).`,
          correctiveAction: 'Revisa el diagnóstico de ramas y dependencias en el paso GitHub.',
        };
    }
  }

  private describeWebhookError(payload: ExtractedErrorPayload): {
    summary: string;
    correctiveAction: string;
    blocked: boolean;
  } {
    switch (payload.code) {
      case 'GITHUB_WEBHOOK_SECRET_MISSING':
        return {
          summary: 'El servidor no tiene configurado GITHUB_WEBHOOK_SECRET para verificar firmas HMAC.',
          correctiveAction: 'Configura GITHUB_WEBHOOK_SECRET en custodia local del servidor y en la GitHub App.',
          blocked: true,
        };
      case 'GITHUB_WEBHOOK_NOT_CONFIGURED':
        return {
          summary: 'El webhook de la GitHub App está desactivado, sin URL o sin secreto en GitHub.',
          correctiveAction: 'Activa el webhook HTTPS de la GitHub App con su secreto y URL operativa para habilitar RN-12.',
          blocked: true,
        };
      case 'GITHUB_WEBHOOK_TLS_REQUIRED':
        return {
          summary: 'La URL del webhook en GitHub no cumple verificación HTTPS/TLS.',
          correctiveAction: 'Configura un endpoint HTTPS válido con verificación SSL habilitada en la GitHub App.',
          blocked: true,
        };
      case 'GITHUB_WEBHOOK_SUBSCRIPTIONS_MISSING':
        return {
          summary: `Faltan suscripciones obligatorias en el webhook (${(payload.missingEvents ?? []).join(', ')}).`,
          correctiveAction: 'Habilita las suscripciones Push y Pull request en la GitHub App e instalación.',
          blocked: true,
        };
      case 'GITHUB_WEBHOOK_DELIVERY_EVIDENCE_REQUIRED': {
        const totalReceived = payload.historicalCertification?.totalEventsForProject ?? 0;
        const reasonExtra =
          totalReceived > 0
            ? ` Existen ${totalReceived} entrega(s) registrada(s), pero ninguna acredita RN-12 (solo cuentan entregas PROCESSED reales de tipo push o pull_request del repositorio autorizado con correlación AUTORIZADO, OUT_OF_BAND o PENDIENTE_DE_CORRELACION; eventos ping, fallidos, simulados o con correlación NONE no son elegibles).`
            : '';
        return {
          summary: `No existe evidencia de entregas reales procesadas para el repositorio autorizado (RN-12).${reasonExtra}`,
          correctiveAction: 'Registra o reenvía una entrega real de tipo push o pull_request con cambios para el repositorio autorizado.',
          blocked: false,
        };
      }
      case 'GITHUB_WEBHOOK_REMOTE_UNVERIFIED':
        if (payload.remoteFailureKind === 'REMOTE_REJECTION') {
          return {
            summary: `GitHub rechazó la consulta de configuración del webhook de la App${payload.remoteHttpStatus ? ` (HTTP ${payload.remoteHttpStatus})` : ''}.`,
            correctiveAction: 'Verifica el App ID, clave privada PEM y permisos de la GitHub App en GitHub.',
            blocked: true,
          };
        }
        return {
          summary:
            payload.remoteFailureKind === 'TIMEOUT'
              ? 'Tiempo de espera agotado al verificar la configuración del webhook en GitHub API.'
              : 'No se pudo verificar el webhook en GitHub API por un fallo remoto transitorio.',
          correctiveAction: 'Reintenta con «Revalidar» para confirmar la disponibilidad del webhook en GitHub.',
          blocked: false,
        };
      default:
        return {
          summary: payload.message || `El webhook operativo no pudo ser acreditado (${payload.code}).`,
          correctiveAction: 'Verifica el estado del webhook de la GitHub App en el diagnóstico GitHub.',
          blocked: true,
        };
    }
  }

  private async evaluateInContext(context: {
    client: pg.PoolClient;
    project: ProjectEntity;
    organizationId: string;
    accounts: ProjectDirectoryAccount[];
    caller: AuthenticatedUser;
  }): Promise<ActivationEligibilityResult> {
    const { client, project, organizationId, accounts, caller } = context;
    const rawState = await this.planningService.inspectScmSetupState(project, accounts, client);

    let teamResult: Awaited<ReturnType<ProjectPlanningService['validateScmTeamEligibilityInContext']>> | null = null;
    let teamErr: ExtractedErrorPayload | null = null;
    try {
      teamResult = await this.planningService.validateScmTeamEligibilityInContext({
        client,
        project,
        organizationId,
        accounts,
        caller,
      });
    } catch (error) {
      teamErr = this.extractErrorPayload(error);
    }

    let methResult: Awaited<ReturnType<ProjectPlanningService['validateScmMethodologyEligibilityInContext']>> | null = null;
    let methErr: ExtractedErrorPayload | null = null;
    try {
      methResult = await this.planningService.validateScmMethodologyEligibilityInContext({
        client,
        project,
        accounts,
        caller,
      });
    } catch (error) {
      methErr = this.extractErrorPayload(error);
    }

    const checks: ActivationCheckItem[] = [];

    // 1. Equipo (ACT-02)
    const teamBlockedOnlyByLaterStep =
      teamErr &&
      (teamErr.code === 'TEAM_METHODOLOGY_OR_PLANNING_UNCONFIRMED' ||
        teamErr.code === 'TEAM_DELIVERABLES_UNCONFIRMED' ||
        teamErr.code === 'TEAM_DELIVERABLES_REVALIDATION_REQUIRED' ||
        teamErr.code === 'TEAM_RACI_INCOMPLETE');
    const rawTeamConfirmed = Boolean(rawState.teamConfig?.confirmed) && !rawState.teamConfig?.revalidation.required;

    if (teamResult || (teamBlockedOnlyByLaterStep && rawTeamConfirmed)) {
      const uniqueMemberIds = new Set([
        caller.id,
        ...(rawState.teamConfig?.confirmed?.config.assignments.map((member) => member.userId) ?? []),
      ]);
      const coveredCount = uniqueMemberIds.size;
      checks.push({
        key: 'team',
        label: 'Equipo y roles SCM',
        passed: true,
        status: 'APPROVED',
        summary: `Equipo confirmado sin conflictos SoD (${coveredCount} integrante(s) cubiertos).`,
        errorCode: null,
        correctiveAction: null,
        targetStep: null,
        details: {
          teamRevisionId: rawState.teamConfig?.confirmed?.id ?? teamResult?.teamRevisionId ?? null,
          memberCount: coveredCount,
        },
      });
    } else {
      const desc = this.describeTeamError(teamErr ?? { code: 'TEAM_UNCONFIRMED' });
      checks.push({
        key: 'team',
        label: 'Equipo y roles SCM',
        passed: false,
        status: desc.blocked ? 'BLOCKED' : 'PENDING',
        summary: desc.summary,
        errorCode: teamErr?.code ?? 'TEAM_UNCONFIRMED',
        correctiveAction: desc.correctiveAction,
        targetStep: '2',
      });
    }

    // 2. Metodología (ACT-03)
    const methodologyConfirmed = Boolean(rawState.snapshot);
    const methodologyPassed =
      methodologyConfirmed &&
      methErr?.code !== 'METHODOLOGY_UNCONFIRMED';
    checks.push(
      methodologyPassed
        ? {
            key: 'methodology',
            label: 'Metodología MIMCP',
            passed: true,
            status: 'APPROVED',
            summary: `Plantilla metodológica confirmada (${rawState.snapshot!.methodologyCode} · v${rawState.snapshot!.snapshotVersion}).`,
            errorCode: null,
            correctiveAction: null,
            targetStep: null,
            details: { snapshotId: rawState.snapshot!.id },
          }
        : {
            key: 'methodology',
            label: 'Metodología MIMCP',
            passed: false,
            status: 'PENDING',
            summary: 'Falta seleccionar y confirmar una plantilla metodológica vigente.',
            errorCode: methErr?.code ?? 'METHODOLOGY_UNCONFIRMED',
            correctiveAction: 'Selecciona una plantilla y confirma el snapshot metodológico en el Paso 3.',
            targetStep: '3',
          },
    );

    // 3. Planificación WBS (ACT-03)
    const planningErrorHere = methErr?.code === 'PLANNING_UNCONFIRMED' || methErr?.code === 'PLANNING_INCONSISTENT';
    const planningConfirmed = Boolean(rawState.planning?.confirmed) && !planningErrorHere;
    checks.push(
      planningConfirmed
        ? {
            key: 'planning',
            label: 'Planificación y cronograma WBS',
            passed: true,
            status: 'APPROVED',
            summary: `Planificación WBS confirmada (revisión v${rawState.planning!.confirmed!.version ?? 1}, ${rawState.planning!.confirmed!.activities.length} actividades).`,
            errorCode: null,
            correctiveAction: null,
            targetStep: null,
            details: { planningRevisionId: rawState.planning!.confirmed!.id },
          }
        : {
            key: 'planning',
            label: 'Planificación y cronograma WBS',
            passed: false,
            status: 'PENDING',
            summary:
              methErr?.code === 'PLANNING_INCONSISTENT'
                ? methErr.reasons?.join('; ') || 'La planificación confirmada es inconsistente con el cronograma vigente.'
                : 'Falta confirmar la planificación de actividades, fases e hitos del proyecto.',
            errorCode: methErr?.code ?? 'PLANNING_UNCONFIRMED',
            correctiveAction: 'Abre el Paso 3 y confirma la planificación WBS del proyecto.',
            targetStep: '3',
          },
    );

    // 4. Entregables y matriz RACI (ACT-03)
    const deliverablesSpecificErrors = new Set([
      'DELIVERABLES_UNCONFIRMED',
      'DELIVERABLES_REVALIDATION_REQUIRED',
      'DELIVERABLES_INCONSISTENT',
      'TEAM_RACI_INCOMPLETE',
      'TEAM_DELIVERABLES_UNCONFIRMED',
      'TEAM_DELIVERABLES_REVALIDATION_REQUIRED',
    ]);
    const hasDeliverableFailure =
      (methErr && deliverablesSpecificErrors.has(methErr.code)) ||
      (teamErr && deliverablesSpecificErrors.has(teamErr.code));
    const deliverablesPassed = Boolean(methResult) && Boolean(teamResult) && !hasDeliverableFailure;
    const rawDelivConfirmed = Boolean(rawState.deliverables?.confirmed) && !rawState.deliverables?.revalidation.required;

    if (deliverablesPassed || (rawDelivConfirmed && !hasDeliverableFailure && !methodologyConfirmed)) {
      checks.push({
        key: 'deliverables',
        label: 'Entregables y cobertura RACI',
        passed: true,
        status: 'APPROVED',
        summary: `Entregables y ECS confirmados con cobertura RACI completa (${methResult?.requiredDeliverables ?? rawState.deliverables?.confirmed?.config.items.length ?? 0} requeridos).`,
        errorCode: null,
        correctiveAction: null,
        targetStep: null,
        details: { deliverablesRevisionId: rawState.deliverables?.confirmed?.id ?? methResult?.deliverablesRevisionId ?? null },
      });
    } else {
      const errSource =
        methErr && deliverablesSpecificErrors.has(methErr.code)
          ? methErr
          : teamErr && deliverablesSpecificErrors.has(teamErr.code)
            ? teamErr
            : null;
      const reasonText =
        errSource?.deliverables?.length
          ? `Falta asignar responsable/accountable RACI válido en: ${errSource.deliverables.join(', ')}.`
          : errSource?.reasons?.join('; ') ||
            (rawState.deliverables?.revalidation.required
              ? `Requiere revalidación (${rawState.deliverables.revalidation.reasons.join('; ')}).`
              : !rawState.deliverables?.confirmed
                ? 'Falta confirmar el directorio de entregables, ECS y matriz RACI.'
                : 'La validación de entregables depende de completar primero Metodología, Planificación y Equipo.');
      checks.push({
        key: 'deliverables',
        label: 'Entregables y cobertura RACI',
        passed: false,
        status: 'PENDING',
        summary: reasonText,
        errorCode: errSource?.code ?? (!rawState.deliverables?.confirmed ? 'DELIVERABLES_UNCONFIRMED' : 'DELIVERABLES_PENDING_DEPENDENCIES'),
        correctiveAction: 'Completa y confirma el Paso 4 (Entregables y ECS) verificando responsables RACI vigentes.',
        targetStep: '4',
      });
    }

    // 5. GitHub live link + acreditación (ACT-04)
    let ghElig: Awaited<ReturnType<GitHubService['validateScmGitHubEligibility']>> | null = null;
    let resolvedGh: Awaited<ReturnType<GitHubService['validateScmGitHubEligibilityWithContext']>> | undefined;
    let ghErr: ExtractedErrorPayload | null = null;
    try {
      if (typeof this.githubService.validateScmGitHubEligibilityWithContext === 'function') {
        resolvedGh = await this.githubService.validateScmGitHubEligibilityWithContext(project, client);
        ghElig = resolvedGh.eligibility;
      } else {
        ghElig = await this.githubService.validateScmGitHubEligibility(project, client);
      }
      checks.push({
        key: 'github',
        label: 'Repositorio e integración GitHub live',
        passed: true,
        status: 'APPROVED',
        summary: `Repositorio '${ghElig.repositoryFullName}' validado en modo live (revisión v${ghElig.revisionVersion}, rama '${ghElig.branch}').`,
        errorCode: null,
        correctiveAction: null,
        targetStep: null,
        details: {
          integrationId: ghElig.integrationId,
          revisionId: ghElig.revisionId,
          revisionVersion: ghElig.revisionVersion,
          repositoryFullName: ghElig.repositoryFullName,
          primaryBranch: ghElig.branch,
        },
      });
    } catch (error) {
      ghErr = this.extractErrorPayload(error);
      const desc = this.describeGitHubError(ghErr);
      const blocked =
        ghErr.code === 'GITHUB_LIVE_REQUIRED' ||
        (ghErr.code === 'GITHUB_REMOTE_UNVERIFIED' && ghErr.remoteFailureKind === 'REMOTE_REJECTION');
      checks.push({
        key: 'github',
        label: 'Repositorio e integración GitHub live',
        passed: false,
        status: blocked ? 'BLOCKED' : 'PENDING',
        summary: desc.summary,
        errorCode: ghErr.code,
        correctiveAction: desc.correctiveAction,
        targetStep: 'github',
        ...(ghErr.remoteFailureKind ? { details: { remoteFailureKind: ghErr.remoteFailureKind, remoteHttpStatus: ghErr.remoteHttpStatus ?? null } } : {}),
      });
    }

    // 6. Ramas y permisos efectivos (ACT-05)
    let branchResult: Awaited<ReturnType<GitHubService['validateScmBranchPermissionsAndDependencies']>> | null = null;
    if (ghElig) {
      try {
        branchResult = await this.githubService.validateScmBranchPermissionsAndDependencies(project, client, resolvedGh);
        checks.push({
          key: 'branches',
          label: 'Ramas, dependencias y permisos GitHub',
          passed: true,
          status: 'APPROVED',
          summary: `Permisos efectivos vigentes y ${branchResult.dependencies.proposedTotal} rama(s) propuestas validadas (${branchResult.strategy}).`,
          errorCode: null,
          correctiveAction: null,
          targetStep: null,
          details: {
            strategy: branchResult.strategy,
            proposedTotal: branchResult.dependencies.proposedTotal,
            warnings: branchResult.warnings,
          },
        });
      } catch (error) {
        const branchErr = this.extractErrorPayload(error);
        const desc = this.describeBranchesError(branchErr);
        const blocked =
          branchErr.code === 'GITHUB_BRANCH_RULE_CONFLICT' ||
          (branchErr.code === 'GITHUB_REMOTE_UNVERIFIED' && branchErr.remoteFailureKind === 'REMOTE_REJECTION');
        checks.push({
          key: 'branches',
          label: 'Ramas, dependencias y permisos GitHub',
          passed: false,
          status: blocked ? 'BLOCKED' : 'PENDING',
          summary: desc.summary,
          errorCode: branchErr.code,
          correctiveAction: desc.correctiveAction,
          targetStep: 'github',
          ...(branchErr.remoteFailureKind ? { details: { remoteFailureKind: branchErr.remoteFailureKind, remoteHttpStatus: branchErr.remoteHttpStatus ?? null } } : {}),
        });
      }
    } else {
      checks.push({
        key: 'branches',
        label: 'Ramas, dependencias y permisos GitHub',
        passed: false,
        status: 'PENDING',
        summary: 'Pendiente de completar la vinculación y confirmación GitHub en modo live.',
        errorCode: ghErr?.code ?? 'GITHUB_LINK_NOT_VALIDATED',
        correctiveAction: 'Vincula y confirma el repositorio en el paso GitHub para verificar ramas y permisos.',
        targetStep: 'github',
      });
    }

    // 7. Webhook RN-12 (ACT-06)
    let webhookResult: Awaited<ReturnType<GitHubService['validateScmWebhookEligibility']>> | null = null;
    let webhookOperationalState: string | null = null;
    let historicalCertification: ActivationEligibilityResult['references']['historicalCertification'] = null;
    if (ghElig) {
      try {
        webhookResult = await this.githubService.validateScmWebhookEligibility(project, client, resolvedGh);
        webhookOperationalState = webhookResult.operationalState;
        historicalCertification = {
          certified: webhookResult.historicalCertification.certified,
          processedCount: webhookResult.historicalCertification.processedCount,
          totalEventsForProject: webhookResult.historicalCertification.totalEventsForProject,
          deliveryIds: webhookResult.historicalCertification.deliveryIds,
          eventTypes: webhookResult.historicalCertification.eventTypes,
          latestProcessedAt: webhookResult.historicalCertification.latestProcessedAt,
        };
        checks.push({
          key: 'webhook',
          label: 'Webhook RN-12 (estado operativo e histórico)',
          passed: true,
          status: 'APPROVED',
          summary: `Webhook operativo (${webhookResult.operationalState}) con TLS y ${webhookResult.historicalCertification.processedCount} entrega(s) real(es) procesada(s).`,
          errorCode: null,
          correctiveAction: null,
          targetStep: null,
          details: {
            operationalState: webhookResult.operationalState,
            historicalCertification,
          },
        });
      } catch (error) {
        const hookErr = this.extractErrorPayload(error);
        webhookOperationalState = hookErr.operationalState ?? 'UNVERIFIED';
        historicalCertification = hookErr.historicalCertification ?? null;
        const desc = this.describeWebhookError(hookErr);
        const histNote = historicalCertification?.certified
          ? ` (Certificación histórica disponible: ${historicalCertification.processedCount} entrega(s) procesada(s), pero la operación actual está bloqueada).`
          : '';
        checks.push({
          key: 'webhook',
          label: 'Webhook RN-12 (estado operativo e histórico)',
          passed: false,
          status: desc.blocked ? 'BLOCKED' : 'PENDING',
          summary: `${desc.summary}${histNote}`,
          errorCode: hookErr.code,
          correctiveAction: desc.correctiveAction,
          targetStep: 'github',
          details: {
            operationalState: webhookOperationalState,
            historicalCertification,
            ...(hookErr.remoteFailureKind ? { remoteFailureKind: hookErr.remoteFailureKind, remoteHttpStatus: hookErr.remoteHttpStatus ?? null } : {}),
          },
        });
      }
    } else {
      checks.push({
        key: 'webhook',
        label: 'Webhook RN-12 (estado operativo e histórico)',
        passed: false,
        status: 'PENDING',
        summary: 'Pendiente de vinculación GitHub live confirmada antes de auditar el webhook RN-12.',
        errorCode: ghErr?.code ?? 'GITHUB_LINK_NOT_VALIDATED',
        correctiveAction: 'Completa el paso GitHub y habilita el webhook operativo de la GitHub App.',
        targetStep: 'github',
      });
    }

    const rawStatus = (project.status || '').trim().toUpperCase();
    const normalizedStatus = normalizeProjectStatus(project.status);
    const activatableStatus = ACTIVATABLE_RAW_STATUSES.has(rawStatus);

    const impediments: ActivationImpediment[] = checks
      .filter((check) => !check.passed)
      .map((check) => ({
        key: check.key,
        label: check.label,
        code: check.errorCode || 'PRECONDITION_PENDING',
        message: check.summary,
        correctiveAction: check.correctiveAction || 'Completa la configuración pendiente antes de activar.',
        targetStep: check.targetStep,
      }));

    if (!activatableStatus) {
      impediments.unshift({
        key: 'status',
        label: 'Estado del ciclo de vida del proyecto',
        code: 'PROJECT_STATUS_NOT_ACTIVATABLE',
        message: `El estado actual '${project.status}' no admite transición a ACTIVO.`,
        correctiveAction: 'Utiliza un proyecto en estado BORRADOR o CONFIGURACION_INICIAL.',
        targetStep: null,
      });
    }

    const da04Confirmed = Boolean(
      rawStatus === 'ACTIVO' &&
        rawState.setup?.wizard_completed &&
        rawState.setup?.validation_completed &&
        rawState.setup?.github_completed &&
        rawState.setup?.draft_payload?.da04?.da04Confirmed === true,
    );

    const passedCount = checks.filter((c) => c.passed).length;

    return {
      project: {
        id: project.id,
        code: project.code,
        name: project.name,
        status: normalizedStatus,
        rawStatus,
      },
      overallEligible: activatableStatus && checks.every((c) => c.passed),
      activatableStatus,
      alreadyActive: rawStatus === 'ACTIVO' && da04Confirmed,
      da04Confirmed,
      checks,
      impediments,
      summary: {
        passedCount,
        totalCount: checks.length,
        pendingCount: impediments.length,
        checkedAt: new Date().toISOString(),
      },
      references: {
        snapshotId: rawState.snapshot?.id ?? null,
        planningRevisionId: rawState.planning?.confirmed?.id ?? null,
        teamRevisionId: rawState.teamConfig?.confirmed?.id ?? null,
        deliverablesRevisionId: rawState.deliverables?.confirmed?.id ?? null,
        githubIntegrationId: ghElig?.integrationId ?? null,
        githubRevisionId: ghElig?.revisionId ?? null,
        githubRevisionVersion: ghElig?.revisionVersion ?? null,
        repositoryFullName: ghElig?.repositoryFullName ?? null,
        primaryBranch: ghElig?.branch ?? null,
        webhookOperationalState,
        historicalCertification,
      },
    };
  }
}
