/**
 * ============================================================================
 * TRACEFLOW SCM — SUITE DE PRUEBAS DEL CATÁLOGO METODOLÓGICO (MIMCP B1.1)
 * Archivo: backend/test/methodology-catalog.spec.ts
 *
 * Certifica los contratos declarativos, las 5 plantillas prioritarias,
 * la integridad estructural, la segregación de roles SoD y la compatibilidad histórica.
 * ============================================================================
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  MethodologyCatalogService,
  WATERFALL_TEMPLATE,
  SCRUM_TEMPLATE,
  SCRUMBAN_TEMPLATE,
  DEVSECOPS_TEMPLATE,
  SDD_TEMPLATE,
  type MethodologyTemplateContract,
} from '../src/modules/projects/mimcp/index.js';

describe('MIMCP H02-B1.1 — Catálogo y Contratos Declarativos de Metodología', () => {
  let catalogService: MethodologyCatalogService;

  beforeEach(() => {
    catalogService = new MethodologyCatalogService();
  });

  describe('Bloque 1: Integridad y Registro del Catálogo', () => {
    it('debe registrar exactamente las cinco plantillas prioritarias del MVP', () => {
      const templates = catalogService.getAllTemplates();
      expect(templates).toHaveLength(5);

      const codes = templates.map((t) => t.code);
      expect(codes).toContain('CASCADA');
      expect(codes).toContain('SCRUM');
      expect(codes).toContain('SCRUMBAN');
      expect(codes).toContain('DEVSECOPS');
      expect(codes).toContain('SDD');
    });

    it('la validación global del catálogo debe pasar sin errores de colisión ni discrepancias', () => {
      const result = catalogService.validateCatalogIntegrity();
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
    });

    it('los identificadores únicos (id) deben ser inmutables, unívocos y no colisionar', () => {
      const templates = catalogService.getAllTemplates();
      const ids = templates.map((t) => t.id);
      const uniqueIds = new Set(ids);
      expect(uniqueIds.size).toBe(5);

      expect(WATERFALL_TEMPLATE.id).toBe('tpl-waterfall-v1');
      expect(SCRUM_TEMPLATE.id).toBe('tpl-scrum-standard-v1');
      expect(SCRUMBAN_TEMPLATE.id).toBe('tpl-scrumban-enterprise-v1');
      expect(DEVSECOPS_TEMPLATE.id).toBe('tpl-devsecops-continuous-v1');
      expect(SDD_TEMPLATE.id).toBe('tpl-sdd-v1');
    });

    it('todas las plantillas deben cumplir con versión semántica válida X.Y.Z', () => {
      const semverRegex = /^\d+\.\d+\.\d+$/;
      for (const tpl of catalogService.getAllTemplates()) {
        expect(tpl.version).toMatch(semverRegex);
      }
    });
  });

  describe('Bloque 2: Búsqueda, Filtrado y Mapeo Histórico', () => {
    it('debe encontrar plantillas por ID de forma insensible a mayúsculas/minúsculas', () => {
      const found = catalogService.getTemplateById('TPL-SCRUM-STANDARD-V1');
      expect(found).not.toBeNull();
      expect(found?.code).toBe('SCRUM');

      const nonExistent = catalogService.getTemplateById('tpl-inexistente');
      expect(nonExistent).toBeNull();
    });

    it('debe encontrar plantillas por Código nemotécnico', () => {
      const sdd = catalogService.getTemplateByCode('sdd');
      expect(sdd).not.toBeNull();
      expect(sdd?.id).toBe('tpl-sdd-v1');

      const devsecops = catalogService.getTemplateByCode('DEVSECOPS');
      expect(devsecops).not.toBeNull();
      expect(devsecops?.planningModel).toBe('CONTINUOUS_FLOW');
    });

    it('debe filtrar plantillas por categoría metodológica correctamente', () => {
      const agil = catalogService.getTemplatesByCategory('AGIL');
      expect(agil).toHaveLength(1);
      expect(agil[0].code).toBe('SCRUM');

      const moderna = catalogService.getTemplatesByCategory('MODERNA');
      expect(moderna).toHaveLength(1);
      expect(moderna[0].code).toBe('DEVSECOPS');

      const ai = catalogService.getTemplatesByCategory('AI_DEVELOPMENT');
      expect(ai).toHaveLength(1);
      expect(ai[0].code).toBe('SDD');
    });

    it('debe preservar la compatibilidad con los tipos metodológicos históricos', () => {
      expect(catalogService.mapHistoricalMethodology('CASCADA').code).toBe('CASCADA');
      expect(catalogService.mapHistoricalMethodology('SCRUM').code).toBe('SCRUM');
      expect(catalogService.mapHistoricalMethodology('KANBAN').code).toBe('SCRUMBAN');
      expect(catalogService.mapHistoricalMethodology('HIBRIDA').code).toBe('SCRUMBAN');
      expect(catalogService.mapHistoricalMethodology('UPT_ACADEMICA').code).toBe('SDD');

      // Fallback ante tipo desconocido
      expect(catalogService.mapHistoricalMethodology('UNKNOWN_TYPE').code).toBe('SCRUM');
    });

    it('debe resolver la correspondencia histórica para almacenamiento en base de datos', () => {
      expect(catalogService.getHistoricalMapping('CASCADA')).toBe('CASCADA');
      expect(catalogService.getHistoricalMapping('SCRUM')).toBe('SCRUM');
      expect(catalogService.getHistoricalMapping('SCRUMBAN')).toBe('HIBRIDA');
      expect(catalogService.getHistoricalMapping('DEVSECOPS')).toBe('HIBRIDA');
      expect(catalogService.getHistoricalMapping('SDD')).toBe('UPT_ACADEMICA');
    });
  });

  describe('Bloque 3: Integridad de Fases, Hitos y Entregables', () => {
    const templates = [
      { name: 'Cascada', tpl: WATERFALL_TEMPLATE },
      { name: 'Scrum', tpl: SCRUM_TEMPLATE },
      { name: 'Scrumban', tpl: SCRUMBAN_TEMPLATE },
      { name: 'DevSecOps', tpl: DEVSECOPS_TEMPLATE },
      { name: 'SDD', tpl: SDD_TEMPLATE },
    ];

    for (const { name, tpl } of templates) {
      describe(`Plantilla: ${name} (${tpl.code})`, () => {
        it('la suma de durationPercentage de todas sus fases debe ser exactamente 100%', () => {
          const totalDuration = tpl.phases.reduce((acc, p) => acc + p.durationPercentage, 0);
          expect(totalDuration).toBe(100);
        });

        it('el orden relativo de las fases debe ser estrictamente secuencial iniciando en 1', () => {
          tpl.phases.forEach((phase, index) => {
            expect(phase.relativeOrder).toBe(index + 1);
          });
        });

        it('no debe tener códigos de fase duplicados', () => {
          const codes = tpl.phases.map((p) => p.phaseCode);
          expect(new Set(codes).size).toBe(codes.length);
        });

        it('no debe tener códigos de entregable duplicados dentro de la plantilla', () => {
          const deliverableCodes: string[] = [];
          for (const p of tpl.phases) {
            for (const d of p.deliverables) {
              deliverableCodes.push(d.deliverableCode);
            }
          }
          expect(new Set(deliverableCodes).size).toBe(deliverableCodes.length);
        });

        it('los hitos deben referenciar exclusivamente entregables definidos en las fases', () => {
          const allDeliverables = new Set<string>();
          for (const p of tpl.phases) {
            for (const d of p.deliverables) {
              allDeliverables.add(d.deliverableCode);
            }
          }

          for (const p of tpl.phases) {
            for (const m of p.milestones) {
              for (const reqDel of m.requiredDeliverableCodes) {
                expect(allDeliverables.has(reqDel)).toBe(true);
              }
            }
          }
        });

        it('debe tener parámetros por defecto coherentes (minTeamSize <= maxTeamSize)', () => {
          expect(tpl.defaultParameters.minTeamSize).toBeGreaterThan(0);
          expect(tpl.defaultParameters.maxTeamSize).toBeGreaterThanOrEqual(tpl.defaultParameters.minTeamSize);
        });

        it('debe contar con al menos un Elemento de Configuración (ECS) sugerido', () => {
          expect(tpl.suggestedEcs.length).toBeGreaterThan(0);
          for (const ecs of tpl.suggestedEcs) {
            expect(ecs.ecsCode).toBeTruthy();
            expect(ecs.defaultPath).toBeTruthy();
          }
        });
      });
    }
  });

  describe('Bloque 4: Segregación de Roles Metodológicos vs. Perfiles SCM (SoD)', () => {
    it('todo rol metodológico debe mapear a un perfil canónico SCM válido (PU-01..PU-09)', () => {
      const validScmProfiles = new Set([
        'PU-01',
        'PU-02',
        'PU-03',
        'PU-04',
        'PU-05',
        'PU-06',
        'PU-07',
        'PU-08',
        'PU-09',
      ]);

      for (const tpl of catalogService.getAllTemplates()) {
        for (const role of tpl.roles) {
          expect(validScmProfiles.has(role.suggestedScmProfile)).toBe(true);
          expect(role.roleIdentifier).toBeTruthy();
          expect(role.roleName).toBeTruthy();
          expect(role.raciDefault).toBeTruthy();
        }
      }
    });

    it('los roles de liderazgo de proyecto deben sugerir PU-09 o PU-02 para gobernanza', () => {
      expect(WATERFALL_TEMPLATE.roles.find((r) => r.roleIdentifier === 'PROJECT_MANAGER')?.suggestedScmProfile).toBe('PU-09');
      expect(SCRUM_TEMPLATE.roles.find((r) => r.roleIdentifier === 'SCRUM_MASTER')?.suggestedScmProfile).toBe('PU-09');
      expect(SCRUMBAN_TEMPLATE.roles.find((r) => r.roleIdentifier === 'SERVICE_DELIVERY_MANAGER')?.suggestedScmProfile).toBe('PU-09');
      expect(DEVSECOPS_TEMPLATE.roles.find((r) => r.roleIdentifier === 'DEVSECOPS_LEAD')?.suggestedScmProfile).toBe('PU-09');
      expect(SDD_TEMPLATE.roles.find((r) => r.roleIdentifier === 'AGENT_SUPERVISOR_PM')?.suggestedScmProfile).toBe('PU-09');
    });

    it('los roles de arquitectura y seguridad deben mapear a PU-03 (Arquitecto/Técnico)', () => {
      expect(WATERFALL_TEMPLATE.roles.find((r) => r.roleIdentifier === 'SOFTWARE_ARCHITECT')?.suggestedScmProfile).toBe('PU-03');
      expect(SCRUM_TEMPLATE.roles.find((r) => r.roleIdentifier === 'TECH_LEAD')?.suggestedScmProfile).toBe('PU-03');
      expect(SCRUMBAN_TEMPLATE.roles.find((r) => r.roleIdentifier === 'SOLUTION_ARCHITECT')?.suggestedScmProfile).toBe('PU-03');
      expect(DEVSECOPS_TEMPLATE.roles.find((r) => r.roleIdentifier === 'SECURITY_CHAMPION')?.suggestedScmProfile).toBe('PU-03');
      expect(SDD_TEMPLATE.roles.find((r) => r.roleIdentifier === 'SPECIFICATION_ARCHITECT')?.suggestedScmProfile).toBe('PU-03');
    });

    it('los roles de calidad deben mapear a PU-07 (Calidad QA)', () => {
      expect(WATERFALL_TEMPLATE.roles.find((r) => r.roleIdentifier === 'QA_ENGINEER')?.suggestedScmProfile).toBe('PU-07');
      expect(SCRUM_TEMPLATE.roles.find((r) => r.roleIdentifier === 'QA_AUTOMATION')?.suggestedScmProfile).toBe('PU-07');
      expect(SCRUMBAN_TEMPLATE.roles.find((r) => r.roleIdentifier === 'QA_VALIDATION_LEAD')?.suggestedScmProfile).toBe('PU-07');
      expect(DEVSECOPS_TEMPLATE.roles.find((r) => r.roleIdentifier === 'COMPLIANCE_ANALYST')?.suggestedScmProfile).toBe('PU-07');
      expect(SDD_TEMPLATE.roles.find((r) => r.roleIdentifier === 'VERIFICATION_ENGINEER')?.suggestedScmProfile).toBe('PU-07');
    });

    it('los roles de custodia y release deben mapear a PU-05 (Bibliotecario/SCM)', () => {
      expect(WATERFALL_TEMPLATE.roles.find((r) => r.roleIdentifier === 'SCM_LIBRARIAN')?.suggestedScmProfile).toBe('PU-05');
      expect(SCRUMBAN_TEMPLATE.roles.find((r) => r.roleIdentifier === 'SCM_RELEASE_GATEKEEPER')?.suggestedScmProfile).toBe('PU-05');
      expect(DEVSECOPS_TEMPLATE.roles.find((r) => r.roleIdentifier === 'PLATFORM_ENGINEER')?.suggestedScmProfile).toBe('PU-05');
      expect(SDD_TEMPLATE.roles.find((r) => r.roleIdentifier === 'SCM_GATEKEEPER')?.suggestedScmProfile).toBe('PU-05');
    });
  });

  describe('Bloque 5: Detección defensiva de errores estructurales', () => {
    it('debe detectar duración total de fases distinta de 100%', () => {
      const invalidTpl: MethodologyTemplateContract = {
        ...WATERFALL_TEMPLATE,
        id: 'tpl-invalid-duration',
        phases: [
          {
            ...WATERFALL_TEMPLATE.phases[0],
            durationPercentage: 40,
          },
        ],
      };

      const result = catalogService.validateTemplateIntegrity(invalidTpl);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('100%'))).toBe(true);
    });

    it('debe detectar fases con orden relativo no correlativo', () => {
      const invalidTpl: MethodologyTemplateContract = {
        ...WATERFALL_TEMPLATE,
        id: 'tpl-invalid-order',
        phases: [
          { ...WATERFALL_TEMPLATE.phases[0], relativeOrder: 2 },
          { ...WATERFALL_TEMPLATE.phases[1], relativeOrder: 1 },
        ],
      };

      const result = catalogService.validateTemplateIntegrity(invalidTpl);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('orden relativo'))).toBe(true);
    });

    it('debe detectar hitos que exigen entregables inexistentes', () => {
      const invalidTpl: MethodologyTemplateContract = {
        ...WATERFALL_TEMPLATE,
        id: 'tpl-invalid-milestone',
        phases: [
          {
            ...WATERFALL_TEMPLATE.phases[0],
            milestones: [
              {
                milestoneCode: 'M-BAD',
                milestoneName: 'Hito Malo',
                description: 'Exige algo que no existe',
                isFormalGate: true,
                suggestedOffsetPercent: 100,
                requiredDeliverableCodes: ['DEL-FANTASMA'],
              },
            ],
            durationPercentage: 100,
          },
        ],
      };

      const result = catalogService.validateTemplateIntegrity(invalidTpl);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('DEL-FANTASMA'))).toBe(true);
    });
  });
});
