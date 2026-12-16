import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { AuthGuard, ReadOnlySession } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import type { AuthenticatedUser } from '../../common/types/index.js';
import {
  CheckInEcnDto,
  CheckOutEcnDto,
  IssueEcnDto,
  RollbackEcnDto,
  SubmitImplementationDto,
  SubmitQaDto,
  SubmitUatDto,
} from './dtos/ecn-workflow.dto.js';
import { EcnsService } from './ecns.service.js';

@Controller('ecns')
@UseGuards(AuthGuard, RolesGuard)
export class EcnsController {
  constructor(@Inject(EcnsService) private readonly ecnsService: EcnsService) {}

  private extractMeta(req: Request) {
    return {
      ip: req.ip || req.socket.remoteAddress || '127.0.0.1',
      userAgent: req.headers['user-agent'] || 'TraceFlow Client',
    };
  }

  @Get()
  @ReadOnlySession()
  async list(@CurrentUser() user: AuthenticatedUser, @Query('projectId') projectId?: string) {
    const data = await this.ecnsService.listEcns(user, projectId);
    return { total: data.length, data };
  }

  @Get('eligible-developers')
  @ReadOnlySession()
  async listDevelopers(@Query('projectId') projectId: string, @CurrentUser() user: AuthenticatedUser) {
    const data = await this.ecnsService.listEligibleDevelopers(projectId, user);
    return { total: data.length, data };
  }

  @Get(':id')
  @ReadOnlySession()
  async getById(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    const data = await this.ecnsService.getEcnById(id, user);
    return { data };
  }

  @Get(':id/github-evidence')
  @ReadOnlySession()
  async getGitHubEvidence(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    const data = await this.ecnsService.getGitHubEvidence(id, user);
    return { data };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Roles('PU-02', 'PU-04')
  async issueEcn(@Body() dto: IssueEcnDto, @CurrentUser() user: AuthenticatedUser, @Req() req: Request) {
    const { ip, userAgent } = this.extractMeta(req);
    const data = await this.ecnsService.issueEcn(dto, user, ip, userAgent);
    return { message: `Orden de Cambio '${data.code}' emitida formalmente (CU-08).`, data };
  }

  @Post(':id/check-out')
  @HttpCode(HttpStatus.OK)
  @Roles('PU-05')
  async checkOut(@Param('id') id: string, @Body() dto: CheckOutEcnDto, @CurrentUser() user: AuthenticatedUser, @Req() req: Request) {
    const { ip, userAgent } = this.extractMeta(req);
    const data = await this.ecnsService.checkOut(id, dto, user, ip, userAgent);
    return { message: `Check-Out hacia TRABAJO y bloqueo RN-06 aplicados sobre '${data.code}'.`, data };
  }

  @Post(':id/submit-implementation')
  @HttpCode(HttpStatus.OK)
  @Roles('PU-06')
  async submitImplementation(
    @Param('id') id: string,
    @Body() dto: SubmitImplementationDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const { ip, userAgent } = this.extractMeta(req);
    const data = await this.ecnsService.submitImplementation(id, dto, user, ip, userAgent);
    return { message: `Implementación de '${data.code}' promovida a SOPORTE para pruebas QA.`, data };
  }

  @Post(':id/qa')
  @HttpCode(HttpStatus.CREATED)
  @Roles('PU-07')
  async submitQa(@Param('id') id: string, @Body() dto: SubmitQaDto, @CurrentUser() user: AuthenticatedUser, @Req() req: Request) {
    const { ip, userAgent } = this.extractMeta(req);
    const data = await this.ecnsService.submitQa(id, dto, user, ip, userAgent);
    return { message: `Certificación QA registrada sobre '${data.code}'.`, data };
  }

  @Post(':id/uat')
  @HttpCode(HttpStatus.CREATED)
  @Roles('PU-01')
  async submitUat(@Param('id') id: string, @Body() dto: SubmitUatDto, @CurrentUser() user: AuthenticatedUser, @Req() req: Request) {
    const { ip, userAgent } = this.extractMeta(req);
    const data = await this.ecnsService.submitUat(id, dto, user, ip, userAgent);
    return { message: `Acta de aceptación UAT registrada sobre '${data.code}'.`, data };
  }

  @Post(':id/check-in')
  @HttpCode(HttpStatus.OK)
  @Roles('PU-05')
  async checkIn(@Param('id') id: string, @Body() dto: CheckInEcnDto, @CurrentUser() user: AuthenticatedUser, @Req() req: Request) {
    const { ip, userAgent } = this.extractMeta(req);
    const data = await this.ecnsService.checkIn(id, dto, user, ip, userAgent);
    return { message: `Check-In a MAESTRA completado y orden '${data.code}' cerrada como IMPLEMENTADA.`, data };
  }

  @Post(':id/rollback')
  @HttpCode(HttpStatus.OK)
  @Roles('PU-05')
  async rollback(@Param('id') id: string, @Body() dto: RollbackEcnDto, @CurrentUser() user: AuthenticatedUser, @Req() req: Request) {
    const { ip, userAgent } = this.extractMeta(req);
    const data = await this.ecnsService.rollbackAndCancel(id, dto, user, ip, userAgent);
    return { message: `Rollback ejecutado y orden '${data.code}' cancelada conforme a RN-08.`, data };
  }
}
