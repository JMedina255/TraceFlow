/**
 * ============================================================================
 * TRACEFLOW SCM — MIMCP: SERVICIO DEL CATÁLOGO METODOLÓGICO
 * Archivo: backend/src/modules/projects/mimcp/catalog/methodology-catalog.service.ts
 *
 * Administra el catálogo inmutable de plantillas metodológicas declarativas,
 * validación de integridad estructural y compatibilidad histórica.
 * ============================================================================
 */
import { Injectable, Logger } from '@nestjs/common';
import type {
  MethodologyTemplateContract,
  MethodologyCategory,
  HistoricalMethodologyType,
} from '../contracts/methodology-template.contract.js';
import { WATERFALL_TEMPLATE } from '../templates/waterfall.template.js';
import { SCRUM_TEMPLATE } from '../templates/scrum.template.js';
import { SCRUMBAN_TEMPLATE } from '../templates/scrumban.template.js';
import { DEVSECOPS_TEMPLATE } from '../templates/devsecops.template.js';
import { SDD_TEMPLATE } from '../templates/sdd.template.js';

@Injectable()
export class MethodologyCatalogService {
  private readonly logger = new Logger(MethodologyCatalogService.name);

  // Catálogo inmutable de plantillas prioritarias del MVP
  private readonly catalog: readonly MethodologyTemplateContract[] = Object.freeze([
    WATERFALL_TEMPLATE,
    SCRUM_TEMPLATE,
    SCRUMBAN_TEMPLATE,
    DEVSECOPS_TEMPLATE,
    SDD_TEMPLATE,
  ]);

  /**
   * Obtiene la totalidad de plantillas metodológicas registradas en el catálogo.
   */
  getAllTemplates(): MethodologyTemplateContract[] {
    return [...this.catalog];
  }

  /**
   * Busca una plantilla por su identificador unívoco inmutable (ej. 'tpl-scrum-standard-v1').
   */
  getTemplateById(id: string): MethodologyTemplateContract | null {
    const normalized = id.trim().toLowerCase();
    const found = this.catalog.find((t) => t.id.toLowerCase() === normalized);
    return found || null;
  }

  /**
   * Busca una plantilla por su código nemotécnico (ej. 'SCRUM', 'CASCADA', 'SDD').
   */
  getTemplateByCode(code: string): MethodologyTemplateContract | null {
    const normalized = code.trim().toUpperCase();
    const found = this.catalog.find((t) => t.code.toUpperCase() === normalized);
    return found || null;
  }

  /**
   * Filtra las plantillas por categoría metodológica.
   */
  getTemplatesByCategory(category: MethodologyCategory): MethodologyTemplateContract[] {
    return this.catalog.filter((t) => t.category === category);
  }

  /**
   * Mapea un tipo metodológico histórico ('SCRUM', 'CASCADA', 'KANBAN', 'HIBRIDA', 'UPT_ACADEMICA')
   * a su plantilla declarativa correspondiente en el catálogo.
   */
  mapHistoricalMethodology(historicalType: string): MethodologyTemplateContract {
    const normalized = historicalType.trim().toUpperCase() as HistoricalMethodologyType;
    switch (normalized) {
      case 'CASCADA':
        return WATERFALL_TEMPLATE;
      case 'SCRUM':
        return SCRUM_TEMPLATE;
      case 'KANBAN':
      case 'HIBRIDA':
        return SCRUMBAN_TEMPLATE;
      case 'UPT_ACADEMICA':
        return SDD_TEMPLATE;
      default:
        this.logger.warn(
          `Tipo metodológico histórico desconocido '${historicalType}'. Aplicando plantilla Scrum por defecto.`
        );
        return SCRUM_TEMPLATE;
    }
  }

  /**
   * Obtiene la correspondencia histórica para almacenamiento en esquemas relacionales preexistentes.
   */
  getHistoricalMapping(codeOrId: string): HistoricalMethodologyType {
    const tpl = this.getTemplateByCode(codeOrId) || this.getTemplateById(codeOrId);
    return tpl ? tpl.historicalMapping : 'SCRUM';
  }

  /**
   * Valida la integridad estructural, identificadores y consistencia interna de una plantilla.
   */
  validateTemplateIntegrity(template: MethodologyTemplateContract): {
    valid: boolean;
    errors: string[];
  } {
    const errors: string[] = [];

    // 1. Identificadores y metadatos básicos
    if (!template.id || template.id.trim() === '') {
      errors.push('La plantilla carece de identificador único (id).');
    }
    if (!template.code || template.code.trim() === '') {
      errors.push('La plantilla carece de código nemotécnico (code).');
    }
    if (!template.name || template.name.trim() === '') {
      errors.push('La plantilla carece de nombre descriptivo (name).');
    }
    if (!template.version || !/^\d+\.\d+\.\d+$/.test(template.version)) {
      errors.push(`La versión '${template.version}' no cumple con el formato semántico X.Y.Z.`);
    }

    // 2. Validación de fases
    if (!template.phases || template.phases.length === 0) {
      errors.push('La plantilla debe contener al menos una fase definida.');
    } else {
      let totalDuration = 0;
      const phaseCodes = new Set<string>();
      const deliverableCodesInPhases = new Set<string>();

      for (let i = 0; i < template.phases.length; i++) {
        const p = template.phases[i];
        totalDuration += p.durationPercentage;

        if (phaseCodes.has(p.phaseCode)) {
          errors.push(`Código de fase duplicado '${p.phaseCode}' en la plantilla '${template.code}'.`);
        }
        phaseCodes.add(p.phaseCode);

        if (p.relativeOrder !== i + 1) {
          errors.push(
            `El orden relativo de la fase '${p.phaseCode}' es ${p.relativeOrder}, pero su índice secuencial es ${i + 1}.`
          );
        }

        // Registrar entregables de la fase
        for (const del of p.deliverables || []) {
          if (deliverableCodesInPhases.has(del.deliverableCode)) {
            errors.push(`Código de entregable duplicado '${del.deliverableCode}' en la fase '${p.phaseCode}'.`);
          }
          deliverableCodesInPhases.add(del.deliverableCode);
        }

        // Validar hitos y sus entregables requeridos
        for (const m of p.milestones || []) {
          for (const reqDel of m.requiredDeliverableCodes || []) {
            if (!deliverableCodesInPhases.has(reqDel)) {
              errors.push(
                `El hito '${m.milestoneCode}' exige el entregable '${reqDel}' que no está registrado en las fases evaluadas hasta el momento.`
              );
            }
          }
        }
      }

      if (totalDuration !== 100) {
        errors.push(
          `La suma de porcentajes de duración de las fases debe ser exactamente 100%. Total actual: ${totalDuration}%.`
        );
      }
    }

    // 3. Validación de roles
    if (!template.roles || template.roles.length === 0) {
      errors.push('La plantilla debe definir al menos un rol metodológico.');
    } else {
      const roleIds = new Set<string>();
      const validScmProfiles = ['PU-01', 'PU-02', 'PU-03', 'PU-04', 'PU-05', 'PU-06', 'PU-07', 'PU-08', 'PU-09'];
      for (const r of template.roles) {
        if (roleIds.has(r.roleIdentifier)) {
          errors.push(`Identificador de rol duplicado '${r.roleIdentifier}' en plantilla '${template.code}'.`);
        }
        roleIds.add(r.roleIdentifier);

        if (!validScmProfiles.includes(r.suggestedScmProfile)) {
          errors.push(
            `Perfil SCM sugerido '${r.suggestedScmProfile}' en rol '${r.roleIdentifier}' no es un perfil canónico válido (PU-01..PU-09).`
          );
        }
      }
    }

    // 4. Parámetros por defecto
    if (template.defaultParameters.minTeamSize <= 0) {
      errors.push('minTeamSize debe ser un número entero mayor a 0.');
    }
    if (template.defaultParameters.maxTeamSize < template.defaultParameters.minTeamSize) {
      errors.push('maxTeamSize no puede ser inferior a minTeamSize.');
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  /**
   * Valida la integridad de la totalidad del catálogo asegurando unicidad inter-plantillas.
   */
  validateCatalogIntegrity(): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    const ids = new Set<string>();
    const codes = new Set<string>();

    for (const tpl of this.catalog) {
      if (ids.has(tpl.id)) {
        errors.push(`Identificador de plantilla colisionado en catálogo: '${tpl.id}'.`);
      }
      ids.add(tpl.id);

      if (codes.has(tpl.code)) {
        errors.push(`Código de plantilla colisionado en catálogo: '${tpl.code}'.`);
      }
      codes.add(tpl.code);

      const tplValidation = this.validateTemplateIntegrity(tpl);
      if (!tplValidation.valid) {
        errors.push(...tplValidation.errors);
      }
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }
}
