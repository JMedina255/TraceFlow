import crypto from 'node:crypto';
import { BadRequestException, ForbiddenException } from '@nestjs/common';

export type GitStrategyCode = 'GIT_FLOW' | 'GITHUB_FLOW' | 'TRUNK_BASED' | 'SPEC_BRANCH';
const BRANCH_WRITE_REQUIRED = 'La escritura en la rama seleccionada requiere acreditación vigente.';

export type ProposedBranchPurpose =
  | 'INTEGRATION'
  | 'RELEASE'
  | 'HOTFIX'
  | 'FEATURE'
  | 'SPEC'
  | 'IMPLEMENTATION'
  | 'AUDIT';

export const PROPOSED_BRANCH_PURPOSES: ProposedBranchPurpose[] = [
  'INTEGRATION',
  'RELEASE',
  'HOTFIX',
  'FEATURE',
  'SPEC',
  'IMPLEMENTATION',
  'AUDIT',
];

export interface GitStrategyContract {
  code: GitStrategyCode;
  label: string;
  description: string;
  defaultPrimaryBranch: string;
  suggestedAdditionalBranches: Array<{
    name: string;
    purpose: ProposedBranchPurpose;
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
  purpose: ProposedBranchPurpose;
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

export interface GitHubConfigDimensions {
  structural: {
    valid: boolean;
    errors: string[];
    warnings: string[];
    branchErrors: Record<string, string>;
  };
  methodological: {
    compatible: boolean;
    status: 'ALIGNED' | 'CUSTOM_STRATEGY' | 'NO_METHODOLOGY' | 'STALE_REFERENCES';
    warnings: string[];
  };
  operational: {
    available: boolean;
    canSaveDraft: boolean;
    canConfirmOperational: boolean;
    blockingReasons: string[];
    warnings: string[];
  };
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
    unlinkedIntegration: boolean;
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
    purpose: ProposedBranchPurpose;
    baseBranch: string;
    ecsPathPrefix: string;
    existsRemote: boolean;
  }>;
}

export interface GitHubConfigContextResponse {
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
  deliverables: {
    hasConfirmedRevision: boolean;
    revisionId: string | null;
    version: number | null;
  };
  ecsReferences: GitHubConfigContextEcsReference[];
  strategies: GitStrategyContract[];
  persistence: {
    available: boolean;
    clientMode: 'live' | 'mock';
    realLinkAccredited: boolean;
    draft: GitHubConfigRevision | null;
    confirmed: GitHubConfigRevision | null;
    history: GitHubConfigHistoryEntry[];
    branchSyncSummary: GitHubBranchSyncSummary | null;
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

export const GIT_STRATEGY_CONTRACTS: Record<GitStrategyCode, GitStrategyContract> = {
  GIT_FLOW: {
    code: 'GIT_FLOW',
    label: 'Git Flow (Principal + Integración + Release/Hotfix)',
    description: 'Flujo estructurado con ramas estables para entregas formales y control de compuertas CCB.',
    defaultPrimaryBranch: 'main',
    suggestedAdditionalBranches: [
      { name: 'develop', purpose: 'INTEGRATION', protected: true },
      { name: 'release/v1.0', purpose: 'RELEASE', protected: true },
      { name: 'hotfix/v1.0', purpose: 'HOTFIX', protected: false },
    ],
    shortLivedRecommended: false,
  },
  GITHUB_FLOW: {
    code: 'GITHUB_FLOW',
    label: 'GitHub Flow (Rama Principal + Ramas Cortas de Cambio)',
    description: 'Flujo ágil orientado a pull requests directos hacia la rama principal por cada iteración.',
    defaultPrimaryBranch: 'main',
    suggestedAdditionalBranches: [
      { name: 'feature/sprint-1', purpose: 'FEATURE', protected: false },
      { name: 'hotfix/critico', purpose: 'HOTFIX', protected: false },
    ],
    shortLivedRecommended: true,
  },
  TRUNK_BASED: {
    code: 'TRUNK_BASED',
    label: 'Trunk-Based Development (Integración Continua)',
    description: 'Integración frecuente sobre rama principal protegida con ramas efímeras y tags de release.',
    defaultPrimaryBranch: 'main',
    suggestedAdditionalBranches: [
      { name: 'release/v1.0', purpose: 'RELEASE', protected: true },
    ],
    shortLivedRecommended: true,
  },
  SPEC_BRANCH: {
    code: 'SPEC_BRANCH',
    label: 'Spec-Branch (Especificación + Implementación + Auditoría)',
    description: 'Ramas trazables por especificación, código generado y evidencia de conformidad SDD.',
    defaultPrimaryBranch: 'main',
    suggestedAdditionalBranches: [
      { name: 'spec/baseline', purpose: 'SPEC', protected: true },
      { name: 'impl/modulo-base', purpose: 'IMPLEMENTATION', protected: false },
      { name: 'audit/conformidad', purpose: 'AUDIT', protected: true },
    ],
    shortLivedRecommended: true,
  },
};

export const TEMPLATE_TO_GIT_STRATEGY: Record<string, GitStrategyCode> = {
  CASCADA: 'GIT_FLOW',
  SCRUM: 'GITHUB_FLOW',
  SCRUMBAN: 'GIT_FLOW',
  DEVSECOPS: 'TRUNK_BASED',
  SDD: 'SPEC_BRANCH',
};

export function resolveSuggestedGitStrategy(templateCode?: string | null, explicitStrategy?: string | null): GitStrategyCode | null {
  const cleanExplicit = (explicitStrategy || '').trim().toUpperCase();
  if (cleanExplicit && Object.hasOwn(GIT_STRATEGY_CONTRACTS, cleanExplicit)) {
    return cleanExplicit as GitStrategyCode;
  }
  const cleanTpl = (templateCode || '').trim().toUpperCase();
  return TEMPLATE_TO_GIT_STRATEGY[cleanTpl] ?? null;
}

export function validateGitBranchName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'El nombre de la rama es obligatorio.';
  if (trimmed.length > 100) return `La rama '${trimmed}' supera el límite de 100 caracteres.`;
  if (trimmed === 'HEAD') return 'El identificador reservado HEAD no puede usarse como nombre de rama.';
  if (/[\s~^:?*[\]\\]/.test(trimmed)) {
    return `La rama '${trimmed}' contiene espacios o caracteres prohibidos por Git (~ ^ : ? * [ ] \\).`;
  }
  if (trimmed.startsWith('/') || trimmed.endsWith('/') || trimmed.startsWith('.') || trimmed.endsWith('.')) {
    return `La rama '${trimmed}' no puede comenzar ni terminar con '/' o '.'.`;
  }
  if (trimmed.includes('..') || trimmed.includes('//') || trimmed.includes('@{') || trimmed.includes('/.') || trimmed.endsWith('.lock')) {
    return `La rama '${trimmed}' contiene secuencias inválidas ('..', '//', '@{', '/.' o '.lock').`;
  }
  if (!/^[A-Za-z0-9._/-]+$/.test(trimmed)) {
    return `La rama '${trimmed}' solo admite caracteres alfanuméricos, '.', '_', '-' y '/'.`;
  }
  return null;
}

export function computeGitConfigHash(config: PersistedGitHubConfig): string {
  const canonical = {
    installationId: config.installationId,
    repoId: config.repoId,
    repoFullName: config.repoFullName,
    strategy: config.strategy,
    primaryBranch: config.primaryBranch,
    proposedBranches: config.proposedBranches.map((b) => ({
      name: b.name,
      purpose: b.purpose,
      baseBranch: b.baseBranch,
      protected: b.protected,
      ecsPathPrefix: b.ecsPathPrefix,
    })),
    sourceSnapshotId: config.sourceSnapshotId,
    sourceSnapshotVersion: config.sourceSnapshotVersion,
    sourceDeliverablesRevisionId: config.sourceDeliverablesRevisionId,
    sourceDeliverablesVersion: config.sourceDeliverablesVersion,
  };
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export function evaluateGitConfigDimensions(input: {
  canConfigure: boolean;
  canReadCatalog: boolean;
  canLinkWithAppPermissions: boolean;
  canPushToSelectedRepo: boolean;
  hasSelectedRepo: boolean;
  repoLinkedToOther?: boolean;
  primaryBranch: string;
  primaryBranchExistsRemote: boolean;
  existingBranches: string[];
  proposedBranches: Array<{ name: string; purpose?: ProposedBranchPurpose; baseBranch?: string; ecsPathPrefix?: string }>;
  strategy: GitStrategyCode;
  hasConfirmedMethodology: boolean;
  suggestedStrategy: GitStrategyCode | null;
  ecsReferences: GitHubConfigContextEcsReference[];
  baselineSnapshotId?: string | null;
  currentSnapshotId?: string | null;
  baselineSnapshotVersion?: number | null;
  currentSnapshotVersion?: number | null;
  baselineDeliverablesRevisionId?: string | null;
  currentDeliverablesRevisionId?: string | null;
}): GitHubConfigDimensions {
  const structuralErrors: string[] = [];
  const structuralWarnings: string[] = [];
  const branchErrors: Record<string, string> = {};

  if (!input.hasSelectedRepo) {
    structuralErrors.push('Debes seleccionar un repositorio autorizado de la instalación para configurar ramas.');
  }

  const primary = input.primaryBranch.trim();
  const primaryErr = validateGitBranchName(primary);
  if (primaryErr) {
    structuralErrors.push(`Rama principal: ${primaryErr}`);
  }

  const seenNames = new Set<string>();
  const existingSet = new Set(input.existingBranches.map((b) => b.trim()));

  for (const branch of input.proposedBranches) {
    const clean = branch.name.trim();
    const prefix = (branch.ecsPathPrefix || '').trim();
    if (prefix && (prefix.startsWith('/') || prefix.includes('..'))) {
      const msg = `Ruta ECS inválida '${prefix}' en la rama '${clean || '(sin nombre)'}'.`;
      structuralErrors.push(msg);
      if (clean) branchErrors[clean] = msg;
    }

    const err = validateGitBranchName(clean);
    if (err) {
      structuralErrors.push(err);
      if (clean) branchErrors[clean] ??= err;
      continue;
    }
    if (clean === primary) {
      const msg = `La rama propuesta '${clean}' duplica la rama principal.`;
      structuralErrors.push(msg);
      branchErrors[clean] ??= msg;
    }
    const key = clean.toLowerCase();
    if (seenNames.has(key)) {
      const msg = `Nombre de rama propuesta duplicado: '${clean}'.`;
      structuralErrors.push(msg);
      branchErrors[clean] ??= msg;
    }
    seenNames.add(key);

    const base = (branch.baseBranch || '').trim() || primary;
    const baseErr = validateGitBranchName(base);
    if (baseErr) {
      const msg = `Rama base inválida '${base}' en '${clean}': ${baseErr}`;
      structuralErrors.push(msg);
      branchErrors[clean] ??= msg;
    } else if (base !== primary && !existingSet.has(base)) {
      const msg = `La rama '${clean}' apunta a la rama base residual '${base}', distinta de '${primary}' e inexistente en el repositorio.`;
      structuralErrors.push(msg);
      branchErrors[clean] ??= msg;
    }

    if (existingSet.has(clean)) {
      structuralWarnings.push(`La rama '${clean}' ya existe en GitHub (se usará como existente sin recrearse).`);
    }
  }

  // Compatibilidad metodológica
  const methodWarnings: string[] = [];
  let methodStatus: GitHubConfigDimensions['methodological']['status'] = 'ALIGNED';
  let compatible = true;

  if (!input.hasConfirmedMethodology) {
    methodStatus = 'NO_METHODOLOGY';
    compatible = false;
    methodWarnings.push('Sin metodología MIMCP confirmada: el borrador se valida sin snapshot metodológico vigente.');
  } else {
    if (
      (input.baselineSnapshotId && input.currentSnapshotId && input.baselineSnapshotId !== input.currentSnapshotId) ||
      (input.baselineSnapshotVersion && input.currentSnapshotVersion && input.baselineSnapshotVersion !== input.currentSnapshotVersion)
    ) {
      methodStatus = 'STALE_REFERENCES';
      compatible = false;
      methodWarnings.push(
        `El snapshot metodológico MIMCP cambió (v${input.baselineSnapshotVersion ?? '?'} -> v${input.currentSnapshotVersion ?? '?'}): revalida si la estrategia sigue alineada.`,
      );
    }
    if (
      input.baselineDeliverablesRevisionId &&
      input.currentDeliverablesRevisionId &&
      input.baselineDeliverablesRevisionId !== input.currentDeliverablesRevisionId
    ) {
      methodStatus = 'STALE_REFERENCES';
      compatible = false;
      methodWarnings.push('La revisión confirmada de entregables y ECS cambió: revalida prefijos y referencias ECS.');
    }
    if (input.suggestedStrategy && input.strategy !== input.suggestedStrategy) {
      if (methodStatus === 'ALIGNED') methodStatus = 'CUSTOM_STRATEGY';
      methodWarnings.push(
        `Estrategia personalizada (${input.strategy}): difiere de la sugerida por MIMCP (${input.suggestedStrategy}).`,
      );
    }
    if (input.strategy === 'TRUNK_BASED' && input.proposedBranches.length > 2) {
      methodWarnings.push('La estrategia Trunk-Based recomienda minimizar ramas permanentes (máximo 2 sugeridas).');
    }
  }
  if (input.ecsReferences.length === 0) {
    methodWarnings.push('Aún no hay referencias ECS oficiales o confirmadas para contrastar rutas del repositorio.');
  }

  // Disponibilidad operativa
  const blockingReasons: string[] = [];
  const opWarnings: string[] = [];

  if (!input.canReadCatalog) {
    blockingReasons.push('La instalación seleccionada no tiene capacidad de consulta verificada (metadata:read / contents:read).');
  }
  if (input.repoLinkedToOther) {
    blockingReasons.push('El repositorio ya se encuentra vinculado activamente a otro proyecto en TraceFlow.');
  }
  if (input.hasSelectedRepo && !input.canPushToSelectedRepo) {
    blockingReasons.push(BRANCH_WRITE_REQUIRED);
  }
  if (!input.canLinkWithAppPermissions) {
    blockingReasons.push('La GitHub App / instalación carece del permiso efectivo contents:write para vinculación operativa.');
  }
  if (input.hasSelectedRepo && input.existingBranches.length === 0) {
    blockingReasons.push(`Repositorio vacío sin ramas publicadas: '${primary || 'main'}' no existe aún en GitHub para vinculación operativa.`);
  } else if (input.hasSelectedRepo && primary && !input.primaryBranchExistsRemote) {
    blockingReasons.push(`La rama principal '${primary}' no existe en GitHub para vinculación operativa.`);
  }
  if (!input.canConfigure) {
    opWarnings.push('Perfil de solo consulta: tu rol actual permite previsualizar, pero no guardar borrador ni confirmar vinculación.');
  }

  const structuralValid = structuralErrors.length === 0;
  const canSaveDraft = input.canConfigure && input.canReadCatalog && structuralValid && !input.repoLinkedToOther;
  const canConfirmOperational = canSaveDraft && blockingReasons.length === 0;

  return {
    structural: {
      valid: structuralValid,
      errors: structuralErrors,
      warnings: structuralWarnings,
      branchErrors,
    },
    methodological: {
      compatible,
      status: methodStatus,
      warnings: methodWarnings,
    },
    operational: {
      available: blockingReasons.length === 0,
      canSaveDraft,
      canConfirmOperational,
      blockingReasons,
      warnings: opWarnings,
    },
  };
}

export function validateTempGitConfig(input: {
  canConfigure: boolean;
  canReadCatalog: boolean;
  canPushToSelectedRepo: boolean;
  hasSelectedRepo: boolean;
  primaryBranch: string;
  existingBranches: string[];
  proposedBranches: Array<{ name: string; baseBranch?: string; ecsPathPrefix?: string }>;
  strategy: GitStrategyCode;
  ecsReferences: GitHubConfigContextEcsReference[];
  baselineSnapshotId?: string | null;
  currentSnapshotId?: string | null;
  baselineSnapshotVersion?: number | null;
  currentSnapshotVersion?: number | null;
}): {
  valid: boolean;
  errors: string[];
  warnings: string[];
} {
  const existingSet = new Set(input.existingBranches.map((b) => b.trim()));
  const primary = input.primaryBranch.trim();
  const hasSnapshotMetadata = Boolean(
    input.currentSnapshotId ||
      input.baselineSnapshotId ||
      input.currentSnapshotVersion ||
      input.baselineSnapshotVersion,
  );
  const dimensions = evaluateGitConfigDimensions({
    canConfigure: input.canConfigure,
    canReadCatalog: input.canReadCatalog,
    canLinkWithAppPermissions: input.canPushToSelectedRepo,
    canPushToSelectedRepo: input.canPushToSelectedRepo,
    hasSelectedRepo: input.hasSelectedRepo,
    primaryBranch: primary,
    primaryBranchExistsRemote: existingSet.has(primary),
    existingBranches: input.existingBranches,
    proposedBranches: input.proposedBranches,
    strategy: input.strategy,
    hasConfirmedMethodology: hasSnapshotMetadata,
    suggestedStrategy: null,
    ecsReferences: input.ecsReferences,
    baselineSnapshotId: input.baselineSnapshotId,
    currentSnapshotId: input.currentSnapshotId,
    baselineSnapshotVersion: input.baselineSnapshotVersion,
    currentSnapshotVersion: input.currentSnapshotVersion,
  });
  return {
    valid: dimensions.structural.valid,
    errors: dimensions.structural.errors,
    warnings: [
      ...dimensions.structural.warnings,
      ...(hasSnapshotMetadata ? dimensions.methodological.warnings : []),
      ...dimensions.operational.warnings,
      ...(input.hasSelectedRepo && !input.canPushToSelectedRepo
        ? [BRANCH_WRITE_REQUIRED]
        : []),
      ...(input.hasSelectedRepo && input.existingBranches.length === 0
        ? dimensions.operational.blockingReasons.filter((r) => r.includes('Repositorio vacío'))
        : []),
    ],
  };
}

export function validateAndNormalizeGitConfig(params: {
  mode: 'DRAFT' | 'CONFIRM';
  installationId: number;
  accountLogin: string;
  repoId: number;
  repoOwner: string;
  repoName: string;
  repoFullName: string;
  repoDefaultBranch: string;
  repoVisibility: 'public' | 'private' | 'internal';
  repoPermissions: { pull: boolean; push: boolean; admin: boolean };
  repoLinkedToOther: boolean;
  existingBranches: string[];
  primaryBranchExistsRemote: boolean;
  strategy: GitStrategyCode;
  primaryBranch: string;
  proposedBranches: Array<{
    name: string;
    purpose: ProposedBranchPurpose;
    baseBranch?: string;
    protected?: boolean;
    ecsPathPrefix?: string;
  }>;
  sourceSnapshotId: string | null;
  sourceSnapshotVersion: number | null;
  sourceDeliverablesRevisionId: string | null;
  sourceDeliverablesVersion: number | null;
  hasConfirmedMethodology: boolean;
  suggestedStrategy: GitStrategyCode | null;
  ecsReferences: GitHubConfigContextEcsReference[];
  canReadCatalog: boolean;
  canLinkWithAppPermissions: boolean;
  canWriteSelectedBranch: boolean;
}): {
  config: PersistedGitHubConfig;
  hash: string;
  dimensions: GitHubConfigDimensions;
} {
  if (!Object.hasOwn(GIT_STRATEGY_CONTRACTS, params.strategy)) {
    throw new BadRequestException(`Estrategia Git no soportada: '${params.strategy}'.`);
  }

  const cleanPrimary = params.primaryBranch.trim();
  const normalizedBranches: PersistedProposedBranch[] = params.proposedBranches.map((branch) => ({
    name: branch.name.trim(),
    purpose: branch.purpose,
    baseBranch: (branch.baseBranch || '').trim() || cleanPrimary,
    protected: Boolean(branch.protected),
    ecsPathPrefix: (branch.ecsPathPrefix || '').trim(),
  }));

  const dimensions = evaluateGitConfigDimensions({
    canConfigure: true,
    canReadCatalog: params.canReadCatalog,
    canLinkWithAppPermissions: params.canLinkWithAppPermissions,
    canPushToSelectedRepo: params.canWriteSelectedBranch,
    hasSelectedRepo: true,
    repoLinkedToOther: params.repoLinkedToOther,
    primaryBranch: cleanPrimary,
    primaryBranchExistsRemote: params.primaryBranchExistsRemote,
    existingBranches: params.existingBranches,
    proposedBranches: normalizedBranches,
    strategy: params.strategy,
    hasConfirmedMethodology: params.hasConfirmedMethodology,
    suggestedStrategy: params.suggestedStrategy,
    ecsReferences: params.ecsReferences,
    baselineSnapshotId: params.sourceSnapshotId,
    currentSnapshotId: params.sourceSnapshotId,
    baselineSnapshotVersion: params.sourceSnapshotVersion,
    currentSnapshotVersion: params.sourceSnapshotVersion,
    baselineDeliverablesRevisionId: params.sourceDeliverablesRevisionId,
    currentDeliverablesRevisionId: params.sourceDeliverablesRevisionId,
  });

  if (!dimensions.structural.valid) {
    throw new BadRequestException(dimensions.structural.errors[0]);
  }

  if (params.mode === 'CONFIRM' && !dimensions.operational.canConfirmOperational) {
    const reason = dimensions.operational.blockingReasons[0] || 'La configuración Git no cumple condiciones operativas de vinculación.';
    if (!params.canWriteSelectedBranch || !params.canLinkWithAppPermissions) {
      throw new ForbiddenException(reason);
    }
    throw new BadRequestException(reason);
  }

  const config: PersistedGitHubConfig = {
    installationId: params.installationId,
    accountLogin: params.accountLogin,
    repoId: params.repoId,
    repoOwner: params.repoOwner,
    repoName: params.repoName,
    repoFullName: params.repoFullName,
    repoDefaultBranch: params.repoDefaultBranch,
    repoVisibility: params.repoVisibility,
    repoPermissions: { ...params.repoPermissions },
    repoEmptyAtEvaluation: params.existingBranches.length === 0,
    existingBranchesSample: params.existingBranches.slice(0, 20),
    strategy: params.strategy,
    primaryBranch: cleanPrimary,
    proposedBranches: normalizedBranches,
    sourceSnapshotId: params.sourceSnapshotId,
    sourceSnapshotVersion: params.sourceSnapshotVersion,
    sourceDeliverablesRevisionId: params.sourceDeliverablesRevisionId,
    sourceDeliverablesVersion: params.sourceDeliverablesVersion,
  };

  return {
    config,
    hash: computeGitConfigHash(config),
    dimensions,
  };
}

export function evaluateGitConfigRevalidation(params: {
  draft: GitHubConfigRevision | null;
  confirmed: GitHubConfigRevision | null;
  currentSnapshotId: string | null;
  currentSnapshotVersion: number | null;
  currentDeliverablesRevisionId: string | null;
  currentDeliverablesVersion: number | null;
  ecsReferences: GitHubConfigContextEcsReference[];
  remoteRepoReachable: boolean;
  remoteCanWrite: boolean;
  remoteHasPrimaryBranch: boolean;
  appCanLink: boolean;
  linkedIntegration: {
    github_repo_id: number;
    validation_status: string;
  } | null;
}): GitHubConfigRevalidation {
  const target = params.confirmed ?? params.draft;
  if (!target) {
    return {
      required: false,
      status: 'UNCONFIGURED',
      reasons: [],
      checks: {
        methodologyChanged: false,
        deliverablesChanged: false,
        permissionsRevoked: false,
        repoChangedOrUnavailable: false,
        primaryBranchMissing: false,
        ecsReferencesChanged: false,
        unlinkedIntegration: false,
      },
    };
  }

  const reasons: string[] = [];
  const unlinkedIntegration = Boolean(
    params.confirmed &&
      (!params.linkedIntegration || params.linkedIntegration.validation_status === 'UNLINKED'),
  );
  if (unlinkedIntegration) {
    reasons.push(
      'El repositorio vinculado fue desvinculado lógicamente (UNLINKED). Confirma una configuración vigente para reestablecer la vinculación.',
    );
  }
  const methodologyChanged =
    target.snapshotId !== params.currentSnapshotId ||
    (target.config.sourceSnapshotVersion ?? null) !== params.currentSnapshotVersion;
  if (methodologyChanged) {
    reasons.push(
      `La metodología MIMCP cambió (snapshot v${target.config.sourceSnapshotVersion ?? '0'} -> v${params.currentSnapshotVersion ?? '0'}).`,
    );
  }

  const deliverablesChanged =
    target.deliverablesRevisionId !== params.currentDeliverablesRevisionId ||
    (target.config.sourceDeliverablesVersion ?? null) !== params.currentDeliverablesVersion;
  if (deliverablesChanged) {
    reasons.push(
      `La revisión de entregables y ECS cambió (v${target.config.sourceDeliverablesVersion ?? '0'} -> v${params.currentDeliverablesVersion ?? '0'}).`,
    );
  }

  const permissionsRevoked = !params.appCanLink || !params.remoteCanWrite;
  if (permissionsRevoked && params.confirmed) {
    reasons.push('La rama requiere contents:write vigente y evidencia de escritura válida.');
  }

  const repoMismatch = Boolean(
    params.confirmed &&
      params.linkedIntegration &&
      params.linkedIntegration.validation_status !== 'UNLINKED' &&
      Number(params.linkedIntegration.github_repo_id) !== Number(target.githubRepoId),
  );
  const repoChangedOrUnavailable = !params.remoteRepoReachable || repoMismatch;
  if (repoChangedOrUnavailable) {
    reasons.push(
      repoMismatch
        ? 'El repositorio vinculado activo difiere de la revisión Git confirmada.'
        : `El repositorio '${target.repoFullName}' ya no es accesible en la instalación configurada.`,
    );
  }

  const primaryBranchMissing = params.remoteRepoReachable && !params.remoteHasPrimaryBranch;
  if (primaryBranchMissing) {
    reasons.push(`La rama principal '${target.config.primaryBranch}' no existe actualmente en '${target.repoFullName}'.`);
  }

  const knownEcsDirs = new Set(params.ecsReferences.map((e) => e.path.trim().toLowerCase()).filter(Boolean));
  const configuredPrefixes = target.config.proposedBranches
    .map((b) => b.ecsPathPrefix.trim().toLowerCase())
    .filter(Boolean);
  const ecsReferencesChanged = Boolean(
    deliverablesChanged &&
      configuredPrefixes.length > 0 &&
      knownEcsDirs.size > 0 &&
      configuredPrefixes.some((p) => ![...knownEcsDirs].some((k) => k.startsWith(p) || p.startsWith(k))),
  );
  if (ecsReferencesChanged) {
    reasons.push('Algunas rutas/prefijos ECS de las ramas propuestas ya no coinciden con las referencias confirmadas.');
  }

  if (!params.confirmed) {
    const draftNeedsReview = methodologyChanged || deliverablesChanged || !params.remoteRepoReachable;
    return {
      required: draftNeedsReview,
      status: draftNeedsReview ? 'NEEDS_REVALIDATION' : 'DRAFT_ONLY',
      reasons,
      checks: {
        methodologyChanged,
        deliverablesChanged,
        permissionsRevoked: false,
        repoChangedOrUnavailable,
        primaryBranchMissing: false,
        ecsReferencesChanged,
        unlinkedIntegration: false,
      },
    };
  }

  const operationalBlocked =
    unlinkedIntegration || permissionsRevoked || repoChangedOrUnavailable || primaryBranchMissing;
  const required = operationalBlocked || methodologyChanged || deliverablesChanged || ecsReferencesChanged;

  return {
    required,
    status: operationalBlocked
      ? 'OPERATIONAL_BLOCKED'
      : required
        ? 'NEEDS_REVALIDATION'
        : 'VALID',
    reasons,
    checks: {
      methodologyChanged,
      deliverablesChanged,
      permissionsRevoked,
      repoChangedOrUnavailable,
      primaryBranchMissing,
      ecsReferencesChanged,
      unlinkedIntegration,
    },
  };
}

export function buildBranchSyncSummary(params: {
  revision: GitHubConfigRevision | null;
  existingBranches: string[];
  primaryBranchExistsRemote: boolean;
}): GitHubBranchSyncSummary | null {
  if (!params.revision) return null;
  const existingSet = new Set(params.existingBranches.map((b) => b.trim()));
  const branches = params.revision.config.proposedBranches.map((b) => {
    const clean = b.name.trim();
    return {
      name: clean,
      purpose: b.purpose,
      baseBranch: b.baseBranch,
      ecsPathPrefix: b.ecsPathPrefix,
      existsRemote: existingSet.has(clean),
    };
  });
  const proposedExistingRemote = branches.filter((b) => b.existsRemote).length;
  return {
    readOnly: true,
    repoFullName: params.revision.repoFullName,
    primaryBranch: params.revision.config.primaryBranch,
    primaryBranchExistsRemote: params.primaryBranchExistsRemote,
    proposedTotal: branches.length,
    proposedExistingRemote,
    proposedPendingCreation: branches.length - proposedExistingRemote,
    branches,
  };
}

export interface BranchDependencyGraphNode {
  name: string;
  purpose: ProposedBranchPurpose;
  configuredBaseBranch: string;
  effectiveBaseBranch: string;
  protected: boolean;
  ecsPathPrefix: string;
}

export interface BranchDependencyValidationResult {
  valid: boolean;
  errorCode:
    | 'GITHUB_STRATEGY_UNSUPPORTED'
    | 'GITHUB_BRANCH_CONFIG_INVALID'
    | 'GITHUB_BRANCH_DEPENDENCY_CYCLE'
    | 'GITHUB_BRANCH_ECS_DEPENDENCY_INVALID'
    | null;
  reasons: string[];
  warnings: string[];
  nodes: BranchDependencyGraphNode[];
}

/**
 * Validates branch naming, base-branch dependency acyclicity, and ECS prefix references
 * against the confirmed Git configuration and active ECS catalog.
 */
export function validateBranchDependencyGraph(
  config: PersistedGitHubConfig,
  ecsReferences: GitHubConfigContextEcsReference[],
): BranchDependencyValidationResult {
  const reasons: string[] = [];
  const warnings: string[] = [];
  let errorCode: BranchDependencyValidationResult['errorCode'] = null;
  const fail = (code: NonNullable<BranchDependencyValidationResult['errorCode']>, reason: string) => {
    errorCode ??= code;
    reasons.push(reason);
  };

  if (!Object.hasOwn(GIT_STRATEGY_CONTRACTS, config.strategy)) {
    fail('GITHUB_STRATEGY_UNSUPPORTED', `Estrategia Git no soportada: '${config.strategy}'.`);
  }

  const primary = config.primaryBranch.trim();
  const primaryErr = validateGitBranchName(primary);
  if (primaryErr) {
    fail('GITHUB_BRANCH_CONFIG_INVALID', `Rama principal inválida: ${primaryErr}`);
  }

  const seenNames = new Set<string>([primary.toLowerCase()]);
  const knownEcsPaths = new Set(ecsReferences.map((item) => item.path.trim().toLowerCase()).filter(Boolean));
  const nodes: BranchDependencyGraphNode[] = [];
  const baseByNode = new Map<string, string>();

  for (const branch of config.proposedBranches) {
    const clean = branch.name.trim();
    const cleanErr = validateGitBranchName(clean);
    if (cleanErr) {
      fail('GITHUB_BRANCH_CONFIG_INVALID', cleanErr);
      continue;
    }

    const lowered = clean.toLowerCase();
    if (lowered === primary.toLowerCase()) {
      fail('GITHUB_BRANCH_CONFIG_INVALID', `La rama propuesta '${clean}' duplica la rama principal '${primary}'.`);
      continue;
    }
    if (seenNames.has(lowered)) {
      fail('GITHUB_BRANCH_CONFIG_INVALID', `Nombre de rama propuesta duplicado: '${clean}'.`);
      continue;
    }
    seenNames.add(lowered);

    const configuredBase = (branch.baseBranch || '').trim();
    const effectiveBase = configuredBase || primary;
    const baseErr = validateGitBranchName(effectiveBase);
    if (baseErr) {
      fail('GITHUB_BRANCH_CONFIG_INVALID', `Rama base inválida '${effectiveBase}' en '${clean}': ${baseErr}`);
      continue;
    }
    if (effectiveBase.toLowerCase() === lowered) {
      fail('GITHUB_BRANCH_DEPENDENCY_CYCLE', `La rama '${clean}' no puede depender de sí misma como rama base.`);
      continue;
    }

    const ecsPathPrefix = (branch.ecsPathPrefix || '').trim();
    if (ecsPathPrefix) {
      if (ecsPathPrefix.startsWith('/') || ecsPathPrefix.includes('..')) {
        fail('GITHUB_BRANCH_ECS_DEPENDENCY_INVALID', `Prefijo ECS inválido '${ecsPathPrefix}' en '${clean}'.`);
      } else if (knownEcsPaths.size > 0) {
        const prefixLower = ecsPathPrefix.toLowerCase();
        const matchesKnown = [...knownEcsPaths].some(
          (known) => known.startsWith(prefixLower) || prefixLower.startsWith(known),
        );
        if (!matchesKnown) {
          fail(
            'GITHUB_BRANCH_ECS_DEPENDENCY_INVALID',
            `El prefijo ECS '${ecsPathPrefix}' de '${clean}' no corresponde a ninguna referencia ECS vigente.`,
          );
        }
      }
    }

    baseByNode.set(lowered, effectiveBase.toLowerCase());
    nodes.push({
      name: clean,
      purpose: branch.purpose,
      configuredBaseBranch: configuredBase,
      effectiveBaseBranch: effectiveBase,
      protected: Boolean(branch.protected),
      ecsPathPrefix,
    });
  }

  const state = new Map<string, 'visiting' | 'visited'>();
  const hasCycle = (nodeKey: string): boolean => {
    const current = state.get(nodeKey);
    if (current === 'visiting') return true;
    if (current === 'visited') return false;
    state.set(nodeKey, 'visiting');
    const next = baseByNode.get(nodeKey);
    if (next && baseByNode.has(next) && hasCycle(next)) return true;
    state.set(nodeKey, 'visited');
    return false;
  };
  for (const key of baseByNode.keys()) {
    if (hasCycle(key)) {
      fail('GITHUB_BRANCH_DEPENDENCY_CYCLE', 'Se detectó una dependencia circular entre ramas propuestas.');
      break;
    }
  }

  if (config.strategy === 'TRUNK_BASED' && nodes.length > 2) {
    warnings.push('La estrategia Trunk-Based recomienda minimizar ramas permanentes (máximo 2 sugeridas).');
  }

  return {
    valid: reasons.length === 0,
    errorCode,
    reasons,
    warnings,
    nodes,
  };
}
