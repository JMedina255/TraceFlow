/**
 * TraceFlow SCM — Cliente HTTP para Integración con Backend NestJS (Hito DB-01)
 * ADR-006: Sesiones Opacas en Servidor con Cookie HttpOnly y SameSite
 */

import type { CanonicalRoleId } from '../../types/auth';
import type {
  ConfirmTeamInput,
  SaveTeamDraftInput,
  TeamConfigurationState,
  TeamDirectoryData,
  TeamDirectoryInvitation,
} from '../../types/teamDirectory';
import type {
  ConfirmDeliverablesInput,
  DeliverablesConfigurationState,
  DeliverablesDirectoryData,
  SaveDeliverablesDraftInput,
} from '../../types/deliverablesDirectory';
import type {
  GitHubBranchesData,
  GitHubRepositoryCapabilities,
  GitHubCollaboratorsData,
  GitHubConfigContextData,
  GitHubDiagnosticsData,
  GitHubDirectoryData,
  GitHubLastCommitData,
  ProjectGitHubEventsData,
  ProjectGitHubInstallationsData,
  RegisterGitHubInstallationData,
} from '../../types/github';
import type { GeneratedProjectPlan, MethodologyCatalogRecord, MethodologyPreviewInput, ProjectMethodologySnapshot } from '../../types/methodology';

export interface ApiErrorResponse {
  statusCode: number;
  timestamp: string;
  path: string;
  message: string;
  error?: string;
  code?: string;
  reasons?: string[];
  impediments?: ActivationImpediment[];
}

interface ApiSessionProfile {
  id: string;
  activeRoleId: CanonicalRoleId;
  canCreateProjects?: boolean;
}

export class TraceFlowApiError extends Error {
  statusCode: number;
  errorType?: string;
  path?: string;
  code?: string;
  reasons?: string[];
  impediments?: ActivationImpediment[];

  constructor(
    statusCode: number,
    message: string,
    errorType?: string,
    path?: string,
    details?: { code?: string; reasons?: string[]; impediments?: ActivationImpediment[] },
  ) {
    super(message);
    this.name = 'TraceFlowApiError';
    this.statusCode = statusCode;
    this.errorType = errorType;
    this.path = path;
    this.code = details?.code;
    this.reasons = details?.reasons;
    this.impediments = details?.impediments;
  }
}

// Detección segura de variables de entorno compatible con Vite y Node.js (test runners)
const getEnvVar = (key: string, defaultValue: string): string => {
  if (typeof import.meta !== 'undefined' && (import.meta as any).env) {
    const val = (import.meta as any).env[key];
    if (val !== undefined && val !== '') return val;
  }
  const proc = (globalThis as any).process;
  if (proc && proc.env) {
    const val = proc.env[key];
    if (val !== undefined && val !== '') return val;
  }
  return defaultValue;
};

export const SERVICE_MODE = getEnvVar('VITE_SERVICE_MODE', 'mock') as 'mock' | 'api';
export const API_BASE_URL = getEnvVar('VITE_API_BASE_URL', 'http://localhost:3001/api/v1');

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const url = `${API_BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest', // Protección anti-CSRF adicional
    ...(options.headers || {}),
  };

  const response = await fetch(url, {
    ...options,
    headers,
    credentials: 'include', // Mandatorio para enviar y recibir cookie HttpOnly tf_session
  });

  if (!response.ok) {
    let errorData: ApiErrorResponse;
    try {
      errorData = await response.json();
    } catch {
      errorData = {
        statusCode: response.status,
        timestamp: new Date().toISOString(),
        path: endpoint,
        message: response.statusText || 'Error en petición HTTP',
      };
    }

    if (response.status === 401) {
      throw new TraceFlowApiError(401, errorData.message || 'Sesión no autorizada o expirada.', 'Unauthorized', endpoint, errorData);
    }

    if (response.status === 403) {
      throw new TraceFlowApiError(403, errorData.message || 'Acceso prohibido por reglas SoD o aislamiento de proyecto.', 'Forbidden', endpoint, errorData);
    }

    throw new TraceFlowApiError(response.status, errorData.message || 'Error en servicio backend.', errorData.error, endpoint, errorData);
  }

  return response.json();
}

export const authApi = {
  login: async (email: string, password: string, requestedRoleId?: string) => {
    return request<{ message: string; user: any; sessionToken?: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, requestedRoleId }),
    });
  },

  getMe: async (signal?: AbortSignal) => {
    return request<{ user: ApiSessionProfile }>('/auth/me', {
      method: 'GET',
      signal,
    });
  },

  logout: async () => {
    return request<{ message: string }>('/auth/logout', {
      method: 'POST',
    });
  },
};

export interface CreateProjectPayload {
  code: string;
  projectKey: string;
  name: string;
  clientName: string;
  organizationId: string;
  description?: string;
}

export interface ProjectRecord {
  id: string;
  code: string;
  project_key: string;
  name: string;
  description?: string | null;
  client_name: string;
  organization_id: string;
  organization_name?: string;
  organization_code?: string;
  status: 'BORRADOR' | 'CONFIGURACION_INICIAL' | 'EN_CONFIGURACION' | 'ACTIVO' | 'SUSPENDIDO' | 'CERRADO' | 'HISTORICO_PENDIENTE_GITHUB';
  manager_id?: string | null;
  created_by?: string | null;
  creator_name?: string;
  created_at: string;
  updated_at?: string;
  methodology_type?: string | null;
  setup_status?: 'INCOMPLETE' | 'COMPLETED';
  setup_completed?: boolean;
  ecs?: EcsInventoryItem[];
}

export interface ProjectSetupProgress {
  project_id: string;
  wizard_step: number;
  wizard_completed?: boolean;
  identity_completed: boolean;
  team_completed: boolean;
  methodology_completed: boolean;
  github_completed?: boolean;
  validation_completed: boolean;
  draft_payload: Record<string, unknown>;
}

export interface ActivationCheckItem {
  key: 'team' | 'methodology' | 'planning' | 'deliverables' | 'github' | 'branches' | 'webhook';
  label: string;
  passed: boolean;
  status: 'APPROVED' | 'PENDING' | 'BLOCKED';
  summary: string;
  errorCode: string | null;
  correctiveAction: string | null;
  targetStep: '2' | '3' | '4' | 'github' | null;
  details?: Record<string, unknown>;
}

export interface ActivationImpediment {
  key: string;
  label: string;
  code: string;
  message: string;
  correctiveAction: string;
  targetStep: '2' | '3' | '4' | 'github' | null;
}

export interface ActivationEligibilityData {
  project: {
    id: string;
    code: string;
    name: string;
    status: string;
    rawStatus: string;
  };
  overallEligible: boolean;
  activatableStatus: boolean;
  alreadyActive: boolean;
  da04Confirmed: boolean;
  checks: ActivationCheckItem[];
  impediments: ActivationImpediment[];
  summary: {
    passedCount: number;
    totalCount: number;
    pendingCount: number;
    checkedAt: string;
  };
  references: {
    snapshotId: string | null;
    planningRevisionId: string | null;
    teamRevisionId: string | null;
    deliverablesRevisionId: string | null;
    githubIntegrationId: string | null;
    githubRevisionId: string | null;
    githubRevisionVersion: number | null;
    repositoryFullName: string | null;
    primaryBranch: string | null;
    webhookOperationalState: string | null;
    historicalCertification: {
      certified: boolean;
      processedCount: number;
      deliveryIds: string[];
      eventTypes: string[];
      latestProcessedAt: string | null;
    } | null;
  };
}

export interface ActivateProjectReceipt {
  activated: boolean;
  alreadyActive: boolean;
  wasIdempotent: boolean;
  project: ProjectRecord;
  setup: ProjectSetupProgress;
  eligibility: ActivationEligibilityData;
}

export interface ProjectSetupData {
  project: ProjectRecord;
  setup: ProjectSetupProgress | null;
  team: { id: string; user_id: string; status: 'ACTIVE' | 'INACTIVE'; role_code?: CanonicalRoleId }[];
  methodology: { methodology_type: string; governance_rules?: unknown; current_snapshot_id?: string | null } | null;
  phases: unknown[];
  milestones: unknown[];
  deliverables: unknown[];
  planning: import('../../types/methodology').PlanningState | null;
  teamConfig?: TeamConfigurationState | null;
  deliverablesConfig?: DeliverablesConfigurationState | null;
}

export interface DeliverablesDraftReceipt {
  deliverablesConfig: DeliverablesConfigurationState;
  wasIdempotent: boolean;
}

export interface DeliverablesConfirmReceipt {
  deliverablesConfig: DeliverablesConfigurationState;
  setup?: ProjectSetupProgress | null;
  wasIdempotent: boolean;
}

type PlanningReceipt = {
  planning: NonNullable<ProjectSetupData['planning']>;
  setup?: ProjectSetupProgress | null;
  wasIdempotent: boolean;
};

export interface TeamDraftReceipt {
  teamConfig: TeamConfigurationState;
  wasIdempotent: boolean;
}

export interface TeamConfirmReceipt {
  teamConfig: TeamConfigurationState;
  team: ProjectSetupData['team'];
  invitations: TeamDirectoryInvitation[];
  setup?: ProjectSetupProgress | null;
  wasIdempotent: boolean;
}

export const projectsApi = {
  getProjects: async (organizationId?: string) => {
    const query = organizationId ? `?organizationId=${encodeURIComponent(organizationId)}` : '';
    return request<{ total: number; data: ProjectRecord[] }>(`/projects${query}`, {
      method: 'GET',
    });
  },

  getProjectById: async (id: string) => {
    return request<{ data: ProjectRecord }>(`/projects/${encodeURIComponent(id)}`, {
      method: 'GET',
    });
  },

  createProject: async (dto: CreateProjectPayload) => {
    return request<{ message: string; data: ProjectRecord }>('/projects', {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  },

  getProjectSetup: async (id: string, signal?: AbortSignal) => {
    return request<{ data: ProjectSetupData }>(`/projects/${encodeURIComponent(id)}/setup`, {
      method: 'GET',
      signal,
    });
  },

  getTeamDirectory: (id: string, signal?: AbortSignal) =>
    request<{ data: TeamDirectoryData }>(`/projects/${encodeURIComponent(id)}/team-directory`, { signal }),

  getDeliverablesDirectory: (id: string, signal?: AbortSignal) =>
    request<{ data: DeliverablesDirectoryData }>(`/projects/${encodeURIComponent(id)}/deliverables-directory`, { signal }),

  getProjectMethodology: async (id: string, signal?: AbortSignal) => {
    return request<{ data: { snapshot: ProjectMethodologySnapshot | null } | null }>(
      `/projects/${encodeURIComponent(id)}/methodology`, { signal },
    );
  },

  previewMethodology: (id: string, input: MethodologyPreviewInput, signal?: AbortSignal) =>
    request<{ data: GeneratedProjectPlan }>(`/projects/${encodeURIComponent(id)}/methodology/preview`, {
      method: 'POST', body: JSON.stringify(input), signal,
    }),

  confirmMethodology: (
    id: string, methodology: MethodologyPreviewInput, confirmation: { previewHash: string; baseSnapshotVersion: number | null },
    signal?: AbortSignal,
  ) => request<{ data: { methodology: { snapshot: ProjectMethodologySnapshot; wasIdempotent: boolean } } }>(
    `/projects/${encodeURIComponent(id)}/setup/step-3`,
    { method: 'PUT', body: JSON.stringify({ methodology, confirmation }), signal },
  ),

  saveDraftProgress: async (id: string, wizardStep: number, draftPayload?: Record<string, unknown>, signal?: AbortSignal) => {
    return request<{ message: string; data: ProjectSetupProgress }>(`/projects/${encodeURIComponent(id)}/setup/progress`, {
      method: 'PATCH',
      body: JSON.stringify({ wizardStep, draftPayload }),
      signal,
    });
  },

  savePlanningDraft: (id: string, planningDraft: import('../../types/methodology').SavePlanningDraft, signal?: AbortSignal) =>
    request<{ data: PlanningReceipt }>(`/projects/${encodeURIComponent(id)}/setup/progress`, {
      method: 'PATCH', body: JSON.stringify({ planningDraft }), signal,
    }),

  confirmPlanning: (id: string, snapshotId: string, draftRevision: string, signal?: AbortSignal) =>
    request<{ data: PlanningReceipt }>(`/projects/${encodeURIComponent(id)}/setup/step-3`, {
      method: 'PUT', body: JSON.stringify({ planningConfirmation: { snapshotId, draftRevision } }), signal,
    }),

  saveTeamDraft: (id: string, teamDraft: SaveTeamDraftInput, signal?: AbortSignal) =>
    request<{ data: TeamDraftReceipt }>(`/projects/${encodeURIComponent(id)}/setup/progress`, {
      method: 'PATCH', body: JSON.stringify({ teamDraft }), signal,
    }),

  confirmTeamConfiguration: (id: string, teamConfirmation: ConfirmTeamInput, signal?: AbortSignal) =>
    request<{ data: TeamConfirmReceipt }>(`/projects/${encodeURIComponent(id)}/setup/step-2`, {
      method: 'PUT', body: JSON.stringify({ teamConfirmation }), signal,
    }),

  getActivationEligibility: (id: string, signal?: AbortSignal) =>
    request<{ data: ActivationEligibilityData }>(`/projects/${encodeURIComponent(id)}/setup/activation-eligibility`, {
      method: 'GET',
      signal,
    }),

  activateProject: (id: string) =>
    request<{ message: string; data: ActivateProjectReceipt }>(`/projects/${encodeURIComponent(id)}/activate`, {
      method: 'POST',
    }),

  saveDeliverablesDraft: (id: string, deliverablesDraft: SaveDeliverablesDraftInput, signal?: AbortSignal) =>
    request<{ data: DeliverablesDraftReceipt }>(`/projects/${encodeURIComponent(id)}/setup/progress`, {
      method: 'PATCH', body: JSON.stringify({ deliverablesDraft }), signal,
    }),

  confirmDeliverablesConfiguration: (id: string, deliverablesConfirmation: ConfirmDeliverablesInput, signal?: AbortSignal) =>
    request<{ data: DeliverablesConfirmReceipt }>(`/projects/${encodeURIComponent(id)}/setup/step-4`, {
      method: 'PUT', body: JSON.stringify({ deliverablesConfirmation }), signal,
    }),

  getGitHubDiagnostics: (id: string, signal?: AbortSignal) =>
    request<{ data: GitHubDiagnosticsData }>(`/projects/${encodeURIComponent(id)}/github/diagnostics`, { signal }),

  getGitHubDirectory: (
    id: string,
    query: {
      installationId?: number;
      q?: string;
      visibility?: string;
      linkStatus?: string;
      permission?: string;
      page?: number;
      pageSize?: number;
    } = {},
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams();
    if (query.installationId !== undefined) params.set('installationId', String(query.installationId));
    if (query.q?.trim()) params.set('q', query.q.trim());
    if (query.visibility && query.visibility !== 'ALL') params.set('visibility', query.visibility);
    if (query.linkStatus && query.linkStatus !== 'ALL') params.set('linkStatus', query.linkStatus);
    if (query.permission && query.permission !== 'ALL') params.set('permission', query.permission);
    if (query.page) params.set('page', String(query.page));
    if (query.pageSize) params.set('pageSize', String(query.pageSize));
    const qs = params.toString();
    return request<{ data: GitHubDirectoryData }>(
      `/projects/${encodeURIComponent(id)}/github/directory${qs ? `?${qs}` : ''}`,
      { signal },
    );
  },

  getGitHubRepoCapabilities: (
    id: string, owner: string, repo: string, installationId: number, branch: string, signal?: AbortSignal,
  ) => {
    const query = new URLSearchParams({ installationId: String(installationId), branch });
    return request<{ data: GitHubRepositoryCapabilities }>(
      `/projects/${encodeURIComponent(id)}/github/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/capabilities?${query}`,
      { signal },
    );
  },

  getGitHubRepoBranches: (
    id: string,
    owner: string,
    repo: string,
    query: { installationId?: number; page?: number; pageSize?: number } = {},
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams();
    if (query.installationId !== undefined) params.set('installationId', String(query.installationId));
    if (query.page) params.set('page', String(query.page));
    if (query.pageSize) params.set('pageSize', String(query.pageSize));
    const qs = params.toString();
    return request<{ data: GitHubBranchesData }>(
      `/projects/${encodeURIComponent(id)}/github/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches${qs ? `?${qs}` : ''}`,
      { signal },
    );
  },

  getGitHubRepoCollaborators: (
    id: string,
    owner: string,
    repo: string,
    query: { installationId: number; page: number; pageSize: number },
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams({
      installationId: String(query.installationId),
      page: String(query.page),
      pageSize: String(query.pageSize),
    });
    return request<{ data: GitHubCollaboratorsData }>(
      `/projects/${encodeURIComponent(id)}/github/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/collaborators?${params}`,
      { signal },
    );
  },

  getGitHubLastCommit: (
    id: string,
    owner: string,
    repo: string,
    query: { installationId?: number; branch?: string } = {},
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams();
    if (query.installationId !== undefined) params.set('installationId', String(query.installationId));
    if (query.branch) params.set('branch', query.branch);
    const qs = params.toString();
    return request<{ data: GitHubLastCommitData }>(
      `/projects/${encodeURIComponent(id)}/github/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/last-commit${qs ? `?${qs}` : ''}`,
      { signal },
    );
  },

  getGitHubConfigContext: (id: string, signal?: AbortSignal) =>
    request<{ data: GitHubConfigContextData }>(`/projects/${encodeURIComponent(id)}/github/config-context`, { signal }),

  saveGitHubConfigDraft: (
    id: string,
    body: {
      installationId: number;
      repoId: number;
      repoOwner: string;
      repoName: string;
      strategy: string;
      primaryBranch: string;
      proposedBranches: Array<{
        name: string;
        purpose: string;
        baseBranch: string;
        protected: boolean;
        ecsPathPrefix: string;
      }>;
      snapshotId: string | null;
      deliverablesRevisionId: string | null;
      baseVersion: number;
      expectedRevision: string | null;
    },
    signal?: AbortSignal,
  ) =>
    request<{
      message: string;
      data: { context: GitHubConfigContextData; draft: NonNullable<GitHubConfigContextData['persistence']>['draft']; wasIdempotent: boolean };
    }>(`/projects/${encodeURIComponent(id)}/github/config/draft`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      signal,
    }),

  confirmGitHubConfig: (
    id: string,
    body: {
      draftRevision: string;
      snapshotId: string | null;
      deliverablesRevisionId: string | null;
    },
    signal?: AbortSignal,
  ) =>
    request<{
      message: string;
      data: {
        context: GitHubConfigContextData;
        confirmed: NonNullable<GitHubConfigContextData['persistence']>['confirmed'];
        wasIdempotent: boolean;
      };
    }>(`/projects/${encodeURIComponent(id)}/github/config/confirm`, {
      method: 'PUT',
      body: JSON.stringify(body),
      signal,
    }),

  revalidateGitHubConfig: (id: string, signal?: AbortSignal) =>
    request<{
      message: string;
      data: {
        context: GitHubConfigContextData;
        revalidation: NonNullable<GitHubConfigContextData['persistence']>['revalidation'];
      };
    }>(`/projects/${encodeURIComponent(id)}/github/config/revalidate`, {
      method: 'POST',
      body: JSON.stringify({}),
      signal,
    }),

  validateGitHubIntegration: (id: string, signal?: AbortSignal) =>
    request<{
      message: string;
      data: {
        id: string;
        repo_full_name: string;
        validation_status: string;
        validation_error_message: string | null;
      };
    }>(`/projects/${encodeURIComponent(id)}/github/validate`, {
      method: 'POST',
      body: JSON.stringify({}),
      signal,
    }),

  unlinkGitHubRepo: (id: string, signal?: AbortSignal) =>
    request<{
      message: string;
      data: {
        id: string;
        repo_full_name: string;
        validation_status: string;
      };
    }>(`/projects/${encodeURIComponent(id)}/github/unlink`, {
      method: 'POST',
      body: JSON.stringify({}),
      signal,
    }),

  getGitHubInstallations: (id: string, signal?: AbortSignal) =>
    request<{
      message: string;
      data: ProjectGitHubInstallationsData;
    }>(`/projects/${encodeURIComponent(id)}/github/installations`, { signal }),

  registerGitHubInstallation: (
    id: string,
    body: { installationId: number; expectedAccountLogin?: string },
    signal?: AbortSignal,
  ) =>
    request<{
      message: string;
      data: RegisterGitHubInstallationData;
    }>(`/projects/${encodeURIComponent(id)}/github/installations`, {
      method: 'POST',
      body: JSON.stringify(body),
      signal,
    }),

  getGitHubEvents: (
    id: string,
    params: { status?: string; eventType?: string; page?: number; pageSize?: number } = {},
    signal?: AbortSignal,
  ) => {
    const query = new URLSearchParams();
    if (params.status) query.set('status', params.status);
    if (params.eventType) query.set('eventType', params.eventType);
    if (params.page) query.set('page', String(params.page));
    if (params.pageSize) query.set('pageSize', String(params.pageSize));
    const qs = query.toString();
    return request<{
      message: string;
      data: ProjectGitHubEventsData;
    }>(`/projects/${encodeURIComponent(id)}/github/events${qs ? `?${qs}` : ''}`, { signal });
  },
};

export const methodologiesApi = {
  list: (signal?: AbortSignal) =>
    request<{ total: number; data: MethodologyCatalogRecord[] }>('/methodologies?activeOnly=true', { signal }),

  get: (id: string, version: string, signal?: AbortSignal) =>
    request<{ data: MethodologyCatalogRecord }>(
      `/methodologies/${encodeURIComponent(id)}?version=${encodeURIComponent(version)}`, { signal },
    ),
};

export interface RfcWorkflowDetailData {
  id: string;
  code: string;
  project_id: string;
  project_code?: string;
  project_name?: string;
  target_ecs_id: string;
  target_ecs_code?: string;
  target_ecs_name?: string;
  title: string;
  description: string;
  justification: string;
  priority: 'BAJA' | 'MEDIA' | 'ALTA' | 'CRITICA';
  classification: 'CAMBIO_MENOR' | 'CAMBIO_MAYOR' | 'PENDIENTE';
  status: string;
  requested_by: string;
  requester_code?: string;
  requester_name?: string;
  observations?: string | null;
  rejection_reason?: string | null;
  created_at: string;
  updated_at: string;
  closed_at?: string | null;
  impact_assessment?: {
    id: string;
    rfc_id: string;
    architect_id: string;
    architect_name?: string | null;
    architect_code?: string | null;
    classification: 'CAMBIO_MENOR' | 'CAMBIO_MAYOR';
    architecture_impact: string;
    dependencies_impact: string | null;
    affected_ecs_ids: string[];
    effort_hours: number;
    estimated_cost: number;
    estimated_days: number;
    technical_risk: 'BAJO' | 'MEDIO' | 'ALTO';
    scope_affected: boolean;
    schedule_affected: boolean;
    cost_affected: boolean;
    assessed_at: string;
  } | null;
  minor_authorizations?: Array<{
    id: string;
    rfc_id: string;
    authorizer_role: 'GESTOR' | 'ARQUITECTO';
    authorizer_role_id: 'PU-02' | 'PU-03';
    authorizer_user_id: string;
    authorizer_name?: string | null;
    authorizer_code?: string | null;
    decision: 'APROBADO' | 'RECHAZADO' | 'REESCALADO_CCB';
    justification: string;
    authorized_at: string;
  }>;
  ccb?: {
    session: {
      id: string;
      resolution_code: string;
      decision: 'AUTORIZADA' | 'RECHAZADA' | 'EN_DELIBERACION';
      observations: string | null;
    } | null;
    votes: Array<{
      id: string;
      voter_user_id: string;
      voter_name?: string | null;
      voter_code?: string | null;
      decision: 'APROBAR' | 'RECHAZAR' | 'ABSTENERSE';
      justification: string;
      voted_at: string;
    }>;
    tally: { approve: number; reject: number; abstain: number; total: number };
    resolution: {
      id: string;
      resolution_code: string;
      decision: 'AUTORIZADA' | 'RECHAZADA' | 'EN_DELIBERACION';
      votes_in_favor: number;
      votes_against: number;
      votes_abstention: number;
      observations: string | null;
      resolved_by_name?: string | null;
      resolved_at: string | null;
    } | null;
    eligibleMembers: Array<{ id: string; code: string; fullName: string }>;
    requiredQuorum: number;
  };
  change_order?: {
    id: string;
    code: string;
    status: 'EMITIDA' | 'EN_EJECUCION' | 'CERRADA' | 'CANCELADA';
    issued_by: string;
    issued_by_name?: string | null;
    assigned_developer_id: string;
    assigned_developer_name?: string | null;
    issued_at: string;
    closed_at?: string | null;
    active_lock_path?: string | null;
    latest_qa_result?: 'CONFORME' | 'NO_CONFORME' | null;
    latest_qa_summary?: string | null;
    latest_qa_at?: string | null;
    latest_qa_by_name?: string | null;
    latest_uat_result?: 'ACEPTADO' | 'RECHAZADO' | null;
    latest_uat_observations?: string | null;
    latest_uat_at?: string | null;
    latest_uat_by_name?: string | null;
  } | null;
  history?: Array<{
    id: string;
    sequence_number: number;
    event_code: string | null;
    timestamp: string;
    actor_user_id: string | null;
    actor_role: string;
    actor_name?: string | null;
    actor_code?: string | null;
    operation: string;
    entity_name: string;
    result_status: string;
    payload_diff: Record<string, unknown>;
  }>;
}

export const rfcsApi = {
  getRfcs: async (projectId?: string) => {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    return request<{ total: number; data: any[] }>(`/rfcs${query}`, {
      method: 'GET',
    });
  },

  getRfcById: async (id: string, signal?: AbortSignal) => {
    return request<{ data: RfcWorkflowDetailData }>(`/rfcs/${encodeURIComponent(id)}`, {
      method: 'GET',
      signal,
    });
  },

  createRfc: async (dto: { projectId: string; targetEcsId: string; title: string; description: string; justification: string; priority: string }) => {
    return request<{ message: string; data: any }>('/rfcs', {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  },

  reviewRfc: async (id: string, dto: { decision: 'ADMIT' | 'OBSERVE' | 'DISMISS'; notes?: string }) => {
    return request<{ message: string; data: RfcWorkflowDetailData }>(`/rfcs/${encodeURIComponent(id)}/review`, {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  },

  resubmitRfc: async (
    id: string,
    dto: {
      action?: 'RESUBMIT' | 'WITHDRAW';
      title?: string;
      description?: string;
      justification?: string;
      priority?: string;
      targetEcsId?: string;
      notes?: string;
    },
  ) => {
    return request<{ message: string; data: RfcWorkflowDetailData }>(`/rfcs/${encodeURIComponent(id)}/resubmit`, {
      method: 'PATCH',
      body: JSON.stringify(dto),
    });
  },

  submitImpactAssessment: async (
    id: string,
    dto: {
      classification: 'CAMBIO_MENOR' | 'CAMBIO_MAYOR';
      architectureImpact: string;
      dependenciesImpact?: string;
      affectedEcsIds: string[];
      effortHours: number;
      estimatedCost: number;
      estimatedDays: number;
      technicalRisk: 'BAJO' | 'MEDIO' | 'ALTO';
      scopeAffected?: boolean;
      scheduleAffected?: boolean;
      costAffected?: boolean;
    },
  ) => {
    return request<{ message: string; data: RfcWorkflowDetailData }>(`/rfcs/${encodeURIComponent(id)}/impact-assessment`, {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  },

  submitMinorAuthorization: async (
    id: string,
    dto: { decision: 'APROBADO' | 'RECHAZADO' | 'REESCALADO_CCB'; justification: string },
  ) => {
    return request<{ message: string; data: RfcWorkflowDetailData }>(`/rfcs/${encodeURIComponent(id)}/minor-authorization`, {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  },

  castCcbVote: async (
    id: string,
    dto: { decision: 'APROBAR' | 'RECHAZAR' | 'ABSTENERSE'; justification: string },
  ) => {
    return request<{ message: string; data: RfcWorkflowDetailData }>(`/rfcs/${encodeURIComponent(id)}/ccb/votes`, {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  },

  resolveCcb: async (id: string, dto: { decision: 'AUTORIZADA' | 'RECHAZADA'; observations: string }) => {
    return request<{ message: string; data: RfcWorkflowDetailData }>(`/rfcs/${encodeURIComponent(id)}/ccb/resolve`, {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  },
};

export interface EcnGitHubEventEvidence {
  id: string;
  delivery_id: string;
  event_type: string;
  action: string | null;
  processing_status: string;
  correlation_status: string;
  after_sha: string | null;
  before_sha: string | null;
  git_ref: string | null;
  branch: string | null;
  commit_message: string | null;
  commit_url: string | null;
  pr_number: number | null;
  pr_url: string | null;
  pr_merged: boolean;
  matches_ecn_or_rfc: boolean;
  created_at: string;
  processed_at: string | null;
}

export interface EcnGitHubEvidenceData {
  repositoryFullName: string | null;
  targetBranch: string | null;
  remoteStatus: 'AVAILABLE' | 'DEGRADED' | 'UNLINKED';
  remoteWarning: string | null;
  remoteCommits: Array<{ sha: string; htmlUrl?: string | null; message: string; authorName: string; date: string }>;
  authorizedEvents: EcnGitHubEventEvidence[];
  outOfBandEvents: EcnGitHubEventEvidence[];
  pendingEvents: EcnGitHubEventEvidence[];
  allProjectEventsCount: number;
  policyInvariant: {
    remoteCommitsAutoAuthorizeVersions: boolean;
    note: string;
  };
}

export interface EcnRecordData {
  id: string;
  code: string;
  rfc_id: string;
  rfc_code: string;
  rfc_title: string;
  rfc_status: string;
  rfc_classification: string;
  rfc_priority: string;
  requested_by: string;
  requester_name: string | null;
  requester_code: string | null;
  project_id: string;
  project_code: string;
  project_name: string;
  ecs_id: string;
  ecs_code: string;
  ecs_name: string;
  ecs_type: string;
  ecs_library: 'TRABAJO' | 'SOPORTE' | 'MAESTRA';
  ecs_version: string;
  ecs_file_path: string;
  ecs_target_branch: string | null;
  ecs_repo_full_name: string | null;
  ecs_is_locked: boolean;
  status: 'EMITIDA' | 'EN_EJECUCION' | 'CERRADA' | 'CANCELADA';
  issued_by: string;
  issued_by_name: string | null;
  issued_by_code: string | null;
  assigned_developer_id: string;
  assigned_developer_name: string | null;
  assigned_developer_code: string | null;
  issued_at: string;
  closed_at: string | null;
  active_lock_id: string | null;
  active_lock_path: string | null;
  active_lock_at: string | null;
  latest_qa_id: string | null;
  latest_qa_result: 'CONFORME' | 'NO_CONFORME' | null;
  latest_qa_summary: string | null;
  latest_qa_at: string | null;
  latest_qa_by_name: string | null;
  latest_uat_id: string | null;
  latest_uat_result: 'ACEPTADO' | 'RECHAZADO' | null;
  latest_uat_observations: string | null;
  latest_uat_at: string | null;
  latest_uat_by_name: string | null;
}

export interface EcnDetailData extends EcnRecordData {
  locks: Array<{
    id: string;
    status: 'ACTIVE' | 'RELEASED';
    work_library_path: string;
    locked_by_name?: string | null;
    locked_at: string;
    released_at: string | null;
    release_reason: string | null;
  }>;
  qa_certifications: Array<{
    id: string;
    result: 'CONFORME' | 'NO_CONFORME';
    test_suite_summary: string;
    certified_by: string;
    certified_by_name?: string | null;
    certified_at: string;
  }>;
  uat_acceptances: Array<{
    id: string;
    result: 'ACEPTADO' | 'RECHAZADO';
    observations: string;
    accepted_by: string;
    accepted_by_name?: string | null;
    accepted_at: string;
  }>;
  ecs_versions: Array<{
    id: string;
    version_number: string;
    sha256_checksum: string;
    storage_path: string;
    storage_status: string;
    check_in_by_name?: string | null;
    change_order_id: string | null;
    commit_message: string;
    created_at: string;
  }>;
  baselines: Array<{
    id: string;
    code: string;
    name: string;
    version_label: string;
    status: string;
    frozen_at: string;
    includes_ecs: boolean;
  }>;
  github_evidence: EcnGitHubEvidenceData;
  history: Array<{
    id: string;
    sequence_number: string | number;
    event_code: string | null;
    timestamp: string;
    actor_user_id: string | null;
    actor_role: string;
    actor_name?: string | null;
    operation: string;
    entity_name: string;
    result_status: string;
    payload_diff: Record<string, unknown>;
  }>;
}

export const ecnsApi = {
  list: (projectId?: string, signal?: AbortSignal) => {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    return request<{ total: number; data: EcnRecordData[] }>(`/ecns${query}`, { method: 'GET', signal });
  },
  listEligibleDevelopers: (projectId: string, signal?: AbortSignal) =>
    request<{ total: number; data: Array<{ id: string; code: string; full_name: string; email: string }> }>(
      `/ecns/eligible-developers?projectId=${encodeURIComponent(projectId)}`,
      { method: 'GET', signal },
    ),
  getById: (id: string, signal?: AbortSignal) =>
    request<{ data: EcnDetailData }>(`/ecns/${encodeURIComponent(id)}`, { method: 'GET', signal }),
  getGitHubEvidence: (id: string, signal?: AbortSignal) =>
    request<{ data: EcnGitHubEvidenceData }>(`/ecns/${encodeURIComponent(id)}/github-evidence`, { method: 'GET', signal }),
  issueEcn: (dto: { rfcId: string; assignedDeveloperId: string; instructions?: string }) =>
    request<{ message: string; data: EcnDetailData }>('/ecns', { method: 'POST', body: JSON.stringify(dto) }),
  checkOut: (id: string, dto: { workLibraryPath: string; targetBranch?: string; notes?: string }) =>
    request<{ message: string; data: EcnDetailData }>(`/ecns/${encodeURIComponent(id)}/check-out`, {
      method: 'POST',
      body: JSON.stringify(dto),
    }),
  submitImplementation: (id: string, dto: { summary: string; commitSha?: string; branchName?: string; unitTestsSummary?: string }) =>
    request<{ message: string; data: EcnDetailData }>(`/ecns/${encodeURIComponent(id)}/submit-implementation`, {
      method: 'POST',
      body: JSON.stringify(dto),
    }),
  submitQa: (id: string, dto: { result: 'CONFORME' | 'NO_CONFORME'; testSuiteSummary: string; returnToDev?: boolean }) =>
    request<{ message: string; data: EcnDetailData }>(`/ecns/${encodeURIComponent(id)}/qa`, {
      method: 'POST',
      body: JSON.stringify(dto),
    }),
  submitUat: (id: string, dto: { result: 'ACEPTADO' | 'RECHAZADO'; observations: string; returnToDev?: boolean }) =>
    request<{ message: string; data: EcnDetailData }>(`/ecns/${encodeURIComponent(id)}/uat`, {
      method: 'POST',
      body: JSON.stringify(dto),
    }),
  checkIn: (id: string, dto: { versionNumber: string; commitMessage: string; sha256Checksum?: string; storagePath?: string }) =>
    request<{ message: string; data: EcnDetailData }>(`/ecns/${encodeURIComponent(id)}/check-in`, {
      method: 'POST',
      body: JSON.stringify(dto),
    }),
  rollback: (id: string, dto: { reason: string; restoreLibrary?: 'MAESTRA' | 'SOPORTE' }) =>
    request<{ message: string; data: EcnDetailData }>(`/ecns/${encodeURIComponent(id)}/rollback`, {
      method: 'POST',
      body: JSON.stringify(dto),
    }),
};

export interface EcsInventoryItem {
  id: string;
  project_id: string;
  code: string;
  name: string;
  description: string | null;
  item_type: string;
  current_library: 'TRABAJO' | 'SOPORTE' | 'MAESTRA';
  current_version: string;
  registered_version: string;
  authorized_version: string | null;
  authorized_checksum?: string | null;
  authorized_at?: string | null;
  file_path: string;
  sha256_checksum: string;
  is_locked: boolean;
  locked_by?: string | null;
  locked_at?: string | null;
  author_id: string | null;
  author_name?: string | null;
  author_code?: string | null;
  target_branch: string | null;
  resource_kind: 'FILE' | 'DIRECTORY';
  github_repo_full_name: string | null;
  github_url: string | null;
  version_count?: number;
  path_history_count?: number;
  related_rfc_count?: number;
  created_at: string;
  updated_at: string;
}

export interface EcsGovernanceMember {
  userId: string;
  code: string;
  name: string;
  accountActive: boolean;
  membershipActive: boolean;
  projectAssigned: boolean;
  profiles: string[];
  projectRoles: Array<{ roleCode: string; title: string | null; isLead: boolean }>;
  internalPermissions: {
    canReadEcs: boolean;
    canRegisterOrBindEcs: boolean;
    canOperateLibrariesCheckOutIn: boolean;
    canFreezeBaseline: boolean;
    canAssessImpact: boolean;
    canSubmitRfc: boolean;
  };
}

export interface EcsInventoryResponse {
  project: { id: string; code: string; name: string; status: string; rawStatus: string };
  permissions: {
    activeRoleId: CanonicalRoleId;
    canRegisterOrEdit: boolean;
    directVersionEditAllowed: boolean;
    internalMemberSummary: EcsGovernanceMember | null;
  };
  librarySummary: { total: number; TRABAJO: number; SOPORTE: number; MAESTRA: number; locked: number };
  githubContext: {
    linked: boolean;
    validationStatus: string;
    repositoryFullName: string | null;
    primaryBranch: string | null;
    strategy: string | null;
    proposedBranches: Array<{ name: string; purpose?: string; baseBranch?: string; protected?: boolean; ecsPathPrefix?: string }>;
  };
  governance: {
    scope: 'INTERNAL_SCM_TRACEFLOW';
    note: string;
    members: EcsGovernanceMember[];
  };
  items: EcsInventoryItem[];
}

export interface EcsGitHubResourcesData {
  linked: boolean;
  remoteStatus: 'AVAILABLE' | 'DEGRADED' | 'UNLINKED';
  warning: string | null;
  repositoryFullName: string | null;
  primaryBranch: string | null;
  selectedBranch: string | null;
  branches: Array<{ name: string; commitSha: string; protected: boolean }>;
  proposedBranches: Array<{ name: string; purpose?: string; baseBranch?: string; protected?: boolean; ecsPathPrefix?: string }>;
  truncated?: boolean;
  resources: Array<{ path: string; type: 'blob' | 'tree'; sha: string; size: number | null }>;
}

export interface EcsDetailData {
  project: { id: string; code: string; name: string; status: string };
  item: EcsInventoryItem;
  versionSummary: {
    registeredVersion: string;
    registeredChecksum: string;
    authorizedVersion: string | null;
    authorizedChecksum: string | null;
    authorizedAt: string | null;
    latestRemoteCommitSha: string | null;
    latestRemoteCommitShortSha: string | null;
    latestRemoteCommitMessage: string | null;
    latestRemoteCommitAuthor: string | null;
    latestRemoteCommitDate: string | null;
    latestRemoteCommitUrl: string | null;
    hasControlledVersionRecord: boolean;
    versionMismatchWarning: string | null;
  };
  versions: Array<{
    id: string;
    version_number: string;
    sha256_checksum: string;
    storage_path: string;
    storage_status: string;
    check_in_by_name?: string | null;
    check_in_by_code?: string | null;
    change_order_code?: string | null;
    commit_message: string;
    created_at: string;
  }>;
  pathHistory: Array<{
    id: string;
    old_path: string;
    new_path: string;
    change_type: string;
    git_commit_sha: string;
    status?: string;
    detected_at: string;
  }>;
  relatedRfcs: Array<{
    id: string;
    code: string;
    title: string;
    status: string;
    priority: string;
    classification: string;
    requester_name?: string | null;
    created_at: string;
  }>;
  remoteStatus: 'AVAILABLE' | 'DEGRADED' | 'UNLINKED';
  remoteError: string | null;
  remoteCommits: Array<{
    sha: string;
    shortSha: string;
    message: string;
    authorName: string;
    authorLogin: string | null;
    date: string;
    htmlUrl: string | null;
  }>;
  branchContext: {
    targetBranch: string | null;
    branchState: { name: string; sha: string; protected: boolean | null } | null;
    strategy: string | null;
    proposedBranches: Array<{ name: string; purpose?: string; baseBranch?: string; protected?: boolean; ecsPathPrefix?: string }>;
  };
  governance: EcsInventoryResponse['governance'];
}

export interface ProjectBaselineItemRecord {
  baseline_id: string;
  ecs_version_id: string;
  added_at: string;
  ecs_id: string;
  ecs_code: string;
  ecs_name: string;
  item_type: string;
  current_library: 'TRABAJO' | 'SOPORTE' | 'MAESTRA';
  file_path: string;
  version_number: string;
  sha256_checksum: string;
  storage_status: string;
  commit_message: string;
  change_order_id: string | null;
  change_order_code: string | null;
  rfc_id: string | null;
  rfc_code: string | null;
}

export interface ProjectBaselineRecord {
  id: string;
  project_id: string;
  code: string;
  name: string;
  version_label: string;
  status: 'CONGELADA' | 'OBSOLETA';
  frozen_by: string;
  frozen_by_name?: string | null;
  frozen_by_code?: string | null;
  frozen_at: string;
  item_count?: number;
  items: ProjectBaselineItemRecord[];
}

export interface EligibleBaselineVersionRecord {
  version_id: string;
  ecs_id: string;
  ecs_code: string;
  ecs_name: string;
  item_type: string;
  current_library: 'TRABAJO' | 'SOPORTE' | 'MAESTRA';
  file_path: string;
  version_number: string;
  sha256_checksum: string;
  storage_status: string;
  commit_message: string;
  change_order_id: string | null;
  change_order_code: string | null;
  created_at: string;
}

export interface ProjectBaselinesResponse {
  project: {
    id: string;
    code: string;
    name: string;
    status: string;
    rawStatus?: string;
  };
  permissions: {
    activeRoleId: string;
    canManageBaselines: boolean;
    frozenBaselinesImmutable: boolean;
  };
  baselines: ProjectBaselineRecord[];
  eligibleVersions: EligibleBaselineVersionRecord[];
  allVersionsCount: number;
}

export interface CompareFileDiffItem {
  filename: string;
  previousFilename: string | null;
  status: 'added' | 'modified' | 'removed' | 'renamed' | 'copied' | 'changed';
  additions: number;
  deletions: number;
  changes: number;
  patch?: string | null;
}

export interface VersionCompareResponse {
  project: { id: string; code: string; name: string; status: string };
  policyInvariant: {
    remoteCommitsAutoAuthorizeVersions: boolean;
    message: string;
  };
  githubContext: {
    linked: boolean;
    repositoryFullName: string | null;
    primaryBranch: string | null;
  };
  selectedEcs: {
    id: string;
    code: string;
    name: string;
    filePath: string;
    registeredVersion: string;
    authorizedVersion: string | null;
  } | null;
  remoteStatus: 'AVAILABLE' | 'DEGRADED' | 'UNLINKED';
  remoteError: string | null;
  branches: Array<{ name: string; protected: boolean }>;
  recentCommits: EcsDetailData['remoteCommits'];
  baseRef: string | null;
  headRef: string | null;
  summary: {
    added: number;
    modified: number;
    removed: number;
    renamed: number;
    totalFiles: number;
  };
  comparison: {
    baseRef: string;
    headRef: string;
    status: 'identical' | 'ahead' | 'behind' | 'diverged';
    aheadBy: number;
    behindBy: number;
    totalCommits: number;
    htmlUrl: string | null;
    files: CompareFileDiffItem[];
    commits: EcsDetailData['remoteCommits'];
  } | null;
  controlledVersions: EcsDetailData['versions'];
  pathHistory: EcsDetailData['pathHistory'];
}

export interface ProjectTraceabilityResponse {
  project: { id: string; code: string; name: string; status: string };
  githubContext: {
    linked: boolean;
    repositoryFullName: string | null;
    primaryBranch: string | null;
  };
  summary: {
    totalEcs: number;
    totalBaselines: number;
    frozenBaselines: number;
    totalRfcs: number;
    totalChangeOrders: number;
    totalGitHubEvents: number;
    totalAuditEntries: number;
  };
  matrices: Array<{
    ecsId: string;
    ecsCode: string;
    ecsName: string;
    currentLibrary: 'TRABAJO' | 'SOPORTE' | 'MAESTRA';
    registeredVersion: string;
    authorizedVersion: string | null;
    filePath: string;
    targetBranch: string | null;
    rfcs: Array<{
      id: string;
      code: string;
      title: string;
      status: string;
      priority: string;
      classification: string;
      requester_name?: string | null;
      created_at: string;
    }>;
    changeOrders: Array<{
      id: string;
      code: string;
      rfc_id: string;
      rfc_code: string;
      ecs_id: string;
      status: string;
      qa_result?: string | null;
      uat_result?: string | null;
      version_number?: string | null;
    }>;
    baselines: Array<{
      baseline_id: string;
      baseline_code: string;
      baseline_name: string;
      version_label: string;
      baseline_status: 'CONGELADA' | 'OBSOLETA';
      version_number: string;
      frozen_at: string;
    }>;
  }>;
  githubEvents: Array<{
    id: string;
    delivery_id: string;
    event_type: string;
    processing_status: string;
    correlation_status: string;
    received_at: string;
    after_sha: string | null;
    before_sha: string | null;
    git_ref: string | null;
    head_commit_message: string | null;
  }>;
  audits: Array<{
    id: string;
    sequence_number: number;
    event_code: string | null;
    timestamp: string;
    actor_role: string;
    operation: string;
    entity_name: string;
    entity_id: string;
    result_status: string;
    curr_log_hash: string;
  }>;
}

export const ecsApi = {
  list: (projectId: string, signal?: AbortSignal) =>
    request<{ message: string; data: EcsInventoryResponse }>(
      `/projects/${encodeURIComponent(projectId)}/ecs`,
      { method: 'GET', signal },
    ),

  getGitHubResources: (projectId: string, params: { branch?: string; q?: string } = {}, signal?: AbortSignal) => {
    const query = new URLSearchParams();
    if (params.branch) query.set('branch', params.branch);
    if (params.q) query.set('q', params.q);
    const qs = query.toString();
    return request<{ message: string; data: EcsGitHubResourcesData }>(
      `/projects/${encodeURIComponent(projectId)}/ecs/github-resources${qs ? `?${qs}` : ''}`,
      { method: 'GET', signal },
    );
  },

  getGovernance: (projectId: string, signal?: AbortSignal) =>
    request<{ message: string; data: { librarySummary: EcsInventoryResponse['librarySummary']; libraryPolicies: Array<{ library: string; label: string; custodian: string; mutableDirect: boolean; description: string }>; governance: EcsInventoryResponse['governance'] } }>(
      `/projects/${encodeURIComponent(projectId)}/ecs/governance`,
      { method: 'GET', signal },
    ),

  getDetail: (projectId: string, ecsId: string, signal?: AbortSignal) =>
    request<{ message: string; data: EcsDetailData }>(
      `/projects/${encodeURIComponent(projectId)}/ecs/${encodeURIComponent(ecsId)}`,
      { method: 'GET', signal },
    ),

  create: (
    projectId: string,
    payload: {
      code: string;
      name: string;
      description?: string;
      itemType: string;
      currentLibrary?: 'TRABAJO' | 'SOPORTE' | 'MAESTRA';
      filePath: string;
      targetBranch?: string;
      resourceKind?: 'FILE' | 'DIRECTORY';
      authorId?: string;
    },
  ) =>
    request<{ message: string; data: EcsInventoryItem }>(
      `/projects/${encodeURIComponent(projectId)}/ecs`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  update: (
    projectId: string,
    ecsId: string,
    payload: {
      name?: string;
      description?: string;
      itemType?: string;
      filePath?: string;
      targetBranch?: string;
      resourceKind?: 'FILE' | 'DIRECTORY';
      authorId?: string | null;
    },
  ) =>
    request<{ message: string; data: EcsInventoryItem }>(
      `/projects/${encodeURIComponent(projectId)}/ecs/${encodeURIComponent(ecsId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    ),

  getBaselines: (projectId: string, signal?: AbortSignal) =>
    request<{ message: string; data: ProjectBaselinesResponse }>(
      `/projects/${encodeURIComponent(projectId)}/baselines`,
      { method: 'GET', signal },
    ),

  getBaselineDetail: (projectId: string, baselineId: string, signal?: AbortSignal) =>
    request<{ message: string; data: { project: ProjectBaselinesResponse['project']; baseline: ProjectBaselineRecord } }>(
      `/projects/${encodeURIComponent(projectId)}/baselines/${encodeURIComponent(baselineId)}`,
      { method: 'GET', signal },
    ),

  createBaseline: (
    projectId: string,
    payload: { code: string; name: string; versionLabel: string; ecsVersionIds: string[] },
  ) =>
    request<{ message: string; data: ProjectBaselineRecord }>(
      `/projects/${encodeURIComponent(projectId)}/baselines`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  markBaselineObsolete: (projectId: string, baselineId: string, reason?: string) =>
    request<{ message: string; data: ProjectBaselineRecord }>(
      `/projects/${encodeURIComponent(projectId)}/baselines/${encodeURIComponent(baselineId)}/obsolete`,
      { method: 'PATCH', body: JSON.stringify({ reason }) },
    ),

  compareVersions: (
    projectId: string,
    params: { baseRef?: string; headRef?: string; ecsId?: string } = {},
    signal?: AbortSignal,
  ) => {
    const query = new URLSearchParams();
    if (params.baseRef) query.set('baseRef', params.baseRef);
    if (params.headRef) query.set('headRef', params.headRef);
    if (params.ecsId) query.set('ecsId', params.ecsId);
    const qs = query.toString();
    return request<{ message: string; data: VersionCompareResponse }>(
      `/projects/${encodeURIComponent(projectId)}/ecs/compare${qs ? `?${qs}` : ''}`,
      { method: 'GET', signal },
    );
  },

  getTraceability: (
    projectId: string,
    params: { ecsId?: string; rfcId?: string } = {},
    signal?: AbortSignal,
  ) => {
    const query = new URLSearchParams();
    if (params.ecsId) query.set('ecsId', params.ecsId);
    if (params.rfcId) query.set('rfcId', params.rfcId);
    const qs = query.toString();
    return request<{ message: string; data: ProjectTraceabilityResponse }>(
      `/projects/${encodeURIComponent(projectId)}/ecs/traceability${qs ? `?${qs}` : ''}`,
      { method: 'GET', signal },
    );
  },
};

export interface AdminUserRecord {
  id: string;
  code: string;
  username: string;
  email: string;
  fullName: string;
  organization: string;
  position: string;
  status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
  primaryRoleCode: string;
  assignedRoleCodes: string[];
  assignedProjectCodes: string[];
  canCreateProjects: boolean;
  projectCreationAuthorizedBy: string | null;
  projectCreationAuthorizedAt: string | null;
  githubUsername: string | null;
  githubUserId: number | null;
  githubIdentityStatus: 'UNVERIFIED' | 'DECLARED' | 'VERIFIED';
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminUsersSummary {
  total: number;
  active: number;
  suspended: number;
  inactive: number;
  authorizedProjectManagers: number;
}

export interface UserInvitationRecord {
  id: string;
  channel: 'EMAIL' | 'GITHUB';
  email?: string | null;
  github_username?: string | null;
  organization_id?: string | null;
  organization_code?: string | null;
  organization_name?: string | null;
  project_id?: string | null;
  intended_role_id: number;
  intended_role_code?: string;
  intended_role_name?: string;
  status: 'PENDING' | 'CANCELLED' | 'EXPIRED' | 'ACCEPTED';
  invited_by: string;
  invited_by_code?: string;
  invited_by_name?: string;
  notes?: string | null;
  created_at: string;
  updated_at: string;
  expires_at?: string | null;
}

export interface OrganizationRecord {
  id: string;
  code: string;
  name: string;
  slug: string;
  legal_name?: string | null;
  tax_id?: string | null;
  status: 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  created_at: string;
}

export interface OrganizationMemberRecord {
  id: string;
  organization_id: string;
  user_id: string;
  role_in_org: 'OWNER' | 'ADMIN' | 'MEMBER' | 'AUDITOR';
  status: 'ACTIVE' | 'SUSPENDED';
  joined_at: string;
  user_code?: string;
  user_full_name?: string;
  user_email?: string;
}

export const adminApi = {
  listUsers: async (params?: {
    search?: string;
    status?: string;
    role?: string;
    canCreateProjects?: string;
  }) => {
    const query = new URLSearchParams();
    if (params?.search) query.set('search', params.search);
    if (params?.status) query.set('status', params.status);
    if (params?.role) query.set('role', params.role);
    if (params?.canCreateProjects !== undefined && params.canCreateProjects !== '') {
      query.set('canCreateProjects', params.canCreateProjects);
    }
    const qs = query.toString();
    return request<{ total: number; summary: AdminUsersSummary; data: AdminUserRecord[] }>(
      `/admin/users${qs ? `?${qs}` : ''}`,
      { method: 'GET' }
    );
  },

  getUserDetail: async (id: string) => {
    return request<{ data: AdminUserRecord }>(`/admin/users/${encodeURIComponent(id)}`, {
      method: 'GET',
    });
  },

  createUser: async (dto: {
    fullName: string;
    email: string;
    username?: string;
    position?: string;
    organization?: string;
    organizationId?: string;
    githubUsername?: string;
    password: string;
    status?: string;
    roleCodes?: string[];
    primaryRoleCode?: string;
    authorizeProjectCreation?: boolean;
  }) => {
    return request<{ message: string; data: AdminUserRecord }>('/admin/users', {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  },

  updateUser: async (
    id: string,
    dto: { fullName?: string; position?: string; organization?: string; githubUsername?: string }
  ) => {
    return request<{ message: string; data: AdminUserRecord }>(
      `/admin/users/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(dto),
      }
    );
  },

  updateUserStatus: async (id: string, status: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE', reason?: string) => {
    return request<{ message: string; data: AdminUserRecord }>(
      `/admin/users/${encodeURIComponent(id)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status, reason }),
      }
    );
  },

  updateUserRoles: async (id: string, roleCodes: string[], primaryRoleCode?: string) => {
    return request<{ message: string; data: AdminUserRecord }>(
      `/admin/users/${encodeURIComponent(id)}/roles`,
      {
        method: 'PUT',
        body: JSON.stringify({ roleCodes, primaryRoleCode }),
      }
    );
  },

  updateProjectCreationAuth: async (id: string, authorized: boolean, reason?: string) => {
    return request<{ message: string; data: AdminUserRecord }>(
      `/admin/users/${encodeURIComponent(id)}/project-creation-auth`,
      {
        method: 'PATCH',
        body: JSON.stringify({ authorized, reason }),
      }
    );
  },

  listInvitations: async (params?: { status?: string; channel?: string; organizationId?: string }) => {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.channel) query.set('channel', params.channel);
    if (params?.organizationId) query.set('organizationId', params.organizationId);
    const qs = query.toString();
    return request<{ total: number; data: UserInvitationRecord[] }>(
      `/admin/invitations${qs ? `?${qs}` : ''}`,
      { method: 'GET' }
    );
  },

  createInvitation: async (dto: {
    channel: 'EMAIL' | 'GITHUB';
    email?: string;
    githubUsername?: string;
    intendedRoleCode: string;
    organizationId?: string;
    notes?: string;
  }) => {
    return request<{ message: string; data: UserInvitationRecord }>('/admin/invitations', {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  },

  updateInvitationStatus: async (
    id: string,
    status: 'CANCELLED' | 'EXPIRED',
    reason?: string
  ) => {
    return request<{ message: string; data: UserInvitationRecord }>(
      `/admin/invitations/${encodeURIComponent(id)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status, reason }),
      }
    );
  },
};

export const organizationsApi = {
  getOrganizations: async () => {
    return request<{ total: number; data: OrganizationRecord[] }>('/organizations', {
      method: 'GET',
    });
  },

  createOrganization: async (dto: {
    code: string;
    name: string;
    slug: string;
    legalName?: string;
    taxId?: string;
  }) => {
    return request<{ message: string; data: OrganizationRecord }>('/organizations', {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  },

  getMembers: async (idOrSlug: string) => {
    return request<{ total: number; data: OrganizationMemberRecord[] }>(
      `/organizations/${encodeURIComponent(idOrSlug)}/members`,
      { method: 'GET' }
    );
  },

  addMember: async (
    idOrSlug: string,
    dto: { userCodeOrEmailOrId: string; roleInOrg?: 'OWNER' | 'ADMIN' | 'MEMBER' | 'AUDITOR' }
  ) => {
    return request<{ message: string; data: OrganizationMemberRecord }>(
      `/organizations/${encodeURIComponent(idOrSlug)}/members`,
      {
        method: 'POST',
        body: JSON.stringify(dto),
      }
    );
  },

  updateMemberStatus: async (
    idOrSlug: string,
    userId: string,
    status: 'ACTIVE' | 'SUSPENDED'
  ) => {
    return request<{ message: string; data: OrganizationMemberRecord }>(
      `/organizations/${encodeURIComponent(idOrSlug)}/members/${encodeURIComponent(userId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }
    );
  },
};
