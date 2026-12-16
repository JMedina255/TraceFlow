import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Boxes,
  ExternalLink,
  FileCode2,
  FileDiff,
  FolderGit2,
  GitBranch,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  ecsApi,
  TraceFlowApiError,
  type EcsInventoryItem,
  type EcsInventoryResponse,
} from '../../services/api/apiClient';
import { useAuthStore } from '../../store/useAuthStore';
import { useProjectStore } from '../../store/useProjectStore';
import { EcsDetailPanel } from './EcsDetailPanel';
import { EcsFormModal } from './EcsFormModal';
import { ProjectBaselinesPanel } from './ProjectBaselinesPanel';
import { TraceabilityMatrixPanel } from './TraceabilityMatrixPanel';
import { VersionComparePanel } from './VersionComparePanel';

type TabKey = 'directory' | 'baselines' | 'compare' | 'traceability' | 'governance';

const LIBRARY_BADGE: Record<'TRABAJO' | 'SOPORTE' | 'MAESTRA', string> = {
  TRABAJO: 'bg-amber-50 text-amber-800 border-amber-200',
  SOPORTE: 'bg-blue-50 text-blue-800 border-blue-200',
  MAESTRA: 'bg-emerald-50 text-emerald-800 border-emerald-200',
};

export function ProjectEcsWorkspaceView({ initialTab = 'directory' }: { initialTab?: TabKey } = {}) {
  const { projectId: routeProjectId, ecsId: routeEcsId } = useParams<{
    projectId?: string;
    ecsId?: string;
  }>();
  const currentUser = useAuthStore((state) => state.currentUser);
  const activeRoleId = useAuthStore((state) => state.activeRoleId);
  const { activeProject, loadProjectsFromApi } = useProjectStore();

  const resolvedProjectId = routeProjectId || activeProject.id;

  const [tab, setTab] = useState<TabKey>(initialTab);
  const [selectedBaselineId, setSelectedBaselineId] = useState<string | null>(null);
  const [data, setData] = useState<EcsInventoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [libraryFilter, setLibraryFilter] = useState<string>('ALL');
  const [branchFilter, setBranchFilter] = useState<string>('ALL');

  const [selectedEcsId, setSelectedEcsId] = useState<string | null>(routeEcsId ?? null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<EcsInventoryItem | null>(null);
  const [detailRefreshToken, setDetailRefreshToken] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!routeProjectId && currentUser) {
      void loadProjectsFromApi(currentUser);
    }
  }, [routeProjectId, currentUser, loadProjectsFromApi]);

  useEffect(() => {
    if (routeEcsId) {
      setSelectedEcsId(routeEcsId);
    }
  }, [routeEcsId]);

  const fetchInventory = useCallback(
    async (signal?: AbortSignal) => {
      if (!resolvedProjectId) return;
      setLoading(true);
      setError(null);
      try {
        const res = await ecsApi.list(resolvedProjectId, signal);
        if (!signal?.aborted) {
          setData(res.data);
          setSelectedEcsId((prev) => {
            if (prev && res.data.items.some((i) => i.id === prev || i.code === prev)) return prev;
            if (routeEcsId) return routeEcsId;
            return res.data.items[0]?.id ?? null;
          });
        }
      } catch (err) {
        if (signal?.aborted) return;
        setError(
          err instanceof TraceFlowApiError
            ? err.message
            : 'No fue posible recuperar el inventario de Elementos de Configuración.',
        );
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [resolvedProjectId, routeEcsId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchInventory(controller.signal);
    return () => controller.abort();
  }, [fetchInventory]);

  const availableBranches = useMemo(() => {
    const items = data?.items ?? [];
    return Array.from(new Set(items.map((i) => i.target_branch).filter((b): b is string => Boolean(b))));
  }, [data?.items]);

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return (data?.items ?? []).filter((item) => {
      const matchQuery =
        !q ||
        item.code.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.file_path.toLowerCase().includes(q);
      const matchLib = libraryFilter === 'ALL' || item.current_library === libraryFilter;
      const matchBranch = branchFilter === 'ALL' || item.target_branch === branchFilter;
      return matchQuery && matchLib && matchBranch;
    });
  }, [data?.items, searchTerm, libraryFilter, branchFilter]);

  if (loading && !data) {
    return (
      <div className="py-16 text-center">
        <RefreshCw className="size-8 animate-spin text-indigo-600 mx-auto mb-3" />
        <p className="text-sm font-semibold text-gray-800">Cargando Gestión de Configuración (ECS)...</p>
        <p className="text-xs text-gray-500 mt-1">Consultando inventario PostgreSQL y contexto GitHub</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <Link
          to={routeProjectId ? `/projects/${encodeURIComponent(routeProjectId)}` : '/projects'}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600 hover:text-indigo-700"
        >
          <ArrowLeft className="size-4" /> Volver al proyecto
        </Link>
        <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-center space-y-3">
          <AlertCircle className="size-8 text-red-500 mx-auto" />
          <h2 className="text-base font-bold text-red-900">Gestión de Configuración no disponible</h2>
          <p className="text-xs text-red-800 max-w-lg mx-auto">{error}</p>
          <button
            type="button"
            onClick={() => void fetchInventory()}
            className="inline-flex items-center gap-1.5 rounded-md bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700"
          >
            <RefreshCw className="size-3.5" /> Reintentar
          </button>
        </div>
      </div>
    );
  }

  const { project, permissions, librarySummary, githubContext, governance } = data;
  const isActive = project.rawStatus.toUpperCase() === 'ACTIVO';

  return (
    <div className="space-y-5">
      {/* Navegación superior */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={`/projects/${encodeURIComponent(project.id)}`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600 hover:text-indigo-800"
        >
          <ArrowLeft className="size-4" /> Volver a la ficha de {project.code}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchInventory()}
            className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
          >
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refrescar
          </button>
          {permissions.canRegisterOrEdit && (
            <button
              type="button"
              data-testid="btn-open-register-ecs"
              onClick={() => {
                setEditingItem(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="size-3.5" />
              Registrar ECS
            </button>
          )}
        </div>
      </div>

      {/* Cabecera */}
      <div className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700">
            <FileCode2 className="size-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded">
                {project.code}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
                  isActive
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {project.status}
              </span>
              {githubContext.linked && githubContext.repositoryFullName ? (
                <span className="inline-flex items-center gap-1 font-mono text-[11px] bg-slate-100 text-slate-800 px-2 py-0.5 rounded border border-slate-200">
                  <GitBranch className="size-3 text-indigo-600" />
                  {githubContext.repositoryFullName} · {githubContext.primaryBranch}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] bg-amber-50 text-amber-800 px-2 py-0.5 rounded border border-amber-200">
                  <AlertTriangle className="size-3" /> Sin repositorio VALIDATED
                </span>
              )}
            </div>
            <h1 className="text-xl font-bold text-gray-950 mt-1">
              Gestión de Configuración SCM — {project.name}
            </h1>
            <p className="text-xs text-gray-500 mt-0.5">
              Catálogo ECS, vinculación con recursos/ramas GitHub, versiones SHA-256 y responsables internos.
            </p>
          </div>
        </div>

        <div className="text-right text-xs text-gray-600">
          <div>
            Rol activo: <strong className="text-indigo-900 font-mono">{activeRoleId}</strong>
          </div>
          <div className="text-[11px] text-gray-500 mt-0.5">
            {permissions.canRegisterOrEdit
              ? 'Habilitado para registro y vínculo GitHub'
              : !isActive || !githubContext.linked
                ? 'Solo lectura (requiere proyecto ACTIVO con DA-04)'
                : 'Solo lectura (registro exclusivo PU-05 / PU-09)'}
          </div>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          data-testid="ecs-success-notice"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 flex items-center justify-between gap-2"
        >
          <span className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-emerald-600" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[11px] font-semibold text-emerald-800 hover:underline"
          >
            Cerrar
          </button>
        </div>
      )}

      {(!isActive || !githubContext.linked) && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
          <AlertTriangle className="size-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Operaciones de registro y edición de ECS restringidas</p>
            <p className="mt-0.5">
              La consulta histórica está habilitada, pero registrar nuevos ECS o vincular recursos GitHub exige que el proyecto esté en estado <strong>ACTIVO</strong> con acreditación <strong>DA-04</strong> e integración GitHub <strong>VALIDATED</strong>.
            </p>
          </div>
        </div>
      )}

      {/* KPIs por Librería */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="rounded-lg border border-gray-200 bg-white p-3.5 shadow-sm">
          <span className="text-[11px] font-semibold text-gray-500 uppercase">Total ECS</span>
          <p className="text-xl font-bold text-gray-900 mt-1">{librarySummary.total}</p>
        </div>
        <div className="rounded-lg border border-amber-200 bg-white p-3.5 shadow-sm">
          <span className="text-[11px] font-semibold text-amber-700 uppercase">TRABAJO</span>
          <p className="text-xl font-bold text-amber-900 mt-1">{librarySummary.TRABAJO}</p>
        </div>
        <div className="rounded-lg border border-blue-200 bg-white p-3.5 shadow-sm">
          <span className="text-[11px] font-semibold text-blue-700 uppercase">SOPORTE</span>
          <p className="text-xl font-bold text-blue-900 mt-1">{librarySummary.SOPORTE}</p>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-white p-3.5 shadow-sm">
          <span className="text-[11px] font-semibold text-emerald-700 uppercase">MAESTRA</span>
          <p className="text-xl font-bold text-emerald-900 mt-1">{librarySummary.MAESTRA}</p>
        </div>
        <div className="rounded-lg border border-rose-200 bg-white p-3.5 shadow-sm">
          <span className="text-[11px] font-semibold text-rose-700 uppercase">Bloqueados</span>
          <p className="text-xl font-bold text-rose-900 mt-1">{librarySummary.locked}</p>
        </div>
      </div>

      {/* Pestañas */}
      <div className="flex flex-wrap border-b border-gray-200 gap-1">
        <button
          type="button"
          data-testid="tab-ecs-directory"
          onClick={() => setTab('directory')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors ${
            tab === 'directory'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          <Boxes className="size-4" />
          Directorio ECS ({data.items.length})
        </button>
        <button
          type="button"
          data-testid="tab-ecs-baselines"
          onClick={() => setTab('baselines')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors ${
            tab === 'baselines'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          <Lock className="size-4" />
          Líneas Base (CU-20)
        </button>
        <button
          type="button"
          data-testid="tab-ecs-compare"
          onClick={() => setTab('compare')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors ${
            tab === 'compare'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          <FileDiff className="size-4" />
          Comparador
        </button>
        <button
          type="button"
          data-testid="tab-ecs-traceability"
          onClick={() => setTab('traceability')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors ${
            tab === 'traceability'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          <Link2 className="size-4" />
          Trazabilidad ECS ↔ RFC
        </button>
        <button
          type="button"
          data-testid="tab-ecs-governance"
          onClick={() => setTab('governance')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors ${
            tab === 'governance'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          <Users className="size-4" />
          Librerías y Permisos ({governance.members.length})
        </button>
      </div>

      {tab === 'directory' ? (
        <div className="space-y-4">
          {/* Barra de búsqueda y filtros */}
          <div className="rounded-lg border border-gray-200 bg-white p-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="size-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                data-testid="input-search-ecs"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por código, nombre o ruta GitHub..."
                className="w-full rounded-md border border-gray-300 pl-9 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={libraryFilter}
                onChange={(e) => setLibraryFilter(e.target.value)}
                data-testid="select-filter-library"
                className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="ALL">Todas las librerías</option>
                <option value="TRABAJO">TRABAJO</option>
                <option value="SOPORTE">SOPORTE</option>
                <option value="MAESTRA">MAESTRA</option>
              </select>

              <select
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                data-testid="select-filter-branch"
                className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="ALL">Todas las ramas</option>
                {availableBranches.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Tabla de Inventario ECS */}
          <div className="rounded-lg border border-gray-200 bg-white shadow-sm overflow-hidden">
            {filteredItems.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2">
                <FolderGit2 className="size-10 text-gray-300 mx-auto" />
                <p className="text-sm font-semibold text-gray-800">
                  {data.items.length === 0
                    ? 'No hay Elementos de Configuración registrados en este proyecto'
                    : 'Ningún ECS coincide con los filtros aplicados'}
                </p>
                <p className="text-xs text-gray-500">
                  {permissions.canRegisterOrEdit && data.items.length === 0
                    ? 'Registra el primer ECS y vincúlalo a un archivo o carpeta del repositorio GitHub.'
                    : 'Ajusta los filtros o consulta otra biblioteca.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 text-xs" data-testid="table-ecs-inventory">
                  <thead className="bg-gray-50 font-semibold text-gray-500 uppercase tracking-wider">
                    <tr>
                      <th className="px-4 py-3 text-left">Código / Nombre</th>
                      <th className="px-4 py-3 text-left">Librería</th>
                      <th className="px-4 py-3 text-left">Versiones</th>
                      <th className="px-4 py-3 text-left">Recurso y Rama GitHub</th>
                      <th className="px-4 py-3 text-left">Responsable</th>
                      <th className="px-4 py-3 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {filteredItems.map((item) => {
                      const isSelected = selectedEcsId === item.id || selectedEcsId === item.code;
                      return (
                        <tr
                          key={item.id}
                          data-testid={`row-ecs-${item.code}`}
                          onClick={() => setSelectedEcsId(item.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-indigo-50/70' : 'hover:bg-gray-50'
                          }`}
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-bold text-indigo-800">{item.code}</span>
                              {item.is_locked && <Lock className="size-3 text-rose-600" />}
                            </div>
                            <div className="text-gray-800 font-medium truncate max-w-[230px]">{item.name}</div>
                          </td>

                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${LIBRARY_BADGE[item.current_library]}`}
                            >
                              {item.current_library}
                            </span>
                          </td>

                          <td className="px-4 py-3 whitespace-nowrap font-mono">
                            <div className="text-gray-900 font-semibold">Reg: v{item.registered_version}</div>
                            <div className="text-[11px] text-emerald-700">
                              Aut: {item.authorized_version ? `v${item.authorized_version}` : 'Pendiente'}
                            </div>
                          </td>

                          <td className="px-4 py-3">
                            <div className="font-mono text-gray-800 truncate max-w-[220px]">{item.file_path}</div>
                            <div className="text-[11px] text-gray-500 flex items-center gap-1.5 mt-0.5">
                              <span className="font-mono">{item.target_branch || '—'}</span>
                              {item.github_url && (
                                <a
                                  href={item.github_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="text-indigo-600 hover:underline inline-flex items-center gap-0.5"
                                >
                                  GitHub <ExternalLink className="size-2.5" />
                                </a>
                              )}
                            </div>
                          </td>

                          <td className="px-4 py-3 whitespace-nowrap text-gray-700">
                            {item.author_name || 'Sin asignar'}
                          </td>

                          <td className="px-4 py-3 whitespace-nowrap text-right space-x-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedEcsId(item.id);
                              }}
                              data-testid={`btn-view-ecs-${item.code}`}
                              className="text-indigo-700 font-semibold hover:underline"
                            >
                              Ver ficha
                            </button>
                            {permissions.canRegisterOrEdit && !item.is_locked && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingItem(item);
                                  setModalOpen(true);
                                }}
                                data-testid={`btn-edit-ecs-${item.code}`}
                                className="text-gray-700 font-semibold hover:text-indigo-700"
                              >
                                Editar
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Ficha Completa + Versiones + Commits + RFCs del ECS seleccionado */}
          {selectedEcsId && (
            <EcsDetailPanel
              projectId={project.id}
              ecsIdOrCode={selectedEcsId}
              canEdit={permissions.canRegisterOrEdit}
              refreshToken={detailRefreshToken}
              onEditRequest={(item) => {
                setEditingItem(item);
                setModalOpen(true);
              }}
            />
          )}
        </div>
      ) : tab === 'baselines' ? (
        <ProjectBaselinesPanel
          projectId={project.id}
          initialBaselineId={selectedBaselineId}
          onSelectEcs={(ecsId) => {
            setSelectedEcsId(ecsId);
            setTab('directory');
          }}
        />
      ) : tab === 'compare' ? (
        <VersionComparePanel projectId={project.id} inventory={data.items} />
      ) : tab === 'traceability' ? (
        <TraceabilityMatrixPanel
          projectId={project.id}
          inventory={data.items}
          onSelectEcs={(ecsId) => {
            setSelectedEcsId(ecsId);
            setTab('directory');
          }}
          onSelectBaseline={(baselineId) => {
            setSelectedBaselineId(baselineId);
            setTab('baselines');
          }}
        />
      ) : (
        /* Pestaña: Librerías y Permisos Internos SCM */
        <div data-testid="ecs-governance-panel" className="space-y-4">
          <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-4 text-xs text-indigo-950">
            <p className="font-bold">Separación de permisos internos SCM vs permisos GitHub</p>
            <p className="mt-0.5">{governance.note}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-lg border border-amber-200 bg-white p-4 space-y-1.5">
              <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-bold text-amber-800">
                TRABAJO
              </span>
              <p className="text-xs font-semibold text-gray-900 pt-1">Biblioteca de Trabajo</p>
              <p className="text-[11px] text-gray-600">
                Registro inicial y evolución controlada en implementación (`PU-05`, `PU-06`, `PU-09`).
              </p>
            </div>
            <div className="rounded-lg border border-blue-200 bg-white p-4 space-y-1.5">
              <span className="rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-xs font-bold text-blue-800">
                SOPORTE
              </span>
              <p className="text-xs font-semibold text-gray-900 pt-1">Biblioteca de Soporte / QA</p>
              <p className="text-[11px] text-gray-600">
                Custodia técnica para pruebas y certificación QA (`PU-05`, `PU-07`). No permite mutación directa sin ECN.
              </p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-white p-4 space-y-1.5">
              <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                MAESTRA
              </span>
              <p className="text-xs font-semibold text-gray-900 pt-1">Biblioteca Maestra / Baseline</p>
              <p className="text-[11px] text-gray-600">
                Línea base oficial inmutable custodiada exclusivamente por Bibliotecario SCM (`PU-05`).
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-gray-200 bg-white shadow-sm overflow-hidden">
            <div className="border-b border-gray-100 px-4 py-3">
              <h3 className="text-sm font-bold text-gray-900">
                Responsables y Matriz de Permisos Internos SCM del Proyecto
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200 text-xs">
                <thead className="bg-gray-50 font-semibold text-gray-500 uppercase">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Integrante</th>
                    <th className="px-4 py-2.5 text-left">Perfiles / Roles Proyecto</th>
                    <th className="px-4 py-2.5 text-center">Lectura ECS</th>
                    <th className="px-4 py-2.5 text-center">Registro / Vínculo</th>
                    <th className="px-4 py-2.5 text-center">Check-Out / In</th>
                    <th className="px-4 py-2.5 text-center">Baselines</th>
                    <th className="px-4 py-2.5 text-center">RFC</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {governance.members.map((m) => (
                    <tr key={m.userId}>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-gray-900">{m.name}</div>
                        <div className="font-mono text-[11px] text-gray-500">{m.code}</div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-indigo-800">
                        {m.profiles.join(', ')}
                      </td>
                      <td className="px-4 py-2.5 text-center">{m.internalPermissions.canReadEcs ? 'Sí' : '—'}</td>
                      <td className="px-4 py-2.5 text-center">
                        {m.internalPermissions.canRegisterOrBindEcs ? 'Sí' : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        {m.internalPermissions.canOperateLibrariesCheckOutIn ? 'Sí' : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        {m.internalPermissions.canFreezeBaseline ? 'Sí' : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-center">{m.internalPermissions.canSubmitRfc ? 'Sí' : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {modalOpen && (
        <EcsFormModal
          open={modalOpen}
          projectId={project.id}
          activeRoleId={activeRoleId}
          primaryBranch={githubContext.primaryBranch}
          members={governance.members}
          editingItem={editingItem}
          onClose={() => setModalOpen(false)}
          onSaved={(saved) => {
            setModalOpen(false);
            setNotice(
              editingItem
                ? `ECS '${saved.code}' actualizado con auditoría SHA-256.`
                : `ECS '${saved.code}' registrado en biblioteca ${saved.current_library}.`,
            );
            setSelectedEcsId(saved.id);
            setDetailRefreshToken((n) => n + 1);
            void fetchInventory();
          }}
        />
      )}
    </div>
  );
}
