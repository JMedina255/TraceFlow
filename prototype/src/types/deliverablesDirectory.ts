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

export interface ConfirmedDeliverableTraceability {
  version: number;
  ecsMode: 'NONE' | 'SUGGESTED' | 'OFFICIAL' | 'NEW_CANDIDATE';
  ecsCode: string | null;
  ecsName: string | null;
  ecsPath: string | null;
  officialEcsId: string | null;
  activityCodes: string[];
  milestoneCodes: string[];
  stale: boolean;
}

export interface DeliverableConfigItem {
  key: string;
  code: string;
  name: string;
  description: string;
  origin: DeliverableDirectoryOrigin;
  requirement: DeliverableRequirementTier;
  isMandatory: boolean;
  ecsType: string;
  phaseCode: string;
  dueDate: string;
  suggestedPath: string;
  milestoneCodes: string[];
  activityCodes: string[];
  accountableUserId: string;
  responsibleUserId: string;
  ecsMode: 'NONE' | 'SUGGESTED' | 'OFFICIAL' | 'NEW_CANDIDATE';
  ecsCode: string;
  ecsName: string;
  ecsItemType: string;
  ecsPath: string;
  officialEcsId: string | null;
  officialDeliverableId: string | null;
}

export interface DeliverablesRevision {
  id: string;
  projectId: string;
  snapshotId: string | null;
  planningRevisionId: string | null;
  teamRevisionId: string | null;
  baseVersion: number;
  version: number | null;
  config: {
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
  };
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

export interface SaveDeliverablesDraftInput {
  snapshotId: string | null;
  planningRevisionId: string | null;
  teamRevisionId: string | null;
  baseVersion: number;
  expectedRevision: string | null;
  items: DeliverableConfigItem[];
}

export interface ConfirmDeliverablesInput {
  snapshotId: string | null;
  planningRevisionId: string | null;
  teamRevisionId: string | null;
  draftRevision: string;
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
  confirmedTraceability?: ConfirmedDeliverableTraceability | null;
  pendingReferences: string[];
  inconsistencies: string[];
}

export interface DeliverablesDirectoryData {
  project: { id: string; code: string; name: string; status: string };
  completedSteps: number[];
  readOnly: true;
  canConfigure?: boolean;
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
  suggestedEcs?: SuggestedEcsDirectoryItem[];
  officialEcs?: OfficialEcsDirectoryItem[];
  milestonesCatalog?: { code: string; name: string; targetDate: string | null; isFormalGate: boolean; phaseCode: string | null }[];
  activitiesCatalog?: { code: string; name: string; startDate: string; endDate: string; durationDays: number }[];
  teamParticipants?: { userId: string; code: string; name: string; profiles: string[]; active: boolean }[];
  deliverablesConfig?: DeliverablesConfigurationState | null;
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
