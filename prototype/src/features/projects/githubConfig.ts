import type {
  GitHubBranchSyncSummary,
  GitHubConfigContextData,
  GitHubConfigContextEcsReference,
  GitHubDirectoryRepositoryItem,
  GitStrategyCode,
  GitStrategyContract,
} from '../../types/github';

export type ProposedBranchPurpose =
  | 'INTEGRATION'
  | 'RELEASE'
  | 'HOTFIX'
  | 'FEATURE'
  | 'SPEC'
  | 'IMPLEMENTATION'
  | 'AUDIT';

export interface ProposedBranchDraft {
  id: string;
  name: string;
  purpose: ProposedBranchPurpose;
  baseBranch: string;
  protected: boolean;
  ecsPathPrefix: string;
}

export interface TempGitConfigDraft {
  installationId: number | null;
  repoId: number | null;
  strategy: GitStrategyCode;
  primaryBranch: string;
  proposedBranches: ProposedBranchDraft[];
  sourceSnapshotId: string | null;
  sourceSnapshotVersion: number | null;
  sourceDeliverablesRevisionId: string | null;
  sourceDeliverablesVersion: number | null;
}

export const DEFAULT_GIT_STRATEGIES: Record<GitStrategyCode, GitStrategyContract> = {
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
    label: 'GitHub Flow (Rama Principal + Ramas Cortas)',
    description: 'Flujo ágil orientado a pull requests directos hacia la rama principal.',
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
    description: 'Integración frecuente sobre rama principal protegida con ramas efímeras.',
    defaultPrimaryBranch: 'main',
    suggestedAdditionalBranches: [
      { name: 'release/v1.0', purpose: 'RELEASE', protected: true },
    ],
    shortLivedRecommended: true,
  },
  SPEC_BRANCH: {
    code: 'SPEC_BRANCH',
    label: 'Spec-Branch (Especificación + Implementación + Auditoría)',
    description: 'Ramas trazables por especificación, código generado y evidencia SDD.',
    defaultPrimaryBranch: 'main',
    suggestedAdditionalBranches: [
      { name: 'spec/baseline', purpose: 'SPEC', protected: true },
      { name: 'impl/modulo-base', purpose: 'IMPLEMENTATION', protected: false },
      { name: 'audit/conformidad', purpose: 'AUDIT', protected: true },
    ],
    shortLivedRecommended: true,
  },
};

export const PURPOSE_LABELS: Record<ProposedBranchPurpose, string> = {
  INTEGRATION: 'Integración',
  RELEASE: 'Release / Entrega',
  HOTFIX: 'Corrección urgente',
  FEATURE: 'Funcionalidad',
  SPEC: 'Especificación',
  IMPLEMENTATION: 'Implementación',
  AUDIT: 'Auditoría / Conformidad',
};

export function validateGitBranchName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'El nombre de la rama es obligatorio.';
  if (trimmed.length > 100) return `La rama '${trimmed}' supera 100 caracteres.`;
  if (trimmed === 'HEAD') return 'HEAD está reservado por Git.';
  if (/[\s~^:?*[\]\\]/.test(trimmed)) {
    return `La rama '${trimmed}' contiene espacios o caracteres inválidos (~ ^ : ? * [ ] \\).`;
  }
  if (trimmed.startsWith('/') || trimmed.endsWith('/') || trimmed.startsWith('.') || trimmed.endsWith('.')) {
    return `La rama '${trimmed}' no puede empezar ni terminar con '/' o '.'.`;
  }
  if (trimmed.includes('..') || trimmed.includes('//') || trimmed.includes('@{') || trimmed.includes('/.') || trimmed.endsWith('.lock')) {
    return `La rama '${trimmed}' contiene secuencias no válidas ('..', '//', '@{', '/.' o '.lock').`;
  }
  if (!/^[A-Za-z0-9._/-]+$/.test(trimmed)) {
    return `La rama '${trimmed}' solo admite letras, dígitos, '.', '_', '-' y '/'.`;
  }
  return null;
}

export function buildProposedBranchesForStrategy(
  strategy: GitStrategyCode,
  primaryBranch: string,
  contracts: GitStrategyContract[] = [],
  scmDirectories: string[] = [],
): ProposedBranchDraft[] {
  const contract = contracts.find(c => c.code === strategy) ?? DEFAULT_GIT_STRATEGIES[strategy];
  const defaultPrefix = scmDirectories[0] ?? '';
  return contract.suggestedAdditionalBranches.map((item, idx) => ({
    id: `branch-${strategy.toLowerCase()}-${idx + 1}`,
    name: item.name,
    purpose: item.purpose,
    baseBranch: primaryBranch,
    protected: item.protected,
    ecsPathPrefix: defaultPrefix,
  }));
}

export function rebaseTempGitConfigPrimary(
  draft: TempGitConfigDraft,
  nextPrimaryBranch: string,
  repoSwitch?: { installationId?: number | null; repoId?: number | null },
): TempGitConfigDraft {
  const oldPrimary = draft.primaryBranch.trim();
  const cleanNext = nextPrimaryBranch;
  const effectiveNextBase = cleanNext.trim() || oldPrimary || 'main';
  return {
    ...draft,
    ...(repoSwitch?.installationId !== undefined ? { installationId: repoSwitch.installationId } : {}),
    ...(repoSwitch?.repoId !== undefined ? { repoId: repoSwitch.repoId } : {}),
    primaryBranch: cleanNext,
    proposedBranches: draft.proposedBranches.map((branch) => {
      const currentBase = branch.baseBranch.trim();
      const shouldRebase =
        !currentBase ||
        currentBase === oldPrimary ||
        Boolean(repoSwitch && (currentBase === 'main' || currentBase === 'master'));
      return shouldRebase ? { ...branch, baseBranch: effectiveNextBase } : branch;
    }),
  };
}

export function createInitialTempGitConfig(
  context: GitHubConfigContextData,
  selectedInstallationId: number | null,
  selectedRepo: GitHubDirectoryRepositoryItem | null,
): TempGitConfigDraft {
  const savedRevision = context.persistence?.draft ?? context.persistence?.confirmed ?? null;
  if (savedRevision) {
    return {
      installationId: savedRevision.installationId,
      repoId: savedRevision.githubRepoId,
      strategy: savedRevision.config.strategy,
      primaryBranch: savedRevision.config.primaryBranch,
      proposedBranches: savedRevision.config.proposedBranches.map((b, idx) => ({
        id: `branch-saved-${idx + 1}`,
        name: b.name,
        purpose: b.purpose,
        baseBranch: b.baseBranch || savedRevision.config.primaryBranch,
        protected: b.protected,
        ecsPathPrefix: b.ecsPathPrefix || '',
      })),
      sourceSnapshotId: savedRevision.config.sourceSnapshotId ?? context.methodology.snapshotId,
      sourceSnapshotVersion: savedRevision.config.sourceSnapshotVersion ?? context.methodology.snapshotVersion,
      sourceDeliverablesRevisionId:
        savedRevision.config.sourceDeliverablesRevisionId ?? context.deliverables?.revisionId ?? null,
      sourceDeliverablesVersion:
        savedRevision.config.sourceDeliverablesVersion ?? context.deliverables?.version ?? null,
    };
  }

  const strategy: GitStrategyCode = context.methodology.suggestedStrategy ?? 'GITHUB_FLOW';
  const contract = context.strategies.find(s => s.code === strategy) ?? DEFAULT_GIT_STRATEGIES[strategy];
  const primaryBranch = selectedRepo?.defaultBranch || contract.defaultPrimaryBranch || 'main';
  return {
    installationId: selectedInstallationId,
    repoId: selectedRepo?.id ?? null,
    strategy,
    primaryBranch,
    proposedBranches: buildProposedBranchesForStrategy(
      strategy,
      primaryBranch,
      context.strategies,
      context.methodology.scmDirectories,
    ),
    sourceSnapshotId: context.methodology.snapshotId,
    sourceSnapshotVersion: context.methodology.snapshotVersion,
    sourceDeliverablesRevisionId: context.deliverables?.revisionId ?? null,
    sourceDeliverablesVersion: context.deliverables?.version ?? null,
  };
}

export function hasTempGitConfigChanges(draft: TempGitConfigDraft, baseline: TempGitConfigDraft): boolean {
  return JSON.stringify(draft) !== JSON.stringify(baseline);
}

export interface TempGitValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  branchErrors: Record<string, string>;
  dimensions: {
    structural: {
      valid: boolean;
      errors: string[];
      warnings: string[];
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
  };
}

export function validateTempGitConfig(input: {
  draft: TempGitConfigDraft;
  canConfigure: boolean;
  canReadCatalog: boolean;
  canLinkApp?: boolean;
  canWriteSelectedBranch: boolean;
  selectedRepo: GitHubDirectoryRepositoryItem | null;
  existingBranches: string[];
  ecsReferences: GitHubConfigContextEcsReference[];
  hasConfirmedMethodology?: boolean;
  suggestedStrategy?: GitStrategyCode | null;
  currentSnapshotId: string | null;
  currentSnapshotVersion: number | null;
  currentDeliverablesRevisionId?: string | null;
}): TempGitValidationResult {
  const structuralErrors: string[] = [];
  const structuralWarnings: string[] = [];
  const methodologicalWarnings: string[] = [];
  const operationalBlocking: string[] = [];
  const operationalWarnings: string[] = [];
  const branchErrors: Record<string, string> = {};

  if (!input.selectedRepo) {
    structuralErrors.push('Selecciona un repositorio autorizado para configurar su estructura Git.');
  }

  const primary = input.draft.primaryBranch.trim();
  const primaryErr = validateGitBranchName(primary);
  if (primaryErr) {
    structuralErrors.push(`Rama principal: ${primaryErr}`);
  }

  const existingSet = new Set(input.existingBranches.map(b => b.trim()));
  const seenLower = new Set<string>();

  for (const branch of input.draft.proposedBranches) {
    const clean = branch.name.trim();
    const prefix = branch.ecsPathPrefix.trim();
    if (prefix && (prefix.startsWith('/') || prefix.includes('..'))) {
      const msg = `Ruta ECS inválida '${prefix}' en '${clean || branch.id}'.`;
      structuralErrors.push(msg);
      branchErrors[branch.id] = msg;
    }

    const nameErr = validateGitBranchName(clean);
    if (nameErr) {
      structuralErrors.push(nameErr);
      branchErrors[branch.id] ??= nameErr;
      continue;
    }
    if (clean === primary) {
      const msg = `La rama '${clean}' duplica la rama principal.`;
      structuralErrors.push(msg);
      branchErrors[branch.id] ??= msg;
      continue;
    }
    const key = clean.toLowerCase();
    if (seenLower.has(key)) {
      const msg = `Rama propuesta duplicada: '${clean}'.`;
      structuralErrors.push(msg);
      branchErrors[branch.id] ??= msg;
      continue;
    }
    seenLower.add(key);

    const base = branch.baseBranch.trim() || primary;
    const baseErr = validateGitBranchName(base);
    if (baseErr) {
      const msg = `Rama base inválida '${base}' en '${clean}': ${baseErr}`;
      structuralErrors.push(msg);
      branchErrors[branch.id] ??= msg;
    } else if (base !== primary && !existingSet.has(base)) {
      const msg = `La rama '${clean}' conserva la referencia residual '${base}' distinta de '${primary}'.`;
      structuralErrors.push(msg);
      branchErrors[branch.id] ??= msg;
    }

    if (existingSet.has(clean)) {
      structuralWarnings.push(`La rama '${clean}' ya existe en GitHub (se usará como existente sin recrearse).`);
    }
  }

  let methodStatus: 'ALIGNED' | 'CUSTOM_STRATEGY' | 'NO_METHODOLOGY' | 'STALE_REFERENCES' = 'ALIGNED';
  let methodCompatible = true;
  const hasMeth = input.hasConfirmedMethodology ?? Boolean(input.currentSnapshotId || input.draft.sourceSnapshotId);
  if (!hasMeth) {
    methodStatus = 'NO_METHODOLOGY';
    methodCompatible = false;
    methodologicalWarnings.push('Sin metodología MIMCP confirmada: el borrador se guarda de forma referencial.');
  } else {
    if (
      (input.draft.sourceSnapshotId && input.currentSnapshotId && input.draft.sourceSnapshotId !== input.currentSnapshotId) ||
      (input.draft.sourceSnapshotVersion && input.currentSnapshotVersion && input.draft.sourceSnapshotVersion !== input.currentSnapshotVersion)
    ) {
      methodStatus = 'STALE_REFERENCES';
      methodCompatible = false;
      methodologicalWarnings.push(
        `El snapshot metodológico MIMCP cambió (v${input.draft.sourceSnapshotVersion ?? '?'} -> v${input.currentSnapshotVersion ?? '?'}): revalida la estrategia sugerida.`,
      );
    }
    if (
      input.draft.sourceDeliverablesRevisionId &&
      input.currentDeliverablesRevisionId &&
      input.draft.sourceDeliverablesRevisionId !== input.currentDeliverablesRevisionId
    ) {
      methodStatus = 'STALE_REFERENCES';
      methodCompatible = false;
      methodologicalWarnings.push('La revisión confirmada de entregables cambió: revalida los prefijos ECS.');
    }
    if (input.suggestedStrategy && input.draft.strategy !== input.suggestedStrategy) {
      if (methodStatus === 'ALIGNED') methodStatus = 'CUSTOM_STRATEGY';
      methodologicalWarnings.push(
        `Estrategia personalizada (${input.draft.strategy}): distinta de la recomendada por MIMCP (${input.suggestedStrategy}).`,
      );
    }
    if (input.draft.strategy === 'TRUNK_BASED' && input.draft.proposedBranches.length > 2) {
      methodologicalWarnings.push('Trunk-Based recomienda mantener un máximo de 2 ramas de soporte.');
    }
  }
  if (input.ecsReferences.length === 0) {
    methodologicalWarnings.push('Sin referencias ECS oficiales o confirmadas todavía para validar rutas.');
  }

  if (!input.canReadCatalog) {
    operationalBlocking.push('La instalación seleccionada no tiene capacidad de lectura verificada.');
  }
  if (input.selectedRepo?.linkStatus === 'LINKED_OTHER') {
    structuralErrors.push('El repositorio ya está vinculado a otro proyecto en TraceFlow.');
    operationalBlocking.push('El repositorio ya pertenece operativamente a otro proyecto.');
  }
  if (input.selectedRepo && !input.canWriteSelectedBranch) {
    operationalBlocking.push(
      'La confirmación operativa requiere escritura acreditada en la rama seleccionada.',
    );
  }
  if (input.canLinkApp === false) {
    operationalBlocking.push('La GitHub App carece de contents:write para confirmar y vincular operativamente.');
  }
  if (input.selectedRepo && input.existingBranches.length === 0) {
    operationalBlocking.push(
      `Repositorio vacío sin ramas publicadas: '${primary || 'main'}' operará solo como referencia en borrador hasta existir en GitHub.`,
    );
  } else if (input.selectedRepo && primary && !existingSet.has(primary)) {
    operationalBlocking.push(`La rama principal '${primary}' no existe aún en GitHub.`);
  }
  if (!input.canConfigure) {
    operationalWarnings.push('Perfil de solo consulta: puedes previsualizar la estructura, pero no guardar ni confirmar.');
  }

  const structuralValid = structuralErrors.length === 0;
  const canSaveDraft = input.canConfigure && input.canReadCatalog && structuralValid && input.selectedRepo?.linkStatus !== 'LINKED_OTHER';
  const canConfirmOperational = canSaveDraft && operationalBlocking.length === 0;

  return {
    valid: structuralValid,
    errors: structuralErrors,
    warnings: [...structuralWarnings, ...methodologicalWarnings, ...operationalBlocking, ...operationalWarnings],
    branchErrors,
    dimensions: {
      structural: {
        valid: structuralValid,
        errors: structuralErrors,
        warnings: structuralWarnings,
      },
      methodological: {
        compatible: methodCompatible,
        status: methodStatus,
        warnings: methodologicalWarnings,
      },
      operational: {
        available: operationalBlocking.length === 0,
        canSaveDraft,
        canConfirmOperational,
        blockingReasons: operationalBlocking,
        warnings: operationalWarnings,
      },
    },
  };
}

export interface GitStructurePreviewNode {
  name: string;
  kind: 'PRIMARY_EXISTING' | 'PRIMARY_INITIAL' | 'EXISTING_REMOTE' | 'PROPOSED_NEW' | 'PROPOSED_EXISTING';
  baseBranch?: string;
  protected: boolean;
  ecsPathPrefix?: string;
}

export function buildGitStructurePreview(input: {
  draft: TempGitConfigDraft;
  selectedRepo: GitHubDirectoryRepositoryItem | null;
  existingBranches: string[];
  ecsReferences: GitHubConfigContextEcsReference[];
}): {
  repoFullName: string;
  primaryBranch: string;
  nodes: GitStructurePreviewNode[];
  ecsPaths: string[];
} {
  const primary = input.draft.primaryBranch.trim() || 'main';
  const existingSet = new Set(input.existingBranches);
  const proposedByName = new Map(input.draft.proposedBranches.map(b => [b.name.trim(), b]));

  const nodes: GitStructurePreviewNode[] = [
    {
      name: primary,
      kind: existingSet.has(primary) ? 'PRIMARY_EXISTING' : 'PRIMARY_INITIAL',
      protected: true,
    },
  ];

  for (const existing of input.existingBranches) {
    if (existing === primary || proposedByName.has(existing)) continue;
    nodes.push({
      name: existing,
      kind: 'EXISTING_REMOTE',
      protected: false,
    });
  }

  for (const branch of input.draft.proposedBranches) {
    const clean = branch.name.trim();
    if (!clean || clean === primary) continue;
    nodes.push({
      name: clean,
      kind: existingSet.has(clean) ? 'PROPOSED_EXISTING' : 'PROPOSED_NEW',
      baseBranch: branch.baseBranch.trim() || primary,
      protected: branch.protected,
      ecsPathPrefix: branch.ecsPathPrefix.trim() || undefined,
    });
  }

  const ecsPaths = Array.from(new Set(input.ecsReferences.map(e => e.path))).slice(0, 8);
  return {
    repoFullName: input.selectedRepo?.fullName || 'repositorio-por-seleccionar',
    primaryBranch: primary,
    nodes,
    ecsPaths,
  };
}

export function summarizeBranchSync(
  draft: TempGitConfigDraft,
  repoFullName: string,
  existingBranches: string[],
): GitHubBranchSyncSummary {
  const existingSet = new Set(existingBranches.map(b => b.trim()));
  const primary = draft.primaryBranch.trim();
  const branches = draft.proposedBranches
    .map(b => ({
      name: b.name.trim(),
      purpose: b.purpose,
      baseBranch: b.baseBranch.trim() || primary,
      ecsPathPrefix: b.ecsPathPrefix.trim(),
      existsRemote: existingSet.has(b.name.trim()),
    }))
    .filter(b => Boolean(b.name));
  const proposedExistingRemote = branches.filter(b => b.existsRemote).length;
  return {
    readOnly: true,
    repoFullName,
    primaryBranch: primary,
    primaryBranchExistsRemote: Boolean(primary && existingSet.has(primary)),
    proposedTotal: branches.length,
    proposedExistingRemote,
    proposedPendingCreation: branches.length - proposedExistingRemote,
    branches,
  };
}

export function getConfirmedGitConfigMeta(persistence: GitHubConfigContextData['persistence'] | undefined) {
  const revision = persistence?.confirmed;
  if (!revision || !persistence) return null;

  if (!persistence.linkedIntegration) {
    return {
      label: `Revisión desvinculada v${revision.version}`,
      detail: 'vínculo local retirado',
      badgeClass: 'border-slate-300 bg-slate-100 text-slate-950',
    };
  }
  if (persistence.clientMode === 'mock') {
    return {
      label: `Confirmación simulada v${revision.version}`,
      detail: 'simulación local, sin acreditación live',
      badgeClass: 'border-amber-300 bg-amber-100 text-amber-950',
    };
  }
  if (persistence.realLinkAccredited) {
    return {
      label: `Vinculación real v${revision.version}`,
      detail: 'acreditada en GitHub live',
      badgeClass: 'border-emerald-300 bg-emerald-100 text-emerald-950',
    };
  }
  return {
    label: `Vinculación live degradada v${revision.version}`,
    detail: 'vínculo live sin acreditación vigente',
    badgeClass: 'border-rose-300 bg-rose-100 text-rose-950',
  };
}

export function getActiveLinkBannerMeta(persistence: GitHubConfigContextData['persistence'] | undefined): {
  kind: 'LINKED_LIVE' | 'LINKED_MOCK' | 'DEGRADED' | 'UNLINKED' | 'NONE';
  label: string;
  detail: string;
} {
  const linked = persistence?.linkedIntegration ?? null;
  const confirmed = persistence?.confirmed ?? null;
  const isMock = persistence?.clientMode === 'mock';

  if (linked) {
    if (linked.validationStatus !== 'VALIDATED') {
      return {
        kind: 'DEGRADED',
        label: `Vínculo degradado (${linked.validationStatus})`,
        detail: linked.validationErrorMessage || `Requiere verificar acceso sobre ${linked.repoFullName}.`,
      };
    }
    if (!isMock && !linked.hasAccreditedWrite) {
      return {
        kind: 'DEGRADED',
        label: 'Escritura pendiente de acreditación',
        detail: `Verifica el acceso vigente sobre ${linked.defaultBranch} en ${linked.repoFullName}.`,
      };
    }
    return isMock
      ? {
          kind: 'LINKED_MOCK',
          label: `Vínculo simulado (${linked.repoFullName})`,
          detail: 'Confirmación en modo mock: permite probar flujo local sin acreditar GitHub real.',
        }
      : {
          kind: 'LINKED_LIVE',
          label: `Repositorio vinculado (${linked.repoFullName})`,
          detail: `Rama principal ${linked.defaultBranch} · acceso validado en GitHub real.`,
        };
  }

  if (confirmed) {
    return {
      kind: 'UNLINKED',
      label: `Revisión v${confirmed.version} desvinculada (UNLINKED)`,
      detail: `Se conserva el historial hasta v${confirmed.version} sobre ${confirmed.repoFullName}; confirma un borrador para vincular de nuevo.`,
    };
  }

  return {
    kind: 'NONE',
    label: 'Sin repositorio vinculado',
    detail: 'Guarda un borrador y confírmalo para vincular un repositorio autorizado.',
  };
}
