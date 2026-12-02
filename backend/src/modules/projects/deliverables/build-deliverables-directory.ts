import type { RaciRoleType } from '../mimcp/contracts/methodology-template.contract.js';
import type {
  GeneratedDeliverableInstance,
  GeneratedMilestoneInstance,
} from '../mimcp/contracts/plan-generation.contract.js';
import type { ProjectMethodologySnapshotEntity } from '../mimcp/persistence/methodology-persistence.types.js';
import type {
  PlanningState,
  ProjectDeliverableEntity,
  ProjectMilestoneEntity,
  ProjectPhaseEntity,
  ProjectTeamRoleEntity,
  TeamConfigurationState,
} from '../project-planning.repository.js';
import { buildSchedule, originalActivities, placeActivities } from '../planning/shared/schedule.js';
import type { ProjectDirectoryAccount } from '../../users/users.repository.js';
import type { ProjectEntity } from '../projects.repository.js';
import type { DeliverablesConfigurationState } from './validate-deliverables.js';

export type DeliverableDirectoryOrigin = 'SNAPSHOT_PROPOSAL' | 'OFFICIAL_MATCHED' | 'OFFICIAL_ONLY' | 'CUSTOM';
export type DeliverableRequirementTier =
  | 'MANDATORY_GATE'
  | 'MANDATORY_BASELINE'
  | 'OPTIONAL'
  | 'UNCLASSIFIED_OFFICIAL';

export interface DeliverableRaciAssignee {
  userId: string;
  code: string;
  name: string;
  active: boolean;
  via: 'DELIVERABLE_RACI' | 'RESPONSIBILITY' | 'PROJECT_MANAGER' | 'OFFICIAL_RECORD';
}

export interface DeliverableRaciSlot {
  roleId: string;
  roleName: string;
  suggestedProfile: string | null;
  assignees: DeliverableRaciAssignee[];
}

export interface DeliverableActivityLink {
  code: string;
  name: string;
  startDate: string;
  endDate: string;
  durationDays: number;
  source: 'CONFIRMED_PLANNING' | 'DRAFT_PLANNING' | 'SNAPSHOT_WBS';
}

export interface DeliverableMilestoneLink {
  code: string;
  name: string;
  targetDate: string | null;
  isFormalGate: boolean;
  source: 'SNAPSHOT' | 'OFFICIAL';
}

export interface DeliverableOfficialSummary {
  id: string;
  code: string;
  status: 'PENDING' | 'SUBMITTED' | 'ACCEPTED' | 'REJECTED';
  expectedType: string;
  targetDate: string | null;
  responsibleUserId: string | null;
  responsibleUserName: string | null;
  associatedEcsId: string | null;
}

export interface DeliverableDirectoryItem {
  key: string;
  code: string;
  name: string;
  description: string;
  origin: DeliverableDirectoryOrigin;
  requirement: DeliverableRequirementTier;
  isMandatory: boolean;
  ecsType: string;
  officialExpectedType: string | null;
  suggestedPath: string | null;
  phase: {
    code: string | null;
    name: string | null;
    startDate: string | null;
    endDate: string | null;
  };
  dueDate: string | null;
  officialTargetDate: string | null;
  activityRange: { startDate: string; endDate: string } | null;
  activities: DeliverableActivityLink[];
  milestones: DeliverableMilestoneLink[];
  raci: {
    accountable: DeliverableRaciSlot[];
    responsible: DeliverableRaciSlot[];
    consulted: DeliverableRaciSlot[];
    informed: DeliverableRaciSlot[];
  };
  officialRecord: DeliverableOfficialSummary | null;
  confirmedTraceability?: {
    version: number;
    ecsMode: 'NONE' | 'SUGGESTED' | 'OFFICIAL' | 'NEW_CANDIDATE';
    ecsCode: string | null;
    ecsName: string | null;
    ecsPath: string | null;
    officialEcsId: string | null;
    activityCodes: string[];
    milestoneCodes: string[];
    stale: boolean;
  } | null;
  pendingReferences: string[];
  inconsistencies: string[];
}

export interface SuggestedEcsDirectoryItem {
  id: string;
  ecsCode: string;
  name: string;
  type: string;
  defaultPath: string;
  description: string;
  originDeliverableCode: string | null;
}

export interface OfficialEcsDirectoryItem {
  id: string;
  code: string;
  name: string;
  itemType: string;
  filePath: string;
  currentLibrary: string;
  currentVersion: string;
  isLocked: boolean;
}

export interface DeliverablesDirectoryResponse {
  project: { id: string; code: string; name: string; status: string };
  completedSteps: number[];
  readOnly: true;
  canConfigure: boolean;
  sources: {
    methodology: {
      status: 'CONFIRMED' | 'MISSING';
      snapshotId: string | null;
      code: string | null;
      version: number | null;
      planningModel: string | null;
      startDate: string | null;
      endDate: string | null;
    };
    planning: {
      status: 'CONFIRMED' | 'DRAFT_ONLY' | 'PROPOSED_ONLY' | 'MISSING';
      revisionId: string | null;
      version: number | null;
      activityCount: number;
    };
    team: {
      status: 'CONFIRMED' | 'DRAFT_ONLY' | 'LEGACY_ROLES' | 'MISSING';
      revisionId: string | null;
      version: number | null;
      revalidationRequired: boolean;
      revalidationReasons: string[];
    };
    officialRecordsCount: number;
  };
  phases: { code: string; name: string; startDate: string | null; endDate: string | null }[];
  suggestedEcs: SuggestedEcsDirectoryItem[];
  officialEcs: OfficialEcsDirectoryItem[];
  milestonesCatalog: { code: string; name: string; targetDate: string | null; isFormalGate: boolean; phaseCode: string | null }[];
  activitiesCatalog: { code: string; name: string; startDate: string; endDate: string; durationDays: number }[];
  teamParticipants: { userId: string; code: string; name: string; profiles: string[]; active: boolean }[];
  deliverablesConfig: DeliverablesConfigurationState | null;
  summary: {
    total: number;
    proposals: number;
    mandatory: number;
    optional: number;
    official: number;
    pendingRaci: number;
    pendingActivities: number;
    inconsistent: number;
  };
  globalIssues: { severity: 'warning' | 'error'; code: string; message: string }[];
  items: DeliverableDirectoryItem[];
}

const MS_PER_DAY = 86_400_000;

function formatIsoDay(day: number): string {
  return new Date(day * MS_PER_DAY).toISOString().slice(0, 10);
}

function normalizeDate(value?: string | null): string | null {
  if (!value) return null;
  const trimmed = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString().slice(0, 10) : null;
}

function dedupeAssignees(list: DeliverableRaciAssignee[]): DeliverableRaciAssignee[] {
  const byId = new Map<string, DeliverableRaciAssignee>();
  for (const item of list) {
    if (!byId.has(item.userId)) byId.set(item.userId, item);
  }
  return [...byId.values()];
}

export function buildDeliverablesDirectory(params: {
  project: ProjectEntity;
  completedSteps: number[];
  canConfigure?: boolean;
  snapshot: ProjectMethodologySnapshotEntity | null;
  planning: PlanningState | null;
  teamConfig: TeamConfigurationState | null;
  teamRoles: ProjectTeamRoleEntity[];
  accounts: ProjectDirectoryAccount[];
  officialPhases: ProjectPhaseEntity[];
  officialMilestones: ProjectMilestoneEntity[];
  officialDeliverables: ProjectDeliverableEntity[];
  officialEcs?: Record<string, unknown>[];
  deliverablesConfig?: DeliverablesConfigurationState | null;
}): DeliverablesDirectoryResponse {
  const {
    project,
    completedSteps,
    canConfigure = false,
    snapshot,
    planning,
    teamConfig,
    teamRoles,
    accounts,
    officialPhases,
    officialMilestones,
    officialDeliverables,
    officialEcs = [],
    deliverablesConfig = null,
  } = params;

  const accountById = new Map(accounts.map((acc) => [acc.id, acc]));
  const managerId = project.manager_id || project.created_by || null;
  const activeRevision = teamConfig?.confirmed ?? teamConfig?.draft ?? null;

  // Source status classification
  const methodologySource: DeliverablesDirectoryResponse['sources']['methodology'] = snapshot
    ? {
        status: 'CONFIRMED',
        snapshotId: snapshot.id,
        code: snapshot.methodologyCode,
        version: snapshot.snapshotVersion,
        planningModel: snapshot.planningModel,
        startDate: normalizeDate(snapshot.parameters?.startDate),
        endDate: normalizeDate(snapshot.parameters?.endDate),
      }
    : {
        status: 'MISSING',
        snapshotId: null,
        code: null,
        version: null,
        planningModel: null,
        startDate: null,
        endDate: null,
      };

  const activePlanningRev = planning?.confirmed ?? planning?.draft ?? null;
  const activeActivitySource: DeliverableActivityLink['source'] = planning?.confirmed
    ? 'CONFIRMED_PLANNING'
    : planning?.draft
      ? 'DRAFT_PLANNING'
      : 'SNAPSHOT_WBS';

  const placedActivities: DeliverableActivityLink[] = [];
  const unmatchedActivityCodes: string[] = [];
  const activityMap = new Map<string, DeliverableActivityLink[]>();

  const snapshotPhaseMap = new Map<string, { code: string; name: string; startDate: string | null; endDate: string | null }>();
  const snapshotMilestones: GeneratedMilestoneInstance[] = [];
  const snapshotDeliverables: GeneratedDeliverableInstance[] = [];

  if (snapshot) {
    for (const phase of snapshot.phasesSnapshot ?? []) {
      snapshotPhaseMap.set(phase.phaseCode, {
        code: phase.phaseCode,
        name: phase.phaseName,
        startDate: normalizeDate(phase.startDate),
        endDate: normalizeDate(phase.endDate),
      });
      for (const ms of phase.milestones ?? []) {
        snapshotMilestones.push(ms);
      }
      for (const del of phase.deliverables ?? []) {
        snapshotDeliverables.push(del);
      }
    }
    if (snapshotDeliverables.length === 0 && Array.isArray(snapshot.deliverablesSnapshot)) {
      for (const raw of snapshot.deliverablesSnapshot) {
        snapshotDeliverables.push(raw as unknown as GeneratedDeliverableInstance);
      }
    }
    const schedule = buildSchedule({
      parameters: snapshot.parameters,
      phases: snapshot.phasesSnapshot,
      cycles: snapshot.cyclesSnapshot ?? undefined,
      wbs: snapshot.wbsSnapshot,
    });
    const rawActivities = activePlanningRev?.activities ?? originalActivities(schedule);
    const placement = placeActivities(schedule, rawActivities);
    const snapshotDelivCodes = new Set(snapshotDeliverables.map((d) => d.deliverableCode));

    if (placement.ok) {
      for (const item of placement.placed.values()) {
        const entry: DeliverableActivityLink = {
          code: item.code,
          name: item.name,
          startDate: formatIsoDay(item.start),
          endDate: formatIsoDay(item.end),
          durationDays: item.duration,
          source: activeActivitySource,
        };
        if (item.deliverableCode) {
          if (snapshotDelivCodes.has(item.deliverableCode)) {
            const arr = activityMap.get(item.deliverableCode) ?? [];
            arr.push(entry);
            activityMap.set(item.deliverableCode, arr);
          } else {
            unmatchedActivityCodes.push(`${item.code}->${item.deliverableCode}`);
          }
        }
        placedActivities.push(entry);
      }
    }
  }

  const planningSource: DeliverablesDirectoryResponse['sources']['planning'] = !snapshot
    ? { status: 'MISSING', revisionId: null, version: null, activityCount: 0 }
    : planning?.confirmed
      ? {
          status: 'CONFIRMED',
          revisionId: planning.confirmed.id,
          version: planning.confirmed.version,
          activityCount: placedActivities.length,
        }
      : planning?.draft
        ? {
            status: 'DRAFT_ONLY',
            revisionId: planning.draft.id,
            version: null,
            activityCount: placedActivities.length,
          }
        : {
            status: 'PROPOSED_ONLY',
            revisionId: null,
            version: null,
            activityCount: placedActivities.length,
          };

  const activeLegacyRoles = teamRoles.filter((r) => r.status === 'ACTIVE');
  const teamSource: DeliverablesDirectoryResponse['sources']['team'] = teamConfig?.confirmed
    ? {
        status: 'CONFIRMED',
        revisionId: teamConfig.confirmed.id,
        version: teamConfig.confirmed.version,
        revalidationRequired: teamConfig.revalidation.required,
        revalidationReasons: teamConfig.revalidation.reasons,
      }
    : teamConfig?.draft
      ? {
          status: 'DRAFT_ONLY',
          revisionId: teamConfig.draft.id,
          version: null,
          revalidationRequired: false,
          revalidationReasons: [],
        }
      : activeLegacyRoles.length > 0
        ? {
            status: 'LEGACY_ROLES',
            revisionId: null,
            version: null,
            revalidationRequired: false,
            revalidationReasons: [],
          }
        : {
            status: 'MISSING',
            revisionId: null,
            version: null,
            revalidationRequired: false,
            revalidationReasons: [],
          };

  // Methodological role catalog lookup
  const roleMetaById = new Map<string, { roleName: string; suggestedProfile: string | null }>();
  for (const raw of snapshot?.rolesSnapshot ?? []) {
    const r = raw as { roleIdentifier?: string; roleName?: string; suggestedScmProfile?: string };
    if (r.roleIdentifier) {
      roleMetaById.set(r.roleIdentifier, {
        roleName: r.roleName || r.roleIdentifier,
        suggestedProfile: r.suggestedScmProfile ?? null,
      });
    }
  }

  // Team assignees indexed by methodological role and by (deliverableCode, raciRole)
  const assigneesByRespId = new Map<string, DeliverableRaciAssignee[]>();
  const assigneesByDelivRaci = new Map<string, DeliverableRaciAssignee[]>();

  const toAssignee = (userId: string, via: DeliverableRaciAssignee['via']): DeliverableRaciAssignee => {
    const acc = accountById.get(userId);
    const legacyMatch = activeLegacyRoles.find((r) => r.user_id === userId);
    return {
      userId,
      code: acc?.code ?? legacyMatch?.user_code ?? userId.slice(0, 8),
      name: acc?.name ?? legacyMatch?.user_full_name ?? userId,
      active: acc ? acc.accountActive && acc.membershipActive : Boolean(legacyMatch),
      via,
    };
  };

  if (activeRevision) {
    for (const assignment of activeRevision.config.assignments) {
      for (const respId of assignment.responsibilityIds) {
        const list = assigneesByRespId.get(respId) ?? [];
        list.push(toAssignee(assignment.userId, 'RESPONSIBILITY'));
        assigneesByRespId.set(respId, list);
      }
      for (const link of assignment.deliverableLinks) {
        const key = `${link.deliverableCode.toUpperCase()}:${link.raciRole}`;
        const list = assigneesByDelivRaci.get(key) ?? [];
        list.push(toAssignee(assignment.userId, 'DELIVERABLE_RACI'));
        assigneesByDelivRaci.set(key, list);
      }
    }
  }

  // Official DB indexes
  const officialPhaseById = new Map(officialPhases.map((p) => [p.id, p]));
  const officialMilestoneById = new Map(officialMilestones.map((m) => [m.id, m]));
  const officialByUpperCode = new Map<string, ProjectDeliverableEntity>();
  for (const rec of officialDeliverables) {
    officialByUpperCode.set(rec.code.trim().toUpperCase(), rec);
  }
  const matchedOfficialIds = new Set<string>();

  const resolveSlot = (roleId: string, delivCode: string, raciRole: RaciRoleType): DeliverableRaciSlot => {
    const meta = roleMetaById.get(roleId);
    const explicit = assigneesByDelivRaci.get(`${delivCode.toUpperCase()}:${raciRole}`) ?? [];
    const byResp = assigneesByRespId.get(roleId) ?? [];
    const autoPm: DeliverableRaciAssignee[] =
      meta?.suggestedProfile === 'PU-09' && managerId && activeRevision
        ? [toAssignee(managerId, 'PROJECT_MANAGER')]
        : [];
    return {
      roleId,
      roleName: meta?.roleName ?? roleId,
      suggestedProfile: meta?.suggestedProfile ?? null,
      assignees: dedupeAssignees([...explicit, ...byResp, ...autoPm]),
    };
  };

  const toOfficialSummary = (rec: ProjectDeliverableEntity): DeliverableOfficialSummary => {
    const acc = rec.responsible_user_id ? accountById.get(rec.responsible_user_id) : undefined;
    const legacy = rec.responsible_user_id
      ? teamRoles.find((tr) => tr.user_id === rec.responsible_user_id)
      : undefined;
    return {
      id: rec.id,
      code: rec.code,
      status: rec.status,
      expectedType: rec.expected_type,
      targetDate: normalizeDate(rec.target_date),
      responsibleUserId: rec.responsible_user_id ?? null,
      responsibleUserName: acc?.name ?? legacy?.user_full_name ?? null,
      associatedEcsId: rec.associated_ecs_id ?? null,
    };
  };

  const items: DeliverableDirectoryItem[] = [];

  for (const del of snapshotDeliverables) {
    const upper = del.deliverableCode.trim().toUpperCase();
    const official = officialByUpperCode.get(upper) ?? null;
    if (official) matchedOfficialIds.add(official.id);

    const origin: DeliverableDirectoryOrigin = official ? 'OFFICIAL_MATCHED' : 'SNAPSHOT_PROPOSAL';
    const linkedMilestones: DeliverableMilestoneLink[] = snapshotMilestones
      .filter((ms) => ms.requiredDeliverables.includes(del.deliverableCode))
      .map((ms) => ({
        code: ms.milestoneCode,
        name: ms.milestoneName,
        targetDate: normalizeDate(ms.targetDate),
        isFormalGate: Boolean(ms.isFormalGate),
        source: 'SNAPSHOT',
      }));

    if (official?.milestone_id) {
      const offMs = officialMilestoneById.get(official.milestone_id);
      if (offMs && !linkedMilestones.some((m) => m.code === offMs.code || m.name === offMs.title)) {
        linkedMilestones.push({
          code: offMs.code,
          name: offMs.title,
          targetDate: normalizeDate(offMs.target_date),
          isFormalGate: false,
          source: 'OFFICIAL',
        });
      }
    }

    const inFormalGate = linkedMilestones.some((ms) => ms.isFormalGate);
    const requirement: DeliverableRequirementTier = inFormalGate
      ? 'MANDATORY_GATE'
      : del.isBaselineItem
        ? 'MANDATORY_BASELINE'
        : 'OPTIONAL';
    const isMandatory = requirement === 'MANDATORY_GATE' || requirement === 'MANDATORY_BASELINE';

    const phaseMeta = snapshotPhaseMap.get(del.phaseCode) ?? {
      code: del.phaseCode,
      name: del.phaseCode,
      startDate: null,
      endDate: null,
    };
    const activities = activityMap.get(del.deliverableCode) ?? [];
    const activityRange =
      activities.length > 0
        ? {
            startDate: activities.reduce((min, a) => (a.startDate < min ? a.startDate : min), activities[0].startDate),
            endDate: activities.reduce((max, a) => (a.endDate > max ? a.endDate : max), activities[0].endDate),
          }
        : null;

    const raciAccountable = del.raci.accountable ? [resolveSlot(del.raci.accountable, del.deliverableCode, 'ACCOUNTABLE')] : [];
    const raciResponsible = (del.raci.responsible.length > 0 ? del.raci.responsible : [del.responsibleRole].filter(Boolean))
      .map((roleId) => resolveSlot(roleId, del.deliverableCode, 'RESPONSIBLE'));
    const raciConsulted = del.raci.consulted.map((roleId) => resolveSlot(roleId, del.deliverableCode, 'CONSULTED'));
    const raciInformed = del.raci.informed.map((roleId) => resolveSlot(roleId, del.deliverableCode, 'INFORMED'));

    const explicitAccountable = assigneesByDelivRaci.get(`${upper}:ACCOUNTABLE`) ?? [];
    const explicitResponsible = assigneesByDelivRaci.get(`${upper}:RESPONSIBLE`) ?? [];
    const resolvedAccountableCount = dedupeAssignees([
      ...explicitAccountable,
      ...raciAccountable.flatMap((slot) => slot.assignees),
    ]).length;
    const resolvedResponsibleCount = dedupeAssignees([
      ...explicitResponsible,
      ...raciResponsible.flatMap((slot) => slot.assignees),
    ]).length;

    const pendingReferences: string[] = [];
    const inconsistencies: string[] = [];

    if (activities.length === 0) {
      pendingReferences.push('Sin actividades vinculadas en la planificación.');
    }
    if (resolvedAccountableCount === 0) {
      pendingReferences.push('Falta responsable final (A) asignado en el equipo.');
    }
    if (resolvedResponsibleCount === 0) {
      pendingReferences.push('Falta responsable ejecutor (R) asignado en el equipo.');
    }
    if (!official) {
      pendingReferences.push('Propuesta metodológica aún no materializada como registro oficial.');
    }

    if (explicitAccountable.length > 1) {
      inconsistencies.push('Duplicidad RACI: más de un responsable final (A) explícito en el equipo.');
    }
    const dueDate = normalizeDate(del.estimatedDueDate);
    if (dueDate && phaseMeta.endDate && dueDate > phaseMeta.endDate) {
      inconsistencies.push(`La fecha estimada (${dueDate}) excede el cierre de la fase (${phaseMeta.endDate}).`);
    }
    if (activityRange && dueDate && activityRange.endDate > dueDate) {
      inconsistencies.push(
        `Las actividades planificadas finalizan (${activityRange.endDate}) después de la fecha estimada (${dueDate}).`,
      );
    }
    const officialSummary = official ? toOfficialSummary(official) : null;
    if (officialSummary?.targetDate && dueDate && officialSummary.targetDate !== dueDate) {
      inconsistencies.push(
        `La fecha objetivo oficial (${officialSummary.targetDate}) difiere de la estimada en el snapshot (${dueDate}).`,
      );
    }
    if (officialSummary?.responsibleUserId) {
      const respAcc = accountById.get(officialSummary.responsibleUserId);
      if (respAcc && (!respAcc.accountActive || !respAcc.membershipActive)) {
        inconsistencies.push(`El responsable registrado en BD (${respAcc.code}) no mantiene vigencia activa.`);
      }
    }
    if (teamSource.revalidationRequired) {
      inconsistencies.push('El equipo confirmado requiere revalidación tras cambios en metodología, planificación o permisos.');
    }

    items.push({
      key: `${origin}:${del.deliverableCode}:${official?.id ?? 'snapshot'}`,
      code: del.deliverableCode,
      name: del.deliverableName,
      description: del.description,
      origin,
      requirement,
      isMandatory,
      ecsType: del.candidateEcsType,
      officialExpectedType: official?.expected_type ?? null,
      suggestedPath: del.suggestedPath ?? null,
      phase: phaseMeta,
      dueDate,
      officialTargetDate: officialSummary?.targetDate ?? null,
      activityRange,
      activities,
      milestones: linkedMilestones,
      raci: {
        accountable: raciAccountable,
        responsible: raciResponsible,
        consulted: raciConsulted,
        informed: raciInformed,
      },
      officialRecord: officialSummary,
      pendingReferences,
      inconsistencies,
    });
  }

  // Append official records that are not part of the current snapshot (e.g. legacy or no-methodology projects)
  for (const rec of officialDeliverables) {
    if (matchedOfficialIds.has(rec.id)) continue;
    const offPhase = rec.phase_id ? officialPhaseById.get(rec.phase_id) : undefined;
    const offMs = rec.milestone_id ? officialMilestoneById.get(rec.milestone_id) : undefined;
    const officialSummary = toOfficialSummary(rec);
    const pendingReferences: string[] = [];
    const inconsistencies: string[] = [];

    if (!snapshot) {
      pendingReferences.push('Sin metodología confirmada para evaluar vínculos WBS ni matriz RACI.');
    } else {
      inconsistencies.push('Registro oficial no contemplado en el snapshot metodológico vigente.');
    }
    if (rec.milestone_id && !offMs) {
      inconsistencies.push('Referencia oficial a un hito inexistente en el proyecto.');
    }
    if (rec.responsible_user_id) {
      const acc = accountById.get(rec.responsible_user_id);
      if (acc && (!acc.accountActive || !acc.membershipActive)) {
        inconsistencies.push(`Responsable oficial (${acc.code}) sin vigencia activa.`);
      }
    } else {
      pendingReferences.push('Registro oficial sin usuario responsable asignado.');
    }

    const officialAssignee: DeliverableRaciAssignee[] = rec.responsible_user_id
      ? [toAssignee(rec.responsible_user_id, 'OFFICIAL_RECORD')]
      : [];

    items.push({
      key: `OFFICIAL_ONLY:${rec.code}:${rec.id}`,
      code: rec.code,
      name: rec.name,
      description: rec.description ?? '',
      origin: 'OFFICIAL_ONLY',
      requirement: 'UNCLASSIFIED_OFFICIAL',
      isMandatory: false,
      ecsType: rec.expected_type,
      officialExpectedType: rec.expected_type,
      suggestedPath: null,
      phase: {
        code: offPhase?.phase_code ?? null,
        name: offPhase?.name ?? null,
        startDate: normalizeDate(offPhase?.start_date),
        endDate: normalizeDate(offPhase?.end_date),
      },
      dueDate: officialSummary.targetDate,
      officialTargetDate: officialSummary.targetDate,
      activityRange: null,
      activities: [],
      milestones: offMs
        ? [
            {
              code: offMs.code,
              name: offMs.title,
              targetDate: normalizeDate(offMs.target_date),
              isFormalGate: false,
              source: 'OFFICIAL',
            },
          ]
        : [],
      raci: {
        accountable: [],
        responsible: officialAssignee.length
          ? [{ roleId: 'OFFICIAL_OWNER', roleName: 'Responsable oficial', suggestedProfile: null, assignees: officialAssignee }]
          : [],
        consulted: [],
        informed: [],
      },
      officialRecord: officialSummary,
      pendingReferences,
      inconsistencies,
    });
  }

  const globalIssues: DeliverablesDirectoryResponse['globalIssues'] = [];
  if (!snapshot) {
    globalIssues.push({
      severity: 'warning',
      code: 'NO_METHODOLOGY',
      message: 'El proyecto no tiene una metodología MIMCP confirmada. Se muestran únicamente registros oficiales existentes.',
    });
  } else if (planningSource.status !== 'CONFIRMED') {
    globalIssues.push({
      severity: 'warning',
      code: 'NO_CONFIRMED_PLANNING',
      message:
        planningSource.status === 'DRAFT_ONLY'
          ? 'Existe un borrador de planificación sin confirmar; las actividades mostradas corresponden al borrador vigente.'
          : 'El cronograma no está confirmado en el Paso 3; se muestran las actividades base del snapshot.',
    });
  }
  if (teamSource.status !== 'CONFIRMED') {
    globalIssues.push({
      severity: 'warning',
      code: 'NO_CONFIRMED_TEAM',
      message:
        teamSource.status === 'DRAFT_ONLY'
          ? 'Hay un borrador de equipo sin confirmar en el Paso 2; las asignaciones RACI se previsualizan desde el borrador.'
          : 'El equipo no ha sido confirmado en el Paso 2; la matriz RACI muestra roles metodológicos pendientes de asignación.',
    });
  }
  if (teamSource.revalidationRequired) {
    globalIssues.push({
      severity: 'warning',
      code: 'TEAM_REVALIDATION_REQUIRED',
      message: teamSource.revalidationReasons[0] ?? 'El equipo confirmado requiere revalidación en el Paso 2.',
    });
  }
  if (unmatchedActivityCodes.length > 0) {
    globalIssues.push({
      severity: 'warning',
      code: 'UNMATCHED_PLANNING_ACTIVITIES',
      message: `Hay actividades que referencian entregables fuera del snapshot vigente (${unmatchedActivityCodes.join(', ')}).`,
    });
  }
  if (officialDeliverables.some((d) => !matchedOfficialIds.has(d.id)) && snapshot) {
    globalIssues.push({
      severity: 'warning',
      code: 'OFFICIAL_OUTSIDE_SNAPSHOT',
      message: 'Existen entregables oficiales en base de datos que no figuran en el snapshot metodológico actual.',
    });
  }

  const allPhases = [
    ...snapshotPhaseMap.values(),
    ...officialPhases
      .filter((op) => !snapshotPhaseMap.has(op.phase_code))
      .map((op) => ({
        code: op.phase_code,
        name: op.name,
        startDate: normalizeDate(op.start_date),
        endDate: normalizeDate(op.end_date),
      })),
  ];

  const suggestedEcs: SuggestedEcsDirectoryItem[] = (snapshot?.suggestedEcsSnapshot ?? []).map((raw, idx) => {
    const item = raw as {
      id?: string;
      ecsCode?: string;
      name?: string;
      type?: string;
      defaultPath?: string;
      description?: string;
      originDeliverableCode?: string;
    };
    return {
      id: item.id || item.ecsCode || `suggested-ecs-${idx}`,
      ecsCode: item.ecsCode || `ECS-${idx + 1}`,
      name: item.name || item.ecsCode || `ECS ${idx + 1}`,
      type: item.type || 'DOCUMENTO',
      defaultPath: item.defaultPath || '',
      description: item.description || '',
      originDeliverableCode: item.originDeliverableCode ?? null,
    };
  });

  const normalizedOfficialEcs: OfficialEcsDirectoryItem[] = officialEcs.map((raw) => ({
    id: String(raw.id ?? ''),
    code: String(raw.code ?? ''),
    name: String(raw.name ?? ''),
    itemType: String(raw.item_type ?? raw.itemType ?? 'DOCUMENTO_TECNICO'),
    filePath: String(raw.file_path ?? raw.filePath ?? ''),
    currentLibrary: String(raw.current_library ?? raw.currentLibrary ?? 'TRABAJO'),
    currentVersion: String(raw.current_version ?? raw.currentVersion ?? '1.0.0'),
    isLocked: Boolean(raw.is_locked ?? raw.isLocked),
  }));

  const milestonesCatalog = [
    ...snapshotMilestones.map((ms) => ({
      code: ms.milestoneCode,
      name: ms.milestoneName,
      targetDate: normalizeDate(ms.targetDate),
      isFormalGate: Boolean(ms.isFormalGate),
      phaseCode: ms.phaseCode ?? null,
    })),
    ...officialMilestones
      .filter((om) => !snapshotMilestones.some((ms) => ms.milestoneCode === om.code))
      .map((om) => ({
        code: om.code,
        name: om.title,
        targetDate: normalizeDate(om.target_date),
        isFormalGate: false,
        phaseCode: null,
      })),
  ];

  const activitiesCatalog = placedActivities.map((act) => ({
    code: act.code,
    name: act.name,
    startDate: act.startDate,
    endDate: act.endDate,
    durationDays: act.durationDays,
  }));

  const participantMap = new Map<string, { userId: string; code: string; name: string; profiles: string[]; active: boolean }>();
  for (const acc of accounts) {
    if (!acc.accountActive || !acc.membershipActive) continue;
    const isAssigned = acc.projectAssigned
      || activeLegacyRoles.some((tr) => tr.user_id === acc.id)
      || Boolean(activeRevision?.config.assignments.some((a) => a.userId === acc.id));
    if (isAssigned) {
      participantMap.set(acc.id, {
        userId: acc.id,
        code: acc.code,
        name: acc.name,
        profiles: acc.profiles,
        active: true,
      });
    }
  }

  if (deliverablesConfig?.revalidation.required) {
    globalIssues.push({
      severity: 'warning',
      code: 'DELIVERABLES_REVALIDATION_REQUIRED',
      message: deliverablesConfig.revalidation.reasons[0]
        ?? 'La configuración confirmada de entregables requiere revalidación tras cambios recientes.',
    });
  }

  const confirmedRevision = deliverablesConfig?.confirmed ?? null;
  if (confirmedRevision) {
    const stale = deliverablesConfig?.revalidation.required ?? false;
    const confirmedByUpper = new Map(confirmedRevision.config.items.map(c => [c.code.toUpperCase(), c]));
    const existingUpper = new Set(items.map(i => i.code.toUpperCase()));

    for (const item of items) {
      const conf = confirmedByUpper.get(item.code.toUpperCase());
      if (!conf) continue;
      item.confirmedTraceability = {
        version: confirmedRevision.version ?? 1,
        ecsMode: conf.ecsMode,
        ecsCode: conf.ecsCode || null,
        ecsName: conf.ecsName || null,
        ecsPath: conf.ecsPath || null,
        officialEcsId: conf.officialEcsId,
        activityCodes: conf.activityCodes,
        milestoneCodes: conf.milestoneCodes,
        stale,
      };
      if (stale) {
        item.inconsistencies.push(
          'Referencias desactualizadas respecto a la configuración confirmada (requiere revalidación).',
        );
      }
    }

    for (const conf of confirmedRevision.config.items) {
      if (existingUpper.has(conf.code.toUpperCase())) continue;
      const confPhase = conf.phaseCode
        ? (snapshotPhaseMap.get(conf.phaseCode) ?? {
            code: conf.phaseCode,
            name: officialPhases.find(op => op.phase_code === conf.phaseCode)?.name ?? conf.phaseCode,
            startDate: null,
            endDate: null,
          })
        : { code: null, name: null, startDate: null, endDate: null };
      const confActivities = conf.activityCodes.map(code => {
        const placed = placedActivities.find(a => a.code === code);
        return placed ?? {
          code,
          name: code,
          startDate: conf.dueDate || '',
          endDate: conf.dueDate || '',
          durationDays: 1,
          source: activeActivitySource,
        };
      });
      const confMilestones: DeliverableMilestoneLink[] = conf.milestoneCodes.map(code => {
        const snapMs = snapshotMilestones.find(ms => ms.milestoneCode === code);
        if (snapMs) {
          return {
            code: snapMs.milestoneCode,
            name: snapMs.milestoneName,
            targetDate: normalizeDate(snapMs.targetDate),
            isFormalGate: Boolean(snapMs.isFormalGate),
            source: 'SNAPSHOT',
          };
        }
        return { code, name: code, targetDate: null, isFormalGate: false, source: 'OFFICIAL' };
      });
      const buildSlot = (uid: string, roleId: string, roleName: string): DeliverableRaciSlot[] =>
        uid
          ? [{ roleId, roleName, suggestedProfile: null, assignees: [toAssignee(uid, 'DELIVERABLE_RACI')] }]
          : [];
      const pendingRefs: string[] = [];
      if (confActivities.length === 0) pendingRefs.push('Sin actividades vinculadas en la planificación.');
      if (!conf.accountableUserId) pendingRefs.push('Falta responsable final (A) asignado en el equipo.');
      if (!conf.responsibleUserId) pendingRefs.push('Falta responsable ejecutor (R) asignado en el equipo.');
      pendingRefs.push('Propuesta confirmada aún no materializada como registro oficial.');

      items.push({
        key: conf.key,
        code: conf.code,
        name: conf.name,
        description: conf.description,
        origin: conf.origin,
        requirement: conf.requirement,
        isMandatory: conf.isMandatory,
        ecsType: conf.ecsType,
        officialExpectedType: null,
        suggestedPath: conf.suggestedPath || null,
        phase: confPhase,
        dueDate: conf.dueDate || null,
        officialTargetDate: null,
        activityRange: null,
        activities: confActivities,
        milestones: confMilestones,
        raci: {
          accountable: buildSlot(conf.accountableUserId, 'ACCOUNTABLE', 'Responsable final (A)'),
          responsible: buildSlot(conf.responsibleUserId, 'RESPONSIBLE', 'Ejecutor (R)'),
          consulted: [],
          informed: [],
        },
        officialRecord: null,
        confirmedTraceability: {
          version: confirmedRevision.version ?? 1,
          ecsMode: conf.ecsMode,
          ecsCode: conf.ecsCode || null,
          ecsName: conf.ecsName || null,
          ecsPath: conf.ecsPath || null,
          officialEcsId: conf.officialEcsId,
          activityCodes: conf.activityCodes,
          milestoneCodes: conf.milestoneCodes,
          stale,
        },
        pendingReferences: pendingRefs,
        inconsistencies: stale
          ? ['Referencias desactualizadas respecto a la configuración confirmada (requiere revalidación).']
          : [],
      });
    }
  }

  const summary = {
    total: items.length,
    proposals: items.filter((item) => item.origin !== 'OFFICIAL_ONLY').length,
    mandatory: items.filter((item) => item.isMandatory).length,
    optional: items.filter((item) => item.requirement === 'OPTIONAL').length,
    official: items.filter((item) => item.officialRecord !== null).length,
    pendingRaci: items.filter((item) => item.pendingReferences.some((p) => p.includes('responsable'))).length,
    pendingActivities: items.filter((item) => item.origin !== 'OFFICIAL_ONLY' && item.activities.length === 0).length,
    inconsistent: items.filter((item) => item.inconsistencies.length > 0).length,
  };

  return {
    project: { id: project.id, code: project.code, name: project.name, status: project.status },
    completedSteps,
    readOnly: true,
    canConfigure,
    sources: {
      methodology: methodologySource,
      planning: planningSource,
      team: teamSource,
      officialRecordsCount: officialDeliverables.length,
    },
    phases: allPhases,
    suggestedEcs,
    officialEcs: normalizedOfficialEcs,
    milestonesCatalog,
    activitiesCatalog,
    teamParticipants: [...participantMap.values()],
    deliverablesConfig,
    summary,
    globalIssues,
    items,
  };
}
