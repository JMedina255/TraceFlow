import type { GitHubCollaboratorSummary } from './github.entity.js';
import type { RepositoryCapabilities } from './github-capabilities.js';

export type GitHubConnectionState =
  | 'NOT_CONFIGURED'
  | 'MOCK'
  | 'AUTHENTICATED'
  | 'INSTALLATION_AVAILABLE'
  | 'INSUFFICIENT_PERMISSIONS'
  | 'CONNECTION_ERROR';

export interface GitHubAppProbeResult {
  ok: boolean;
  state: 'NOT_CONFIGURED' | 'MOCK' | 'AUTHENTICATED' | 'CONNECTION_ERROR';
  reason: string | null;
  app: {
    id: number | null;
    slug: string | null;
    name: string | null;
    htmlUrl: string | null;
    permissions: Record<string, string>;
  } | null;
}

export interface GitHubInstallationDiagnostic {
  installationId: number;
  accountLogin: string;
  accountType: 'Organization' | 'User';
  status: string;
  repositorySelection: string;
  reachable: boolean;
  identityVerified: boolean;
  accountIdVerified?: boolean;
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

export type GitHubRepoEffectiveAccess = 'READ_ONLY' | 'WRITE_PUSH' | 'NO_ACCESS' | 'SIMULATED';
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
  capabilities: RepositoryCapabilities;
  linkStatus: GitHubDirectoryLinkStatus;
  linkedProjectCode: string | null;
  canLinkWithCurrentPermissions: boolean;
}

export interface GitHubDirectoryResponse {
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

export interface GitHubBranchesResponse {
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

export interface GitHubCollaboratorsResponse {
  projectId: string;
  installationId: number;
  repoFullName: string;
  pagination: GitHubBranchesResponse['pagination'];
  collaborators: GitHubCollaboratorSummary[];
}

export interface GitHubLastCommitResponse {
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

export interface ProjectGitHubInstallationsResponse {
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

export interface RegisterGitHubInstallationResult {
  installation: OrganizationInstallationSummary;
  wasIdempotent: boolean;
  simulatedMode: boolean;
  realInstallationAccredited: boolean;
  mode: 'live' | 'mock';
}

export interface ProjectGitHubEventSummaryItem {
  id: string;
  deliveryId: string;
  eventType: string;
  action: string | null;
  installationId: number;
  githubRepoId: number | null;
  processingStatus: 'PENDING' | 'PROCESSING' | 'PROCESSED' | 'FAILED';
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

export interface ProjectGitHubEventsResponse {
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

export interface GitHubDiagnosticsResponse {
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
    capabilities: RepositoryCapabilities | null;
    lastValidatedAt: string | null;
    validationErrorMessage: string | null;
  };
  remediationSteps: string[];
}

export const READ_GITHUB_APP_PERMISSIONS: Record<string, 'read' | 'write'> = {
  metadata: 'read',
  contents: 'read',
};

export const LINK_GITHUB_APP_PERMISSIONS: Record<string, 'read' | 'write'> = {
  metadata: 'read',
  contents: 'write',
};

export const ACTIVATION_GITHUB_APP_PERMISSIONS: Record<string, 'read' | 'write'> = {
  ...LINK_GITHUB_APP_PERMISSIONS,
  pull_requests: 'read',
};

export const REQUIRED_GITHUB_APP_PERMISSIONS: Record<string, 'read' | 'write'> = {
  ...READ_GITHUB_APP_PERMISSIONS,
};

const PERMISSION_RANK: Record<string, number> = {
  read: 1,
  write: 2,
  admin: 3,
};

const VALID_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,60}[a-z0-9])?$/i;

export function sanitizeGitHubDiagnosticText(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[CLAVE_PRIVADA_REDACTADA]')
    .replace(/gh[pousr]_[A-Za-z0-9_]{8,}/g, '[TOKEN_REDACTADO]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTADO]')
    .replace(/[A-Za-z]:\\[^\s'"]+|\/(?:Users|home|etc|var|tmp|opt)\/[^\s'"]+/g, '[RUTA_PRIVADA_REDACTADA]')
    .slice(0, 260);
}

export function evaluateMissingAppPermissions(
  granted: Record<string, string> | undefined | null,
  required: Record<string, 'read' | 'write'> = REQUIRED_GITHUB_APP_PERMISSIONS,
): string[] {
  const perms = granted ?? {};
  const missing: string[] = [];
  for (const [scope, minLevel] of Object.entries(required)) {
    const value = perms[scope];
    const actualRank = typeof value === 'string' ? PERMISSION_RANK[value.toLowerCase()] ?? 0 : 0;
    const neededRank = PERMISSION_RANK[minLevel] ?? 1;
    if (actualRank < neededRank) {
      missing.push(`${scope}:${minLevel}`);
    }
  }
  return missing;
}

export function buildGitHubInstallUrl(slug?: string | null): string | null {
  const clean = (slug ?? '').trim();
  if (!clean || !VALID_SLUG_RE.test(clean)) return null;
  return `https://github.com/apps/${clean}/installations/new`;
}
