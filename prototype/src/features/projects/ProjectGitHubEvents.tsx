import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldAlert,
  Webhook,
  XCircle,
} from 'lucide-react';
import { projectsApi, TraceFlowApiError } from '../../services/api/apiClient';
import type {
  GitHubEventProcessingStatus,
  ProjectGitHubEventsData,
} from '../../types/github';
import { WEBHOOK_READINESS_META } from './githubDiagnostics';

interface ProjectGitHubEventsProps {
  projectId: string;
}

type EventsLoadState =
  | { kind: 'loading' }
  | { kind: 'denied'; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; data: ProjectGitHubEventsData };

const EVENT_STATUS_BADGES: Record<GitHubEventProcessingStatus, { label: string; className: string }> = {
  PENDING: { label: 'Pendiente', className: 'bg-amber-100 text-amber-950 border-amber-200' },
  PROCESSING: { label: 'Procesando', className: 'bg-indigo-100 text-indigo-950 border-indigo-200' },
  PROCESSED: { label: 'Procesado', className: 'bg-emerald-100 text-emerald-950 border-emerald-200' },
  FAILED: { label: 'Fallido', className: 'bg-rose-100 text-rose-950 border-rose-200' },
};

function formatDateTime(value: string | null): string {
  if (!value) return 'Sin registro';
  const parsed = Date.parse(value);
  return Number.isNaN(parsed)
    ? value
    : new Date(parsed).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
}

export function ProjectGitHubEvents({ projectId }: ProjectGitHubEventsProps) {
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [state, setState] = useState<EventsLoadState>({ kind: 'loading' });

  const loadEvents = useCallback(
    async (signal?: AbortSignal, silent = false) => {
      if (!projectId) return;
      if (silent) {
        setRefreshing(true);
      } else {
        setState({ kind: 'loading' });
      }
      try {
        const res = await projectsApi.getGitHubEvents(
          projectId,
          {
            status: statusFilter || undefined,
            page,
            pageSize: 10,
          },
          signal,
        );
        if (signal?.aborted) return;
        setState({ kind: 'ready', data: res.data });
      } catch (err: unknown) {
        if (signal?.aborted) return;
        if (err instanceof TraceFlowApiError && [401, 403].includes(err.statusCode)) {
          setState({
            kind: 'denied',
            message: err.message || 'Acceso restringido para consultar eventos GitHub del proyecto.',
          });
        } else {
          setState({
            kind: 'error',
            message: err instanceof Error ? err.message : 'No fue posible consultar eventos GitHub.',
          });
        }
      } finally {
        if (!signal?.aborted) setRefreshing(false);
      }
    },
    [projectId, statusFilter, page],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadEvents(controller.signal, false);
    return () => controller.abort();
  }, [loadEvents]);

  if (state.kind === 'loading') {
    return (
      <div className="rounded-xl border border-gray-200 bg-white p-6 text-xs text-gray-500">
        Consultando diagnóstico de webhooks y eventos GitHub del proyecto…
      </div>
    );
  }

  if (state.kind === 'denied') {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-6 text-xs text-rose-900">
        <p className="font-bold">Acceso restringido</p>
        <p className="mt-1">{state.message}</p>
      </div>
    );
  }

  if (state.kind === 'error') {
    return (
      <div className="rounded-xl border border-rose-200 bg-white p-6 space-y-3 text-xs text-rose-900">
        <p className="font-bold">Error al consultar eventos y webhooks</p>
        <p>{state.message}</p>
        <button
          type="button"
          onClick={() => { void loadEvents(undefined, true); }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 px-3 py-1.5 font-semibold text-rose-900 hover:bg-rose-50"
        >
          <RefreshCw className="size-3.5" /> Reintentar
        </button>
      </div>
    );
  }

  const { data } = state;
  const readiness = WEBHOOK_READINESS_META[data.webhookDiagnostics.webhookReadinessState];

  return (
    <div className="space-y-5" data-testid="github-events-panel">
      <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 pb-3">
          <div className="flex items-start gap-2.5">
            <Webhook className="size-4 text-indigo-700 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-gray-950">Diagnóstico de webhooks (solo lectura)</h2>
              <p className="text-xs text-gray-600">{readiness.description}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${readiness.badgeClass}`}>
              {readiness.label}
            </span>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                data.mode === 'live'
                  ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                  : 'bg-amber-50 text-amber-900 border-amber-200'
              }`}
            >
              Modo: {data.mode.toUpperCase()}
            </span>
            <button
              type="button"
              onClick={() => { void loadEvents(undefined, true); }}
              disabled={refreshing}
              className="inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1 text-xs font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50"
            >
              <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Actualizar
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="rounded-lg border border-gray-100 bg-gray-50 p-3 space-y-1">
            <p className="font-semibold text-gray-600">Endpoint de recepción</p>
            <p className="font-mono text-gray-900 break-all">{data.webhookDiagnostics.endpointPath}</p>
            <p className="text-[11px] text-gray-500">Verificación HMAC-SHA256 en servidor</p>
          </div>
          <div className="rounded-lg border border-gray-100 bg-gray-50 p-3 space-y-1">
            <p className="font-semibold text-gray-600">Secreto webhook</p>
            <p className="flex items-center gap-1.5 font-semibold text-gray-900">
              {data.webhookDiagnostics.webhookSecretConfigured ? (
                <>
                  <CheckCircle2 className="size-3.5 text-emerald-600" /> Configurado (redactado)
                </>
              ) : (
                <>
                  <XCircle className="size-3.5 text-amber-600" /> No configurado
                </>
              )}
            </p>
            <p className="text-[11px] text-gray-500">
              {data.webhookDiagnostics.realWebhookAccredited
                ? 'Acreditación HMAC en vivo habilitada'
                : 'No acredita recepción real en modo actual'}
            </p>
          </div>
          <div className="rounded-lg border border-gray-100 bg-gray-50 p-3 space-y-1">
            <p className="font-semibold text-gray-600">Instalaciones activas</p>
            <p className="font-bold text-gray-900">{data.webhookDiagnostics.activeInstallationCount}</p>
            <p className="text-[11px] text-gray-500">En la organización del proyecto</p>
          </div>
          <div className="rounded-lg border border-gray-100 bg-gray-50 p-3 space-y-1">
            <p className="font-semibold text-gray-600">Repositorio correlacionado</p>
            <p className="font-mono text-gray-900 truncate">
              {data.webhookDiagnostics.linkedRepoFullName ?? 'Sin repositorio vinculado'}
            </p>
            <p className="text-[11px] text-gray-500">
              Estado: {data.webhookDiagnostics.linkedRepoStatus ?? 'SIN_VINCULAR'}
            </p>
          </div>
        </div>

        {data.webhookDiagnostics.missingRequirements.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-950 space-y-1">
            <p className="flex items-center gap-1.5 font-bold">
              <ShieldAlert className="size-3.5" /> Requisitos pendientes para operación de webhooks en vivo
            </p>
            <ul className="list-disc pl-5 space-y-0.5 text-amber-900">
              {data.webhookDiagnostics.missingRequirements.map((req) => (
                <li key={req}>{req}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="rounded-lg border border-indigo-100 bg-indigo-50/60 p-3 text-xs text-indigo-950 space-y-1">
          <p className="font-bold">Criterio RN-12: qué entregas procesadas constituyen evidencia elegible</p>
          <p className="text-indigo-900 leading-relaxed">
            Una entrega en estado <strong>PROCESSED</strong> acredita RN-12 únicamente si es un evento real (no simulado) de tipo{' '}
            <code className="rounded bg-white px-1">push</code> o <code className="rounded bg-white px-1">pull_request</code> sobre el repositorio autorizado con correlación{' '}
            <strong>AUTORIZADO</strong>, <strong>OUT_OF_BAND</strong> o <strong>PENDIENTE_DE_CORRELACION</strong>. Los eventos <code className="rounded bg-white px-1">ping</code>, fallidos, de otro repositorio/instalación o procesados con correlación <strong>NONE</strong> (por ejemplo creación de rama sin commits) permanecen registrados para auditoría, pero no acreditan RN-12.
          </p>
        </div>

        <p className="text-[11px] text-gray-500">{data.webhookDiagnostics.readOnlyNote}</p>
      </section>

      <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-3">
          <div className="flex items-center gap-2">
            <Activity className="size-4 text-indigo-700" />
            <h2 className="text-sm font-bold text-gray-950">Eventos GitHub del proyecto</h2>
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700">
              Total: {data.counts.total}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label htmlFor="github-events-status-filter" className="font-semibold text-gray-700">
              Estado:
            </label>
            <select
              id="github-events-status-filter"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-gray-300 bg-white px-2.5 py-1 text-xs text-gray-800"
            >
              <option value="">Todos ({data.counts.total})</option>
              <option value="PROCESSED">Procesados ({data.counts.processed})</option>
              <option value="PENDING">Pendientes ({data.counts.pending})</option>
              <option value="PROCESSING">Procesando ({data.counts.processing})</option>
              <option value="FAILED">Fallidos ({data.counts.failed})</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2">
            <span className="text-[11px] text-emerald-900">Procesados</span>
            <p className="text-base font-bold text-emerald-950">{data.counts.processed}</p>
          </div>
          <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2">
            <span className="text-[11px] text-amber-900">Pendientes</span>
            <p className="text-base font-bold text-amber-950">{data.counts.pending}</p>
          </div>
          <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 px-3 py-2">
            <span className="text-[11px] text-indigo-900">En proceso</span>
            <p className="text-base font-bold text-indigo-950">{data.counts.processing}</p>
          </div>
          <div className="rounded-lg border border-rose-200 bg-rose-50/60 px-3 py-2">
            <span className="text-[11px] text-rose-900">Fallidos</span>
            <p className="text-base font-bold text-rose-950">{data.counts.failed}</p>
          </div>
        </div>

        {data.items.length === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-200 bg-gray-50 p-6 text-center text-xs text-gray-600">
            No se registran eventos GitHub para este proyecto{statusFilter ? ` con estado ${statusFilter}` : ''}.
          </div>
        ) : (
          <div className="space-y-2.5">
            {data.items.map((evt) => {
              const badge = EVENT_STATUS_BADGES[evt.processingStatus];
              const qualifiesRn12 =
                evt.processingStatus === 'PROCESSED' &&
                ['push', 'pull_request'].includes(evt.eventType.toLowerCase()) &&
                ['AUTORIZADO', 'OUT_OF_BAND', 'PENDIENTE_DE_CORRELACION'].includes(evt.correlationStatus) &&
                !evt.simulatedMode;
              return (
                <article
                  key={evt.id}
                  className="rounded-lg border border-gray-200 bg-gray-50/60 p-3 text-xs space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-gray-950">
                        {evt.eventType}{evt.action ? `.${evt.action}` : ''}
                      </span>
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badge.className}`}>
                        {badge.label}
                      </span>
                      <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-mono text-slate-700">
                        Correlación: {evt.correlationStatus}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          qualifiesRn12
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                            : 'border-gray-200 bg-white text-gray-700'
                        }`}
                      >
                        {qualifiesRn12 ? 'Acredita RN-12' : 'Solo auditoría (no acredita RN-12)'}
                      </span>
                      {evt.simulatedMode && (
                        <span className="rounded-full border border-amber-200 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-950">
                          Entorno mock
                        </span>
                      )}
                    </div>
                    <span className="flex items-center gap-1 text-[11px] text-gray-500">
                      <Clock className="size-3" /> {formatDateTime(evt.createdAt)}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3 text-[11px] text-gray-700">
                    <div>
                      <span className="text-gray-500">Delivery:</span>{' '}
                      <span className="font-mono">{evt.deliveryId}</span>
                    </div>
                    <div>
                      <span className="text-gray-500">Instalación:</span>{' '}
                      <span className="font-mono">#{evt.installationId}</span>
                      {evt.payloadSummary.repositoryFullName ? ` · ${evt.payloadSummary.repositoryFullName}` : ''}
                    </div>
                    <div>
                      <span className="text-gray-500">Intentos:</span>{' '}
                      <span className="font-mono">{evt.attempts}/{evt.maxAttempts}</span>
                      {evt.payloadSummary.branch ? ` · Rama: ${evt.payloadSummary.branch}` : ''}
                      {evt.payloadSummary.afterSha ? ` (${evt.payloadSummary.afterSha})` : ''}
                    </div>
                  </div>

                  {evt.payloadSummary.headCommitMessage && (
                    <p className="rounded border border-gray-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-gray-800">
                      {evt.payloadSummary.senderLogin ? `${evt.payloadSummary.senderLogin}: ` : ''}
                      {evt.payloadSummary.headCommitMessage}
                    </p>
                  )}

                  {evt.errorMessage && (
                    <p className="flex items-center gap-1.5 rounded border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-800">
                      <AlertTriangle className="size-3.5 shrink-0" /> {evt.errorMessage}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        )}

        {data.pagination.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-gray-100 pt-3 text-xs text-gray-600">
            <span>
              Página {data.pagination.page} de {data.pagination.totalPages} ({data.pagination.totalItems} evento(s))
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded border border-gray-300 bg-white px-2.5 py-1 font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-40"
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={page >= data.pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded border border-gray-300 bg-white px-2.5 py-1 font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-40"
              >
                Siguiente
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
