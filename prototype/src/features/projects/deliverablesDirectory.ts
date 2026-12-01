import type {
  DeliverableDirectoryItem,
  DeliverableDirectoryOrigin,
  DeliverableRequirementTier,
} from '../../types/deliverablesDirectory';

export interface DeliverableFilterState {
  search: string;
  phaseCode: string;
  origin: 'ALL' | DeliverableDirectoryOrigin;
  requirement: 'ALL' | 'MANDATORY' | 'OPTIONAL' | 'OFFICIAL_ONLY';
  ecsType: string;
  health: 'ALL' | 'INCONSISTENT' | 'PENDING' | 'COMPLETE';
}

export const DEFAULT_DELIVERABLE_FILTERS: DeliverableFilterState = {
  search: '',
  phaseCode: '',
  origin: 'ALL',
  requirement: 'ALL',
  ecsType: '',
  health: 'ALL',
};

export const ORIGIN_LABELS: Record<DeliverableDirectoryOrigin, string> = {
  SNAPSHOT_PROPOSAL: 'Propuesta MIMCP',
  OFFICIAL_MATCHED: 'Propuesta + Registro oficial',
  OFFICIAL_ONLY: 'Registro oficial externo',
  CUSTOM: 'Propuesta manual',
};

export const REQUIREMENT_LABELS: Record<DeliverableRequirementTier, string> = {
  MANDATORY_GATE: 'Obligatorio · Compuerta formal',
  MANDATORY_BASELINE: 'Obligatorio · Línea base',
  OPTIONAL: 'Opcional',
  UNCLASSIFIED_OFFICIAL: 'Oficial sin plantilla',
};

export const ECS_TYPE_LABELS: Record<string, string> = {
  DOCUMENTO: 'Documento técnico',
  CODIGO_FUENTE: 'Código fuente',
  DISENO: 'Diseño y arquitectura',
  CONTRATO_API: 'Contrato API / OpenAPI',
  SCRIPT_BD: 'Script de base de datos',
  CONFIGURACION_INFRA: 'Configuración / CI-CD',
  PRUEBAS: 'Evidencia / Pruebas',
  TECHNICAL_DOCUMENT: 'Documento técnico (BD)',
  SOFTWARE_RELEASE: 'Liberación software (BD)',
  SOURCE_BRANCH: 'Rama de código (BD)',
  TEST_REPORT: 'Reporte de pruebas (BD)',
  DB_MIGRATION: 'Migración BD (BD)',
};

export const OFFICIAL_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pendiente',
  SUBMITTED: 'Enviado',
  ACCEPTED: 'Aceptado',
  REJECTED: 'Rechazado',
};

function normalizeText(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('es').trim();
}

export function ecsTypeLabel(code: string): string {
  return ECS_TYPE_LABELS[code] ?? code;
}

export function raciAssigneesSummary(item: DeliverableDirectoryItem): string[] {
  const names = [
    ...item.raci.accountable.flatMap(slot => slot.assignees.map(a => a.name)),
    ...item.raci.responsible.flatMap(slot => slot.assignees.map(a => a.name)),
    ...item.raci.consulted.flatMap(slot => slot.assignees.map(a => a.name)),
    ...item.raci.informed.flatMap(slot => slot.assignees.map(a => a.name)),
  ];
  return [...new Set(names)];
}

export function filterDeliverables(
  items: DeliverableDirectoryItem[],
  filters: DeliverableFilterState,
): DeliverableDirectoryItem[] {
  const term = normalizeText(filters.search);
  return items.filter(item => {
    if (filters.phaseCode && item.phase.code !== filters.phaseCode) return false;
    if (filters.origin !== 'ALL' && item.origin !== filters.origin) return false;
    if (filters.requirement === 'MANDATORY' && !item.isMandatory) return false;
    if (filters.requirement === 'OPTIONAL' && item.requirement !== 'OPTIONAL') return false;
    if (filters.requirement === 'OFFICIAL_ONLY' && item.origin !== 'OFFICIAL_ONLY') return false;
    if (filters.ecsType && item.ecsType !== filters.ecsType) return false;
    if (filters.health === 'INCONSISTENT' && item.inconsistencies.length === 0) return false;
    if (filters.health === 'PENDING' && item.pendingReferences.length === 0) return false;
    if (filters.health === 'COMPLETE' && (item.inconsistencies.length > 0 || item.pendingReferences.length > 0)) {
      return false;
    }
    if (!term) return true;
    const haystack = [
      item.code,
      item.name,
      item.description,
      item.suggestedPath ?? '',
      item.phase.code ?? '',
      item.phase.name ?? '',
      ecsTypeLabel(item.ecsType),
      ...item.milestones.map(m => `${m.code} ${m.name}`),
      ...item.activities.map(a => `${a.code} ${a.name}`),
      ...raciAssigneesSummary(item),
    ].join(' ');
    return normalizeText(haystack).includes(term);
  });
}
