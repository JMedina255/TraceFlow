import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Put,
  Param,
  Query,
  Body,
  Req,
  UseGuards,
  Inject,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request } from 'express';
import { GitHubService } from './github.service.js';
import { ProjectActivationService } from './project-activation.service.js';
import { AuthGuard, ReadOnlySession } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../common/types/index.js';
import { ProjectPlanningService } from '../projects/project-planning.service.js';
import { LinkRepoDto } from './dtos/link-repo.dto.js';
import { CreateRepoDraftDto } from './dtos/create-repo-draft.dto.js';
import { ConfirmGitConfigDto, SaveGitConfigDraftDto } from './dtos/git-config.dto.js';
import { RegisterGitHubInstallationDto } from './dtos/register-installation.dto.js';

@Controller('projects/:id/setup')
@UseGuards(AuthGuard, RolesGuard)
@Roles('PU-09')
export class GitHubEligibilityController {
  constructor(
    @Inject(ProjectPlanningService) private readonly planningService: ProjectPlanningService,
    @Inject(GitHubService) private readonly githubService: GitHubService,
    @Optional() @Inject(ProjectActivationService) private readonly activationService?: ProjectActivationService,
  ) {}

  @Get('github-eligibility')
  @ReadOnlySession()
  async validateScmGitHubEligibility(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    const data = await this.planningService.withScmEligibilityContext(id, user, ({ client, project }) =>
      this.githubService.validateScmGitHubEligibility(project, client));
    return { data };
  }

  @Get('branches-eligibility')
  @ReadOnlySession()
  async validateScmBranchesEligibility(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    const data = await this.planningService.withScmEligibilityContext(id, user, ({ client, project }) =>
      this.githubService.validateScmBranchPermissionsAndDependencies(project, client));
    return { data };
  }

  @Get('webhook-eligibility')
  @ReadOnlySession()
  async validateScmWebhookEligibility(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    const data = await this.planningService.withScmEligibilityContext(id, user, ({ client, project }) =>
      this.githubService.validateScmWebhookEligibility(project, client));
    return { data };
  }

  @Get('activation-eligibility')
  @ReadOnlySession()
  async getActivationEligibility(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    if (!this.activationService) {
      throw new ServiceUnavailableException('Servicio de evaluación de activación SCM no disponible.');
    }
    const data = await this.activationService.evaluateActivationEligibility(id, user);
    return { data };
  }
}

@Controller('projects')
@UseGuards(AuthGuard, RolesGuard)
@Roles('PU-09')
export class ProjectActivationController {
  constructor(
    @Inject(ProjectActivationService) private readonly activationService: ProjectActivationService,
  ) {}

  @Post(':id/activate')
  @HttpCode(HttpStatus.OK)
  async activateProject(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const userAgent = req.headers['user-agent'] || 'TraceFlow Client';
    const data = await this.activationService.activateProject(id, user, ip, userAgent);
    return {
      message: data.wasIdempotent
        ? 'El proyecto ya se encontraba ACTIVO con acreditación DA-04 vigente (idempotente).'
        : 'Proyecto activado formalmente para operaciones SCM y acreditación DA-04 registrada.',
      data,
    };
  }
}

@Controller('projects/:id/github')
@UseGuards(AuthGuard)
export class GitHubController {
  constructor(
    @Inject(GitHubService) private readonly githubService: GitHubService
  ) {}

  @Get()
  async getStatus(
    @Param('id') projectId: string,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.githubService.getIntegrationStatus(projectId, user);
    return {
      message: 'Estado de integración GitHub recuperado exitosamente',
      data,
    };
  }

  @Get('diagnostics')
  async getDiagnostics(
    @Param('id') projectId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await this.githubService.getDiagnostics(projectId, user);
    return {
      message: 'Diagnóstico de conexión GitHub recuperado exitosamente (0 escrituras en BD)',
      data,
    };
  }

  @Get('directory')
  async getDirectory(
    @Param('id') projectId: string,
    @Query('installationId') installationId: string | undefined,
    @Query('q') q: string | undefined,
    @Query('visibility') visibility: string | undefined,
    @Query('linkStatus') linkStatus: string | undefined,
    @Query('permission') permission: string | undefined,
    @Query('page') page: string | undefined,
    @Query('pageSize') pageSize: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const parsedInstallationId = installationId ? parseInt(installationId, 10) : undefined;
    const data = await this.githubService.getRepositoriesDirectory(
      projectId,
      {
        installationId: Number.isFinite(parsedInstallationId) ? parsedInstallationId : undefined,
        q,
        visibility,
        linkStatus,
        permission,
        page: page ? parseInt(page, 10) : undefined,
        pageSize: pageSize ? parseInt(pageSize, 10) : undefined,
      },
      user,
    );
    return {
      message: 'Directorio de instalaciones y repositorios GitHub recuperado en solo lectura',
      data,
    };
  }

  @Get('repositories/:owner/:repo/branches')
  async getRepositoryBranches(
    @Param('id') projectId: string,
    @Param('owner') owner: string,
    @Param('repo') repo: string,
    @Query('installationId') installationId: string | undefined,
    @Query('page') page: string | undefined,
    @Query('pageSize') pageSize: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const parsedInstallationId = installationId ? parseInt(installationId, 10) : undefined;
    const data = await this.githubService.getRepositoryBranches(
      projectId,
      owner,
      repo,
      {
        installationId: Number.isFinite(parsedInstallationId) ? parsedInstallationId : undefined,
        page: page ? parseInt(page, 10) : undefined,
        pageSize: pageSize ? parseInt(pageSize, 10) : undefined,
      },
      user,
    );
    return {
      message: 'Ramas del repositorio consultadas en solo lectura',
      data,
    };
  }

  @Get('repositories/:owner/:repo/capabilities')
  async getRepositoryCapabilities(
    @Param('id') projectId: string,
    @Param('owner') owner: string,
    @Param('repo') repo: string,
    @Query('installationId') installationId: string | undefined,
    @Query('branch') branch: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await this.githubService.getRepositoryCapabilities(projectId, owner, repo, {
      installationId: installationId === undefined ? undefined : Number(installationId), branch,
    }, user);
    return { message: 'Capacidades de la rama verificadas en solo lectura', data };
  }

  @Get('repositories/:owner/:repo/collaborators')
  async getRepositoryCollaborators(
    @Param('id') projectId: string,
    @Param('owner') owner: string,
    @Param('repo') repo: string,
    @Query('installationId') installationId: string | undefined,
    @Query('page') page: string | undefined,
    @Query('pageSize') pageSize: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await this.githubService.getRepositoryCollaborators(
      projectId,
      owner,
      repo,
      {
        installationId: installationId === undefined ? undefined : Number(installationId),
        page: page === undefined ? undefined : Number(page),
        pageSize: pageSize === undefined ? undefined : Number(pageSize),
      },
      user,
    );
    return { message: 'Colaboradores del repositorio consultados en solo lectura', data };
  }

  @Get('repositories/:owner/:repo/last-commit')
  async getRepositoryLastCommit(
    @Param('id') projectId: string,
    @Param('owner') owner: string,
    @Param('repo') repo: string,
    @Query('installationId') installationId: string | undefined,
    @Query('branch') branch: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const parsedInstallationId = installationId ? parseInt(installationId, 10) : undefined;
    const data = await this.githubService.getRepositoryLastCommit(
      projectId,
      owner,
      repo,
      {
        installationId: Number.isFinite(parsedInstallationId) ? parsedInstallationId : undefined,
        branch,
      },
      user,
    );
    return {
      message: 'Último commit del repositorio consultado en solo lectura',
      data,
    };
  }

  @Get('config-context')
  async getConfigContext(
    @Param('id') projectId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await this.githubService.getConfigContext(projectId, user);
    return {
      message: 'Contexto y estado de configuración Git recuperado en solo lectura',
      data,
    };
  }

  @Patch('config/draft')
  async saveGitConfigDraft(
    @Param('id') projectId: string,
    @Body() dto: SaveGitConfigDraftDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await this.githubService.saveGitConfigDraft(projectId, dto, user);
    return {
      message: data.wasIdempotent
        ? 'Borrador de configuración Git sin cambios (idempotente)'
        : 'Borrador de configuración Git guardado exitosamente',
      data,
    };
  }

  @Put('config/confirm')
  async confirmGitConfig(
    @Param('id') projectId: string,
    @Body() dto: ConfirmGitConfigDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await this.githubService.confirmAndLinkGitConfig(projectId, dto, user);
    return {
      message: data.wasIdempotent
        ? 'Confirmación Git sin cambios (idempotente)'
        : data.wasMock
          ? 'Confirmación simulada guardada (modo mock: no acredita vinculación real con GitHub ni activación)'
          : 'Configuración Git confirmada y repositorio vinculado realmente en GitHub',
      data,
    };
  }

  @Post('config/revalidate')
  @HttpCode(HttpStatus.OK)
  async revalidateGitConfig(
    @Param('id') projectId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await this.githubService.revalidateGitConfig(projectId, user);
    return {
      message: 'Configuración Git revalidada frente a contexto MIMCP, entregables y GitHub',
      data,
    };
  }

  @Get('available-repos')
  async getAvailableRepos(
    @Param('id') projectId: string,
    @Query('installationId') installationId: string | undefined,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const numericId = installationId ? parseInt(installationId, 10) : undefined;
    const data = await this.githubService.getAvailableRepositories(projectId, numericId, user);
    return {
      total: data.length,
      data,
    };
  }

  @Post('link')
  async linkRepository(
    @Param('id') projectId: string,
    @Body() dto: LinkRepoDto,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.githubService.linkExistingRepository(projectId, dto, user);
    return {
      message: 'Repositorio GitHub vinculado y validado exitosamente (DA-01, ADR-011)',
      data,
    };
  }

  @Post('validate')
  async validateAccess(
    @Param('id') projectId: string,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.githubService.validateIntegrationAccess(projectId, user);
    return {
      message: 'Acceso a repositorio GitHub revalidado exitosamente',
      data,
    };
  }

  @Post('unlink')
  async unlinkRepository(
    @Param('id') projectId: string,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.githubService.unlinkRepository(projectId, user);
    return {
      message: 'Repositorio GitHub desvinculado lógicamente del proyecto',
      data,
    };
  }

  @Get('installations')
  async getProjectInstallations(
    @Param('id') projectId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await this.githubService.getProjectInstallations(projectId, user);
    return {
      message: 'Instalaciones GitHub organizacionales consultadas exitosamente',
      data,
    };
  }

  @Post('installations')
  @HttpCode(HttpStatus.OK)
  async registerProjectInstallation(
    @Param('id') projectId: string,
    @Body() dto: RegisterGitHubInstallationDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await this.githubService.registerProjectOrganizationInstallation(
      projectId,
      dto,
      user,
    );
    return {
      message: data.wasIdempotent
        ? 'Instalación GitHub ya registrada y sin cambios (idempotente)'
        : data.simulatedMode
          ? 'Instalación registrada en modo simulado (no acredita instalación real con GitHub)'
          : 'Instalación GitHub validada y registrada exitosamente en la organización',
      data,
    };
  }

  @Get('events')
  async getProjectEvents(
    @Param('id') projectId: string,
    @Query('status') status: string | undefined,
    @Query('eventType') eventType: string | undefined,
    @Query('page') page: string | undefined,
    @Query('pageSize') pageSize: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await this.githubService.getProjectEvents(
      projectId,
      {
        status,
        eventType,
        page: page ? parseInt(page, 10) : undefined,
        pageSize: pageSize ? parseInt(pageSize, 10) : undefined,
      },
      user,
    );
    return {
      message: 'Eventos GitHub del proyecto y diagnóstico de webhooks (solo lectura)',
      data,
    };
  }

  @Post('create-draft')
  async validateCreateDraft(
    @Param('id') projectId: string,
    @Body() dto: CreateRepoDraftDto,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.githubService.validateRepoDraftContract(projectId, dto, user);
    return {
      message: 'Contrato de creación de repositorio validado exitosamente',
      data,
    };
  }
}

@Controller('organizations/:orgId/github-installations')
@UseGuards(AuthGuard)
export class OrganizationGitHubController {
  constructor(
    @Inject(GitHubService) private readonly githubService: GitHubService,
  ) {}

  @Get()
  async getOrganizationInstallations(
    @Param('orgId') orgId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await this.githubService.getOrganizationInstallations(orgId, user);
    return {
      message: 'Instalaciones GitHub organizacionales consultadas exitosamente',
      data,
    };
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  async registerOrganizationInstallation(
    @Param('orgId') orgId: string,
    @Body() dto: RegisterGitHubInstallationDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await this.githubService.registerOrganizationInstallationDetailed(
      orgId,
      dto,
      user,
    );
    return {
      message: data.wasIdempotent
        ? 'Instalación GitHub ya registrada y sin cambios (idempotente)'
        : data.simulatedMode
          ? 'Instalación registrada en modo simulado (no acredita instalación real con GitHub)'
          : 'Instalación GitHub validada y registrada exitosamente en la organización',
      data,
    };
  }
}
