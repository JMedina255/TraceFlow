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

export interface TeamDirectoryData {
  project: { id: string; code: string; name: string };
  completedSteps: number[];
  methodology?: { snapshotId: string; code: string; version: number } | null;
  members: TeamDirectoryPerson[];
  candidates: TeamDirectoryPerson[];
  invitations: TeamDirectoryInvitation[];
  responsibilities: TeamResponsibility[];
  deliverables?: TeamDirectoryDeliverable[];
  activities?: TeamDirectoryActivity[];
}
