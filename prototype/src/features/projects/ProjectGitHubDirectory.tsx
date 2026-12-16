import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  FolderGit2,
  GitBranch,
  GitCommitHorizontal,
  RefreshCw,
  Search,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { projectsApi, TraceFlowApiError } from '../../services/api/apiClient';
import { GITHUB_STATE_META } from '../../types/github';
import type {
  GitHubBranchesData,
  GitHubCollaboratorsData,
  GitHubDirectoryData,
  GitHubDirectoryRepositoryItem,
  GitHubLastCommitData,
} from '../../types/github';
import {
  ACCESS_META,
  BRANCH_WRITE_LABEL,
  getDirectoryEmptyState,
  LINK_STATUS_META,
  resolveSelectedRepository,
  VISIBILITY_LABELS,
} from './githubDirectory';

interface ProjectGitHubDirectoryProps {
  projectId: string;
}

type DirectoryLoadState =
  | { kind: 'loading' }
  | { kind: 'denied'; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; data: GitHubDirectoryData };

function formatDate(value: string | null): string {
  if (!value) return 'Sin fecha';
  const ts = Date.parse(value);
  return Number.isNaN(ts) ? value : new Date(ts).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
}

function RepositoryCollaborators({ projectId, owner, repo, installationId }: {
  projectId: string;
  owner: string;
  repo: string;
  installationId: number;
}) {
  const [page, setPage] = useState(1);
  const [state, setState] = useState<
    | { kind: 'loading' }
    | { kind: 'ready'; data: GitHubCollaboratorsData }
    | { kind: 'error'; message: string }
  >({ kind: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    void projectsApi
      .getGitHubRepoCollaborators(projectId, owner, repo, { installationId, page, pageSize: 5 }, controller.signal)
      .then(res => {
        if (!controller.signal.aborted) setState({ kind: 'ready', data: res.data });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          kind: 'error',
          message: err instanceof TraceFlowApiError
            ? err.message
            : 'No se pudieron consultar los colaboradores.',
        });
      });
    return () => controller.abort();
  }, [projectId, owner, repo, installationId, page]);

  const changePage = (target: number) => {
    setState({ kind: 'loading' });
    setPage(target);
  };

  return (
    <section aria-label="Colaboradores" className="space-y-2 border-t border-gray-100 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex items-center gap-1.5 text-xs font-bold text-gray-900">
          <Users aria-hidden="true" className="size-3.5 text-indigo-700" /> Colaboradores
        </h4>
        {(page > 1 || (state.kind === 'ready' && state.data.pagination.hasMore)) && (
          <div className="flex items-center gap-1 text-[11px]" aria-label="Paginación de colaboradores">
            <button
              type="button"
              aria-label="Página anterior de colaboradores"
              disabled={page === 1 || state.kind === 'loading'}
              onClick={() => changePage(page - 1)}
              className="rounded border border-gray-300 px-1.5 py-0.5 disabled:opacity-40"
            >
              Ant.
            </button>
            <span>Pág. {page}</span>
            <button
              type="button"
              aria-label="Página siguiente de colaboradores"
              disabled={state.kind !== 'ready' || !state.data.pagination.hasMore}
              onClick={() => changePage(page + 1)}
              className="rounded border border-gray-300 px-1.5 py-0.5 disabled:opacity-40"
            >
              Sig.
            </button>
          </div>
        )}
      </div>
      {state.kind === 'loading' && <p role="status" className="text-xs text-gray-500">Cargando colaboradores…</p>}
      {state.kind === 'error' && <p role="alert" className="text-xs text-rose-700">{state.message}</p>}
      {state.kind === 'ready' && (state.data.collaborators.length === 0 ? (
        <p className="text-xs text-gray-500">{page === 1 ? 'No hay colaboradores visibles.' : 'No hay colaboradores en esta página.'}</p>
      ) : (
        <ul className="space-y-1.5">
          {state.data.collaborators.map(({ login, roleName, permissions }) => {
            const available = Object.entries(permissions)
              .map(([permission, granted]) => `${permission}: ${granted ? 'sí' : 'no'}`);
            return (
              <li key={login} className="rounded-lg border border-gray-100 bg-gray-50 px-2.5 py-1.5 text-xs">
                <p className="break-words font-mono font-semibold text-gray-900">{login}</p>
                <p className="break-words text-gray-600">{roleName ? `Rol: ${roleName}` : 'Rol no informado'}</p>
                <p className="text-gray-600">{available.join(' · ') || 'Permisos no informados'}</p>
              </li>
            );
          })}
        </ul>
      ))}
    </section>
  );
}

export function ProjectGitHubDirectory({ projectId }: ProjectGitHubDirectoryProps) {
  const [directoryState, setDirectoryState] = useState<DirectoryLoadState>({ kind: 'loading' });
  const [installationId, setInstallationId] = useState<number | undefined>(undefined);
  const [searchText, setSearchText] = useState('');
  const [visibilityFilter, setVisibilityFilter] = useState('ALL');
  const [linkFilter, setLinkFilter] = useState('ALL');
  const [permissionFilter, setPermissionFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [refreshTick, setRefreshTick] = useState(0);

  const [selectedRepoId, setSelectedRepoId] = useState<number | null>(null);
  const [branchPage, setBranchPage] = useState(1);
  const [branchesState, setBranchesState] = useState<
    | { kind: 'idle' }
    | { kind: 'loading' }
    | { kind: 'error'; message: string }
    | { kind: 'ready'; data: GitHubBranchesData }
  >({ kind: 'idle' });
  const [selectedBranch, setSelectedBranch] = useState<string>('');
  const [commitState, setCommitState] = useState<
    | { kind: 'idle' }
    | { kind: 'loading' }
    | { kind: 'error'; message: string }
    | { kind: 'ready'; data: GitHubLastCommitData }
  >({ kind: 'idle' });

  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    void projectsApi
      .getGitHubDirectory(
        projectId,
        {
          installationId,
          q: searchText,
          visibility: visibilityFilter,
          linkStatus: linkFilter,
          permission: permissionFilter,
          page,
          pageSize: 5,
        },
        controller.signal,
      )
      .then(res => {
        if (controller.signal.aborted) return;
        setDirectoryState({ kind: 'ready', data: res.data });
        const picked = resolveSelectedRepository(res.data.items, selectedRepoId);
        setSelectedRepoId(picked?.id ?? null);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof TraceFlowApiError && [401, 403].includes(err.statusCode)) {
          setDirectoryState({ kind: 'denied', message: err.message || 'Acceso denegado.' });
        } else {
          setDirectoryState({
            kind: 'error',
            message: err instanceof Error ? err.message : 'Error al consultar el directorio de repositorios.',
          });
        }
      });
    return () => controller.abort();
  }, [projectId, installationId, searchText, visibilityFilter, linkFilter, permissionFilter, page, refreshTick, selectedRepoId]);

  const selectedRepo: GitHubDirectoryRepositoryItem | null =
    directoryState.kind === 'ready'
      ? resolveSelectedRepository(directoryState.data.items, selectedRepoId)
      : null;

  const inspectCommit = useCallback(
    async (repo: GitHubDirectoryRepositoryItem, branchName: string) => {
      setSelectedBranch(branchName);
      setCommitState({ kind: 'loading' });
      try {
        const res = await projectsApi.getGitHubLastCommit(projectId, repo.ownerLogin, repo.name, {
          installationId: repo.installationId,
          branch: branchName,
        });
        setCommitState({ kind: 'ready', data: res.data });
      } catch (err: unknown) {
        setCommitState({
          kind: 'error',
          message: err instanceof Error ? err.message : 'Error al consultar último commit.',
        });
      }
    },
    [projectId],
  );

  const canReadCatalog = directoryState.kind === 'ready' && directoryState.data.capabilities.readCatalog.enabled;
  const repoOwner = selectedRepo?.ownerLogin ?? '';
  const repoName = selectedRepo?.name ?? '';
  const repoInstallationId = selectedRepo?.installationId;
  const repoDefaultBranch = selectedRepo?.defaultBranch ?? '';

  useEffect(() => {
    if (!repoOwner || !repoName || !canReadCatalog) {
      return;
    }
    const controller = new AbortController();
    void projectsApi
      .getGitHubRepoBranches(
        projectId,
        repoOwner,
        repoName,
        { installationId: repoInstallationId, page: branchPage, pageSize: 5 },
        controller.signal,
      )
      .then(res => {
        if (controller.signal.aborted) return;
        setBranchesState({ kind: 'ready', data: res.data });
        if (res.data.branches.length === 0) {
          setSelectedBranch('');
          setCommitState({ kind: 'idle' });
          return undefined;
        }
        const preferredBranch =
          res.data.branches.find(b => b.name === res.data.defaultBranch)?.name ?? res.data.branches[0].name;
        setSelectedBranch(preferredBranch);
        return projectsApi
          .getGitHubLastCommit(
            projectId,
            repoOwner,
            repoName,
            { installationId: repoInstallationId, branch: preferredBranch },
            controller.signal,
          )
          .then(commitRes => {
            if (!controller.signal.aborted) {
              setCommitState({ kind: 'ready', data: commitRes.data });
            }
          });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setBranchesState({
          kind: 'error',
          message: err instanceof Error ? err.message : 'Error al consultar ramas del repositorio.',
        });
      });
    return () => controller.abort();
  }, [projectId, canReadCatalog, repoOwner, repoName, repoInstallationId, repoDefaultBranch, branchPage]);

  const handleSelectRepo = (item: GitHubDirectoryRepositoryItem) => {
    setSelectedRepoId(item.id);
    setBranchPage(1);
    setSelectedBranch(item.defaultBranch);
    setBranchesState({ kind: 'loading' });
    setCommitState({ kind: 'loading' });
  };

  if (directoryState.kind === 'loading') {
    return (
      <p role="status" className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm text-indigo-950">
        Consultando instalaciones y repositorios GitHub en solo lectura…
      </p>
    );
  }

  if (directoryState.kind === 'denied') {
    return (
      <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
        <p className="font-semibold">Acceso denegado</p>
        <p className="mt-1">{directoryState.message}</p>
      </div>
    );
  }

  if (directoryState.kind === 'error') {
    return (
      <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 space-y-2">
        <p className="font-semibold">Error al consultar repositorios GitHub</p>
        <p>{directoryState.message}</p>
        <button
          type="button"
          onClick={() => {
            setDirectoryState({ kind: 'loading' });
            setRefreshTick(t => t + 1);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-900 hover:bg-rose-100"
        >
          <RefreshCw className="size-3.5" /> Reintentar
        </button>
      </div>
    );
  }

  const { data } = directoryState;
  const emptyState = getDirectoryEmptyState(data);
  const availableCount = data.indicators.totalRepositories - data.indicators.linkedCurrentCount - data.indicators.linkedOtherCount;

  return (
    <section aria-label="Directorio de repositorios GitHub" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${GITHUB_STATE_META[data.state].badgeClass}`}>
              {GITHUB_STATE_META[data.state].label}
            </span>
            <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-900">
              Solo lectura · Sin vinculación automática
            </span>
            {!data.capabilities.linkRepository.enabled && (
              <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-900">
                Escritura/vinculación pendiente (push)
              </span>
            )}
          </div>
          <p className="text-xs text-gray-600">{data.summary}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setDirectoryState({ kind: 'loading' });
            setRefreshTick(t => t + 1);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 hover:bg-gray-50"
        >
          <RefreshCw className="size-3.5" /> Actualizar catálogo
        </button>
      </div>

      {/* KPIs */}
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
          <dt className="text-[11px] font-medium text-gray-500">Instalaciones</dt>
          <dd className="mt-1 text-lg font-bold text-gray-950">
            {data.indicators.reachableInstallations}/{data.indicators.totalInstallations}
          </dd>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
          <dt className="text-[11px] font-medium text-gray-500">Repositorios visibles</dt>
          <dd className="mt-1 text-lg font-bold text-gray-950">{data.indicators.totalRepositories}</dd>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
          <dt className="text-[11px] font-medium text-gray-500">Con permiso push</dt>
          <dd className="mt-1 text-lg font-bold text-indigo-700">{data.indicators.pushReadyCount}</dd>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
          <dt className="text-[11px] font-medium text-gray-500">Solo lectura</dt>
          <dd className="mt-1 text-lg font-bold text-sky-700">{data.indicators.readOnlyCount}</dd>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
          <dt className="text-[11px] font-medium text-gray-500">Disponibles</dt>
          <dd className="mt-1 text-lg font-bold text-emerald-700">{Math.max(0, availableCount)}</dd>
        </div>
      </dl>

      {/* Filtros y búsqueda */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-5">
        <label className="text-xs font-medium text-gray-700 lg:col-span-2">
          <span className="mb-1 block">Buscar repositorio</span>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-gray-400" />
            <input
              type="search"
              value={searchText}
              onChange={e => {
                setSearchText(e.target.value);
                setPage(1);
              }}
              placeholder="Nombre, propietario, rama o descripción…"
              className="w-full rounded-lg border border-gray-300 py-1.5 pl-8 pr-3 text-xs text-gray-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </label>

        <label className="text-xs font-medium text-gray-700">
          <span className="mb-1 block">Instalación</span>
          <select
            value={data.selectedInstallationId ?? ''}
            onChange={e => {
              const next = e.target.value ? Number(e.target.value) : undefined;
              setInstallationId(next);
              setPage(1);
              setSelectedRepoId(null);
            }}
            className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
          >
            {data.installations.length === 0 ? (
              <option value="">Sin instalaciones</option>
            ) : (
              data.installations.map(inst => (
                <option key={inst.installationId} value={inst.installationId}>
                  {inst.accountLogin} (#{inst.installationId})
                </option>
              ))
            )}
          </select>
        </label>

        <label className="text-xs font-medium text-gray-700">
          <span className="mb-1 block">Visibilidad</span>
          <select
            value={visibilityFilter}
            onChange={e => {
              setVisibilityFilter(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
          >
            <option value="ALL">Todas</option>
            <option value="public">Público</option>
            <option value="private">Privado</option>
            <option value="internal">Interno</option>
          </select>
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs font-medium text-gray-700">
            <span className="mb-1 block">Permisos</span>
            <select
              value={permissionFilter}
              onChange={e => {
                setPermissionFilter(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-xs text-gray-900"
            >
              <option value="ALL">Todos</option>
              <option value="PUSH">Con push</option>
              <option value="READ_ONLY">Solo lectura</option>
            </select>
          </label>
          <label className="text-xs font-medium text-gray-700">
            <span className="mb-1 block">Vínculo</span>
            <select
              value={linkFilter}
              onChange={e => {
                setLinkFilter(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-xs text-gray-900"
            >
              <option value="ALL">Todos</option>
              <option value="UNLINKED">Disponible</option>
              <option value="LINKED_CURRENT">Este proyecto</option>
              <option value="LINKED_OTHER">Otro proyecto</option>
            </select>
          </label>
        </div>
      </div>

      {emptyState.kind !== 'OK' ? (
        <div
          role={emptyState.kind === 'INSUFFICIENT_PERMISSIONS' || emptyState.kind === 'UNREACHABLE' ? 'alert' : 'status'}
          className={`rounded-xl border p-5 text-xs space-y-2 ${
            emptyState.kind === 'INSUFFICIENT_PERMISSIONS'
              ? 'border-orange-200 bg-orange-50 text-orange-950'
              : emptyState.kind === 'UNREACHABLE'
                ? 'border-rose-200 bg-rose-50 text-rose-950'
                : 'border-slate-200 bg-slate-50 text-slate-800'
          }`}
        >
          <p className="flex items-center gap-2 font-bold text-sm">
            {emptyState.kind === 'INSUFFICIENT_PERMISSIONS' ? (
              <ShieldAlert className="size-4 shrink-0" />
            ) : (
              <AlertTriangle className="size-4 shrink-0" />
            )}
            {emptyState.title}
          </p>
          <p>{emptyState.description}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Tabla de repositorios */}
          <div className="lg:col-span-7 rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden flex flex-col">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-gray-200 bg-gray-50 text-gray-700">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Repositorio</th>
                    <th className="px-3 py-2.5 font-semibold">Visibilidad</th>
                    <th className="px-3 py-2.5 font-semibold">Permiso efectivo</th>
                    <th className="px-3 py-2.5 font-semibold">Vinculación</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {data.items.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-gray-500">
                        Ningún repositorio coincide con los filtros actuales.
                      </td>
                    </tr>
                  ) : (
                    data.items.map(repo => {
                      const isSelected = selectedRepo?.id === repo.id;
                      const accessMeta = ACCESS_META[repo.effectiveAccess];
                      const linkMeta = LINK_STATUS_META[repo.linkStatus];
                      return (
                        <tr
                          key={repo.id}
                          onClick={() => handleSelectRepo(repo)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-indigo-50/80' : 'hover:bg-gray-50'
                          }`}
                        >
                          <td className="px-3 py-2.5">
                            <p className="font-mono font-semibold text-gray-950">{repo.fullName}</p>
                            <p className="text-[11px] text-gray-500">
                              {repo.ownerLogin} · rama base <code className="font-mono">{repo.defaultBranch}</code>
                            </p>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="rounded border border-gray-200 bg-gray-50 px-2 py-0.5 text-[11px] font-medium text-gray-800">
                              {VISIBILITY_LABELS[repo.visibility] ?? repo.visibility}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${accessMeta.badgeClass}`}>
                              {accessMeta.label}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${linkMeta.badgeClass}`}>
                              {linkMeta.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="mt-auto flex items-center justify-between border-t border-gray-100 bg-gray-50 px-3 py-2 text-xs text-gray-600">
              <span>
                Mostrando {data.items.length} de {data.pagination.totalItems} · Página {data.pagination.page} de {data.pagination.totalPages}
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={data.pagination.page <= 1}
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  className="rounded border border-gray-300 bg-white px-2.5 py-1 font-medium text-gray-800 hover:bg-gray-100 disabled:opacity-40"
                >
                  Anterior
                </button>
                <button
                  type="button"
                  disabled={data.pagination.page >= data.pagination.totalPages}
                  onClick={() => setPage(p => Math.min(data.pagination.totalPages, p + 1))}
                  className="rounded border border-gray-300 bg-white px-2.5 py-1 font-medium text-gray-800 hover:bg-gray-100 disabled:opacity-40"
                >
                  Siguiente
                </button>
              </div>
            </div>
          </div>

          {/* Detalle de repositorio + ramas + último commit */}
          <aside
            aria-label="Detalle del repositorio"
            className="lg:col-span-5 rounded-xl border border-gray-200 bg-white p-4 shadow-sm space-y-4"
          >
            {!selectedRepo ? (
              <p className="text-xs text-gray-500">Selecciona un repositorio del listado para consultar ramas y último commit.</p>
            ) : (
              <>
                <div className="flex items-start justify-between gap-2 border-b border-gray-100 pb-3">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <FolderGit2 className="size-4 text-indigo-700" />
                      <h3 className="font-mono text-sm font-bold text-gray-950">{selectedRepo.fullName}</h3>
                    </div>
                    <p className="mt-1 text-xs text-gray-600">
                      {selectedRepo.description || 'Sin descripción registrada en GitHub.'}
                    </p>
                  </div>
                  {selectedRepo.htmlUrl && (
                    <a
                      href={selectedRepo.htmlUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded border border-gray-200 px-2 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-50"
                    >
                      GitHub <ExternalLink className="size-3" />
                    </a>
                  )}
                </div>

                <dl className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg border border-gray-100 bg-gray-50 p-2">
                    <dt className="text-[11px] text-gray-500">Propietario</dt>
                    <dd className="font-semibold text-gray-900">
                      {selectedRepo.ownerLogin} ({selectedRepo.ownerType})
                    </dd>
                  </div>
                  <div className="rounded-lg border border-gray-100 bg-gray-50 p-2">
                    <dt className="text-[11px] text-gray-500">Visibilidad</dt>
                    <dd className="font-semibold text-gray-900">
                      {VISIBILITY_LABELS[selectedRepo.visibility] ?? selectedRepo.visibility}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-gray-100 bg-gray-50 p-2">
                    <dt className="text-[11px] text-gray-500">Rama predeterminada</dt>
                    <dd className="font-mono font-semibold text-gray-900">{selectedRepo.defaultBranch}</dd>
                  </div>
                  <div className="rounded-lg border border-gray-100 bg-gray-50 p-2">
                    <dt className="text-[11px] text-gray-500">Flags de GitHub</dt>
                    <dd className="font-semibold text-gray-900">
                      pull: {selectedRepo.permissions.pull ? 'sí' : 'no'} · push: {selectedRepo.permissions.push ? 'sí' : 'no'}
                    </dd>
                  </div>
                </dl>

                {selectedRepo.capabilities && (
                  <div className="rounded-lg border border-gray-100 bg-gray-50 p-2 text-xs">
                    <p>Contents: escritura {selectedRepo.capabilities.writeGranted ? 'concedida' : 'sin concesión verificada'}</p>
                    <p className="font-semibold">{BRANCH_WRITE_LABEL[selectedRepo.capabilities.writeStatus]}</p>
                    {selectedRepo.capabilities.verifiedOperations.map(({ operation, ref }) => (
                      <p key={`${operation}:${ref}`} className="break-words text-gray-600">
                        {{ CREATE_REF: 'Creación', DELETE_REF: 'Eliminación', UPDATE_REF: 'Actualización' }[operation]} acreditada · {ref}
                      </p>
                    ))}
                  </div>
                )}

                <div className="rounded-lg border border-gray-200 bg-gray-50 p-2.5 text-xs">
                  <strong>Estado de vinculación:</strong> {LINK_STATUS_META[selectedRepo.linkStatus].label}
                  {selectedRepo.linkedProjectCode ? ` (${selectedRepo.linkedProjectCode})` : ''}
                  {!selectedRepo.canLinkWithCurrentPermissions && selectedRepo.linkStatus === 'UNLINKED' && (
                    <span className="block mt-1 text-[11px] text-amber-800">
                      Vinculación operativa deshabilitada para la rama predeterminada.
                    </span>
                  )}
                </div>

                {canReadCatalog && (
                  <RepositoryCollaborators
                    key={JSON.stringify([projectId, selectedRepo.installationId, selectedRepo.fullName, refreshTick])}
                    projectId={projectId}
                    owner={selectedRepo.ownerLogin}
                    repo={selectedRepo.name}
                    installationId={selectedRepo.installationId}
                  />
                )}

                {/* Ramas */}
                <div className="space-y-2 border-t border-gray-100 pt-3">
                  <div className="flex items-center justify-between">
                    <h4 className="flex items-center gap-1.5 text-xs font-bold text-gray-900">
                      <GitBranch className="size-3.5 text-indigo-700" /> Ramas del repositorio
                    </h4>
                    {branchesState.kind === 'ready' && (
                      <div className="flex items-center gap-1 text-[11px]">
                        <button
                          type="button"
                          disabled={branchPage <= 1}
                          onClick={() => setBranchPage(p => Math.max(1, p - 1))}
                          className="rounded border border-gray-300 px-1.5 py-0.5 disabled:opacity-40"
                        >
                          Ant.
                        </button>
                        <span>Pág. {branchesState.data.pagination.page}</span>
                        <button
                          type="button"
                          disabled={!branchesState.data.pagination.hasMore}
                          onClick={() => setBranchPage(p => p + 1)}
                          className="rounded border border-gray-300 px-1.5 py-0.5 disabled:opacity-40"
                        >
                          Sig.
                        </button>
                      </div>
                    )}
                  </div>

                  {branchesState.kind === 'loading' && (
                    <p className="text-xs text-gray-500">Cargando ramas…</p>
                  )}
                  {branchesState.kind === 'error' && (
                    <p className="text-xs text-rose-700">{branchesState.message}</p>
                  )}
                  {branchesState.kind === 'ready' && branchesState.data.branches.length === 0 && (
                    <p className="text-xs text-gray-500">El repositorio no tiene ramas ni commits publicados todavía.</p>
                  )}
                  {branchesState.kind === 'ready' && branchesState.data.branches.length > 0 && (
                    <ul className="space-y-1.5">
                      {branchesState.data.branches.map(branch => {
                        const isBranchActive = selectedBranch === branch.name;
                        return (
                          <li
                            key={branch.name}
                            className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                              isBranchActive ? 'border-indigo-300 bg-indigo-50/70' : 'border-gray-100 bg-gray-50'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="font-mono font-semibold text-gray-900 truncate">
                                {branch.name}
                                {branch.name === selectedRepo.defaultBranch ? ' (default)' : ''}
                              </p>
                              <p className="font-mono text-[10px] text-gray-500">
                                {branch.commitSha.slice(0, 10)} {branch.protected ? '· protegida' : ''}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => { void inspectCommit(selectedRepo, branch.name); }}
                              className="shrink-0 rounded border border-indigo-200 bg-white px-2 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
                            >
                              Ver último commit
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* Último commit */}
                <div className="space-y-1.5 rounded-lg border border-gray-200 bg-slate-50 p-3 text-xs" aria-label="Último commit consultado">
                  <p className="flex items-center gap-1.5 font-bold text-gray-900">
                    <GitCommitHorizontal className="size-3.5 text-indigo-700" />
                    Último commit {selectedBranch ? `(${selectedBranch})` : ''}
                  </p>
                  {commitState.kind === 'idle' && <p className="text-gray-500">Sin commits publicados para mostrar.</p>}
                  {commitState.kind === 'loading' && <p className="text-gray-500">Consultando commit…</p>}
                  {commitState.kind === 'error' && <p className="text-rose-700">{commitState.message}</p>}
                  {commitState.kind === 'ready' && (
                    <div className="space-y-1">
                      <p className="font-semibold text-gray-900">{commitState.data.shortMessage || 'Sin mensaje'}</p>
                      <p className="font-mono text-[11px] text-indigo-900">{commitState.data.sha.slice(0, 12)}</p>
                      <p className="text-[11px] text-gray-600">
                        Autor: {commitState.data.authorName} · {formatDate(commitState.data.committedAt)} · {commitState.data.filesCount} archivo(s)
                      </p>
                    </div>
                  )}
                </div>
              </>
            )}
          </aside>
        </div>
      )}
    </section>
  );
}
