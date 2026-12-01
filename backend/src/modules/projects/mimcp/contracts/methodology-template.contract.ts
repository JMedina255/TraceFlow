/**
 * ============================================================================
 * TRACEFLOW SCM — MIMCP: CONTRATO DECLARATIVO DE PLANTILLA METODOLÓGICA
 * Archivo: backend/src/modules/projects/mimcp/contracts/methodology-template.contract.ts
 *
 * Define el contrato estricto, inmutable y desacoplado para todas las plantillas
 * metodológicas del Motor de Inicialización Metodológica y Configuración de Proyectos.
 * ============================================================================
 */

export type MethodologyCategory =
  | 'TRADICIONAL'
  | 'AGIL'
  | 'HIBRIDA'
  | 'MODERNA'
  | 'AI_DEVELOPMENT';

export type PlanningModelType =
  | 'SEQUENTIAL_PHASES'
  | 'TIMEBOXED_SPRINTS'
  | 'CONTINUOUS_FLOW'
  | 'HYBRID_GATES'
  | 'SPEC_CYCLE';

export type BranchingStrategy =
  | 'GIT_FLOW'
  | 'GITHUB_FLOW'
  | 'TRUNK_BASED'
  | 'SPEC_BRANCH';

export type EcsCandidateType =
  | 'DOCUMENTO'
  | 'CODIGO_FUENTE'
  | 'SCRIPT_BD'
  | 'DISENO'
  | 'CONTRATO_API'
  | 'CONFIGURACION_INFRA';

export type CanonicalRoleRef =
  | 'PU-01'
  | 'PU-02'
  | 'PU-03'
  | 'PU-04'
  | 'PU-05'
  | 'PU-06'
  | 'PU-07'
  | 'PU-08'
  | 'PU-09';

export type RaciRoleType =
  | 'RESPONSIBLE'
  | 'ACCOUNTABLE'
  | 'CONSULTED'
  | 'INFORMED';

export type HistoricalMethodologyType =
  | 'SCRUM'
  | 'KANBAN'
  | 'CASCADA'
  | 'HIBRIDA'
  | 'UPT_ACADEMICA';

/**
 * Especificación de Rol Metodológico Operativo dentro de la Plantilla.
 * No altera los perfiles canónicos SCM de la cuenta ni escala privilegios.
 */
export interface MethodologicalRoleSpec {
  roleIdentifier: string;
  roleName: string;
  description: string;
  isMandatory: boolean;
  suggestedScmProfile: CanonicalRoleRef;
  canBeShared: boolean;
  raciDefault: RaciRoleType;
}

/**
 * Especificación de Entregable Asociado a una Fase.
 */
export interface DeliverableTemplateSpec {
  deliverableCode: string;
  deliverableName: string;
  description: string;
  candidateEcsType: EcsCandidateType;
  suggestedPath: string;
  isBaselineItem: boolean;
}

/**
 * Especificación de Hito Formal de Control o Puerta SCM.
 */
export interface MilestoneTemplateSpec {
  milestoneCode: string;
  milestoneName: string;
  description: string;
  isFormalGate: boolean;
  suggestedOffsetPercent: number; // 0 - 100% de la duración de la fase
  requiredDeliverableCodes: string[];
}

/**
 * Especificación de Fase o Ciclo Metodológico.
 */
export interface PhaseTemplateSpec {
  phaseCode: string;
  phaseName: string;
  description: string;
  relativeOrder: number;
  durationPercentage: number; // Porcentaje relativo del tiempo total (suma = 100)
  milestones: MilestoneTemplateSpec[];
  deliverables: DeliverableTemplateSpec[];
}

/**
 * Elemento de Configuración de Software (ECS) sugerido por defecto.
 */
export interface SuggestedEcsSpec {
  ecsCode: string;
  name: string;
  type: EcsCandidateType;
  defaultPath: string;
  description: string;
}

/**
 * Parámetros predeterminados de configuración de la plantilla.
 */
export interface TemplateDefaultParameters {
  sprintDurationWeeks?: number;
  totalCyclesEstimated?: number;
  requiresFormalCCB: boolean;
  defaultBranchingStrategy: BranchingStrategy;
  minTeamSize: number;
  maxTeamSize: number;
  wipLimitPerDeveloper?: number;
}

/**
 * Reglas de gobernanza y líneas base asociadas.
 */
export interface BaselineRulesSpec {
  baselineAtMilestone: boolean;
  autoTagPattern?: string;
  strictLocking: boolean;
  requiresQaPassForRelease: boolean;
}

/**
 * Contrato Principal Declarativo de Plantilla Metodológica (MIMCP).
 */
export interface MethodologyTemplateContract {
  id: string; // Identificador unívoco inmutable (ej. 'tpl-waterfall-v1')
  code: string; // Clave nemotécnica (ej. 'CASCADA')
  name: string; // Nombre representativo completo
  version: string; // Versión semántica (ej. '1.0.0')
  category: MethodologyCategory;
  planningModel: PlanningModelType;
  description: string;
  recommendedFor: string[];
  historicalMapping: HistoricalMethodologyType;
  defaultParameters: TemplateDefaultParameters;
  roles: MethodologicalRoleSpec[];
  phases: PhaseTemplateSpec[];
  suggestedDirectoryStructure: string[];
  suggestedEcs: SuggestedEcsSpec[];
  baselineRules: BaselineRulesSpec[];
}
