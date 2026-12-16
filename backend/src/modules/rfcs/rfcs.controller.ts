import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Query,
  Body,
  Req,
  UseGuards,
  HttpStatus,
  HttpCode,
  Inject,
} from '@nestjs/common';
import type { Request } from 'express';
import { RfcsService } from './rfcs.service.js';
import { CreateRfcDto } from './dtos/create-rfc.dto.js';
import {
  CastCcbVoteDto,
  CreateImpactAssessmentDto,
  MinorAuthorizationDto,
  ResolveCcbDto,
  ResubmitRfcDto,
  ReviewRfcDto,
} from './dtos/rfc-workflow.dto.js';
import { AuthGuard, ReadOnlySession } from '../../common/guards/auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../common/types/index.js';

@Controller('rfcs')
@UseGuards(AuthGuard, RolesGuard)
export class RfcsController {
  constructor(@Inject(RfcsService) private readonly rfcsService: RfcsService) {}

  @Get()
  @ReadOnlySession()
  async getRfcs(
    @CurrentUser() user: AuthenticatedUser,
    @Query('projectId') projectId?: string,
  ) {
    const data = await this.rfcsService.getRfcsForUser(user, projectId);
    return {
      total: data.length,
      data,
    };
  }

  @Get(':id')
  @ReadOnlySession()
  async getRfc(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const rfc = await this.rfcsService.getRfcById(id, user);
    return {
      data: rfc,
    };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Roles('PU-01') // Exclusivo Solicitante según Matriz RBAC / SoD (CU-04)
  async createRfc(
    @Body() dto: CreateRfcDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const userAgent = req.headers['user-agent'] || 'TraceFlow Client';

    const rfc = await this.rfcsService.createRfc(dto, user, ip, userAgent);
    return {
      message: 'Solicitud de Cambio (RFC) registrada formalmente con auditoría SHA-256.',
      data: rfc,
    };
  }

  @Post(':id/review')
  @HttpCode(HttpStatus.OK)
  @Roles('PU-02')
  async reviewRfc(
    @Param('id') id: string,
    @Body() dto: ReviewRfcDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const userAgent = req.headers['user-agent'] || 'TraceFlow Client';
    const data = await this.rfcsService.reviewRfc(id, dto, user, ip, userAgent);
    return {
      message: `Revisión CU-05 aplicada sobre '${data.code}' (${data.status}).`,
      data,
    };
  }

  @Patch(':id/resubmit')
  @Roles('PU-01')
  async resubmitRfc(
    @Param('id') id: string,
    @Body() dto: ResubmitRfcDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const userAgent = req.headers['user-agent'] || 'TraceFlow Client';
    const data = await this.rfcsService.resubmitRfc(id, dto, user, ip, userAgent);
    return {
      message: `Subsanación CU-04.1 registrada para '${data.code}' (${data.status}).`,
      data,
    };
  }

  @Post(':id/impact-assessment')
  @HttpCode(HttpStatus.CREATED)
  @Roles('PU-03')
  async submitImpactAssessment(
    @Param('id') id: string,
    @Body() dto: CreateImpactAssessmentDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const userAgent = req.headers['user-agent'] || 'TraceFlow Client';
    const data = await this.rfcsService.submitImpactAssessment(id, dto, user, ip, userAgent);
    return {
      message: `Análisis técnico de impacto CU-06 registrado (${data.classification}).`,
      data,
    };
  }

  @Post(':id/minor-authorization')
  @HttpCode(HttpStatus.CREATED)
  @Roles('PU-02', 'PU-03')
  async submitMinorAuthorization(
    @Param('id') id: string,
    @Body() dto: MinorAuthorizationDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const userAgent = req.headers['user-agent'] || 'TraceFlow Client';
    const data = await this.rfcsService.submitMinorAuthorization(id, dto, user, ip, userAgent);
    return {
      message: `Llave de autorización CU-30 registrada para '${data.code}' (${data.status}).`,
      data,
    };
  }

  @Post(':id/ccb/votes')
  @HttpCode(HttpStatus.CREATED)
  @Roles('PU-04')
  async castCcbVote(
    @Param('id') id: string,
    @Body() dto: CastCcbVoteDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const userAgent = req.headers['user-agent'] || 'TraceFlow Client';
    const data = await this.rfcsService.castCcbVote(id, dto, user, ip, userAgent);
    return {
      message: `Voto irrevocable CCB emitido sobre '${data.code}'.`,
      data,
    };
  }

  @Post(':id/ccb/resolve')
  @HttpCode(HttpStatus.OK)
  @Roles('PU-04')
  async resolveCcb(
    @Param('id') id: string,
    @Body() dto: ResolveCcbDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const userAgent = req.headers['user-agent'] || 'TraceFlow Client';
    const data = await this.rfcsService.resolveCcb(id, dto, user, ip, userAgent);
    return {
      message: `Resolución colegiada CCB formalizada para '${data.code}' (${data.status}).`,
      data,
    };
  }
}
