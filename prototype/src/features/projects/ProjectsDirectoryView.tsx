import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  FolderGit2,
  Plus,
  Search,
  Filter,
  RefreshCw,
  Database,
  Building2,
  Calendar,
  AlertCircle,
  Clock,
  ArrowRight,
  ShieldCheck,
  ShieldAlert,
  Layers,
  CheckCircle2,
} from 'lucide-react';
import { useAuthStore } from '../../store/useAuthStore';
import { projectsApi, type ProjectRecord } from '../../services/api/apiClient';

export const ProjectsDirectoryView: React.FC = () => {
  const navigate = useNavigate();
  const { currentUser, activeRoleId } = useAuthStore();

  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('TODOS');

  // Evaluación estricta de autorización para creación de proyectos (SoD: PU-09 + canCreateProjects)
  const isAuthorizedCreator = useMemo(() => {
    return activeRoleId === 'PU-09' && Boolean(currentUser?.canCreateProjects);
  }, [activeRoleId, currentUser]);

  const fetchProjects = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await projectsApi.getProjects();
      setProjects(response.data || []);
    } catch (err: any) {
      console.error('Error al cargar proyectos desde API:', err);
      setError(
        err.message || 'No fue posible conectar con el servicio de proyectos. Verifique la conexión a PostgreSQL.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchProjects();
  }, [fetchProjects]);

  // Filtrado reactivo en memoria
  const filteredProjects = useMemo(() => {
    return projects.filter((prj) => {
      const matchesSearch =
        searchTerm === '' ||
        prj.code.toLowerCase().includes(searchTerm.toLowerCase()) ||
        prj.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (prj.client_name && prj.client_name.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (prj.project_key && prj.project_key.toLowerCase().includes(searchTerm.toLowerCase()));

      const matchesStatus =
        statusFilter === 'TODOS' ||
        prj.status === statusFilter ||
        (statusFilter === 'EN_CONFIGURACION' && prj.status === 'CONFIGURACION_INICIAL');

      return matchesSearch && matchesStatus;
    });
  }, [projects, searchTerm, statusFilter]);

  // Métricas para KPI cards
  const kpis = useMemo(() => {
    const total = projects.length;
    const drafts = projects.filter((p) => p.status === 'BORRADOR').length;
    const inSetup = projects.filter((p) => p.status === 'EN_CONFIGURACION' || p.status === 'CONFIGURACION_INICIAL').length;
    const active = projects.filter((p) => p.status === 'ACTIVO').length;
    return { total, drafts, inSetup, active };
  }, [projects]);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'BORRADOR':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-300">
            <Clock className="w-3 h-3" /> Borrador
          </span>
        );
      case 'EN_CONFIGURACION':
      case 'CONFIGURACION_INICIAL':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 border border-blue-300">
            <Layers className="w-3 h-3" /> En Configuración
          </span>
        );
      case 'ACTIVO':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300">
            <CheckCircle2 className="w-3 h-3" /> Activo
          </span>
        );
      case 'SUSPENDIDO':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 border border-rose-300">
            <AlertCircle className="w-3 h-3" /> Suspendido
          </span>
        );
      case 'CERRADO':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-800 border border-gray-300">
            Cerrado
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-gray-100 text-gray-800">
            {status}
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Encabezado del Módulo y Acciones Principales */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-gray-200 pb-5">
        <div>
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-indigo-50 border border-indigo-200 rounded-lg text-indigo-700">
              <FolderGit2 className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-gray-900 tracking-tight">
                Directorio General de Proyectos
              </h1>
              <p className="text-sm text-gray-500 mt-0.5">
                Catálogo centralizado de proyectos multitenant, inicialización metodológica y gobernanza SCM.
              </p>
            </div>
          </div>
        </div>

        {/* Acciones de Cabecera */}
        <div className="flex items-center gap-3">
          <button
            onClick={fetchProjects}
            disabled={loading}
            title="Actualizar catálogo de proyectos"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md shadow-sm hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refrescar</span>
          </button>

          {isAuthorizedCreator ? (
            <Link
              to="/projects/new"
              data-testid="btn-new-project"
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-indigo-600 rounded-md shadow-sm hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Nuevo Proyecto</span>
            </Link>
          ) : (
            <button
              disabled
              title="Creación restringida: Requiere perfil activo PU-09 (Jefe de Proyecto) con autorización can_create_projects."
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-gray-400 bg-gray-100 border border-gray-200 rounded-md cursor-not-allowed shadow-none"
            >
              <ShieldAlert className="w-4 h-4 text-gray-400" />
              <span>Nuevo Proyecto (No Autorizado)</span>
            </button>
          )}
        </div>
      </div>

      {/* Indicador de Estado del Backend / Base de Datos */}
      <div className="flex items-center justify-between px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-slate-500" />
          <span>Almacenamiento: <strong className="text-slate-800">PostgreSQL (Puerto 5433)</strong></span>
          <span className="text-slate-300">|</span>
          <span>Esquema: <strong className="text-slate-800">traceflow</strong></span>
          <span className="text-slate-300">|</span>
          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
            <span className="w-2 h-2 rounded-full bg-emerald-500"></span> Conectado en tiempo real
          </span>
        </div>
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-indigo-600" />
          <span>Rol activo: <strong className="text-indigo-900">{activeRoleId || 'Sin rol'}</strong></span>
          {currentUser?.canCreateProjects && (
            <span className="px-1.5 py-0.5 bg-emerald-100 text-emerald-800 font-semibold rounded text-[10px]">
              Autorizado PU-09
            </span>
          )}
        </div>
      </div>

      {/* Tarjetas KPI de Resumen */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 bg-white border border-gray-200 rounded-lg shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              Total Proyectos
            </span>
            <FolderGit2 className="w-5 h-5 text-indigo-500" />
          </div>
          <p className="text-2xl font-bold text-gray-900 mt-2">{kpis.total}</p>
          <p className="text-xs text-gray-400 mt-1">Registrados en la organización</p>
        </div>

        <div className="p-4 bg-white border border-gray-200 rounded-lg shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-700 uppercase tracking-wider">
              En Borrador
            </span>
            <Clock className="w-5 h-5 text-amber-500" />
          </div>
          <p className="text-2xl font-bold text-amber-900 mt-2">{kpis.drafts}</p>
          <p className="text-xs text-amber-600 mt-1">Paso 1 completado, inicialización pendiente</p>
        </div>

        <div className="p-4 bg-white border border-gray-200 rounded-lg shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-blue-700 uppercase tracking-wider">
              En Configuración
            </span>
            <Layers className="w-5 h-5 text-blue-500" />
          </div>
          <p className="text-2xl font-bold text-blue-900 mt-2">{kpis.inSetup}</p>
          <p className="text-xs text-blue-600 mt-1">Metodología y equipo en conformación</p>
        </div>

        <div className="p-4 bg-white border border-gray-200 rounded-lg shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-700 uppercase tracking-wider">
              Operativos Activos
            </span>
            <CheckCircle2 className="w-5 h-5 text-emerald-500" />
          </div>
          <p className="text-2xl font-bold text-emerald-900 mt-2">{kpis.active}</p>
          <p className="text-xs text-emerald-600 mt-1">Línea base activa y gobernanza SCM</p>
        </div>
      </div>

      {/* Barra de Filtros y Búsqueda */}
      <div className="p-4 bg-white border border-gray-200 rounded-lg shadow-sm flex flex-col md:flex-row gap-3 items-center justify-between">
        <div className="relative w-full md:w-96">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            data-testid="input-search-projects"
            placeholder="Buscar por código, nombre, cliente o clave..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
          />
        </div>

        <div className="flex items-center gap-3 w-full md:w-auto">
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-gray-500" />
            <label htmlFor="status-filter" className="text-xs font-medium text-gray-700 whitespace-nowrap">
              Estado:
            </label>
            <select
              id="status-filter"
              data-testid="select-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="text-sm border border-gray-300 rounded-md px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
            >
              <option value="TODOS">Todos los estados</option>
              <option value="BORRADOR">Borrador</option>
              <option value="EN_CONFIGURACION">En Configuración</option>
              <option value="ACTIVO">Activo</option>
              <option value="SUSPENDIDO">Suspendido</option>
              <option value="CERRADO">Cerrado</option>
            </select>
          </div>

          {(searchTerm !== '' || statusFilter !== 'TODOS') && (
            <button
              onClick={() => {
                setSearchTerm('');
                setStatusFilter('TODOS');
              }}
              className="text-xs text-indigo-600 hover:text-indigo-800 font-medium underline"
            >
              Limpiar filtros
            </button>
          )}
        </div>
      </div>

      {/* Mensaje de Error */}
      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-lg flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div className="flex-1">
            <h3 className="text-sm font-semibold text-red-800">Error al consultar proyectos</h3>
            <p className="text-xs text-red-700 mt-0.5">{error}</p>
          </div>
          <button
            onClick={fetchProjects}
            className="px-2.5 py-1 text-xs font-medium bg-red-100 hover:bg-red-200 text-red-800 rounded border border-red-300"
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Listado / Tabla de Proyectos */}
      <div className="bg-white border border-gray-200 rounded-lg shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-16 text-center">
            <RefreshCw className="w-8 h-8 text-indigo-500 animate-spin mx-auto mb-3" />
            <p className="text-sm font-medium text-gray-600">Cargando proyectos desde PostgreSQL...</p>
            <p className="text-xs text-gray-400 mt-1">Verificando autorizaciones y estados en traceflow_mvp_dev</p>
          </div>
        ) : filteredProjects.length === 0 ? (
          <div className="py-16 text-center px-4">
            <FolderGit2 className="w-12 h-12 text-gray-300 mx-auto mb-3" />
            <h3 className="text-base font-semibold text-gray-900">No se encontraron proyectos</h3>
            <p className="text-sm text-gray-500 mt-1 max-w-md mx-auto">
              {searchTerm || statusFilter !== 'TODOS'
                ? 'Ningún proyecto coincide con los criterios de búsqueda o filtros seleccionados.'
                : 'No existen proyectos registrados a los que tenga acceso en la organización activa.'}
            </p>
            {isAuthorizedCreator && !searchTerm && statusFilter === 'TODOS' && (
              <div className="mt-4">
                <Link
                  to="/projects/new"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md"
                >
                  <Plus className="w-4 h-4" />
                  <span>Inicializar Primer Proyecto</span>
                </Link>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200" data-testid="table-projects">
              <thead className="bg-gray-50 text-xs font-semibold text-gray-500 uppercase tracking-wider">
                <tr>
                  <th scope="col" className="px-4 py-3 text-left">Código / Clave</th>
                  <th scope="col" className="px-4 py-3 text-left">Nombre del Proyecto</th>
                  <th scope="col" className="px-4 py-3 text-left">Cliente / Entidad</th>
                  <th scope="col" className="px-4 py-3 text-left">Estado</th>
                  <th scope="col" className="px-4 py-3 text-left">Metodología</th>
                  <th scope="col" className="px-4 py-3 text-left">Fecha Registro</th>
                  <th scope="col" className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 text-sm">
                {filteredProjects.map((prj) => (
                  <tr
                    key={prj.id}
                    className="hover:bg-gray-50/80 transition-colors cursor-pointer"
                    onClick={() => navigate(`/projects/${prj.id}`)}
                  >
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="flex flex-col gap-0.5">
                        <span className="inline-block w-fit font-mono font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded text-xs border border-indigo-200">
                          {prj.code}
                        </span>
                        {prj.project_key && prj.project_key !== prj.code && (
                          <span className="font-mono text-gray-400 text-[11px]">
                            ({prj.project_key})
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3.5">
                      <div className="font-medium text-gray-900">{prj.name}</div>
                      {prj.description ? (
                        <div className="text-xs text-gray-500 line-clamp-1 max-w-xs">
                          {prj.description}
                        </div>
                      ) : (
                        <div className="text-xs text-gray-400 italic">Sin descripción</div>
                      )}
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="flex items-center gap-1.5 text-gray-700 text-xs font-medium">
                        <Building2 className="w-3.5 h-3.5 text-gray-400" />
                        <span>{prj.client_name || 'No especificado'}</span>
                      </div>
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap">
                      {getStatusBadge(prj.status)}
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap">
                      {prj.methodology_type ? (
                        <span className="text-xs font-medium text-purple-700 bg-purple-50 px-2 py-0.5 rounded border border-purple-200">
                          {prj.methodology_type}
                        </span>
                      ) : (
                        <span className="text-xs text-gray-400 italic">
                          Pendiente (MIMCP)
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap text-xs text-gray-500">
                      <div className="flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-gray-400" />
                        <span>
                          {prj.created_at
                            ? new Date(prj.created_at).toLocaleDateString('es-PE', {
                                year: 'numeric',
                                month: 'short',
                                day: '2-digit',
                              })
                            : '-'}
                        </span>
                      </div>
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap text-right text-xs font-medium">
                      <Link
                        to={`/projects/${prj.id}`}
                        onClick={(e) => e.stopPropagation()}
                        data-testid={`link-view-project-${prj.code}`}
                        className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-900 font-semibold"
                      >
                        <span>Ver Ficha</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
