import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { CanonicalRoleId } from '../../../common/types/index.js';
import type { MethodologicalRoleSpec, RaciRoleType } from '../mimcp/contracts/methodology-template.contract.js';
import type { ProjectMethodologySnapshotEntity } from '../mimcp/persistence/methodology-persistence.types.js';
import type { ProjectDirectoryAccount } from '../../users/users.repository.js';
import { buildSchedule, originalActivities } from '../planning/shared/schedule.js';
import type { PlanningState, ProjectTeamRoleEntity } from '../project-planning.repository.js';

const OPERATIONAL_ROLES = new Set<CanonicalRoleId>([
  'PU-01', 'PU-02', 'PU-03', 'PU-04', 'PU-05', 'PU-06', 'PU-07',
]);
const REQUESTER_EVAL_CONFLICTS: CanonicalRoleId[] = ['PU-02', 'PU-03', 'PU-04'];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GITHUB_REGEX = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/;

export interface NormalizedTeamAssignment {
  userId: string;
  roleCodes: CanonicalRoleId[];
  functionalTitle: string;
  responsibilityIds: string[];
  customResponsibility: string;
  activityCodes: string[];
  deliverableLinks: { deliverableCode: string; raciRole: RaciRoleType }[];
}

export interface NormalizedTeamInvitation {
  channel: 'EMAIL' | 'GITHUB';
  recipient: string;
  intendedProfile: CanonicalRoleId;
  functionalTitle: string;
  notes: string;
}

export interface TeamCoverageSummary {
  evaluationStatus: 'EVALUATED' | 'NOT_EVALUABLE_NO_METHODOLOGY';
  pendingMandatoryResponsibilities: string[];
  pendingDeliverables: string[];
  coveredActivitiesCount: number;
  totalActivitiesCount: number;
}

export interface PersistedTeamConfig {
  assignments: NormalizedTeamAssignment[];
  invitations: NormalizedTeamInvitation[];
  coverage: TeamCoverageSummary;
}

export interface TeamRevalidationStatus {
  required: boolean;
  reasons: string[];
}

export function validateSodRoleCombination(roles: Iterable<CanonicalRoleId>, label: string): void {
  const roleSet = new Set(roles);
  if (roleSet.has('PU-08')) {
    throw new ForbiddenException(`Violación SoD: ${label} posee o intenta asignar PU-08 (Administración global).`);
  }
  if (roleSet.has('PU-06') && roleSet.has('PU-07')) {
    throw new BadRequestException(`Violación SoD (RN-09): ${label} no puede acumular Desarrollo (PU-06) y Calidad QA (PU-07).`);
  }
  if (roleSet.has('PU-01')) {
    const conflicts = REQUESTER_EVAL_CONFLICTS.filter(code => roleSet.has(code));
    if (conflicts.length > 0) {
      throw new BadRequestException(
        `Violación SoD antiautoevaluación: ${label} no puede combinar Solicitante (PU-01) con ${conflicts.join(', ')}.`,
      );
    }
  }
}

export function validateAndNormalizeTeamConfig(params: {
  snapshot: ProjectMethodologySnapshotEntity | null;
  planning: PlanningState | null;
  managerId: string | null;
  accounts: ProjectDirectoryAccount[];
  assignments: NormalizedTeamAssignment[];
  invitations: NormalizedTeamInvitation[];
}): { config: PersistedTeamConfig; hash: string } {
  const { snapshot, planning, managerId, accounts } = params;
  const accountById = new Map(accounts.map(account => [account.id, account]));
  const seenUsers = new Set<string>();
  const respHolders = new Map<string, string[]>();
  const deliverableAccountable = new Map<string, string[]>();
  const deliverableResponsible = new Map<string, string[]>();
  const coveredActivities = new Set<string>();

  const rolesSnapshot = (snapshot?.rolesSnapshot ?? []) as unknown as MethodologicalRoleSpec[];
  const responsibilitiesById = new Map(rolesSnapshot.map(role => [role.roleIdentifier, role]));
  const deliverablesSnapshot = (snapshot?.deliverablesSnapshot ?? []) as unknown as {
    deliverableCode: string; deliverableName: string;
  }[];
  const deliverablesByCode = new Map(deliverablesSnapshot.map(item => [item.deliverableCode, item]));
  const rawActivities = snapshot
    ? (planning?.confirmed?.activities ?? planning?.draft?.activities ?? originalActivities(buildSchedule({
      parameters: snapshot.parameters, phases: snapshot.phasesSnapshot,
      cycles: snapshot.cyclesSnapshot ?? undefined, wbs: snapshot.wbsSnapshot,
    })))
    : [];
  const validActivities = new Set(rawActivities.map(item => item.code));

  const normalizedAssignments: NormalizedTeamAssignment[] = [];
  for (const raw of params.assignments) {
    if (seenUsers.has(raw.userId)) {
      throw new BadRequestException(`Integrante duplicado en la configuración del equipo (${raw.userId}).`);
    }
    seenUsers.add(raw.userId);
    const account = accountById.get(raw.userId);
    if (!account) {
      throw new ForbiddenException(`Violación DA-06: el usuario '${raw.userId}' no pertenece a la organización del proyecto.`);
    }
    if (!account.accountActive) {
      throw new BadRequestException(`El usuario '${account.code}' no se encuentra activo en el sistema.`);
    }
    if (!account.membershipActive) {
      throw new ForbiddenException(`Violación DA-06: la membresía organizacional de '${account.code}' está suspendida.`);
    }

    const seenRoleCodes = new Set<CanonicalRoleId>();
    const roleCodes: CanonicalRoleId[] = [];
    for (const code of raw.roleCodes) {
      if (seenRoleCodes.has(code)) {
        throw new BadRequestException(`Rol duplicado '${code}' para el integrante '${account.code}'.`);
      }
      seenRoleCodes.add(code);
      if (code === 'PU-08') {
        throw new ForbiddenException(`Violación SoD: no se puede asignar PU-08 al integrante '${account.code}'.`);
      }
      if (!OPERATIONAL_ROLES.has(code)) {
        throw new BadRequestException(`El rol '${code}' no es asignable como rol operativo del proyecto (solo PU-01..PU-07).`);
      }
      if (!account.profiles.includes(code)) {
        throw new ForbiddenException(
          `El usuario '${account.code}' no posee el perfil efectivo '${code}' en su cuenta; esta configuración no concede privilegios automáticamente.`,
        );
      }
      roleCodes.push(code);
    }

    if (account.profiles.includes('PU-08') && roleCodes.length > 0) {
      throw new ForbiddenException(`Violación SoD: la cuenta administrativa PU-08 ('${account.code}') no puede operar en proyectos.`);
    }
    validateSodRoleCombination(roleCodes, account.code);

    const isProjectManager = Boolean(managerId && account.id === managerId && account.profiles.includes('PU-09'));
    const responsibilityIds = [...new Set(raw.responsibilityIds)].sort();
    const activityCodes = [...new Set(raw.activityCodes)].sort();
    const deliverableLinks = raw.deliverableLinks
      .map(link => ({ deliverableCode: link.deliverableCode, raciRole: link.raciRole }))
      .sort((a, b) => a.deliverableCode.localeCompare(b.deliverableCode));

    if (!snapshot && (responsibilityIds.length > 0 || activityCodes.length > 0 || deliverableLinks.length > 0)) {
      throw new BadRequestException('No existe metodología confirmada para vincular responsabilidades, actividades o matriz RACI.');
    }

    for (const respId of responsibilityIds) {
      const spec = responsibilitiesById.get(respId);
      if (!spec) {
        throw new BadRequestException(`La responsabilidad metodológica '${respId}' no pertenece al snapshot vigente.`);
      }
      if (spec.suggestedScmProfile === 'PU-09' && !isProjectManager) {
        throw new ForbiddenException(
          `La responsabilidad '${spec.roleName}' (PU-09) está reservada al responsable Jefe de Proyecto vigente.`,
        );
      }
      respHolders.set(respId, [...(respHolders.get(respId) ?? []), account.name]);
    }

    for (const actCode of activityCodes) {
      if (!validActivities.has(actCode)) {
        throw new BadRequestException(`La actividad '${actCode}' no pertenece a la planificación vigente.`);
      }
      coveredActivities.add(actCode);
    }

    const seenDeliverables = new Set<string>();
    for (const link of deliverableLinks) {
      if (!deliverablesByCode.has(link.deliverableCode)) {
        throw new BadRequestException(`El entregable '${link.deliverableCode}' no pertenece al snapshot vigente.`);
      }
      if (seenDeliverables.has(link.deliverableCode)) {
        throw new BadRequestException(`Vínculo RACI duplicado para el entregable '${link.deliverableCode}' en '${account.code}'.`);
      }
      seenDeliverables.add(link.deliverableCode);
      if (link.raciRole === 'ACCOUNTABLE') {
        deliverableAccountable.set(link.deliverableCode, [...(deliverableAccountable.get(link.deliverableCode) ?? []), account.name]);
      }
      if (link.raciRole === 'RESPONSIBLE') {
        deliverableResponsible.set(link.deliverableCode, [...(deliverableResponsible.get(link.deliverableCode) ?? []), account.name]);
      }
    }

    normalizedAssignments.push({
      userId: account.id,
      roleCodes,
      functionalTitle: (raw.functionalTitle ?? '').trim(),
      responsibilityIds,
      customResponsibility: (raw.customResponsibility ?? '').trim(),
      activityCodes,
      deliverableLinks,
    });
  }

  for (const spec of rolesSnapshot) {
    const holders = respHolders.get(spec.roleIdentifier) ?? [];
    if (!spec.canBeShared && holders.length > 1) {
      throw new BadRequestException(`Duplicidad en responsabilidad única '${spec.roleName}': asignada a ${holders.join(', ')}.`);
    }
  }
  for (const [delivCode, holders] of deliverableAccountable.entries()) {
    if (holders.length > 1) {
      throw new BadRequestException(`Duplicidad RACI en '${delivCode}': más de un responsable final (A).`);
    }
  }

  const seenInvitations = new Set<string>();
  const normalizedInvitations: NormalizedTeamInvitation[] = [];
  for (const inv of params.invitations) {
    if (inv.intendedProfile === 'PU-08') {
      throw new ForbiddenException('Prohibición de seguridad (MVP-H01): no está permitido asignar PU-08 mediante invitaciones.');
    }
    if (!OPERATIONAL_ROLES.has(inv.intendedProfile)) {
      throw new BadRequestException(`El perfil previsto '${inv.intendedProfile}' de la invitación debe estar entre PU-01 y PU-07.`);
    }
    let recipient = inv.recipient.trim();
    if (inv.channel === 'EMAIL') {
      recipient = recipient.toLowerCase();
      if (!EMAIL_REGEX.test(recipient)) {
        throw new BadRequestException(`El correo de invitación '${inv.recipient}' no es válido.`);
      }
    } else {
      recipient = recipient.replace(/^@/, '');
      if (!GITHUB_REGEX.test(recipient)) {
        throw new BadRequestException(`El usuario de GitHub '${inv.recipient}' no es válido.`);
      }
    }
    const key = `${inv.channel}:${recipient.toLowerCase()}:${inv.intendedProfile}`;
    if (seenInvitations.has(key)) {
      throw new BadRequestException(`Invitación duplicada para '${recipient}' (${inv.intendedProfile}).`);
    }
    seenInvitations.add(key);
    normalizedInvitations.push({
      channel: inv.channel,
      recipient,
      intendedProfile: inv.intendedProfile,
      functionalTitle: (inv.functionalTitle ?? '').trim(),
      notes: (inv.notes ?? '').trim(),
    });
  }

  const hasAnyEffectiveMember = normalizedAssignments.some(item =>
    item.roleCodes.length > 0 || (managerId && item.userId === managerId && (item.responsibilityIds.length > 0 || item.deliverableLinks.length > 0)),
  );
  if (!hasAnyEffectiveMember && normalizedInvitations.length === 0) {
    throw new BadRequestException('Debes asignar al menos un integrante elegible o registrar una invitación pendiente.');
  }

  normalizedAssignments.sort((a, b) => a.userId.localeCompare(b.userId));
  normalizedInvitations.sort((a, b) =>
    `${a.channel}:${a.recipient}:${a.intendedProfile}`.localeCompare(`${b.channel}:${b.recipient}:${b.intendedProfile}`),
  );

  const coverage: TeamCoverageSummary = snapshot
    ? {
      evaluationStatus: 'EVALUATED',
      pendingMandatoryResponsibilities: rolesSnapshot
        .filter(spec => spec.isMandatory && (respHolders.get(spec.roleIdentifier)?.length ?? 0) === 0)
        .map(spec => spec.roleName),
      pendingDeliverables: [...deliverablesByCode.values()]
        .filter(item =>
          (deliverableResponsible.get(item.deliverableCode)?.length ?? 0) === 0
          || (deliverableAccountable.get(item.deliverableCode)?.length ?? 0) === 0)
        .map(item => item.deliverableName),
      coveredActivitiesCount: validActivities.size === 0 ? 0 : [...validActivities].filter(code => coveredActivities.has(code)).length,
      totalActivitiesCount: validActivities.size,
    }
    : {
      evaluationStatus: 'NOT_EVALUABLE_NO_METHODOLOGY',
      pendingMandatoryResponsibilities: [],
      pendingDeliverables: [],
      coveredActivitiesCount: 0,
      totalActivitiesCount: 0,
    };

  const config: PersistedTeamConfig = {
    assignments: normalizedAssignments,
    invitations: normalizedInvitations,
    coverage,
  };
  const planningRevisionId = planning?.confirmed?.id ?? planning?.draft?.id ?? null;
  const canonicalJson = (value: unknown): string => {
    if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
    if (value && typeof value === 'object') {
      const entries = Object.entries(value as Record<string, unknown>)
        .filter(([, val]) => val !== undefined)
        .sort(([a], [b]) => a.localeCompare(b));
      return `{${entries.map(([key, val]) => `${JSON.stringify(key)}:${canonicalJson(val)}`).join(',')}}`;
    }
    return JSON.stringify(value);
  };
  const hash = createHash('sha256')
    .update(canonicalJson([snapshot?.id ?? null, planningRevisionId, config]))
    .digest('hex');
  return { config, hash };
}

export function evaluateTeamRevalidation(params: {
  confirmed: { snapshotId: string | null; planningRevisionId: string | null; config: PersistedTeamConfig } | null;
  currentSnapshotId: string | null;
  currentPlanningRevisionId: string | null;
  accounts: ProjectDirectoryAccount[];
  teamRoles: ProjectTeamRoleEntity[];
}): TeamRevalidationStatus {
  const { confirmed, currentSnapshotId, currentPlanningRevisionId, accounts, teamRoles } = params;
  if (!confirmed) return { required: false, reasons: [] };

  const reasons: string[] = [];
  if (confirmed.snapshotId !== currentSnapshotId) {
    reasons.push('La metodología vigente del proyecto cambió respecto a la confirmación del equipo.');
  }
  if (confirmed.planningRevisionId !== currentPlanningRevisionId) {
    reasons.push('La planificación vigente cambió respecto a la confirmación del equipo.');
  }

  const accountById = new Map(accounts.map(item => [item.id, item]));
  const activeProjectRoles = new Set(
    teamRoles.filter(item => item.status === 'ACTIVE').map(item => `${item.user_id}:${item.role_code}`),
  );
  for (const item of confirmed.config.assignments) {
    const account = accountById.get(item.userId);
    if (!account || !account.accountActive || !account.membershipActive) {
      reasons.push(`Cambio de estado o membresía organizacional de un integrante confirmado (${item.userId}).`);
      break;
    }
    const lostProfile = item.roleCodes.some(code => !account.profiles.includes(code));
    const lostAssignment = item.roleCodes.some(code => !activeProjectRoles.has(`${item.userId}:${code}`));
    if (lostProfile || lostAssignment) {
      reasons.push(`Cambio de permisos o asignación de rol en el equipo confirmado (${account.code}).`);
      break;
    }
  }

  return { required: reasons.length > 0, reasons };
}
