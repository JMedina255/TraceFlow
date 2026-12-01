import type { CanonicalRoleId } from './auth';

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
}

export interface TeamDirectoryData {
  project: { id: string; code: string; name: string };
  completedSteps: number[];
  members: TeamDirectoryPerson[];
  candidates: TeamDirectoryPerson[];
  invitations: TeamDirectoryInvitation[];
  responsibilities: TeamResponsibility[];
}
