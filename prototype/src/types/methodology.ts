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

export interface BaselineRulesSpec {
  baselineAtMilestone: boolean;
  autoTagPattern?: string;
  strictLocking: boolean;
  requiresQaPassForRelease: boolean;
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
  baselineRules: BaselineRulesSpec[];
  isActive?: boolean;
}

export type MethodologyCatalogRecord = MethodologyTemplateContract |
  (Omit<MethodologyTemplateContract, 'roles' | 'phases'> & {
    rolesSpec: MethodologicalRoleSpec[];
    phasesSpec: PhaseTemplateSpec[];
  });

export interface MethodologyDraftParameters {
  startDate?: string;
  estimatedTeamSize?: number;
  totalDurationDays?: number;
  sprintDurationWeeks?: number;
  totalCyclesEstimated?: number;
  wipLimitPerDeveloper?: number;
}

export interface MethodologyDraft {
  schemaVersion: 1;
  templateId: string;
  templateVersion: string;
  parameters: MethodologyDraftParameters;
  view: 'parameters' | 'preview';
  baseSnapshotVersion: number | null;
}

export interface GeneratePlanInputParams {
  projectCode: string;
  projectName?: string;
  templateId?: string;
  templateCode?: string;
  startDate: string;
  totalDurationDays?: number;
  sprintDurationWeeks?: number;
  totalCyclesEstimated?: number;
  wipLimitPerDeveloper?: number;
  estimatedTeamSize?: number;
  customParameters?: Record<string, unknown>;
}

export interface WbsNode {
  id: string;
  code: string;
  name: string;
  level: number;
  type: 'PROJECT' | 'PHASE' | 'CYCLE' | 'DELIVERABLE' | 'MILESTONE';
  startDate: string;
  endDate: string;
  durationDays: number;
  parentCode?: string;
  isMilestoneGate?: boolean;
}

export interface GeneratedMilestoneInstance {
  id: string;
  milestoneCode: string;
  milestoneName: string;
  description: string;
  phaseCode: string;
  targetDate: string;
  isFormalGate: boolean;
  requiredDeliverables: string[];
  dependencies: string[];
}

export interface RaciAssignment {
  accountable: string;
  responsible: string[];
  consulted: string[];
  informed: string[];
}

export interface GeneratedDeliverableInstance {
  id: string;
  deliverableCode: string;
  deliverableName: string;
  description: string;
  phaseCode: string;
  candidateEcsType: EcsCandidateType;
  suggestedPath: string;
  isBaselineItem: boolean;
  estimatedDueDate: string;
  responsibleRole: string;
  raci: RaciAssignment;
}

export interface GeneratedPhaseInstance {
  id: string;
  phaseCode: string;
  phaseName: string;
  description: string;
  relativeOrder: number;
  startDate: string;
  endDate: string;
  durationDays: number;
  durationPercentage: number;
  isConcurrent: boolean;
  dependencies: string[];
  milestones: GeneratedMilestoneInstance[];
  deliverables: GeneratedDeliverableInstance[];
}

export interface GeneratedCycleInstance {
  id: string;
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

export interface GeneratedEcsInstance {
  id: string;
  ecsCode: string;
  name: string;
  type: EcsCandidateType;
  defaultPath: string;
  description: string;
  originDeliverableCode?: string;
  initialStatus: 'PROPOSED';
}

export interface GeneratedProjectPlan {
  metadata: {
    generatedAt: string;
    generatorVersion: string;
    deterministicHash: string;
    projectCode: string;
    projectName?: string;
    templateId: string;
    templateCode: string;
    templateVersion: string;
    methodologyCategory: MethodologyCategory;
    planningModel: PlanningModelType;
    historicalMapping: string;
  };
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
  scmGovernance: {
    branchingStrategy: BranchingStrategy;
    suggestedBranches: string[];
    requiresFormalCCB: boolean;
    baselineRules: BaselineRulesSpec[];
    suggestedDirectoryStructure: string[];
    wipLimitTotal?: number;
  };
  summary: {
    totalDays: number;
    totalPhases: number;
    totalMilestones: number;
    totalDeliverables: number;
    totalEcs: number;
    totalCycles?: number;
    formalGatesCount: number;
  };
}

export interface MethodologyPreviewInput extends MethodologyDraftParameters {
  templateId: string;
  startDate: string;
}

export interface ProjectMethodologySnapshot {
  id: string;
  projectId: string;
  projectCode: string;
  templateId: string;
  methodologyCode: string;
  snapshotVersion: number;
  deterministicHash: string;
  parameters: GeneratedProjectPlan['parameters'];
  planSummary: GeneratedProjectPlan['summary'];
  phasesSnapshot: GeneratedPhaseInstance[];
  cyclesSnapshot?: GeneratedCycleInstance[] | null;
  milestonesSnapshot: GeneratedMilestoneInstance[];
  deliverablesSnapshot: GeneratedDeliverableInstance[];
  suggestedEcsSnapshot: GeneratedEcsInstance[];
  rolesSnapshot: MethodologicalRoleSpec[];
  wbsSnapshot: WbsNode[];
  scmGovernanceSnapshot: GeneratedProjectPlan['scmGovernance'];
}

export interface PlanningRevision {
  id: string;
  snapshotId: string;
  baseVersion: number;
  version: number | null;
  activities: import('../../../backend/src/modules/projects/planning/shared/schedule.ts').PlacedActivity[];
  contentHash: string;
  actorId: string;
  updatedAt: string;
}

export interface PlanningState {
  snapshotId: string;
  draft: PlanningRevision | null;
  confirmed: PlanningRevision | null;
}

export interface SavePlanningDraft {
  snapshotId: string;
  baseVersion: number;
  expectedRevision: string | null;
  activities: import('../../../backend/src/modules/projects/planning/shared/schedule.ts').ProposedActivity[];
}

