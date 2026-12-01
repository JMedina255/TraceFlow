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
