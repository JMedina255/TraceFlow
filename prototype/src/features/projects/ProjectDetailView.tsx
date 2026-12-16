import React, { useState, useEffect, useCallback } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  FolderGit2,
  ArrowLeft,
  Building2,
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  Users,
  Layers,
  ShieldCheck,
  FileText,
  RefreshCw,
  ChevronRight,
  Info,
} from 'lucide-react';
import { projectsApi, TraceFlowApiError, type ProjectRecord, type ProjectSetupProgress } from '../../services/api/apiClient';
import { useAuthStore } from '../../store/useAuthStore';
import { canEditMethodology } from './methodologyDraft';
import { ProjectMethodologyDialog } from './ProjectMethodologyDialog';
import { ProjectTeamDirectory } from './ProjectTeamDirectory';
import { ProjectDeliverablesDirectory } from './ProjectDeliverablesDirectory';
import { ProjectGitHubDiagnostics } from './ProjectGitHubDiagnostics';
import { ProjectActivationPanel } from './ProjectActivationPanel';
import { confirmPendingEditExit } from '../../components/layout/PendingEditContext';
import { AdminModal } from '../../components/common/AdminModal';
import type { PlanningState } from '../../types/methodology';

export const ProjectDetailView: React.FC = () => {
  const { projectId } = useParams<{ projectId: string }>();
  const userId = useAuthStore(state => state.currentUser?.id);
  const role = useAuthStore(state => state.activeRoleId);
  return <ProjectDetail key={`${projectId}:${userId}:${role}`} projectId={projectId} />;
};

const ProjectDetail: React.FC<{ projectId?: string }> = ({ projectId }) => {
  const navigate = useNavigate();
  const { currentUser, activeRoleId } = useAuthStore();
  const [methodologyDialog, setMethodologyDialog] = useState<'methodology' | 'timeline' | null>(null);
  const [showTeamDirectory, setShowTeamDirectory] = useState(false);
  const [showDeliverablesDirectory, setShowDeliverablesDirectory] = useState(false);
  const [teamDirty, setTeamDirty] = useState(false);
  const [deliverablesDirty, setDeliverablesDirty] = useState(false);

  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [projectData, setProjectData] = useState<{
    project: ProjectRecord;
    setup: ProjectSetupProgress | null;
    planning: PlanningState | null;
    setupAvailable: boolean;
    team: any[];
    methodology: any | null;
    phases: any[];
    milestones: any[];
    deliverables: any[];
  } | null>(null);

  const fetchProjectDetails = useCallback(async (silent = false) => {
    if (!projectId) return;
    if (!silent) setLoading(true);
    setError(null);
    try {
      // Intentar obtener la configuración integral (setup + team + methodology)
      const res = await projectsApi.getProjectSetup(projectId);
      if (res.data && res.data.project) {
        setProjectData({ ...res.data, setupAvailable: true });
      } else {
        // Fallback a detalle simple
        const simple = await projectsApi.getProjectById(projectId);
        setProjectData({
          project: simple.data,
          setup: null,
          planning: null,
          setupAvailable: false,
          team: [],
          methodology: null,
          phases: [],
          milestones: [],
          deliverables: [],
        });
      }
    } catch (err: unknown) {
      if (err instanceof TraceFlowApiError && [401, 403].includes(err.statusCode)) {
        setProjectData(null);
        setError('No tienes acceso a la configuración de este proyecto.');
        return;
      }
      console.warn('Error al obtener setup integral, intentando detalle simple:', err);
      try {
        const simple = await projectsApi.getProjectById(projectId);
        setProjectData({
          project: simple.data,
          setup: null,
          planning: null,
          setupAvailable: false,
          team: [],
          methodology: null,
          phases: [],
          milestones: [],
          deliverables: [],
        });
      } catch (err2: any) {
        console.error('Error al obtener proyecto:', err2);
        setError(err2.message || 'No fue posible cargar la información del proyecto.');
      }
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    fetchProjectDetails();
  }, [fetchProjectDetails]);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'BORRADOR':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-300">
            <Clock className="w-3.5 h-3.5" /> Borrador (Paso 1 Completado)
          </span>
        );
      case 'EN_CONFIGURACION':
      case 'CONFIGURACION_INICIAL':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 border border-blue-300">
            <Layers className="w-3.5 h-3.5" /> En Configuración
          </span>
        );
      case 'ACTIVO':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300">
            <CheckCircle2 className="w-3.5 h-3.5" /> Operativo / Activo
          </span>
        );
      case 'SUSPENDIDO':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 border border-rose-300">
            <AlertCircle className="w-3.5 h-3.5" /> Suspendido
          </span>
        );
      case 'CERRADO':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-gray-100 text-gray-800 border border-gray-300">
            Cerrado
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center px-2.5 py-1 rounded text-xs font-medium bg-gray-100 text-gray-800">
            {status}
          </span>
        );
    }
  };

  if (loading) {
    return (
      <div className="py-20 text-center">
        <RefreshCw className="w-8 h-8 text-indigo-500 animate-spin mx-auto mb-3" />
        <p className="text-sm font-semibold text-gray-700">Cargando ficha del proyecto...</p>
        <p className="text-xs text-gray-400 mt-1">Recuperando datos desde PostgreSQL y esquema traceflow</p>
      </div>
    );
  }

  if (error || !projectData) {
    return (
      <div className="space-y-4">
        <button
          onClick={() => navigate('/projects')}
          className="inline-flex items-center gap-1.5 text-sm text-gray-600 hover:text-gray-900 font-medium"
        >
          <ArrowLeft className="w-4 h-4" /> Volver al Directorio de Proyectos
        </button>

        <div className="p-6 bg-red-50 border border-red-200 rounded-lg text-center">
          <AlertCircle className="w-10 h-10 text-red-500 mx-auto mb-2" />
          <h2 className="text-lg font-bold text-red-900">Proyecto no disponible</h2>
          <p className="text-sm text-red-700 mt-1 max-w-md mx-auto">
            {error || 'No se encontró el proyecto solicitado o no tiene permisos para acceder a él.'}
          </p>
          <button
            onClick={() => { void fetchProjectDetails(); }}
            className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-red-600 hover:bg-red-700 text-white rounded-md"
          >
            <RefreshCw className="w-4 h-4" /> Reintentar
          </button>
        </div>
      </div>
    );
  }

  const { project, team, methodology, phases, setup, setupAvailable, planning } = projectData;
  const canContinue = setupAvailable && canEditMethodology(project, Boolean(methodology), currentUser, activeRoleId);
  const hasMethodologyDraft = canContinue && !methodology?.current_snapshot_id && Boolean(setup?.draft_payload.mimcp);
  const activeTeamCount = new Set(team.filter(member => member.status === 'ACTIVE').map(member => member.user_id)).size;
  const isActivated =
    project.status === 'ACTIVO' &&
    Boolean(setup?.wizard_completed && setup?.validation_completed && setup?.github_completed);

  return (
    <div className="space-y-6">
      {/* Navegación y Breadcrumb */}
      <div className="flex items-center justify-between">
        <nav className="flex items-center gap-2 text-xs text-gray-500">
          <Link to="/projects" className="hover:text-indigo-600 font-medium">
            Proyectos
          </Link>
          <ChevronRight className="w-3.5 h-3.5 text-gray-400" />
          <span className="font-semibold text-gray-800">{project.code}</span>
        </nav>

        <Link
          to="/projects"
          className="inline-flex items-center gap-1.5 text-xs text-gray-600 hover:text-indigo-600 font-medium px-2.5 py-1.5 rounded-md hover:bg-gray-100 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Volver al Directorio
        </Link>
      </div>

      {/* Cabecera Principal de la Ficha */}
      <div className="bg-white border border-gray-200 rounded-lg p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-gray-100 pb-5">
          <div className="flex items-start gap-4">
            <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-indigo-700 shrink-0">
              <FolderGit2 className="w-8 h-8" />
            </div>
            <div>
              <div className="flex items-center gap-3 flex-wrap">
                <span className="font-mono text-sm font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded">
                  {project.code}
                </span>
                {project.project_key && (
                  <span className="text-xs font-mono font-medium text-gray-500">
                    Clave: {project.project_key}
                  </span>
                )}
                {getStatusBadge(project.status)}
              </div>
              <h1 className="text-2xl font-bold text-gray-900 mt-1.5">{project.name}</h1>
              {project.description && (
                <p className="text-sm text-gray-600 mt-1 max-w-3xl">{project.description}</p>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row md:flex-col items-start md:items-end gap-2 text-xs text-gray-500 shrink-0">
            <div className="flex items-center gap-1.5 font-medium text-gray-700">
              <Building2 className="w-4 h-4 text-gray-400" />
              <span>Cliente: <strong>{project.client_name || 'No especificado'}</strong></span>
            </div>
            <div className="flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-gray-400" />
              <span>
                Creado:{' '}
                <strong>
                  {project.created_at
                    ? new Date(project.created_at).toLocaleDateString('es-PE', {
                        year: 'numeric',
                        month: 'short',
                        day: '2-digit',
                      })
                    : '-'}
                </strong>
              </span>
            </div>
          </div>
        </div>

        {/* Notificación de Estado de Borrador / Activo */}
        {project.status === 'BORRADOR' && (
          <div className="mt-4 p-4 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-3">
            <Info className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="flex-1 text-xs">
              <p className="font-semibold text-amber-900">
                Proyecto en Estado BORRADOR (Paso 1 — Datos Generales Registrado)
              </p>
              <p className="text-amber-800 mt-0.5">
                Los datos generales están registrados. Completa equipo, metodología, entregables, GitHub y ejecuta la activación SCM para pasar a ACTIVO.
              </p>
            </div>
          </div>
        )}
        {project.status === 'ACTIVO' && (
          <div className="mt-4 p-4 bg-emerald-50 border border-emerald-200 rounded-lg flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3 text-xs">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-emerald-900">
                  Proyecto Operativo ACTIVO (Gobernanza SCM y Acreditación DA-04 Habilitadas)
                </p>
                <p className="text-emerald-800 mt-0.5">
                  Las líneas base, solicitudes de cambio (RFC) y operaciones sobre bibliotecas siguen las políticas de integridad y GitHub live.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-900">
                DA-04 vigente
              </span>
              {activeRoleId !== 'PU-08' && activeRoleId !== 'PU-01' && (
                <>
                  <Link
                    to={`/projects/${encodeURIComponent(project.code || project.id)}/ecs`}
                    data-testid="btn-go-project-ecs"
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    Gestión de Configuración (ECS) <ChevronRight className="size-3.5" />
                  </Link>
                  <Link
                    to="/ecns"
                    className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    Órdenes ECN <ChevronRight className="size-3.5" />
                  </Link>
                </>
              )}
              {activeRoleId === 'PU-01' && (
                <>
                  <Link
                    to={`/rfcs/new?projectId=${encodeURIComponent(project.id)}`}
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    Registrar RFC <ChevronRight className="size-3.5" />
                  </Link>
                  <Link
                    to="/rfcs"
                    className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    Mis RFCs <ChevronRight className="size-3.5" />
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Grid de Secciones de la Ficha */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Columna Izquierda / Central: Datos y Metodología (2 cols) */}
        <div className="lg:col-span-2 space-y-6">
          {/* Tarjeta: Progreso del Asistente MIMCP */}
          <div className="bg-white border border-gray-200 rounded-lg p-5 shadow-sm">
            <div className="flex items-center gap-2 border-b border-gray-100 pb-3 mb-4">
              <Layers className="w-5 h-5 text-indigo-600" />
              <h2 className="text-base font-bold text-gray-900">
                Progreso de Inicialización Metodológica (MIMCP)
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {/* Paso 1 */}
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
                <div className="flex items-center justify-between text-xs font-semibold text-emerald-800">
                  <span>Paso 1</span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                </div>
                <p className="text-xs font-bold text-emerald-900 mt-1">Datos Generales</p>
                <p className="text-[11px] text-emerald-700 mt-0.5">
                  {isActivated ? 'Confirmado (Proyecto ACTIVO)' : 'Registrado (Paso 1)'}
                </p>
              </div>

              {/* Paso 2 */}
              <div className={`p-3 border rounded-lg ${setup?.team_completed ? 'bg-emerald-50 border-emerald-200' : 'bg-gray-50 border-gray-200 opacity-80'}`}>
                <div className={`flex items-center justify-between text-xs font-semibold ${setup?.team_completed ? 'text-emerald-800' : 'text-gray-600'}`}>
                  <span>Paso 2</span>
                  {setup?.team_completed ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <Clock className="w-4 h-4 text-gray-400" />}
                </div>
                <p className={`text-xs font-bold mt-1 ${setup?.team_completed ? 'text-emerald-900' : 'text-gray-800'}`}>Equipo y Roles</p>
                <p className={`text-[11px] mt-0.5 ${setup?.team_completed ? 'text-emerald-700' : 'text-gray-500'}`}>
                  {activeTeamCount
                    ? `${activeTeamCount} ${activeTeamCount === 1 ? 'integrante con rol activo' : 'integrantes con roles activos'}`
                    : 'Pendiente'}
                </p>
              </div>

              {/* Paso 3 */}
              <div className={`p-3 border rounded-lg ${planning?.confirmed ? 'bg-emerald-50 border-emerald-200' : 'bg-gray-50 border-gray-200 opacity-80'}`}>
                <div className={`flex items-center justify-between text-xs font-semibold ${planning?.confirmed ? 'text-emerald-800' : 'text-gray-600'}`}>
                  <span>Paso 3</span>
                  {planning?.confirmed ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <Clock className="w-4 h-4 text-gray-400" />}
                </div>
                <p className={`text-xs font-bold mt-1 ${planning?.confirmed ? 'text-emerald-900' : 'text-gray-800'}`}>Metodología y WBS</p>
                <p className={`text-[11px] mt-0.5 ${planning?.confirmed ? 'text-emerald-700' : 'text-gray-500'}`}>
                  {planning?.confirmed ? `Planificación confirmada · Versión ${planning.confirmed.version}`
                    : planning?.draft ? 'Borrador de planificación guardado' : methodology?.current_snapshot_id ? 'Metodología confirmada' : hasMethodologyDraft
                    ? 'Borrador guardado' : methodology ? methodology.methodology_type : 'Plantilla pendiente'}
                </p>
              </div>

              {/* Paso 4 · Entregables y RACI */}
              <div className={`p-3 border rounded-lg ${setup?.validation_completed ? 'bg-violet-50 border-violet-200' : 'bg-gray-50 border-gray-200 opacity-80'}`}>
                <div className={`flex items-center justify-between text-xs font-semibold ${setup?.validation_completed ? 'text-violet-800' : 'text-gray-600'}`}>
                  <span>Paso 4</span>
                  {setup?.validation_completed ? <CheckCircle2 className="w-4 h-4 text-violet-600" /> : <Clock className="w-4 h-4 text-gray-400" />}
                </div>
                <p className={`text-xs font-bold mt-1 ${setup?.validation_completed ? 'text-violet-950' : 'text-gray-800'}`}>Entregables y RACI</p>
                <p className={`text-[11px] mt-0.5 ${setup?.validation_completed ? 'text-violet-800' : 'text-gray-500'}`}>
                  {setup?.validation_completed ? 'Entregables y matriz RACI confirmados' : 'Pendiente de confirmación'}
                </p>
                {canContinue && !setup?.validation_completed && (
                  <Link
                    to={`/projects/${encodeURIComponent(project.code)}/setup?paso=4`}
                    className="inline-flex items-center gap-1 mt-1.5 text-[11px] font-semibold text-violet-800 hover:underline"
                  >
                    Configurar entregables <ChevronRight className="size-3" />
                  </Link>
                )}
              </div>

              {/* Paso 5 · Integración GitHub */}
              <div className={`p-3 border rounded-lg ${setup?.github_completed ? 'bg-sky-50 border-sky-200' : 'bg-gray-50 border-gray-200 opacity-80'}`}>
                <div className={`flex items-center justify-between text-xs font-semibold ${setup?.github_completed ? 'text-sky-800' : 'text-gray-600'}`}>
                  <span>Paso 5</span>
                  {setup?.github_completed ? <CheckCircle2 className="w-4 h-4 text-sky-600" /> : <Clock className="w-4 h-4 text-gray-400" />}
                </div>
                <p className={`text-xs font-bold mt-1 ${setup?.github_completed ? 'text-sky-950' : 'text-gray-800'}`}>Integración GitHub</p>
                <p className={`text-[11px] mt-0.5 ${setup?.github_completed ? 'text-sky-800' : 'text-gray-500'}`}>
                  {setup?.github_completed ? 'Repositorio y ramas Git acreditados' : 'Vinculación GitHub pendiente'}
                </p>
                {canContinue && !setup?.github_completed && (
                  <Link
                    to={`/projects/${encodeURIComponent(project.code)}/setup?paso=github`}
                    className="inline-flex items-center gap-1 mt-1.5 text-[11px] font-semibold text-sky-800 hover:underline"
                  >
                    Ir a GitHub <ChevronRight className="size-3" />
                  </Link>
                )}
              </div>

              {/* Paso 6 · Activación Final DA-04 */}
              <div className={`p-3 border rounded-lg ${isActivated ? 'bg-emerald-50 border-emerald-200' : setup?.validation_completed && setup?.github_completed ? 'bg-indigo-50 border-indigo-200' : 'bg-gray-50 border-gray-200 opacity-80'}`}>
                <div className={`flex items-center justify-between text-xs font-semibold ${isActivated ? 'text-emerald-800' : 'text-gray-600'}`}>
                  <span>Paso 6</span>
                  {isActivated ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <Clock className="w-4 h-4 text-gray-400" />}
                </div>
                <p className={`text-xs font-bold mt-1 ${isActivated ? 'text-emerald-900' : 'text-gray-800'}`}>Activación Final DA-04</p>
                <p className={`text-[11px] mt-0.5 ${isActivated ? 'text-emerald-700 font-medium' : 'text-gray-500'}`}>
                  {isActivated
                    ? 'Activado formalmente (DA-04 + RN-12)'
                    : setup?.validation_completed && setup?.github_completed
                      ? 'Listo para activación final'
                      : 'Pendiente de activación'}
                </p>
                {canContinue && !isActivated && (
                  <Link
                    to={`/projects/${encodeURIComponent(project.code)}/setup?paso=activar`}
                    className="inline-flex items-center gap-1 mt-1.5 text-[11px] font-semibold text-indigo-700 hover:underline"
                  >
                    Ir a activación <ChevronRight className="size-3" />
                  </Link>
                )}
              </div>
            </div>
          </div>

          {/* Tarjeta: Resumen de Activación SCM y DA-04 */}
          {setupAvailable && (
            <ProjectActivationPanel
              project={project}
              setup={setup}
              canManageActivation={canContinue}
              onActivated={(receipt) => {
                setProjectData((current) =>
                  current?.project.id === project.id
                    ? { ...current, project: receipt.project, setup: receipt.setup }
                    : current,
                );
                void fetchProjectDetails(true);
              }}
            />
          )}

          {/* Tarjeta: Equipo de Proyecto (DA-06) */}
          <div className="bg-white border border-gray-200 rounded-lg p-5 shadow-sm">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3 mb-4">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-indigo-600" />
                <h2 className="text-base font-bold text-gray-900">Equipo de Proyecto</h2>
              </div>
              {canContinue && <button type="button" onClick={() => setShowTeamDirectory(true)}
                className="shrink-0 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100">
                Ver directorio de integrantes
              </button>}
            </div>

            {team && team.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs divide-y divide-gray-200">
                  <thead className="bg-gray-50 font-semibold text-gray-500 uppercase">
                    <tr>
                      <th className="px-4 py-2 text-left">Integrante</th>
                      <th className="px-4 py-2 text-left">Rol Canónico SCM</th>
                      <th className="px-4 py-2 text-left">Función registrada</th>
                      <th className="px-4 py-2 text-left">Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {team.map((member: any) => (
                      <tr key={member.id} className="hover:bg-gray-50">
                        <td className="px-4 py-2.5 font-medium text-gray-900">
                          {member.user_full_name || member.user_id}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-indigo-700">
                          {member.canonical_role_code || member.canonical_role_id}
                        </td>
                        <td className="px-4 py-2.5 text-gray-600">
                          {member.functional_title || '—'}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                            {member.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-8 text-center bg-gray-50/60 border border-dashed border-gray-200 rounded-lg">
                <Users className="w-8 h-8 text-gray-300 mx-auto mb-2" />
                <p className="text-xs font-semibold text-gray-700">Sin integrantes asignados</p>
                <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
                  Consulta el directorio del Paso 2 para revisar integrantes y candidatos.
                </p>
              </div>
            )}
          </div>

          {/* Tarjeta: Metodología, Fases y Entregables */}
          <div className="bg-white border border-gray-200 rounded-lg p-5 shadow-sm">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3 mb-4">
              <div className="flex items-center gap-2">
                <Layers className="w-5 h-5 text-purple-600" />
                <h2 className="text-base font-bold text-gray-900">
                  Metodología y Estructura WBS
                </h2>
              </div>
              {canContinue ? (
                <Link to={`/projects/${encodeURIComponent(project.code)}/setup`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100">
                  {hasMethodologyDraft ? 'Reanudar borrador' : 'Continuar configuración'}
                  <ChevronRight aria-hidden="true" className="size-3.5" />
                </Link>
              ) : (
                <span className="text-xs font-medium text-gray-500">
                  {phases.length > 0 ? `${phases.length} fases` : methodology ? 'Configurada' : 'Sin plantilla'}
                </span>
              )}
            </div>

            {methodology ? (
              <div className="space-y-3">
                <div className="p-3 bg-purple-50 border border-purple-200 rounded-lg text-xs">
                  <span className="font-bold text-purple-900">
                    Plantilla: {methodology.methodology_type}
                  </span>
                  {methodology.governance_rules && (
                    <p className="text-purple-700 mt-1">
                      Reglas de gobernanza SCM activadas para esta metodología.
                    </p>
                  )}
                </div>
                {setupAvailable && activeRoleId !== 'PU-08' && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setMethodologyDialog('methodology')}
                      className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100">
                      Ver metodología
                    </button>
                    {methodology.current_snapshot_id && (
                      <button type="button" onClick={() => setMethodologyDialog('timeline')}
                        className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700">
                        <Calendar aria-hidden="true" className="size-3.5" /> Ver cronograma
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="py-8 text-center bg-gray-50/60 border border-dashed border-gray-200 rounded-lg">
                <FileText className="w-8 h-8 text-gray-300 mx-auto mb-2" />
                <p className="text-xs font-semibold text-gray-700">
                  {hasMethodologyDraft ? 'Hay un borrador de metodología' : 'Plantilla metodológica pendiente'}
                </p>
                <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
                  {canContinue ? 'Abre el Paso 3 para seleccionar una plantilla o revisar sus parámetros.' : 'La metodología aparecerá cuando esté configurada.'}
                </p>
              </div>
            )}
          </div>

          {/* Tarjeta: Directorio de Entregables (Solo lectura H02-B5.1) */}
          <div className="bg-white border border-gray-200 rounded-lg p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-3 mb-4">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-indigo-600" />
                <h2 className="text-base font-bold text-gray-900">
                  Entregables del Proyecto
                </h2>
              </div>
              {setupAvailable && activeRoleId !== 'PU-08' && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setShowDeliverablesDirectory(true)}
                    className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100">
                    Ver directorio de entregables
                  </button>
                  {canContinue && (
                    <Link to={`/projects/${encodeURIComponent(project.code)}/setup?paso=4`}
                      className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50">
                      Abrir Paso 4
                      <ChevronRight aria-hidden="true" className="size-3.5" />
                    </Link>
                  )}
                </div>
              )}
            </div>
            <p className="text-xs text-gray-600">
              {methodology?.current_snapshot_id
                ? `Consulta de solo lectura para los entregables del snapshot MIMCP vigente, planificación, RACI y ${projectData.deliverables.length} registros oficiales.`
                : `Sin metodología MIMCP confirmada. ${projectData.deliverables.length} registros oficiales en base de datos.`}
            </p>
          </div>
        </div>

        {/* Columna Derecha: Metadatos y Vinculaciones (1 col) */}
        <div className="space-y-6">
          {/* Tarjeta: Metadatos de Gobernanza */}
          <div className="bg-white border border-gray-200 rounded-lg p-5 shadow-sm space-y-3">
            <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider border-b border-gray-100 pb-2">
              Metadatos del Proyecto
            </h3>

            <div className="space-y-2 text-xs">
              <div>
                <span className="text-gray-500 block">Identificador Único (UUID):</span>
                <span className="font-mono text-gray-800 break-all">{project.id}</span>
              </div>

              <div>
                <span className="text-gray-500 block">Organización Propietaria:</span>
                <span className="font-semibold text-gray-800">
                  {project.organization_name || project.organization_id || 'ÉXODO S.A.C.'}
                </span>
              </div>

              <div>
                <span className="text-gray-500 block">Gestor / Creador:</span>
                <span className="text-gray-800 font-medium">
                  {project.creator_name || project.created_by || 'Jefe de Proyecto Autorizado'}
                </span>
              </div>

              <div>
                <span className="text-gray-500 block">Última Modificación:</span>
                <span className="text-gray-800">
                  {project.updated_at
                    ? new Date(project.updated_at).toLocaleString('es-PE')
                    : 'Sin modificaciones posteriores'}
                </span>
              </div>
            </div>
          </div>

          {/* Tarjeta: Repositorio GitHub / SCM (H02-C.1 diagnóstico seguro) */}
          <ProjectGitHubDiagnostics projectId={project.code || project.id} />

          {/* Tarjeta: Gobernanza SCM */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2 text-xs text-slate-700">
            <div className="flex items-center gap-1.5 font-bold text-slate-900">
              <ShieldCheck className="w-4 h-4 text-indigo-600" />
              <span>Gobernanza y SoD</span>
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              La configuración metodológica requiere el perfil efectivo de Jefe de Proyecto (PU-09) y autorización sobre este proyecto.
            </p>
          </div>
        </div>
      </div>
      {methodologyDialog && (
        <ProjectMethodologyDialog projectId={project.id} timeline={methodologyDialog === 'timeline'}
          canEditSchedule={canContinue} close={() => setMethodologyDialog(null)}
          onPlanningUpdate={(next, progress) => setProjectData(current => current?.project.id === project.id
            ? { ...current, planning: next, setup: progress ?? current.setup } : current)} />
      )}
      {showTeamDirectory && <AdminModal open onClose={() => {
        if (!teamDirty || confirmPendingEditExit('Hay cambios temporales en la configuración de roles del equipo. ¿Salir y descartarlos?')) {
          setTeamDirty(false);
          setShowTeamDirectory(false);
        }
      }} title="Equipo del proyecto" maxWidthClass="max-w-6xl">
        <ProjectTeamDirectory projectId={project.id} onDirtyChange={setTeamDirty} onTeamUpdated={() => { void fetchProjectDetails(true); }} />
      </AdminModal>}
      {showDeliverablesDirectory && (
        <AdminModal open onClose={() => {
          if (!deliverablesDirty || confirmPendingEditExit('Hay cambios temporales en la configuración de entregables y ECS. ¿Salir y descartarlos?')) {
            setDeliverablesDirty(false);
            setShowDeliverablesDirectory(false);
          }
        }} title="Directorio de entregables" maxWidthClass="max-w-6xl">
          <ProjectDeliverablesDirectory projectId={project.id} onDirtyChange={setDeliverablesDirty}
            onDeliverablesUpdated={() => { void fetchProjectDetails(true); }} />
        </AdminModal>
      )}
    </div>
  );
};
