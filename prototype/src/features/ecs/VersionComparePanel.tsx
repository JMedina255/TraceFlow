import { Fragment, useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  FileDiff,
  GitCommit,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { ecsApi, TraceFlowApiError } from '../../services/api/apiClient';
import type { EcsInventoryItem, VersionCompareResponse } from '../../services/api/apiClient';

interface VersionComparePanelProps {
  projectId: string;
  inventory: EcsInventoryItem[];
}

export function VersionComparePanel({ projectId, inventory }: VersionComparePanelProps) {
  const [selectedEcsId, setSelectedEcsId] = useState<string>(inventory[0]?.id ?? '');
  const [baseRef, setBaseRef] = useState<string>('');
  const [headRef, setHeadRef] = useState<string>('');
  const [data, setData] = useState<VersionCompareResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedPatch, setExpandedPatch] = useState<string | null>(null);

  const runCompare = useCallback(
    async (opts?: { base?: string; head?: string; ecsId?: string; signal?: AbortSignal }) => {
      setLoading(true);
      setError(null);
      try {
        const res = await ecsApi.compareVersions(
          projectId,
          {
            baseRef: opts?.base ?? (baseRef || undefined),
            headRef: opts?.head ?? (headRef || undefined),
            ecsId: opts?.ecsId ?? (selectedEcsId || undefined),
          },
          opts?.signal,
        );
        if (opts?.signal?.aborted) return;
        setData(res.data);
        if (!baseRef && res.data.baseRef) setBaseRef(res.data.baseRef);
        if (!headRef && res.data.headRef) setHeadRef(res.data.headRef);
      } catch (err) {
        if (opts?.signal?.aborted) return;
        setError(err instanceof TraceFlowApiError ? err.message : 'Error al comparar versiones y commits.');
      } finally {
        if (!opts?.signal?.aborted) setLoading(false);
      }
    },
    [projectId, baseRef, headRef, selectedEcsId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void runCompare({ signal: controller.signal });
    return () => controller.abort();
  }, [projectId]); // load initial compare once per project

  const statusBadge = (status: string) => {
    switch (status) {
      case 'added':
        return <span className="rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-800 uppercase">Añadido</span>;
      case 'modified':
      case 'changed':
        return <span className="rounded bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-bold text-blue-800 uppercase">Modificado</span>;
      case 'removed':
        return <span className="rounded bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-bold text-rose-800 uppercase">Eliminado</span>;
      case 'renamed':
      case 'copied':
        return <span className="rounded bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-800 uppercase">Renombrado</span>;
      default:
        return <span className="rounded bg-gray-100 px-2 py-0.5 text-[10px] font-mono">{status}</span>;
    }
  };

  return (
    <div data-testid="ecs-compare-panel" className="space-y-4">
      <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs text-indigo-950 flex items-start gap-2.5">
        <ShieldCheck className="size-4 text-indigo-700 shrink-0 mt-0.5" />
        <div>
          <p className="font-bold">Separación entre evidencia GitHub y versión autorizada</p>
          <p className="mt-0.5">
            {data?.policyInvariant.message ||
              'Los commits remotos son evidencia técnica de solo lectura; ningún commit se convierte automáticamente en versión autorizada sin RFC/ECN y Check-In formal.'}
          </p>
        </div>
      </div>

      {/* Controles de comparación */}
      <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-gray-600 mb-1">Filtrar historial de ECS</label>
            <select
              data-testid="select-compare-ecs"
              value={selectedEcsId}
              onChange={(e) => setSelectedEcsId(e.target.value)}
              className="w-full rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">Todos los ECS del proyecto</option>
              {inventory.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.code} — {item.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-gray-600 mb-1">Referencia Base (SHA / Rama)</label>
            <input
              type="text"
              data-testid="input-compare-base"
              value={baseRef}
              onChange={(e) => setBaseRef(e.target.value)}
              placeholder="Ej. sha base o rama"
              list="compare-refs-list"
              className="w-full rounded-md border border-gray-300 px-2.5 py-1.5 text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-gray-600 mb-1">Referencia Destino / Head</label>
            <input
              type="text"
              data-testid="input-compare-head"
              value={headRef}
              onChange={(e) => setHeadRef(e.target.value)}
              placeholder="Ej. sha destino o rama"
              list="compare-refs-list"
              className="w-full rounded-md border border-gray-300 px-2.5 py-1.5 text-xs font-mono"
            />
          </div>

          <div className="flex items-end">
            <button
              type="button"
              data-testid="btn-run-compare"
              disabled={loading}
              onClick={() => void runCompare()}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
              Comparar referencias
            </button>
          </div>
        </div>

        <datalist id="compare-refs-list">
          {(data?.branches ?? []).map((b) => (
            <option key={`b-${b.name}`} value={b.name}>
              Rama: {b.name}
            </option>
          ))}
          {(data?.recentCommits ?? []).map((c) => (
            <option key={`c-${c.sha}`} value={c.sha}>
              {c.shortSha} — {c.message}
            </option>
          ))}
        </datalist>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">{error}</div>
      )}

      {data && data.remoteStatus !== 'AVAILABLE' && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2">
          <AlertTriangle className="size-4 shrink-0 text-amber-600 mt-0.5" />
          <div>
            <div className="font-semibold">Estado GitHub: {data.remoteStatus}</div>
            <div>{data.remoteError}</div>
          </div>
        </div>
      )}

      {/* KPIs de Diferencias */}
      {data && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="rounded-lg border border-gray-200 bg-white p-3">
            <span className="text-[11px] font-semibold text-gray-500 uppercase">Archivos diff</span>
            <p data-testid="compare-total-files" className="text-lg font-bold text-gray-900 mt-0.5">
              {data.summary.totalFiles}
            </p>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-white p-3">
            <span className="text-[11px] font-semibold text-emerald-700 uppercase">Añadidos</span>
            <p data-testid="compare-added-count" className="text-lg font-bold text-emerald-900 mt-0.5">
              {data.summary.added}
            </p>
          </div>
          <div className="rounded-lg border border-blue-200 bg-white p-3">
            <span className="text-[11px] font-semibold text-blue-700 uppercase">Modificados</span>
            <p data-testid="compare-modified-count" className="text-lg font-bold text-blue-900 mt-0.5">
              {data.summary.modified}
            </p>
          </div>
          <div className="rounded-lg border border-rose-200 bg-white p-3">
            <span className="text-[11px] font-semibold text-rose-700 uppercase">Eliminados</span>
            <p data-testid="compare-removed-count" className="text-lg font-bold text-rose-900 mt-0.5">
              {data.summary.removed}
            </p>
          </div>
          <div className="rounded-lg border border-amber-200 bg-white p-3">
            <span className="text-[11px] font-semibold text-amber-700 uppercase">Renombrados</span>
            <p data-testid="compare-renamed-count" className="text-lg font-bold text-amber-900 mt-0.5">
              {data.summary.renamed}
            </p>
          </div>
        </div>
      )}

      {/* Tabla de archivos diferenciados */}
      {data?.comparison && (
        <div className="rounded-lg border border-gray-200 bg-white shadow-sm overflow-hidden">
          <div className="border-b border-gray-200 bg-gray-50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-gray-800">
              <FileDiff className="size-4 text-indigo-600" />
              <span>
                Comparación <code className="font-mono">{data.comparison.baseRef.slice(0, 12)}</code> …{' '}
                <code className="font-mono">{data.comparison.headRef.slice(0, 12)}</code> ({data.comparison.status} ·{' '}
                {data.comparison.totalCommits} commits)
              </span>
            </div>
            {data.comparison.htmlUrl && (
              <a
                href={data.comparison.htmlUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-indigo-700 font-semibold hover:underline"
              >
                Abrir en GitHub <ExternalLink className="size-3" />
              </a>
            )}
          </div>

          <table data-testid="table-compare-files" className="min-w-full divide-y divide-gray-200 text-xs">
            <thead className="bg-gray-50 text-[11px] font-semibold uppercase text-gray-500">
              <tr>
                <th className="px-4 py-2.5 text-left">Archivo / Trayectoria</th>
                <th className="px-4 py-2.5 text-left">Cambio</th>
                <th className="px-4 py-2.5 text-left">Líneas</th>
                <th className="px-4 py-2.5 text-right">Patch</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {data.comparison.files.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-gray-500">
                    Sin diferencias de archivos entre las dos referencias seleccionadas.
                  </td>
                </tr>
              ) : (
                data.comparison.files.map((f) => {
                  const key = `${f.status}:${f.filename}`;
                  const isOpen = expandedPatch === key;
                  return (
                    <Fragment key={key}>
                      <tr>
                        <td className="px-4 py-2.5 font-mono text-gray-900">
                          {f.previousFilename ? (
                            <span>
                              <span className="text-gray-500 line-through">{f.previousFilename}</span> →{' '}
                              <span className="font-semibold text-indigo-900">{f.filename}</span>
                            </span>
                          ) : (
                            f.filename
                          )}
                        </td>
                        <td className="px-4 py-2.5">{statusBadge(f.status)}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px]">
                          <span className="text-emerald-700">+{f.additions}</span>{' '}
                          <span className="text-rose-700">-{f.deletions}</span>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {f.patch ? (
                            <button
                              type="button"
                              onClick={() => setExpandedPatch(isOpen ? null : key)}
                              className="text-indigo-700 font-semibold hover:underline"
                            >
                              {isOpen ? 'Ocultar diff' : 'Ver diff'}
                            </button>
                          ) : (
                            <span className="text-gray-400">Sin patch</span>
                          )}
                        </td>
                      </tr>
                      {isOpen && f.patch && (
                        <tr>
                          <td colSpan={4} className="bg-slate-950 text-slate-100 p-3 font-mono text-[11px] whitespace-pre-wrap overflow-x-auto">
                            {f.patch}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Versiones controladas del ECS seleccionado */}
      {data?.selectedEcs && (
        <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm space-y-2">
          <h4 className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
            <GitCommit className="size-4 text-emerald-600" />
            Versiones controladas autorizadas en PostgreSQL para {data.selectedEcs.code} ({data.controlledVersions.length})
          </h4>
          {data.controlledVersions.length === 0 ? (
            <p className="text-xs text-gray-500">Sin registros en <code className="font-mono">ecs_version</code> aún.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
              {data.controlledVersions.map((v) => (
                <div key={v.id} className="rounded border border-gray-200 p-2.5">
                  <div className="flex justify-between font-mono font-bold text-emerald-800">
                    <span>v{v.version_number}</span>
                    <span>{v.storage_status}</span>
                  </div>
                  <div className="text-gray-700 mt-0.5">{v.commit_message}</div>
                  <div className="text-[11px] text-gray-500 font-mono mt-0.5">SHA-256: {v.sha256_checksum.slice(0, 14)}…</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
