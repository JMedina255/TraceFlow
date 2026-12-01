import { useContext, useEffect, useId, useMemo, useState } from 'react';
import {
  AlertCircle, AlertTriangle, ArrowLeft, CheckCircle2, Eye, FileCheck2, FolderKanban, Layers, Search,
} from 'lucide-react';
import { Link, useBlocker } from 'react-router-dom';
import { confirmPendingEditExit, PendingEditContext } from '../../components/layout/PendingEditContext';
import { projectsApi, TraceFlowApiError } from '../../services/api/apiClient';
import type {
  DeliverableDirectoryItem,
  DeliverableRaciSlot,
  DeliverablesDirectoryData,
} from '../../types/deliverablesDirectory';
import {
  DEFAULT_DELIVERABLE_FILTERS,
  OFFICIAL_STATUS_LABELS,
  ORIGIN_LABELS,
  REQUIREMENT_LABELS,
  ecsTypeLabel,
  filterDeliverables,
} from './deliverablesDirectory';
import type { DeliverableFilterState } from './deliverablesDirectory';
import {
  hasDeliverablesDraftChanges,
  hydrateDeliverablesFromRevision,
  serializeDeliverablesDraftPayload,
} from './deliverablesEditor';
import type { DeliverableWorkingDraft } from './deliverablesEditor';
import { ProjectDeliverablesConfigurator } from './ProjectDeliverablesConfigurator';
import { ProjectWizardSteps } from './ProjectWizardSteps';

type LoadState =
  | { kind: 'loading' | 'denied' | 'error' }
  | { kind: 'ready'; data: DeliverablesDirectoryData };

const dateFormat = new Intl.DateTimeFormat('es-PE', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

function fmtDate(iso?: string | null): string {
  if (!iso) return '—';
  const ts = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(ts) ? dateFormat.format(ts) : iso;
}

function slotListLabel(slots: DeliverableRaciSlot[]): string {
  if (slots.length === 0) return '—';
  return slots
    .map(slot => {
      const names = slot.assignees.map(a => a.name).join(', ');
      return names ? `${names} (${slot.roleName})` : `${slot.roleName} · sin asignar`;
    })
    .join('; ');
}

export function ProjectDeliverablesDirectory({ projectId, wizard = false, onDirtyChange, onDeliverablesUpdated }: {
  projectId: string;
  wizard?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onDeliverablesUpdated?: () => void;
}) {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState<'catalog' | 'configure'>('catalog');
  const [actionNotice, setActionNotice] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    projectsApi.getDeliverablesDirectory(projectId, signal).then(({ data }) => {
      if (signal.aborted) return;
      if (data.project.id !== projectId && data.project.code.toLowerCase() !== projectId.toLowerCase()) {
        throw new Error('Respuesta de otro proyecto');
      }
      setState({ kind: 'ready', data });
    }).catch(issue => {
      if (signal.aborted) return;
      const denied = issue instanceof TraceFlowApiError && [401, 403].includes(issue.statusCode);
      setState({ kind: denied ? 'denied' : 'error' });
    });
    return () => controller.abort();
  }, [projectId, attempt]);

  const project = state.kind === 'ready' ? state.data.project : null;

  return (
    <div className={wizard ? 'mx-auto max-w-6xl space-y-5' : 'space-y-4'}>
      {wizard && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link to={`/projects/${encodeURIComponent(project?.id ?? projectId)}`}
              className="inline-flex items-center gap-2 text-sm font-medium text-gray-600 hover:text-indigo-800">
              <ArrowLeft aria-hidden="true" className="size-4" /> Volver a la ficha
            </Link>
            <div className="flex flex-wrap gap-2">
              <Link to={`/projects/${encodeURIComponent(project?.code ?? projectId)}/setup?paso=2`}
                className="rounded-lg border border-indigo-200 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50">
                Paso 2 · Equipo y roles
              </Link>
              <Link to={`/projects/${encodeURIComponent(project?.code ?? projectId)}/setup`}
                className="rounded-lg border border-indigo-200 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50">
                Paso 3 · Metodología y WBS
              </Link>
              <Link to={`/projects/${encodeURIComponent(project?.code ?? projectId)}/setup?paso=github`}
                className="rounded-lg border border-indigo-200 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50">
                GitHub App · Diagnóstico
              </Link>
            </div>
          </div>
          <header className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-200 pb-4">
            <div className="flex items-start gap-3">
              <div className="grid size-11 shrink-0 place-items-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700">
                <FolderKanban aria-hidden="true" className="size-5" />
              </div>
              <div>
                <h1 className="text-2xl font-bold text-gray-950">Directorio de entregables</h1>
                {project && (
                  <p className="mt-1 text-sm text-gray-600">
                    <strong className="font-mono text-indigo-800">{project.code}</strong> · {project.name}
                  </p>
                )}
              </div>
            </div>
            <span className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-900">
              {state.kind === 'ready' && state.data.deliverablesConfig?.revalidation.required
                ? 'Revalidación requerida'
                : state.kind === 'ready' && state.data.deliverablesConfig?.draft
                  ? 'Borrador guardado'
                  : state.kind === 'ready' && state.data.deliverablesConfig?.confirmed
                    ? `Confirmado · v${state.data.deliverablesConfig.confirmed.version}`
                    : state.kind === 'ready' && state.data.canConfigure
                      ? 'Configuración de entregables'
                      : 'Solo lectura'}
            </span>
          </header>
          <ProjectWizardSteps current={4} completed={state.kind === 'ready' ? state.data.completedSteps : []} />
        </>
      )}

      {state.kind === 'loading' && (
        <p role="status" className="rounded-lg bg-indigo-50 p-4 text-sm text-indigo-950">
          Cargando directorio de entregables…
        </p>
      )}
      {state.kind === 'denied' && (
        <p role="alert" className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <AlertCircle aria-hidden="true" className="size-5 shrink-0" />
          Acceso denegado al directorio de entregables del proyecto.
        </p>
      )}
      {state.kind === 'error' && (
        <div role="alert" className="space-y-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <p>No se pudo cargar el directorio de entregables.</p>
          <button type="button"
            className="rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50"
            onClick={() => { setState({ kind: 'loading' }); setAttempt(v => v + 1); }}>
            Reintentar
          </button>
        </div>
      )}
      {state.kind === 'ready' && (
        <DirectoryBody
          key={state.data.deliverablesConfig?.draft
            ? `${state.data.project.id}:draft:${state.data.deliverablesConfig.draft.id}`
            : state.data.deliverablesConfig?.confirmed
              ? `${state.data.project.id}:confirmed:${state.data.deliverablesConfig.confirmed.id}:v${state.data.deliverablesConfig.confirmed.version}:${state.data.deliverablesConfig.revalidation.required ? 'stale' : 'ok'}`
              : `${state.data.project.id}:base`}
          data={state.data}
          tab={tab}
          onChangeTab={setTab}
          actionNotice={actionNotice}
          onNotice={setActionNotice}
          onDirtyChange={onDirtyChange}
          onDataChange={next => setState({ kind: 'ready', data: next })}
          onRefreshData={async () => {
            const { data } = await projectsApi.getDeliverablesDirectory(projectId);
            setState({ kind: 'ready', data });
            onDeliverablesUpdated?.();
          }}
        />
      )}
    </div>
  );
}

function DirectoryBody({
  data, tab, onChangeTab, actionNotice, onNotice, onDirtyChange, onDataChange, onRefreshData,
}: {
  data: DeliverablesDirectoryData;
  tab: 'catalog' | 'configure';
  onChangeTab: (next: 'catalog' | 'configure') => void;
  actionNotice: string;
  onNotice: (msg: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onDataChange: (next: DeliverablesDirectoryData) => void;
  onRefreshData: () => Promise<void>;
}) {
  const searchId = useId();
  const phaseId = useId();
  const originId = useId();
  const reqId = useId();
  const typeId = useId();
  const healthId = useId();

  const setTab = onChangeTab;
  const [filters, setFilters] = useState<DeliverableFilterState>(DEFAULT_DELIVERABLE_FILTERS);
  const [selectedKey, setSelectedKey] = useState<string | null>(() => data.items[0]?.key ?? null);
  const initialRevision = data.deliverablesConfig?.draft ?? data.deliverablesConfig?.confirmed ?? null;
  const baseline = useMemo(() => hydrateDeliverablesFromRevision(data, initialRevision), [data, initialRevision]);
  const [drafts, setDrafts] = useState<DeliverableWorkingDraft[]>(() => baseline);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const dirty = hasDeliverablesDraftChanges(drafts, baseline);

  const pendingEdit = useContext(PendingEditContext);
  const blocker = useBlocker(() => pendingEdit?.hasPending() ?? dirty);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (confirmPendingEditExit('Hay cambios temporales en la configuración de entregables y ECS. ¿Salir y descartarlos?')) {
      pendingEdit?.setPending(false);
      onDirtyChange?.(false);
      blocker.proceed();
    } else {
      blocker.reset();
    }
  }, [blocker, onDirtyChange, pendingEdit]);
  useEffect(() => {
    pendingEdit?.setPending(dirty);
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange, pendingEdit]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => () => {
    pendingEdit?.setPending(false);
    onDirtyChange?.(false);
  }, [onDirtyChange, pendingEdit]);

  function discardAll() {
    if (!dirty || !confirmPendingEditExit('¿Descartar los cambios temporales de entregables y ECS?')) return;
    setActionError('');
    onNotice('');
    setDrafts(baseline);
  }

  function updateDrafts(next: DeliverableWorkingDraft[]) {
    setActionError('');
    onNotice('');
    setDrafts(next);
  }

  async function handleSaveDraft() {
    if (busy) return;
    setBusy(true);
    setActionError('');
    onNotice('');
    try {
      const payload = serializeDeliverablesDraftPayload(data, drafts);
      const { data: receipt } = await projectsApi.saveDeliverablesDraft(data.project.id, payload);
      onDataChange({ ...data, deliverablesConfig: receipt.deliverablesConfig });
      onNotice('Borrador de entregables y ECS guardado.');
    } catch (issue) {
      setActionError(issue instanceof TraceFlowApiError ? issue.message : 'No fue posible guardar el borrador de entregables y ECS.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDeliverables(): Promise<boolean> {
    const draft = data.deliverablesConfig?.draft;
    if (!draft || busy) return false;
    setBusy(true);
    setActionError('');
    onNotice('');
    try {
      await projectsApi.confirmDeliverablesConfiguration(data.project.id, {
        snapshotId: data.deliverablesConfig?.snapshotId ?? data.sources.methodology.snapshotId ?? null,
        planningRevisionId: data.deliverablesConfig?.planningRevisionId ?? data.sources.planning.revisionId ?? null,
        teamRevisionId: data.deliverablesConfig?.teamRevisionId ?? data.sources.team.revisionId ?? null,
        draftRevision: draft.id,
      });
      await onRefreshData();
      onNotice('Configuración versionada de entregables y ECS confirmada.');
      return true;
    } catch (issue) {
      setActionError(issue instanceof TraceFlowApiError ? issue.message : 'No fue posible confirmar la configuración de entregables.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  const visibleItems = useMemo(() => filterDeliverables(data.items, filters), [data.items, filters]);
  const selectedItem = visibleItems.find(item => item.key === selectedKey) ?? visibleItems[0] ?? null;

  const ecsTypes = useMemo(() => [...new Set(data.items.map(i => i.ecsType))].sort(), [data.items]);
  const { sources, summary } = data;

  const kpis = [
    { label: 'Total visibles', value: summary.total, tone: 'bg-gray-50 border-gray-200 text-gray-900' },
    { label: 'Propuestas MIMCP', value: summary.proposals, tone: 'bg-indigo-50/70 border-indigo-200 text-indigo-950' },
    { label: 'Obligatorios', value: summary.mandatory, tone: 'bg-purple-50/70 border-purple-200 text-purple-950' },
    { label: 'Opcionales', value: summary.optional, tone: 'bg-slate-50 border-slate-200 text-slate-900' },
    { label: 'Registros oficiales', value: summary.official, tone: 'bg-emerald-50/70 border-emerald-200 text-emerald-950' },
    { label: 'Pendientes RACI', value: summary.pendingRaci, tone: summary.pendingRaci ? 'bg-amber-50 border-amber-200 text-amber-950' : 'bg-gray-50 border-gray-200 text-gray-700' },
    { label: 'Inconsistencias', value: summary.inconsistent, tone: summary.inconsistent ? 'bg-rose-50 border-rose-200 text-rose-950' : 'bg-emerald-50/70 border-emerald-200 text-emerald-900' },
  ];

  const sourceBadges = [
    {
      title: 'Metodología MIMCP',
      value: sources.methodology.status === 'CONFIRMED'
        ? `${sources.methodology.code} · v${sources.methodology.version}`
        : 'Sin metodología confirmada',
      ok: sources.methodology.status === 'CONFIRMED',
    },
    {
      title: 'Planificación',
      value: sources.planning.status === 'CONFIRMED'
        ? `Confirmada · v${sources.planning.version} (${sources.planning.activityCount} act.)`
        : sources.planning.status === 'DRAFT_ONLY'
          ? `Borrador sin confirmar (${sources.planning.activityCount} act.)`
          : sources.planning.status === 'PROPOSED_ONLY'
            ? `Propuesta base del snapshot (${sources.planning.activityCount} act.)`
            : 'Sin planificación confirmada',
      ok: sources.planning.status === 'CONFIRMED',
    },
    {
      title: 'Equipo y RACI',
      value: sources.team.status === 'CONFIRMED'
        ? sources.team.revalidationRequired
          ? `Confirmado · v${sources.team.version} (requiere revalidación)`
          : `Confirmado · v${sources.team.version}`
        : sources.team.status === 'DRAFT_ONLY'
          ? 'Borrador sin confirmar'
          : sources.team.status === 'LEGACY_ROLES'
            ? 'Roles directos heredados'
            : 'Sin equipo confirmado',
      ok: sources.team.status === 'CONFIRMED' && !sources.team.revalidationRequired,
    },
    {
      title: 'Registros oficiales',
      value: `${sources.officialRecordsCount} registrados en BD (solo lectura)`,
      ok: sources.officialRecordsCount > 0,
    },
  ];

  return (
    <section aria-label="Directorio de entregables" className="space-y-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-3">
        <div>
          <h2 className="text-base font-bold text-gray-950">Catálogo consolidado de entregables</h2>
          <p className="mt-0.5 text-xs text-gray-600">
            Consolida snapshot MIMCP, planificación, matriz RACI, registros oficiales y versiones de trazabilidad ECS. No crea registros oficiales, líneas base ni activa el proyecto.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data.deliverablesConfig?.revalidation.required && (
            <span className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-900">
              Referencias desactualizadas · Revalidación requerida
            </span>
          )}
          {dirty && (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-950">
              Cambios pendientes sin guardar
            </span>
          )}
          {!dirty && data.deliverablesConfig?.draft && (
            <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-900">
              Borrador guardado
            </span>
          )}
          {data.deliverablesConfig?.confirmed && !data.deliverablesConfig.revalidation.required && (
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-900">
              <CheckCircle2 aria-hidden="true" className="mr-1 inline size-3.5" />
              Confirmado · v{data.deliverablesConfig.confirmed.version}
            </span>
          )}
          {!data.deliverablesConfig?.confirmed && !data.deliverablesConfig?.draft && !dirty && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-900">
              <Eye aria-hidden="true" className="size-3.5" /> Consulta sin escrituras
            </span>
          )}
        </div>
      </div>

      {data.canConfigure && (
        <nav aria-label="Modos del directorio de entregables" className="flex flex-wrap gap-1 rounded-lg bg-gray-50 p-1">
          <button type="button" aria-pressed={tab === 'catalog'} onClick={() => setTab('catalog')}
            className={`rounded-md px-3 py-2 text-xs font-semibold ${tab === 'catalog' ? 'bg-indigo-100 text-indigo-950' : 'text-gray-700 hover:bg-gray-100'}`}>
            Catálogo y detalle <span className="ml-1 tabular-nums">{data.items.length}</span>
          </button>
          <button type="button" aria-pressed={tab === 'configure'} onClick={() => setTab('configure')}
            className={`rounded-md px-3 py-2 text-xs font-semibold ${tab === 'configure' ? 'bg-indigo-100 text-indigo-950' : 'text-gray-700 hover:bg-gray-100'}`}>
            Configurar entregables y ECS <span className="ml-1 tabular-nums">{drafts.length}</span>
          </button>
        </nav>
      )}

      {/* Estado de las fuentes integradas */}
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {sourceBadges.map(badge => (
          <div key={badge.title} className={`rounded-lg border p-3 text-xs ${badge.ok ? 'border-emerald-200 bg-emerald-50/50' : 'border-amber-200 bg-amber-50/60'}`}>
            <div className="flex items-center justify-between gap-2 font-semibold text-gray-800">
              <span>{badge.title}</span>
              {badge.ok
                ? <CheckCircle2 aria-hidden="true" className="size-4 text-emerald-600" />
                : <AlertTriangle aria-hidden="true" className="size-4 text-amber-600" />}
            </div>
            <p className="mt-1 font-medium text-gray-700">{badge.value}</p>
          </div>
        ))}
      </div>

      {/* Alertas globales / referencias pendientes */}
      {data.globalIssues.length > 0 && (
        <div role="status" aria-label="Avisos de trazabilidad" className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-950">
          {data.globalIssues.map(issue => (
            <p key={issue.code} className="flex items-start gap-2">
              <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-700" />
              <span>{issue.message}</span>
            </p>
          ))}
        </div>
      )}

      {tab === 'configure' && data.canConfigure ? (
        <ProjectDeliverablesConfigurator
          data={data}
          drafts={drafts}
          dirty={dirty}
          busy={busy}
          actionError={actionError}
          actionNotice={actionNotice}
          onChangeDrafts={updateDrafts}
          onSaveDraft={handleSaveDraft}
          onConfirmDeliverables={handleConfirmDeliverables}
          onDiscard={discardAll}
        />
      ) : <>

      {/* Indicadores KPI */}
      <dl aria-label="Indicadores de entregables" className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {kpis.map(kpi => (
          <div key={kpi.label} className={`rounded-lg border p-2.5 ${kpi.tone}`}>
            <dt className="text-[11px] font-medium opacity-80">{kpi.label}</dt>
            <dd className="mt-0.5 text-lg font-bold tabular-nums">{kpi.value}</dd>
          </div>
        ))}
      </dl>

      {/* Búsqueda y filtros */}
      <div className="grid gap-2.5 rounded-lg border border-gray-200 bg-gray-50/70 p-3 sm:grid-cols-2 lg:grid-cols-6">
        <label htmlFor={searchId} className="block text-xs font-semibold text-gray-700 lg:col-span-2">
          Buscar
          <span className="mt-1 flex min-h-9 items-center gap-2 rounded-md border border-gray-300 bg-white px-2.5 focus-within:ring-2 focus-within:ring-indigo-500">
            <Search aria-hidden="true" className="size-3.5 text-gray-500" />
            <input id={searchId} type="search" value={filters.search}
              onChange={e => setFilters(f => ({ ...f, search: e.target.value }))}
              placeholder="Código, nombre, hito, ruta o responsable"
              className="min-w-0 flex-1 bg-transparent text-xs font-normal outline-none" />
          </span>
        </label>

        <label htmlFor={phaseId} className="block text-xs font-semibold text-gray-700">
          Fase
          <select id={phaseId} value={filters.phaseCode}
            onChange={e => setFilters(f => ({ ...f, phaseCode: e.target.value }))}
            className="mt-1 block min-h-9 w-full rounded-md border border-gray-300 bg-white px-2 text-xs font-normal">
            <option value="">Todas las fases</option>
            {data.phases.map(phase => (
              <option key={phase.code} value={phase.code}>{phase.name}</option>
            ))}
          </select>
        </label>

        <label htmlFor={originId} className="block text-xs font-semibold text-gray-700">
          Origen
          <select id={originId} value={filters.origin}
            onChange={e => setFilters(f => ({ ...f, origin: e.target.value as DeliverableFilterState['origin'] }))}
            className="mt-1 block min-h-9 w-full rounded-md border border-gray-300 bg-white px-2 text-xs font-normal">
            <option value="ALL">Todos</option>
            <option value="SNAPSHOT_PROPOSAL">Propuesta MIMCP</option>
            <option value="OFFICIAL_MATCHED">Propuesta + Oficial</option>
            <option value="OFFICIAL_ONLY">Solo oficial (BD)</option>
            <option value="CUSTOM">Propuesta manual</option>
          </select>
        </label>

        <label htmlFor={reqId} className="block text-xs font-semibold text-gray-700">
          Obligatoriedad
          <select id={reqId} value={filters.requirement}
            onChange={e => setFilters(f => ({ ...f, requirement: e.target.value as DeliverableFilterState['requirement'] }))}
            className="mt-1 block min-h-9 w-full rounded-md border border-gray-300 bg-white px-2 text-xs font-normal">
            <option value="ALL">Todas</option>
            <option value="MANDATORY">Obligatorios</option>
            <option value="OPTIONAL">Opcionales</option>
            <option value="OFFICIAL_ONLY">Oficiales sin plantilla</option>
          </select>
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label htmlFor={typeId} className="block text-xs font-semibold text-gray-700">
            Tipo
            <select id={typeId} value={filters.ecsType}
              onChange={e => setFilters(f => ({ ...f, ecsType: e.target.value }))}
              className="mt-1 block min-h-9 w-full rounded-md border border-gray-300 bg-white px-1.5 text-xs font-normal">
              <option value="">Todos</option>
              {ecsTypes.map(type => <option key={type} value={type}>{ecsTypeLabel(type)}</option>)}
            </select>
          </label>
          <label htmlFor={healthId} className="block text-xs font-semibold text-gray-700">
            Estado
            <select id={healthId} value={filters.health}
              onChange={e => setFilters(f => ({ ...f, health: e.target.value as DeliverableFilterState['health'] }))}
              className="mt-1 block min-h-9 w-full rounded-md border border-gray-300 bg-white px-1.5 text-xs font-normal">
              <option value="ALL">Todos</option>
              <option value="INCONSISTENT">Inconsistentes</option>
              <option value="PENDING">Pendientes</option>
              <option value="COMPLETE">Completos</option>
            </select>
          </label>
        </div>
      </div>

      {/* Tabla principal + panel de detalle */}
      {visibleItems.length === 0 ? (
        <div role="status" className="rounded-lg border border-dashed border-gray-200 bg-gray-50 p-6 text-center text-sm text-gray-700">
          <FileCheck2 aria-hidden="true" className="mx-auto mb-2 size-8 text-gray-300" />
          <p className="font-semibold">
            {data.items.length === 0
              ? 'No hay entregables registrados ni metodología confirmada en este proyecto.'
              : 'Ningún entregable coincide con los filtros seleccionados.'}
          </p>
          {data.items.length > 0 && (
            <button type="button" onClick={() => setFilters(DEFAULT_DELIVERABLE_FILTERS)}
              className="mt-2 rounded-md border border-indigo-200 bg-white px-3 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-50">
              Restablecer filtros
            </button>
          )}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
          <div className="overflow-x-auto rounded-lg border border-gray-200">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-indigo-50 text-indigo-950">
                <tr>
                  <th scope="col" className="p-2">Entregable</th>
                  <th scope="col" className="p-2">Tipo / Clasificación</th>
                  <th scope="col" className="p-2">Fase / Fechas</th>
                  <th scope="col" className="p-2">Hitos / Act.</th>
                  <th scope="col" className="p-2">RACI</th>
                  <th scope="col" className="p-2 text-right">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {visibleItems.map(item => {
                  const selected = selectedItem?.key === item.key;
                  const aSummary = item.raci.accountable.flatMap(s => s.assignees.map(a => a.name));
                  const rSummary = item.raci.responsible.flatMap(s => s.assignees.map(a => a.name));
                  return (
                    <tr key={item.key} className={selected ? 'bg-indigo-50/70' : 'hover:bg-gray-50'}>
                      <td className="p-2 align-top">
                        <div className="font-mono text-[11px] font-bold text-indigo-800">{item.code}</div>
                        <div className="font-semibold text-gray-900">{item.name}</div>
                        {item.inconsistencies.length > 0 && (
                          <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-900">
                            {item.inconsistencies.length} inconsistencia{item.inconsistencies.length > 1 ? 's' : ''}
                          </span>
                        )}
                      </td>
                      <td className="space-y-1 p-2 align-top">
                        <div className="font-medium text-gray-800">{ecsTypeLabel(item.ecsType)}</div>
                        <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${item.isMandatory
                          ? 'bg-purple-100 text-purple-900'
                          : item.origin === 'OFFICIAL_ONLY' ? 'bg-slate-200 text-slate-900' : 'bg-gray-100 text-gray-700'}`}>
                          {REQUIREMENT_LABELS[item.requirement]}
                        </span>
                        <span className={`ml-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${item.officialRecord
                          ? 'bg-emerald-100 text-emerald-900' : 'bg-indigo-100 text-indigo-900'}`}>
                          {ORIGIN_LABELS[item.origin]}
                        </span>
                        {item.confirmedTraceability?.ecsCode && (
                          <span className={`ml-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${item.confirmedTraceability.stale
                            ? 'bg-rose-100 text-rose-900' : 'bg-emerald-100 text-emerald-900'}`}>
                            {item.confirmedTraceability.stale ? 'Ref. desactualizada' : `ECS v${item.confirmedTraceability.version}: ${item.confirmedTraceability.ecsCode}`}
                          </span>
                        )}
                      </td>
                      <td className="p-2 align-top text-gray-700">
                        <div className="font-medium text-gray-900">{item.phase.name || 'Sin fase'}</div>
                        <div className="text-[11px] text-gray-600">Estimada: {fmtDate(item.dueDate)}</div>
                        {item.activityRange && (
                          <div className="text-[11px] text-gray-500">
                            Act.: {fmtDate(item.activityRange.startDate)} – {fmtDate(item.activityRange.endDate)}
                          </div>
                        )}
                      </td>
                      <td className="p-2 align-top text-gray-700">
                        <div>{item.activities.length} act.</div>
                        {item.milestones.length > 0 ? (
                          <div className="mt-0.5 space-y-0.5">
                            {item.milestones.map(ms => (
                              <span key={ms.code} className={`block text-[11px] ${ms.isFormalGate ? 'font-semibold text-indigo-900' : 'text-gray-600'}`}>
                                {ms.code}{ms.isFormalGate ? ' · Compuerta' : ''}
                              </span>
                            ))}
                          </div>
                        ) : <span className="text-[11px] text-gray-400">Sin hitos</span>}
                      </td>
                      <td className="p-2 align-top text-[11px] text-gray-700">
                        <div><strong>A:</strong> {aSummary.length ? aSummary.join(', ') : item.raci.accountable.map(s => s.roleName).join(', ') || 'Pendiente'}</div>
                        <div><strong>R:</strong> {rSummary.length ? rSummary.join(', ') : item.raci.responsible.map(s => s.roleName).join(', ') || 'Pendiente'}</div>
                      </td>
                      <td className="p-2 text-right align-top">
                        <button type="button" onClick={() => setSelectedKey(item.key)} aria-pressed={selected}
                          className={`whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-semibold ${selected
                            ? 'bg-indigo-600 text-white' : 'border border-indigo-200 bg-white text-indigo-800 hover:bg-indigo-50'}`}>
                          {selected ? 'En vista' : 'Ver detalle'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {selectedItem && <DeliverableDetailPanel item={selectedItem} />}
        </div>
      )}
      </>}
    </section>
  );
}

function DeliverableDetailPanel({ item }: { item: DeliverableDirectoryItem }) {
  return (
    <aside aria-label="Detalle del entregable" className="space-y-3 rounded-lg border border-indigo-200 bg-indigo-50/30 p-4 text-xs">
      <div className="border-b border-indigo-100 pb-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono font-bold text-indigo-800">{item.code}</span>
          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-900">
            {ORIGIN_LABELS[item.origin]}
          </span>
        </div>
        <h3 className="mt-1 text-sm font-bold text-gray-950">{item.name}</h3>
        {item.description && <p className="mt-1 text-gray-700">{item.description}</p>}
      </div>

      <dl className="grid grid-cols-2 gap-2 rounded-md border border-gray-200 bg-white p-2.5">
        <div>
          <dt className="text-[11px] text-gray-500">Obligatoriedad</dt>
          <dd className="font-semibold text-gray-900">{REQUIREMENT_LABELS[item.requirement]}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-gray-500">Tipo esperado</dt>
          <dd className="font-semibold text-gray-900">{ecsTypeLabel(item.ecsType)}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-gray-500">Fase</dt>
          <dd className="font-medium text-gray-800">{item.phase.name || 'Sin fase'}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-gray-500">Fecha estimada / oficial</dt>
          <dd className="font-medium text-gray-800">
            {fmtDate(item.dueDate)}{item.officialTargetDate ? ` · BD: ${fmtDate(item.officialTargetDate)}` : ''}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-[11px] text-gray-500">Ruta sugerida</dt>
          <dd className="font-mono text-[11px] text-gray-800">{item.suggestedPath || 'Sin ruta sugerida'}</dd>
        </div>
      </dl>

      {item.officialRecord && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50/70 p-2.5">
          <p className="font-semibold text-emerald-950">Registro oficial en BD</p>
          <p className="mt-0.5 text-emerald-900">
            Estado: <strong>{OFFICIAL_STATUS_LABELS[item.officialRecord.status] ?? item.officialRecord.status}</strong>
            {' · '}Tipo BD: {ecsTypeLabel(item.officialRecord.expectedType)}
            {item.officialRecord.responsibleUserName ? ` · Responsable: ${item.officialRecord.responsibleUserName}` : ''}
          </p>
        </div>
      )}

      {item.confirmedTraceability && (
        <div className={`rounded-md border p-2.5 ${item.confirmedTraceability.stale
          ? 'border-rose-200 bg-rose-50/70 text-rose-950' : 'border-emerald-200 bg-emerald-50/70 text-emerald-950'}`}>
          <p className="font-semibold">
            Trazabilidad confirmada · Versión {item.confirmedTraceability.version}
            {item.confirmedTraceability.stale ? ' (Desactualizada · requiere revalidación)' : ''}
          </p>
          <p className="mt-0.5">
            {item.confirmedTraceability.ecsCode
              ? `ECS vinculado (${item.confirmedTraceability.ecsMode === 'OFFICIAL' ? 'oficial' : 'candidato'}): ${item.confirmedTraceability.ecsCode} · ${item.confirmedTraceability.ecsPath ?? ''}`
              : 'Sin ECS vinculado en la confirmación vigente.'}
          </p>
        </div>
      )}

      <div className="space-y-1 rounded-md border border-gray-200 bg-white p-2.5">
        <p className="flex items-center gap-1.5 font-semibold text-gray-900">
          <Layers aria-hidden="true" className="size-3.5 text-indigo-700" />
          Actividades vinculadas ({item.activities.length})
        </p>
        {item.activities.length === 0 ? (
          <p className="text-gray-500">Sin actividades vinculadas.</p>
        ) : (
          <ul className="space-y-1">
            {item.activities.map(act => (
              <li key={act.code} className="flex flex-wrap justify-between gap-1 text-[11px] text-gray-700">
                <span><strong className="font-mono">{act.code}</strong> · {act.name}</span>
                <span className="text-gray-500">{fmtDate(act.startDate)} – {fmtDate(act.endDate)} ({act.durationDays} d)</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-1 rounded-md border border-gray-200 bg-white p-2.5">
        <p className="font-semibold text-gray-900">Hitos y compuertas ({item.milestones.length})</p>
        {item.milestones.length === 0 ? (
          <p className="text-gray-500">Sin hitos vinculados.</p>
        ) : (
          <ul className="space-y-1">
            {item.milestones.map(ms => (
              <li key={ms.code} className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                <span><strong className="font-mono">{ms.code}</strong> · {ms.name}</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${ms.isFormalGate ? 'bg-indigo-100 text-indigo-900' : 'bg-gray-100 text-gray-700'}`}>
                  {ms.isFormalGate ? 'Compuerta formal' : 'Hito'} · {fmtDate(ms.targetDate)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-1 rounded-md border border-gray-200 bg-white p-2.5">
        <p className="font-semibold text-gray-900">Matriz RACI</p>
        <p><strong>A · Responsable final:</strong> {slotListLabel(item.raci.accountable)}</p>
        <p><strong>R · Ejecuta:</strong> {slotListLabel(item.raci.responsible)}</p>
        <p><strong>C · Consultado:</strong> {slotListLabel(item.raci.consulted)}</p>
        <p><strong>I · Informado:</strong> {slotListLabel(item.raci.informed)}</p>
      </div>

      {(item.inconsistencies.length > 0 || item.pendingReferences.length > 0) && (
        <div className="space-y-1 rounded-md border border-amber-200 bg-amber-50 p-2.5 text-amber-950">
          {item.inconsistencies.map(msg => (
            <p key={msg} className="font-semibold text-rose-900">• Inconsistencia: {msg}</p>
          ))}
          {item.pendingReferences.map(msg => (
            <p key={msg}>• Pendiente: {msg}</p>
          ))}
        </div>
      )}
    </aside>
  );
}
