import type { CanonicalRoleId } from './auth';
import type { RaciAssignment, RaciRoleType } from './methodology';

export interface TeamDirectoryPerson {
  id: string;
  code: string;
  name: string;
  position: string | null;
  profiles: CanonicalRoleId[];
  accountActive: boolean;
  membershipActive: boolean;
  projectAssigned: boolean;
  competencies: string[] | null;
  roles: { profile?: string; title: string | null }[];
}

export interface TeamDirectoryInvitation {
  id: string;
  channel: 'EMAIL' | 'GITHUB';
  recipient: string;
  intendedProfile: CanonicalRoleId;
  expiresAt: string | null;
}

export interface TeamResponsibility {
  id: string;
  name: string;
  description: string;
  profile: CanonicalRoleId;
  isMandatory?: boolean;
  canBeShared?: boolean;
  raciDefault?: RaciRoleType;
}

export interface TeamDirectoryDeliverable {
  code: string;
  name: string;
  phaseCode: string;
  responsibleRole: string;
  raci: RaciAssignment;
}

export interface TeamDirectoryActivity {
  code: string;
  name: string;
  phaseCode: string;
  deliverableCode: string | null;
}

export interface PersistedTeamAssignment {
  userId: string;
  roleCodes: CanonicalRoleId[];
  functionalTitle: string;
  responsibilityIds: string[];
  customResponsibility: string;
  activityCodes: string[];
  deliverableLinks: { deliverableCode: string; raciRole: RaciRoleType }[];
}

export interface PersistedTeamInvitation {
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
  assignments: PersistedTeamAssignment[];
  invitations: PersistedTeamInvitation[];
  coverage: TeamCoverageSummary;
}

export interface TeamRevision {
  id: string;
  projectId: string;
  snapshotId: string | null;
  planningRevisionId: string | null;
  baseVersion: number;
  version: number | null;
  config: PersistedTeamConfig;
  contentHash: string;
  actorId: string;
  updatedAt: string;
}

export interface TeamRevalidationStatus {
  required: boolean;
  reasons: string[];
}

export interface TeamConfigurationState {
  snapshotId: string | null;
  planningRevisionId: string | null;
  draft: TeamRevision | null;
  confirmed: TeamRevision | null;
  revalidation: TeamRevalidationStatus;
}

export interface SaveTeamDraftInput {
  snapshotId: string | null;
  planningRevisionId: string | null;
  baseVersion: number;
  expectedRevision: string | null;
  assignments: PersistedTeamAssignment[];
  invitations: PersistedTeamInvitation[];
}

export interface ConfirmTeamInput {
  snapshotId: string | null;
  planningRevisionId: string | null;
  draftRevision: string;
}

export interface TeamDirectoryData {
  project: { id: string; code: string; name: string; managerId?: string | null };
  completedSteps: number[];
  methodology?: { snapshotId: string; code: string; version: number } | null;
  members: TeamDirectoryPerson[];
  candidates: TeamDirectoryPerson[];
  invitations: TeamDirectoryInvitation[];
  responsibilities: TeamResponsibility[];
  deliverables?: TeamDirectoryDeliverable[];
  activities?: TeamDirectoryActivity[];
  teamConfig?: TeamConfigurationState | null;
}
