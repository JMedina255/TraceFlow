/**
 * ============================================================================
 * TRACEFLOW SCM — MIMCP: MOTOR DE GENERACIÓN METODOLÓGICA
 * Archivo: backend/src/modules/projects/mimcp/generator/project-plan-generator.service.ts
 *
 * Implementa el servicio puro ProjectPlanGeneratorService que genera automáticamente
 * el plan completo del proyecto (fases, ciclos, fechas, hitos, entregables, RACI,
 * ECS candidatos y estructura WBS) a partir de una plantilla declarativa y parámetros.
 * ============================================================================
 */
import { Inject, Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import * as crypto from 'node:crypto';
import { MethodologyCatalogService } from '../catalog/methodology-catalog.service.js';
import type {
  DeliverableTemplateSpec,
  MethodologicalRoleSpec,
  MethodologyTemplateContract,
  MilestoneTemplateSpec,
} from '../contracts/methodology-template.contract.js';
import type {
  GeneratePlanInputParams,
  GeneratedCycleInstance,
  GeneratedDeliverableInstance,
  GeneratedEcsInstance,
  GeneratedMilestoneInstance,
  GeneratedPhaseInstance,
  GeneratedPlanMetadata,
  GeneratedPlanSummary,
  GeneratedProjectPlan,
  GeneratedScmGovernance,
  RaciAssignment,
  WbsNode,
} from '../contracts/plan-generation.contract.js';

/**
 * Utilidades matemáticas y de manipulación de fechas UTC puras.
 * Evita cualquier desfase por huso horario y garantiza determinismo.
 */
export class UtcDateMath {
  static parseUtcDate(dateStr: string): Date {
    if (!dateStr || typeof dateStr !== 'string') {
      throw new BadRequestException(`Fecha requerida en formato YYYY-MM-DD.`);
    }
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
    if (!match) {
      throw new BadRequestException(
        `Formato de fecha inválido: "${dateStr}". Se requiere formato estricto YYYY-MM-DD.`,
      );
    }
    const y = parseInt(match[1], 10);
    const m = parseInt(match[2], 10) - 1;
    const d = parseInt(match[3], 10);
    const date = new Date(Date.UTC(y, m, d));
    if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m || date.getUTCDate() !== d) {
      throw new BadRequestException(`Fecha de calendario inexistente o inválida: "${dateStr}".`);
    }
    return date;
  }

  static formatUtcDate(date: Date): string {
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  static addDays(dateStr: string, days: number): string {
    const d = this.parseUtcDate(dateStr);
    d.setUTCDate(d.getUTCDate() + days);
    return this.formatUtcDate(d);
  }

  static diffDays(startStr: string, endStr: string): number {
    const start = this.parseUtcDate(startStr);
    const end = this.parseUtcDate(endStr);
    const msDiff = end.getTime() - start.getTime();
    return Math.round(msDiff / (1000 * 60 * 60 * 24));
  }
}

@Injectable()
export class ProjectPlanGeneratorService {
  constructor(@Inject(MethodologyCatalogService) private readonly catalogService: MethodologyCatalogService) {}

  /**
   * Genera de forma determinista y sin efectos secundarios el plan metodológico completo.
   */
  public generatePlan(params: GeneratePlanInputParams): GeneratedProjectPlan {
    this.validateRawParams(params);

    const template = this.resolveTemplate(params);
    this.validateParamBounds(params, template);

    const projectCode = params.projectCode.trim();
    const projectName = params.projectName?.trim() || `Proyecto ${projectCode}`;
    const startDate = params.startDate.trim();

    // Determinar parámetros efectivos combinando defaults de plantilla y entradas
    const teamSize = params.estimatedTeamSize || template.defaultParameters.minTeamSize || 5;
    const sprintWeeks =
      params.sprintDurationWeeks || template.defaultParameters.sprintDurationWeeks || 2;
    const estimatedCycles =
      params.totalCyclesEstimated || template.defaultParameters.totalCyclesEstimated || 6;
    const wipPerDev =
      params.wipLimitPerDeveloper || template.defaultParameters.wipLimitPerDeveloper || 3;

    // Calcular duración total según el modelo de planificación
    const totalDurationDays = this.resolveTotalDurationDays(
      params,
      template,
      sprintWeeks,
      estimatedCycles,
    );
    const endDate = UtcDateMath.addDays(startDate, totalDurationDays - 1);

    // 1. Generar Fases, Ciclos e Hitos según el modelo metodológico
    let phases: GeneratedPhaseInstance[] = [];
    let cycles: GeneratedCycleInstance[] | undefined;

    switch (template.planningModel) {
      case 'SEQUENTIAL_PHASES': // Cascada
        phases = this.generateSequentialPhases(projectCode, startDate, totalDurationDays, template);
        break;

      case 'TIMEBOXED_SPRINTS': { // Scrum
        const scrumResult = this.generateScrumPhasesAndCycles(
          projectCode,
          startDate,
          sprintWeeks,
          estimatedCycles,
          template,
        );
        phases = scrumResult.phases;
        cycles = scrumResult.cycles;
        break;
      }

      case 'HYBRID_GATES': { // Scrumban
        const scrumbanResult = this.generateScrumbanPhasesAndCadences(
          projectCode,
          startDate,
          totalDurationDays,
          template,
        );
        phases = scrumbanResult.phases;
        cycles = scrumbanResult.cadences;
        break;
      }

      case 'CONTINUOUS_FLOW': // DevSecOps
        phases = this.generateDevSecOpsPhases(projectCode, startDate, totalDurationDays, template);
        break;

      case 'SPEC_CYCLE': // SDD
        phases = this.generateSpecDrivenPhases(projectCode, startDate, totalDurationDays, template);
        break;

      default:
        phases = this.generateSequentialPhases(projectCode, startDate, totalDurationDays, template);
        break;
    }

    // 2. Aplanar hitos y entregables de las fases generadas
    const allMilestones: GeneratedMilestoneInstance[] = phases.flatMap((p) => p.milestones);
    const allDeliverables: GeneratedDeliverableInstance[] = phases.flatMap((p) => p.deliverables);

    // 3. Generar instancias de ECS candidatos (deduplicados)
    const suggestedEcs = this.generateEcsInstances(projectCode, template, allDeliverables);

    // 4. Construir la estructura jerárquica WBS (Nivel 1, 2 y 3)
    const wbs = this.buildWbsTree(projectCode, projectName, startDate, endDate, totalDurationDays, phases);

    // 5. Configuración de gobernanza SCM
    const scmGovernance = this.buildScmGovernance(template, teamSize, wipPerDev);

    // 6. Resumen métrico
    const formalGatesCount = allMilestones.filter((m) => m.isFormalGate).length;
    const summary: GeneratedPlanSummary = {
      totalDays: totalDurationDays,
      totalPhases: phases.length,
      totalMilestones: allMilestones.length,
      totalDeliverables: allDeliverables.length,
      totalEcs: suggestedEcs.length,
      totalCycles: cycles ? cycles.length : undefined,
      formalGatesCount,
    };

    // 7. Generar hash determinista (SHA-256)
    const deterministicHash = this.computeDeterministicHash(
      projectCode,
      template,
      startDate,
      endDate,
      totalDurationDays,
      phases,
      allMilestones,
      allDeliverables,
    );

    const metadata: GeneratedPlanMetadata = {
      generatedAt: new Date().toISOString(),
      generatorVersion: '1.0.0',
      deterministicHash,
      projectCode,
      projectName,
      templateId: template.id,
      templateCode: template.code,
      templateVersion: template.version,
      methodologyCategory: template.category,
      planningModel: template.planningModel,
      historicalMapping: template.historicalMapping,
    };

    return {
      metadata,
      parameters: {
        startDate,
        endDate,
        totalDurationDays,
        sprintDurationWeeks: template.planningModel === 'TIMEBOXED_SPRINTS' ? sprintWeeks : undefined,
        totalCyclesEstimated: cycles ? cycles.length : undefined,
        wipLimitPerDeveloper: template.planningModel === 'HYBRID_GATES' ? wipPerDev : undefined,
        teamSize,
        requiresFormalCCB: template.defaultParameters.requiresFormalCCB,
      },
      wbs,
      phases,
      cycles,
      milestones: allMilestones,
      deliverables: allDeliverables,
      suggestedEcs,
      roles: [...template.roles],
      scmGovernance,
      summary,
    };
  }

  // ==========================================================================
  // MODELOS DE PLANIFICACIÓN
  // ==========================================================================

  /**
   * Modelo 1: Cascada (SEQUENTIAL_PHASES)
   * Fases lineales continuas donde la fase N depende estrictamente del fin de la fase N-1.
   */
  private generateSequentialPhases(
    projectCode: string,
    startDate: string,
    totalDurationDays: number,
    template: MethodologyTemplateContract,
  ): GeneratedPhaseInstance[] {
    const rawPhases = [...template.phases].sort((a, b) => a.relativeOrder - b.relativeOrder);
    const result: GeneratedPhaseInstance[] = [];

    // Calcular días asignados por porcentaje asegurando suma exacta
    const dayAllocations = this.allocateDaysByPercentage(
      totalDurationDays,
      rawPhases.map((p) => p.durationPercentage),
    );

    let currentStartDate = startDate;

    for (let i = 0; i < rawPhases.length; i++) {
      const spec = rawPhases[i];
      const durationDays = dayAllocations[i];
      const endDate = UtcDateMath.addDays(currentStartDate, durationDays - 1);
      const dependencies = i > 0 ? [rawPhases[i - 1].phaseCode] : [];

      const phaseId = `${projectCode}-${spec.phaseCode}`;

      // Hitos de la fase
      const milestones = this.instantiateMilestones(
        projectCode,
        spec.phaseCode,
        currentStartDate,
        durationDays,
        spec.milestones,
      );

      // Entregables de la fase
      const deliverables = this.instantiateDeliverables(
        projectCode,
        spec.phaseCode,
        currentStartDate,
        endDate,
        spec.deliverables,
        milestones,
        template.roles,
        template.defaultParameters.requiresFormalCCB,
      );

      result.push({
        id: phaseId,
        phaseCode: spec.phaseCode,
        phaseName: spec.phaseName,
        description: spec.description,
        relativeOrder: spec.relativeOrder,
        startDate: currentStartDate,
        endDate,
        durationDays,
        durationPercentage: spec.durationPercentage,
        isConcurrent: false,
        dependencies,
        milestones,
        deliverables,
      });

      // La siguiente fase arranca el día siguiente
      currentStartDate = UtcDateMath.addDays(endDate, 1);
    }

    return result;
  }

  /**
   * Modelo 2: Scrum (TIMEBOXED_SPRINTS)
   * Estructura iterativa con Sprints de duración regular (ej. 14 días).
   */
  private generateScrumPhasesAndCycles(
    projectCode: string,
    startDate: string,
    sprintWeeks: number,
    totalCycles: number,
    template: MethodologyTemplateContract,
  ): { phases: GeneratedPhaseInstance[]; cycles: GeneratedCycleInstance[] } {
    const sprintDays = sprintWeeks * 7;
    const cycles: GeneratedCycleInstance[] = [];

    // Generar ciclos de Sprint
    let sprintStart = startDate;
    for (let c = 0; c < totalCycles; c++) {
      const sprintEnd = UtcDateMath.addDays(sprintStart, sprintDays - 1);
      const cycleCode = `SPRINT-${String(c).padStart(2, '0')}`;
      const isSprintZero = c === 0;
      const isLastSprint = c === totalCycles - 1;

      let name = `Sprint ${c}: Iteración de Desarrollo`;
      let associatedPhaseCode = 'FASE-DEV-SPR';
      if (isSprintZero) {
        name = 'Sprint 0: Inception y Backlog Inicial';
        associatedPhaseCode = 'FASE-S0-INC';
      } else if (isLastSprint) {
        name = `Sprint ${c}: Hardening, Cierre y Release`;
        associatedPhaseCode = 'FASE-REL-HAR';
      }

      cycles.push({
        id: `${projectCode}-${cycleCode}`,
        cycleCode,
        name,
        cycleNumber: c,
        startDate: sprintStart,
        endDate: sprintEnd,
        durationDays: sprintDays,
        associatedPhaseCode,
        dependencies: c > 0 ? [`SPRINT-${String(c - 1).padStart(2, '0')}`] : [],
      });

      sprintStart = UtcDateMath.addDays(sprintEnd, 1);
    }

    // Distribuir fechas de fases según los ciclos asignados
    const phases: GeneratedPhaseInstance[] = [];
    const rawPhases = [...template.phases].sort((a, b) => a.relativeOrder - b.relativeOrder);

    for (const spec of rawPhases) {
      const matchedCycles = cycles.filter((c) => c.associatedPhaseCode === spec.phaseCode);
      let phaseStart: string;
      let phaseEnd: string;
      let durationDays: number;

      if (matchedCycles.length > 0) {
        phaseStart = matchedCycles[0].startDate;
        phaseEnd = matchedCycles[matchedCycles.length - 1].endDate;
        durationDays = UtcDateMath.diffDays(phaseStart, phaseEnd) + 1;
      } else {
        // Fallback si la plantilla tiene otra configuración de fases
        phaseStart = startDate;
        phaseEnd = UtcDateMath.addDays(startDate, sprintDays - 1);
        durationDays = sprintDays;
      }

      const phaseId = `${projectCode}-${spec.phaseCode}`;
      const dependencies =
        spec.relativeOrder > 1
          ? [rawPhases[spec.relativeOrder - 2].phaseCode]
          : [];

      const milestones = this.instantiateMilestones(
        projectCode,
        spec.phaseCode,
        phaseStart,
        durationDays,
        spec.milestones,
      );

      const deliverables = this.instantiateDeliverables(
        projectCode,
        spec.phaseCode,
        phaseStart,
        phaseEnd,
        spec.deliverables,
        milestones,
        template.roles,
        template.defaultParameters.requiresFormalCCB,
      );

      phases.push({
        id: phaseId,
        phaseCode: spec.phaseCode,
        phaseName: spec.phaseName,
        description: spec.description,
        relativeOrder: spec.relativeOrder,
        startDate: phaseStart,
        endDate: phaseEnd,
        durationDays,
        durationPercentage: spec.durationPercentage,
        isConcurrent: false,
        dependencies,
        milestones,
        deliverables,
      });
    }

    return { phases, cycles };
  }

  /**
   * Modelo 3: Scrumban (HYBRID_GATES)
   * Flujo continuo con cadencias periódicas de revisión y límites WIP.
   */
  private generateScrumbanPhasesAndCadences(
    projectCode: string,
    startDate: string,
    totalDurationDays: number,
    template: MethodologyTemplateContract,
  ): { phases: GeneratedPhaseInstance[]; cadences: GeneratedCycleInstance[] } {
    const rawPhases = [...template.phases].sort((a, b) => a.relativeOrder - b.relativeOrder);
    const dayAllocations = this.allocateDaysByPercentage(
      totalDurationDays,
      rawPhases.map((p) => p.durationPercentage),
    );

    const phases: GeneratedPhaseInstance[] = [];
    let currentStartDate = startDate;

    for (let i = 0; i < rawPhases.length; i++) {
      const spec = rawPhases[i];
      const durationDays = dayAllocations[i];
      const endDate = UtcDateMath.addDays(currentStartDate, durationDays - 1);
      const dependencies = i > 0 ? [rawPhases[i - 1].phaseCode] : [];

      const phaseId = `${projectCode}-${spec.phaseCode}`;

      const milestones = this.instantiateMilestones(
        projectCode,
        spec.phaseCode,
        currentStartDate,
        durationDays,
        spec.milestones,
      );

      const deliverables = this.instantiateDeliverables(
        projectCode,
        spec.phaseCode,
        currentStartDate,
        endDate,
        spec.deliverables,
        milestones,
        template.roles,
        template.defaultParameters.requiresFormalCCB,
      );

      phases.push({
        id: phaseId,
        phaseCode: spec.phaseCode,
        phaseName: spec.phaseName,
        description: spec.description,
        relativeOrder: spec.relativeOrder,
        startDate: currentStartDate,
        endDate,
        durationDays,
        durationPercentage: spec.durationPercentage,
        isConcurrent: false,
        dependencies,
        milestones,
        deliverables,
      });

      currentStartDate = UtcDateMath.addDays(endDate, 1);
    }

    // Generar ciclos de cadencia de revisión (cada 14 días) durante la fase de flujo continuo
    const flowPhase = phases.find((p) => p.phaseCode === 'FASE-SB-FLO') || phases[1] || phases[0];
    const cadences: GeneratedCycleInstance[] = [];
    const cadenceIntervalDays = 14;
    const numCadences = Math.max(1, Math.floor(flowPhase.durationDays / cadenceIntervalDays));

    let cadenceStart = flowPhase.startDate;
    for (let k = 1; k <= numCadences; k++) {
      const cadenceEnd = UtcDateMath.addDays(cadenceStart, cadenceIntervalDays - 1);
      const isPastPhaseEnd = UtcDateMath.diffDays(cadenceEnd, flowPhase.endDate) < 0;
      const actualEnd = isPastPhaseEnd ? flowPhase.endDate : cadenceEnd;

      cadences.push({
        id: `${projectCode}-CADENCE-${String(k).padStart(2, '0')}`,
        cycleCode: `CADENCE-${String(k).padStart(2, '0')}`,
        name: `Cadencia ${k}: Revisión de Flujo y Reposición de Backlog`,
        cycleNumber: k,
        startDate: cadenceStart,
        endDate: actualEnd,
        durationDays: UtcDateMath.diffDays(cadenceStart, actualEnd) + 1,
        associatedPhaseCode: flowPhase.phaseCode,
        dependencies: k > 1 ? [`CADENCE-${String(k - 1).padStart(2, '0')}`] : [],
      });

      if (isPastPhaseEnd) break;
      cadenceStart = UtcDateMath.addDays(actualEnd, 1);
    }

    return { phases, cadences };
  }

  /**
   * Modelo 4: DevSecOps (CONTINUOUS_FLOW)
   * Actividades concurrentes: la Fase 1 es de preparación y pipeline base;
   * las Fases 2 (Entrega Continua) y 3 (Observabilidad y Auditoría) se ejecutan de forma
   * simultánea y concurrente a lo largo de la vida del proyecto.
   */
  private generateDevSecOpsPhases(
    projectCode: string,
    startDate: string,
    totalDurationDays: number,
    template: MethodologyTemplateContract,
  ): GeneratedPhaseInstance[] {
    const rawPhases = [...template.phases].sort((a, b) => a.relativeOrder - b.relativeOrder);
    const result: GeneratedPhaseInstance[] = [];

    // Fase 1: Setup inicial (25% del tiempo total o mínimo 7 días)
    const phase1Spec = rawPhases[0];
    const phase1Days = Math.max(7, Math.round(totalDurationDays * (phase1Spec.durationPercentage / 100)));
    const phase1End = UtcDateMath.addDays(startDate, phase1Days - 1);

    const p1Milestones = this.instantiateMilestones(
      projectCode,
      phase1Spec.phaseCode,
      startDate,
      phase1Days,
      phase1Spec.milestones,
    );
    const p1Deliverables = this.instantiateDeliverables(
      projectCode,
      phase1Spec.phaseCode,
      startDate,
      phase1End,
      phase1Spec.deliverables,
      p1Milestones,
      template.roles,
      template.defaultParameters.requiresFormalCCB,
    );

    result.push({
      id: `${projectCode}-${phase1Spec.phaseCode}`,
      phaseCode: phase1Spec.phaseCode,
      phaseName: phase1Spec.phaseName,
      description: phase1Spec.description,
      relativeOrder: 1,
      startDate,
      endDate: phase1End,
      durationDays: phase1Days,
      durationPercentage: phase1Spec.durationPercentage,
      isConcurrent: false,
      dependencies: [],
      milestones: p1Milestones,
      deliverables: p1Deliverables,
    });

    // Fases 2 y 3 se ejecutan concurrentemente desde el fin de la Fase 1 hasta el fin del proyecto
    const continuousStart = UtcDateMath.addDays(phase1End, 1);
    const continuousEnd = UtcDateMath.addDays(startDate, totalDurationDays - 1);
    const continuousDays = Math.max(1, UtcDateMath.diffDays(continuousStart, continuousEnd) + 1);

    // Fase 2: Entrega Continua Segura
    const phase2Spec = rawPhases[1];
    const p2Milestones = this.instantiateMilestones(
      projectCode,
      phase2Spec.phaseCode,
      continuousStart,
      continuousDays,
      phase2Spec.milestones,
    );
    const p2Deliverables = this.instantiateDeliverables(
      projectCode,
      phase2Spec.phaseCode,
      continuousStart,
      continuousEnd,
      phase2Spec.deliverables,
      p2Milestones,
      template.roles,
      template.defaultParameters.requiresFormalCCB,
    );

    result.push({
      id: `${projectCode}-${phase2Spec.phaseCode}`,
      phaseCode: phase2Spec.phaseCode,
      phaseName: phase2Spec.phaseName,
      description: phase2Spec.description,
      relativeOrder: 2,
      startDate: continuousStart,
      endDate: continuousEnd,
      durationDays: continuousDays,
      durationPercentage: phase2Spec.durationPercentage,
      isConcurrent: true, // Concurrente con Fase 3
      dependencies: [phase1Spec.phaseCode],
      milestones: p2Milestones,
      deliverables: p2Deliverables,
    });

    // Fase 3: Observabilidad, Gobernanza y Cumplimiento
    const phase3Spec = rawPhases[2];
    const p3Milestones = this.instantiateMilestones(
      projectCode,
      phase3Spec.phaseCode,
      continuousStart,
      continuousDays,
      phase3Spec.milestones,
    );
    const p3Deliverables = this.instantiateDeliverables(
      projectCode,
      phase3Spec.phaseCode,
      continuousStart,
      continuousEnd,
      phase3Spec.deliverables,
      p3Milestones,
      template.roles,
      template.defaultParameters.requiresFormalCCB,
    );

    result.push({
      id: `${projectCode}-${phase3Spec.phaseCode}`,
      phaseCode: phase3Spec.phaseCode,
      phaseName: phase3Spec.phaseName,
      description: phase3Spec.description,
      relativeOrder: 3,
      startDate: continuousStart,
      endDate: continuousEnd,
      durationDays: continuousDays,
      durationPercentage: phase3Spec.durationPercentage,
      isConcurrent: true, // Concurrente con Fase 2
      dependencies: [phase1Spec.phaseCode],
      milestones: p3Milestones,
      deliverables: p3Deliverables,
    });

    return result;
  }

  /**
   * Modelo 5: SDD (SPEC_CYCLE)
   * Ciclo guiado por especificaciones con compuerta formal estricta.
   */
  private generateSpecDrivenPhases(
    projectCode: string,
    startDate: string,
    totalDurationDays: number,
    template: MethodologyTemplateContract,
  ): GeneratedPhaseInstance[] {
    // Esencialmente secuencial pero gobernado por compuerta formal estricta (M-FORMAL-PASS)
    return this.generateSequentialPhases(projectCode, startDate, totalDurationDays, template);
  }

  // ==========================================================================
  // INSTANCIACIÓN DE ENTIDADES HIJAS
  // ==========================================================================

  private instantiateMilestones(
    projectCode: string,
    phaseCode: string,
    phaseStartDate: string,
    phaseDurationDays: number,
    milestoneSpecs: MilestoneTemplateSpec[],
  ): GeneratedMilestoneInstance[] {
    return milestoneSpecs.map((spec) => {
      const offsetDays = Math.round(
        Math.max(0, (phaseDurationDays - 1) * (spec.suggestedOffsetPercent / 100)),
      );
      const targetDate = UtcDateMath.addDays(phaseStartDate, offsetDays);

      return {
        id: `${projectCode}-${spec.milestoneCode}`,
        milestoneCode: spec.milestoneCode,
        milestoneName: spec.milestoneName,
        description: spec.description,
        phaseCode,
        targetDate,
        isFormalGate: spec.isFormalGate,
        requiredDeliverables: [...spec.requiredDeliverableCodes],
        dependencies: [],
      };
    });
  }

  private instantiateDeliverables(
    projectCode: string,
    phaseCode: string,
    phaseStartDate: string,
    phaseEndDate: string,
    deliverableSpecs: DeliverableTemplateSpec[],
    milestones: GeneratedMilestoneInstance[],
    templateRoles: MethodologicalRoleSpec[],
    requiresFormalCCB: boolean,
  ): GeneratedDeliverableInstance[] {
    return deliverableSpecs.map((spec) => {
      // Si un hito requiere este entregable, la fecha límite es la del hito; de lo contrario, el fin de fase
      const requiringMilestone = milestones.find((m) =>
        m.requiredDeliverables.includes(spec.deliverableCode),
      );
      const estimatedDueDate = requiringMilestone
        ? requiringMilestone.targetDate
        : phaseEndDate;

      const raci = this.resolveRaciAssignment(
        spec,
        phaseCode,
        templateRoles,
        requiresFormalCCB,
      );

      return {
        id: `${projectCode}-${spec.deliverableCode}`,
        deliverableCode: spec.deliverableCode,
        deliverableName: spec.deliverableName,
        description: spec.description,
        phaseCode,
        candidateEcsType: spec.candidateEcsType,
        suggestedPath: spec.suggestedPath,
        isBaselineItem: spec.isBaselineItem,
        estimatedDueDate,
        responsibleRole: raci.responsible[0] || 'DEVELOPER',
        raci,
      };
    });
  }

  private resolveRaciAssignment(
    deliverable: DeliverableTemplateSpec,
    phaseCode: string,
    roles: MethodologicalRoleSpec[],
    requiresFormalCCB: boolean,
  ): RaciAssignment {
    // 1. Accountable (A)
    const accountableRole =
      roles.find((r) => r.raciDefault === 'ACCOUNTABLE') ||
      roles.find((r) => r.suggestedScmProfile === 'PU-09') ||
      roles[0];

    // 2. Responsible (R)
    let responsibleRoles: MethodologicalRoleSpec[] = [];
    const ecsType = deliverable.candidateEcsType;

    if (ecsType === 'CODIGO_FUENTE' || ecsType === 'SCRIPT_BD' || ecsType === 'CONFIGURACION_INFRA') {
      responsibleRoles = roles.filter(
        (r) => r.suggestedScmProfile === 'PU-06' || r.suggestedScmProfile === 'PU-05',
      );
    } else if (ecsType === 'DISENO' || ecsType === 'CONTRATO_API') {
      responsibleRoles = roles.filter((r) => r.suggestedScmProfile === 'PU-03');
    } else {
      // DOCUMENTO
      if (phaseCode.includes('PRU') || phaseCode.includes('AUD') || phaseCode.includes('SEC')) {
        responsibleRoles = roles.filter((r) => r.suggestedScmProfile === 'PU-07');
      } else if (phaseCode.includes('REQ') || phaseCode.includes('INC') || phaseCode.includes('DEF')) {
        responsibleRoles = roles.filter(
          (r) => r.suggestedScmProfile === 'PU-01' || r.suggestedScmProfile === 'PU-02',
        );
      }
    }

    if (responsibleRoles.length === 0) {
      responsibleRoles = roles.filter((r) => r.raciDefault === 'RESPONSIBLE');
    }
    if (responsibleRoles.length === 0) {
      responsibleRoles = [accountableRole];
    }

    // 3. Consulted (C)
    const consultedRoles = roles
      .filter((r) => r.raciDefault === 'CONSULTED' || r.suggestedScmProfile === 'PU-03')
      .map((r) => r.roleIdentifier);

    // 4. Informed (I)
    const informedRoles = roles
      .filter(
        (r) =>
          r.raciDefault === 'INFORMED' ||
          (requiresFormalCCB && r.suggestedScmProfile === 'PU-04') ||
          r.suggestedScmProfile === 'PU-08',
      )
      .map((r) => r.roleIdentifier);

    return {
      accountable: accountableRole.roleIdentifier,
      responsible: [...new Set(responsibleRoles.map((r) => r.roleIdentifier))],
      consulted: [...new Set(consultedRoles)],
      informed: [...new Set(informedRoles)],
    };
  }

  private generateEcsInstances(
    projectCode: string,
    template: MethodologyTemplateContract,
    deliverables: GeneratedDeliverableInstance[],
  ): GeneratedEcsInstance[] {
    const ecsMap = new Map<string, GeneratedEcsInstance>();

    // ECS sugeridos explícitamente en la plantilla
    for (const item of template.suggestedEcs) {
      const ecsId = `${projectCode}-${item.ecsCode}`;
      ecsMap.set(item.defaultPath, {
        id: ecsId,
        ecsCode: `${projectCode}-${item.ecsCode}`,
        name: item.name,
        type: item.type,
        defaultPath: item.defaultPath,
        description: item.description,
        initialStatus: 'PROPOSED',
      });
    }

    // ECS derivados de entregables de fases que tengan suggestedPath
    for (const deliv of deliverables) {
      if (deliv.suggestedPath && !ecsMap.has(deliv.suggestedPath)) {
        const ecsCode = `${projectCode}-ECS-${deliv.deliverableCode}`;
        ecsMap.set(deliv.suggestedPath, {
          id: ecsCode,
          ecsCode,
          name: deliv.deliverableName,
          type: deliv.candidateEcsType,
          defaultPath: deliv.suggestedPath,
          description: deliv.description,
          originDeliverableCode: deliv.deliverableCode,
          initialStatus: 'PROPOSED',
        });
      }
    }

    return Array.from(ecsMap.values());
  }

  // ==========================================================================
  // ESTRUCTURA WBS
  // ==========================================================================

  private buildWbsTree(
    projectCode: string,
    projectName: string,
    startDate: string,
    endDate: string,
    totalDurationDays: number,
    phases: GeneratedPhaseInstance[],
  ): WbsNode[] {
    const wbs: WbsNode[] = [];

    // Nivel 1: Proyecto
    const rootCode = 'WBS-1';
    wbs.push({
      id: `${projectCode}-${rootCode}`,
      code: rootCode,
      name: `${projectName} (${projectCode})`,
      level: 1,
      type: 'PROJECT',
      startDate,
      endDate,
      durationDays: totalDurationDays,
    });

    // Nivel 2: Fases
    for (let i = 0; i < phases.length; i++) {
      const phase = phases[i];
      const phaseWbsCode = `${rootCode}.${i + 1}`;

      wbs.push({
        id: `${projectCode}-${phaseWbsCode}`,
        code: phaseWbsCode,
        name: phase.phaseName,
        level: 2,
        type: 'PHASE',
        startDate: phase.startDate,
        endDate: phase.endDate,
        durationDays: phase.durationDays,
        parentCode: rootCode,
      });

      // Nivel 3: Entregables dentro de la fase
      for (let j = 0; j < phase.deliverables.length; j++) {
        const deliv = phase.deliverables[j];
        const delivWbsCode = `${phaseWbsCode}.${j + 1}`;
        const delivDuration = Math.max(1, UtcDateMath.diffDays(phase.startDate, deliv.estimatedDueDate) + 1);

        wbs.push({
          id: `${projectCode}-${delivWbsCode}`,
          code: delivWbsCode,
          name: deliv.deliverableName,
          level: 3,
          type: 'DELIVERABLE',
          startDate: phase.startDate,
          endDate: deliv.estimatedDueDate,
          durationDays: delivDuration,
          parentCode: phaseWbsCode,
        });
      }

      // Nivel 3: Hitos dentro de la fase
      for (let k = 0; k < phase.milestones.length; k++) {
        const ms = phase.milestones[k];
        const msWbsCode = `${phaseWbsCode}.M${k + 1}`;

        wbs.push({
          id: `${projectCode}-${msWbsCode}`,
          code: msWbsCode,
          name: `Hito: ${ms.milestoneName}`,
          level: 3,
          type: 'MILESTONE',
          startDate: ms.targetDate,
          endDate: ms.targetDate,
          durationDays: 1,
          parentCode: phaseWbsCode,
          isMilestoneGate: ms.isFormalGate,
        });
      }
    }

    return wbs;
  }

  // ==========================================================================
  // GOBERNANZA SCM Y DETERMINISMO
  // ==========================================================================

  private buildScmGovernance(
    template: MethodologyTemplateContract,
    teamSize: number,
    wipPerDev: number,
  ): GeneratedScmGovernance {
    let suggestedBranches: string[] = ['main'];

    switch (template.defaultParameters.defaultBranchingStrategy) {
      case 'GIT_FLOW':
        suggestedBranches = ['main', 'develop', 'release/*', 'feature/*', 'hotfix/*'];
        break;
      case 'GITHUB_FLOW':
        suggestedBranches = ['main', 'feature/*'];
        break;
      case 'TRUNK_BASED':
        suggestedBranches = ['main'];
        break;
      case 'SPEC_BRANCH':
        suggestedBranches = ['main', 'spec/*'];
        break;
    }

    const wipLimitTotal =
      template.planningModel === 'HYBRID_GATES' ? wipPerDev * teamSize : undefined;

    return {
      branchingStrategy: template.defaultParameters.defaultBranchingStrategy,
      suggestedBranches,
      requiresFormalCCB: template.defaultParameters.requiresFormalCCB,
      baselineRules: [...template.baselineRules],
      suggestedDirectoryStructure: [...template.suggestedDirectoryStructure],
      wipLimitTotal,
    };
  }

  private computeDeterministicHash(
    projectCode: string,
    template: MethodologyTemplateContract,
    startDate: string,
    endDate: string,
    totalDurationDays: number,
    phases: GeneratedPhaseInstance[],
    milestones: GeneratedMilestoneInstance[],
    deliverables: GeneratedDeliverableInstance[],
  ): string {
    const canonicalPayload = JSON.stringify({
      projectCode,
      templateId: template.id,
      templateVersion: template.version,
      planningModel: template.planningModel,
      startDate,
      endDate,
      totalDurationDays,
      phasesCount: phases.length,
      milestonesCount: milestones.length,
      deliverablesCount: deliverables.length,
      phaseCodes: phases.map((p) => p.phaseCode),
      milestoneCodes: milestones.map((m) => m.milestoneCode),
      deliverableCodes: deliverables.map((d) => d.deliverableCode),
    });

    return crypto.createHash('sha256').update(canonicalPayload).digest('hex');
  }

  // ==========================================================================
  // VALIDACIONES Y RESOLUCIÓN
  // ==========================================================================

  private validateRawParams(params: GeneratePlanInputParams): void {
    if (!params) {
      throw new BadRequestException('Los parámetros de generación son obligatorios.');
    }
    if (!params.projectCode || typeof params.projectCode !== 'string' || !params.projectCode.trim()) {
      throw new BadRequestException('El código del proyecto es obligatorio.');
    }
    if (!params.startDate) {
      throw new BadRequestException('La fecha de inicio (startDate) es obligatoria.');
    }
    // Validar fecha estricta
    UtcDateMath.parseUtcDate(params.startDate);
  }

  private resolveTemplate(params: GeneratePlanInputParams): MethodologyTemplateContract {
    let template: MethodologyTemplateContract | undefined;

    if (params.templateId) {
      template = this.catalogService.getTemplateById(params.templateId) ?? undefined;
    } else if (params.templateCode) {
      template = this.catalogService.getTemplateByCode(params.templateCode) ?? undefined;
    }

    if (!template) {
      throw new NotFoundException(
        `No se encontró ninguna plantilla metodológica con identificador "${
          params.templateId || params.templateCode
        }".`,
      );
    }

    return template;
  }

  private validateParamBounds(
    params: GeneratePlanInputParams,
    template: MethodologyTemplateContract,
  ): void {
    if (params.totalDurationDays !== undefined) {
      if (
        typeof params.totalDurationDays !== 'number' ||
        params.totalDurationDays <= 0 ||
        !Number.isInteger(params.totalDurationDays)
      ) {
        throw new BadRequestException('La duración total debe ser un número entero mayor a 0 días.');
      }
    }

    if (params.sprintDurationWeeks !== undefined) {
      if (
        typeof params.sprintDurationWeeks !== 'number' ||
        params.sprintDurationWeeks < 1 ||
        params.sprintDurationWeeks > 4 ||
        !Number.isInteger(params.sprintDurationWeeks)
      ) {
        throw new BadRequestException(
          'La duración del sprint debe ser un número entero entre 1 y 4 semanas.',
        );
      }
    }

    if (params.totalCyclesEstimated !== undefined) {
      if (
        typeof params.totalCyclesEstimated !== 'number' ||
        params.totalCyclesEstimated <= 0 ||
        !Number.isInteger(params.totalCyclesEstimated)
      ) {
        throw new BadRequestException(
          'El número total de ciclos estimados debe ser un número entero mayor a 0.',
        );
      }
    }

    if (params.estimatedTeamSize !== undefined) {
      if (
        typeof params.estimatedTeamSize !== 'number' ||
        params.estimatedTeamSize <= 0 ||
        !Number.isInteger(params.estimatedTeamSize)
      ) {
        throw new BadRequestException('El tamaño del equipo debe ser un número entero mayor a 0.');
      }
    }

    if (params.wipLimitPerDeveloper !== undefined) {
      if (
        typeof params.wipLimitPerDeveloper !== 'number' ||
        params.wipLimitPerDeveloper <= 0 ||
        !Number.isInteger(params.wipLimitPerDeveloper)
      ) {
        throw new BadRequestException(
          'El límite WIP por desarrollador debe ser un número entero mayor a 0.',
        );
      }
    }
  }

  private resolveTotalDurationDays(
    params: GeneratePlanInputParams,
    template: MethodologyTemplateContract,
    sprintWeeks: number,
    estimatedCycles: number,
  ): number {
    if (params.totalDurationDays) {
      return params.totalDurationDays;
    }

    if (template.planningModel === 'TIMEBOXED_SPRINTS') {
      return sprintWeeks * 7 * estimatedCycles;
    }

    // Default general para modelos lineales, híbridos o continuos: 90 días
    return 90;
  }

  private allocateDaysByPercentage(totalDays: number, percentages: number[]): number[] {
    const allocations: number[] = [];
    let allocatedSum = 0;

    for (let i = 0; i < percentages.length; i++) {
      if (i === percentages.length - 1) {
        // La última fase absorbe la diferencia exacta para garantizar suma idéntica
        allocations.push(Math.max(1, totalDays - allocatedSum));
      } else {
        const days = Math.max(1, Math.round(totalDays * (percentages[i] / 100)));
        allocations.push(days);
        allocatedSum += days;
      }
    }

    return allocations;
  }
}
