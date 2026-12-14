export type GitHubConnectionState =
  | 'NOT_CONFIGURED'
  | 'MOCK'
  | 'AUTHENTICATED'
  | 'INSTALLATION_AVAILABLE'
  | 'INSUFFICIENT_PERMISSIONS'
  | 'CONNECTION_ERROR';

export interface GitHubInstallationDiagnostic {
  installationId: number;
  accountLogin: string;
  accountType: 'Organization' | 'User';
  status: string;
  repositorySelection: string;
  reachable: boolean;
  identityVerified: boolean;
  permissions: Record<string, string>;
  missingPermissions: string[];
  error: string | null;
}

export interface GitHubCapabilityStatus {
  enabled: boolean;
  missingRequirements: string[];
  reason: string;
}

export interface GitHubCapabilitiesMatrix {
  readCatalog: GitHubCapabilityStatus;
  linkRepository: GitHubCapabilityStatus;
  writeOperations: GitHubCapabilityStatus;
  webhooks: GitHubCapabilityStatus;
  projectActivation: GitHubCapabilityStatus;
}

export interface GitHubDiagnosticsData {
  project: {
    id: string;
    code: string;
    name: string;
    organizationId: string | null;
  };
  canConfigure: boolean;
  state: GitHubConnectionState;
  mode: 'live' | 'mock';
  silentFallbackAllowed: false;
  summary: string;
  checkedAt: string;
  credentials: {
    appIdConfigured: boolean;
    privateKeyConfigured: boolean;
    privateKeySource: 'ENV' | 'FILE' | 'NONE';
    webhookSecretConfigured: boolean;
    clientMode: string;
    allowMockEnv: boolean;
  };
  app: {
    verified: boolean;
    slug: string | null;
    name: string | null;
    htmlUrl: string | null;
    installUrl: string | null;
  };
  requiredPermissions: Record<string, 'read' | 'write'>;
  linkRequiredPermissions: Record<string, 'read' | 'write'>;
  capabilities: GitHubCapabilitiesMatrix;
  installations: GitHubInstallationDiagnostic[];
  repository: {
    linked: boolean;
    repoFullName: string | null;
    defaultBranch: string | null;
    visibility: string | null;
    validationStatus: string | null;
    hasPushPermission: boolean;
    capabilities?: GitHubRepositoryCapabilities | null;
    lastValidatedAt: string | null;
    validationErrorMessage: string | null;
  };
  remediationSteps: string[];
}

export const GITHUB_STATE_META: Record<GitHubConnectionState, {
  label: string;
  badgeClass: string;
  panelClass: string;
}> = {
  NOT_CONFIGURED: {
    label: 'No configurado',
    badgeClass: 'border-slate-300 bg-slate-100 text-slate-900',
    panelClass: 'border-slate-200 bg-slate-50',
  },
  MOCK: {
    label: 'Simulado',
    badgeClass: 'border-amber-300 bg-amber-100 text-amber-950',
    panelClass: 'border-amber-200 bg-amber-50/70',
  },
  AUTHENTICATED: {
    label: 'Autenticado',
    badgeClass: 'border-indigo-300 bg-indigo-100 text-indigo-950',
    panelClass: 'border-indigo-200 bg-indigo-50/70',
  },
  INSTALLATION_AVAILABLE: {
    label: 'Instalación disponible',
    badgeClass: 'border-emerald-300 bg-emerald-100 text-emerald-950',
    panelClass: 'border-emerald-200 bg-emerald-50/70',
  },
  INSUFFICIENT_PERMISSIONS: {
    label: 'Permisos insuficientes',
    badgeClass: 'border-orange-300 bg-orange-100 text-orange-950',
    panelClass: 'border-orange-200 bg-orange-50/80',
  },
  CONNECTION_ERROR: {
    label: 'Error de conexión',
    badgeClass: 'border-rose-300 bg-rose-100 text-rose-950',
    panelClass: 'border-rose-200 bg-rose-50/80',
  },
};

export type GitHubRepoEffectiveAccess = 'READ_ONLY' | 'WRITE_PUSH' | 'NO_ACCESS' | 'SIMULATED';

export interface GitHubRepositoryCapabilities {
  branch: string;
  read: boolean;
  writeGranted: boolean;
  canLink: boolean;
  simulatedLink: boolean;
  writeStatus: 'SIMULATED' | 'NOT_GRANTED' | 'NOT_VERIFIED' | 'RESTRICTED' | 'UNAVAILABLE' | 'VERIFIED';
  verifiedOperations: Array<{
    ref: string;
    operation: 'CREATE_REF' | 'DELETE_REF' | 'UPDATE_REF';
    expiresAt: string;
  }>;
}
export type GitHubDirectoryLinkStatus = 'UNLINKED' | 'LINKED_CURRENT' | 'LINKED_OTHER';

export interface GitHubDirectoryRepositoryItem {
  id: number;
  installationId: number;
  name: string;
  fullName: string;
  ownerLogin: string;
  ownerType: string;
  visibility: 'public' | 'private' | 'internal';
  isPrivate: boolean;
  defaultBranch: string;
  htmlUrl: string;
  description: string | null;
  permissions: {
    pull: boolean;
    push: boolean;
    admin: boolean;
  };
  effectiveAccess: GitHubRepoEffectiveAccess;
  capabilities: GitHubRepositoryCapabilities;
  linkStatus: GitHubDirectoryLinkStatus;
  linkedProjectCode: string | null;
  canLinkWithCurrentPermissions: boolean;
}

export interface GitHubDirectoryData {
  project: {
    id: string;
    code: string;
    name: string;
    organizationId: string | null;
  };
  canConfigure: boolean;
  state: GitHubConnectionState;
  mode: 'live' | 'mock';
  silentFallbackAllowed: false;
  summary: string;
  checkedAt: string;
  capabilities: GitHubCapabilitiesMatrix;
  installations: Array<GitHubInstallationDiagnostic & { missingLinkPermissions: string[] }>;
  selectedInstallationId: number | null;
  indicators: {
    totalInstallations: number;
    reachableInstallations: number;
    totalRepositories: number;
    filteredRepositories: number;
    linkedCurrentCount: number;
    linkedOtherCount: number;
    pushReadyCount: number;
    readOnlyCount: number;
  };
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
  items: GitHubDirectoryRepositoryItem[];
  remediationSteps: string[];
}

export interface GitHubBranchesData {
  projectId: string;
  installationId: number;
  repoFullName: string;
  defaultBranch: string;
  pagination: {
    page: number;
    pageSize: number;
    hasMore: boolean;
  };
  branches: Array<{ name: string; commitSha: string; protected: boolean }>;
}

export interface GitHubCollaboratorsData {
  projectId: string;
  installationId: number;
  repoFullName: string;
  pagination: GitHubBranchesData['pagination'];
  collaborators: Array<{
    login: string;
    roleName: string | null;
    permissions: Partial<Record<'pull' | 'triage' | 'push' | 'maintain' | 'admin', boolean>>;
  }>;
}

export interface GitHubLastCommitData {
  projectId: string;
  installationId: number;
  repoFullName: string;
  branch: string;
  sha: string;
  shortMessage: string;
  authorName: string;
  committedAt: string;
  filesCount: number;
}

export type GitStrategyCode = 'GIT_FLOW' | 'GITHUB_FLOW' | 'TRUNK_BASED' | 'SPEC_BRANCH';

export interface GitStrategyContract {
  code: GitStrategyCode;
  label: string;
  description: string;
  defaultPrimaryBranch: string;
  suggestedAdditionalBranches: Array<{
    name: string;
    purpose: 'INTEGRATION' | 'RELEASE' | 'HOTFIX' | 'FEATURE' | 'SPEC' | 'IMPLEMENTATION' | 'AUDIT';
    protected: boolean;
  }>;
  shortLivedRecommended: boolean;
}

export interface GitHubConfigContextEcsReference {
  code: string;
  name: string;
  path: string;
  source: 'OFFICIAL' | 'CONFIRMED_DELIVERABLE' | 'SNAPSHOT';
}

export interface PersistedProposedBranch {
  name: string;
  purpose: 'INTEGRATION' | 'RELEASE' | 'HOTFIX' | 'FEATURE' | 'SPEC' | 'IMPLEMENTATION' | 'AUDIT';
  baseBranch: string;
  protected: boolean;
  ecsPathPrefix: string;
}

export interface PersistedGitHubConfig {
  installationId: number;
  accountLogin: string;
  repoId: number;
  repoOwner: string;
  repoName: string;
  repoFullName: string;
  repoDefaultBranch: string;
  repoVisibility: 'public' | 'private' | 'internal';
  repoPermissions: { pull: boolean; push: boolean; admin: boolean };
  repoEmptyAtEvaluation: boolean;
  existingBranchesSample: string[];
  strategy: GitStrategyCode;
  primaryBranch: string;
  proposedBranches: PersistedProposedBranch[];
  sourceSnapshotId: string | null;
  sourceSnapshotVersion: number | null;
  sourceDeliverablesRevisionId: string | null;
  sourceDeliverablesVersion: number | null;
}

export interface GitHubConfigRevision {
  id: string;
  projectId: string;
  snapshotId: string | null;
  deliverablesRevisionId: string | null;
  githubIntegrationId: string | null;
  baseVersion: number;
  version: number | null;
  installationId: number;
  githubRepoId: number;
  repoFullName: string;
  config: PersistedGitHubConfig;
  contentHash: string;
  actorId: string;
  updatedAt: string;
}

export interface GitHubConfigRevalidation {
  required: boolean;
  status: 'UNCONFIGURED' | 'DRAFT_ONLY' | 'VALID' | 'NEEDS_REVALIDATION' | 'OPERATIONAL_BLOCKED';
  reasons: string[];
  checks: {
    methodologyChanged: boolean;
    deliverablesChanged: boolean;
    permissionsRevoked: boolean;
    repoChangedOrUnavailable: boolean;
    primaryBranchMissing: boolean;
    ecsReferencesChanged: boolean;
    unlinkedIntegration?: boolean;
  };
}

export interface GitHubConfigHistoryEntry {
  id: string;
  version: number;
  baseVersion: number;
  repoFullName: string;
  githubRepoId: number;
  strategy: GitStrategyCode;
  primaryBranch: string;
  proposedBranchesCount: number;
  contentHash: string;
  githubIntegrationId: string | null;
  updatedAt: string;
}

export interface GitHubBranchSyncSummary {
  readOnly: true;
  repoFullName: string;
  primaryBranch: string;
  primaryBranchExistsRemote: boolean;
  proposedTotal: number;
  proposedExistingRemote: number;
  proposedPendingCreation: number;
  branches: Array<{
    name: string;
    purpose: PersistedProposedBranch['purpose'];
    baseBranch: string;
    ecsPathPrefix: string;
    existsRemote: boolean;
  }>;
}

export interface GitHubConfigContextData {
  project: {
    id: string;
    code: string;
    name: string;
    organizationId: string | null;
  };
  canConfigure: boolean;
  readOnlyNotice: string;
  methodology: {
    hasConfirmedSnapshot: boolean;
    snapshotId: string | null;
    snapshotVersion: number | null;
    templateId: string | null;
    templateCode: string | null;
    templateName: string | null;
    suggestedStrategy: GitStrategyCode | null;
    requiresFormalCCB: boolean;
    autoTagPattern: string | null;
    scmDirectories: string[];
  };
  deliverables?: {
    hasConfirmedRevision: boolean;
    revisionId: string | null;
    version: number | null;
  };
  ecsReferences: GitHubConfigContextEcsReference[];
  strategies: GitStrategyContract[];
  persistence?: {
    available: boolean;
    clientMode?: 'live' | 'mock';
    realLinkAccredited?: boolean;
    draft: GitHubConfigRevision | null;
    confirmed: GitHubConfigRevision | null;
    history?: GitHubConfigHistoryEntry[];
    branchSyncSummary?: GitHubBranchSyncSummary | null;
    linkedIntegration: {
      id: string;
      repoFullName: string;
      githubRepoId: number;
      defaultBranch: string;
      installationId: number;
      validationStatus: string;
      hasPushPermission: boolean;
      hasAccreditedWrite: boolean;
      lastValidatedAt: string | null;
      validationErrorMessage: string | null;
    } | null;
    revalidation: GitHubConfigRevalidation;
  };
}

export interface OrganizationInstallationSummary {
  id: string;
  organizationId: string;
  installationId: number;
  accountLogin: string;
  accountType: 'Organization' | 'User';
  targetId: number | null;
  status: string;
  repositorySelection: string;
  permissions: Record<string, string>;
  missingReadPermissions: string[];
  missingLinkPermissions: string[];
  installedBy: string | null;
  installedAt: string;
  updatedAt: string;
  remoteValidated: boolean;
  remoteSuspended: boolean;
  identityVerified: boolean;
  simulatedMode: boolean;
  realInstallationAccredited: boolean;
  error: string | null;
}

export interface ProjectGitHubInstallationsData {
  organization: {
    id: string;
    code: string;
    name: string;
  };
  canRegister: boolean;
  mode: 'live' | 'mock';
  silentFallbackAllowed: false;
  realInstallationAccreditationPossible: boolean;
  summary: string;
  checkedAt: string;
  items: OrganizationInstallationSummary[];
}

export interface RegisterGitHubInstallationData {
  installation: OrganizationInstallationSummary;
  wasIdempotent: boolean;
  simulatedMode: boolean;
  realInstallationAccredited: boolean;
  mode: 'live' | 'mock';
}

export type GitHubEventProcessingStatus = 'PENDING' | 'PROCESSING' | 'PROCESSED' | 'FAILED';

export interface ProjectGitHubEventSummaryItem {
  id: string;
  deliveryId: string;
  eventType: string;
  action: string | null;
  installationId: number;
  githubRepoId: number | null;
  processingStatus: GitHubEventProcessingStatus;
  correlationStatus: 'NONE' | 'AUTORIZADO' | 'PENDIENTE_DE_CORRELACION' | 'OUT_OF_BAND' | 'RECHAZADO';
  attempts: number;
  maxAttempts: number;
  createdAt: string;
  lastAttemptAt: string | null;
  processedAt: string | null;
  errorMessage: string | null;
  payloadSummary: {
    ref: string | null;
    branch: string | null;
    beforeSha: string | null;
    afterSha: string | null;
    commitCount: number;
    repositoryFullName: string | null;
    senderLogin: string | null;
    headCommitMessage: string | null;
  };
  simulatedMode: boolean;
}

export type WebhookReadinessState =
  | 'READY_LIVE'
  | 'BLOCKED_MOCK_MODE'
  | 'MISSING_SECRET'
  | 'NO_ACTIVE_INSTALLATION'
  | 'NO_VALIDATED_REPO';

export interface ProjectGitHubEventsData {
  project: {
    id: string;
    code: string;
    name: string;
    organizationId: string | null;
  };
  mode: 'live' | 'mock';
  silentFallbackAllowed: false;
  checkedAt: string;
  webhookDiagnostics: {
    endpointPath: '/api/v1/github/webhook';
    projectEndpointPath: string;
    webhookSecretConfigured: boolean;
    webhookReadinessState: WebhookReadinessState;
    webhooksOperational: boolean;
    realWebhookAccredited: boolean;
    activeInstallationCount: number;
    linkedRepoFullName: string | null;
    linkedRepoStatus: string | null;
    missingRequirements: string[];
    readOnlyNote: string;
  };
  counts: {
    total: number;
    pending: number;
    processing: number;
    processed: number;
    failed: number;
  };
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
  items: ProjectGitHubEventSummaryItem[];
}
