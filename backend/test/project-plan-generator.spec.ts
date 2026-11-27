/**
 * ============================================================================
 * TRACEFLOW SCM — MIMCP: PRUEBAS AUTOMATIZADAS DEL MOTOR DE GENERACIÓN
 * Archivo: backend/test/project-plan-generator.spec.ts
 *
 * Certifica el comportamiento puro, determinista y exhaustivo de
 * ProjectPlanGeneratorService para las 5 metodologías prioritarias,
 * validación de parámetros, casos límite de calendario y dependencias.
 * Genera y valida los 5 archivos JSON de evidencia en docs/evidence/mvp-h02/h02-b1/.
 * ============================================================================
 */
import { describe, it, expect, beforeEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { MethodologyCatalogService } from '../src/modules/projects/mimcp/catalog/methodology-catalog.service.js';
import {
  ProjectPlanGeneratorService,
  UtcDateMath,
} from '../src/modules/projects/mimcp/generator/project-plan-generator.service.js';
import type { GeneratePlanInputParams } from '../src/modules/projects/mimcp/contracts/plan-generation.contract.js';

describe('ProjectPlanGeneratorService (MIMCP - H02-B1.2)', () => {
  let catalogService: MethodologyCatalogService;
  let generatorService: ProjectPlanGeneratorService;

  beforeEach(() => {
    catalogService = new MethodologyCatalogService();
    generatorService = new ProjectPlanGeneratorService(catalogService);
  });

  // ==========================================================================
  // 1. UTILIDADES DE FECHA UTC (UtcDateMath)
  // ==========================================================================
  describe('UtcDateMath', () => {
    it('debe parsear fechas válidas en UTC y formatearlas', () => {
      const d = UtcDateMath.parseUtcDate('2026-12-01');
      expect(UtcDateMath.formatUtcDate(d)).toBe('2026-12-01');
    });

    it('debe calcular la adición de días correctamente', () => {
      expect(UtcDateMath.addDays('2026-12-01', 0)).toBe('2026-12-01');
      expect(UtcDateMath.addDays('2026-12-01', 1)).toBe('2026-12-02');
      expect(UtcDateMath.addDays('2026-12-01', 30)).toBe('2026-12-31');
      expect(UtcDateMath.addDays('2026-12-31', 1)).toBe('2027-01-01');
    });

    it('debe manejar correctamente años bisiestos y transiciones', () => {
      // 2028 es bisiesto
      expect(UtcDateMath.addDays('2028-02-28', 1)).toBe('2028-02-29');
      expect(UtcDateMath.addDays('2028-02-28', 2)).toBe('2028-03-01');

      // 2026 no es bisiesto: rechazar 29 de febrero
      expect(() => UtcDateMath.parseUtcDate('2026-02-29')).toThrow(BadRequestException);
    });

    it('debe rechazar formatos no estándar o fechas inexistentes', () => {
      expect(() => UtcDateMath.parseUtcDate('01-12-2026')).toThrow(BadRequestException);
      expect(() => UtcDateMath.parseUtcDate('2026/12/01')).toThrow(BadRequestException);
      expect(() => UtcDateMath.parseUtcDate('2026-13-01')).toThrow(BadRequestException);
      expect(() => UtcDateMath.parseUtcDate('2026-04-31')).toThrow(BadRequestException);
      expect(() => UtcDateMath.parseUtcDate('')).toThrow(BadRequestException);
    });

    it('debe calcular la diferencia exacta de días entre dos fechas', () => {
      expect(UtcDateMath.diffDays('2026-12-01', '2026-12-01')).toBe(0);
      expect(UtcDateMath.diffDays('2026-12-01', '2026-12-10')).toBe(9);
      expect(UtcDateMath.diffDays('2026-12-31', '2027-01-01')).toBe(1);
    });
  });

  // ==========================================================================
  // 2. VALIDACIÓN DE ENTRADAS Y LÍMITES
  // ==========================================================================
  describe('Validación de Parámetros de Entrada', () => {
    it('debe rechazar llamadas sin código de proyecto', () => {
      expect(() =>
        generatorService.generatePlan({
          projectCode: '',
          templateCode: 'CASCADA',
          startDate: '2026-12-01',
        }),
      ).toThrow(BadRequestException);
    });

    it('debe rechazar llamadas sin fecha de inicio', () => {
      expect(() =>
        generatorService.generatePlan({
          projectCode: 'PRJ-TEST',
          templateCode: 'CASCADA',
          startDate: '',
        }),
      ).toThrow(BadRequestException);
    });

    it('debe rechazar plantillas inexistentes', () => {
      expect(() =>
        generatorService.generatePlan({
          projectCode: 'PRJ-TEST',
          templateCode: 'INEXISTENTE_XYZ',
          startDate: '2026-12-01',
        }),
      ).toThrow(NotFoundException);
    });

    it('debe rechazar duraciones negativas o decimales', () => {
      expect(() =>
        generatorService.generatePlan({
          projectCode: 'PRJ-TEST',
          templateCode: 'CASCADA',
          startDate: '2026-12-01',
          totalDurationDays: -10,
        }),
      ).toThrow(BadRequestException);

      expect(() =>
        generatorService.generatePlan({
          projectCode: 'PRJ-TEST',
          templateCode: 'CASCADA',
          startDate: '2026-12-01',
          totalDurationDays: 12.5,
        }),
      ).toThrow(BadRequestException);
    });

    it('debe rechazar semanas de sprint fuera del rango 1..4', () => {
      expect(() =>
        generatorService.generatePlan({
          projectCode: 'PRJ-TEST',
          templateCode: 'SCRUM',
          startDate: '2026-12-01',
          sprintDurationWeeks: 0,
        }),
      ).toThrow(BadRequestException);

      expect(() =>
        generatorService.generatePlan({
          projectCode: 'PRJ-TEST',
          templateCode: 'SCRUM',
          startDate: '2026-12-01',
          sprintDurationWeeks: 5,
        }),
      ).toThrow(BadRequestException);
    });

    it('debe rechazar límites WIP o tamaños de equipo inválidos', () => {
      expect(() =>
        generatorService.generatePlan({
          projectCode: 'PRJ-TEST',
          templateCode: 'SCRUMBAN',
          startDate: '2026-12-01',
          estimatedTeamSize: 0,
        }),
      ).toThrow(BadRequestException);

      expect(() =>
        generatorService.generatePlan({
          projectCode: 'PRJ-TEST',
          templateCode: 'SCRUMBAN',
          startDate: '2026-12-01',
          wipLimitPerDeveloper: -1,
        }),
      ).toThrow(BadRequestException);
    });
  });

  // ==========================================================================
  // 3. GENERACIÓN: MODELO 1 — CASCADA (SEQUENTIAL_PHASES)
  // ==========================================================================
  describe('Modelo 1: Cascada (SEQUENTIAL_PHASES)', () => {
    const params: GeneratePlanInputParams = {
      projectCode: 'PRJ-WF-001',
      projectName: 'Sistema Core de Pagos Seguros',
      templateCode: 'CASCADA',
      startDate: '2026-12-01',
      totalDurationDays: 120,
    };

    it('debe generar fases lineales continuas sin solapamiento', () => {
      const plan = generatorService.generatePlan(params);

      expect(plan.metadata.templateCode).toBe('CASCADA');
      expect(plan.metadata.planningModel).toBe('SEQUENTIAL_PHASES');
      expect(plan.parameters.totalDurationDays).toBe(120);
      expect(plan.parameters.startDate).toBe('2026-12-01');
      expect(plan.parameters.endDate).toBe(UtcDateMath.addDays('2026-12-01', 119));

      expect(plan.phases).toHaveLength(5);

      // Comprobar suma exacta de días de fases = 120
      const sumDays = plan.phases.reduce((sum, p) => sum + p.durationDays, 0);
      expect(sumDays).toBe(120);

      // Comprobar contigüidad estricta y dependencias
      for (let i = 0; i < plan.phases.length; i++) {
        const current = plan.phases[i];
        expect(current.relativeOrder).toBe(i + 1);
        expect(current.isConcurrent).toBe(false);

        if (i > 0) {
          const previous = plan.phases[i - 1];
          const expectedStart = UtcDateMath.addDays(previous.endDate, 1);
          expect(current.startDate).toBe(expectedStart);
          expect(current.dependencies).toEqual([previous.phaseCode]);
        } else {
          expect(current.startDate).toBe('2026-12-01');
          expect(current.dependencies).toEqual([]);
        }
      }
    });

    it('debe instanciar hitos, compuertas formales y entregables RACI', () => {
      const plan = generatorService.generatePlan(params);

      expect(plan.milestones.length).toBeGreaterThanOrEqual(4);
      expect(plan.deliverables.length).toBeGreaterThanOrEqual(7);

      // Hito formal con compuerta de aprobación
      const formalGates = plan.milestones.filter((m) => m.isFormalGate);
      expect(formalGates.length).toBeGreaterThan(0);

      // Cada entregable debe contar con matriz RACI completa
      for (const deliv of plan.deliverables) {
        expect(deliv.raci.accountable).toBeTruthy();
        expect(deliv.raci.responsible.length).toBeGreaterThan(0);
        expect(deliv.estimatedDueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    });

    it('debe generar estructura WBS completa y estrategia GitFlow', () => {
      const plan = generatorService.generatePlan(params);

      expect(plan.wbs.length).toBeGreaterThan(15);
      const rootWbs = plan.wbs.find((w) => w.code === 'WBS-1');
      expect(rootWbs).toBeDefined();
      expect(rootWbs?.type).toBe('PROJECT');
      expect(rootWbs?.durationDays).toBe(120);

      expect(plan.scmGovernance.branchingStrategy).toBe('GIT_FLOW');
      expect(plan.scmGovernance.suggestedBranches).toContain('develop');
      expect(plan.scmGovernance.suggestedBranches).toContain('main');
    });
  });

  // ==========================================================================
  // 4. GENERACIÓN: MODELO 2 — SCRUM (TIMEBOXED_SPRINTS)
  // ==========================================================================
  describe('Modelo 2: Scrum (TIMEBOXED_SPRINTS)', () => {
    const params: GeneratePlanInputParams = {
      projectCode: 'PRJ-SCRUM-001',
      projectName: 'Portal Móvil de Clientes',
      templateCode: 'SCRUM',
      startDate: '2026-12-01',
      sprintDurationWeeks: 2,
      totalCyclesEstimated: 6,
    };

    it('debe generar 6 ciclos de sprint de duración consistente (14 días)', () => {
      const plan = generatorService.generatePlan(params);

      expect(plan.metadata.planningModel).toBe('TIMEBOXED_SPRINTS');
      expect(plan.cycles).toBeDefined();
      expect(plan.cycles).toHaveLength(6);

      const sprintDays = 14;
      expect(plan.parameters.totalDurationDays).toBe(6 * sprintDays); // 84 días

      let expectedStart = '2026-12-01';
      plan.cycles!.forEach((cycle, idx) => {
        expect(cycle.cycleNumber).toBe(idx);
        expect(cycle.durationDays).toBe(sprintDays);
        expect(cycle.startDate).toBe(expectedStart);
        expect(cycle.endDate).toBe(UtcDateMath.addDays(expectedStart, sprintDays - 1));

        if (idx > 0) {
          expect(cycle.dependencies).toEqual([`SPRINT-${String(idx - 1).padStart(2, '0')}`]);
        }

        expectedStart = UtcDateMath.addDays(cycle.endDate, 1);
      });
    });

    it('debe asociar fases a rangos de sprints correspondientes', () => {
      const plan = generatorService.generatePlan(params);

      const inceptionPhase = plan.phases.find((p) => p.phaseCode === 'FASE-S0-INC');
      const devPhase = plan.phases.find((p) => p.phaseCode === 'FASE-DEV-SPR');
      const releasePhase = plan.phases.find((p) => p.phaseCode === 'FASE-REL-HAR');

      expect(inceptionPhase).toBeDefined();
      expect(devPhase).toBeDefined();
      expect(releasePhase).toBeDefined();

      // Fase Inception abarca Sprint 0 (14 días)
      expect(inceptionPhase?.durationDays).toBe(14);
      expect(inceptionPhase?.startDate).toBe('2026-12-01');

      // Fase Release abarca el último sprint (Sprint 5)
      expect(releasePhase?.endDate).toBe(plan.parameters.endDate);

      // Gobernanza GitHub Flow
      expect(plan.scmGovernance.branchingStrategy).toBe('GITHUB_FLOW');
      expect(plan.scmGovernance.suggestedBranches).toEqual(['main', 'feature/*']);
    });
  });

  // ==========================================================================
  // 5. GENERACIÓN: MODELO 3 — SCRUMBAN (HYBRID_GATES)
  // ==========================================================================
  describe('Modelo 3: Scrumban (HYBRID_GATES)', () => {
    const params: GeneratePlanInputParams = {
      projectCode: 'PRJ-SB-001',
      projectName: 'Plataforma Omnicanal de Soporte',
      templateCode: 'SCRUMBAN',
      startDate: '2026-12-01',
      totalDurationDays: 90,
      estimatedTeamSize: 5,
      wipLimitPerDeveloper: 3,
    };

    it('debe calcular el límite total de WIP y cadencias periódicas de revisión', () => {
      const plan = generatorService.generatePlan(params);

      expect(plan.metadata.planningModel).toBe('HYBRID_GATES');
      expect(plan.scmGovernance.wipLimitTotal).toBe(15); // 5 desarrolladores * 3 WIP = 15

      // Comprobar cadencias generadas en la fase de flujo continuo
      expect(plan.cycles).toBeDefined();
      expect(plan.cycles!.length).toBeGreaterThan(0);
      for (const cadence of plan.cycles!) {
        expect(cadence.cycleCode).toMatch(/^CADENCE-\d{2}$/);
        expect(cadence.associatedPhaseCode).toBe('FASE-SB-FLO');
      }
    });

    it('debe conservar compuertas formales de arquitectura y cierre', () => {
      const plan = generatorService.generatePlan(params);

      const setupGate = plan.milestones.find((m) => m.milestoneCode === 'M-SB-SETUP-GATE');
      const releaseGate = plan.milestones.find((m) => m.milestoneCode === 'M-SB-RELEASE-PASS');

      expect(setupGate?.isFormalGate).toBe(true);
      expect(releaseGate?.isFormalGate).toBe(true);
    });
  });

  // ==========================================================================
  // 6. GENERACIÓN: MODELO 4 — DEVSECOPS (CONTINUOUS_FLOW)
  // ==========================================================================
  describe('Modelo 4: DevSecOps (CONTINUOUS_FLOW)', () => {
    const params: GeneratePlanInputParams = {
      projectCode: 'PRJ-DSO-001',
      projectName: 'Microservicios Financieros Cloud',
      templateCode: 'DEVSECOPS',
      startDate: '2026-12-01',
      totalDurationDays: 100,
    };

    it('debe generar fases simultáneas/concurrentes para entrega continua y gobernanza', () => {
      const plan = generatorService.generatePlan(params);

      expect(plan.metadata.planningModel).toBe('CONTINUOUS_FLOW');
      expect(plan.phases).toHaveLength(3);

      const p1 = plan.phases[0]; // Threat Modeling & Pipeline Base
      const p2 = plan.phases[1]; // Continuous Delivery
      const p3 = plan.phases[2]; // Observability & Governance

      // Fase 1 es secuencial de inicio
      expect(p1.isConcurrent).toBe(false);
      expect(p1.startDate).toBe('2026-12-01');

      // Fases 2 y 3 se ejecutan simultáneamente (concurrentes) hasta el fin del proyecto
      expect(p2.isConcurrent).toBe(true);
      expect(p3.isConcurrent).toBe(true);
      expect(p2.startDate).toBe(p3.startDate);
      expect(p2.endDate).toBe(plan.parameters.endDate);
      expect(p3.endDate).toBe(plan.parameters.endDate);

      // Ambas dependen de que la Fase 1 haya concluido la configuración base del pipeline
      expect(p2.dependencies).toEqual([p1.phaseCode]);
      expect(p3.dependencies).toEqual([p1.phaseCode]);
    });

    it('debe sugerir Trunk-Based con escaneos de seguridad transversales', () => {
      const plan = generatorService.generatePlan(params);

      expect(plan.scmGovernance.branchingStrategy).toBe('TRUNK_BASED');
      expect(plan.scmGovernance.suggestedBranches).toEqual(['main']);

      // Hitos de verificación automática de seguridad
      const qualityGate = plan.milestones.find((m) => m.milestoneCode === 'M-QUALITY-GATE-PASS');
      const secRelease = plan.milestones.find((m) => m.milestoneCode === 'M-SEC-RELEASE-SIGN');

      expect(qualityGate).toBeDefined();
      expect(secRelease?.isFormalGate).toBe(true);
    });
  });

  // ==========================================================================
  // 7. GENERACIÓN: MODELO 5 — SDD (SPEC_CYCLE)
  // ==========================================================================
  describe('Modelo 5: SDD (SPEC_CYCLE)', () => {
    const params: GeneratePlanInputParams = {
      projectCode: 'PRJ-SDD-001',
      projectName: 'Motor Criptográfico de Trazabilidad',
      templateCode: 'SDD',
      startDate: '2026-12-01',
      totalDurationDays: 60,
    };

    it('debe estructurar el ciclo guiado por especificaciones con compuerta formal', () => {
      const plan = generatorService.generatePlan(params);

      expect(plan.metadata.planningModel).toBe('SPEC_CYCLE');
      expect(plan.phases).toHaveLength(3);

      const specPhase = plan.phases.find((p) => p.phaseCode === 'FASE-SDD-SPEC');
      const genPhase = plan.phases.find((p) => p.phaseCode === 'FASE-SDD-GEN');
      const audPhase = plan.phases.find((p) => p.phaseCode === 'FASE-SDD-AUD');

      expect(specPhase).toBeDefined();
      expect(genPhase).toBeDefined();
      expect(audPhase).toBeDefined();

      // Compuerta formal estricta de consistencia en generación
      const formalVerifiedGate = plan.milestones.find((m) => m.milestoneCode === 'M-SPEC-VERIFIED');
      expect(formalVerifiedGate?.isFormalGate).toBe(true);

      expect(plan.scmGovernance.branchingStrategy).toBe('SPEC_BRANCH');
      expect(plan.scmGovernance.suggestedBranches).toContain('spec/*');
    });
  });

  // ==========================================================================
  // 8. DETERMINISMO Y AUDITORÍA CRIPTOGRÁFICA
  // ==========================================================================
  describe('Determinismo e Identificadores Estables', () => {
    it('debe generar exactamente el mismo hash y estructura ante entradas idénticas', () => {
      const input: GeneratePlanInputParams = {
        projectCode: 'PRJ-DET-01',
        templateCode: 'CASCADA',
        startDate: '2026-12-01',
        totalDurationDays: 90,
      };

      const plan1 = generatorService.generatePlan(input);
      const plan2 = generatorService.generatePlan(input);

      expect(plan1.metadata.deterministicHash).toBe(plan2.metadata.deterministicHash);
      expect(plan1.phases.map((p) => p.id)).toEqual(plan2.phases.map((p) => p.id));
      expect(plan1.milestones.map((m) => m.id)).toEqual(plan2.milestones.map((m) => m.id));
      expect(plan1.deliverables.map((d) => d.id)).toEqual(plan2.deliverables.map((d) => d.id));
    });

    it('debe generar hashes distintos ante parámetros diferentes', () => {
      const planA = generatorService.generatePlan({
        projectCode: 'PRJ-DET-01',
        templateCode: 'CASCADA',
        startDate: '2026-12-01',
        totalDurationDays: 90,
      });

      const planB = generatorService.generatePlan({
        projectCode: 'PRJ-DET-01',
        templateCode: 'CASCADA',
        startDate: '2026-12-01',
        totalDurationDays: 120, // Duración distinta
      });

      expect(planA.metadata.deterministicHash).not.toBe(planB.metadata.deterministicHash);
    });

    it('no debe presentar duplicados en identificadores generados', () => {
      const plan = generatorService.generatePlan({
        projectCode: 'PRJ-UNIQUE-01',
        templateCode: 'CASCADA',
        startDate: '2026-12-01',
      });

      const phaseIds = plan.phases.map((p) => p.id);
      expect(new Set(phaseIds).size).toBe(phaseIds.length);

      const milestoneIds = plan.milestones.map((m) => m.id);
      expect(new Set(milestoneIds).size).toBe(milestoneIds.length);

      const deliverableIds = plan.deliverables.map((d) => d.id);
      expect(new Set(deliverableIds).size).toBe(deliverableIds.length);

      const ecsIds = plan.suggestedEcs.map((e) => e.id);
      expect(new Set(ecsIds).size).toBe(ecsIds.length);
    });
  });

  // ==========================================================================
  // 9. CASOS LÍMITE DE CALENDARIO
  // ==========================================================================
  describe('Casos Límite de Calendario', () => {
    it('debe manejar adecuadamente proyectos de duración mínima (1 día)', () => {
      const plan = generatorService.generatePlan({
        projectCode: 'PRJ-ONE-DAY',
        templateCode: 'CASCADA',
        startDate: '2026-12-01',
        totalDurationDays: 5, // 5 fases, 1 día c/u
      });

      expect(plan.parameters.startDate).toBe('2026-12-01');
      expect(plan.parameters.endDate).toBe('2026-12-05');
      expect(plan.summary.totalDays).toBe(5);
    });

    it('debe calcular transiciones a través de fin de año bisiesto', () => {
      const plan = generatorService.generatePlan({
        projectCode: 'PRJ-LEAP',
        templateCode: 'CASCADA',
        startDate: '2028-02-25',
        totalDurationDays: 10,
      });

      // Del 2028-02-25 al 2028-03-05 (10 días abarcando el 29 de febrero)
      expect(plan.parameters.startDate).toBe('2028-02-25');
      expect(plan.parameters.endDate).toBe('2028-03-05');
    });

    it('debe manejar proyectos extensos de 365 días', () => {
      const plan = generatorService.generatePlan({
        projectCode: 'PRJ-ANNUAL',
        templateCode: 'CASCADA',
        startDate: '2026-01-01',
        totalDurationDays: 365,
      });

      expect(plan.parameters.startDate).toBe('2026-01-01');
      expect(plan.parameters.endDate).toBe('2026-12-31');
      const sumDays = plan.phases.reduce((sum, p) => sum + p.durationDays, 0);
      expect(sumDays).toBe(365);
    });
  });

  // ==========================================================================
  // 10. GENERACIÓN Y PERSISTENCIA DE EVIDENCIAS JSON (ACTIVIDAD 8)
  // ==========================================================================
  describe('Generación de Evidencias JSON (docs/evidence/mvp-h02/h02-b1/)', () => {
    const evidenceDir = path.resolve(__dirname, '../../docs/evidence/mvp-h02/h02-b1');

    it('debe generar y escribir los 5 ejemplos JSON reales en docs/evidence/mvp-h02/h02-b1/', () => {
      if (!fs.existsSync(evidenceDir)) {
        fs.mkdirSync(evidenceDir, { recursive: true });
      }

      const templatesToExport = [
        { code: 'CASCADA', filename: 'waterfall.generated.json', days: 120 },
        { code: 'SCRUM', filename: 'scrum.generated.json', days: 84 },
        { code: 'SCRUMBAN', filename: 'scrumban.generated.json', days: 90 },
        { code: 'DEVSECOPS', filename: 'devsecops.generated.json', days: 100 },
        { code: 'SDD', filename: 'sdd.generated.json', days: 60 },
      ];

      for (const item of templatesToExport) {
        const generated = generatorService.generatePlan({
          projectCode: `PRJ-EVD-${item.code}`,
          projectName: `Proyecto Demostrativo ${item.code}`,
          templateCode: item.code,
          startDate: '2026-12-01',
          totalDurationDays: item.days,
        });

        const targetFilePath = path.join(evidenceDir, item.filename);
        fs.writeFileSync(targetFilePath, JSON.stringify(generated, null, 2), 'utf-8');

        expect(fs.existsSync(targetFilePath)).toBe(true);

        const readBack = JSON.parse(fs.readFileSync(targetFilePath, 'utf-8'));
        expect(readBack.metadata.templateCode).toBe(item.code);
        expect(readBack.wbs.length).toBeGreaterThan(0);
        expect(readBack.phases.length).toBeGreaterThan(0);
        expect(readBack.deliverables.length).toBeGreaterThan(0);
        expect(readBack.suggestedEcs.length).toBeGreaterThan(0);
        expect(readBack.metadata.deterministicHash).toMatch(/^[a-f0-9]{64}$/);
      }
    });
  });
});
