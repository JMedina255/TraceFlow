import {
  Injectable,
  Inject,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  BadRequestException,
  BadGatewayException,
  PreconditionFailedException,
} from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import { ProjectsRepository, ProjectEntity } from '../projects/projects.repository.js';
import { OrganizationsRepository } from '../organizations/organizations.repository.js';
import { ProjectPlanningRepository } from '../projects/project-planning.repository.js';
import { AuditService } from '../audit/audit.service.js';
import { GitHubRepository } from './github.repository.js';
import { IGitHubApiClient, type InstallationToken } from './github-api.client.js';
import { evaluateRepositoryCapabilities, type RepositoryCapabilities } from './github-capabilities.js';
import type { AuthenticatedUser } from '../../common/types/index.js';
import type { LinkRepoDto } from './dtos/link-repo.dto.js';
import type { CreateRepoDraftDto } from './dtos/create-repo-draft.dto.js';
import type { ConfirmGitConfigDto, SaveGitConfigDraftDto } from './dtos/git-config.dto.js';
import type { RegisterGitHubInstallationDto } from './dtos/register-installation.dto.js';
import * as fs from 'node:fs';
import type {
  GitHubEventEntity,
  GitHubEventProcessingStatus,
  GitHubIntegrationEntity,
  GitHubRepoDetails,
  GitHubValidationStatus,
  OrganizationGitHubInstallationEntity,
  GitHubInstallationDetails,
} from './github.entity.js';
import {
  buildGitHubInstallUrl,
  evaluateMissingAppPermissions,
  type GitHubBranchesResponse,
  type GitHubCapabilitiesMatrix,
  type GitHubCollaboratorsResponse,
  type GitHubConnectionState,
  type GitHubDiagnosticsResponse,
  type GitHubDirectoryRepositoryItem,
  type GitHubDirectoryResponse,
  type GitHubInstallationDiagnostic,
  type GitHubLastCommitResponse,
  type OrganizationInstallationSummary,
  type ProjectGitHubEventSummaryItem,
  type ProjectGitHubEventsResponse,
  type ProjectGitHubInstallationsResponse,
  type RegisterGitHubInstallationResult,
  type WebhookReadinessState,
  ACTIVATION_GITHUB_APP_PERMISSIONS,
  LINK_GITHUB_APP_PERMISSIONS,
  READ_GITHUB_APP_PERMISSIONS,
  sanitizeGitHubDiagnosticText,
} from './github-diagnostics.js';
import {
  buildBranchSyncSummary,
  computeGitConfigHash,
  evaluateGitConfigRevalidation,
  GIT_STRATEGY_CONTRACTS,
  type GitHubConfigContextEcsReference,
  type GitHubConfigContextResponse,
  type GitHubConfigRevalidation,
  type GitHubConfigRevision,
  resolveSuggestedGitStrategy,
  validateBranchDependencyGraph,
  validateGitBranchName,
  validateAndNormalizeGitConfig,
} from './github-config-context.js';
import type pg from 'pg';

@Injectable()
export class GitHubService {
  constructor(
    @Inject(DatabaseService)
    private readonly db: DatabaseService,
    @Inject(ProjectsRepository)
    private readonly projectsRepo: ProjectsRepository,
    @Inject(OrganizationsRepository)
    private readonly orgRepo: OrganizationsRepository,
    @Inject(ProjectPlanningRepository)
    private readonly planningRepo: ProjectPlanningRepository,
    @Inject(GitHubRepository)
    private readonly githubRepo: GitHubRepository,
    @Inject('IGitHubApiClient')
    private readonly githubClient: IGitHubApiClient,
    @Inject(AuditService)
    private readonly auditService: AuditService
  ) {}

  // ==========================================================================
  // AUTORIZACIÓN ESTRICTA Y SEGREGACIÓN MULTITENANT (ADR-011 / H04A Precondición)
  // ==========================================================================
  private async getAuthorizedProject(
    projectIdOrCode: string,
    callerUser: AuthenticatedUser
  ): Promise<ProjectEntity> {
    if (callerUser.activeRoleId === 'PU-08') {
      throw new ForbiddenException(
        'Acceso denegado: el perfil administrativo PU-08 no opera proyectos ni integraciones GitHub.'
      );
    }
    const project = await this.projectsRepo.findByIdOrCode(projectIdOrCode);
    if (!project) {
      throw new NotFoundException(`Proyecto '${projectIdOrCode}' no encontrado.`);
    }

    if (this.db.getDatabaseMode() === 'postgres' && !project.organization_id) {
      throw new ForbiddenException(
        `Acceso denegado: El proyecto '${project.code}' no tiene organización asignada (DA-02).`
      );
    }

    let member: any = null;
    if (project.organization_id) {
      member = await this.orgRepo.findMember(project.organization_id, callerUser.id);
      if (!member || member.status !== 'ACTIVE') {
        throw new ForbiddenException(
          `Acceso denegado (DA-06): El usuario '${callerUser.code}' no es miembro activo de la organización propietaria.`
        );
      }
    }

    let isAuthorized = false;
    if (member && ['OWNER', 'ADMIN', 'AUDITOR'].includes(member.role_in_org)) {
      isAuthorized = true;
    }

    if (project.created_by === callerUser.id || project.manager_id === callerUser.id) {
      isAuthorized = true;
    }

    if (!isAuthorized) {
      const assignments = await this.projectsRepo.findUserProjectAssignments(callerUser.id);
      if (assignments.includes(project.id) || assignments.includes(project.code)) {
        isAuthorized = true;
      } else {
        const teamRoles = await this.planningRepo.findTeamRolesByProjectId(project.id);
        if (teamRoles.some((tr) => tr.user_id === callerUser.id && tr.status === 'ACTIVE')) {
          isAuthorized = true;
        }
      }
    }

    if (!isAuthorized && this.db.getDatabaseMode() === 'mock') {
      if (
        callerUser.assignedProjectIds?.includes(project.id) ||
        callerUser.assignedProjectIds?.includes(project.code)
      ) {
        isAuthorized = true;
      }
    }

    if (!isAuthorized) {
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
        `Acceso denegado: Se requiere rol de Propietario/Administrador de la organización o Gestor asignado del proyecto (PU-02) para administrar la integración GitHub.`
      );
    }
  }

  // ==========================================================================
  // CONSULTA DE ESTADO Y REPOSITORIOS DISPONIBLES (H04A-R02 Aislamiento)
  // ==========================================================================
  async getIntegrationStatus(
    projectIdOrCode: string,
    callerUser: AuthenticatedUser
  ): Promise<{
    configured: boolean;
    integration: GitHubIntegrationEntity | null;
  }> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    const integration = await this.githubRepo.findByProjectId(project.id);
    const configured = integration?.validation_status === 'VALIDATED';

    return {
      configured: configured && (this.githubClient.isMock ||
        Boolean((await this.getLinkedRepositoryCapabilities(project, integration))?.canLink)),
      integration: integration || null,
    };
  }

  private async canConfigureProject(
    project: ProjectEntity,
    callerUser: AuthenticatedUser,
  ): Promise<boolean> {
    try {
      await this.assertAdminOrManager(project, callerUser);
      return true;
    } catch {
      return false;
    }
  }

  async getDiagnostics(
    projectIdOrCode: string,
    callerUser: AuthenticatedUser,
  ): Promise<GitHubDiagnosticsResponse> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    const canConfigure = await this.canConfigureProject(project, callerUser);

    const [integration, orgInstallations] = await Promise.all([
      this.githubRepo.findByProjectId(project.id),
      project.organization_id
        ? this.githubRepo.findActiveInstallationsByOrg(project.organization_id)
        : Promise.resolve([]),
    ]);

    const appIdConfigured = Boolean(process.env.GITHUB_APP_ID?.trim());
    const keyInline = Boolean(process.env.GITHUB_APP_PRIVATE_KEY?.trim());
    const keyPath = process.env.GITHUB_APP_PRIVATE_KEY_PATH?.trim() || '';
    const keyFileAvailable = Boolean(keyPath && fs.existsSync(keyPath));
    const privateKeySource: 'ENV' | 'FILE' | 'NONE' = keyInline
      ? 'ENV'
      : keyPath
        ? 'FILE'
        : 'NONE';
    const privateKeyConfigured = keyInline || keyFileAvailable;
    const webhookSecretConfigured = Boolean(process.env.GITHUB_WEBHOOK_SECRET?.trim());
    const clientMode = (process.env.GITHUB_CLIENT_MODE || '').trim() || (this.githubClient.isMock ? 'mock' : 'live');
    const allowMockEnv = process.env.ALLOW_MOCK_GITHUB === 'true';

    const probe = await this.githubClient.probeAppConnection();
    const isMockMode = this.githubClient.isMock;
    const appSlug = probe.app?.slug || process.env.GITHUB_APP_SLUG?.trim() || null;
    const installUrl = buildGitHubInstallUrl(appSlug);

    const installations: GitHubInstallationDiagnostic[] = [];
    let liveConnectionFailure: string | null = null;

    for (const orgInst of orgInstallations) {
      if (isMockMode || probe.state === 'AUTHENTICATED') {
        try {
          const remote = await this.githubClient.getInstallation(orgInst.installation_id);
          const loginMatches = remote.id === orgInst.installation_id &&
            remote.account.login.toLowerCase() === orgInst.account_login.toLowerCase();
          const targetMatches = !orgInst.target_id
            || Number(orgInst.target_id) === Number(remote.account.id);
          const identityVerified = loginMatches && targetMatches;
          const accountIdVerified = identityVerified && Boolean(orgInst.target_id);
          const granted = remote.permissions ?? {};
          const suspended = Boolean(remote.suspended_at);
          installations.push({
            installationId: orgInst.installation_id,
            accountLogin: orgInst.account_login,
            accountType: orgInst.account_type,
            status: suspended ? 'SUSPENDED' : orgInst.status,
            repositorySelection: remote.repository_selection || orgInst.repository_selection || 'selected',
            reachable: !suspended,
            identityVerified,
            accountIdVerified,
            permissions: granted,
            missingPermissions: evaluateMissingAppPermissions(granted, READ_GITHUB_APP_PERMISSIONS),
            error: suspended ? 'La instalación está suspendida en GitHub.'
              : identityVerified ? null : 'La cuenta remota de la instalación no coincide con la registrada en la organización.',
          });
        } catch (err: any) {
          const status = err?.status;
          const isMissing = status === 404 || err?.code === 'INSTALLATION_NOT_FOUND';
          const msg = sanitizeGitHubDiagnosticText(
            isMissing
              ? `Instalación ${orgInst.installation_id} no encontrada o desinstalada en GitHub.`
              : (err?.message || 'Fallo de comunicación al consultar la instalación en GitHub.'),
          );
          if (!isMockMode && !isMissing && !liveConnectionFailure) {
            liveConnectionFailure = msg;
          }
          installations.push({
            installationId: orgInst.installation_id,
            accountLogin: orgInst.account_login,
            accountType: orgInst.account_type,
            status: orgInst.status,
            repositorySelection: orgInst.repository_selection || 'selected',
            reachable: false,
            identityVerified: false,
            permissions: orgInst.permissions ?? {},
            missingPermissions: evaluateMissingAppPermissions(orgInst.permissions, READ_GITHUB_APP_PERMISSIONS),
            error: msg,
          });
        }
      } else {
        installations.push({
          installationId: orgInst.installation_id,
          accountLogin: orgInst.account_login,
          accountType: orgInst.account_type,
          status: orgInst.status,
          repositorySelection: orgInst.repository_selection || 'selected',
          reachable: false,
          identityVerified: false,
          permissions: orgInst.permissions ?? {},
          missingPermissions: evaluateMissingAppPermissions(orgInst.permissions, READ_GITHUB_APP_PERMISSIONS),
          error: null,
        });
      }
    }

    const activeRepo = integration && integration.validation_status !== 'UNLINKED' ? integration : null;
    const repoCapabilities = activeRepo ? await this.getLinkedRepositoryCapabilities(project, activeRepo) : null;
    const repoPermissionDenied = Boolean(
      activeRepo && !isMockMode && !repoCapabilities?.canLink,
    );
    const hasProbePermissions = Boolean(!isMockMode && probe.ok && probe.app?.permissions && Object.keys(probe.app.permissions).length > 0);
    const appMissingReadPermissions = hasProbePermissions
      ? evaluateMissingAppPermissions(probe.app?.permissions, READ_GITHUB_APP_PERMISSIONS)
      : [];
    const appMissingLinkPermissions = hasProbePermissions
      ? evaluateMissingAppPermissions(probe.app?.permissions, LINK_GITHUB_APP_PERMISSIONS)
      : [];
    const healthyInstallations = installations.filter(
      inst => inst.reachable && inst.identityVerified && inst.missingPermissions.length === 0,
    );
    const hasHealthyInstallation = appMissingReadPermissions.length === 0 && healthyInstallations.length > 0;
    const writableInstallations = healthyInstallations.filter(
      inst => evaluateMissingAppPermissions(inst.permissions, LINK_GITHUB_APP_PERMISSIONS).length === 0,
    );
    const hasPermissionGap = repoPermissionDenied
      || appMissingReadPermissions.length > 0
      || installations.some(
        inst => inst.reachable && (inst.missingPermissions.length > 0 || !inst.identityVerified),
      );

    const canReadApp = (isMockMode || (probe.ok && appMissingReadPermissions.length === 0)) && !liveConnectionFailure;
    const canReadCatalog = canReadApp && (installations.length === 0 || hasHealthyInstallation);
    const linkMissing: string[] = [];
    if (!canReadApp) {
      linkMissing.push(...(appMissingReadPermissions.length > 0 ? appMissingReadPermissions : ['autenticación GitHub App']));
    }
    if (!hasHealthyInstallation) {
      linkMissing.push('instalación organizacional activa');
    }
    if (appMissingLinkPermissions.length > 0 || (healthyInstallations.length > 0 && writableInstallations.length === 0)) {
      for (const perm of (appMissingLinkPermissions.length > 0 ? appMissingLinkPermissions : ['contents:write'])) {
        if (!linkMissing.includes(perm)) linkMissing.push(perm);
      }
    }
    if (!repoCapabilities?.canLink) linkMissing.push('escritura acreditada en la rama principal del repositorio');

    const canLink =
      !isMockMode &&
      canReadApp &&
      hasHealthyInstallation &&
      appMissingLinkPermissions.length === 0 &&
      writableInstallations.length > 0 &&
      Boolean(repoCapabilities?.canLink);
    const writeMissing = isMockMode
      ? ['GITHUB_CLIENT_MODE=live', ...linkMissing]
      : [...new Set([...(canLink ? [] : linkMissing), ...(appMissingLinkPermissions.length > 0 ? appMissingLinkPermissions : [])])];
    const linkMissingEffective = isMockMode
      ? ['GITHUB_CLIENT_MODE=live', ...linkMissing]
      : linkMissing;
    const webhookMissing: string[] = [];
    if (isMockMode) webhookMissing.push('GITHUB_CLIENT_MODE=live');
    if (!webhookSecretConfigured) webhookMissing.push('GITHUB_WEBHOOK_SECRET');
    if (!hasHealthyInstallation) webhookMissing.push('instalación organizacional activa');
    const repoActivated = !isMockMode && Boolean(activeRepo?.validation_status === 'VALIDATED' && repoCapabilities?.canLink);
    const activationMissing: string[] = [];
    if (isMockMode) activationMissing.push('GITHUB_CLIENT_MODE=live (modo mock no acredita vinculación real ni habilita activación)');
    if (!repoActivated) {
      activationMissing.push('vinculación VALIDATED con escritura acreditada (github_completed)');
    }

    const capabilities: GitHubCapabilitiesMatrix = {
      readCatalog: {
        enabled: canReadCatalog,
        missingRequirements: canReadApp
          ? (installations.length > 0 && !hasHealthyInstallation ? ['instalación organizacional accesible y verificada'] : [])
          : (appMissingReadPermissions.length > 0 ? appMissingReadPermissions : ['credenciales/conexión GitHub App']),
        reason: canReadCatalog
          ? 'Permite autenticación /app, verificación de instalaciones y consulta de repositorios/ramas en solo lectura.'
          : 'No es posible consultar el catálogo GitHub hasta autenticar con metadata:read y contents:read.',
      },
      linkRepository: {
        enabled: canLink,
        missingRequirements: linkMissingEffective,
        reason: isMockMode
          ? 'Modo simulado activo (mock): permite validar flujos locales, pero no acredita vinculación real con GitHub.'
          : canLink
            ? 'Permite vincular y revalidar con escritura acreditada en la rama registrada.'
            : 'Requiere un token vigente y escritura acreditada en la rama registrada.',
      },
      writeOperations: {
        enabled: canLink,
        missingRequirements: writeMissing,
        reason: isMockMode
          ? 'Modo simulado activo (mock): no ejecuta escrituras reales sobre repositorios en GitHub.'
          : canLink
            ? 'Actualización de referencia acreditada en la rama registrada.'
            : 'La escritura exige permiso del token, evidencia vigente y verificación de reglas por rama.',
      },
      webhooks: {
        enabled: !isMockMode && webhookSecretConfigured && hasHealthyInstallation,
        missingRequirements: webhookMissing,
        reason: isMockMode
          ? 'Webhooks deshabilitados en modo simulado (mock).'
          : webhookSecretConfigured && hasHealthyInstallation
            ? 'Recepción HMAC-SHA256 lista para eventos firmados de la instalación.'
            : 'Webhooks deshabilitados hasta configurar GITHUB_WEBHOOK_SECRET y registrar instalación activa.',
      },
      projectActivation: {
        enabled: repoActivated,
        missingRequirements: activationMissing,
        reason: isMockMode
          ? 'El modo mock no acredita una vinculación real ni permite activación del proyecto.'
          : repoActivated
            ? 'Integración SCM acreditada para requisito github_completed en activación integral.'
            : 'La activación requiere una vinculación VALIDATED y escritura acreditada.',
      },
    };

    let state: GitHubConnectionState;
    let summary: string;
    const remediationSteps: string[] = [];

    if (isMockMode) {
      state = 'MOCK';
      summary = 'Modo simulado activo (sin llamadas reales a GitHub API). Prohibido en producción.';
      remediationSteps.push(
        'Configura GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY_PATH y GITHUB_WEBHOOK_SECRET con GITHUB_CLIENT_MODE=live y ALLOW_MOCK_GITHUB=false para operar con una GitHub App real.',
      );
      if (installations.length === 0) {
        remediationSteps.push('No hay instalaciones activas registradas para la organización en la base local.');
      }
    } else if (probe.state === 'NOT_CONFIGURED') {
      state = 'NOT_CONFIGURED';
      summary = probe.reason || 'GitHub App no configurada en el servidor backend.';
      remediationSteps.push(
        'Registra la GitHub App siguiendo la guía mínima (docs/guias/GUIA_GITHUB_APP_MINIMA.md).',
        'Configura GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY_PATH (o GITHUB_APP_PRIVATE_KEY) y GITHUB_CLIENT_MODE=live.',
      );
    } else if (probe.state === 'CONNECTION_ERROR' || liveConnectionFailure) {
      state = 'CONNECTION_ERROR';
      summary = liveConnectionFailure || probe.reason || 'Error de conexión o autenticación con GitHub API.';
      remediationSteps.push(
        'Verifica que GITHUB_APP_ID corresponda a la clave privada PEM vigente y que el reloj del servidor esté sincronizado.',
        'Confirma conectividad saliente TLS hacia https://api.github.com.',
      );
    } else if (hasPermissionGap) {
      state = 'INSUFFICIENT_PERMISSIONS';
      summary = appMissingReadPermissions.length > 0
        ? `GitHub App autenticada (${appSlug ?? 'app'}), pero faltan permisos mínimos de consulta: ${appMissingReadPermissions.join(', ')}.`
        : 'GitHub App autenticada, pero la instalación o repositorio presenta permisos insuficientes o identidad inconsistente.';
      remediationSteps.push(
        'Para consulta en solo lectura otorga Metadata (Read) y Contents (Read); para vincular repositorios con push otorga Contents (Read & write).',
      );
      if (appMissingReadPermissions.length > 0) {
        remediationSteps.push(`Permisos de lectura faltantes en la GitHub App: ${appMissingReadPermissions.join(', ')}.`);
      }
      if (installUrl) {
        remediationSteps.push(`Revisa los permisos de instalación en ${installUrl}.`);
      }
    } else if (hasHealthyInstallation) {
      state = 'INSTALLATION_AVAILABLE';
      const pendingOps: string[] = [];
      if (!capabilities.linkRepository.enabled) pendingOps.push('vinculación/escritura acreditada');
      if (!capabilities.webhooks.enabled) pendingOps.push('webhooks (GITHUB_WEBHOOK_SECRET)');
      if (!capabilities.projectActivation.enabled) pendingOps.push('activación integral (github_completed)');
      summary = activeRepo
        ? `GitHub App operativa con instalación verificada y repositorio ${activeRepo.repo_full_name} vinculado.`
        : pendingOps.length > 0
          ? `Conexión e instalación válidas para consulta en solo lectura; capacidades operativas pendientes: ${pendingOps.join(', ')}.`
          : 'GitHub App autenticada e instalación verificada disponible para la organización del proyecto.';
      if (!capabilities.linkRepository.enabled) {
        remediationSteps.push('Consulta el directorio para verificar la escritura en la rama principal del repositorio.');
      }
      if (!webhookSecretConfigured) {
        remediationSteps.push('Configura GITHUB_WEBHOOK_SECRET antes de recibir webhooks firmados de GitHub.');
      }
    } else {
      state = 'AUTHENTICATED';
      const writeNote = appMissingLinkPermissions.length > 0
        ? ` Lectura mínima lista (${Object.keys(READ_GITHUB_APP_PERMISSIONS).join(', ')}); vinculación/escritura pendiente (${appMissingLinkPermissions.join(', ')}).`
        : '';
      summary = installations.length === 0
        ? `GitHub App autenticada en solo lectura; falta registrar la instalación en la organización del proyecto.${writeNote}`
        : `GitHub App autenticada, pero las instalaciones registradas no están accesibles en GitHub.${writeNote}`;
      remediationSteps.push(
        installUrl
          ? `Instala la GitHub App en la organización propietaria desde ${installUrl} y registra su installation_id.`
          : 'Instala la GitHub App en la organización propietaria y registra el installation_id obtenido.',
      );
      if (appMissingLinkPermissions.length > 0) {
        remediationSteps.push(`Capacidades de vinculación y escritura en espera: requieren ${appMissingLinkPermissions.join(', ')} (push).`);
      }
      if (!webhookSecretConfigured) {
        remediationSteps.push('Webhooks entrantes inactivos hasta configurar GITHUB_WEBHOOK_SECRET.');
      }
    }

    return {
      project: {
        id: project.id,
        code: project.code,
        name: project.name,
        organizationId: project.organization_id ?? null,
      },
      canConfigure,
      state,
      mode: isMockMode ? 'mock' : 'live',
      silentFallbackAllowed: false,
      summary,
      checkedAt: new Date().toISOString(),
      credentials: {
        appIdConfigured,
        privateKeyConfigured,
        privateKeySource,
        webhookSecretConfigured,
        clientMode,
        allowMockEnv,
      },
      app: {
        verified: probe.ok && !isMockMode,
        slug: appSlug,
        name: probe.app?.name || null,
        htmlUrl: probe.app?.htmlUrl || null,
        installUrl,
      },
      requiredPermissions: { ...READ_GITHUB_APP_PERMISSIONS },
      linkRequiredPermissions: { ...LINK_GITHUB_APP_PERMISSIONS },
      capabilities,
      installations,
      repository: {
        linked: Boolean(activeRepo),
        repoFullName: activeRepo?.repo_full_name ?? null,
        defaultBranch: activeRepo?.default_branch ?? null,
        visibility: activeRepo?.visibility ?? null,
        validationStatus: activeRepo?.validation_status ?? null,
        hasPushPermission: Boolean(activeRepo?.permissions?.push),
        capabilities: repoCapabilities,
        lastValidatedAt: activeRepo?.last_validated_at ?? null,
        validationErrorMessage: sanitizeGitHubDiagnosticText(activeRepo?.validation_error_message),
      },
      remediationSteps,
    };
  }

  async getAvailableRepositories(
    projectIdOrCode: string,
    installationId: number | undefined,
    callerUser: AuthenticatedUser
  ): Promise<GitHubRepoDetails[]> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    await this.assertAdminOrManager(project, callerUser);

    const { orgInstallation } = await this.resolveVerifiedOrgInstallation(project, installationId);
    const token = await this.getVerifiedInstallationToken(orgInstallation.installation_id);
    return this.githubClient.listInstallationRepositories(orgInstallation.installation_id, token?.token);
  }

  private async resolveVerifiedOrgInstallation(
    project: ProjectEntity,
    installationId: number | undefined,
    client?: pg.PoolClient,
  ): Promise<{
    orgInstallation: OrganizationGitHubInstallationEntity;
    installDetails: GitHubInstallationDetails;
    permissions: Record<string, string>;
  }> {
    const activeInstallations = project.organization_id
      ? await this.githubRepo.findActiveInstallationsByOrg(project.organization_id, client)
      : [];
    if (activeInstallations.length === 0) {
      throw new ForbiddenException(
        `La organización del proyecto '${project.code}' no tiene instalaciones GitHub App activas registradas.`,
      );
    }

    if (installationId !== undefined && (!Number.isSafeInteger(installationId) || installationId < 1)) {
      throw new BadRequestException('El installationId debe ser un entero positivo.');
    }
    const orgInstallation = installationId !== undefined
      ? activeInstallations.find((inst) => inst.installation_id === installationId)
      : activeInstallations[0];

    if (!orgInstallation || orgInstallation.status !== 'ACTIVE') {
      throw new ForbiddenException(
        `Acceso denegado: la instalación GitHub ${installationId} no pertenece a la organización del proyecto.`,
      );
    }

    let installDetails: GitHubInstallationDetails;
    try {
      installDetails = await this.githubClient.getInstallation(orgInstallation.installation_id);
    } catch (err: any) {
      if (err?.code === 'INSTALLATION_NOT_FOUND' || err?.status === 404) {
        throw new NotFoundException(
          `La instalación GitHub ${orgInstallation.installation_id} no existe o fue retirada en GitHub.`,
        );
      }
      throw new BadRequestException(
        sanitizeGitHubDiagnosticText(err?.message || 'Error al verificar instalación GitHub.'),
      );
    }

    if (installDetails.suspended_at) {
      throw new ForbiddenException('La instalación está suspendida en GitHub.');
    }
    if (installDetails.id !== orgInstallation.installation_id ||
        installDetails.account.login.toLowerCase() !== orgInstallation.account_login.toLowerCase()) {
      throw new ForbiddenException(
        `Inconsistencia de cuenta GitHub: '${installDetails.account.login}' no coincide con '${orgInstallation.account_login}'.`,
      );
    }
    if (
      orgInstallation.target_id &&
      Number(orgInstallation.target_id) !== Number(installDetails.account.id)
    ) {
      throw new ForbiddenException(
        'Inconsistencia crítica de identidad numérica de cuenta GitHub (SEC-04).',
      );
    }

    const permissions = installDetails.permissions ?? {};
    const missingRead = evaluateMissingAppPermissions(permissions, READ_GITHUB_APP_PERMISSIONS);
    if (missingRead.length > 0) {
      throw new ForbiddenException(
        `Permisos insuficientes para consulta en solo lectura: faltan ${missingRead.join(', ')}.`,
      );
    }

    return { orgInstallation, installDetails, permissions };
  }

  private async getVerifiedInstallationToken(installationId: number): Promise<InstallationToken | undefined> {
    if (this.githubClient.isMock) return undefined;
    const token = await this.githubClient.getInstallationAccessToken(installationId).catch(() => {
      throw new BadGatewayException('No se pudo verificar el token vigente de la instalación GitHub.');
    });
    if (!(Date.parse(token.expiresAt) > Date.now()) ||
        evaluateMissingAppPermissions(token.permissions, READ_GITHUB_APP_PERMISSIONS).length > 0) {
      throw new ForbiddenException('El token vigente de la instalación carece de permisos de lectura.');
    }
    return token;
  }

  private async getScopedRepository(
    project: ProjectEntity,
    installationId: number | undefined,
    owner: string,
    repo: string,
    expectedRepoId?: number | null,
    client?: pg.PoolClient,
  ) {
    const { orgInstallation, installDetails, permissions } = await this.resolveVerifiedOrgInstallation(project, installationId, client);
    const id = orgInstallation.installation_id;
    const token = await this.getVerifiedInstallationToken(id);
    const catalog = await this.githubClient.listInstallationRepositories(id, token?.token).catch(() => {
      throw new BadGatewayException('No se pudo verificar el catálogo autorizado en GitHub.');
    });
    const requested = `${owner}/${repo}`.toLowerCase();
    const authorized = catalog.find(item => item.full_name.toLowerCase() === requested);
    if (!authorized) {
      throw new ForbiddenException('El repositorio no está autorizado en el catálogo de la instalación GitHub.');
    }
    if (expectedRepoId != null && Number(authorized.id) !== Number(expectedRepoId)) {
      throw new NotFoundException('El repositorio remoto no coincide con el identificador numérico registrado.');
    }
    const repository = await this.githubClient.getRepository(authorized.owner.login, authorized.name, id, token?.token).catch((error: unknown) => {
      const status = (error as { status?: number } | null)?.status;
      if (status === 404) throw new NotFoundException('El repositorio autorizado ya no es accesible en GitHub.');
      if (status === 403) throw new ForbiddenException('GitHub denegó los metadatos del repositorio autorizado.');
      throw new BadGatewayException('No se pudieron verificar los metadatos del repositorio en GitHub.');
    });
    if (repository.id !== authorized.id || repository.full_name.toLowerCase() !== requested) {
      throw new ForbiddenException('Los metadatos del repositorio difieren del catálogo autorizado.');
    }
    return { orgInstallation, installDetails, permissions, token, repository };
  }

  private evaluateScopedRepository(
    scoped: {
      orgInstallation: OrganizationGitHubInstallationEntity;
      permissions: Record<string, string>;
      token?: InstallationToken;
      repository: GitHubRepoDetails;
    },
    branch: string,
    selectedBranchOnly = false,
  ) {
    return evaluateRepositoryCapabilities({
      client: this.githubClient,
      installationId: scoped.orgInstallation.installation_id,
      installationPermissions: scoped.permissions,
      accountIdVerified: Boolean(scoped.orgInstallation.target_id),
      token: scoped.token,
      repository: scoped.repository,
      branch,
      selectedBranchOnly,
    });
  }

  private async getLinkedRepositoryCapabilities(project: ProjectEntity, integration: GitHubIntegrationEntity) {
    if (this.githubClient.isMock) return null;
    try {
      const scoped = await this.getScopedRepository(
        project, integration.installation_id, integration.repo_owner, integration.repo_name, integration.github_repo_id,
      );
      return await this.evaluateScopedRepository(scoped, integration.default_branch);
    } catch {
      // Status queries remain available, with accreditation denied on upstream failures.
      return null;
    }
  }

  async getRepositoryCapabilities(
    projectIdOrCode: string,
    owner: string,
    repo: string,
    query: { installationId?: number; branch?: string },
    callerUser: AuthenticatedUser,
  ): Promise<RepositoryCapabilities> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    const scoped = await this.getScopedRepository(project, query.installationId, owner, repo);
    const branch = query.branch ?? scoped.repository.default_branch;
    if (typeof branch !== 'string' || validateGitBranchName(branch)) throw new BadRequestException('Nombre de rama inválido.');
    return this.evaluateScopedRepository(scoped, branch);
  }

  async getRepositoriesDirectory(
    projectIdOrCode: string,
    query: {
      installationId?: number;
      q?: string;
      visibility?: string;
      linkStatus?: string;
      permission?: string;
      page?: number;
      pageSize?: number;
    },
    callerUser: AuthenticatedUser,
  ): Promise<GitHubDirectoryResponse> {
    const diagnostics = await this.getDiagnostics(projectIdOrCode, callerUser);
    const installationsWithLinkGap = diagnostics.installations.map((inst) => ({
      ...inst,
      missingLinkPermissions: evaluateMissingAppPermissions(inst.permissions, LINK_GITHUB_APP_PERMISSIONS),
    }));

    if (query.installationId !== undefined) {
      const requested = installationsWithLinkGap.find((i) => i.installationId === query.installationId);
      if (!requested) {
        throw new ForbiddenException(
          `Acceso denegado: la instalación GitHub ${query.installationId} no pertenece a la organización del proyecto.`,
        );
      }
    }

    const selected =
      (query.installationId !== undefined
        ? installationsWithLinkGap.find((i) => i.installationId === query.installationId)
        : undefined)
      ?? installationsWithLinkGap.find((i) => i.reachable && i.identityVerified && i.missingPermissions.length === 0)
      ?? installationsWithLinkGap[0]
      ?? null;

    let rawRepos: GitHubRepoDetails[] = [];
    let token: InstallationToken | undefined;
    const remediationSteps = [...diagnostics.remediationSteps];
    let effectiveSummary = diagnostics.summary;
    let effectiveState = diagnostics.state;
    const effectiveCapabilities = {
      ...diagnostics.capabilities,
      readCatalog: { ...diagnostics.capabilities.readCatalog },
    };

    if (selected && selected.missingPermissions.length > 0) {
      effectiveState = 'INSUFFICIENT_PERMISSIONS';
      effectiveCapabilities.readCatalog = {
        enabled: false,
        missingRequirements: [...selected.missingPermissions],
        reason: `La instalación seleccionada (${selected.accountLogin}) carece de permisos mínimos de lectura: ${selected.missingPermissions.join(', ')}.`,
      };
      effectiveSummary = effectiveCapabilities.readCatalog.reason;
      remediationSteps.unshift(effectiveCapabilities.readCatalog.reason);
    }

    const selectedCanRead = Boolean(
      selected &&
      selected.reachable &&
      selected.identityVerified &&
      selected.missingPermissions.length === 0 &&
      effectiveCapabilities.readCatalog.enabled,
    );

    if (selected && selectedCanRead) {
      try {
        token = await this.getVerifiedInstallationToken(selected.installationId);
        rawRepos = await this.githubClient.listInstallationRepositories(selected.installationId, token?.token);
      } catch (err: any) {
        effectiveSummary = sanitizeGitHubDiagnosticText(
          err?.message || 'Error al consultar repositorios autorizados de la instalación GitHub.',
        );
        remediationSteps.unshift(effectiveSummary);
        rawRepos = [];
        effectiveCapabilities.readCatalog = { enabled: false, missingRequirements: ['token y catálogo vigentes'], reason: effectiveSummary };
      }
    }

    const activeLinks = await this.githubRepo.findActiveIntegrationsByRepoIds(rawRepos.map((r) => r.id));
    const linkByRepoId = new Map(activeLinks.map((link) => [link.github_repo_id, link]));
    const allItems: GitHubDirectoryRepositoryItem[] = await Promise.all(rawRepos.map(async (repo) => {
      const link = linkByRepoId.get(repo.id);
      const linkStatus = !link
        ? 'UNLINKED'
        : link.project_id === diagnostics.project.id
          ? 'LINKED_CURRENT'
          : 'LINKED_OTHER';
      const capabilities = await evaluateRepositoryCapabilities({
        client: this.githubClient, installationId: selected!.installationId,
        installationPermissions: selected!.permissions, accountIdVerified: selected!.accountIdVerified === true,
        token, repository: repo, branch: repo.default_branch,
      });
      const effectiveAccess = capabilities.canLink ? 'WRITE_PUSH' : capabilities.simulatedLink ? 'SIMULATED'
        : capabilities.read ? 'READ_ONLY' : 'NO_ACCESS';
      return {
        id: repo.id,
        installationId: selected!.installationId,
        name: repo.name,
        fullName: repo.full_name,
        ownerLogin: repo.owner.login,
        ownerType: repo.owner.type,
        visibility: repo.visibility,
        isPrivate: repo.private,
        defaultBranch: repo.default_branch,
        htmlUrl: repo.html_url,
        description: sanitizeGitHubDiagnosticText(repo.description ?? null) || null,
        permissions: repo.permissions,
        capabilities,
        effectiveAccess,
        linkStatus,
        linkedProjectCode: linkStatus === 'LINKED_CURRENT' ? diagnostics.project.code : null,
        canLinkWithCurrentPermissions: capabilities.canLink && diagnostics.canConfigure && linkStatus !== 'LINKED_OTHER',
      };
    }));
    const canLink = allItems.some(item => item.canLinkWithCurrentPermissions);
    const canWrite = allItems.some(item => item.capabilities.canLink);
    effectiveCapabilities.linkRepository = {
      enabled: canLink,
      reason: canLink ? 'Vinculación disponible para una rama con escritura acreditada.'
        : 'La vinculación requiere una rama con escritura acreditada y permiso de configuración.',
      missingRequirements: canLink ? [] : ['escritura acreditada y autorización de configuración'],
    };
    effectiveCapabilities.writeOperations = {
      enabled: canWrite,
      reason: canWrite ? 'Escritura acreditada en una rama principal verificada del catálogo.'
        : 'Consulta las capacidades por operación y rama de cada repositorio.',
      missingRequirements: canWrite ? [] : ['escritura acreditada en la rama principal'],
    };

    const q = (query.q || '').trim().toLowerCase();
    const visibilityFilter = (query.visibility || 'ALL').trim().toLowerCase();
    const linkFilter = (query.linkStatus || 'ALL').trim().toUpperCase();
    const permFilter = (query.permission || 'ALL').trim().toUpperCase();

    const filtered = allItems.filter((item) => {
      if (q) {
        const hay = `${item.fullName} ${item.ownerLogin} ${item.description ?? ''} ${item.defaultBranch}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (visibilityFilter !== 'all' && item.visibility.toLowerCase() !== visibilityFilter) {
        return false;
      }
      if (linkFilter !== 'ALL' && item.linkStatus !== linkFilter) {
        return false;
      }
      if (permFilter === 'PUSH' && item.effectiveAccess !== 'WRITE_PUSH') {
        return false;
      }
      if (permFilter === 'READ_ONLY' && item.effectiveAccess !== 'READ_ONLY') {
        return false;
      }
      return true;
    });

    const pageSize = Math.max(1, Math.min(Number(query.pageSize) || 10, 50));
    const totalItems = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const page = Math.max(1, Math.min(Number(query.page) || 1, totalPages));
    const start = (page - 1) * pageSize;

    return {
      project: diagnostics.project,
      canConfigure: diagnostics.canConfigure,
      state: effectiveState,
      mode: diagnostics.mode,
      silentFallbackAllowed: false,
      summary: effectiveSummary,
      checkedAt: diagnostics.checkedAt,
      capabilities: effectiveCapabilities,
      installations: installationsWithLinkGap,
      selectedInstallationId: selected?.installationId ?? null,
      indicators: {
        totalInstallations: installationsWithLinkGap.length,
        reachableInstallations: installationsWithLinkGap.filter((i) => i.reachable && i.identityVerified).length,
        totalRepositories: allItems.length,
        filteredRepositories: filtered.length,
        linkedCurrentCount: allItems.filter((i) => i.linkStatus === 'LINKED_CURRENT').length,
        linkedOtherCount: allItems.filter((i) => i.linkStatus === 'LINKED_OTHER').length,
        pushReadyCount: allItems.filter((i) => i.effectiveAccess === 'WRITE_PUSH').length,
        readOnlyCount: allItems.filter((i) => i.effectiveAccess === 'READ_ONLY').length,
      },
      pagination: {
        page,
        pageSize,
        totalItems,
        totalPages,
      },
      items: filtered.slice(start, start + pageSize),
      remediationSteps,
    };
  }

  async getRepositoryBranches(
    projectIdOrCode: string,
    owner: string,
    repo: string,
    query: { installationId?: number; page?: number; pageSize?: number },
    callerUser: AuthenticatedUser,
  ): Promise<GitHubBranchesResponse> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    const { orgInstallation } = await this.resolveVerifiedOrgInstallation(project, query.installationId);

    const safePage = Math.max(1, Number(query.page) || 1);
    const safePageSize = Math.max(1, Math.min(Number(query.pageSize) || 20, 50));

    let repoDetails: GitHubRepoDetails;
    try {
      repoDetails = await this.githubClient.getRepository(owner, repo, orgInstallation.installation_id);
      const { branches, hasMore } = await this.githubClient.listBranches(
        repoDetails.owner.login,
        repoDetails.name,
        orgInstallation.installation_id,
        safePage,
        safePageSize,
      );
      return {
        projectId: project.id,
        installationId: orgInstallation.installation_id,
        repoFullName: repoDetails.full_name,
        defaultBranch: repoDetails.default_branch,
        pagination: {
          page: safePage,
          pageSize: safePageSize,
          hasMore,
        },
        branches,
      };
    } catch (err: any) {
      if (err instanceof ForbiddenException || err instanceof NotFoundException || err instanceof BadRequestException) {
        throw err;
      }
      if (err?.code === 'REPO_NOT_FOUND' || err?.status === 404) {
        throw new NotFoundException(`Repositorio '${owner}/${repo}' no encontrado o no accesible por la instalación.`);
      }
      throw new BadRequestException(
        sanitizeGitHubDiagnosticText(err?.message || 'Error al consultar ramas del repositorio GitHub.'),
      );
    }
  }

  async getRepositoryCollaborators(
    projectIdOrCode: string,
    owner: string,
    repo: string,
    query: { installationId?: number; page?: number; pageSize?: number },
    callerUser: AuthenticatedUser,
  ): Promise<GitHubCollaboratorsResponse> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    const { page = 1, pageSize = 20 } = query;
    if ([query.installationId ?? 1, page, pageSize].some(value => !Number.isSafeInteger(value) || value < 1) || pageSize > 50) {
      throw new BadRequestException('installationId y page deben ser enteros positivos. pageSize debe estar entre 1 y 50.');
    }

    try {
      const { orgInstallation, repository } = await this.getScopedRepository(project, query.installationId, owner, repo);
      const installationId = orgInstallation.installation_id;
      const { collaborators, hasMore } = await this.githubClient.listCollaborators(
        repository.owner.login, repository.name, installationId, page, pageSize,
      );
      return {
        projectId: project.id,
        installationId,
        repoFullName: repository.full_name,
        pagination: { page, pageSize, hasMore },
        collaborators,
      };
    } catch (error: unknown) {
      if (error instanceof ForbiddenException || error instanceof NotFoundException || error instanceof BadRequestException) throw error;
      const status = (error as { status?: number } | null)?.status;
      if (status === 403) throw new ForbiddenException('GitHub denegó la consulta de colaboradores.');
      if (status === 404) throw new NotFoundException('El listado de colaboradores no está disponible en GitHub.');
      throw new BadGatewayException('No se pudo consultar el listado de colaboradores en GitHub.');
    }
  }

  async getRepositoryLastCommit(
    projectIdOrCode: string,
    owner: string,
    repo: string,
    query: { installationId?: number; branch?: string },
    callerUser: AuthenticatedUser,
  ): Promise<GitHubLastCommitResponse> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    const { orgInstallation } = await this.resolveVerifiedOrgInstallation(project, query.installationId);

    try {
      const repoDetails = await this.githubClient.getRepository(owner, repo, orgInstallation.installation_id);
      const targetBranch = (query.branch || '').trim() || repoDetails.default_branch;
      const branchDetails = await this.githubClient.getBranch(
        repoDetails.owner.login,
        repoDetails.name,
        targetBranch,
        orgInstallation.installation_id,
      );
      const commit = await this.githubClient.getCommit(
        repoDetails.owner.login,
        repoDetails.name,
        branchDetails.sha,
        orgInstallation.installation_id,
      );
      return {
        projectId: project.id,
        installationId: orgInstallation.installation_id,
        repoFullName: repoDetails.full_name,
        branch: branchDetails.name,
        sha: commit.sha,
        shortMessage: sanitizeGitHubDiagnosticText(String(commit.message || '').split(/\r?\n/)[0]),
        authorName: sanitizeGitHubDiagnosticText(commit.author?.name || 'Desconocido'),
        committedAt: commit.author?.date || '',
        filesCount: Array.isArray(commit.files) ? commit.files.length : 0,
      };
    } catch (err: any) {
      if (err instanceof ForbiddenException || err instanceof NotFoundException || err instanceof BadRequestException) {
        throw err;
      }
      if (['REPO_NOT_FOUND', 'BRANCH_NOT_FOUND', 'COMMIT_NOT_FOUND'].includes(err?.code) || err?.status === 404) {
        throw new NotFoundException(
          sanitizeGitHubDiagnosticText(err?.message || `Recurso GitHub no encontrado en '${owner}/${repo}'.`),
        );
      }
      throw new BadRequestException(
        sanitizeGitHubDiagnosticText(err?.message || 'Error al consultar último commit en GitHub.'),
      );
    }
  }

  private async loadConfigReferences(
    projectId: string,
    client?: pg.PoolClient | null,
  ) {
    const records = await this.githubRepo.findGitHubConfigContextRecords(projectId, client);
    const methEntity = records.snapshot ? null : await this.planningRepo.findMethodologyByProjectId(projectId, client ?? undefined);

    const templateCode = records.snapshot?.templateCode ?? methEntity?.methodology_type ?? null;
    const explicitStrategy = records.snapshot?.branchingStrategy ??
      (methEntity?.configuration_params?.branchingStrategy as string | undefined) ??
      null;
    const suggestedStrategy = resolveSuggestedGitStrategy(templateCode, explicitStrategy);

    const seenEcs = new Set<string>();
    const ecsReferences: GitHubConfigContextEcsReference[] = [];
    for (const [source, list] of [
      ['OFFICIAL', records.officialEcs],
      ['CONFIRMED_DELIVERABLE', records.confirmedDeliverablesEcs],
      ['SNAPSHOT', records.snapshot?.suggestedEcs ?? []],
    ] as const) {
      for (const item of list) {
        if (!item.path || seenEcs.has(item.code)) continue;
        seenEcs.add(item.code);
        ecsReferences.push({
          code: item.code,
          name: item.name,
          path: item.path,
          source,
        });
      }
    }

    const methodology = {
      hasConfirmedSnapshot: Boolean(records.snapshot),
      snapshotId: records.snapshot?.id ?? methEntity?.current_snapshot_id ?? null,
      snapshotVersion: records.snapshot?.version ?? null,
      templateId: records.snapshot?.templateId ?? null,
      templateCode,
      templateName: records.snapshot?.templateName ?? null,
      suggestedStrategy,
      requiresFormalCCB: Boolean(records.snapshot?.requiresFormalCCB),
      autoTagPattern: records.snapshot?.autoTagPattern ?? null,
      scmDirectories: records.snapshot?.scmDirectories ?? [],
    };

    return {
      methodology,
      deliverables: records.deliverables,
      ecsReferences,
    };
  }

  private async inspectRemoteForRevision(
    project: ProjectEntity,
    target: GitHubConfigRevision | null,
  ): Promise<{
    remoteRepoReachable: boolean;
    remoteCanWrite: boolean;
    remoteHasPrimaryBranch: boolean;
    existingBranches: string[];
    appCanLink: boolean;
    validationFailureReason: string | null;
    validationStatusOnFailure: GitHubValidationStatus | null;
  }> {
    if (!target) {
      return {
        remoteRepoReachable: false,
        remoteCanWrite: false,
        remoteHasPrimaryBranch: false,
        existingBranches: [],
        appCanLink: false,
        validationFailureReason: null,
        validationStatusOnFailure: null,
      };
    }

    try {
      const scoped = await this.getScopedRepository(
        project, target.installationId, target.config.repoOwner, target.config.repoName, target.githubRepoId,
      );
      const repoDetails = scoped.repository;
      const capabilities = await this.evaluateScopedRepository(scoped, target.config.primaryBranch);
      const appCanLink = capabilities.writeGranted || capabilities.simulatedLink;
      const remoteCanWrite = capabilities.canLink || capabilities.simulatedLink;
      let existingBranches: string[] = [];
      try {
        const listed = await this.githubClient.listBranches(
          repoDetails.owner.login,
          repoDetails.name,
          target.installationId,
          1,
          50,
        );
        existingBranches = listed.branches.map((b) => b.name);
      } catch {
        existingBranches = [];
      }
      let remoteHasPrimaryBranch = existingBranches.includes(target.config.primaryBranch);
      if (!remoteHasPrimaryBranch) {
        try {
          const branch = await this.githubClient.getBranch(
            repoDetails.owner.login,
            repoDetails.name,
            target.config.primaryBranch,
            target.installationId,
          );
          remoteHasPrimaryBranch = Boolean(branch);
          if (branch && !existingBranches.includes(branch.name)) {
            existingBranches.push(branch.name);
          }
        } catch {
          remoteHasPrimaryBranch = false;
        }
      }

      if (!appCanLink || !remoteCanWrite) {
        return {
          remoteRepoReachable: true,
          remoteCanWrite,
          remoteHasPrimaryBranch,
          existingBranches,
          appCanLink,
          validationFailureReason: 'El token o la rama registrada carecen de autorización de escritura acreditada.',
          validationStatusOnFailure: 'PERMISSION_DENIED',
        };
      }

      if (!remoteHasPrimaryBranch) {
        return {
          remoteRepoReachable: true,
          remoteCanWrite,
          remoteHasPrimaryBranch: false,
          existingBranches,
          appCanLink,
          validationFailureReason: `La rama principal '${target.config.primaryBranch}' no existe en '${repoDetails.full_name}'.`,
          validationStatusOnFailure: 'INVALID_CREDENTIALS',
        };
      }

      return {
        remoteRepoReachable: true,
        remoteCanWrite,
        remoteHasPrimaryBranch,
        existingBranches,
        appCanLink,
        validationFailureReason: null,
        validationStatusOnFailure: null,
      };
    } catch (err: any) {
      const notFound = err instanceof NotFoundException || err?.code === 'REPO_NOT_FOUND' || err?.status === 404;
      return {
        remoteRepoReachable: false,
        remoteCanWrite: false,
        remoteHasPrimaryBranch: false,
        existingBranches: [],
        appCanLink: false,
        validationFailureReason: sanitizeGitHubDiagnosticText(err?.message || 'Error al verificar repositorio GitHub.'),
        validationStatusOnFailure: notFound ? 'REPO_NOT_FOUND'
          : err instanceof ForbiddenException ? 'PERMISSION_DENIED' : 'INVALID_CREDENTIALS',
      };
    }
  }

  private async assembleConfigContext(
    project: ProjectEntity,
    canConfigure: boolean,
    client?: pg.PoolClient | null,
  ): Promise<GitHubConfigContextResponse> {
    const { methodology, deliverables, ecsReferences } = await this.loadConfigReferences(project.id, client);
    const available = await this.githubRepo.hasGitHubConfigRevisions(client);
    const linkedIntegration = await this.githubRepo.findByProjectId(project.id, client);

    const revisions = available
      ? await this.githubRepo.findGitConfigRevisions(project.id, true, client)
      : { draft: null, confirmed: null };
    const historyRevisions = available
      ? await this.githubRepo.findGitConfigHistory(project.id, client)
      : [];
    const targetForReval = revisions.confirmed ?? revisions.draft;
    const remote = await this.inspectRemoteForRevision(project, targetForReval);

    const revalidation = evaluateGitConfigRevalidation({
      draft: revisions.draft,
      confirmed: revisions.confirmed,
      currentSnapshotId: methodology.snapshotId,
      currentSnapshotVersion: methodology.snapshotVersion,
      currentDeliverablesRevisionId: deliverables.revisionId,
      currentDeliverablesVersion: deliverables.version,
      ecsReferences,
      remoteRepoReachable: remote.remoteRepoReachable,
      remoteCanWrite: remote.remoteCanWrite,
      remoteHasPrimaryBranch: remote.remoteHasPrimaryBranch,
      appCanLink: remote.appCanLink,
      linkedIntegration,
    });

    const visibleDraft = canConfigure ? revisions.draft : null;
    const isMockMode = this.githubClient.isMock;
    const isActiveLinked = Boolean(linkedIntegration && linkedIntegration.validation_status !== 'UNLINKED');
    const realLinkAccredited = Boolean(
      !isMockMode &&
        revisions.confirmed &&
        isActiveLinked &&
        linkedIntegration?.validation_status === 'VALIDATED' &&
        remote.remoteCanWrite &&
        !revalidation.required,
    );
    const branchSyncSummary = buildBranchSyncSummary({
      revision: targetForReval,
      existingBranches: remote.existingBranches,
      primaryBranchExistsRemote: remote.remoteHasPrimaryBranch,
    });
    const notice = revisions.confirmed
      ? !isActiveLinked
        ? `Revisión Git confirmada v${revisions.confirmed.version} registrada sobre ${revisions.confirmed.repoFullName}, actualmente desvinculada (UNLINKED). Confirma un borrador vigente para reestablecer la vinculación.`
        : isMockMode
          ? `Confirmación simulada v${revisions.confirmed.version} sobre ${revisions.confirmed.repoFullName} (modo mock: no acredita vinculación real con GitHub ni habilita activación).`
          : `Configuración Git confirmada v${revisions.confirmed.version} vinculada realmente a ${revisions.confirmed.repoFullName}.`
      : visibleDraft
        ? `Borrador Git guardado para ${visibleDraft.repoFullName} (sin crear ramas, commits ni activar el proyecto).`
        : 'Configuración temporal en memoria hasta guardar o confirmar: no crea ramas, commits, webhooks ni vinculaciones persistentes.';

    return {
      project: {
        id: project.id,
        code: project.code,
        name: project.name,
        organizationId: project.organization_id ?? null,
      },
      canConfigure,
      readOnlyNotice: notice,
      methodology,
      deliverables,
      ecsReferences,
      strategies: Object.values(GIT_STRATEGY_CONTRACTS),
      persistence: {
        available,
        clientMode: isMockMode ? 'mock' : 'live',
        realLinkAccredited,
        draft: visibleDraft,
        confirmed: revisions.confirmed,
        history: historyRevisions.map((rev) => ({
          id: rev.id,
          version: rev.version ?? 0,
          baseVersion: rev.baseVersion,
          repoFullName: rev.repoFullName,
          githubRepoId: rev.githubRepoId,
          strategy: rev.config.strategy,
          primaryBranch: rev.config.primaryBranch,
          proposedBranchesCount: rev.config.proposedBranches.length,
          contentHash: rev.contentHash,
          githubIntegrationId: rev.githubIntegrationId,
          updatedAt: rev.updatedAt,
        })),
        branchSyncSummary,
        linkedIntegration: isActiveLinked && linkedIntegration
          ? {
              id: linkedIntegration.id,
              repoFullName: linkedIntegration.repo_full_name,
              githubRepoId: Number(linkedIntegration.github_repo_id),
              defaultBranch: linkedIntegration.default_branch,
              installationId: Number(linkedIntegration.installation_id),
              validationStatus: linkedIntegration.validation_status,
              hasPushPermission: Boolean(linkedIntegration.permissions?.push),
              hasAccreditedWrite: remote.remoteCanWrite && !isMockMode,
              lastValidatedAt: linkedIntegration.last_validated_at ?? null,
              validationErrorMessage: sanitizeGitHubDiagnosticText(linkedIntegration.validation_error_message),
            }
          : null,
        revalidation,
      },
    };
  }

  async getConfigContext(
    projectIdOrCode: string,
    callerUser: AuthenticatedUser,
  ): Promise<GitHubConfigContextResponse> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    const canConfigure = await this.canConfigureProject(project, callerUser);
    return this.assembleConfigContext(project, canConfigure);
  }

  private classifyRemoteGitHubError(error: unknown): {
    remoteFailureKind: 'TIMEOUT' | 'REMOTE_REJECTION' | 'TRANSIENT_REMOTE';
    remoteHttpStatus: number | null;
  } {
    const err = error as { status?: number; code?: string; name?: string; message?: string } | null;
    const status = typeof err?.status === 'number' ? err.status : null;
    if (
      error instanceof NotFoundException ||
      error instanceof ForbiddenException ||
      error instanceof BadRequestException ||
      (status !== null && [401, 403, 404, 422].includes(status))
    ) {
      return { remoteFailureKind: 'REMOTE_REJECTION', remoteHttpStatus: status };
    }
    const msg = typeof err?.message === 'string' ? err.message : '';
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError' || err?.code === 'ETIMEDOUT' || /timeout|timed out|abort/i.test(msg)) {
      return { remoteFailureKind: 'TIMEOUT', remoteHttpStatus: status };
    }
    return { remoteFailureKind: 'TRANSIENT_REMOTE', remoteHttpStatus: status };
  }

  private async resolveScmGitHubEligibility(
    project: ProjectEntity,
    client: pg.PoolClient,
    options: { requireWriteEvidence?: boolean } = {},
  ) {
    const requireWriteEvidence = options.requireWriteEvidence ?? true;
    if (this.githubClient.isMock || process.env.ALLOW_MOCK_GITHUB === 'true') {
      throw new PreconditionFailedException({ code: 'GITHUB_LIVE_REQUIRED' });
    }
    const integration = await this.githubRepo.findByProjectId(project.id, client);
    if (!integration || integration.validation_status !== 'VALIDATED') {
      throw new PreconditionFailedException({ code: 'GITHUB_LINK_NOT_VALIDATED' });
    }
    const revisions = await this.githubRepo.hasGitHubConfigRevisions(client)
      ? await this.githubRepo.findGitConfigRevisions(project.id, false, client) : null;
    const revision = revisions?.confirmed;
    if (!revision || revision.version === null) {
      throw new PreconditionFailedException({ code: 'GITHUB_REVISION_UNCONFIRMED' });
    }
    const config = revision.config;
    const repoName = `${config.repoOwner}/${config.repoName}`.toLowerCase();
    if (revision.githubIntegrationId !== integration.id ||
        revision.installationId !== Number(integration.installation_id) || config.installationId !== revision.installationId ||
        revision.githubRepoId !== Number(integration.github_repo_id) || config.repoId !== revision.githubRepoId ||
        repoName !== integration.repo_full_name.toLowerCase() || repoName !== revision.repoFullName.toLowerCase() ||
        repoName !== config.repoFullName.toLowerCase() ||
        repoName !== `${integration.repo_owner}/${integration.repo_name}`.toLowerCase() ||
        config.primaryBranch !== integration.default_branch || validateGitBranchName(config.primaryBranch)) {
      throw new PreconditionFailedException({ code: 'GITHUB_REVISION_MISMATCH' });
    }
    if (!await this.githubRepo.hasLiveGitConfigConfirmation(revision, integration.id, client)) {
      throw new PreconditionFailedException({ code: 'GITHUB_LIVE_CONFIRMATION_REQUIRED' });
    }

    let scoped: Awaited<ReturnType<GitHubService['getScopedRepository']>>;
    let capabilities: RepositoryCapabilities;
    try {
      scoped = await this.getScopedRepository(
        project, revision.installationId, config.repoOwner, config.repoName, revision.githubRepoId, client,
      );
      capabilities = await this.evaluateScopedRepository(scoped, config.primaryBranch, true);
    } catch (error) {
      if (!(error instanceof BadRequestException || error instanceof NotFoundException ||
            error instanceof ForbiddenException || error instanceof BadGatewayException)) throw error;
      const failure = this.classifyRemoteGitHubError(error);
      throw new PreconditionFailedException({
        code: 'GITHUB_REMOTE_UNVERIFIED',
        ...failure,
      });
    }
    if (capabilities.writeStatus === 'UNAVAILABLE') {
      throw new PreconditionFailedException({ code: 'GITHUB_REMOTE_UNVERIFIED' });
    }
    const evidence = capabilities.verifiedOperations.find(item =>
      item.operation === 'UPDATE_REF' && item.ref === `refs/heads/${config.primaryBranch}`);
    if (requireWriteEvidence && (!capabilities.read || !capabilities.canLink || !evidence)) {
      throw new PreconditionFailedException({ code: 'GITHUB_WRITE_EVIDENCE_REQUIRED' });
    }
    if (!capabilities.read || !capabilities.writeGranted) {
      throw new PreconditionFailedException({ code: 'GITHUB_WRITE_EVIDENCE_REQUIRED' });
    }
    const { methodology, deliverables, ecsReferences } = await this.loadConfigReferences(project.id, client);
    const remoteHasPrimary = requireWriteEvidence
      ? capabilities.canLink
      : await this.githubClient.getBranch(
          scoped.repository.owner.login,
          scoped.repository.name,
          config.primaryBranch,
          revision.installationId,
          scoped.token?.token,
        ).then(() => true).catch(() => false);
    const revalidation = evaluateGitConfigRevalidation({
      draft: null, confirmed: revision, currentSnapshotId: methodology.snapshotId,
      currentSnapshotVersion: methodology.snapshotVersion, currentDeliverablesRevisionId: deliverables.revisionId,
      currentDeliverablesVersion: deliverables.version, ecsReferences, linkedIntegration: integration,
      remoteRepoReachable: true,
      remoteCanWrite: requireWriteEvidence ? capabilities.canLink : capabilities.writeGranted,
      remoteHasPrimaryBranch: remoteHasPrimary,
      appCanLink: capabilities.writeGranted,
    });
    if (revalidation.required) {
      throw new PreconditionFailedException({ code: 'GITHUB_REVISION_STALE', reasons: revalidation.reasons });
    }
    if (requireWriteEvidence && (!evidence || Date.parse(evidence.expiresAt) <= Date.now())) {
      throw new PreconditionFailedException({ code: 'GITHUB_WRITE_EVIDENCE_REQUIRED' });
    }
    return {
      eligibility: {
        eligible: true, projectId: project.id, mode: 'live' as const, silentFallbackAllowed: false,
        integrationId: integration.id, revisionId: revision.id, revisionVersion: revision.version,
        installationId: revision.installationId, repositoryId: revision.githubRepoId, repositoryFullName: revision.repoFullName,
        branch: config.primaryBranch, evidenceExpiresAt: evidence?.expiresAt ?? null,
      },
      scoped,
      capabilities,
      revision,
      methodology,
      ecsReferences,
    };
  }

  async validateScmGitHubEligibility(project: ProjectEntity, client: pg.PoolClient) {
    const { eligibility } = await this.resolveScmGitHubEligibility(project, client);
    return eligibility;
  }

  /**
   * Resolves and validates live GitHub SCM eligibility once, returning both the public
   * summary and the fresh in-request context so callers within the same transaction
   * avoid repeating identical GitHub API queries.
   */
  async validateScmGitHubEligibilityWithContext(project: ProjectEntity, client: pg.PoolClient) {
    return this.resolveScmGitHubEligibility(project, client);
  }

  private async inspectRemoteBranchForActivation(
    owner: string,
    repo: string,
    branchName: string,
    installationId: number,
    accessToken?: string,
  ): Promise<{ exists: boolean; sha: string | null; protectedRemote: boolean | null; rules: string[] }> {
    try {
      const remote = await this.githubClient.getBranch(owner, repo, branchName, installationId, accessToken);
      const rules = await this.githubClient.getBranchRules(owner, repo, branchName, installationId, accessToken);
      return {
        exists: true,
        sha: remote.sha,
        protectedRemote: remote.protected ?? null,
        rules,
      };
    } catch (error: unknown) {
      const err = error as { status?: number; code?: string } | null;
      if (err?.status === 404 || err?.code === 'BRANCH_NOT_FOUND') {
        return { exists: false, sha: null, protectedRemote: null, rules: [] };
      }
      const failure = this.classifyRemoteGitHubError(error);
      throw new PreconditionFailedException({
        code: 'GITHUB_REMOTE_UNVERIFIED',
        ...failure,
      });
    }
  }

  /**
   * Verifies effective installation/token permissions, required branches,
   * and base-branch/ECS dependencies against the confirmed Git configuration.
   */
  async validateScmBranchPermissionsAndDependencies(
    project: ProjectEntity,
    client: pg.PoolClient,
    preResolved?: Awaited<ReturnType<GitHubService['resolveScmGitHubEligibility']>>,
  ) {
    const { eligibility, scoped, capabilities, revision, methodology, ecsReferences } =
      preResolved ?? await this.resolveScmGitHubEligibility(project, client);
    const { config } = revision;

    if (computeGitConfigHash(config) !== revision.contentHash) {
      throw new PreconditionFailedException({ code: 'GITHUB_CONFIG_HASH_MISMATCH' });
    }
    if (!methodology.hasConfirmedSnapshot || !methodology.snapshotId) {
      throw new PreconditionFailedException({ code: 'GITHUB_BRANCH_METHODOLOGY_REQUIRED' });
    }

    const tokenExpired = !scoped.token || Date.parse(scoped.token.expiresAt) <= Date.now();
    const missingFromInstall = evaluateMissingAppPermissions(scoped.permissions, ACTIVATION_GITHUB_APP_PERMISSIONS);
    const missingFromToken = evaluateMissingAppPermissions(scoped.token?.permissions, ACTIVATION_GITHUB_APP_PERMISSIONS);
    const missingPermissions = [...new Set([...missingFromInstall, ...missingFromToken])];
    if (tokenExpired || missingPermissions.length > 0) {
      throw new PreconditionFailedException({
        code: 'GITHUB_EFFECTIVE_PERMISSIONS_INSUFFICIENT',
        missingPermissions,
      });
    }

    const graph = validateBranchDependencyGraph(config, ecsReferences);
    if (!graph.valid) {
      throw new PreconditionFailedException({
        code: graph.errorCode ?? 'GITHUB_BRANCH_CONFIG_INVALID',
        reasons: graph.reasons,
      });
    }

    const owner = scoped.repository.owner.login;
    const repo = scoped.repository.name;
    const token = scoped.token?.token;
    const branchCache = new Map<string, Awaited<ReturnType<GitHubService['inspectRemoteBranchForActivation']>>>([
      [config.primaryBranch, { exists: true, sha: null, protectedRemote: false, rules: [] }],
    ]);
    const inspectBranchCached = async (branchName: string) => {
      const existing = branchCache.get(branchName);
      if (existing) return existing;
      const fetched = await this.inspectRemoteBranchForActivation(owner, repo, branchName, revision.installationId, token);
      branchCache.set(branchName, fetched);
      return fetched;
    };

    const checkedBaseBranches = new Set<string>([config.primaryBranch]);
    for (const node of graph.nodes) {
      if (node.effectiveBaseBranch === config.primaryBranch) continue;
      checkedBaseBranches.add(node.effectiveBaseBranch);
      const baseState = await inspectBranchCached(node.effectiveBaseBranch);
      if (!baseState.exists) {
        throw new PreconditionFailedException({
          code: 'GITHUB_BRANCH_DEPENDENCY_MISSING',
          branch: node.name,
          missingBaseBranch: node.effectiveBaseBranch,
        });
      }
    }

    const warnings = [...graph.warnings];
    const branches: Array<{
      name: string;
      purpose: string;
      baseBranch: string;
      existsRemote: boolean;
      commitSha: string | null;
      protectedConfigured: boolean;
      protectedRemote: boolean | null;
      rules: string[];
      ecsPathPrefix: string;
    }> = [];

    for (const node of graph.nodes) {
      const remoteState = await inspectBranchCached(node.name);
      if (remoteState.exists && !node.protected && (remoteState.protectedRemote === true || remoteState.rules.length > 0)) {
        throw new PreconditionFailedException({
          code: 'GITHUB_BRANCH_RULE_CONFLICT',
          branch: node.name,
          rules: remoteState.rules,
        });
      }
      if (remoteState.exists && node.protected && remoteState.protectedRemote === false && remoteState.rules.length === 0) {
        warnings.push(`La rama '${node.name}' figura protegida en TraceFlow pero no tiene reglas activas en GitHub.`);
      }
      branches.push({
        name: node.name,
        purpose: node.purpose,
        baseBranch: node.effectiveBaseBranch,
        existsRemote: remoteState.exists,
        commitSha: remoteState.sha,
        protectedConfigured: node.protected,
        protectedRemote: remoteState.protectedRemote,
        rules: remoteState.rules,
        ecsPathPrefix: node.ecsPathPrefix,
      });
    }

    const proposedExistingRemote = branches.filter((item) => item.existsRemote).length;
    return {
      ...eligibility,
      strategy: config.strategy,
      primaryBranch: config.primaryBranch,
      effectivePermissions: {
        required: { ...ACTIVATION_GITHUB_APP_PERMISSIONS },
        installation: scoped.permissions,
        token: scoped.token?.permissions ?? {},
        writeStatus: capabilities.writeStatus,
        verifiedOperations: capabilities.verifiedOperations,
      },
      dependencies: {
        primaryBranchExistsRemote: true,
        checkedBaseBranches: [...checkedBaseBranches],
        proposedTotal: branches.length,
        proposedExistingRemote,
        proposedPendingCreation: branches.length - proposedExistingRemote,
        branches,
      },
      warnings,
    };
  }

  /**
   * Validates RN-12 webhook readiness for SCM project activation in read-only mode,
   * distinguishing historical delivery certification from current operational state.
   */
  async validateScmWebhookEligibility(
    project: ProjectEntity,
    client: pg.PoolClient,
    preResolved?: Awaited<ReturnType<GitHubService['resolveScmGitHubEligibility']>>,
  ) {
    const { eligibility, scoped, revision } =
      preResolved ??
      await this.resolveScmGitHubEligibility(project, client, {
        requireWriteEvidence: false,
      });
    const requiredSubscriptions = ['push', 'pull_request'] as const;

    const evidence = await this.githubRepo.findWebhookEvidenceForActivation(
      {
        projectId: project.id,
        organizationId: project.organization_id ?? null,
        installationId: revision.installationId,
        githubRepoId: revision.githubRepoId,
        repoFullName: revision.repoFullName,
      },
      client,
    );
    const historicalCertification = {
      certified: evidence.processedMatchingCount > 0,
      processedCount: evidence.processedMatchingCount,
      totalEventsForProject: evidence.totalEventsForProject,
      deliveryIds: evidence.deliveryIds,
      eventTypes: evidence.eventTypes,
      latestProcessedAt: evidence.latestProcessedAt,
    };

    const localSecretConfigured = Boolean(process.env.GITHUB_WEBHOOK_SECRET?.trim());
    if (!localSecretConfigured) {
      throw new PreconditionFailedException({
        code: 'GITHUB_WEBHOOK_SECRET_MISSING',
        operationalState: 'MISSING_SECRET',
        historicalCertification,
      });
    }

    const remoteHook = await this.githubClient.getAppWebhookConfig().catch((error: unknown) => {
      const failure = this.classifyRemoteGitHubError(error);
      throw new PreconditionFailedException({
        code: 'GITHUB_WEBHOOK_REMOTE_UNVERIFIED',
        operationalState: 'REMOTE_UNVERIFIED',
        ...failure,
        historicalCertification,
      });
    });

    if (!remoteHook.configured || !remoteHook.active || !remoteHook.url || !remoteHook.secretConfiguredOnGitHub) {
      throw new PreconditionFailedException({
        code: 'GITHUB_WEBHOOK_NOT_CONFIGURED',
        operationalState: 'WEBHOOK_DISABLED',
        historicalCertification,
      });
    }

    if (!remoteHook.tlsVerified) {
      throw new PreconditionFailedException({
        code: 'GITHUB_WEBHOOK_TLS_REQUIRED',
        operationalState: 'TLS_REQUIRED',
        historicalCertification,
      });
    }

    const appEvents = new Set(remoteHook.appEvents.map((event) => event.toLowerCase()));
    const installEvents = Array.isArray(scoped.installDetails.events) && scoped.installDetails.events.length > 0
      ? new Set(scoped.installDetails.events.map((event) => event.toLowerCase()))
      : null;
    const missingEvents = requiredSubscriptions.filter(
      (event) => !appEvents.has(event) || (installEvents !== null && !installEvents.has(event)),
    );
    if (missingEvents.length > 0) {
      throw new PreconditionFailedException({
        code: 'GITHUB_WEBHOOK_SUBSCRIPTIONS_MISSING',
        operationalState: 'SUBSCRIPTIONS_MISSING',
        missingEvents,
        historicalCertification,
      });
    }

    if (!historicalCertification.certified) {
      throw new PreconditionFailedException({
        code: 'GITHUB_WEBHOOK_DELIVERY_EVIDENCE_REQUIRED',
        operationalState: 'DELIVERY_EVIDENCE_REQUIRED',
        historicalCertification,
      });
    }

    return {
      ...eligibility,
      operationalState: 'OPERATIONAL_LIVE' as const,
      rn12Compliant: true,
      currentOperational: {
        liveMode: true,
        endpointPath: '/api/v1/github/webhook',
        projectEndpointPath: `/api/v1/projects/${project.code}/github/webhook`,
        secretConfigured: true,
        remoteSecretConfigured: true,
        webhookActive: true,
        webhookUrl: remoteHook.url,
        tlsVerified: true,
        contentType: remoteHook.contentType,
        requiredSubscriptions: [...requiredSubscriptions],
        activeSubscriptions: remoteHook.appEvents,
      },
      historicalCertification,
    };
  }

  private async fetchRemoteRepoSnapshotForConfig(
    project: ProjectEntity,
    installationId: number,
    repoOwner: string,
    repoName: string,
    expectedRepoId: number | null,
    primaryBranch: string,
  ): Promise<{
    orgInstallation: OrganizationGitHubInstallationEntity;
    installPermissions: Record<string, string>;
    canLinkWithAppPermissions: boolean;
    canWriteSelectedBranch: boolean;
    repoDetails: GitHubRepoDetails;
    existingBranches: string[];
    primaryBranchExistsRemote: boolean;
  }> {
    const scoped = await this.getScopedRepository(project, installationId, repoOwner, repoName, expectedRepoId);
    const { orgInstallation, permissions, repository: repoDetails } = scoped;
    const capabilities = await this.evaluateScopedRepository(scoped, primaryBranch.trim());

    let existingBranches: string[] = [];
    try {
      const { branches } = await this.githubClient.listBranches(
        repoDetails.owner.login,
        repoDetails.name,
        installationId,
        1,
        50,
      );
      existingBranches = branches.map((b) => b.name);
    } catch {
      existingBranches = [];
    }

    let primaryBranchExistsRemote = existingBranches.includes(primaryBranch.trim());
    if (!primaryBranchExistsRemote && existingBranches.length > 0 && primaryBranch.trim()) {
      try {
        const directBranch = await this.githubClient.getBranch(
          repoDetails.owner.login,
          repoDetails.name,
          primaryBranch.trim(),
          installationId,
        );
        primaryBranchExistsRemote = Boolean(directBranch);
      } catch {
        primaryBranchExistsRemote = false;
      }
    }

    return {
      orgInstallation,
      installPermissions: permissions,
      canLinkWithAppPermissions: capabilities.writeGranted || capabilities.simulatedLink,
      canWriteSelectedBranch: capabilities.canLink || capabilities.simulatedLink,
      repoDetails,
      existingBranches,
      primaryBranchExistsRemote,
    };
  }

  async saveGitConfigDraft(
    projectIdOrCode: string,
    dto: SaveGitConfigDraftDto,
    callerUser: AuthenticatedUser,
  ): Promise<{
    context: GitHubConfigContextResponse;
    draft: GitHubConfigRevision;
    wasIdempotent: boolean;
  }> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    await this.assertAdminOrManager(project, callerUser);

    const remote = await this.fetchRemoteRepoSnapshotForConfig(
      project,
      dto.installationId,
      dto.repoOwner,
      dto.repoName,
      dto.repoId,
      dto.primaryBranch,
    );

    return this.db.transaction(async (client) => {
      if (client && !(await this.githubRepo.hasGitHubConfigRevisions(client))) {
        throw new ConflictException('El esquema de persistencia de configuración Git no está disponible.');
      }
      if (client) {
        await this.githubRepo.lockProjectForGitConfig(project.id, client);
      }

      const { methodology, deliverables, ecsReferences } = await this.loadConfigReferences(project.id, client);
      const revisions = await this.githubRepo.findGitConfigRevisions(project.id, true, client);
      const activeById = await this.githubRepo.findActiveByRepoId(remote.repoDetails.id, client);
      const activeByName = await this.githubRepo.findActiveByRepo(
        remote.repoDetails.owner.login,
        remote.repoDetails.name,
        client,
      );

      if (
        dto.snapshotId !== methodology.snapshotId ||
        dto.deliverablesRevisionId !== deliverables.revisionId
      ) {
        throw new ConflictException(
          'La versión de metodología MIMCP o de entregables cambió. Recarga la configuración Git antes de guardar.',
        );
      }

      if ((revisions.confirmed?.version ?? 0) !== dto.baseVersion) {
        throw new ConflictException(
          'Existe una configuración Git confirmada más reciente. Recarga antes de continuar.',
        );
      }

      const repoLinkedToOther = Boolean(
        (activeById && activeById.project_id !== project.id) ||
        (activeByName && activeByName.project_id !== project.id),
      );
      if (repoLinkedToOther) {
        throw new ConflictException(
          `Conflicto de gobernanza SCM: el repositorio '${remote.repoDetails.full_name}' ya está vinculado a otro proyecto.`,
        );
      }

      const { config, hash } = validateAndNormalizeGitConfig({
        mode: 'DRAFT',
        installationId: remote.orgInstallation.installation_id,
        accountLogin: remote.orgInstallation.account_login,
        repoId: remote.repoDetails.id,
        repoOwner: remote.repoDetails.owner.login,
        repoName: remote.repoDetails.name,
        repoFullName: remote.repoDetails.full_name,
        repoDefaultBranch: remote.repoDetails.default_branch,
        repoVisibility: remote.repoDetails.visibility,
        repoPermissions: remote.repoDetails.permissions,
        repoLinkedToOther,
        existingBranches: remote.existingBranches,
        primaryBranchExistsRemote: remote.primaryBranchExistsRemote,
        strategy: dto.strategy,
        primaryBranch: dto.primaryBranch,
        proposedBranches: dto.proposedBranches,
        sourceSnapshotId: methodology.snapshotId,
        sourceSnapshotVersion: methodology.snapshotVersion,
        sourceDeliverablesRevisionId: deliverables.revisionId,
        sourceDeliverablesVersion: deliverables.version,
        hasConfirmedMethodology: methodology.hasConfirmedSnapshot,
        suggestedStrategy: methodology.suggestedStrategy,
        ecsReferences,
        canReadCatalog: true,
        canLinkWithAppPermissions: remote.canLinkWithAppPermissions,
        canWriteSelectedBranch: remote.canWriteSelectedBranch,
      });

      if (
        revisions.draft?.contentHash === hash &&
        revisions.draft.snapshotId === methodology.snapshotId &&
        revisions.draft.deliverablesRevisionId === deliverables.revisionId
      ) {
        const context = await this.assembleConfigContext(project, true, client);
        return { context, draft: revisions.draft, wasIdempotent: true };
      }

      if ((revisions.draft?.id ?? null) !== dto.expectedRevision) {
        throw new ConflictException(
          'El borrador de configuración Git cambió en otra sesión. Recarga la última revisión.',
        );
      }

      const draft = await this.githubRepo.saveGitConfigDraft(
        {
          projectId: project.id,
          snapshotId: methodology.snapshotId,
          deliverablesRevisionId: deliverables.revisionId,
          baseVersion: dto.baseVersion,
          installationId: config.installationId,
          githubRepoId: config.repoId,
          repoFullName: config.repoFullName,
          config,
          hash,
          actorId: callerUser.id,
        },
        client,
      );

      await this.auditService.logEvent(
        {
          eventCode: 'PROJECT_GIT_CONFIG_DRAFT_SAVED',
          actorUserId: callerUser.id,
          actorRole: callerUser.activeRoleId,
          operation: 'SAVE_GIT_CONFIG_DRAFT',
          entityName: 'project_github_config_revision',
          entityId: draft.id,
          projectId: project.id,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            snapshotId: draft.snapshotId,
            deliverablesRevisionId: draft.deliverablesRevisionId,
            baseVersion: draft.baseVersion,
            contentHash: draft.contentHash,
            installationId: draft.installationId,
            githubRepoId: draft.githubRepoId,
            repoFullName: draft.repoFullName,
            strategy: draft.config.strategy,
            primaryBranch: draft.config.primaryBranch,
            proposedBranchesCount: draft.config.proposedBranches.length,
            hasPushPermission: draft.config.repoPermissions.push,
          },
        },
        client ?? undefined,
      );

      const context = await this.assembleConfigContext(project, true, client);
      return { context, draft, wasIdempotent: false };
    });
  }

  async confirmAndLinkGitConfig(
    projectIdOrCode: string,
    dto: ConfirmGitConfigDto,
    callerUser: AuthenticatedUser,
  ): Promise<{
    context: GitHubConfigContextResponse;
    confirmed: GitHubConfigRevision;
    integration: GitHubIntegrationEntity | null;
    wasIdempotent: boolean;
    wasMock: boolean;
  }> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    await this.assertAdminOrManager(project, callerUser);

    if (process.env.NODE_ENV === 'production' && this.githubClient.isMock) {
      throw new ForbiddenException(
        'Operación rechazada: No se permite confirmar vinculaciones GitHub con cliente simulado en producción.',
      );
    }

    const isMockMode = this.githubClient.isMock;
    const preRevisions = await this.githubRepo.findGitConfigRevisions(project.id, true);
    if (preRevisions.confirmed?.id === dto.draftRevision) {
      const [context, integration] = await Promise.all([
        this.assembleConfigContext(project, true),
        this.githubRepo.findByProjectId(project.id),
      ]);
      if (!isMockMode && context.persistence.revalidation.checks.permissionsRevoked) {
        throw new ForbiddenException('La confirmación previa carece de autorización de escritura vigente.');
      }
      return {
        context,
        confirmed: preRevisions.confirmed,
        integration,
        wasIdempotent: true,
        wasMock: isMockMode,
      };
    }

    if (!preRevisions.draft || preRevisions.draft.id !== dto.draftRevision) {
      throw new ConflictException(
        'No existe un borrador Git vigente para confirmar o la revisión ya cambió. Guarda el borrador antes de confirmar.',
      );
    }

    const remote = await this.fetchRemoteRepoSnapshotForConfig(
      project,
      preRevisions.draft.installationId,
      preRevisions.draft.config.repoOwner,
      preRevisions.draft.config.repoName,
      preRevisions.draft.githubRepoId,
      preRevisions.draft.config.primaryBranch,
    );

    return this.db.transaction(async (client) => {
      if (client && !(await this.githubRepo.hasGitHubConfigRevisions(client))) {
        throw new ConflictException('El esquema de persistencia de configuración Git no está disponible.');
      }
      if (client) {
        await this.githubRepo.lockProjectForGitConfig(project.id, client);
      }

      const { methodology, deliverables, ecsReferences } = await this.loadConfigReferences(project.id, client);
      const revisions = await this.githubRepo.findGitConfigRevisions(project.id, true, client);
      const existingForProject = await this.githubRepo.findByProjectId(project.id, client);
      const activeById = await this.githubRepo.findActiveByRepoId(remote.repoDetails.id, client);
      const activeByName = await this.githubRepo.findActiveByRepo(
        remote.repoDetails.owner.login,
        remote.repoDetails.name,
        client,
      );

      if (revisions.confirmed?.id === dto.draftRevision) {
        const context = await this.assembleConfigContext(project, true, client);
        if (!isMockMode && context.persistence.revalidation.checks.permissionsRevoked) {
          throw new ForbiddenException('La confirmación previa carece de autorización de escritura vigente.');
        }
        return {
          context,
          confirmed: revisions.confirmed,
          integration: existingForProject,
          wasIdempotent: true,
          wasMock: isMockMode,
        };
      }

      if (
        dto.snapshotId !== methodology.snapshotId ||
        dto.deliverablesRevisionId !== deliverables.revisionId
      ) {
        throw new ConflictException(
          'La versión de metodología o de entregables cambió. Revalida y guarda el borrador antes de confirmar.',
        );
      }

      const draft = revisions.draft;
      if (!draft || draft.id !== dto.draftRevision || draft.baseVersion !== (revisions.confirmed?.version ?? 0)) {
        throw new ConflictException('La revisión del borrador Git ya no está vigente. Recarga antes de confirmar.');
      }

      if (
        draft.snapshotId !== methodology.snapshotId ||
        draft.deliverablesRevisionId !== deliverables.revisionId
      ) {
        throw new ConflictException(
          'El borrador Git corresponde a otra versión metodológica o de entregables. Guarda nuevamente.',
        );
      }

      const repoLinkedToOther = Boolean(
        (activeById && activeById.project_id !== project.id) ||
        (activeByName && activeByName.project_id !== project.id),
      );
      if (repoLinkedToOther) {
        throw new ConflictException(
          `Conflicto de gobernanza SCM: el repositorio '${remote.repoDetails.full_name}' ya está vinculado a otro proyecto.`,
        );
      }

      if (
        existingForProject &&
        existingForProject.validation_status !== 'UNLINKED' &&
        Number(existingForProject.github_repo_id) !== Number(remote.repoDetails.id)
      ) {
        throw new ConflictException(
          `El proyecto '${project.code}' ya tiene vinculado el repositorio '${existingForProject.repo_full_name}'. Desvincúlelo antes de confirmar otro repositorio.`,
        );
      }

      const { config, hash } = validateAndNormalizeGitConfig({
        mode: 'CONFIRM',
        installationId: remote.orgInstallation.installation_id,
        accountLogin: remote.orgInstallation.account_login,
        repoId: remote.repoDetails.id,
        repoOwner: remote.repoDetails.owner.login,
        repoName: remote.repoDetails.name,
        repoFullName: remote.repoDetails.full_name,
        repoDefaultBranch: remote.repoDetails.default_branch,
        repoVisibility: remote.repoDetails.visibility,
        repoPermissions: remote.repoDetails.permissions,
        repoLinkedToOther: false,
        existingBranches: remote.existingBranches,
        primaryBranchExistsRemote: remote.primaryBranchExistsRemote,
        strategy: draft.config.strategy,
        primaryBranch: draft.config.primaryBranch,
        proposedBranches: draft.config.proposedBranches,
        sourceSnapshotId: methodology.snapshotId,
        sourceSnapshotVersion: methodology.snapshotVersion,
        sourceDeliverablesRevisionId: deliverables.revisionId,
        sourceDeliverablesVersion: deliverables.version,
        hasConfirmedMethodology: methodology.hasConfirmedSnapshot,
        suggestedStrategy: methodology.suggestedStrategy,
        ecsReferences,
        canReadCatalog: true,
        canLinkWithAppPermissions: remote.canLinkWithAppPermissions,
        canWriteSelectedBranch: remote.canWriteSelectedBranch,
      });

      if (hash !== draft.contentHash) {
        throw new ConflictException('El contenido del borrador Git requiere guardarse nuevamente antes de confirmar.');
      }

      const savedIntegration = await this.githubRepo.saveIntegration(
        {
          projectId: project.id,
          integrationMode: 'LINK_EXISTING',
          repoOwner: remote.repoDetails.owner.login,
          repoName: remote.repoDetails.name,
          repoFullName: remote.repoDetails.full_name,
          githubRepoId: remote.repoDetails.id,
          defaultBranch: config.primaryBranch,
          installationId: config.installationId,
          visibility: remote.repoDetails.visibility,
          permissions: remote.repoDetails.permissions,
          validationStatus: 'VALIDATED',
        },
        client,
      );

      const confirmed = await this.githubRepo.confirmGitConfigDraft(
        project.id,
        draft.id,
        savedIntegration.id,
        callerUser.id,
        client,
      );

      const accreditSetupActivation = !isMockMode;
      await this.planningRepo.saveSetup(
        project.id,
        {
          github_completed: accreditSetupActivation,
          last_saved_by: callerUser.id,
        },
        client,
      );

      await this.auditService.logEvent(
        {
          eventCode: 'PROJECT_GIT_CONFIG_CONFIRMED',
          actorUserId: callerUser.id,
          actorRole: callerUser.activeRoleId,
          operation: 'CONFIRM_GIT_CONFIG',
          entityName: 'project_github_config_revision',
          entityId: confirmed.id,
          projectId: project.id,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            snapshotId: confirmed.snapshotId,
            deliverablesRevisionId: confirmed.deliverablesRevisionId,
            githubIntegrationId: savedIntegration.id,
            baseVersion: confirmed.baseVersion,
            version: confirmed.version,
            contentHash: confirmed.contentHash,
            repoFullName: savedIntegration.repo_full_name,
            githubRepoId: savedIntegration.github_repo_id,
            defaultBranch: config.primaryBranch,
            strategy: config.strategy,
            proposedBranchesCount: config.proposedBranches.length,
            simulatedMode: isMockMode,
            realLinkAccredited: !isMockMode,
            github_completed: accreditSetupActivation,
          },
        },
        client ?? undefined,
      );

      await this.auditService.logEvent(
        {
          eventCode: 'GITHUB_REPO_LINKED',
          actorUserId: callerUser.id,
          actorRole: callerUser.activeRoleId,
          operation: 'LINK_GITHUB_REPO',
          entityName: 'github_integration',
          entityId: savedIntegration.id,
          projectId: project.id,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            projectId: project.id,
            projectCode: project.code,
            repoFullName: savedIntegration.repo_full_name,
            githubRepoId: savedIntegration.github_repo_id,
            installationId: savedIntegration.installation_id,
            defaultBranch: savedIntegration.default_branch,
            visibility: savedIntegration.visibility,
            gitConfigVersion: confirmed.version,
            simulatedMode: isMockMode,
            realLinkAccredited: !isMockMode,
          },
        },
        client ?? undefined,
      );

      const context = await this.assembleConfigContext(project, true, client);
      return {
        context,
        confirmed,
        integration: savedIntegration,
        wasIdempotent: false,
        wasMock: isMockMode,
      };
    });
  }

  async revalidateGitConfig(
    projectIdOrCode: string,
    callerUser: AuthenticatedUser,
  ): Promise<{
    context: GitHubConfigContextResponse;
    revalidation: GitHubConfigRevalidation;
  }> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    await this.assertAdminOrManager(project, callerUser);

    return this.db.transaction(async (client) => {
      if (client) {
        await this.githubRepo.lockProjectForGitConfig(project.id, client);
      }

      const available = await this.githubRepo.hasGitHubConfigRevisions(client);
      const linkedIntegration = await this.githubRepo.findByProjectId(project.id, client);
      const revisions = available
        ? await this.githubRepo.findGitConfigRevisions(project.id, true, client)
        : { draft: null, confirmed: null };
      const target = revisions.confirmed ?? revisions.draft;
      if (!target) {
        throw new NotFoundException(
          `El proyecto '${project.code}' no tiene borrador ni configuración Git confirmada para revalidar.`,
        );
      }

      const { methodology, deliverables, ecsReferences } = await this.loadConfigReferences(project.id, client);
      const remote = await this.inspectRemoteForRevision(project, target);

      const revalidation = evaluateGitConfigRevalidation({
        draft: revisions.draft,
        confirmed: revisions.confirmed,
        currentSnapshotId: methodology.snapshotId,
        currentSnapshotVersion: methodology.snapshotVersion,
        currentDeliverablesRevisionId: deliverables.revisionId,
        currentDeliverablesVersion: deliverables.version,
        ecsReferences,
        remoteRepoReachable: remote.remoteRepoReachable,
        remoteCanWrite: remote.remoteCanWrite,
        remoteHasPrimaryBranch: remote.remoteHasPrimaryBranch,
        appCanLink: remote.appCanLink,
        linkedIntegration,
      });

      if (linkedIntegration && linkedIntegration.validation_status !== 'UNLINKED') {
        const nextStatus: GitHubValidationStatus = remote.validationStatusOnFailure ?? 'VALIDATED';
        await this.githubRepo.updateValidationStatus(
          linkedIntegration.id,
          nextStatus,
          remote.validationFailureReason,
          client,
        );
      }

      const accreditSetupActivation = !this.githubClient.isMock;
      const setupCompleted = Boolean(
        accreditSetupActivation &&
          revisions.confirmed &&
          !revalidation.required &&
          revalidation.status === 'VALID',
      );
      await this.planningRepo.saveSetup(
        project.id,
        {
          github_completed: setupCompleted,
          last_saved_by: callerUser.id,
        },
        client,
      );

      await this.auditService.logEvent(
        {
          eventCode: 'PROJECT_GIT_CONFIG_REVALIDATED',
          actorUserId: callerUser.id,
          actorRole: callerUser.activeRoleId,
          operation: 'REVALIDATE_GIT_CONFIG',
          entityName: 'project_github_config_revision',
          entityId: target.id,
          projectId: project.id,
          resultStatus: revalidation.status === 'OPERATIONAL_BLOCKED' ? 'FAILURE' : 'SUCCESS',
          payloadDiff: {
            revisionId: target.id,
            version: target.version,
            status: revalidation.status,
            required: revalidation.required,
            checks: revalidation.checks,
            reasons: revalidation.reasons,
            github_completed: setupCompleted,
          },
        },
        client ?? undefined,
      );

      const context = await this.assembleConfigContext(project, true, client);
      return { context, revalidation };
    });
  }

  // ==========================================================================
  // VINCULACIÓN DE REPOSITORIO EXISTENTE (H04A / H04A-R01-R04)
  // ==========================================================================
  async linkExistingRepository(
    projectIdOrCode: string,
    dto: LinkRepoDto,
    callerUser: AuthenticatedUser
  ): Promise<GitHubIntegrationEntity> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    await this.assertAdminOrManager(project, callerUser);

    // H04A-R01: En producción, no permitir mock
    if (process.env.NODE_ENV === 'production' && this.githubClient.isMock) {
      throw new ForbiddenException(
        'Operación rechazada: No se permite vincular integraciones con cliente GitHub simulado en entorno de producción.'
      );
    }

    // H04A-R02: Validar que la instalación pertenezca a la organización del proyecto
    const orgInstallation = await this.githubRepo.findInstallationByOrgAndId(
      project.organization_id!,
      dto.installationId
    );
    if (!orgInstallation || orgInstallation.status !== 'ACTIVE') {
      throw new ForbiddenException(
        `Acceso denegado: La instalación GitHub ${dto.installationId} no está registrada o autorizada para la organización del proyecto.`
      );
    }

    // 1. Comprobar si el proyecto ya tiene una integración GitHub activa
    const existingForProject = await this.githubRepo.findByProjectId(project.id);
    if (existingForProject && existingForProject.validation_status !== 'UNLINKED') {
      throw new ConflictException(
        `El proyecto '${project.code}' ya tiene vinculado el repositorio '${existingForProject.repo_full_name}'. Desvincúlelo previamente si desea cambiar de repositorio.`
      );
    }

    // 2. Comprobar regla de gobernanza preliminar por nombre
    const existingActiveRepo = await this.githubRepo.findActiveByRepo(dto.repoOwner, dto.repoName);
    if (existingActiveRepo && existingActiveRepo.project_id !== project.id) {
      throw new ConflictException(
        `Conflicto de gobernanza SCM: El repositorio '${dto.repoOwner}/${dto.repoName}' ya se encuentra activamente vinculado a otro proyecto en el sistema.`
      );
    }

    const scoped = await this.getScopedRepository(project, dto.installationId, dto.repoOwner, dto.repoName);
    const repoDetails = scoped.repository;

    // H04A-R03: Comprobar unicidad canónica por github_repo_id inmutable
    const existingActiveById = await this.githubRepo.findActiveByRepoId(repoDetails.id);
    if (existingActiveById && existingActiveById.project_id !== project.id) {
      throw new ConflictException(
        `Conflicto de gobernanza SCM: El repositorio con ID ${repoDetails.id} (${repoDetails.full_name}) ya se encuentra activamente vinculado a otro proyecto en el sistema.`
      );
    }

    const branchToValidate = dto.defaultBranch || repoDetails.default_branch || 'main';
    const capability = await this.evaluateScopedRepository(scoped, branchToValidate);
    if (!capability.canLink && !capability.simulatedLink) {
      throw new ForbiddenException('La rama seleccionada carece de escritura acreditada para la vinculación.');
    }

    try {
      const branchDetails = await this.githubClient.getBranch(
        repoDetails.owner.login,
        repoDetails.name,
        branchToValidate,
        dto.installationId,
        scoped.token?.token,
      );
      if (!branchDetails) {
        throw new BadRequestException(
          `La rama '${branchToValidate}' no existe en el repositorio GitHub.`
        );
      }
    } catch (err: any) {
      if (err instanceof BadRequestException) throw err;
      throw new BadRequestException(
        `Error al validar rama '${branchToValidate}' en GitHub: ${err.message || 'Rama no encontrada'}`
      );
    }

    // 5. Persistencia atómica de vinculación, actualización del asistente y auditoría SHA-256
    return await this.db.transaction(async (client) => {
      const saved = await this.githubRepo.saveIntegration(
        {
          projectId: project.id,
          integrationMode: 'LINK_EXISTING',
          repoOwner: repoDetails.owner.login,
          repoName: repoDetails.name,
          repoFullName: repoDetails.full_name,
          githubRepoId: repoDetails.id,
          defaultBranch: branchToValidate,
          installationId: dto.installationId,
          visibility: repoDetails.visibility,
          permissions: repoDetails.permissions,
          validationStatus: 'VALIDATED',
        },
        client
      );

      // Marcar paso 4 (GitHub) como completado en el asistente de configuración
      await this.planningRepo.saveSetup(
        project.id,
        {
          github_completed: !this.githubClient.isMock,
          last_saved_by: callerUser.id,
        },
        client
      );

      // Auditoría criptográfica inmutable SHA-256
      await this.auditService.logEvent(
        {
          eventCode: 'GITHUB_REPO_LINKED',
          actorUserId: callerUser.id,
          actorRole: callerUser.activeRoleId,
          operation: 'LINK_GITHUB_REPO',
          entityName: 'github_integration',
          entityId: saved.id,
          projectId: project.id,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            projectId: project.id,
            projectCode: project.code,
            repoFullName: saved.repo_full_name,
            githubRepoId: saved.github_repo_id,
            installationId: saved.installation_id,
            defaultBranch: saved.default_branch,
            visibility: saved.visibility,
          },
        },
        client
      );

      return saved;
    });
  }

  // ==========================================================================
  // REVALIDACIÓN, MONITOREO Y ATOMICIDAD (H04A-R04)
  // ==========================================================================
  async validateIntegrationAccess(
    projectIdOrCode: string,
    callerUser: AuthenticatedUser
  ): Promise<GitHubIntegrationEntity> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    await this.assertAdminOrManager(project, callerUser);

    const integration = await this.githubRepo.findByProjectId(project.id);
    if (!integration || integration.validation_status === 'UNLINKED') {
      throw new NotFoundException(
        `El proyecto '${project.code}' no tiene ninguna integración GitHub configurada para validar.`
      );
    }

    // H04A-R01: En producción, no permitir mock
    if (process.env.NODE_ENV === 'production' && this.githubClient.isMock) {
      throw new ForbiddenException(
        'Operación rechazada: No se permite validar integraciones con cliente GitHub simulado en entorno de producción.'
      );
    }

    let isFailure = false;
    let newStatus: GitHubValidationStatus = 'VALIDATED';
    let errorMessage: string | null = null;

    try {
      const scoped = await this.getScopedRepository(
        project, integration.installation_id, integration.repo_owner, integration.repo_name, integration.github_repo_id,
      );
      const capability = await this.evaluateScopedRepository(scoped, integration.default_branch);
      if (!capability.canLink && !capability.simulatedLink) {
        isFailure = true;
        newStatus = 'PERMISSION_DENIED';
        errorMessage = 'La rama registrada carece de escritura acreditada.';
      } else {
        // H04A-R04: Validar rama existente
        try {
          const branchDetails = await this.githubClient.getBranch(
            integration.repo_owner,
            integration.repo_name,
            integration.default_branch,
            integration.installation_id,
            scoped.token?.token,
          );
          if (!branchDetails) {
            isFailure = true;
            newStatus = 'INVALID_CREDENTIALS';
            errorMessage = `La rama registrada '${integration.default_branch}' no fue encontrada en GitHub.`;
          }
        } catch (bErr: any) {
          isFailure = true;
          newStatus = 'INVALID_CREDENTIALS';
          errorMessage = `La rama '${integration.default_branch}' ya no existe o no es accesible: ${bErr.message}`;
        }
      }
    } catch (err: any) {
      isFailure = true;
      newStatus = err instanceof NotFoundException || err?.code === 'REPO_NOT_FOUND' || err?.status === 404
        ? 'REPO_NOT_FOUND' : err instanceof ForbiddenException ? 'PERMISSION_DENIED' : 'INVALID_CREDENTIALS';
      errorMessage = sanitizeGitHubDiagnosticText(err?.message || 'Fallo de acceso a la API de GitHub');
    }

    // H04A-R04: Sincronización atómica en transacción
    return await this.db.transaction(async (client) => {
      const updated = (await this.githubRepo.updateValidationStatus(
        integration.id,
        newStatus,
        errorMessage,
        client
      ))!;

      if (isFailure) {
        // Degradar asistente
        await this.planningRepo.saveSetup(
          project.id,
          {
            github_completed: false,
            last_saved_by: callerUser.id,
          },
          client
        );

        // Auditoría GITHUB_INTEGRATION_DEGRADED
        await this.auditService.logEvent(
          {
            eventCode: 'GITHUB_INTEGRATION_DEGRADED',
            actorUserId: callerUser.id,
            actorRole: callerUser.activeRoleId,
            operation: 'VERIFY_GITHUB_ACCESS',
            entityName: 'github_integration',
            entityId: updated.id,
            projectId: project.id,
            resultStatus: 'FAILURE',
            payloadDiff: {
              previousStatus: integration.validation_status,
              validationStatus: newStatus,
              errorMessage,
              github_completed: false,
            },
          },
          client
        );
      } else {
        // Solo una instalación real puede acreditar el paso GitHub.
        const accreditSetupActivation = !this.githubClient.isMock;
        await this.planningRepo.saveSetup(
          project.id,
          {
            github_completed: accreditSetupActivation,
            last_saved_by: callerUser.id,
          },
          client
        );

        // Auditoría GITHUB_INTEGRATION_VERIFIED
        await this.auditService.logEvent(
          {
            eventCode: 'GITHUB_INTEGRATION_VERIFIED',
            actorUserId: callerUser.id,
            actorRole: callerUser.activeRoleId,
            operation: 'VERIFY_GITHUB_ACCESS',
            entityName: 'github_integration',
            entityId: updated.id,
            projectId: project.id,
            resultStatus: 'SUCCESS',
            payloadDiff: {
              validationStatus: newStatus,
              repoFullName: updated.repo_full_name,
              defaultBranch: updated.default_branch,
              github_completed: accreditSetupActivation,
            },
          },
          client
        );
      }

      return updated;
    });
  }

  // ==========================================================================
  // DESVINCULACIÓN LÓGICA CONFORME A POLÍTICA SCM (SIN ELIMINAR REPO REMOTO)
  // ==========================================================================
  async unlinkRepository(
    projectIdOrCode: string,
    callerUser: AuthenticatedUser
  ): Promise<GitHubIntegrationEntity> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    await this.assertAdminOrManager(project, callerUser);

    const integration = await this.githubRepo.findByProjectId(project.id);
    if (!integration || integration.validation_status === 'UNLINKED') {
      throw new NotFoundException(
        `El proyecto '${project.code}' no tiene ninguna integración GitHub activa para desvincular.`
      );
    }

    return await this.db.transaction(async (client) => {
      const unlinked = (await this.githubRepo.unlinkIntegration(project.id, callerUser.id, client))!;

      // Marcar github_completed como falso en el setup
      await this.planningRepo.saveSetup(
        project.id,
        {
          github_completed: false,
          last_saved_by: callerUser.id,
        },
        client
      );

      // Auditoría SHA-256
      await this.auditService.logEvent(
        {
          eventCode: 'GITHUB_REPO_UNLINKED',
          actorUserId: callerUser.id,
          actorRole: callerUser.activeRoleId,
          operation: 'UNLINK_GITHUB_REPO',
          entityName: 'github_integration',
          entityId: unlinked.id,
          projectId: project.id,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            projectId: project.id,
            projectCode: project.code,
            repoFullName: unlinked.repo_full_name,
            unlinkedBy: callerUser.code,
          },
        },
        client
      );

      return unlinked;
    });
  }

  // ==========================================================================
  // PREPARACIÓN DE CONTRATO PARA CREACIÓN DE REPOSITORIOS (H04A)
  // ==========================================================================
  async validateRepoDraftContract(
    projectIdOrCode: string,
    dto: CreateRepoDraftDto,
    callerUser: AuthenticatedUser
  ): Promise<{
    valid: boolean;
    contract: {
      owner: string;
      name: string;
      fullName: string;
      visibility: string;
      initBranches: string[];
      description?: string;
    };
    governanceNotice: string;
  }> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    await this.assertAdminOrManager(project, callerUser);

    const validation = this.githubClient.validateRepoDraft({
      name: dto.repoName,
      owner: dto.repoOwner,
      visibility: dto.visibility,
    });

    if (!validation.valid) {
      throw new BadRequestException(
        `Contrato de creación de repositorio inválido: ${validation.errors?.join(', ')}`
      );
    }

    return {
      valid: true,
      contract: {
        owner: dto.repoOwner,
        name: dto.repoName,
        fullName: `${dto.repoOwner}/${dto.repoName}`,
        visibility: dto.visibility,
        initBranches: dto.initBranches && dto.initBranches.length > 0 ? dto.initBranches : ['main', 'develop'],
        description: dto.description,
      },
      governanceNotice:
        'Contrato validado exitosamente. En esta iteración INIT-H04A no se aprovisionan repositorios remotos automáticamente para prevenir mutaciones externas no supervisadas.',
    };
  }

  // ==========================================================================
  // REGISTRO AUTORIZADO DE INSTALACIONES GITHUB APP (SEC-02 / H02-C.3.2)
  // ==========================================================================
  private stableSerializePermissions(perms: Record<string, string> | null | undefined): string {
    const clean = perms ?? {};
    const entries = Object.keys(clean)
      .sort()
      .map((k) => [k, String(clean[k])]);
    return JSON.stringify(Object.fromEntries(entries));
  }

  private toIsoString(val: string | Date | null | undefined): string {
    if (!val) return new Date(0).toISOString();
    return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
  }

  private buildInstallationSummary(
    orgInst: OrganizationGitHubInstallationEntity,
    remote: GitHubInstallationDetails | null,
    remoteError: string | null,
  ): OrganizationInstallationSummary {
    const isMockMode = this.githubClient.isMock;
    const granted =
      remote?.permissions && Object.keys(remote.permissions).length > 0
        ? remote.permissions
        : orgInst.permissions ?? {};
    const remoteSuspended = Boolean(remote?.suspended_at);
    const identityVerified = remote
      ? remote.account.login.toLowerCase() === orgInst.account_login.toLowerCase() &&
        (!orgInst.target_id ||
          !remote.account.id ||
          Number(orgInst.target_id) === Number(remote.account.id))
      : false;
    const remoteValidated = Boolean(remote);
    const realInstallationAccredited =
      !isMockMode &&
      orgInst.status === 'ACTIVE' &&
      remoteValidated &&
      !remoteSuspended &&
      identityVerified;

    let errorMessage = remoteError;
    if (!errorMessage && remoteSuspended) {
      errorMessage = `La instalación se encuentra suspendida en GitHub (${remote?.suspended_at}).`;
    } else if (!errorMessage && remote && !identityVerified) {
      errorMessage = 'La cuenta remota en GitHub no coincide con el registro organizacional.';
    }

    return {
      id: orgInst.id,
      organizationId: orgInst.organization_id,
      installationId: Number(orgInst.installation_id),
      accountLogin: orgInst.account_login,
      accountType: orgInst.account_type,
      targetId: orgInst.target_id ?? null,
      status: orgInst.status,
      repositorySelection: remote?.repository_selection || orgInst.repository_selection || 'selected',
      permissions: granted,
      missingReadPermissions: evaluateMissingAppPermissions(granted, READ_GITHUB_APP_PERMISSIONS),
      missingLinkPermissions: evaluateMissingAppPermissions(granted, LINK_GITHUB_APP_PERMISSIONS),
      installedBy: orgInst.installed_by ?? null,
      installedAt: this.toIsoString(orgInst.installed_at),
      updatedAt: this.toIsoString(orgInst.updated_at),
      remoteValidated,
      remoteSuspended,
      identityVerified,
      simulatedMode: isMockMode,
      realInstallationAccredited,
      error: errorMessage,
    };
  }

  private mapProjectEventSummary(evt: GitHubEventEntity): ProjectGitHubEventSummaryItem {
    const payload = evt.payload && typeof evt.payload === 'object' ? evt.payload : {};
    const rawRef = typeof payload.ref === 'string' ? payload.ref : null;
    const branch = rawRef
      ? rawRef.replace(/^refs\/heads\//i, '').replace(/^refs\/tags\//i, '')
      : null;
    const commits = Array.isArray(payload.commits) ? payload.commits : [];
    const rawHeadMsg =
      typeof payload.head_commit?.message === 'string'
        ? payload.head_commit.message
        : typeof commits[0]?.message === 'string'
          ? commits[0].message
          : null;

    return {
      id: evt.id,
      deliveryId: evt.delivery_id,
      eventType: evt.event_type,
      action: evt.action ?? null,
      installationId: Number(evt.installation_id),
      githubRepoId: evt.github_repo_id ? Number(evt.github_repo_id) : null,
      processingStatus: evt.processing_status,
      correlationStatus: evt.correlation_status || 'NONE',
      attempts: Number(evt.attempts || 0),
      maxAttempts: Number(evt.max_attempts || 3),
      createdAt: this.toIsoString(evt.created_at),
      lastAttemptAt: evt.last_attempt_at ? this.toIsoString(evt.last_attempt_at) : null,
      processedAt: evt.processed_at ? this.toIsoString(evt.processed_at) : null,
      errorMessage: evt.error_message ? sanitizeGitHubDiagnosticText(evt.error_message) : null,
      payloadSummary: {
        ref: rawRef,
        branch,
        beforeSha: typeof payload.before === 'string' ? payload.before.slice(0, 12) : null,
        afterSha: typeof payload.after === 'string' ? payload.after.slice(0, 12) : null,
        commitCount: commits.length,
        repositoryFullName:
          typeof payload.repository?.full_name === 'string' ? payload.repository.full_name : null,
        senderLogin: typeof payload.sender?.login === 'string' ? payload.sender.login : null,
        headCommitMessage: rawHeadMsg ? sanitizeGitHubDiagnosticText(rawHeadMsg).slice(0, 180) : null,
      },
      simulatedMode: this.githubClient.isMock,
    };
  }

  private async resolveOrganizationMembershipForInstallations(
    organizationIdOrCode: string,
    callerUser: AuthenticatedUser,
    requireAdmin: boolean,
  ) {
    if (callerUser.activeRoleId === 'PU-08') {
      throw new ForbiddenException(
        'Acceso denegado: el perfil administrativo PU-08 no opera proyectos ni integraciones GitHub.',
      );
    }

    const org = await this.orgRepo.findByIdOrSlugOrCode(organizationIdOrCode);
    if (!org) {
      throw new NotFoundException(`Organización '${organizationIdOrCode}' no encontrada.`);
    }

    const member = await this.orgRepo.findMember(org.id, callerUser.id);
    if (!member || member.status !== 'ACTIVE') {
      throw new ForbiddenException(
        `Acceso denegado (DA-06): El usuario '${callerUser.code}' no es miembro activo de la organización '${org.code}'.`,
      );
    }

    const isOrgAdmin = ['OWNER', 'ADMIN'].includes(member.role_in_org);
    if (requireAdmin && !isOrgAdmin) {
      throw new ForbiddenException(
        'Acceso denegado: Se requiere rol de Propietario (OWNER) o Administrador (ADMIN) de la organización para registrar instalaciones de GitHub App.',
      );
    }

    return { org, member, isOrgAdmin };
  }

  async getOrganizationInstallations(
    organizationIdOrCode: string,
    callerUser: AuthenticatedUser,
  ): Promise<ProjectGitHubInstallationsResponse> {
    const { org, isOrgAdmin } = await this.resolveOrganizationMembershipForInstallations(
      organizationIdOrCode,
      callerUser,
      false,
    );

    const stored = await this.githubRepo.findInstallationsByOrg(org.id);
    const isMockMode = this.githubClient.isMock;
    const probe = await this.githubClient.probeAppConnection();
    const canQueryRemote = isMockMode || probe.state === 'AUTHENTICATED';

    const items: OrganizationInstallationSummary[] = [];
    for (const orgInst of stored) {
      if (canQueryRemote) {
        try {
          const remote = await this.githubClient.getInstallation(orgInst.installation_id);
          items.push(this.buildInstallationSummary(orgInst, remote, null));
        } catch (err: any) {
          const status = err?.status;
          const isMissing = status === 404 || err?.code === 'INSTALLATION_NOT_FOUND';
          const msg = sanitizeGitHubDiagnosticText(
            isMissing
              ? `Instalación ${orgInst.installation_id} no encontrada o desinstalada en GitHub.`
              : err?.message || 'Error al verificar instalación en GitHub.',
          );
          items.push(this.buildInstallationSummary(orgInst, null, msg));
        }
      } else {
        items.push(
          this.buildInstallationSummary(
            orgInst,
            null,
            probe.reason ? sanitizeGitHubDiagnosticText(probe.reason) : 'GitHub App no autenticada para consulta remota.',
          ),
        );
      }
    }

    const activeCount = items.filter((i) => i.status === 'ACTIVE').length;
    const accreditedCount = items.filter((i) => i.realInstallationAccredited).length;
    const summary = isMockMode
      ? `${items.length} instalación(es) en organización (${activeCount} activa(s)). Modo MOCK activo: ninguna instalación simulada acredita conexión real con GitHub.`
      : activeCount > 0
        ? `${activeCount} instalación(es) activa(s) en la organización (${accreditedCount} acreditada(s) en vivo frente a GitHub App).`
        : 'No hay instalaciones GitHub App activas registradas en la organización.';

    return {
      organization: {
        id: org.id,
        code: org.code,
        name: org.name,
      },
      canRegister: isOrgAdmin,
      mode: isMockMode ? 'mock' : 'live',
      silentFallbackAllowed: false,
      realInstallationAccreditationPossible: !isMockMode,
      summary,
      checkedAt: new Date().toISOString(),
      items,
    };
  }

  async getProjectInstallations(
    projectIdOrCode: string,
    callerUser: AuthenticatedUser,
  ): Promise<ProjectGitHubInstallationsResponse> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    if (!project.organization_id) {
      throw new ForbiddenException(
        `Acceso denegado: El proyecto '${project.code}' no tiene organización asignada (DA-02).`,
      );
    }
    return this.getOrganizationInstallations(project.organization_id, callerUser);
  }

  async registerProjectOrganizationInstallation(
    projectIdOrCode: string,
    dto: RegisterGitHubInstallationDto,
    callerUser: AuthenticatedUser,
  ): Promise<RegisterGitHubInstallationResult> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);
    if (!project.organization_id) {
      throw new ForbiddenException(
        `Acceso denegado: El proyecto '${project.code}' no tiene organización asignada (DA-02).`,
      );
    }
    return this.registerOrganizationInstallationDetailed(
      project.organization_id,
      dto,
      callerUser,
    );
  }

  async registerOrganizationInstallationDetailed(
    organizationIdOrCode: string,
    dto: RegisterGitHubInstallationDto,
    callerUser: AuthenticatedUser,
  ): Promise<RegisterGitHubInstallationResult> {
    const { saved, installDetails, wasIdempotent } =
      await this.registerOrganizationInstallationCore(
        organizationIdOrCode,
        Number(dto.installationId),
        callerUser,
        { expectedAccountLogin: dto.expectedAccountLogin },
      );

    const summary = this.buildInstallationSummary(saved, installDetails, null);
    return {
      installation: summary,
      wasIdempotent,
      simulatedMode: summary.simulatedMode,
      realInstallationAccredited: summary.realInstallationAccredited,
      mode: summary.simulatedMode ? 'mock' : 'live',
    };
  }

  async registerOrganizationInstallation(
    organizationIdOrCode: string,
    installationId: number,
    callerUser: AuthenticatedUser,
    options?: { expectedAccountLogin?: string },
  ): Promise<OrganizationGitHubInstallationEntity> {
    const { saved } = await this.registerOrganizationInstallationCore(
      organizationIdOrCode,
      installationId,
      callerUser,
      options,
    );
    return saved;
  }

  private async registerOrganizationInstallationCore(
    organizationIdOrCode: string,
    installationId: number,
    callerUser: AuthenticatedUser,
    options?: { expectedAccountLogin?: string },
  ): Promise<{
    saved: OrganizationGitHubInstallationEntity;
    installDetails: GitHubInstallationDetails;
    wasIdempotent: boolean;
  }> {
    const { org } = await this.resolveOrganizationMembershipForInstallations(
      organizationIdOrCode,
      callerUser,
      true,
    );

    if (!installationId || !Number.isInteger(installationId) || installationId <= 0) {
      throw new BadRequestException('El installationId debe ser un número entero positivo válido.');
    }

    // DA-06: Impedir asociación arbitraria si la instalación pertenece a otra organización
    const existingGlobal = await this.githubRepo.findInstallationByInstallationId(installationId);
    if (
      existingGlobal &&
      existingGlobal.organization_id !== org.id &&
      existingGlobal.status !== 'DELETED'
    ) {
      throw new ConflictException(
        `Acceso denegado (DA-06): la instalación GitHub ID ${installationId} ya se encuentra asociada a otra organización y no puede reasignarse arbitrariamente.`,
      );
    }

    // Verificar titularidad, estado y permisos contra GitHub App
    let installDetails: GitHubInstallationDetails;
    try {
      installDetails = await this.githubClient.getInstallation(installationId);
    } catch (err: any) {
      if (err.code === 'INSTALLATION_NOT_FOUND' || err.status === 404) {
        throw new NotFoundException(
          `La instalación GitHub ID ${installationId} no existe o no tiene acceso a la GitHub App.`,
        );
      }
      throw new BadRequestException(
        `Error al validar instalación en GitHub: ${sanitizeGitHubDiagnosticText(err.message) || 'Fallo de comunicación con GitHub'}`,
      );
    }

    if (installDetails.suspended_at) {
      throw new BadRequestException(
        `La instalación GitHub ID ${installationId} está suspendida en GitHub (${installDetails.suspended_at}) y no puede registrarse como activa.`,
      );
    }

    const expectedLogin = options?.expectedAccountLogin?.trim();
    if (
      expectedLogin &&
      installDetails.account.login.toLowerCase() !== expectedLogin.toLowerCase()
    ) {
      throw new BadRequestException(
        `La titularidad remota de la instalación ('${installDetails.account.login}') no coincide con la cuenta esperada ('${expectedLogin}').`,
      );
    }

    const missingMinRead = evaluateMissingAppPermissions(installDetails.permissions, {
      contents: 'read',
    });
    if (missingMinRead.length > 0) {
      throw new ForbiddenException(
        `La instalación GitHub ID ${installationId} no posee el permiso mínimo requerido (${missingMinRead.join(', ')}) en la GitHub App.`,
      );
    }

    const canonicalAccountType: 'Organization' | 'User' =
      installDetails.account.type === 'User' ? 'User' : 'Organization';
    const canonicalSelection: 'all' | 'selected' =
      installDetails.repository_selection === 'all' ? 'all' : 'selected';
    const canonicalPerms = installDetails.permissions || {};

    const existingSameOrg = await this.githubRepo.findInstallationByOrgAndId(org.id, installationId);
    const isUnchangedIdempotent =
      Boolean(existingSameOrg) &&
      existingSameOrg!.status === 'ACTIVE' &&
      existingSameOrg!.account_login.toLowerCase() === installDetails.account.login.toLowerCase() &&
      existingSameOrg!.account_type === canonicalAccountType &&
      Number(existingSameOrg!.target_id || 0) === Number(installDetails.account.id || 0) &&
      (existingSameOrg!.repository_selection || 'selected') === canonicalSelection &&
      this.stableSerializePermissions(existingSameOrg!.permissions) ===
        this.stableSerializePermissions(canonicalPerms);

    if (isUnchangedIdempotent && existingSameOrg) {
      return {
        saved: existingSameOrg,
        installDetails,
        wasIdempotent: true,
      };
    }

    const isMockMode = this.githubClient.isMock;
    const saved = await this.db.transaction(async (client) => {
      const persisted = await this.githubRepo.saveOrganizationInstallation(
        {
          organizationId: org.id,
          installationId: installDetails.id,
          accountLogin: installDetails.account.login,
          accountType: canonicalAccountType,
          targetId: installDetails.account.id || null,
          permissions: canonicalPerms,
          repositorySelection: canonicalSelection,
          status: 'ACTIVE',
          installedBy: callerUser.id,
        },
        client,
      );

      await this.auditService.logEvent(
        {
          eventCode: 'GITHUB_INSTALLATION_REGISTERED',
          actorUserId: callerUser.id,
          actorRole: callerUser.activeRoleId,
          operation: 'REGISTER_GITHUB_INSTALLATION',
          entityName: 'organization_github_installation',
          entityId: persisted.id,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            organizationId: org.id,
            installationId: persisted.installation_id,
            accountLogin: persisted.account_login,
            targetId: persisted.target_id,
            installedBy: callerUser.code,
            clientMode: isMockMode ? 'mock' : 'live',
            simulatedMode: isMockMode,
            realInstallationAccredited: !isMockMode,
          },
        },
        client,
      );

      return persisted;
    });

    return {
      saved,
      installDetails,
      wasIdempotent: false,
    };
  }

  // ==========================================================================
  // OBSERVABILIDAD SOLO LECTURA DE EVENTOS GITHUB Y WEBHOOKS (H02-C.3.2)
  // ==========================================================================
  async getProjectEvents(
    projectIdOrCode: string,
    query: {
      status?: string;
      eventType?: string;
      page?: number;
      pageSize?: number;
    },
    callerUser: AuthenticatedUser,
  ): Promise<ProjectGitHubEventsResponse> {
    const project = await this.getAuthorizedProject(projectIdOrCode, callerUser);

    const allowedStatuses: GitHubEventProcessingStatus[] = [
      'PENDING',
      'PROCESSING',
      'PROCESSED',
      'FAILED',
    ];
    let normalizedStatus: GitHubEventProcessingStatus | undefined;
    if (query.status && query.status.trim() !== '') {
      const upper = query.status.trim().toUpperCase() as GitHubEventProcessingStatus;
      if (!allowedStatuses.includes(upper)) {
        throw new BadRequestException(
          `Estado de evento inválido '${query.status}'. Permitidos: ${allowedStatuses.join(', ')}.`,
        );
      }
      normalizedStatus = upper;
    }

    const page = Math.max(1, Number(query.page || 1));
    const pageSize = Math.min(50, Math.max(1, Number(query.pageSize || 20)));

    const [eventPage, integration, activeInstallations] = await Promise.all([
      this.githubRepo.findEventsByProject({
        projectId: project.id,
        status: normalizedStatus,
        eventType: query.eventType,
        page,
        pageSize,
      }),
      this.githubRepo.findByProjectId(project.id),
      project.organization_id
        ? this.githubRepo.findActiveInstallationsByOrg(project.organization_id)
        : Promise.resolve([]),
    ]);

    const isMockMode = this.githubClient.isMock;
    const webhookSecretConfigured = Boolean(process.env.GITHUB_WEBHOOK_SECRET?.trim());
    const activeRepo =
      integration && integration.validation_status !== 'UNLINKED' ? integration : null;
    const hasValidatedRepo = Boolean(
      activeRepo && activeRepo.validation_status === 'VALIDATED',
    );

    const missingRequirements: string[] = [];
    if (isMockMode) {
      missingRequirements.push('GITHUB_CLIENT_MODE=live (modo mock no acredita webhooks reales)');
    }
    if (!webhookSecretConfigured) {
      missingRequirements.push('GITHUB_WEBHOOK_SECRET');
    }
    if (activeInstallations.length === 0) {
      missingRequirements.push('instalación organizacional activa');
    }
    if (!hasValidatedRepo) {
      missingRequirements.push('repositorio vinculado en estado VALIDATED');
    }

    let webhookReadinessState: WebhookReadinessState = 'READY_LIVE';
    if (isMockMode) {
      webhookReadinessState = 'BLOCKED_MOCK_MODE';
    } else if (!webhookSecretConfigured) {
      webhookReadinessState = 'MISSING_SECRET';
    } else if (activeInstallations.length === 0) {
      webhookReadinessState = 'NO_ACTIVE_INSTALLATION';
    } else if (!hasValidatedRepo) {
      webhookReadinessState = 'NO_VALIDATED_REPO';
    }

    const totalPages = Math.max(1, Math.ceil(eventPage.total / pageSize));

    return {
      project: {
        id: project.id,
        code: project.code,
        name: project.name,
        organizationId: project.organization_id ?? null,
      },
      mode: isMockMode ? 'mock' : 'live',
      silentFallbackAllowed: false,
      checkedAt: new Date().toISOString(),
      webhookDiagnostics: {
        endpointPath: '/api/v1/github/webhook',
        projectEndpointPath: `/api/v1/projects/${project.code}/github/webhook`,
        webhookSecretConfigured,
        webhookReadinessState,
        webhooksOperational: webhookReadinessState === 'READY_LIVE',
        realWebhookAccredited: !isMockMode && webhookSecretConfigured,
        activeInstallationCount: activeInstallations.length,
        linkedRepoFullName: activeRepo?.repo_full_name ?? null,
        linkedRepoStatus: activeRepo?.validation_status ?? null,
        missingRequirements,
        readOnlyNote: isMockMode
          ? 'Diagnóstico de solo lectura en modo MOCK: no activa webhooks ni acredita recepción real en GitHub.'
          : 'Diagnóstico de solo lectura: la activación operativa de webhooks se mantiene deshabilitada en H02-C.3.2.',
      },
      counts: eventPage.counts,
      pagination: {
        page,
        pageSize,
        totalItems: eventPage.total,
        totalPages,
      },
      items: eventPage.items.map((evt) => this.mapProjectEventSummary(evt)),
    };
  }
}
