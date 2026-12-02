import type {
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
}

export const DEFAULT_GIT_STRATEGIES: Record<GitStrategyCode, GitStrategyContract> = {
  GIT_FLOW: {
    code: 'GIT_FLOW',
    label: 'Git Flow (Principal + Integración + Release/Hotfix)',
    description: 'Flujo estructurado con ramas estables para entregas formales y compuertas CCB.',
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

export function createInitialTempGitConfig(
  context: GitHubConfigContextData,
  selectedInstallationId: number | null,
  selectedRepo: GitHubDirectoryRepositoryItem | null,
): TempGitConfigDraft {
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
}

export function validateTempGitConfig(input: {
  draft: TempGitConfigDraft;
  canConfigure: boolean;
  canReadCatalog: boolean;
  selectedRepo: GitHubDirectoryRepositoryItem | null;
  existingBranches: string[];
  ecsReferences: GitHubConfigContextEcsReference[];
  currentSnapshotId: string | null;
  currentSnapshotVersion: number | null;
}): TempGitValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const branchErrors: Record<string, string> = {};

  if (!input.canReadCatalog) {
    errors.push('La instalación seleccionada no tiene capacidad de lectura verificada.');
  }
  if (!input.selectedRepo) {
    errors.push('Selecciona un repositorio autorizado para configurar su estructura Git.');
  }

  const primary = input.draft.primaryBranch.trim();
  const primaryErr = validateGitBranchName(primary);
  if (primaryErr) {
    errors.push(`Rama principal: ${primaryErr}`);
  }

  const existingSet = new Set(input.existingBranches.map(b => b.trim()));
  const seenLower = new Set<string>();

  for (const branch of input.draft.proposedBranches) {
    const clean = branch.name.trim();
    const prefix = branch.ecsPathPrefix.trim();
    if (prefix && (prefix.startsWith('/') || prefix.includes('..'))) {
      const msg = `Ruta ECS inválida '${prefix}' en '${clean || branch.id}'.`;
      errors.push(msg);
      branchErrors[branch.id] = msg;
    }

    const nameErr = validateGitBranchName(clean);
    if (nameErr) {
      errors.push(nameErr);
      branchErrors[branch.id] ??= nameErr;
      continue;
    }
    if (clean === primary) {
      const msg = `La rama '${clean}' duplica la rama principal.`;
      errors.push(msg);
      branchErrors[branch.id] ??= msg;
      continue;
    }
    const key = clean.toLowerCase();
    if (seenLower.has(key)) {
      const msg = `Rama propuesta duplicada: '${clean}'.`;
      errors.push(msg);
      branchErrors[branch.id] ??= msg;
      continue;
    }
    seenLower.add(key);

    if (existingSet.has(clean)) {
      warnings.push(`La rama '${clean}' ya existe en GitHub (se usará como existente sin recrearse).`);
    }
  }

  if (!input.canConfigure) {
    warnings.push('Perfil de solo consulta: puedes previsualizar la estructura, pero no confirmarla ni guardarla.');
  }
  if (input.selectedRepo && (!input.selectedRepo.permissions.push || !input.selectedRepo.canLinkWithCurrentPermissions)) {
    if (input.selectedRepo.linkStatus === 'LINKED_OTHER') {
      errors.push('El repositorio ya está vinculado a otro proyecto en TraceFlow.');
    } else {
      warnings.push('El repositorio seleccionado está en solo lectura (push=false): la vinculación y escritura quedan bloqueadas hasta ampliar permisos.');
    }
  }
  if (input.selectedRepo && input.existingBranches.length === 0) {
    warnings.push(`Repositorio vacío sin ramas publicadas: '${primary || 'main'}' actuará como rama inicial referencial sin crearse en GitHub.`);
  }
  if (input.draft.strategy === 'TRUNK_BASED' && input.draft.proposedBranches.length > 2) {
    warnings.push('Trunk-Based recomienda mantener un máximo de 2 ramas de soporte.');
  }
  if (
    (input.draft.sourceSnapshotId && input.currentSnapshotId && input.draft.sourceSnapshotId !== input.currentSnapshotId) ||
    (input.draft.sourceSnapshotVersion && input.currentSnapshotVersion && input.draft.sourceSnapshotVersion !== input.currentSnapshotVersion)
  ) {
    warnings.push(
      `El snapshot metodológico MIMCP cambió (v${input.draft.sourceSnapshotVersion ?? '?'} -> v${input.currentSnapshotVersion ?? '?'}): revisa la estrategia sugerida.`,
    );
  }
  if (input.ecsReferences.length === 0) {
    warnings.push('Sin referencias ECS oficiales o confirmadas todavía para validar rutas.');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    branchErrors,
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
      baseBranch: primary,
      protected: false,
    });
  }

  for (const branch of input.draft.proposedBranches) {
    const clean = branch.name.trim();
    if (!clean || clean === primary) continue;
    nodes.push({
      name: clean,
      kind: existingSet.has(clean) ? 'PROPOSED_EXISTING' : 'PROPOSED_NEW',
      baseBranch: branch.baseBranch || primary,
      protected: branch.protected,
      ecsPathPrefix: branch.ecsPathPrefix.trim() || undefined,
    });
  }

  const ecsPaths = Array.from(
    new Set([
      ...input.ecsReferences.map(r => r.path),
      ...input.draft.proposedBranches.map(b => b.ecsPathPrefix.trim()).filter(Boolean),
    ]),
  ).slice(0, 8);

  return {
    repoFullName: input.selectedRepo?.fullName ?? 'sin-repositorio-seleccionado',
    primaryBranch: primary,
    nodes,
    ecsPaths,
  };
}
