import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  GitBranch,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { AdminModal } from '../../components/common/AdminModal';
import { confirmPendingEditExit } from '../../components/layout/PendingEditContext';
import { projectsApi, TraceFlowApiError } from '../../services/api/apiClient';
import { GITHUB_STATE_META } from '../../types/github';
import type {
  GitHubDiagnosticsData,
  ProjectGitHubInstallationsData,
} from '../../types/github';
import { ProjectGitHubConfig } from './ProjectGitHubConfig';
import { ProjectGitHubDirectory } from './ProjectGitHubDirectory';
import { BRANCH_WRITE_LABEL } from './githubDirectory';
import { ProjectGitHubEvents } from './ProjectGitHubEvents';
import { ProjectWizardSteps } from './ProjectWizardSteps';
import {
  getGitHubCardHeadline,
  getGitHubCredentialChecklist,
  getInstallationAccreditationBadge,
  GITHUB_CAPABILITY_LABELS,
  GITHUB_ENV_PLACEHOLDERS,
  GITHUB_MINIMAL_SETUP_GUIDE,
  GITHUB_REQUIRED_PERMISSION_ITEMS,
  GITHUB_STATES_ORDER,
} from './githubDiagnostics';

interface ProjectGitHubDiagnosticsProps {
  projectId: string;
  wizard?: boolean;
}

type LoadState =
  | { kind: 'loading' }
  | { kind: 'denied'; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; data: GitHubDiagnosticsData };

function formatTimestamp(value: string | null): string {
  if (!value) return 'Sin registro';
  const parsed = Date.parse(value);
  return Number.isNaN(parsed)
    ? value
    : new Date(parsed).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
}

export function ProjectGitHubDiagnostics({ projectId, wizard = false }: ProjectGitHubDiagnosticsProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [showGuide, setShowGuide] = useState(wizard);
  const [directoryModalOpen, setDirectoryModalOpen] = useState(false);
  const [configModalOpen, setConfigModalOpen] = useState(false);
  const [configDirty, setConfigDirty] = useState(false);
  const [installationsData, setInstallationsData] = useState<ProjectGitHubInstallationsData | null>(null);
  const [installationsError, setInstallationsError] = useState<string | null>(null);
  const [installIdInput, setInstallIdInput] = useState('');
  const [expectedLoginInput, setExpectedLoginInput] = useState('');
  const [registeringInstall, setRegisteringInstall] = useState(false);
  const [registerFeedback, setRegisterFeedback] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const vistaParam = searchParams.get('vista');
  const activeTab =
    vistaParam === 'directorio'
      ? 'directorio'
      : vistaParam === 'config'
        ? 'config'
        : vistaParam === 'eventos'
          ? 'eventos'
          : 'diagnostico';

  const switchWizardTab = (next: 'diagnostico' | 'directorio' | 'config' | 'eventos') => {
    if (next === activeTab) return;
    if (activeTab === 'config' && configDirty && !confirmPendingEditExit('Hay cambios en la configuración Git temporal en memoria. ¿Cambiar de pestaña y descartarlos?')) {
      return;
    }
    setConfigDirty(false);
    if (next === 'diagnostico') setSearchParams({ paso: 'github' });
    else setSearchParams({ paso: 'github', vista: next });
  };

  const loadDiagnostics = useCallback(async (signal?: AbortSignal, silent = false) => {
    if (!projectId) return;
    if (silent) {
      setRefreshing(true);
    } else {
      setState({ kind: 'loading' });
    }
    try {
      const response = await projectsApi.getGitHubDiagnostics(projectId, signal);
      if (signal?.aborted) return;
      setState({ kind: 'ready', data: response.data });

      if (wizard) {
        try {
          const instRes = await projectsApi.getGitHubInstallations(projectId, signal);
          if (!signal?.aborted) {
            setInstallationsData(instRes.data);
            setInstallationsError(null);
          }
        } catch (instErr: unknown) {
          if (!signal?.aborted) {
            setInstallationsError(
              instErr instanceof Error
                ? instErr.message
                : 'No fue posible consultar instalaciones organizacionales.',
            );
          }
        }
      }
    } catch (err: unknown) {
      if (signal?.aborted) return;
      if (err instanceof TraceFlowApiError && [401, 403].includes(err.statusCode)) {
        setState({
          kind: 'denied',
          message: err.message || 'No cuentas con permisos para consultar el diagnóstico GitHub del proyecto.',
        });
      } else {
        setState({
          kind: 'error',
          message: err instanceof Error ? err.message : 'No fue posible consultar el diagnóstico GitHub.',
        });
      }
    } finally {
      if (!signal?.aborted) {
        setRefreshing(false);
      }
    }
  }, [projectId, wizard]);

  const handleRegisterInstallation = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!projectId) return;
    const parsedId = Number.parseInt(installIdInput.trim(), 10);
    if (!Number.isInteger(parsedId) || parsedId <= 0) {
      setRegisterFeedback({
        kind: 'error',
        text: 'Ingresa un ID de instalación numérico entero positivo válido.',
      });
      return;
    }

    setRegisteringInstall(true);
    setRegisterFeedback(null);
    try {
      const res = await projectsApi.registerGitHubInstallation(projectId, {
        installationId: parsedId,
        expectedAccountLogin: expectedLoginInput.trim() || undefined,
      });
      setRegisterFeedback({
        kind: 'success',
        text: res.message,
      });
      await loadDiagnostics(undefined, true);
    } catch (err: unknown) {
      setRegisterFeedback({
        kind: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'No fue posible validar o registrar la instalación organizacional.',
      });
    } finally {
      setRegisteringInstall(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    void loadDiagnostics(controller.signal, false);
    return () => controller.abort();
  }, [loadDiagnostics]);

  if (!wizard) {
    if (state.kind === 'loading') {
      return (
        <div className="bg-white border border-gray-200 rounded-lg p-5 shadow-sm space-y-3" data-testid="github-diagnostics-card">
          <div className="flex items-center gap-2 border-b border-gray-100 pb-2">
            <GitBranch className="w-4 h-4 text-gray-700" />
            <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider">Integración GitHub</h3>
          </div>
          <p className="text-xs text-gray-500">Verificando estado de conexión GitHub App…</p>
        </div>
      );
    }

    if (state.kind === 'denied') {
      return (
        <div className="bg-white border border-gray-200 rounded-lg p-5 shadow-sm space-y-3" data-testid="github-diagnostics-card">
          <div className="flex items-center justify-between gap-2 border-b border-gray-100 pb-2">
            <div className="flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-gray-700" />
              <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider">Integración GitHub</h3>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-800">
              <Lock className="w-3 h-3" /> Acceso restringido
            </span>
          </div>
          <p className="text-xs text-gray-600">{state.message}</p>
        </div>
      );
    }

    if (state.kind === 'error') {
      return (
        <div className="bg-white border border-rose-200 rounded-lg p-5 shadow-sm space-y-3" data-testid="github-diagnostics-card">
          <div className="flex items-center justify-between gap-2 border-b border-rose-100 pb-2">
            <div className="flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-rose-700" />
              <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider">Integración GitHub</h3>
            </div>
            <button
              type="button"
              onClick={() => { void loadDiagnostics(undefined, true); }}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:text-indigo-900"
            >
              <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} /> Reintentar
            </button>
          </div>
          <p className="text-xs text-rose-800">{state.message}</p>
        </div>
      );
    }

    const { data } = state;
    const meta = GITHUB_STATE_META[data.state];
    const headline = getGitHubCardHeadline(data);
    const missingTotal = data.installations.reduce((acc, inst) => acc + inst.missingPermissions.length, 0);

    return (
      <div className="bg-white border border-gray-200 rounded-lg p-5 shadow-sm space-y-3" data-testid="github-diagnostics-card">
        <div className="flex items-center justify-between gap-2 border-b border-gray-100 pb-2">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-gray-700" />
            <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider">Integración GitHub</h3>
          </div>
          <div className="flex items-center gap-2">
            <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}>
              {meta.label}
            </span>
            <button
              type="button"
              onClick={() => { void loadDiagnostics(undefined, true); }}
              disabled={refreshing}
              title="Reverificar diagnóstico GitHub"
              className="rounded p-1 text-gray-500 hover:bg-gray-100 hover:text-indigo-700 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className={`rounded-lg border p-3 space-y-1.5 ${meta.panelClass}`}>
          <p className="text-xs font-bold text-gray-900">{headline.title}</p>
          <p className="text-[11px] text-gray-700">{headline.subtitle}</p>
          <p className="text-[11px] text-gray-600">{data.summary}</p>
        </div>

        <dl className="grid grid-cols-2 gap-2 text-[11px]">
          <div className="rounded border border-gray-100 bg-gray-50 px-2.5 py-1.5">
            <dt className="text-gray-500">Modo activo</dt>
            <dd className="font-semibold text-gray-900">{data.mode === 'live' ? 'Live (sin fallback)' : 'Simulado (mock)'}</dd>
          </div>
          <div className="rounded border border-gray-100 bg-gray-50 px-2.5 py-1.5">
            <dt className="text-gray-500">GitHub App</dt>
            <dd className="font-semibold text-gray-900 truncate">{data.app.slug ?? 'No autenticada'}</dd>
          </div>
          <div className="rounded border border-gray-100 bg-gray-50 px-2.5 py-1.5">
            <dt className="text-gray-500">Instalaciones</dt>
            <dd className="font-semibold text-gray-900">
              {data.installations.length} {missingTotal > 0 ? `(${missingTotal} permiso(s) faltantes)` : ''}
            </dd>
          </div>
          <div className="rounded border border-gray-100 bg-gray-50 px-2.5 py-1.5">
            <dt className="text-gray-500">Repositorio</dt>
            <dd className="font-semibold text-gray-900 truncate">
              {data.repository.linked && data.repository.repoFullName ? data.repository.repoFullName : 'Sin vincular'}
            </dd>
          </div>
        </dl>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-gray-100">
          <span className="text-[11px] text-gray-500">
            Verificado: {formatTimestamp(data.checkedAt)}
          </span>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setDirectoryModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 py-1 text-xs font-semibold text-gray-800 hover:bg-gray-50"
            >
              Directorio de repositorios
            </button>
            <button
              type="button"
              onClick={() => setConfigModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 py-1 text-xs font-semibold text-gray-800 hover:bg-gray-50"
            >
              Configurar y vincular Git
            </button>
            <Link
              to={`/projects/${encodeURIComponent(data.project.code || projectId)}/setup?paso=github`}
              className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
            >
              Diagnóstico y guía GitHub App
            </Link>
          </div>
        </div>

        <AdminModal
          open={directoryModalOpen}
          onClose={() => setDirectoryModalOpen(false)}
          title="Directorio de repositorios GitHub"
          subtitle={`${data.project.code} · Consulta de instalaciones, ramas y último commit en solo lectura`}
          maxWidthClass="max-w-5xl"
        >
          <ProjectGitHubDirectory projectId={data.project.code || projectId} />
        </AdminModal>

        <AdminModal
          open={configModalOpen}
          onClose={() => {
            if (!configDirty || confirmPendingEditExit('Hay cambios sin guardar en la configuración Git. ¿Salir y descartarlos?')) {
              setConfigDirty(false);
              setConfigModalOpen(false);
            }
          }}
          title="Configuración y vinculación Git"
          subtitle={`${data.project.code} · Estrategia MIMCP, ramas propuestas y vinculación Git`}
          maxWidthClass="max-w-6xl"
        >
          <ProjectGitHubConfig
            projectId={data.project.code || projectId}
            onDirtyChange={setConfigDirty}
            onConfigUpdated={() => void loadDiagnostics(undefined, true)}
          />
        </AdminModal>
      </div>
    );
  }

  const project = state.kind === 'ready' ? state.data.project : null;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={`/projects/${encodeURIComponent(project?.id ?? projectId)}`}
          className="inline-flex items-center gap-2 text-sm font-medium text-gray-600 hover:text-indigo-800"
        >
          <ArrowLeft aria-hidden="true" className="size-4" /> Volver a la ficha
        </Link>
        <div className="flex flex-wrap gap-2">
          <Link
            to={`/projects/${encodeURIComponent(project?.code ?? projectId)}/setup?paso=2`}
            className="rounded-lg border border-indigo-200 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50"
          >
            Paso 2 · Equipo y roles
          </Link>
          <Link
            to={`/projects/${encodeURIComponent(project?.code ?? projectId)}/setup`}
            className="rounded-lg border border-indigo-200 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50"
          >
            Paso 3 · Metodología y WBS
          </Link>
          <Link
            to={`/projects/${encodeURIComponent(project?.code ?? projectId)}/setup?paso=4`}
            className="rounded-lg border border-indigo-200 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50"
          >
            Paso 4 · Entregables
          </Link>
          <Link
            to={`/projects/${encodeURIComponent(project?.code ?? projectId)}/setup?paso=activar`}
            className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
          >
            Aprobación Final · Activar SCM
          </Link>
        </div>
      </div>

      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-200 pb-4">
        <div className="flex items-start gap-3">
          <div className="grid size-11 shrink-0 place-items-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700">
            <GitBranch aria-hidden="true" className="size-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-gray-950">Configuración segura de GitHub App</h1>
            {project ? (
              <p className="mt-1 text-sm text-gray-600">
                <strong className="font-mono text-indigo-800">{project.code}</strong> · {project.name}
              </p>
            ) : (
              <p className="mt-1 text-sm text-gray-600">Diagnóstico de credenciales, permisos mínimos e instalación.</p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {state.kind === 'ready' && (
            <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${GITHUB_STATE_META[state.data.state].badgeClass}`}>
              {GITHUB_STATE_META[state.data.state].label}
            </span>
          )}
          <button
            type="button"
            onClick={() => { void loadDiagnostics(undefined, true); }}
            disabled={refreshing || state.kind === 'loading'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50"
          >
            <RefreshCw aria-hidden="true" className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Reverificar conexión
          </button>
        </div>
      </header>

      <ProjectWizardSteps
        current={5}
        completed={[
          1,
          2,
          3,
          4,
          ...(state.kind === 'ready' && state.data.capabilities.projectActivation.enabled ? [5] : []),
        ]}
      />

      <div className="flex flex-wrap gap-2 border-b border-gray-200 pb-2" role="tablist" aria-label="Vistas de integración GitHub">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'diagnostico'}
          onClick={() => switchWizardTab('diagnostico')}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
            activeTab === 'diagnostico'
              ? 'bg-indigo-600 text-white'
              : 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
          }`}
        >
          Diagnóstico y guía
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'directorio'}
          onClick={() => switchWizardTab('directorio')}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
            activeTab === 'directorio'
              ? 'bg-indigo-600 text-white'
              : 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
          }`}
        >
          Directorio de repositorios
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'config'}
          onClick={() => switchWizardTab('config')}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
            activeTab === 'config'
              ? 'bg-indigo-600 text-white'
              : 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
          }`}
        >
          Configuración Git
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'eventos'}
          onClick={() => switchWizardTab('eventos')}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
            activeTab === 'eventos'
              ? 'bg-indigo-600 text-white'
              : 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
          }`}
        >
          Eventos y Webhooks
        </button>
      </div>

      {activeTab === 'directorio' ? (
        <ProjectGitHubDirectory projectId={project?.code ?? projectId} />
      ) : activeTab === 'config' ? (
        <ProjectGitHubConfig
          projectId={project?.code ?? projectId}
          wizard
          onDirtyChange={setConfigDirty}
          onConfigUpdated={() => void loadDiagnostics(undefined, true)}
        />
      ) : activeTab === 'eventos' ? (
        <ProjectGitHubEvents projectId={project?.code ?? projectId} />
      ) : (
        <>
          {state.kind === 'loading' && (
        <p role="status" className="rounded-lg bg-indigo-50 p-4 text-sm text-indigo-950">
          Consultando diagnóstico seguro de GitHub App…
        </p>
      )}

      {state.kind === 'denied' && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-900">
          <p className="font-semibold">Acceso denegado</p>
          <p className="mt-1">{state.message}</p>
        </div>
      )}

      {state.kind === 'error' && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-900">
          <p className="font-semibold">Error al cargar diagnóstico GitHub</p>
          <p className="mt-1">{state.message}</p>
        </div>
      )}

      {state.kind === 'ready' && (() => {
        const { data } = state;
        const activeMeta = GITHUB_STATE_META[data.state];
        const headline = getGitHubCardHeadline(data);
        const checklist = getGitHubCredentialChecklist(data);

        return (
          <div className="space-y-5">
            {!data.canConfigure && (
              <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-800">
                <Lock className="size-4 shrink-0 text-slate-600 mt-0.5" />
                <div>
                  <p className="font-semibold">Vista de solo lectura</p>
                  <p className="mt-0.5 text-slate-600">
                    Tu rol actual permite inspeccionar el diagnóstico sin exponer secretos; solo Administrador u Owner del proyecto pueden gestionar vinculaciones e instalaciones.
                  </p>
                </div>
              </div>
            )}

            <section className={`rounded-xl border p-5 shadow-sm space-y-3 ${activeMeta.panelClass}`} aria-label="Estado actual de GitHub App">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${activeMeta.badgeClass}`}>
                      {activeMeta.label}
                    </span>
                    <span className="rounded-full border border-gray-300 bg-white px-2.5 py-0.5 text-xs font-medium text-gray-800">
                      Sin fallback silencioso
                    </span>
                  </div>
                  <h2 className="text-base font-bold text-gray-950">{headline.title}</h2>
                  <p className="text-sm text-gray-800">{data.summary}</p>
                </div>
                {data.app.installUrl && data.canConfigure && (
                  <a
                    href={data.app.installUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    Instalar GitHub App <ExternalLink aria-hidden="true" className="size-3.5" />
                  </a>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 sm:grid-cols-3 lg:grid-cols-6" aria-label="Estados posibles de conexión GitHub">
                {GITHUB_STATES_ORDER.map(candidate => {
                  const candidateMeta = GITHUB_STATE_META[candidate];
                  const isCurrent = data.state === candidate;
                  return (
                    <div
                      key={candidate}
                      aria-current={isCurrent ? 'true' : undefined}
                      className={`rounded-lg border px-2.5 py-2 text-xs ${
                        isCurrent
                          ? `${candidateMeta.badgeClass} ring-2 ring-indigo-600/40 font-bold`
                          : 'border-gray-200 bg-white/80 text-gray-500'
                      }`}
                    >
                      <span className="block truncate">{candidateMeta.label}</span>
                      <span className="block font-mono text-[10px] opacity-80">{candidate}</span>
                    </div>
                  );
                })}
              </div>
            </section>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm space-y-3">
                <div className="flex items-center gap-2 border-b border-gray-100 pb-2">
                  <KeyRound className="size-4 text-indigo-700" />
                  <h2 className="text-sm font-bold text-gray-950">Credenciales y protección de secretos</h2>
                </div>
                <ul className="space-y-2">
                  {checklist.map(item => (
                    <li key={item.id} className="flex items-start justify-between gap-3 rounded-lg border border-gray-100 bg-gray-50 px-3 py-2 text-xs">
                      <div className="flex items-start gap-2">
                        {item.configured ? (
                          <CheckCircle2 className="size-4 shrink-0 text-emerald-600 mt-0.5" />
                        ) : (
                          <XCircle className="size-4 shrink-0 text-amber-600 mt-0.5" />
                        )}
                        <div>
                          <p className="font-mono font-semibold text-gray-900">{item.label}</p>
                          <p className="text-gray-600">{item.detail}</p>
                        </div>
                      </div>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        item.configured ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'
                      }`}>
                        {item.configured ? 'OK' : 'Pendiente'}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-[11px] text-gray-500">
                  Las claves privadas (.pem), tokens JWT y secretos HMAC nunca se devuelven por API ni se exponen al navegador.
                </p>
              </section>

              <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm space-y-3">
                <div className="flex items-center gap-2 border-b border-gray-100 pb-2">
                  <ShieldCheck className="size-4 text-indigo-700" />
                  <h2 className="text-sm font-bold text-gray-950">Permisos mínimos y capacidades operativas</h2>
                </div>
                <ul className="space-y-2">
                  {GITHUB_REQUIRED_PERMISSION_ITEMS.map(perm => {
                    const missingInRead = data.installations.some(i => i.missingPermissions.includes(perm.key));
                    const tokenWriteGranted = data.repository.capabilities?.writeGranted === true;
                    const writePending = perm.level === 'write' && !tokenWriteGranted;
                    return (
                      <li key={`${perm.key}-${perm.level}`} className="flex items-center justify-between gap-2 rounded-lg border border-gray-100 bg-gray-50 px-3 py-2 text-xs">
                        <div>
                          <p className="font-mono font-semibold text-gray-900">{perm.key}: {perm.level}</p>
                          <p className="text-gray-600">{perm.scopeGroup} · {perm.label}</p>
                        </div>
                        {missingInRead ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-semibold text-orange-900">
                            <ShieldAlert className="size-3" /> Faltante
                          </span>
                        ) : writePending ? (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                            Permiso efectivo pendiente de verificar
                          </span>
                        ) : (
                          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                            {perm.level === 'read' ? 'Lectura mínima' : 'Concedido al token'}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <div className="border-t border-gray-100 pt-2 space-y-1.5" aria-label="Capacidades operativas GitHub">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Matriz de capacidades</p>
                  <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {GITHUB_CAPABILITY_LABELS.map(item => {
                      const cap = data.capabilities[item.key];
                      return (
                        <li key={item.key} className="rounded-lg border border-gray-100 bg-gray-50 px-2.5 py-1.5 text-[11px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-gray-900">{item.label}</span>
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              cap.enabled ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-200 text-slate-800'
                            }`}>
                              {cap.enabled ? 'Habilitada' : 'Pendiente'}
                            </span>
                          </div>
                          {!cap.enabled && cap.missingRequirements.length > 0 && (
                            <p className="mt-0.5 text-[10px] text-gray-600 truncate" title={cap.missingRequirements.join(', ')}>
                              Falta: {cap.missingRequirements.join(', ')}
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </section>
            </div>

            <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm space-y-4" data-testid="org-installations-section">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs">
                <div className="space-y-1">
                  <p className="font-bold text-slate-900">
                    Responsabilidad de Administrador GitHub / Organización (Owner / Admin)
                  </p>
                  <p className="text-[11px] text-slate-700 leading-relaxed">
                    Instala la GitHub App en GitHub, otorga permisos <code className="rounded bg-white px-1">Contents: Read & write</code>,{' '}
                    <code className="rounded bg-white px-1">Metadata: Read</code> y <code className="rounded bg-white px-1">Pull requests: Read</code>, habilita el webhook HTTPS con secreto HMAC y registra/revalida el Installation ID en la organización (DA-06).
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="font-bold text-indigo-950">
                    Responsabilidad de Jefe de Proyecto (PU-09)
                  </p>
                  <p className="text-[11px] text-indigo-900 leading-relaxed">
                    Explora el catálogo autorizado, define la estrategia de ramas y rutas ECS según MIMCP, guarda/confirma la revisión Git live, revalida ramas ante cambios en GitHub y ejecuta la activación formal DA-04.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-2">
                <div>
                  <h2 className="text-sm font-bold text-gray-950">Instalaciones organizacionales y repositorio</h2>
                  {installationsData && (
                    <p className="text-[11px] text-gray-600">{installationsData.summary}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {installationsData && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        installationsData.mode === 'live'
                          ? 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                          : 'bg-amber-50 text-amber-900 border border-amber-200'
                      }`}
                    >
                      Modo: {installationsData.mode.toUpperCase()}
                    </span>
                  )}
                  <span className="text-xs text-gray-500">Verificado: {formatTimestamp(data.checkedAt)}</span>
                </div>
              </div>

              {installationsError && (
                <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {installationsError}
                </p>
              )}

              {installationsData ? (
                installationsData.items.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-gray-200 bg-gray-50 p-4 text-xs text-gray-600">
                    No hay instalaciones de GitHub App registradas para la organización {installationsData.organization.code}.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {installationsData.items.map((inst) => {
                      const badge = getInstallationAccreditationBadge(inst);
                      return (
                        <div key={inst.id} className="rounded-lg border border-gray-200 bg-gray-50/70 p-3 text-xs space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-gray-950">
                              {inst.accountLogin} ({inst.accountType}) · ID #{inst.installationId}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badge.toneClass}`}>
                                {badge.label}
                              </span>
                              <span className="rounded-full border border-gray-200 bg-white px-2 py-0.5 text-[11px] text-gray-700">
                                {inst.status} ({inst.repositorySelection})
                              </span>
                            </div>
                          </div>
                          {inst.missingReadPermissions.length > 0 && (
                            <p className="text-[11px] text-orange-900">
                              Faltan permisos mínimos de lectura: {inst.missingReadPermissions.join(', ')}
                            </p>
                          )}
                          {inst.error && (
                            <p className="flex items-center gap-1.5 text-rose-700">
                              <AlertTriangle className="size-3.5 shrink-0" /> {inst.error}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )
              ) : data.installations.length === 0 ? (
                <p className="rounded-lg border border-dashed border-gray-200 bg-gray-50 p-4 text-xs text-gray-600">
                  No hay instalaciones de GitHub App registradas para la organización de este proyecto.
                </p>
              ) : (
                <div className="space-y-2">
                  {data.installations.map(inst => (
                    <div key={inst.installationId} className="rounded-lg border border-gray-200 bg-gray-50/70 p-3 text-xs space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-gray-950">
                          {inst.accountLogin} ({inst.accountType}) · ID #{inst.installationId}
                        </span>
                        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          inst.missingPermissions.length > 0
                            ? 'bg-orange-100 text-orange-950'
                            : inst.reachable
                              ? 'bg-emerald-100 text-emerald-950'
                              : 'bg-rose-100 text-rose-950'
                        }`}>
                          {inst.missingPermissions.length > 0
                            ? `Faltan permisos: ${inst.missingPermissions.join(', ')}`
                            : inst.reachable
                              ? `Activa (${inst.repositorySelection})`
                              : 'No alcanzable'}
                        </span>
                      </div>
                      {inst.error && (
                        <p className="flex items-center gap-1.5 text-rose-700">
                          <AlertTriangle className="size-3.5 shrink-0" /> {inst.error}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {installationsData && (
                installationsData.canRegister ? (
                  <form
                    onSubmit={(e) => { void handleRegisterInstallation(e); }}
                    className="rounded-lg border border-indigo-100 bg-indigo-50/40 p-3.5 space-y-3"
                    data-testid="register-installation-form"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-xs font-bold text-gray-950">
                            Registrar o sincronizar instalación organizacional ({installationsData.organization.code})
                          </p>
                          <span className="rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-800">
                            Admin / Owner de organización
                          </span>
                        </div>
                        <p className="text-[11px] text-gray-600">
                          Valida titularidad, estado no suspendido y permisos contra GitHub App antes de asociar por DA-06.
                        </p>
                      </div>
                      {!installationsData.realInstallationAccreditationPossible && (
                        <span className="rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-950">
                          Modo MOCK: no acredita instalación real
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div>
                        <label htmlFor="github-installation-id" className="block text-[11px] font-semibold text-gray-700 mb-1">
                          ID de instalación GitHub App
                        </label>
                        <input
                          id="github-installation-id"
                          type="number"
                          min={1}
                          required
                          value={installIdInput}
                          onChange={(e) => setInstallIdInput(e.target.value)}
                          placeholder="Ej. 12345678"
                          className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
                        />
                      </div>
                      <div>
                        <label htmlFor="github-expected-login" className="block text-[11px] font-semibold text-gray-700 mb-1">
                          Cuenta esperada (opcional)
                        </label>
                        <input
                          id="github-expected-login"
                          type="text"
                          value={expectedLoginInput}
                          onChange={(e) => setExpectedLoginInput(e.target.value)}
                          placeholder="Ej. exodo-org"
                          className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
                        />
                      </div>
                      <div className="flex items-end">
                        <button
                          type="submit"
                          disabled={registeringInstall}
                          className="w-full rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                        >
                          {registeringInstall ? 'Validando en GitHub…' : 'Validar y registrar instalación'}
                        </button>
                      </div>
                    </div>

                    {registerFeedback && (
                      <p
                        role={registerFeedback.kind === 'error' ? 'alert' : 'status'}
                        className={`rounded-lg border px-3 py-2 text-xs ${
                          registerFeedback.kind === 'success'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                            : 'border-rose-200 bg-rose-50 text-rose-900'
                        }`}
                      >
                        {registerFeedback.text}
                      </p>
                    )}
                  </form>
                ) : (
                  <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                    Solo los administradores u owners activos de la organización ({installationsData.organization.code}) pueden registrar o sincronizar instalaciones de GitHub App.
                  </p>
                )
              )}

              <div className="rounded-lg border border-gray-100 bg-gray-50 px-3 py-2 text-xs text-gray-700">
                <strong>Repositorio vinculado:</strong>{' '}
                {data.repository.linked && data.repository.repoFullName
                  ? `${data.repository.repoFullName} (${data.repository.defaultBranch ?? 'main'} · ${data.repository.validationStatus ?? 'PENDIENTE'})`
                  : 'Ninguno. Puedes configurar y vincular un repositorio desde «Configurar y vincular Git»; los webhooks y la activación del proyecto permanecen reservados para H02-C.3.'}
                {data.repository.capabilities && (
                  <p className="mt-1">{BRANCH_WRITE_LABEL[data.repository.capabilities.writeStatus]}</p>
                )}
                {data.repository.validationErrorMessage && (
                  <p className="mt-1 text-rose-700">{data.repository.validationErrorMessage}</p>
                )}
              </div>

              {data.remediationSteps.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 space-y-1">
                  <p className="text-xs font-bold text-amber-950">Acciones recomendadas</p>
                  <ul className="list-disc pl-5 text-xs text-amber-900 space-y-0.5">
                    {data.remediationSteps.map(step => (
                      <li key={step}>{step}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm space-y-3">
              <button
                type="button"
                onClick={() => setShowGuide(prev => !prev)}
                className="flex w-full items-center justify-between text-left"
              >
                <span className="flex items-center gap-2 text-sm font-bold text-gray-950">
                  <BookOpen className="size-4 text-indigo-700" />
                  Guía rápida: crear e instalar una GitHub App con permisos mínimos
                </span>
                {showGuide ? <ChevronUp className="size-4 text-gray-500" /> : <ChevronDown className="size-4 text-gray-500" />}
              </button>

              {showGuide && (
                <div className="space-y-4 border-t border-gray-100 pt-3">
                  <ol className="space-y-2.5 text-xs">
                    {GITHUB_MINIMAL_SETUP_GUIDE.map(item => (
                      <li key={item.step} className="rounded-lg border border-gray-100 bg-gray-50 p-3">
                        <p className="font-bold text-gray-900">
                          {item.step}. {item.title}
                        </p>
                        <p className="mt-1 text-gray-700">{item.detail}</p>
                      </li>
                    ))}
                  </ol>
                  <div className="overflow-x-auto rounded-lg border border-gray-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-gray-100 text-gray-700">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Variable (.env backend)</th>
                          <th className="px-3 py-2 font-semibold">Propósito</th>
                          <th className="px-3 py-2 font-semibold">Valor de referencia</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 bg-white">
                        {GITHUB_ENV_PLACEHOLDERS.map(row => (
                          <tr key={row.variable}>
                            <td className="px-3 py-2 font-mono font-semibold text-indigo-900">{row.variable}</td>
                            <td className="px-3 py-2 text-gray-700">{row.purpose}</td>
                            <td className="px-3 py-2 font-mono text-gray-600">{row.example}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="text-[11px] text-gray-500">
                    Referencia completa en el repositorio: <code className="font-mono">docs/guias/GUIA_GITHUB_APP_MINIMA.md</code> y <code className="font-mono">backend/.env.example</code>.
                  </p>
                </div>
              )}
            </section>
          </div>
        );
      })()}
        </>
      )}
    </div>
  );
}
