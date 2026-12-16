import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { GeneratedDeliverableInstance, GeneratedMilestoneInstance } from '../mimcp/contracts/plan-generation.contract.js';
import type { ProjectMethodologySnapshotEntity } from '../mimcp/persistence/methodology-persistence.types.js';
import { buildSchedule, originalActivities } from '../planning/shared/schedule.js';
import type {
  PlanningState,
  ProjectDeliverableEntity,
  ProjectMilestoneEntity,
  ProjectPhaseEntity,
  ProjectTeamRoleEntity,
  TeamConfigurationState,
} from '../project-planning.repository.js';
import type { ProjectDirectoryAccount } from '../../users/users.repository.js';
import type { ProjectEntity } from '../projects.repository.js';

export type DeliverableConfigOrigin = 'SNAPSHOT_PROPOSAL' | 'OFFICIAL_MATCHED' | 'OFFICIAL_ONLY' | 'CUSTOM';
export type DeliverableConfigRequirement =
  | 'MANDATORY_GATE'
  | 'MANDATORY_BASELINE'
  | 'OPTIONAL'
  | 'UNCLASSIFIED_OFFICIAL';
export type DeliverableEcsLinkMode = 'NONE' | 'SUGGESTED' | 'OFFICIAL' | 'NEW_CANDIDATE';

export interface DeliverableConfigItem {
  key: string;
  code: string;
  name: string;
  description: string;
  origin: DeliverableConfigOrigin;
  requirement: DeliverableConfigRequirement;
  isMandatory: boolean;
  ecsType: string;
  phaseCode: string;
  dueDate: string;
  suggestedPath: string;
  milestoneCodes: string[];
  activityCodes: string[];
  accountableUserId: string;
  responsibleUserId: string;
  ecsMode: DeliverableEcsLinkMode;
  ecsCode: string;
  ecsName: string;
  ecsItemType: string;
  ecsPath: string;
  officialEcsId: string | null;
  officialDeliverableId: string | null;
}

export interface PersistedDeliverablesConfig {
  items: DeliverableConfigItem[];
  summary: {
    total: number;
    linkedEcsCount: number;
    officialEcsCount: number;
    suggestedEcsCount: number;
    newCandidateEcsCount: number;
    mandatoryCount: number;
    optionalCount: number;
    customCount: number;
    pendingRaciCount: number;
    pendingActivitiesCount: number;
  };
}

export interface DeliverablesRevision {
  id: string;
  projectId: string;
  snapshotId: string | null;
  planningRevisionId: string | null;
  teamRevisionId: string | null;
  baseVersion: number;
  version: number | null;
  config: PersistedDeliverablesConfig;
  contentHash: string;
  actorId: string;
  updatedAt: string;
}

export interface DeliverablesRevalidationStatus {
  required: boolean;
  reasons: string[];
}

export interface DeliverablesConfigurationState {
  snapshotId: string | null;
  planningRevisionId: string | null;
  teamRevisionId: string | null;
  draft: DeliverablesRevision | null;
  confirmed: DeliverablesRevision | null;
  revalidation: DeliverablesRevalidationStatus;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function cleanPath(value: string): string {
  return value.trim().replaceAll('\\', '/');
}

export function isValidDeliverableRepoPath(path: string): boolean {
  const cleaned = cleanPath(path);
  if (!cleaned || cleaned.startsWith('/') || /\s/.test(cleaned)) return false;
  const normalized = cleaned.replace(/\/+$/, '');
  if (!normalized) return false;
  return !normalized.split('/').some(seg => !seg || seg === '..' || seg === '.');
}

function normalizeCodeToken(value: string): string {
  return value.trim().toUpperCase().replace(/[^A-Z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
}

function normalizeDate(value?: string | null): string | null {
  if (!value) return null;
  const trimmed = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString().slice(0, 10) : null;
}

function isValidIsoDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, val]) => val !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, val]) => `${JSON.stringify(key)}:${canonicalJson(val)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function collectSnapshotCatalogs(snapshot: ProjectMethodologySnapshotEntity | null) {
  const phaseMap = new Map<string, { code: string; name: string; startDate: string | null; endDate: string | null }>();
  const milestones: GeneratedMilestoneInstance[] = [];
  const deliverables: GeneratedDeliverableInstance[] = [];

  if (snapshot) {
    for (const phase of snapshot.phasesSnapshot ?? []) {
      phaseMap.set(phase.phaseCode, {
        code: phase.phaseCode,
        name: phase.phaseName,
        startDate: normalizeDate(phase.startDate),
        endDate: normalizeDate(phase.endDate),
      });
      for (const ms of phase.milestones ?? []) milestones.push(ms);
      for (const del of phase.deliverables ?? []) deliverables.push(del);
    }
    if (deliverables.length === 0 && Array.isArray(snapshot.deliverablesSnapshot)) {
      for (const raw of snapshot.deliverablesSnapshot) {
        deliverables.push(raw as unknown as GeneratedDeliverableInstance);
      }
    }
  }
  return { phaseMap, milestones, deliverables };
}

export function assertRequiredBaselineDeliverables(
  snapshot: ProjectMethodologySnapshotEntity,
  items: DeliverableConfigItem[],
): void {
  const mandatory = new Set(items.filter(item => item.isMandatory &&
    (item.requirement === 'MANDATORY_GATE' || item.requirement === 'MANDATORY_BASELINE')).map(item => item.code));
  const missing = collectSnapshotCatalogs(snapshot).deliverables
    .filter(item => item.isBaselineItem && !mandatory.has(normalizeCodeToken(item.deliverableCode)))
    .map(item => item.deliverableCode);
  if (missing.length > 0) {
    throw new BadRequestException(`Entregables obligatorios de línea base ausentes o marcados como opcionales: ${missing.join(', ')}.`);
  }
}

export function validateAndNormalizeDeliverablesConfig(params: {
  project: ProjectEntity;
  snapshot: ProjectMethodologySnapshotEntity | null;
  planning: PlanningState | null;
  teamConfig: TeamConfigurationState | null;
  teamRoles: ProjectTeamRoleEntity[];
  accounts: ProjectDirectoryAccount[];
  officialPhases: ProjectPhaseEntity[];
  officialMilestones: ProjectMilestoneEntity[];
  officialDeliverables: ProjectDeliverableEntity[];
  officialEcs: Record<string, unknown>[];
  items: DeliverableConfigItem[];
}): { config: PersistedDeliverablesConfig; hash: string } {
  const {
    project,
    snapshot,
    planning,
    teamConfig,
    teamRoles,
    accounts,
    officialPhases,
    officialMilestones,
    officialDeliverables,
    officialEcs,
  } = params;

  if (!Array.isArray(params.items) || params.items.length === 0) {
    throw new BadRequestException('Debes incluir al menos un entregable en la configuración del proyecto.');
  }

  const { phaseMap: snapPhases, milestones: snapMilestones, deliverables: snapDeliverables } = collectSnapshotCatalogs(snapshot);
  const allPhases = new Map(snapPhases);
  for (const op of officialPhases) {
    if (!allPhases.has(op.phase_code)) {
      allPhases.set(op.phase_code, {
        code: op.phase_code,
        name: op.name,
        startDate: normalizeDate(op.start_date),
        endDate: normalizeDate(op.end_date),
      });
    }
  }

  const milestoneByCode = new Map<string, { code: string; isFormalGate: boolean; targetDate: string | null }>();
  for (const ms of snapMilestones) {
    milestoneByCode.set(ms.milestoneCode.toUpperCase(), {
      code: ms.milestoneCode,
      isFormalGate: Boolean(ms.isFormalGate),
      targetDate: normalizeDate(ms.targetDate),
    });
  }
  for (const om of officialMilestones) {
    const key = om.code.toUpperCase();
    if (!milestoneByCode.has(key)) {
      milestoneByCode.set(key, {
        code: om.code,
        isFormalGate: false,
        targetDate: normalizeDate(om.target_date),
      });
    }
  }

  const snapDelivByCode = new Map<string, GeneratedDeliverableInstance>();
  for (const del of snapDeliverables) {
    snapDelivByCode.set(del.deliverableCode.trim().toUpperCase(), del);
  }
  const formalGateDelivCodes = new Set<string>();
  for (const ms of snapMilestones) {
    if (!ms.isFormalGate) continue;
    for (const code of ms.requiredDeliverables ?? []) {
      formalGateDelivCodes.add(code.trim().toUpperCase());
    }
  }

  const validActivities = new Set<string>();
  if (snapshot) {
    const rawActivities = planning?.confirmed?.activities
      ?? planning?.draft?.activities
      ?? originalActivities(buildSchedule({
        parameters: snapshot.parameters,
        phases: snapshot.phasesSnapshot,
        cycles: snapshot.cyclesSnapshot ?? undefined,
        wbs: snapshot.wbsSnapshot,
      }));
    for (const act of rawActivities) {
      validActivities.add(act.code);
    }
  }

  const accountById = new Map(accounts.map(acc => [acc.id, acc]));
  const activeLegacyUserIds = new Set(teamRoles.filter(r => r.status === 'ACTIVE').map(r => r.user_id));
  const activeTeamRev = teamConfig?.confirmed ?? teamConfig?.draft ?? null;
  const teamAssignedUserIds = new Set(activeTeamRev?.config.assignments.map(a => a.userId) ?? []);
  const managerId = project.manager_id || project.created_by || null;

  const officialDeliverablesById = new Map(officialDeliverables.map(d => [d.id, d]));
  const officialEcsById = new Map<string, {
    id: string; code: string; name: string; itemType: string; filePath: string;
  }>();
  const officialEcsByCode = new Map<string, {
    id: string; code: string; itemType: string; filePath: string;
  }>();
  const officialEcsByLowerPath = new Map<string, string>();
  for (const raw of officialEcs) {
    const entry = {
      id: String(raw.id ?? ''),
      code: String(raw.code ?? '').trim().toUpperCase(),
      name: String(raw.name ?? ''),
      itemType: String(raw.item_type ?? raw.itemType ?? ''),
      filePath: cleanPath(String(raw.file_path ?? raw.filePath ?? '')),
    };
    if (entry.id) officialEcsById.set(entry.id, entry);
    if (entry.code) officialEcsByCode.set(entry.code, entry);
    if (entry.filePath) officialEcsByLowerPath.set(entry.filePath.toLowerCase(), entry.code);
  }

  const seenDelivCodes = new Set<string>();
  const ecsByCode = new Map<string, { ecsPath: string; ecsItemType: string; label: string }>();
  const ecsCodeByLowerPath = new Map<string, string>();
  const normalizedItems: DeliverableConfigItem[] = [];

  for (const raw of params.items) {
    const code = normalizeCodeToken(raw.code);
    if (!code) {
      throw new BadRequestException('Todos los entregables deben declarar un código identificador válido.');
    }
    if (seenDelivCodes.has(code)) {
      throw new BadRequestException(`Código de entregable duplicado '${code}'.`);
    }
    seenDelivCodes.add(code);

    const name = raw.name.trim();
    if (!name) {
      throw new BadRequestException(`El entregable '${code}' requiere un nombre no vacío.`);
    }

    const phaseCode = raw.phaseCode.trim();
    if (phaseCode) {
      if (!allPhases.has(phaseCode)) {
        throw new BadRequestException(`La fase '${phaseCode}' referenciada en '${code}' no pertenece al proyecto.`);
      }
    }

    const dueDate = raw.dueDate.trim();
    if (dueDate) {
      if (!isValidIsoDate(dueDate)) {
        throw new BadRequestException(`La fecha objetivo '${dueDate}' del entregable '${code}' debe tener formato YYYY-MM-DD válido.`);
      }
      if (phaseCode) {
        const phase = allPhases.get(phaseCode);
        if (phase?.startDate && phase.endDate && (dueDate < phase.startDate || dueDate > phase.endDate)) {
          throw new BadRequestException(
            `El entregable '${code}' tiene fecha (${dueDate}) fuera de la fase '${phase.name}' (${phase.startDate} – ${phase.endDate}).`,
          );
        }
      }
    }

    const milestoneCodes: string[] = [];
    const seenMs = new Set<string>();
    let hasFormalGate = formalGateDelivCodes.has(code);
    for (const msRaw of raw.milestoneCodes) {
      const msCode = msRaw.trim();
      const msMeta = milestoneByCode.get(msCode.toUpperCase());
      if (!msMeta) {
        throw new BadRequestException(`El hito '${msCode}' vinculado a '${code}' no pertenece al snapshot ni al proyecto.`);
      }
      if (!seenMs.has(msMeta.code)) {
        seenMs.add(msMeta.code);
        milestoneCodes.push(msMeta.code);
      }
      if (msMeta.isFormalGate) hasFormalGate = true;
    }

    const activityCodes: string[] = [];
    const seenAct = new Set<string>();
    for (const actRaw of raw.activityCodes) {
      const actCode = actRaw.trim();
      if (!snapshot || !validActivities.has(actCode)) {
        throw new BadRequestException(
          `La actividad WBS '${actCode}' vinculada a '${code}' no pertenece a la planificación vigente.`,
        );
      }
      if (!seenAct.has(actCode)) {
        seenAct.add(actCode);
        activityCodes.push(actCode);
      }
    }

    const requirement: DeliverableConfigRequirement = hasFormalGate && raw.requirement === 'OPTIONAL'
      ? (() => {
          throw new BadRequestException(`El entregable '${code}' respalda una compuerta formal y no puede marcarse como opcional.`);
        })()
      : raw.requirement;
    if (hasFormalGate && !raw.isMandatory) {
      throw new BadRequestException(`El entregable '${code}' respalda una compuerta formal y debe permanecer obligatorio.`);
    }
    if (raw.origin !== 'CUSTOM' && !snapDelivByCode.has(code) && !raw.officialDeliverableId) {
      throw new BadRequestException(
        `El entregable '${code}' declara origen '${raw.origin}' pero no existe en el snapshot metodológico vigente.`,
      );
    }

    let officialDeliverableId: string | null = raw.officialDeliverableId ?? null;
    if (officialDeliverableId) {
      const officialRecord = officialDeliverablesById.get(officialDeliverableId);
      if (!officialRecord) {
        throw new ForbiddenException(
          `Violación multitenant: el registro oficial '${officialDeliverableId}' no pertenece al proyecto '${project.code}'.`,
        );
      }
    } else if (raw.origin === 'OFFICIAL_ONLY') {
      throw new BadRequestException(`El entregable '${code}' requiere referencia al registro oficial existente.`);
    }

    for (const [slotLabel, uid] of [['A · Responsable final', raw.accountableUserId], ['R · Ejecutor', raw.responsibleUserId]] as const) {
      const trimmed = uid.trim();
      if (!trimmed) continue;
      const account = accountById.get(trimmed);
      if (!account) {
        throw new ForbiddenException(
          `Violación DA-06: el usuario '${trimmed}' (${slotLabel} en '${code}') no pertenece a la organización del proyecto.`,
        );
      }
      if (!account.accountActive) {
        throw new BadRequestException(`El usuario '${account.code}' (${slotLabel} en '${code}') no está activo.`);
      }
      if (!account.membershipActive) {
        throw new ForbiddenException(
          `Violación DA-06: la membresía organizacional de '${account.code}' está suspendida.`,
        );
      }
      if (account.profiles.includes('PU-08')) {
        throw new ForbiddenException(
          `Violación SoD: la cuenta administrativa PU-08 ('${account.code}') no puede asumir responsabilidades RACI en entregables.`,
        );
      }
      const isParticipant = account.projectAssigned
        || activeLegacyUserIds.has(account.id)
        || teamAssignedUserIds.has(account.id)
        || managerId === account.id;
      if (!isParticipant) {
        throw new BadRequestException(
          `El usuario '${account.code}' asignado como ${slotLabel} en '${code}' no forma parte del equipo vigente del proyecto.`,
        );
      }
    }

    let ecsMode: DeliverableEcsLinkMode = raw.ecsMode;
    let ecsCode = '';
    let ecsName = '';
    let ecsItemType = (raw.ecsItemType || raw.ecsType || 'DOCUMENTO').trim();
    let ecsPath = '';
    let officialEcsId: string | null = null;

    if (ecsMode === 'NONE') {
      ecsCode = '';
      ecsName = '';
      ecsPath = cleanPath(raw.ecsPath || raw.suggestedPath || '');
    } else if (ecsMode === 'OFFICIAL') {
      const offId = raw.officialEcsId?.trim() || '';
      const off = offId ? officialEcsById.get(offId) : undefined;
      if (!off) {
        throw new NotFoundException(
          `El ECS oficial '${offId || raw.ecsCode}' referido en '${code}' no existe en el proyecto '${project.code}'.`,
        );
      }
      officialEcsId = off.id;
      ecsCode = off.code;
      ecsName = off.name;
      ecsItemType = off.itemType;
      ecsPath = off.filePath;
    } else {
      ecsCode = normalizeCodeToken(raw.ecsCode);
      ecsName = raw.ecsName.trim();
      ecsPath = cleanPath(raw.ecsPath);
      if (!ecsCode || !ecsName) {
        throw new BadRequestException(`El ECS candidato vinculado a '${code}' requiere código y nombre.`);
      }
      if (!isValidDeliverableRepoPath(ecsPath)) {
        throw new BadRequestException(
          `La ruta ECS '${raw.ecsPath}' en '${code}' debe ser una ruta relativa válida sin espacios ni '..'.`,
        );
      }
      const collidingOffCode = officialEcsByCode.get(ecsCode);
      if (collidingOffCode && (collidingOffCode.filePath.toLowerCase() !== ecsPath.toLowerCase()
        || collidingOffCode.itemType !== ecsItemType)) {
        throw new BadRequestException(
          `El código ECS candidato '${ecsCode}' colisiona con el ECS oficial existente '${collidingOffCode.code}'. Vinvúlalo como ECS oficial existente.`,
        );
      }
      const collidingOffPath = officialEcsByLowerPath.get(ecsPath.toLowerCase());
      if (collidingOffPath && collidingOffPath !== ecsCode) {
        throw new BadRequestException(
          `La ruta ECS '${ecsPath}' ya está reservada por el ECS oficial '${collidingOffPath}' en este proyecto.`,
        );
      }
    }

    if (ecsMode !== 'NONE' && ecsCode && ecsPath) {
      const prevEcs = ecsByCode.get(ecsCode);
      if (prevEcs && (prevEcs.ecsPath.toLowerCase() !== ecsPath.toLowerCase() || prevEcs.ecsItemType !== ecsItemType)) {
        throw new BadRequestException(
          `Conflicto en código ECS '${ecsCode}': '${prevEcs.label}' y '${code}' declaran rutas o tipos incompatibles.`,
        );
      }
      ecsByCode.set(ecsCode, { ecsPath, ecsItemType, label: code });

      const lowerPath = ecsPath.toLowerCase();
      const prevPathCode = ecsCodeByLowerPath.get(lowerPath);
      if (prevPathCode && prevPathCode !== ecsCode) {
        throw new BadRequestException(
          `Duplicidad de ruta ECS '${ecsPath}' entre '${prevPathCode}' y '${ecsCode}'.`,
        );
      }
      ecsCodeByLowerPath.set(lowerPath, ecsCode);
    }

    normalizedItems.push({
      key: raw.key.trim() || `${raw.origin}:${code}`,
      code,
      name,
      description: raw.description.trim(),
      origin: raw.origin,
      requirement,
      isMandatory: Boolean(raw.isMandatory),
      ecsType: raw.ecsType.trim() || 'DOCUMENTO',
      phaseCode,
      dueDate,
      suggestedPath: cleanPath(raw.suggestedPath),
      milestoneCodes: milestoneCodes.sort(),
      activityCodes: activityCodes.sort(),
      accountableUserId: raw.accountableUserId.trim(),
      responsibleUserId: raw.responsibleUserId.trim(),
      ecsMode,
      ecsCode,
      ecsName,
      ecsItemType,
      ecsPath,
      officialEcsId,
      officialDeliverableId,
    });
  }

  for (const gateCode of formalGateDelivCodes) {
    if (!seenDelivCodes.has(gateCode)) {
      throw new BadRequestException(
        `El entregable obligatorio de compuerta '${gateCode}' del snapshot vigente debe permanecer en la configuración.`,
      );
    }
  }

  normalizedItems.sort((a, b) => a.code.localeCompare(b.code));
  const config: PersistedDeliverablesConfig = {
    items: normalizedItems,
    summary: {
      total: normalizedItems.length,
      linkedEcsCount: normalizedItems.filter(i => i.ecsMode !== 'NONE').length,
      officialEcsCount: normalizedItems.filter(i => i.ecsMode === 'OFFICIAL').length,
      suggestedEcsCount: normalizedItems.filter(i => i.ecsMode === 'SUGGESTED').length,
      newCandidateEcsCount: normalizedItems.filter(i => i.ecsMode === 'NEW_CANDIDATE').length,
      mandatoryCount: normalizedItems.filter(i => i.isMandatory).length,
      optionalCount: normalizedItems.filter(i => !i.isMandatory).length,
      customCount: normalizedItems.filter(i => i.origin === 'CUSTOM').length,
      pendingRaciCount: normalizedItems.filter(i => !i.accountableUserId || !i.responsibleUserId).length,
      pendingActivitiesCount: normalizedItems.filter(i => i.origin !== 'OFFICIAL_ONLY' && i.activityCodes.length === 0).length,
    },
  };

  const planningRevisionId = planning?.confirmed?.id ?? planning?.draft?.id ?? null;
  const teamRevisionId = activeTeamRev?.id ?? null;
  const hash = createHash('sha256')
    .update(canonicalJson([snapshot?.id ?? null, planningRevisionId, teamRevisionId, config]))
    .digest('hex');

  return { config, hash };
}

export function evaluateDeliverablesRevalidation(params: {
  confirmed: {
    snapshotId: string | null;
    planningRevisionId: string | null;
    teamRevisionId: string | null;
    config: PersistedDeliverablesConfig;
  } | null;
  currentSnapshot: ProjectMethodologySnapshotEntity | null;
  currentPlanningRevisionId: string | null;
  currentTeamRevisionId: string | null;
  accounts: ProjectDirectoryAccount[];
  teamRoles: ProjectTeamRoleEntity[];
  activeTeamRev: { config: { assignments: { userId: string }[] } } | null;
  officialEcs: Record<string, unknown>[];
  managerId: string | null;
}): DeliverablesRevalidationStatus {
  const {
    confirmed,
    currentSnapshot,
    currentPlanningRevisionId,
    currentTeamRevisionId,
    accounts,
    teamRoles,
    activeTeamRev,
    officialEcs,
    managerId,
  } = params;

  if (!confirmed) return { required: false, reasons: [] };

  const reasons: string[] = [];
  const currentSnapshotId = currentSnapshot?.id ?? null;
  if (confirmed.snapshotId !== currentSnapshotId) {
    reasons.push('La metodología vigente cambió respecto a la configuración confirmada de entregables.');
  }
  if (confirmed.planningRevisionId !== currentPlanningRevisionId) {
    reasons.push('La planificación vigente cambió respecto a la configuración confirmada de entregables.');
  }
  if (confirmed.teamRevisionId !== currentTeamRevisionId) {
    reasons.push('La configuración vigente del equipo cambió respecto a la trazabilidad RACI confirmada.');
  }

  const accountById = new Map(accounts.map(acc => [acc.id, acc]));
  const activeLegacyIds = new Set(teamRoles.filter(r => r.status === 'ACTIVE').map(r => r.user_id));
  const assignedTeamIds = new Set(activeTeamRev?.config.assignments.map(a => a.userId) ?? []);
  const officialEcsIds = new Set(officialEcs.map(e => String(e.id ?? '')).filter(Boolean));

  const confirmedCodes = new Set(confirmed.config.items.map(i => i.code));
  if (currentSnapshot) {
    const { milestones } = collectSnapshotCatalogs(currentSnapshot);
    for (const ms of milestones) {
      if (!ms.isFormalGate) continue;
      if ((ms.requiredDeliverables ?? []).some(code => !confirmedCodes.has(code.trim().toUpperCase()))) {
        reasons.push('Existen entregables obligatorios de compuerta formal en el snapshot no cubiertos por la confirmación vigente.');
        break;
      }
    }
  }

  for (const item of confirmed.config.items) {
    if (item.ecsMode === 'OFFICIAL' && item.officialEcsId && !officialEcsIds.has(item.officialEcsId)) {
      reasons.push(`Un ECS oficial referenciado en '${item.code}' ya no figura en el catálogo del proyecto.`);
      break;
    }
    for (const uid of [item.accountableUserId, item.responsibleUserId]) {
      if (!uid) continue;
      const acc = accountById.get(uid);
      const eligible = acc
        && acc.accountActive
        && acc.membershipActive
        && !acc.profiles.includes('PU-08')
        && (acc.projectAssigned || activeLegacyIds.has(uid) || assignedTeamIds.has(uid) || managerId === uid);
      if (!eligible) {
        reasons.push(`Cambio de vigencia o asignación en responsable RACI del entregable confirmado '${item.code}'.`);
        break;
      }
    }
    if (reasons.length >= 4) break;
  }

  return { required: reasons.length > 0, reasons };
}
