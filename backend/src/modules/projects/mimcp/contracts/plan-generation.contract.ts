/**
 * ============================================================================
 * TRACEFLOW SCM — MIMCP: CONTRATO DE GENERACIÓN METODOLÓGICA
 * Archivo: backend/src/modules/projects/mimcp/contracts/plan-generation.contract.ts
 *
 * Define las interfaces de entrada, salida, estructura WBS y entidades instanciadas
 * por el Motor de Inicialización Metodológica y Configuración de Proyectos (MIMCP).
 * ============================================================================
 */
import type {
  BaselineRulesSpec,
  BranchingStrategy,
  EcsCandidateType,
  HistoricalMethodologyType,
  MethodologicalRoleSpec,
  MethodologyCategory,
  PlanningModelType,
} from './methodology-template.contract.js';

/**
 * Parámetros de entrada para la generación determinista del plan.
 */
export interface GeneratePlanInputParams {
  projectCode: string;
  projectName?: string;
  templateId?: string;
  templateCode?: string;
  startDate: string; // Formato estricto 'YYYY-MM-DD'
  totalDurationDays?: number; // Duración total deseada en días calendario
  sprintDurationWeeks?: number; // Duración de sprints (1..4 semanas)
  totalCyclesEstimated?: number; // Total de ciclos/sprints estimados
  wipLimitPerDeveloper?: number; // Límite WIP por desarrollador (Scrumban)
  estimatedTeamSize?: number; // Número de integrantes previstos
  customParameters?: Record<string, unknown>;
}

/**
 * Nodo jerárquico de la Estructura de Desglose del Trabajo (WBS).
 */
export interface WbsNode {
  id: string;
  code: string; // ej. 'WBS-1', 'WBS-1.1', 'WBS-1.1.1'
  name: string;
  level: number; // 1: Proyecto, 2: Fase/Ciclo, 3: Entregable/Hito
  type: 'PROJECT' | 'PHASE' | 'CYCLE' | 'DELIVERABLE' | 'MILESTONE';
  startDate: string; // 'YYYY-MM-DD'
  endDate: string; // 'YYYY-MM-DD'
  durationDays: number;
  parentCode?: string;
  isMilestoneGate?: boolean;
}

/**
 * Instancia propuesta de Hito de Control SCM.
 */
export interface GeneratedMilestoneInstance {
  id: string; // ej. 'PRJ-004-M-SRS-APROBADO'
  milestoneCode: string;
  milestoneName: string;
  description: string;
  phaseCode: string;
  targetDate: string; // 'YYYY-MM-DD'
  isFormalGate: boolean;
  requiredDeliverables: string[];
  dependencies: string[];
}

/**
 * Asignación RACI sugerida para un entregable.
 */
export interface RaciAssignment {
  accountable: string; // Identificador del rol con responsabilidad final
  responsible: string[]; // Identificadores de roles ejecutores
  consulted: string[]; // Identificadores de roles consultados
  informed: string[]; // Identificadores de roles informados
}

/**
 * Instancia propuesta de Entregable del Proyecto.
 */
export interface GeneratedDeliverableInstance {
  id: string; // ej. 'PRJ-004-DEL-SRS'
  deliverableCode: string;
  deliverableName: string;
  description: string;
  phaseCode: string;
  candidateEcsType: EcsCandidateType;
  suggestedPath: string;
  isBaselineItem: boolean;
  estimatedDueDate: string; // 'YYYY-MM-DD'
  responsibleRole: string;
  raci: RaciAssignment;
}

/**
 * Instancia propuesta de Fase Metodológica.
 */
export interface GeneratedPhaseInstance {
  id: string; // ej. 'PRJ-004-FASE-REQ'
  phaseCode: string;
  phaseName: string;
  description: string;
  relativeOrder: number;
  startDate: string; // 'YYYY-MM-DD'
  endDate: string; // 'YYYY-MM-DD'
  durationDays: number;
  durationPercentage: number;
  isConcurrent: boolean;
  dependencies: string[]; // phaseCodes dependientes
  milestones: GeneratedMilestoneInstance[];
  deliverables: GeneratedDeliverableInstance[];
}

/**
 * Instancia propuesta de Ciclo o Sprint (para modelos iterativos o continuos).
 */
export interface GeneratedCycleInstance {
  id: string; // ej. 'PRJ-004-SPRINT-01'
  cycleCode: string;
  name: string;
  cycleNumber: number;
  startDate: string;
  endDate: string;
  durationDays: number;
  associatedPhaseCode: string;
  goal?: string;
  dependencies: string[];
}

/**
 * Instancia propuesta de Elemento de Configuración de Software (ECS).
 */
export interface GeneratedEcsInstance {
  id: string; // ej. 'PRJ-004-ECS-SRS-DOC'
  ecsCode: string;
  name: string;
  type: EcsCandidateType;
  defaultPath: string;
  description: string;
  originDeliverableCode?: string;
  initialStatus: 'PROPOSED';
}

/**
 * Reglas y gobernanza SCM sugeridas para el proyecto.
 */
export interface GeneratedScmGovernance {
  branchingStrategy: BranchingStrategy;
  suggestedBranches: string[];
  requiresFormalCCB: boolean;
  baselineRules: BaselineRulesSpec[];
  suggestedDirectoryStructure: string[];
  wipLimitTotal?: number;
}

/**
 * Metadatos inmutables del plan generado para auditoría criptográfica.
 */
export interface GeneratedPlanMetadata {
  generatedAt: string; // ISO 8601 UTC
  generatorVersion: string;
  deterministicHash: string; // SHA-256 de parámetros efectivos y contenido del plan
  projectCode: string;
  projectName?: string;
  templateId: string;
  templateCode: string;
  templateVersion: string;
  methodologyCategory: MethodologyCategory;
  planningModel: PlanningModelType;
  historicalMapping: HistoricalMethodologyType;
}

/**
 * Resumen cuantitativo del plan generado.
 */
export interface GeneratedPlanSummary {
  totalDays: number;
  totalPhases: number;
  totalMilestones: number;
  totalDeliverables: number;
  totalEcs: number;
  totalCycles?: number;
  formalGatesCount: number;
}

/**
 * Plan de Proyecto Metodológico Generado Completo (MIMCP).
 */
export interface GeneratedProjectPlan {
  metadata: GeneratedPlanMetadata;
  parameters: {
    startDate: string;
    endDate: string;
    totalDurationDays: number;
    sprintDurationWeeks?: number;
    totalCyclesEstimated?: number;
    wipLimitPerDeveloper?: number;
    teamSize: number;
    requiresFormalCCB: boolean;
  };
  wbs: WbsNode[];
  phases: GeneratedPhaseInstance[];
  cycles?: GeneratedCycleInstance[];
  milestones: GeneratedMilestoneInstance[];
  deliverables: GeneratedDeliverableInstance[];
  suggestedEcs: GeneratedEcsInstance[];
  roles: MethodologicalRoleSpec[];
  scmGovernance: GeneratedScmGovernance;
  summary: GeneratedPlanSummary;
}
