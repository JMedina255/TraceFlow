import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { AuthGuard, ReadOnlySession } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import type { AuthenticatedUser } from '../../common/types/index.js';
import { CreateEcsDto, UpdateEcsDto } from './dtos/ecs.dto.js';
import { EcsService } from './ecs.service.js';

@Controller('projects/:id/ecs')
@UseGuards(AuthGuard, RolesGuard)
export class EcsController {
  constructor(@Inject(EcsService) private readonly ecsService: EcsService) {}

  @Get()
  @ReadOnlySession()
  async listInventory(@Param('id') projectId: string, @CurrentUser() user: AuthenticatedUser) {
    const data = await this.ecsService.getProjectEcsInventory(projectId, user);
    return {
      message: 'Inventario ECS recuperado exitosamente.',
      data,
    };
  }

  @Get('github-resources')
  @ReadOnlySession()
  async getGitHubResources(
    @Param('id') projectId: string,
    @Query('branch') branch: string | undefined,
    @Query('q') q: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await this.ecsService.getGitHubResources(projectId, user, { branch, q });
    return {
      message: 'Recursos GitHub del proyecto consultados en solo lectura.',
      data,
    };
  }

  @Get('governance')
  @ReadOnlySession()
  async getGovernance(@Param('id') projectId: string, @CurrentUser() user: AuthenticatedUser) {
    const data = await this.ecsService.getGovernanceSummary(projectId, user);
    return {
      message: 'Gobernanza de librerías y permisos internos SCM recuperada.',
      data,
    };
  }

  @Get(':ecsId')
  @ReadOnlySession()
  async getDetail(
    @Param('id') projectId: string,
    @Param('ecsId') ecsId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const data = await this.ecsService.getEcsDetail(projectId, ecsId, user);
    return {
      message: 'Detalle, versiones y commits del ECS recuperados.',
      data,
    };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async registerEcs(
    @Param('id') projectId: string,
    @Body() dto: CreateEcsDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const userAgent = req.headers['user-agent'] || 'TraceFlow Client';
    const data = await this.ecsService.createEcs(projectId, dto, user, ip, userAgent);
    return {
      message: `Elemento de Configuración '${data.code}' registrado formalmente con auditoría SHA-256.`,
      data,
    };
  }

  @Patch(':ecsId')
  async updateEcs(
    @Param('id') projectId: string,
    @Param('ecsId') ecsId: string,
    @Body() dto: UpdateEcsDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const userAgent = req.headers['user-agent'] || 'TraceFlow Client';
    const data = await this.ecsService.updateEcs(projectId, ecsId, dto, user, ip, userAgent);
    return {
      message: `Elemento de Configuración '${data.code}' actualizado con trazabilidad SHA-256.`,
      data,
    };
  }
}
