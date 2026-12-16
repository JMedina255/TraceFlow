import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Param,
  Query,
  Body,
  UseGuards,
  Inject,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { ProjectsService } from './projects.service.js';
import { ProjectPlanningService } from './project-planning.service.js';
import { AuthGuard, ReadOnlySession } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../common/types/index.js';
import { CreateProjectDto } from './dtos/create-project.dto.js';
import { AssignTeamRoleDto } from './dtos/assign-team-role.dto.js';
import { ConfigureMethodologyDto } from './dtos/configure-methodology.dto.js';
import { PreviewMethodologyDto } from './mimcp/dtos/preview-methodology.dto.js';
import { CreatePhaseDto } from './dtos/create-phase.dto.js';
import { CreateMilestoneDto } from './dtos/create-milestone.dto.js';
import { CreateDeliverableDto } from './dtos/create-deliverable.dto.js';
import {
  SaveDraftProgressDto,
  SaveStep2TeamDto,
  SaveStep3MethodologyDto,
  SaveStep4DeliverablesDto,
} from './dtos/project-setup.dto.js';

@Controller('projects')
@UseGuards(AuthGuard)
export class ProjectsController {
  constructor(
    @Inject(ProjectsService) private readonly projectsService: ProjectsService,
    @Inject(ProjectPlanningService) private readonly planningService: ProjectPlanningService
  ) {}

  @Post()
  @UseGuards(RolesGuard)
  @Roles('PU-09')
  async createProject(
    @Body() dto: CreateProjectDto,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.projectsService.createProject(dto, user);
    return {
      message: 'Proyecto en estado BORRADOR creado exitosamente (DA-01, DA-02)',
      data,
    };
  }

  @Get()
  async getProjects(
    @Query('organizationId') orgId: string | undefined,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.projectsService.getProjectsForUser(user, orgId);
    return {
      total: data.length,
      data,
    };
  }

  @Get(':id')
  async getProject(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const project = await this.projectsService.getProjectById(id, user);
    return {
      data: project,
    };
  }

  // ==========================================================================
  // H03.1 — EQUIPO Y ROLES DE PROYECTO (project_team_role, DA-06)
  // ==========================================================================
  @Post(':id/team-members')
  async assignTeamRole(
    @Param('id') id: string,
    @Body() dto: AssignTeamRoleDto,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.planningService.assignTeamRole(id, dto, user);
    return {
      message: 'Rol de proyecto asignado exitosamente al integrante (DA-06)',
      data,
    };
  }

  @Get(':id/team-members')
  async getTeamRoles(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.planningService.getTeamRoles(id, user);
    return {
      total: data.length,
      data,
    };
  }

  @Get(':id/setup/team-eligibility')
  @ReadOnlySession()
  @UseGuards(RolesGuard)
  @Roles('PU-09')
  async validateScmTeamEligibility(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return { data: await this.planningService.validateScmTeamEligibility(id, user) };
  }

  @Get(':id/setup/methodology-eligibility')
  @ReadOnlySession()
  @UseGuards(RolesGuard)
  @Roles('PU-09')
  async validateScmMethodologyEligibility(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return { data: await this.planningService.validateScmMethodologyEligibility(id, user) };
  }

  @Get(':id/team-directory')
  async getTeamDirectory(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return { data: await this.planningService.getTeamDirectory(id, user) };
  }

  @Patch(':id/team-members/:roleAssignmentId/status')
  async updateTeamRoleStatus(
    @Param('id') id: string,
    @Param('roleAssignmentId') roleAssignmentId: string,
    @Body('status') status: 'ACTIVE' | 'INACTIVE',
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.planningService.updateTeamRoleStatus(id, roleAssignmentId, status, user);
    return {
      message: 'Estado del rol de equipo actualizado exitosamente',
      data,
    };
  }

  // ==========================================================================
  // H03.2 — METODOLOGÍA Y SNAPSHOTS MIMCP (project_methodology, snapshots)
  // ==========================================================================
  @Post(':id/methodology/preview')
  async previewMethodology(
    @Param('id') id: string,
    @Body() dto: PreviewMethodologyDto,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.planningService.previewMethodology(id, dto, user);
    return {
      message: 'Previsualización metodológica generada exitosamente (0 escrituras en BD)',
      data,
    };
  }

  @Put(':id/methodology')
  async configureMethodology(
    @Param('id') id: string,
    @Body() dto: ConfigureMethodologyDto,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.planningService.configureMethodology(id, dto, user);
    return {
      message: data.wasIdempotent
        ? 'Configuración metodológica sin cambios (idempotente)'
        : 'Metodología de proyecto configurada exitosamente',
      data,
    };
  }

  @Get(':id/methodology')
  async getMethodology(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.planningService.getMethodologyWithSnapshot(id, user);
    return {
      data,
    };
  }

  @Get(':id/methodology/history')
  async getMethodologyHistory(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.planningService.getMethodologyHistory(id, user);
    return {
      total: data.length,
      data,
    };
  }

  @Get(':id/methodology/snapshots/:version')
  async getMethodologySnapshot(
    @Param('id') id: string,
    @Param('version') versionStr: string,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const version = parseInt(versionStr, 10);
    if (isNaN(version) || version < 1) {
      throw new BadRequestException('El número de versión de snapshot debe ser un entero positivo.');
    }
    const data = await this.planningService.getMethodologySnapshotByVersion(id, version, user);
    if (!data) {
      throw new NotFoundException(`Snapshot versión ${version} no encontrado para el proyecto.`);
    }
    return {
      data,
    };
  }

  // ==========================================================================
  // H03.3 — FASES Y CRONOGRAMA (project_phase)
  // ==========================================================================
  @Post(':id/phases')
  async createPhase(
    @Param('id') id: string,
    @Body() dto: CreatePhaseDto,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.planningService.createPhase(id, dto, user);
    return {
      message: 'Fase de proyecto creada exitosamente',
      data,
    };
  }

  @Get(':id/phases')
  async getPhases(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.planningService.getPhases(id, user);
    return {
      total: data.length,
      data,
    };
  }

  // ==========================================================================
  // H03.4 — HITOS Y ENTREGABLES (project_milestone, project_deliverable)
  // ==========================================================================
  @Post(':id/milestones')
  async createMilestone(
    @Param('id') id: string,
    @Body() dto: CreateMilestoneDto,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.planningService.createMilestone(id, dto, user);
    return {
      message: 'Hito de proyecto creado exitosamente',
      data,
    };
  }

  @Get(':id/milestones')
  async getMilestones(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.planningService.getMilestones(id, user);
    return {
      total: data.length,
      data,
    };
  }

  @Post(':id/deliverables')
  async createDeliverable(
    @Param('id') id: string,
    @Body() dto: CreateDeliverableDto,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.planningService.createDeliverable(id, dto, user);
    return {
      message: 'Entregable de proyecto creado exitosamente',
      data,
    };
  }

  @Get(':id/deliverables')
  async getDeliverables(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.planningService.getDeliverables(id, user);
    return {
      total: data.length,
      data,
    };
  }

  @Get(':id/deliverables-directory')
  async getDeliverablesDirectory(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser
  ) {
    return { data: await this.planningService.getDeliverablesDirectory(id, user) };
  }

  // ==========================================================================
  // H03.5 — ASISTENTE Y CONFIGURACIÓN PROGRESIVA (project_setup, DA-05)
  // ==========================================================================
  @Get(':id/setup')
  async getProjectSetup(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser
  ) {
    const data = await this.planningService.getProjectSetup(id, user);
    return {
      data,
    };
  }

  @Put(':id/setup/step-2')
  async saveStep2Team(
    @Param('id') id: string,
    @Body() dto: SaveStep2TeamDto,
    @CurrentUser() user: AuthenticatedUser
  ) {
    if (dto.teamConfirmation) {
      if (dto.members?.length) {
        throw new BadRequestException('Confirma el equipo indicando únicamente la revisión del borrador.');
      }
      const data = await this.planningService.confirmTeamConfiguration(id, dto.teamConfirmation, user);
      return {
        message: data.wasIdempotent ? 'Confirmación de equipo sin cambios (idempotente)' : 'Equipo del proyecto confirmado',
        data,
      };
    }
    const data = await this.planningService.saveStep2Team(id, dto, user);
    return {
      message: 'Paso 2 completado: Integrantes y roles del equipo configurados (DA-06)',
      data,
    };
  }

  @Put(':id/setup/step-3')
  async saveStep3Methodology(
    @Param('id') id: string,
    @Body() dto: SaveStep3MethodologyDto,
    @CurrentUser() user: AuthenticatedUser
  ) {
    if (dto.planningConfirmation) {
      if (dto.methodology || dto.confirmation || dto.phases || dto.milestones || dto.deliverables) {
        throw new BadRequestException('Confirma la planificación indicando únicamente la revisión del borrador.');
      }
      const data = await this.planningService.confirmPlanning(id, dto.planningConfirmation, user);
      return { message: 'Planificación confirmada', data };
    }
    if (dto.confirmation) {
      const data = await this.planningService.confirmMethodologySnapshot(id, dto, user);
      return { message: 'Versión metodológica confirmada', data };
    }
    const data = await this.planningService.saveStep3MethodologyPlanning(id, dto, user);
    return {
      message: 'Paso 3 completado: Metodología, fases, hitos y entregables configurados',
      data,
    };
  }

  @Put(':id/setup/step-4')
  async saveStep4Deliverables(
    @Param('id') id: string,
    @Body() dto: SaveStep4DeliverablesDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    if (!dto.deliverablesConfirmation) {
      throw new BadRequestException('Confirma la configuración de entregables y ECS indicando la revisión del borrador.');
    }
    const data = await this.planningService.confirmDeliverablesConfiguration(id, dto.deliverablesConfirmation, user);
    return {
      message: data.wasIdempotent
        ? 'Confirmación de entregables y ECS sin cambios (idempotente)'
        : 'Configuración de entregables y ECS confirmada',
      data,
    };
  }

  @Patch(':id/setup/progress')
  async saveDraftProgress(
    @Param('id') id: string,
    @Body() dto: SaveDraftProgressDto,
    @CurrentUser() user: AuthenticatedUser
  ) {
    if (dto.deliverablesDraft) {
      if (dto.wizardStep !== undefined || dto.draftPayload !== undefined || dto.planningDraft !== undefined || dto.teamDraft !== undefined) {
        throw new BadRequestException('Guarda el borrador de entregables y ECS por separado del avance del asistente.');
      }
      const data = await this.planningService.saveDeliverablesDraftProgress(id, dto.deliverablesDraft, user);
      return { message: 'Borrador de entregables y ECS guardado', data };
    }
    if (dto.teamDraft) {
      if (dto.wizardStep !== undefined || dto.draftPayload !== undefined || dto.planningDraft !== undefined) {
        throw new BadRequestException('Guarda el borrador del equipo por separado del avance del asistente.');
      }
      const data = await this.planningService.saveTeamDraftProgress(id, dto.teamDraft, user);
      return { message: 'Borrador del equipo guardado', data };
    }
    if (dto.planningDraft) {
      if (dto.wizardStep !== undefined || dto.draftPayload !== undefined) {
        throw new BadRequestException('Guarda el borrador de planificación por separado del avance del asistente.');
      }
      const data = await this.planningService.savePlanningProgress(id, dto.planningDraft, user);
      return { message: 'Borrador de planificación guardado', data };
    }
    const data = await this.planningService.saveDraftProgress(id, dto, user);
    return {
      message: 'Progreso de borrador guardado exitosamente',
      data,
    };
  }
}
