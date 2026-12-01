/**
 * ============================================================================
 * TRACEFLOW SCM — MIMCP: TIPOS DE PERSISTENCIA
 * Archivo: backend/src/modules/projects/mimcp/persistence/methodology-persistence.types.ts
 *
 * Entidades y tipos de persistencia relacional para plantillas y snapshots del MIMCP.
 * ============================================================================
 */
import type {
  BaselineRulesSpec,
  HistoricalMethodologyType,
  MethodologicalRoleSpec,
  MethodologyCategory,
  PhaseTemplateSpec,
  PlanningModelType,
  SuggestedEcsSpec,
  TemplateDefaultParameters,
} from '../contracts/methodology-template.contract.js';
import type { GeneratedProjectPlan } from '../contracts/plan-generation.contract.js';

export interface MethodologyTemplateEntity {
  id: string;
  code: string;
  name: string;
  version: string;
  category: MethodologyCategory;
  planningModel: PlanningModelType;
  description: string;
  recommendedFor: string[];
  historicalMapping: HistoricalMethodologyType;
  defaultParameters: TemplateDefaultParameters;
  rolesSpec: MethodologicalRoleSpec[];
  phasesSpec: PhaseTemplateSpec[];
  suggestedDirectoryStructure: string[];
  suggestedEcs: SuggestedEcsSpec[];
  baselineRules: BaselineRulesSpec[];
  contentHash: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProjectMethodologySnapshotEntity {
  id: string;
  projectId: string;
  templateId: string;
  snapshotVersion: number;
  projectCode: string;
  methodologyCode: string;
  planningModel: PlanningModelType;
  parameters: GeneratedProjectPlan['parameters'];
  planSummary: Record<string, unknown>;
  phasesSnapshot: GeneratedProjectPlan['phases'];
  cyclesSnapshot?: GeneratedProjectPlan['cycles'] | null;
  milestonesSnapshot: Record<string, unknown>[];
  deliverablesSnapshot: Record<string, unknown>[];
  suggestedEcsSnapshot: Record<string, unknown>[];
  rolesSnapshot: Record<string, unknown>[];
  wbsSnapshot: GeneratedProjectPlan['wbs'];
  scmGovernanceSnapshot: Record<string, unknown>;
  deterministicHash: string;
  createdBy?: string | null;
  createdAt: Date;
  isCurrent: boolean;
}

export interface SaveProjectPlanSnapshotParams {
  projectId: string;
  plan: GeneratedProjectPlan;
  actorUserId?: string;
  actorRole?: string;
  ipAddress?: string;
  userAgent?: string;
  baseSnapshotVersion?: number | null;
}
