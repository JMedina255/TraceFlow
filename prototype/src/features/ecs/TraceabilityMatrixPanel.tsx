import { useCallback, useEffect, useState } from 'react';
import {
  FileCheck2,
  GitBranch,
  History,
  Link2,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { ecsApi, TraceFlowApiError } from '../../services/api/apiClient';
import type { EcsInventoryItem, ProjectTraceabilityResponse } from '../../services/api/apiClient';

interface TraceabilityMatrixPanelProps {
  projectId: string;
  inventory: EcsInventoryItem[];
  onSelectEcs: (ecsId: string) => void;
  onSelectBaseline: (baselineId: string) => void;
}

export function TraceabilityMatrixPanel({
  projectId,
  inventory,
  onSelectEcs,
  onSelectBaseline,
}: TraceabilityMatrixPanelProps) {
  const [ecsFilter, setEcsFilter] = useState('');
  const [rfcFilter, setRfcFilter] = useState('');
  const [data, setData] = useState<ProjectTraceabilityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadTraceability = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await ecsApi.getTraceability(
          projectId,
          { ecsId: ecsFilter || undefined, rfcId: rfcFilter.trim() || undefined },
          signal,
        );
        if (signal?.aborted) return;
        setData(res.data);
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof TraceFlowApiError ? err.message : 'Error al cargar la matriz de trazabilidad.');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [projectId, ecsFilter, rfcFilter],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadTraceability(controller.signal);
    return () => controller.abort();
  }, [loadTraceability]);

  if (loading && !data) {
    return (
      <div className="rounded-lg border border-gray-200 bg-white p-8 text-center text-xs text-gray-500">
        Construyendo matriz de trazabilidad bidireccional ECS ↔ Línea Base ↔ RFC ↔ ECN...
      </div>
    );
  }

  if (error) {
    return <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-900">{error}</div>;
  }

  if (!data) return null;

  return (
    <div data-testid="ecs-traceability-panel" className="space-y-4">
      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
        <div className="rounded-lg border border-gray-200 bg-white p-3">
          <span className="text-[10px] font-semibold uppercase text-gray-500">ECS</span>
          <p className="text-lg font-bold text-gray-900">{data.summary.totalEcs}</p>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-white p-3">
          <span className="text-[10px] font-semibold uppercase text-emerald-700">Líneas Base</span>
          <p className="text-lg font-bold text-emerald-900">
            {data.summary.frozenBaselines}/{data.summary.totalBaselines}
          </p>
        </div>
        <div className="rounded-lg border border-indigo-200 bg-white p-3">
          <span className="text-[10px] font-semibold uppercase text-indigo-700">RFCs</span>
          <p className="text-lg font-bold text-indigo-900">{data.summary.totalRfcs}</p>
        </div>
        <div className="rounded-lg border border-purple-200 bg-white p-3">
          <span className="text-[10px] font-semibold uppercase text-purple-700">ECNs</span>
          <p className="text-lg font-bold text-purple-900">{data.summary.totalChangeOrders}</p>
        </div>
        <div className="rounded-lg border border-blue-200 bg-white p-3">
          <span className="text-[10px] font-semibold uppercase text-blue-700">Eventos Git</span>
          <p className="text-lg font-bold text-blue-900">{data.summary.totalGitHubEvents}</p>
        </div>
        <div className="rounded-lg border border-gray-200 bg-white p-3">
          <span className="text-[10px] font-semibold uppercase text-gray-600">Auditorías SHA</span>
          <p className="text-lg font-bold text-gray-900">{data.summary.totalAuditEntries}</p>
        </div>
      </div>

      {/* Filtros */}
      <div className="rounded-lg border border-gray-200 bg-white p-3.5 shadow-sm flex flex-wrap items-center gap-3">
        <select
          data-testid="select-trace-ecs"
          value={ecsFilter}
          onChange={(e) => setEcsFilter(e.target.value)}
          className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs min-w-[220px]"
        >
          <option value="">Todos los ECS del proyecto</option>
          {inventory.map((i) => (
            <option key={i.id} value={i.id}>
              {i.code} — {i.name}
            </option>
          ))}
        </select>

        <div className="relative flex-1 min-w-[200px]">
          <Search className="size-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            data-testid="input-trace-rfc"
            value={rfcFilter}
            onChange={(e) => setRfcFilter(e.target.value)}
            placeholder="Filtrar por código RFC (ej. RFC-2026-0001)..."
            className="w-full rounded-md border border-gray-300 pl-9 pr-3 py-1.5 text-xs font-mono"
          />
        </div>
      </div>

      {/* Matriz Bidireccional */}
      <div className="rounded-lg border border-gray-200 bg-white shadow-sm overflow-hidden">
        <table data-testid="table-traceability-matrix" className="min-w-full divide-y divide-gray-200 text-xs">
          <thead className="bg-gray-50 text-[11px] font-semibold uppercase text-gray-500">
            <tr>
              <th className="px-4 py-3 text-left">ECS / Versión</th>
              <th className="px-4 py-3 text-left">Líneas Base</th>
              <th className="px-4 py-3 text-left">Solicitudes RFC</th>
              <th className="px-4 py-3 text-left">Órdenes ECN / QA / UAT</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {data.matrices.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-gray-500">
                  No existen relaciones trazables para el criterio seleccionado.
                </td>
              </tr>
            ) : (
              data.matrices.map((row) => (
                <tr key={row.ecsId} data-testid={`trace-row-${row.ecsCode}`} className="align-top">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => onSelectEcs(row.ecsId)}
                      className="font-mono font-bold text-indigo-700 hover:underline text-left"
                    >
                      {row.ecsCode}
                    </button>
                    <div className="text-gray-800 font-medium">{row.ecsName}</div>
                    <div className="text-[11px] text-gray-500 font-mono">
                      {row.filePath} · Reg v{row.registeredVersion}
                      {row.authorizedVersion ? ` · Aut v${row.authorizedVersion}` : ''}
                    </div>
                  </td>

                  <td className="px-4 py-3 space-y-1">
                    {row.baselines.length === 0 ? (
                      <span className="text-gray-400">Sin línea base</span>
                    ) : (
                      row.baselines.map((b) => (
                        <div key={`${b.baseline_id}-${b.version_number}`}>
                          <button
                            type="button"
                            data-testid={`trace-baseline-link-${b.baseline_code}`}
                            onClick={() => onSelectBaseline(b.baseline_id)}
                            className="inline-flex items-center gap-1 font-mono font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded hover:bg-emerald-100"
                          >
                            <Link2 className="size-3" />
                            {b.baseline_code} ({b.version_label})
                          </button>
                        </div>
                      ))
                    )}
                  </td>

                  <td className="px-4 py-3 space-y-1.5">
                    {row.rfcs.length === 0 ? (
                      <span className="text-gray-400">Sin RFC vinculadas</span>
                    ) : (
                      row.rfcs.map((r) => (
                        <div key={r.id} className="rounded border border-gray-200 bg-gray-50 p-2">
                          <Link
                            to={`/rfcs/${encodeURIComponent(r.code)}`}
                            data-testid={`trace-rfc-link-${r.code}`}
                            className="font-mono font-bold text-indigo-700 hover:underline"
                          >
                            {r.code}
                          </Link>
                          <div className="text-gray-800">{r.title}</div>
                          <div className="text-[10px] text-gray-500">
                            {r.status} · {r.priority}
                          </div>
                        </div>
                      ))
                    )}
                  </td>

                  <td className="px-4 py-3 space-y-1.5">
                    {row.changeOrders.length === 0 ? (
                      <span className="text-gray-400">Sin órdenes ECN</span>
                    ) : (
                      row.changeOrders.map((co) => (
                        <div key={co.id} className="rounded border border-purple-200 bg-purple-50/50 p-2">
                          <div className="font-mono font-bold text-purple-900">
                            {co.code} <span className="font-normal text-[10px]">({co.status})</span>
                          </div>
                          <div className="text-[11px] text-gray-600">
                            RFC:{' '}
                            <Link to={`/rfcs/${encodeURIComponent(co.rfc_code)}`} className="font-mono text-indigo-700 hover:underline">
                              {co.rfc_code}
                            </Link>
                          </div>
                          <div className="text-[10px] text-gray-500">
                            QA: {co.qa_result || 'Pendiente'} · UAT: {co.uat_result || 'Pendiente'}
                            {co.version_number ? ` · v${co.version_number}` : ''}
                          </div>
                        </div>
                      ))
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Evidencias GitHub y Bitácora SHA-256 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm space-y-2.5">
          <h4 className="text-xs font-bold text-gray-900 flex items-center gap-1.5 border-b border-gray-100 pb-2">
            <GitBranch className="size-4 text-blue-600" />
            Entregas GitHub Correlacionadas ({data.githubEvents.length})
          </h4>
          {data.githubEvents.length === 0 ? (
            <p className="text-xs text-gray-500">Sin entregas webhook registradas en este proyecto.</p>
          ) : (
            <div className="space-y-1.5 max-h-56 overflow-y-auto text-xs">
              {data.githubEvents.map((ev) => (
                <div key={ev.id} className="rounded border border-gray-200 p-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono font-semibold text-gray-900 truncate">
                      {ev.event_type} · {ev.after_sha ? ev.after_sha.slice(0, 8) : ev.delivery_id.slice(0, 10)}
                    </div>
                    <div className="text-[11px] text-gray-500 truncate">
                      {ev.git_ref || 'sin ref'} {ev.head_commit_message ? `· ${ev.head_commit_message}` : ''}
                    </div>
                  </div>
                  <span className="rounded bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-semibold text-blue-800 shrink-0">
                    {ev.correlation_status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm space-y-2.5">
          <h4 className="text-xs font-bold text-gray-900 flex items-center gap-1.5 border-b border-gray-100 pb-2">
            <ShieldCheck className="size-4 text-emerald-600" />
            Pista Inmutable SHA-256 ({data.audits.length})
          </h4>
          {data.audits.length === 0 ? (
            <p className="text-xs text-gray-500">Sin registros de auditoría vinculados todavía.</p>
          ) : (
            <div className="space-y-1.5 max-h-56 overflow-y-auto text-xs">
              {data.audits.map((aud) => (
                <div key={aud.id} className="rounded border border-gray-200 p-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono font-semibold text-gray-900 truncate">
                      #{aud.sequence_number} · {aud.operation}
                    </div>
                    <div className="text-[11px] text-gray-500 flex items-center gap-1.5">
                      <History className="size-3" /> {aud.entity_name} · {aud.actor_role} · SHA {aud.curr_log_hash.slice(0, 10)}…
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 shrink-0">
                    <FileCheck2 className="size-3" /> {aud.result_status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
