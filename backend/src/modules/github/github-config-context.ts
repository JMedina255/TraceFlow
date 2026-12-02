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
  ecsReferences: GitHubConfigContextEcsReference[];
  strategies: GitStrategyContract[];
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

export interface TempGitConfigValidationInput {
  canConfigure: boolean;
  canReadCatalog: boolean;
  canPushToSelectedRepo: boolean;
  hasSelectedRepo: boolean;
  primaryBranch: string;
  existingBranches: string[];
  proposedBranches: Array<{ name: string; ecsPathPrefix?: string }>;
  strategy: GitStrategyCode;
  ecsReferences: GitHubConfigContextEcsReference[];
  baselineSnapshotId?: string | null;
  currentSnapshotId?: string | null;
  baselineSnapshotVersion?: number | null;
  currentSnapshotVersion?: number | null;
}

export function validateTempGitConfig(input: TempGitConfigValidationInput): {
  valid: boolean;
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!input.canReadCatalog) {
    errors.push('La conexión o instalación seleccionada no tiene capacidad de lectura verificada.');
  }
  if (!input.hasSelectedRepo) {
    errors.push('Debes seleccionar un repositorio autorizado de la instalación para configurar ramas.');
  }

  const primary = input.primaryBranch.trim();
  const primaryErr = validateGitBranchName(primary);
  if (primaryErr) errors.push(`Rama principal: ${primaryErr}`);

  const seenNames = new Set<string>();
  const existingSet = new Set(input.existingBranches.map((b) => b.trim()));

  for (const branch of input.proposedBranches) {
    const clean = branch.name.trim();
    const err = validateGitBranchName(clean);
    if (err) {
      errors.push(err);
      continue;
    }
    if (clean === primary) {
      errors.push(`La rama propuesta '${clean}' duplica la rama principal.`);
    }
    const key = clean.toLowerCase();
    if (seenNames.has(key)) {
      errors.push(`Nombre de rama propuesta duplicado: '${clean}'.`);
    }
    seenNames.add(key);

    if (existingSet.has(clean)) {
      warnings.push(`La rama '${clean}' ya existe en GitHub (se marcará como existente sin recrearse).`);
    }
    const prefix = (branch.ecsPathPrefix || '').trim();
    if (prefix && (prefix.startsWith('/') || prefix.includes('..'))) {
      errors.push(`Ruta ECS inválida '${prefix}' en la rama '${clean}'.`);
    }
  }

  if (!input.canConfigure) {
    warnings.push('Modo de solo consulta: tu rol actual permite previsualizar, pero no guardar configuración.');
  }
  if (input.hasSelectedRepo && !input.canPushToSelectedRepo) {
    warnings.push('El repositorio seleccionado está en solo lectura (push=false); la configuración temporal no podrá aplicarse ni vincularse hasta habilitar contents:write.');
  }
  if (input.hasSelectedRepo && input.existingBranches.length === 0) {
    warnings.push(`Repositorio vacío sin ramas publicadas: '${primary || 'main'}' operará como rama inicial referencial sin mutar GitHub.`);
  }
  if (input.strategy === 'TRUNK_BASED' && input.proposedBranches.length > 2) {
    warnings.push('La estrategia Trunk-Based recomienda minimizar ramas permanentes (máximo 2 sugeridas).');
  }
  if (
    (input.baselineSnapshotId && input.currentSnapshotId && input.baselineSnapshotId !== input.currentSnapshotId) ||
    (input.baselineSnapshotVersion && input.currentSnapshotVersion && input.baselineSnapshotVersion !== input.currentSnapshotVersion)
  ) {
    warnings.push(
      `El snapshot metodológico MIMCP cambió (v${input.baselineSnapshotVersion ?? '?'} -> v${input.currentSnapshotVersion ?? '?'}): revisa si la estrategia Git sigue alineada.`,
    );
  }
  if (input.ecsReferences.length === 0) {
    warnings.push('Aún no hay referencias ECS oficiales o confirmadas para contrastar rutas del repositorio.');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
