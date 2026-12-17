import { CANONICAL_ROLES } from '../../types/auth';
import type { CanonicalRoleId } from '../../types/auth';
import type { RaciRoleType } from '../../types/methodology';
import type {
  PersistedTeamAssignment,
  PersistedTeamInvitation,
  SaveTeamDraftInput,
  TeamDirectoryActivity,
  TeamDirectoryData,
  TeamDirectoryDeliverable,
  TeamDirectoryPerson,
  TeamResponsibility,
  TeamRevision,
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
  category: 'eligibility' | 'duplicity' | 'sod' | 'coverage' | 'raci' | 'invitation';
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

export type CoverageEvaluationStatus = 'NOT_EVALUABLE_NO_METHODOLOGY' | 'PENDING_COVERAGE' | 'COVERED';

export interface TeamValidationSummary {
  diagnostics: TeamDiagnostic[];
  errors: TeamDiagnostic[];
  warnings: TeamDiagnostic[];
  coverageStatus: CoverageEvaluationStatus;
  pendingMandatoryResponsibilities: TeamResponsibility[];
  pendingOptionalResponsibilities: TeamResponsibility[];
  coveredActivityCodes: string[];
  pendingActivityCodes: string[];
  deliverableCoverage: DeliverableCoverageRow[];
}

const REQUESTER_EVAL_CONFLICTS: CanonicalRoleId[] = ['PU-02', 'PU-03', 'PU-04'];
const OPERATIONAL_SET = new Set<string>(PROJECT_ASSIGNABLE_ROLES);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GITHUB_REGEX = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/;

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

/**
 * Determina si la persona corresponde al Jefe de Proyecto (PU-09) responsable vigente del proyecto.
 */
export function isProjectManagerPerson(person: TeamDirectoryPerson, directory: TeamDirectoryData): boolean {
  return Boolean(
    directory.project.managerId
    && person.id === directory.project.managerId
    && person.profiles.includes('PU-09'),
  );
}

/**
 * Devuelve el único rol operativo elegible (PU-01..PU-07) si la persona cuenta
 * exactamente con un perfil operativo activo (sin PU-08 y con cuenta/membresía activa).
 */
export function getSingleEligibleOperationalRole(person: TeamDirectoryPerson): CanonicalRoleId | null {
  if (!person.accountActive || !person.membershipActive || person.profiles.includes('PU-08')) {
    return null;
  }
  const eligible = uniqueStrings(
    person.profiles.filter((code) => OPERATIONAL_SET.has(code)),
  ) as CanonicalRoleId[];
  return eligible.length === 1 ? eligible[0] : null;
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
 * Al seleccionar un candidato nuevo con un único perfil operativo elegible,
 * prepropone ese rol en el borrador en memoria sujeto a confirmación manual.
 */
export function createCandidateSelectionDraft(person: TeamDirectoryPerson): TeamRoleDraft {
  const base = createInitialTeamDraft(person);
  if (base.assignedRoles.length > 0) return base;
  const singleRole = getSingleEligibleOperationalRole(person);
  if (!singleRole) return base;
  return {
    ...base,
    assignedRoles: [singleRole],
    functionalTitle: base.functionalTitle || CANONICAL_ROLES[singleRole]?.label || '',
  };
}

export function hydrateTeamFromRevision(
  directory: TeamDirectoryData,
  revision: TeamRevision | null | undefined,
): {
  selectedIds: string[];
  drafts: Record<string, TeamRoleDraft>;
  invitations: PersistedTeamInvitation[];
} {
  if (!revision) {
    return { selectedIds: [], drafts: {}, invitations: [] };
  }
  const candidateIds = new Set(directory.candidates.map(item => item.id));
  const selectedIds: string[] = [];
  const drafts: Record<string, TeamRoleDraft> = {};
  for (const item of revision.config.assignments) {
    if (candidateIds.has(item.userId)) selectedIds.push(item.userId);
    drafts[item.userId] = {
      userId: item.userId,
      assignedRoles: [...item.roleCodes],
      functionalTitle: item.functionalTitle ?? '',
      responsibilityIds: [...item.responsibilityIds],
      customResponsibility: item.customResponsibility ?? '',
      activityCodes: [...item.activityCodes],
      deliverableLinks: item.deliverableLinks.map(link => ({ ...link })),
    };
  }
  const invitations = revision.version === null
    ? revision.config.invitations.map(item => ({ ...item }))
    : [];
  return { selectedIds, drafts, invitations };
}

export function serializeTeamDraftPayload(
  directory: TeamDirectoryData,
  participants: TeamDirectoryPerson[],
  drafts: Record<string, TeamRoleDraft>,
  invitations: PersistedTeamInvitation[],
): SaveTeamDraftInput {
  const assignments: PersistedTeamAssignment[] = [];
  for (const person of participants) {
    const draft = drafts[person.id] ?? createInitialTeamDraft(person);
    const hasContent = draft.assignedRoles.length > 0
      || draft.responsibilityIds.length > 0
      || draft.deliverableLinks.length > 0
      || draft.activityCodes.length > 0
      || Boolean(draft.customResponsibility.trim());
    if (!hasContent && isProjectManagerPerson(person, directory)) continue;
    assignments.push({
      userId: person.id,
      roleCodes: [...draft.assignedRoles],
      functionalTitle: draft.functionalTitle.trim(),
      responsibilityIds: uniqueStrings(draft.responsibilityIds),
      customResponsibility: draft.customResponsibility.trim(),
      activityCodes: uniqueStrings(draft.activityCodes),
      deliverableLinks: draft.deliverableLinks.map(item => ({ ...item })),
    });
  }
  return {
    snapshotId: directory.teamConfig?.snapshotId ?? directory.methodology?.snapshotId ?? null,
    planningRevisionId: directory.teamConfig?.planningRevisionId ?? null,
    baseVersion: directory.teamConfig?.confirmed?.version ?? 0,
    expectedRevision: directory.teamConfig?.draft?.id ?? null,
    assignments,
    invitations: invitations.map(item => ({ ...item })),
  };
}

/**
 * Compara si la configuración temporal en memoria difiere del estado base de la vista.
 */
export function hasTeamDraftChanges(
  participants: TeamDirectoryPerson[],
  drafts: Record<string, TeamRoleDraft>,
  baselines: Record<string, TeamRoleDraft>,
  invitations: PersistedTeamInvitation[] = [],
  baselineInvitations: PersistedTeamInvitation[] = [],
): boolean {
  if (JSON.stringify(invitations) !== JSON.stringify(baselineInvitations)) return true;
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
 * Reconoce la responsabilidad PU-09 del responsable del proyecto sin conceder perfiles globales.
 */
export function suggestMimcpConfigForPerson(
  person: TeamDirectoryPerson,
  directory: TeamDirectoryData,
  currentDraft: TeamRoleDraft,
): TeamRoleDraft {
  const effectiveOperational = person.profiles.filter(code => OPERATIONAL_SET.has(code));
  const referenceRoles: CanonicalRoleId[] = [
    ...(currentDraft.assignedRoles.length > 0 ? currentDraft.assignedRoles : effectiveOperational),
    ...(isProjectManagerPerson(person, directory) ? (['PU-09'] as CanonicalRoleId[]) : []),
  ];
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
  directory: TeamDirectoryData,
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
  const isManagerOnly = isProjectManagerPerson(person, directory)
    || (person.projectAssigned && person.profiles.length > 0 && person.profiles.every(code => code === 'PU-09'));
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

function validateInvitations(
  directory: TeamDirectoryData,
  invitations: PersistedTeamInvitation[],
  diagnostics: TeamDiagnostic[],
): void {
  const existingKeys = new Set(directory.invitations.map(item =>
    `${item.channel}:${item.recipient.toLowerCase()}:${item.intendedProfile}`,
  ));
  const seenKeys = new Set<string>();
  for (const inv of invitations) {
    if (inv.intendedProfile === 'PU-08') {
      diagnostics.push({
        id: `inv-pu08-${inv.recipient}`, severity: 'error', category: 'invitation',
        message: `Invitación a ${inv.recipient}: PU-08 está prohibido en invitaciones (MVP-H01).`,
      });
    } else if (!OPERATIONAL_SET.has(inv.intendedProfile)) {
      diagnostics.push({
        id: `inv-role-${inv.recipient}`, severity: 'error', category: 'invitation',
        message: `Invitación a ${inv.recipient}: el perfil previsto debe estar entre PU-01 y PU-07.`,
      });
    }
    const clean = inv.channel === 'EMAIL' ? inv.recipient.trim().toLowerCase() : inv.recipient.trim().replace(/^@/, '');
    const valid = inv.channel === 'EMAIL' ? EMAIL_REGEX.test(clean) : GITHUB_REGEX.test(clean);
    if (!valid) {
      diagnostics.push({
        id: `inv-fmt-${inv.recipient}`, severity: 'error', category: 'invitation',
        message: `Invitación (${inv.channel}): destinatario «${inv.recipient}» con formato inválido.`,
      });
    }
    const key = `${inv.channel}:${clean.toLowerCase()}:${inv.intendedProfile}`;
    if (seenKeys.has(key) || existingKeys.has(key)) {
      diagnostics.push({
        id: `inv-dup-${key}`, severity: 'error', category: 'duplicity',
        message: `Invitación duplicada para «${clean}» con perfil ${inv.intendedProfile}.`,
      });
    }
    seenKeys.add(key);
  }
}

/**
 * Valida elegibilidad de perfiles, duplicidades, segregación de funciones (SoD),
 * invitaciones pendientes y cobertura evaluable vs no evaluable.
 */
export function validateTeamConfiguration(
  directory: TeamDirectoryData,
  participants: TeamDirectoryPerson[],
  draftsByUserId: Record<string, TeamRoleDraft>,
  invitations: PersistedTeamInvitation[] = [],
): TeamValidationSummary {
  const diagnostics: TeamDiagnostic[] = [];
  const responsibilitiesById = new Map(directory.responsibilities.map(item => [item.id, item]));
  const responsibilityHolders = new Map<string, string[]>();
  const coveredActivities = new Set<string>();
  const deliverableLinksByCode = new Map<string, { userName: string; userId: string; raciRole: RaciRoleType }[]>();

  for (const person of participants) {
    const draft = draftsByUserId[person.id] ?? createInitialTeamDraft(person);
    const isManager = isProjectManagerPerson(person, directory);
    validatePersonEligibilityAndSod(person, directory, draft, diagnostics);

    for (const respId of uniqueStrings(draft.responsibilityIds)) {
      const resp = responsibilitiesById.get(respId);
      if (!resp) continue;
      responsibilityHolders.set(respId, [...(responsibilityHolders.get(respId) ?? []), person.name]);
      if (resp.profile === 'PU-09') {
        if (!isManager) {
          diagnostics.push({
            id: `elig-pu09-${person.id}-${respId}`, severity: 'error', category: 'eligibility', userId: person.id,
            message: `${person.name}: «${resp.name}» (PU-09) corresponde únicamente al Jefe de Proyecto responsable.`,
          });
        }
      } else if (draft.assignedRoles.length > 0 && !draft.assignedRoles.includes(resp.profile)) {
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

  validateInvitations(directory, invitations, diagnostics);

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

  const hasMethodology = Boolean(directory.methodology || directory.responsibilities.length || deliverables.length);
  const coverageStatus: CoverageEvaluationStatus = !hasMethodology
    ? 'NOT_EVALUABLE_NO_METHODOLOGY'
    : pendingMandatoryResponsibilities.length > 0 || deliverableCoverage.some(row => row.missingPrimary)
      ? 'PENDING_COVERAGE'
      : 'COVERED';

  return {
    diagnostics,
    errors: diagnostics.filter(item => item.severity === 'error'),
    warnings: diagnostics.filter(item => item.severity === 'warning'),
    coverageStatus,
    pendingMandatoryResponsibilities,
    pendingOptionalResponsibilities,
    coveredActivityCodes,
    pendingActivityCodes,
    deliverableCoverage,
  };
}
