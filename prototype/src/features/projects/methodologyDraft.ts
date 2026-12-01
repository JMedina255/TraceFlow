import type { ProjectRecord } from '../../services/api/apiClient';
import type {
  GeneratedProjectPlan, MethodologyCatalogRecord, MethodologyCategory, MethodologyDraft, MethodologyDraftParameters,
  MethodologyTemplateContract, PlanningModelType, ProjectMethodologySnapshot,
} from '../../types/methodology';

export const categoryLabels: Record<MethodologyCategory, string> = {
  TRADICIONAL: 'Tradicional',
  AGIL: 'Ágil',
  HIBRIDA: 'Híbrida',
  MODERNA: 'Moderna',
  AI_DEVELOPMENT: 'Desarrollo asistido por IA',
};

export const planningLabels: Record<PlanningModelType, string> = {
  SEQUENTIAL_PHASES: 'Fases secuenciales',
  TIMEBOXED_SPRINTS: 'Sprints',
  CONTINUOUS_FLOW: 'Flujo continuo',
  HYBRID_GATES: 'Flujo y puertas de control',
  SPEC_CYCLE: 'Ciclo de especificación',
};

export const parameterLabels = {
  startDate: 'Fecha de inicio',
  estimatedTeamSize: 'Tamaño estimado del equipo',
  totalDurationDays: 'Duración total en días',
  sprintDurationWeeks: 'Semanas por sprint',
  totalCyclesEstimated: 'Número estimado de sprints',
  wipLimitPerDeveloper: 'Límite WIP por desarrollador',
};

export type ParameterKey = keyof MethodologyDraftParameters;
export type ParameterForm = Record<ParameterKey, string>;
export type ParameterErrors = Partial<ParameterForm>;

export function canEditMethodology(
  project: ProjectRecord,
  initialized: boolean,
  actor: { id: string; canCreateProjects?: boolean } | null,
  role: string | null,
) {
  return role === 'PU-09' && actor !== null && (project.manager_id || project.created_by) === actor.id
    && (initialized || actor.canCreateProjects === true);
}

export function normalizeTemplate(record: MethodologyCatalogRecord): MethodologyTemplateContract {
  if ('rolesSpec' in record) {
    const { rolesSpec, phasesSpec, ...template } = record;
    return { ...template, roles: rolesSpec, phases: phasesSpec };
  }
  return record;
}

export function shortTemplateName(template: MethodologyTemplateContract) {
  return template.name.split(' (')[0];
}

export function fieldsForModel(model: PlanningModelType): ParameterKey[] {
  const common: ParameterKey[] = ['startDate', 'estimatedTeamSize'];
  if (model === 'TIMEBOXED_SPRINTS') return [...common, 'sprintDurationWeeks', 'totalCyclesEstimated'];
  if (model === 'HYBRID_GATES') return [...common, 'totalDurationDays', 'wipLimitPerDeveloper'];
  return [...common, 'totalDurationDays'];
}

export function formFromParameters(params: MethodologyDraftParameters): ParameterForm {
  return {
    startDate: params.startDate ?? '',
    estimatedTeamSize: params.estimatedTeamSize?.toString() ?? '',
    totalDurationDays: params.totalDurationDays?.toString() ?? '',
    sprintDurationWeeks: params.sprintDurationWeeks?.toString() ?? '',
    totalCyclesEstimated: params.totalCyclesEstimated?.toString() ?? '',
    wipLimitPerDeveloper: params.wipLimitPerDeveloper?.toString() ?? '',
  };
}

export function defaultForm(template: MethodologyTemplateContract, activeMembers: number, previous?: ParameterForm) {
  const defaults = template.defaultParameters;
  const model = template.planningModel;
  const form = formFromParameters({
    estimatedTeamSize: activeMembers || defaults.minTeamSize,
    totalDurationDays: model === 'TIMEBOXED_SPRINTS' ? undefined : 90,
    sprintDurationWeeks: model === 'TIMEBOXED_SPRINTS' ? defaults.sprintDurationWeeks : undefined,
    totalCyclesEstimated: model === 'TIMEBOXED_SPRINTS' ? defaults.totalCyclesEstimated : undefined,
    wipLimitPerDeveloper: model === 'HYBRID_GATES' ? defaults.wipLimitPerDeveloper : undefined,
  });
  return previous ? { ...form, startDate: previous.startDate, estimatedTeamSize: previous.estimatedTeamSize } : form;
}

function isCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function serializeParameters(form: ParameterForm, model: PlanningModelType) {
  const parameters: MethodologyDraftParameters = {};
  const errors: ParameterErrors = {};
  for (const field of fieldsForModel(model)) {
    if (form[field] === '') continue;
    if (field === 'startDate') {
      if (isCalendarDate(form[field])) parameters.startDate = form[field];
      else errors.startDate = 'Introduce una fecha de calendario válida.';
      continue;
    }
    const value = Number(form[field]);
    if (field === 'sprintDurationWeeks' && (!Number.isInteger(value) || value < 1 || value > 4)) {
      errors[field] = 'Introduce un número entero entre 1 y 4.';
    } else if (!Number.isSafeInteger(value) || value < 1) {
      errors[field] = 'Introduce un número entero mayor que cero.';
    } else {
      parameters[field] = value;
    }
  }
  return { parameters, errors };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

export function restoreMethodologyDraft(
  payload: unknown, templates: MethodologyTemplateContract[], version: number | null,
) {
  if (!isRecord(payload) || payload.schemaVersion !== 1 || (payload.view !== 'parameters' && payload.view !== 'preview')
    || payload.baseSnapshotVersion !== version || !isRecord(payload.parameters)) return null;
  const template = templates.find(item => item.id === payload.templateId && item.version === payload.templateVersion);
  if (!template) return null;

  const form = formFromParameters({});
  for (const field of fieldsForModel(template.planningModel)) {
    const value = payload.parameters[field];
    if (value === undefined) continue;
    if (typeof value !== (field === 'startDate' ? 'string' : 'number')) return null;
    form[field] = String(value);
  }
  const { errors } = serializeParameters(form, template.planningModel);
  return Object.keys(errors).length ? null : { template, form, view: payload.view };
}

export function makeMethodologyDraft(
  template: MethodologyTemplateContract, parameters: MethodologyDraftParameters, version: number | null,
  view: MethodologyDraft['view'] = 'parameters',
): MethodologyDraft {
  return {
    schemaVersion: 1,
    templateId: template.id,
    templateVersion: template.version,
    parameters,
    view,
    baseSnapshotVersion: version,
  };
}

export function formFromSnapshot(snapshot: ProjectMethodologySnapshot): ParameterForm {
  return formFromParameters({ ...snapshot.parameters, estimatedTeamSize: snapshot.parameters.teamSize });
}

export function planFromSnapshot(snapshot: ProjectMethodologySnapshot): Omit<GeneratedProjectPlan, 'metadata'> {
  return {
    parameters: snapshot.parameters, summary: snapshot.planSummary, phases: snapshot.phasesSnapshot,
    cycles: snapshot.cyclesSnapshot ?? undefined, milestones: snapshot.milestonesSnapshot,
    deliverables: snapshot.deliverablesSnapshot, suggestedEcs: snapshot.suggestedEcsSnapshot,
    roles: snapshot.rolesSnapshot, wbs: snapshot.wbsSnapshot, scmGovernance: snapshot.scmGovernanceSnapshot,
  };
}
