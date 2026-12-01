/**
 * ============================================================================
 * TRACEFLOW SCM — MIMCP: CONTROLADOR DEL CATÁLOGO METODOLÓGICO
 * Archivo: backend/src/modules/projects/mimcp/controllers/methodologies.controller.ts
 *
 * Expone endpoints REST para consulta y recuperación del catálogo de plantillas
 * metodológicas declarativas e inmutables.
 * ============================================================================
 */
import {
  Controller,
  Get,
  Param,
  Query,
  UseGuards,
  NotFoundException,
  Inject,
} from '@nestjs/common';
import { AuthGuard } from '../../../../common/guards/auth.guard.js';
import { MethodologyCatalogService } from '../catalog/methodology-catalog.service.js';
import { MethodologyPersistenceRepository } from '../persistence/methodology-persistence.repository.js';

@Controller('methodologies')
@UseGuards(AuthGuard)
export class MethodologiesController {
  constructor(
    @Inject(MethodologyCatalogService)
    private readonly catalogService: MethodologyCatalogService,
    @Inject(MethodologyPersistenceRepository)
    private readonly persistenceRepo: MethodologyPersistenceRepository,
  ) {}

  @Get()
  async listMethodologies(
    @Query('category') category?: string,
    @Query('activeOnly') activeOnlyStr?: string,
  ) {
    const activeOnly = activeOnlyStr !== 'false';
    let templates: any[] = [];

    try {
      templates = await this.persistenceRepo.listTemplates(activeOnly);
    } catch {
      templates = [];
    }

    // Fallback al catálogo estático en memoria si la persistencia relacional está vacía o en modo mock
    if (!templates || templates.length === 0) {
      templates = this.catalogService.getAllTemplates();
    }

    if (category) {
      let normalizedCat = category.trim().toUpperCase();
      if (normalizedCat === 'AGILE') normalizedCat = 'AGIL';
      if (normalizedCat === 'TRADITIONAL') normalizedCat = 'TRADICIONAL';
      if (normalizedCat === 'HYBRID') normalizedCat = 'HIBRIDA';

      templates = templates.filter(
        (t) =>
          t.category &&
          (t.category.toUpperCase() === normalizedCat ||
            t.category.toUpperCase().startsWith(normalizedCat)),
      );
    }

    return {
      total: templates.length,
      data: templates,
    };
  }

  @Get(':idOrCode')
  async getMethodology(
    @Param('idOrCode') idOrCode: string,
    @Query('version') version?: string,
  ) {
    let template: any = null;

    try {
      if (version) {
        const byId = await this.persistenceRepo.findTemplateById(idOrCode);
        template = byId?.version === version
          ? byId
          : await this.persistenceRepo.findTemplateByCodeAndVersion(idOrCode, version);
      } else {
        template = await this.persistenceRepo.findTemplateById(idOrCode);
        if (!template) {
          template = await this.persistenceRepo.findTemplateByCodeAndVersion(idOrCode, '1.0.0');
        }
      }
    } catch {
      template = null;
    }

    if (!template) {
      const candidate =
        this.catalogService.getTemplateById(idOrCode) ||
        this.catalogService.getTemplateByCode(idOrCode);
      template = !version || candidate?.version === version ? candidate : null;
    }

    if (!template) {
      throw new NotFoundException(
        `Plantilla metodológica '${idOrCode}'${version ? ` versión '${version}'` : ''} no encontrada en el catálogo.`,
      );
    }

    return {
      data: template,
    };
  }
}
