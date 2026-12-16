import type {
  GitHubDirectoryData,
  GitHubDirectoryLinkStatus,
  GitHubDirectoryRepositoryItem,
  GitHubRepoEffectiveAccess,
  GitHubRepositoryCapabilities,
} from '../../types/github';

export const LINK_STATUS_META: Record<GitHubDirectoryLinkStatus, { label: string; badgeClass: string }> = {
  UNLINKED: {
    label: 'Disponible',
    badgeClass: 'border-slate-300 bg-slate-100 text-slate-800',
  },
  LINKED_CURRENT: {
    label: 'Vinculado a este proyecto',
    badgeClass: 'border-emerald-300 bg-emerald-100 text-emerald-950',
  },
  LINKED_OTHER: {
    label: 'Ocupado en otro proyecto',
    badgeClass: 'border-amber-300 bg-amber-100 text-amber-950',
  },
};

export const ACCESS_META: Record<GitHubRepoEffectiveAccess, { label: string; badgeClass: string }> = {
  WRITE_PUSH: {
    label: 'Escritura acreditada',
    badgeClass: 'border-indigo-300 bg-indigo-100 text-indigo-950',
  },
  READ_ONLY: {
    label: 'Solo lectura acreditada',
    badgeClass: 'border-sky-300 bg-sky-100 text-sky-950',
  },
  NO_ACCESS: {
    label: 'Sin acceso',
    badgeClass: 'border-rose-300 bg-rose-100 text-rose-950',
  },
  SIMULATED: {
    label: 'Escritura simulada',
    badgeClass: 'border-amber-300 bg-amber-100 text-amber-950',
  },
};

export const BRANCH_WRITE_LABEL: Record<GitHubRepositoryCapabilities['writeStatus'], string> = {
  SIMULATED: 'Simulación de escritura',
  NOT_GRANTED: 'Token sin permiso de escritura vigente',
  NOT_VERIFIED: 'Escritura sin acreditar en esta rama',
  RESTRICTED: 'Escritura restringida por reglas o protección de rama',
  UNAVAILABLE: 'GitHub no permitió verificar las reglas de rama',
  VERIFIED: 'Escritura acreditada en esta rama',
};

export const VISIBILITY_LABELS: Record<'public' | 'private' | 'internal', string> = {
  public: 'Público',
  private: 'Privado',
  internal: 'Interno',
};

export function getDirectoryEmptyState(data: GitHubDirectoryData): {
  kind: 'OK' | 'NO_INSTALLATION' | 'INSUFFICIENT_PERMISSIONS' | 'UNREACHABLE' | 'EMPTY_REPO_LIST';
  title: string;
  description: string;
} {
  if (data.installations.length === 0) {
    return {
      kind: 'NO_INSTALLATION',
      title: 'Sin instalación organizacional registrada',
      description: 'La organización propietaria aún no tiene una instalación GitHub App activa asociada en TraceFlow.',
    };
  }
  if (data.state === 'INSUFFICIENT_PERMISSIONS' || !data.capabilities.readCatalog.enabled) {
    return {
      kind: 'INSUFFICIENT_PERMISSIONS',
      title: 'Permisos insuficientes para consultar el catálogo',
      description: data.summary || 'Faltan permisos mínimos de solo lectura (metadata:read, contents:read) en la instalación.',
    };
  }
  const selected = data.installations.find(i => i.installationId === data.selectedInstallationId) ?? data.installations[0];
  if (selected && !selected.reachable) {
    return {
      kind: 'UNREACHABLE',
      title: 'Instalación no alcanzable en GitHub',
      description: selected.error || 'No fue posible consultar la instalación en la API de GitHub.',
    };
  }
  if (data.indicators.totalRepositories === 0) {
    return {
      kind: 'EMPTY_REPO_LIST',
      title: 'Instalación sin repositorios autorizados',
      description: 'La instalación seleccionada no expone repositorios accesibles para la GitHub App.',
    };
  }
  return {
    kind: 'OK',
    title: '',
    description: '',
  };
}

export function resolveSelectedRepository(
  items: GitHubDirectoryRepositoryItem[],
  currentSelectedId: number | null,
): GitHubDirectoryRepositoryItem | null {
  if (items.length === 0) return null;
  if (currentSelectedId !== null) {
    const found = items.find(i => i.id === currentSelectedId);
    if (found) return found;
  }
  return items[0];
}
