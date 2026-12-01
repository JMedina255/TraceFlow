import type { CanonicalRoleId } from '../../types/auth';
import type { RaciRoleType } from '../../types/methodology';
import type {
  TeamDirectoryActivity,
  TeamDirectoryData,
  TeamDirectoryDeliverable,
  TeamDirectoryPerson,
  TeamResponsibility,
} from '../../types/teamDirectory';

export const PROJECT_ASSIGNABLE_ROLES: CanonicalRoleId[] = [
  'PU-01', 'PU-02', 'PU-03', 'PU-04', 'PU-05', 'PU-06', 'PU-07',
];

export const RACI_LABELS: Record<RaciRoleType, string> = {
  RESPONSIBLE: 'R · Ejecuta',
  ACCOUNTABLE: 'A · Responsable final',
  CONSULTED: 'C · Consultado',
  INFORMED: 'I · Informado',
};

export interface DeliverableRaciLink {
  deliverableCode: string;
  raciRole: RaciRoleType;
}

export interface TeamRoleDraft {
  userId: string;
  assignedRoles: CanonicalRoleId[];
  functionalTitle: string;
  responsibilityIds: string[];
  customResponsibility: string;
  activityCodes: string[];
  deliverableLinks: DeliverableRaciLink[];
}

export interface TeamDiagnostic {
  id: string;
  severity: 'error' | 'warning';
  category: 'eligibility' | 'duplicity' | 'sod' | 'coverage' | 'raci';
  userId?: string;
  message: string;
}

export interface DeliverableCoverageRow {
  deliverable: TeamDirectoryDeliverable;
  responsible: string[];
  accountable: string[];
  consulted: string[];
  informed: string[];
  missingPrimary: boolean;
  duplicateAccountable: boolean;
}

export interface TeamValidationSummary {
  diagnostics: TeamDiagnostic[];
  errors: TeamDiagnostic[];
  warnings: TeamDiagnostic[];
  pendingMandatoryResponsibilities: TeamResponsibility[];
  pendingOptionalResponsibilities: TeamResponsibility[];
  coveredActivityCodes: string[];
  pendingActivityCodes: string[];
  deliverableCoverage: DeliverableCoverageRow[];
}

const REQUESTER_EVAL_CONFLICTS: CanonicalRoleId[] = ['PU-02', 'PU-03', 'PU-04'];
const OPERATIONAL_SET = new Set<string>(PROJECT_ASSIGNABLE_ROLES);

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

/**
 * Crea el borrador base en memoria para un integrante actual o candidato seleccionado.
 */
export function createInitialTeamDraft(person: TeamDirectoryPerson): TeamRoleDraft {
  const registeredRoles = person.roles
    .map(role => role.profile)
    .filter((code): code is CanonicalRoleId => Boolean(code));
  const titles = uniqueStrings(person.roles.map(role => role.title?.trim() ?? ''));
  return {
    userId: person.id,
    assignedRoles: registeredRoles,
    functionalTitle: titles.join(' · '),
    responsibilityIds: [],
    customResponsibility: '',
    activityCodes: [],
    deliverableLinks: [],
  };
}

/**
 * Compara si la configuración temporal en memoria difiere del estado base de la vista.
 */
export function hasTeamDraftChanges(
  participants: TeamDirectoryPerson[],
  drafts: Record<string, TeamRoleDraft>,
  baselines: Record<string, TeamRoleDraft>,
): boolean {
  for (const person of participants) {
    const current = drafts[person.id] ?? createInitialTeamDraft(person);
    const baseline = baselines[person.id] ?? createInitialTeamDraft(person);
    if (JSON.stringify(current) !== JSON.stringify(baseline)) return true;
  }
  return Object.keys(drafts).some(userId => !participants.some(person => person.id === userId));
}

function suggestedRaciForDeliverable(
  deliverable: TeamDirectoryDeliverable,
  responsibilityIds: Set<string>,
): RaciRoleType | null {
  if (responsibilityIds.has(deliverable.raci.accountable)) return 'ACCOUNTABLE';
  if (deliverable.raci.responsible.some(id => responsibilityIds.has(id))
    || responsibilityIds.has(deliverable.responsibleRole)) {
    return 'RESPONSIBLE';
  }
  if (deliverable.raci.consulted.some(id => responsibilityIds.has(id))) return 'CONSULTED';
  if (deliverable.raci.informed.some(id => responsibilityIds.has(id))) return 'INFORMED';
  return null;
}

/**
 * Propone responsabilidades, entregables RACI y actividades a partir del snapshot MIMCP vigente.
 * No escribe en servidor ni concede perfiles globales a la cuenta.
 */
export function suggestMimcpConfigForPerson(
  person: TeamDirectoryPerson,
  directory: TeamDirectoryData,
  currentDraft: TeamRoleDraft,
): TeamRoleDraft {
  const effectiveOperational = person.profiles.filter(code => OPERATIONAL_SET.has(code));
  const referenceRoles = currentDraft.assignedRoles.length > 0
    ? currentDraft.assignedRoles
    : effectiveOperational;
  const matchingResponsibilities = directory.responsibilities.filter(item =>
    referenceRoles.includes(item.profile),
  );
  const matchingIds = new Set(matchingResponsibilities.map(item => item.id));
  const deliverables = directory.deliverables ?? [];
  const suggestedLinks: DeliverableRaciLink[] = [];
  const linkedDeliverableCodes = new Set<string>();
  for (const deliverable of deliverables) {
    const raciRole = suggestedRaciForDeliverable(deliverable, matchingIds);
    if (raciRole) {
      suggestedLinks.push({ deliverableCode: deliverable.code, raciRole });
      linkedDeliverableCodes.add(deliverable.code);
    }
  }
  const activities = (directory.activities ?? []).filter(activity =>
    activity.deliverableCode && linkedDeliverableCodes.has(activity.deliverableCode),
  );
  const mergedLinks = [...currentDraft.deliverableLinks];
  for (const link of suggestedLinks) {
    if (!mergedLinks.some(item => item.deliverableCode === link.deliverableCode)) {
      mergedLinks.push(link);
    }
  }
  return {
    ...currentDraft,
    functionalTitle: currentDraft.functionalTitle || matchingResponsibilities[0]?.name || person.position || '',
    responsibilityIds: uniqueStrings([...currentDraft.responsibilityIds, ...matchingIds]),
    activityCodes: uniqueStrings([...currentDraft.activityCodes, ...activities.map(item => item.code)]),
    deliverableLinks: mergedLinks,
  };
}

function validatePersonEligibilityAndSod(
  person: TeamDirectoryPerson,
  draft: TeamRoleDraft,
  diagnostics: TeamDiagnostic[],
): void {
  if (!person.accountActive) {
    diagnostics.push({
      id: `elig-account-${person.id}`, severity: 'error', category: 'eligibility', userId: person.id,
      message: `${person.name}: cuenta suspendida o inactiva; no es elegible para asignaciones.`,
    });
  }
  if (!person.membershipActive) {
    diagnostics.push({
      id: `elig-member-${person.id}`, severity: 'error', category: 'eligibility', userId: person.id,
      message: `${person.name}: membresía organizacional suspendida (DA-06); no es elegible.`,
    });
  }
  const seenRoles = new Set<string>();
  const duplicateRoles = new Set<string>();
  for (const roleCode of draft.assignedRoles) {
    if (seenRoles.has(roleCode)) duplicateRoles.add(roleCode);
    seenRoles.add(roleCode);
    if (!OPERATIONAL_SET.has(roleCode)) {
      diagnostics.push({
        id: `elig-nonop-${person.id}-${roleCode}`, severity: 'error', category: 'eligibility', userId: person.id,
        message: `${person.name}: el perfil ${roleCode} no es asignable como rol operativo de proyecto (solo PU-01..PU-07).`,
      });
    } else if (!person.profiles.includes(roleCode)) {
      diagnostics.push({
        id: `elig-profile-${person.id}-${roleCode}`, severity: 'error', category: 'eligibility', userId: person.id,
        message: `${person.name}: no posee el perfil efectivo ${roleCode} en su cuenta; esta configuración no concede privilegios automáticamente.`,
      });
    }
  }
  for (const dupRole of duplicateRoles) {
    diagnostics.push({
      id: `dup-role-${person.id}-${dupRole}`, severity: 'error', category: 'duplicity', userId: person.id,
      message: `${person.name}: el rol de proyecto ${dupRole} está duplicado en la configuración.`,
    });
  }
  if (person.profiles.includes('PU-08') && draft.assignedRoles.length > 0) {
    diagnostics.push({
      id: `sod-pu08-${person.id}`, severity: 'error', category: 'sod', userId: person.id,
      message: `${person.name}: perfil administrativo global PU-08 incompatible con operación en proyectos (SoD).`,
    });
  }
  const isManagerOnly = person.projectAssigned && person.profiles.length > 0 && person.profiles.every(code => code === 'PU-09');
  if (draft.assignedRoles.length === 0 && !isManagerOnly) {
    diagnostics.push({
      id: `elig-empty-${person.id}`, severity: 'warning', category: 'eligibility', userId: person.id,
      message: `${person.name}: falta definir un rol de proyecto propuesto (PU-01..PU-07).`,
    });
  }
  if (seenRoles.has('PU-06') && seenRoles.has('PU-07')) {
    diagnostics.push({
      id: `sod-dev-qa-${person.id}`, severity: 'error', category: 'sod', userId: person.id,
      message: `${person.name}: incompatibilidad SoD entre Desarrollo (PU-06) y Calidad QA (PU-07) (RN-09).`,
    });
  }
  if (seenRoles.has('PU-01')) {
    const evalConflicts = REQUESTER_EVAL_CONFLICTS.filter(role => seenRoles.has(role));
    if (evalConflicts.length > 0) {
      diagnostics.push({
        id: `sod-req-eval-${person.id}`, severity: 'error', category: 'sod', userId: person.id,
        message: `${person.name}: incompatibilidad SoD antiautoevaluación entre Solicitante (PU-01) y ${evalConflicts.join(', ')}.`,
      });
    }
  }
  if (seenRoles.has('PU-05') && seenRoles.has('PU-06')) {
    diagnostics.push({
      id: `sod-lib-dev-${person.id}`, severity: 'warning', category: 'sod', userId: person.id,
      message: `${person.name}: advertencia SoD entre custodia de biblioteca SCM (PU-05) y desarrollo (PU-06).`,
    });
  }
}

/**
 * Valida elegibilidad de perfiles, duplicidades, segregación de funciones (SoD)
 * y cobertura de responsabilidades, actividades y matriz RACI.
 */
export function validateTeamConfiguration(
  directory: TeamDirectoryData,
  participants: TeamDirectoryPerson[],
  draftsByUserId: Record<string, TeamRoleDraft>,
): TeamValidationSummary {
  const diagnostics: TeamDiagnostic[] = [];
  const responsibilitiesById = new Map(directory.responsibilities.map(item => [item.id, item]));
  const responsibilityHolders = new Map<string, string[]>();
  const coveredActivities = new Set<string>();
  const deliverableLinksByCode = new Map<string, { userName: string; userId: string; raciRole: RaciRoleType }[]>();

  for (const person of participants) {
    const draft = draftsByUserId[person.id] ?? createInitialTeamDraft(person);
    validatePersonEligibilityAndSod(person, draft, diagnostics);

    for (const respId of uniqueStrings(draft.responsibilityIds)) {
      const resp = responsibilitiesById.get(respId);
      if (!resp) continue;
      responsibilityHolders.set(respId, [...(responsibilityHolders.get(respId) ?? []), person.name]);
      if (draft.assignedRoles.length > 0 && !draft.assignedRoles.includes(resp.profile)) {
        diagnostics.push({
          id: `cov-mismatch-${person.id}-${respId}`, severity: 'warning', category: 'coverage', userId: person.id,
          message: `${person.name}: «${resp.name}» sugiere ${resp.profile}, distinto del rol propuesto (${uniqueStrings(draft.assignedRoles).join(', ')}).`,
        });
      }
    }
    for (const activityCode of draft.activityCodes) coveredActivities.add(activityCode);

    const seenDeliverables = new Set<string>();
    for (const link of draft.deliverableLinks) {
      if (seenDeliverables.has(link.deliverableCode)) {
        diagnostics.push({
          id: `dup-deliv-person-${person.id}-${link.deliverableCode}`, severity: 'error', category: 'duplicity', userId: person.id,
          message: `${person.name}: vínculo RACI duplicado para el entregable ${link.deliverableCode}.`,
        });
        continue;
      }
      seenDeliverables.add(link.deliverableCode);
      deliverableLinksByCode.set(link.deliverableCode, [
        ...(deliverableLinksByCode.get(link.deliverableCode) ?? []),
        { userName: person.name, userId: person.id, raciRole: link.raciRole },
      ]);
    }
  }

  const pendingMandatoryResponsibilities: TeamResponsibility[] = [];
  const pendingOptionalResponsibilities: TeamResponsibility[] = [];
  for (const resp of directory.responsibilities) {
    const holders = responsibilityHolders.get(resp.id) ?? [];
    if (holders.length === 0) {
      if (resp.isMandatory === false) pendingOptionalResponsibilities.push(resp);
      else {
        pendingMandatoryResponsibilities.push(resp);
        diagnostics.push({
          id: `cov-pending-${resp.id}`, severity: 'warning', category: 'coverage',
          message: `Responsabilidad metodológica obligatoria pendiente: «${resp.name}» (${resp.profile}).`,
        });
      }
    } else if (resp.canBeShared === false && holders.length > 1) {
      diagnostics.push({
        id: `dup-resp-${resp.id}`, severity: 'error', category: 'duplicity',
        message: `Duplicidad en responsabilidad única «${resp.name}»: asignada a ${holders.join(', ')}.`,
      });
    }
  }

  const deliverables = directory.deliverables ?? [];
  const deliverableCoverage: DeliverableCoverageRow[] = deliverables.map(deliverable => {
    const links = deliverableLinksByCode.get(deliverable.code) ?? [];
    const byRole = (role: RaciRoleType) => links.filter(item => item.raciRole === role).map(item => item.userName);
    const responsible = byRole('RESPONSIBLE');
    const accountable = byRole('ACCOUNTABLE');
    const consulted = byRole('CONSULTED');
    const informed = byRole('INFORMED');
    const missingPrimary = responsible.length === 0 || accountable.length === 0;
    const duplicateAccountable = accountable.length > 1;
    if (duplicateAccountable) {
      diagnostics.push({
        id: `raci-dup-a-${deliverable.code}`, severity: 'error', category: 'raci',
        message: `Duplicidad RACI en «${deliverable.name}»: más de un responsable final (A) (${accountable.join(', ')}).`,
      });
    }
    if (missingPrimary) {
      diagnostics.push({
        id: `raci-pending-${deliverable.code}`, severity: 'warning', category: 'raci',
        message: `Entregable «${deliverable.name}» sin cobertura RACI completa (requiere R y A).`,
      });
    }
    return { deliverable, responsible, accountable, consulted, informed, missingPrimary, duplicateAccountable };
  });

  const allActivities: TeamDirectoryActivity[] = directory.activities ?? [];
  const coveredActivityCodes = allActivities.filter(item => coveredActivities.has(item.code)).map(item => item.code);
  const pendingActivityCodes = allActivities.filter(item => !coveredActivities.has(item.code)).map(item => item.code);

  return {
    diagnostics,
    errors: diagnostics.filter(item => item.severity === 'error'),
    warnings: diagnostics.filter(item => item.severity === 'warning'),
    pendingMandatoryResponsibilities,
    pendingOptionalResponsibilities,
    coveredActivityCodes,
    pendingActivityCodes,
    deliverableCoverage,
  };
}
