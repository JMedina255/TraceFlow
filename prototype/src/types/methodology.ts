/**
 * ============================================================================
 * TRACEFLOW SCM — PROTOTYPE: CONTRATOS DECLARATIVOS DE METODOLOGÍA (MIMCP)
 * Archivo: prototype/src/types/methodology.ts
 * ============================================================================
 */
import type { CanonicalRoleId } from './auth';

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

export type RaciRoleType =
  | 'RESPONSIBLE'
  | 'ACCOUNTABLE'
  | 'CONSULTED'
  | 'INFORMED';

export interface MethodologicalRoleSpec {
  roleIdentifier: string;
  roleName: string;
  description: string;
  isMandatory: boolean;
  suggestedScmProfile: CanonicalRoleId;
  canBeShared: boolean;
  raciDefault: RaciRoleType;
}

export interface DeliverableTemplateSpec {
  deliverableCode: string;
  deliverableName: string;
  description: string;
  candidateEcsType: EcsCandidateType;
  suggestedPath: string;
  isBaselineItem: boolean;
}

export interface MilestoneTemplateSpec {
  milestoneCode: string;
  milestoneName: string;
  description: string;
  isFormalGate: boolean;
  suggestedOffsetPercent: number;
  requiredDeliverableCodes: string[];
}

export interface PhaseTemplateSpec {
  phaseCode: string;
  phaseName: string;
  description: string;
  relativeOrder: number;
  durationPercentage: number;
  milestones: MilestoneTemplateSpec[];
  deliverables: DeliverableTemplateSpec[];
}

export interface SuggestedEcsSpec {
  ecsCode: string;
  name: string;
  type: EcsCandidateType;
  defaultPath: string;
  description: string;
}

export interface TemplateDefaultParameters {
  sprintDurationWeeks?: number;
  totalCyclesEstimated?: number;
  requiresFormalCCB: boolean;
  defaultBranchingStrategy: BranchingStrategy;
  minTeamSize: number;
  maxTeamSize: number;
  wipLimitPerDeveloper?: number;
}

export interface MethodologyTemplateContract {
  id: string;
  code: string;
  name: string;
  version: string;
  category: MethodologyCategory;
  planningModel: PlanningModelType;
  description: string;
  recommendedFor: string[];
  historicalMapping: 'SCRUM' | 'KANBAN' | 'CASCADA' | 'HIBRIDA' | 'UPT_ACADEMICA';
  defaultParameters: TemplateDefaultParameters;
  roles: MethodologicalRoleSpec[];
  phases: PhaseTemplateSpec[];
  suggestedDirectoryStructure: string[];
  suggestedEcs: SuggestedEcsSpec[];
}
