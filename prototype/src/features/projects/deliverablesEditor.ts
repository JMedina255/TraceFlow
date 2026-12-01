import type {
  DeliverableConfigItem,
  DeliverableDirectoryItem,
  DeliverableDirectoryOrigin,
  DeliverableRequirementTier,
  DeliverablesDirectoryData,
  DeliverablesRevision,
  SaveDeliverablesDraftInput,
} from '../../types/deliverablesDirectory';

export type EcsLinkMode = 'NONE' | 'SUGGESTED' | 'OFFICIAL' | 'NEW_CANDIDATE';

export interface DeliverableWorkingDraft {
  key: string;
  code: string;
  name: string;
  description: string;
  origin: DeliverableDirectoryOrigin | 'CUSTOM';
  requirement: DeliverableRequirementTier;
  isMandatory: boolean;
  lockedGate: boolean;
  ecsType: string;
  phaseCode: string;
  dueDate: string;
  suggestedPath: string;
  milestoneCodes: string[];
  activityCodes: string[];
  accountableUserId: string;
  responsibleUserId: string;
  ecsMode: EcsLinkMode;
  ecsCode: string;
  ecsName: string;
  ecsItemType: string;
  ecsPath: string;
  officialEcsId: string | null;
  officialDeliverableId: string | null;
}

export interface DeliverableEditorDiagnostic {
  id: string;
  severity: 'error' | 'warning';
  category: 'duplicity' | 'ecs' | 'gate' | 'schedule' | 'raci' | 'methodology';
  deliverableKey?: string;
  message: string;
}

export interface DeliverableDraftValidation {
  diagnostics: DeliverableEditorDiagnostic[];
  errors: DeliverableEditorDiagnostic[];
  warnings: DeliverableEditorDiagnostic[];
  linkedEcsCount: number;
  mandatoryCount: number;
  optionalCount: number;
  customCount: number;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const COMPATIBLE_ECS_MAP: Record<string, string[]> = {
  DOCUMENTO: ['DOCUMENTO', 'DOCUMENTO_TECNICO', 'DOCUMENT'],
  DISENO: ['DISENO', 'DOCUMENTO', 'DOCUMENTO_TECNICO', 'DOCUMENT'],
  CONTRATO_API: ['CONTRATO_API', 'CODIGO_FUENTE', 'DOCUMENTO_TECNICO', 'SOURCE_CODE', 'DOCUMENT'],
  CODIGO_FUENTE: ['CODIGO_FUENTE', 'SOURCE_CODE', 'SOFTWARE_RELEASE', 'SOURCE_BRANCH'],
  SCRIPT_BD: ['SCRIPT_BD', 'ESQUEMA_BD', 'DB_SCHEMA', 'DB_MIGRATION', 'CODIGO_FUENTE'],
  CONFIGURACION_INFRA: ['CONFIGURACION_INFRA', 'SCRIPT_DESPLIEGUE', 'BUILD_SCRIPT', 'CODIGO_FUENTE'],
  PRUEBAS: ['PRUEBAS', 'DOCUMENTO', 'DOCUMENTO_TECNICO', 'TEST_REPORT', 'CODIGO_FUENTE'],
  TECHNICAL_DOCUMENT: ['DOCUMENTO', 'DOCUMENTO_TECNICO', 'DOCUMENT', 'TECHNICAL_DOCUMENT'],
  SOFTWARE_RELEASE: ['CODIGO_FUENTE', 'SOFTWARE_RELEASE', 'BUILD_SCRIPT', 'SCRIPT_DESPLIEGUE'],
  SOURCE_BRANCH: ['CODIGO_FUENTE', 'SOURCE_CODE', 'SOURCE_BRANCH'],
  TEST_REPORT: ['PRUEBAS', 'DOCUMENTO', 'DOCUMENTO_TECNICO', 'TEST_REPORT'],
  DB_MIGRATION: ['SCRIPT_BD', 'ESQUEMA_BD', 'DB_SCHEMA', 'DB_MIGRATION'],
};

function cleanPath(value: string): string {
  return value.trim().replaceAll('\\', '/');
}

export function isValidRepoPath(path: string): boolean {
  const cleaned = cleanPath(path);
  if (!cleaned || cleaned.startsWith('/') || /\s/.test(cleaned)) return false;
  const normalized = cleaned.replace(/\/+$/, '');
  if (!normalized) return false;
  return !normalized.split('/').some(seg => !seg || seg === '..' || seg === '.');
}

function normalizeCodeToken(value: string): string {
  return value.trim().toUpperCase().replace(/[^A-Z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
}

export function mapDeliverableItemToDraft(
  item: DeliverableDirectoryItem,
  data: DeliverablesDirectoryData,
): DeliverableWorkingDraft {
  const officialEcsList = data.officialEcs ?? [];
  const linkedOfficialEcs = item.officialRecord?.associatedEcsId
    ? officialEcsList.find(e => e.id === item.officialRecord?.associatedEcsId) ?? null
    : null;
  const accountableUserId = item.raci.accountable.flatMap(s => s.assignees).find(a => a.active)?.userId
    ?? item.raci.accountable.flatMap(s => s.assignees)[0]?.userId
    ?? '';
  const responsibleUserId = item.raci.responsible.flatMap(s => s.assignees).find(a => a.active)?.userId
    ?? item.raci.responsible.flatMap(s => s.assignees)[0]?.userId
    ?? '';
  const lockedGate = item.milestones.some(ms => ms.isFormalGate);

  return {
    key: item.key,
    code: item.code,
    name: item.name,
    description: item.description,
    origin: item.origin,
    requirement: item.requirement,
    isMandatory: item.isMandatory,
    lockedGate,
    ecsType: item.ecsType,
    phaseCode: item.phase.code ?? '',
    dueDate: item.dueDate ?? '',
    suggestedPath: item.suggestedPath ?? '',
    milestoneCodes: item.milestones.map(m => m.code),
    activityCodes: item.activities.map(a => a.code),
    accountableUserId,
    responsibleUserId,
    ecsMode: linkedOfficialEcs ? 'OFFICIAL' : 'NONE',
    ecsCode: linkedOfficialEcs?.code ?? '',
    ecsName: linkedOfficialEcs?.name ?? '',
    ecsItemType: linkedOfficialEcs?.itemType ?? item.ecsType,
    ecsPath: linkedOfficialEcs?.filePath ?? item.suggestedPath ?? '',
    officialEcsId: linkedOfficialEcs?.id ?? null,
    officialDeliverableId: item.officialRecord?.id ?? null,
  };
}

export function createInitialDeliverablesDraft(data: DeliverablesDirectoryData): DeliverableWorkingDraft[] {
  return data.items.map(item => mapDeliverableItemToDraft(item, data));
}

export function hydrateDeliverablesFromRevision(
  data: DeliverablesDirectoryData,
  revision: DeliverablesRevision | null | undefined,
): DeliverableWorkingDraft[] {
  if (!revision || !revision.config?.items?.length) {
    return createInitialDeliverablesDraft(data);
  }
  const byCode = new Map(data.items.map(i => [i.code.toUpperCase(), i]));
  const milestonesByCode = new Map((data.milestonesCatalog ?? []).map(m => [m.code, m]));

  return revision.config.items.map(item => {
    const baseItem = byCode.get(item.code.toUpperCase());
    const lockedGate = (baseItem?.milestones.some(ms => ms.isFormalGate) ?? false)
      || item.milestoneCodes.some(mc => milestonesByCode.get(mc)?.isFormalGate);
    return {
      key: baseItem?.key ?? item.key,
      code: item.code,
      name: item.name,
      description: item.description,
      origin: item.origin,
      requirement: item.requirement,
      isMandatory: item.isMandatory,
      lockedGate,
      ecsType: item.ecsType,
      phaseCode: item.phaseCode,
      dueDate: item.dueDate,
      suggestedPath: item.suggestedPath,
      milestoneCodes: [...item.milestoneCodes],
      activityCodes: [...item.activityCodes],
      accountableUserId: item.accountableUserId,
      responsibleUserId: item.responsibleUserId,
      ecsMode: item.ecsMode,
      ecsCode: item.ecsCode,
      ecsName: item.ecsName,
      ecsItemType: item.ecsItemType,
      ecsPath: item.ecsPath,
      officialEcsId: item.officialEcsId,
      officialDeliverableId: item.officialDeliverableId,
    };
  });
}

export function serializeDeliverablesDraftPayload(
  data: DeliverablesDirectoryData,
  drafts: DeliverableWorkingDraft[],
): SaveDeliverablesDraftInput {
  const configState = data.deliverablesConfig;
  const items: DeliverableConfigItem[] = drafts.map(d => ({
    key: d.key,
    code: normalizeCodeToken(d.code) || d.code.trim().toUpperCase(),
    name: d.name.trim(),
    description: d.description.trim(),
    origin: d.origin,
    requirement: d.requirement,
    isMandatory: d.isMandatory,
    ecsType: d.ecsType,
    phaseCode: d.phaseCode,
    dueDate: d.dueDate.trim(),
    suggestedPath: cleanPath(d.suggestedPath),
    milestoneCodes: [...new Set(d.milestoneCodes)].sort(),
    activityCodes: [...new Set(d.activityCodes)].sort(),
    accountableUserId: d.accountableUserId,
    responsibleUserId: d.responsibleUserId,
    ecsMode: d.ecsMode,
    ecsCode: d.ecsMode === 'NONE' ? '' : (normalizeCodeToken(d.ecsCode) || d.ecsCode.trim().toUpperCase()),
    ecsName: d.ecsMode === 'NONE' ? '' : d.ecsName.trim(),
    ecsItemType: d.ecsItemType || d.ecsType,
    ecsPath: cleanPath(d.ecsPath),
    officialEcsId: d.ecsMode === 'OFFICIAL' ? d.officialEcsId : null,
    officialDeliverableId: d.officialDeliverableId,
  }));
  return {
    snapshotId: configState?.snapshotId ?? data.sources.methodology.snapshotId ?? null,
    planningRevisionId: configState?.planningRevisionId ?? data.sources.planning.revisionId ?? null,
    teamRevisionId: configState?.teamRevisionId ?? data.sources.team.revisionId ?? null,
    baseVersion: configState?.confirmed?.version ?? 0,
    expectedRevision: configState?.draft?.id ?? null,
    items,
  };
}

export function createCustomDeliverableDraft(
  data: DeliverablesDirectoryData,
  sequence: number,
): DeliverableWorkingDraft {
  const code = `DEL-CUSTOM-${String(sequence).padStart(2, '0')}`;
  const firstPhase = data.phases[0];
  return {
    key: `CUSTOM:${code}:${Date.now()}:${sequence}`,
    code,
    name: `Entregable personalizado ${sequence}`,
    description: '',
    origin: 'CUSTOM',
    requirement: 'OPTIONAL',
    isMandatory: false,
    lockedGate: false,
    ecsType: 'DOCUMENTO',
    phaseCode: firstPhase?.code ?? '',
    dueDate: firstPhase?.endDate ?? data.sources.methodology.endDate ?? '',
    suggestedPath: `docs/${code.toLowerCase()}.md`,
    milestoneCodes: [],
    activityCodes: [],
    accountableUserId: '',
    responsibleUserId: '',
    ecsMode: 'NONE',
    ecsCode: '',
    ecsName: '',
    ecsItemType: 'DOCUMENTO',
    ecsPath: `docs/${code.toLowerCase()}.md`,
    officialEcsId: null,
    officialDeliverableId: null,
  };
}

/**
 * Propone en memoria la vinculación ECS para un entregable reutilizando el catálogo oficial
 * existente, las sugerencias del snapshot MIMCP o un candidato ECS determinista.
 */
export function suggestEcsForDeliverable(
  draft: DeliverableWorkingDraft,
  data: DeliverablesDirectoryData,
): DeliverableWorkingDraft {
  const officialEcs = data.officialEcs ?? [];
  const suggestedEcs = data.suggestedEcs ?? [];

  if (draft.officialEcsId) {
    const off = officialEcs.find(e => e.id === draft.officialEcsId);
    if (off) {
      return {
        ...draft,
        ecsMode: 'OFFICIAL',
        ecsCode: off.code,
        ecsName: off.name,
        ecsItemType: off.itemType,
        ecsPath: off.filePath,
      };
    }
  }

  const byOrigin = suggestedEcs.find(s => s.originDeliverableCode === draft.code);
  const pathHint = cleanPath(draft.suggestedPath).toLowerCase();
  const byPath = !byOrigin && pathHint
    ? suggestedEcs.find(s => cleanPath(s.defaultPath).toLowerCase() === pathHint)
    : undefined;
  const byType = !byOrigin && !byPath
    ? suggestedEcs.find(s => (COMPATIBLE_ECS_MAP[draft.ecsType] ?? [draft.ecsType]).includes(s.type))
    : undefined;
  const matched = byOrigin ?? byPath ?? byType;

  if (matched) {
    const pathToUse = cleanPath(draft.suggestedPath) || cleanPath(matched.defaultPath);
    return {
      ...draft,
      ecsMode: 'SUGGESTED',
      ecsCode: matched.ecsCode,
      ecsName: matched.name,
      ecsItemType: matched.type,
      ecsPath: pathToUse || matched.defaultPath,
      officialEcsId: null,
    };
  }

  const cleanCode = normalizeCodeToken(draft.code).replace(/^DEL-/, '') || 'ITEM';
  const fallbackPath = cleanPath(draft.suggestedPath) || `docs/${cleanCode.toLowerCase()}.md`;
  return {
    ...draft,
    ecsMode: 'NEW_CANDIDATE',
    ecsCode: `ECS-${cleanCode}`,
    ecsName: draft.name.trim() || `ECS ${cleanCode}`,
    ecsItemType: draft.ecsType || 'DOCUMENTO',
    ecsPath: fallbackPath,
    officialEcsId: null,
  };
}

export function applyEcsSuggestionsToAll(
  drafts: DeliverableWorkingDraft[],
  data: DeliverablesDirectoryData,
): DeliverableWorkingDraft[] {
  return drafts.map(draft => (draft.ecsMode === 'NONE' ? suggestEcsForDeliverable(draft, data) : draft));
}

export function hasDeliverablesDraftChanges(
  drafts: DeliverableWorkingDraft[],
  baseline: DeliverableWorkingDraft[],
): boolean {
  const snapshot = (list: DeliverableWorkingDraft[]) => JSON.stringify(list.map(d => ({
    ...d,
    code: d.code.trim().toUpperCase(),
    name: d.name.trim(),
    description: d.description.trim(),
    dueDate: d.dueDate.trim(),
    ecsCode: d.ecsCode.trim().toUpperCase(),
    ecsName: d.ecsName.trim(),
    ecsPath: cleanPath(d.ecsPath),
    milestoneCodes: [...d.milestoneCodes].sort(),
    activityCodes: [...d.activityCodes].sort(),
  })));
  return snapshot(drafts) !== snapshot(baseline);
}

/**
 * Valida duplicidades, integridad de compuertas, fechas, vinculación ECS y reglas RACI/SoD.
 */
export function validateDeliverablesDraft(
  data: DeliverablesDirectoryData,
  drafts: DeliverableWorkingDraft[],
): DeliverableDraftValidation {
  const diagnostics: DeliverableEditorDiagnostic[] = [];
  const phasesByCode = new Map(data.phases.map(p => [p.code, p]));
  const milestonesByCode = new Map((data.milestonesCatalog ?? []).map(m => [m.code, m]));
  const officialEcsById = new Map((data.officialEcs ?? []).map(e => [e.id, e]));
  const participantsById = new Map((data.teamParticipants ?? []).map(p => [p.userId, p]));

  const hasMethodology = data.sources.methodology.status === 'CONFIRMED';
  if (!hasMethodology) {
    diagnostics.push({
      id: 'no-methodology-notice',
      severity: 'warning',
      category: 'methodology',
      message: 'Configuración temporal sin metodología confirmada: las sugerencias de snapshot se habilitarán al confirmar el Paso 3.',
    });
  }

  const seenCodes = new Map<string, string>();
  const ecsByCode = new Map<string, { ecsPath: string; ecsItemType: string; label: string }>();
  const ecsCodeByPath = new Map<string, string>();

  for (const draft of drafts) {
    const code = normalizeCodeToken(draft.code);
    const label = code || draft.name.trim() || 'Entregable';

    if (!code) {
      diagnostics.push({
        id: `empty-code-${draft.key}`, severity: 'error', category: 'duplicity', deliverableKey: draft.key,
        message: `El entregable «${draft.name || 'sin nombre'}» requiere un código identificador.`,
      });
    } else {
      const prev = seenCodes.get(code);
      if (prev) {
        diagnostics.push({
          id: `dup-code-${draft.key}`, severity: 'error', category: 'duplicity', deliverableKey: draft.key,
          message: `Código de entregable duplicado «${code}».`,
        });
      }
      seenCodes.set(code, draft.key);
    }

    if (!draft.name.trim()) {
      diagnostics.push({
        id: `empty-name-${draft.key}`, severity: 'error', category: 'gate', deliverableKey: draft.key,
        message: `${label}: el nombre del entregable es obligatorio.`,
      });
    }

    const linkedFormalGate = draft.milestoneCodes.some(mc => milestonesByCode.get(mc)?.isFormalGate);
    if ((draft.lockedGate || linkedFormalGate) && !draft.isMandatory) {
      diagnostics.push({
        id: `gate-optional-${draft.key}`, severity: 'error', category: 'gate', deliverableKey: draft.key,
        message: `${label}: no puede marcarse como opcional porque respalda una compuerta formal.`,
      });
    }

    if (draft.dueDate) {
      if (!DATE_RE.test(draft.dueDate)) {
        diagnostics.push({
          id: `bad-date-${draft.key}`, severity: 'error', category: 'schedule', deliverableKey: draft.key,
          message: `${label}: la fecha estimada debe usar formato YYYY-MM-DD.`,
        });
      } else {
        const phase = draft.phaseCode ? phasesByCode.get(draft.phaseCode) : undefined;
        if (phase?.startDate && phase.endDate && (draft.dueDate < phase.startDate || draft.dueDate > phase.endDate)) {
          diagnostics.push({
            id: `phase-date-${draft.key}`, severity: 'error', category: 'schedule', deliverableKey: draft.key,
            message: `${label}: fecha (${draft.dueDate}) fuera de la fase ${phase.name} (${phase.startDate} – ${phase.endDate}).`,
          });
        }
        for (const msCode of draft.milestoneCodes) {
          const ms = milestonesByCode.get(msCode);
          if (ms?.targetDate && draft.dueDate > ms.targetDate) {
            diagnostics.push({
              id: `ms-date-${draft.key}-${msCode}`, severity: 'warning', category: 'schedule', deliverableKey: draft.key,
              message: `${label}: vence (${draft.dueDate}) después del hito vinculado ${ms.code} (${ms.targetDate}).`,
            });
          }
        }
      }
    } else {
      diagnostics.push({
        id: `missing-date-${draft.key}`, severity: 'warning', category: 'schedule', deliverableKey: draft.key,
        message: `${label}: sin fecha objetivo definida.`,
      });
    }

    if (hasMethodology && draft.origin !== 'OFFICIAL_ONLY' && draft.activityCodes.length === 0) {
      diagnostics.push({
        id: `no-act-${draft.key}`, severity: 'warning', category: 'schedule', deliverableKey: draft.key,
        message: `${label}: sin actividades de planificación vinculadas.`,
      });
    }

    // RACI & eligibilidad sin elevar privilegios
    for (const [slotLabel, uid] of [['A · Responsable final', draft.accountableUserId], ['R · Ejecutor', draft.responsibleUserId]] as const) {
      if (!uid) {
        diagnostics.push({
          id: `raci-missing-${draft.key}-${slotLabel}`, severity: 'warning', category: 'raci', deliverableKey: draft.key,
          message: `${label}: falta asignar ${slotLabel}.`,
        });
      } else if (participantsById.size > 0) {
        const person = participantsById.get(uid);
        if (!person || !person.active) {
          diagnostics.push({
            id: `raci-inactive-${draft.key}-${uid}`, severity: 'error', category: 'raci', deliverableKey: draft.key,
            message: `${label}: el integrante seleccionado para ${slotLabel} no mantiene asignación vigente en el equipo.`,
          });
        }
      }
    }

    // Validación de vinculación ECS
    if (draft.ecsMode === 'NONE') {
      if (draft.isMandatory) {
        diagnostics.push({
          id: `ecs-pending-${draft.key}`, severity: 'warning', category: 'ecs', deliverableKey: draft.key,
          message: `${label}: entregable obligatorio sin ECS vinculado.`,
        });
      }
    } else {
      const ecsCode = normalizeCodeToken(draft.ecsCode);
      const ecsPath = cleanPath(draft.ecsPath);
      if (!ecsCode || !draft.ecsName.trim()) {
        diagnostics.push({
          id: `ecs-fields-${draft.key}`, severity: 'error', category: 'ecs', deliverableKey: draft.key,
          message: `${label}: el ECS vinculado requiere código y nombre.`,
        });
      }
      if (!isValidRepoPath(ecsPath)) {
        diagnostics.push({
          id: `ecs-path-${draft.key}`, severity: 'error', category: 'ecs', deliverableKey: draft.key,
          message: `${label}: la ruta ECS «${draft.ecsPath || 'vacía'}» debe ser una ruta relativa válida sin espacios ni «..».`,
        });
      }
      const compatibleTypes = COMPATIBLE_ECS_MAP[draft.ecsType] ?? [draft.ecsType];
      if (draft.ecsItemType && !compatibleTypes.includes(draft.ecsItemType)) {
        diagnostics.push({
          id: `ecs-type-${draft.key}`, severity: 'warning', category: 'ecs', deliverableKey: draft.key,
          message: `${label}: el tipo del entregable (${draft.ecsType}) difiere del tipo ECS seleccionado (${draft.ecsItemType}).`,
        });
      }
      if (draft.ecsMode === 'OFFICIAL') {
        const off = draft.officialEcsId ? officialEcsById.get(draft.officialEcsId) : undefined;
        if (!off) {
          diagnostics.push({
            id: `ecs-missing-official-${draft.key}`, severity: 'error', category: 'ecs', deliverableKey: draft.key,
            message: `${label}: selecciona un ECS oficial existente de este proyecto.`,
          });
        } else if (off.isLocked) {
          diagnostics.push({
            id: `ecs-locked-${draft.key}`, severity: 'warning', category: 'ecs', deliverableKey: draft.key,
            message: `${label}: el ECS oficial ${off.code} tiene bloqueo activo (is_locked).`,
          });
        }
      }
      if (ecsCode && ecsPath) {
        const prevEcs = ecsByCode.get(ecsCode);
        if (prevEcs && (prevEcs.ecsPath !== ecsPath || prevEcs.ecsItemType !== draft.ecsItemType)) {
          diagnostics.push({
            id: `ecs-conflict-code-${draft.key}`, severity: 'error', category: 'duplicity', deliverableKey: draft.key,
            message: `Conflicto en código ECS ${ecsCode}: ${prevEcs.label} y ${label} declaran rutas o tipos incompatibles.`,
          });
        } else {
          ecsByCode.set(ecsCode, { ecsPath, ecsItemType: draft.ecsItemType, label });
        }

        const normPath = ecsPath.toLowerCase();
        const prevPathCode = ecsCodeByPath.get(normPath);
        if (prevPathCode && prevPathCode !== ecsCode) {
          diagnostics.push({
            id: `ecs-conflict-path-${draft.key}`, severity: 'error', category: 'duplicity', deliverableKey: draft.key,
            message: `Duplicidad de ruta ECS «${ecsPath}» entre ${prevPathCode} y ${ecsCode}.`,
          });
        } else {
          ecsCodeByPath.set(normPath, ecsCode);
        }
      }
    }
  }

  return {
    diagnostics,
    errors: diagnostics.filter(d => d.severity === 'error'),
    warnings: diagnostics.filter(d => d.severity === 'warning'),
    linkedEcsCount: drafts.filter(d => d.ecsMode !== 'NONE').length,
    mandatoryCount: drafts.filter(d => d.isMandatory).length,
    optionalCount: drafts.filter(d => !d.isMandatory).length,
    customCount: drafts.filter(d => d.origin === 'CUSTOM').length,
  };
}
