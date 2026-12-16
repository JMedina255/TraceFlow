import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Eye,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { ecsApi, TraceFlowApiError } from '../../services/api/apiClient';
import type {
  ProjectBaselineRecord,
  ProjectBaselinesResponse,
} from '../../services/api/apiClient';

interface ProjectBaselinesPanelProps {
  projectId: string;
  initialBaselineId?: string | null;
  onSelectEcs?: (ecsId: string) => void;
}

export function ProjectBaselinesPanel({
  projectId,
  initialBaselineId,
  onSelectEcs,
}: ProjectBaselinesPanelProps) {
  const [data, setData] = useState<ProjectBaselinesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<'ALL' | 'CONGELADA' | 'OBSOLETA'>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedBaselineId, setSelectedBaselineId] = useState<string | null>(initialBaselineId ?? null);

  // Modal de creación CU-20
  const [createOpen, setCreateOpen] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [versionLabel, setVersionLabel] = useState('v1.0.0');
  const [selectedVersionIds, setSelectedVersionIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [obsoletingId, setObsoletingId] = useState<string | null>(null);

  const loadBaselines = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await ecsApi.getBaselines(projectId, signal);
        if (signal?.aborted) return;
        setData(res.data);
        setSelectedBaselineId((prev) => {
          if (initialBaselineId && res.data.baselines.some((b) => b.id === initialBaselineId || b.code === initialBaselineId)) {
            const match = res.data.baselines.find((b) => b.id === initialBaselineId || b.code === initialBaselineId);
            return match?.id ?? prev;
          }
          if (prev && res.data.baselines.some((b) => b.id === prev)) return prev;
          return res.data.baselines[0]?.id ?? null;
        });
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof TraceFlowApiError ? err.message : 'Error al cargar líneas base del proyecto.');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [projectId, initialBaselineId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadBaselines(controller.signal);
    return () => controller.abort();
  }, [loadBaselines]);

  const filteredBaselines = useMemo(() => {
    const list = data?.baselines ?? [];
    const q = searchTerm.trim().toLowerCase();
    return list.filter((b) => {
      if (statusFilter !== 'ALL' && b.status !== statusFilter) return false;
      if (q && !b.code.toLowerCase().includes(q) && !b.name.toLowerCase().includes(q) && !b.version_label.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [data?.baselines, statusFilter, searchTerm]);

  const selectedBaseline: ProjectBaselineRecord | null = useMemo(() => {
    if (!data?.baselines.length) return null;
    return data.baselines.find((b) => b.id === selectedBaselineId) ?? data.baselines[0] ?? null;
  }, [data?.baselines, selectedBaselineId]);

  const openCreateModal = () => {
    const nextNum = (data?.baselines.length ?? 0) + 1;
    setCode(`BSL-2026-${String(nextNum).padStart(4, '0')}`);
    setName('');
    setVersionLabel(`v1.${nextNum - 1}.0`);
    setSelectedVersionIds(data?.eligibleVersions.map((v) => v.version_id) ?? []);
    setFormError(null);
    setCreateOpen(true);
  };

  const toggleVersionSelection = (versionId: string, ecsId: string) => {
    setSelectedVersionIds((prev) => {
      if (prev.includes(versionId)) {
        return prev.filter((id) => id !== versionId);
      }
      const sameEcsVersions = new Set(
        (data?.eligibleVersions ?? []).filter((v) => v.ecs_id === ecsId).map((v) => v.version_id),
      );
      return [...prev.filter((id) => !sameEcsVersions.has(id)), versionId];
    });
  };

  const handleFreezeBaseline = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!selectedVersionIds.length) {
      setFormError('Selecciona al menos una versión autorizada (COMMITTED en SOPORTE o MAESTRA) para congelar.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await ecsApi.createBaseline(projectId, {
        code: code.trim(),
        name: name.trim(),
        versionLabel: versionLabel.trim(),
        ecsVersionIds: selectedVersionIds,
      });
      setCreateOpen(false);
      setNotice(res.message);
      setSelectedBaselineId(res.data.id);
      await loadBaselines();
    } catch (err) {
      setFormError(err instanceof TraceFlowApiError ? err.message : 'No fue posible congelar la línea base.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkObsolete = async (baseline: ProjectBaselineRecord) => {
    setObsoletingId(baseline.id);
    setError(null);
    try {
      const res = await ecsApi.markBaselineObsolete(
        projectId,
        baseline.id,
        `Reemplazada por evolución de configuración sobre ${baseline.version_label}`,
      );
      setNotice(res.message);
      await loadBaselines();
    } catch (err) {
      setError(err instanceof TraceFlowApiError ? err.message : 'No fue posible actualizar la línea base.');
    } finally {
      setObsoletingId(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="rounded-lg border border-gray-200 bg-white p-8 text-center text-xs text-gray-500">
        Cargando líneas base congeladas y versiones elegibles CU-20...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-900">
        {error}
      </div>
    );
  }

  const canManage = Boolean(data?.permissions.canManageBaselines);
  const eligible = data?.eligibleVersions ?? [];

  return (
    <div data-testid="ecs-baselines-panel" className="space-y-4">
      {notice && (
        <div
          role="status"
          data-testid="baseline-success-notice"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 flex items-center justify-between gap-2"
        >
          <span className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-emerald-600 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="text-[11px] font-semibold hover:underline">
            Cerrar
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-900 flex items-center gap-2">
          <AlertTriangle className="size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Barra superior de acciones CU-20 */}
      <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="size-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              data-testid="input-search-baseline"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar línea base por código, nombre o etiqueta..."
              className="w-full rounded-md border border-gray-300 pl-9 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'CONGELADA' | 'OBSOLETA')}
            data-testid="select-filter-baseline-status"
            className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="ALL">Todos los estados</option>
            <option value="CONGELADA">CONGELADA</option>
            <option value="OBSOLETA">OBSOLETA</option>
          </select>
        </div>

        <button
          type="button"
          data-testid="btn-open-create-baseline"
          disabled={!canManage}
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          <Plus className="size-3.5" />
          Crear y Congelar Línea Base (CU-20)
        </button>
      </div>

      {!canManage && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 flex items-center gap-2">
          <Lock className="size-4 shrink-0 text-amber-600" />
          <span>
            Modo lectura: el congelamiento de líneas base (CU-20 / RN-02) es exclusivo del <strong>Bibliotecario SCM (PU-05)</strong> en proyectos <strong>ACTIVO</strong> con acreditación <strong>DA-04</strong> vigente.
          </span>
        </div>
      )}

      {/* Directorio de Líneas Base */}
      <div className="rounded-lg border border-gray-200 bg-white shadow-sm overflow-hidden">
        <table data-testid="table-baselines" className="min-w-full divide-y divide-gray-200 text-xs">
          <thead className="bg-gray-50 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
            <tr>
              <th className="px-4 py-3 text-left">Línea Base</th>
              <th className="px-4 py-3 text-left">Versión</th>
              <th className="px-4 py-3 text-left">Estado</th>
              <th className="px-4 py-3 text-left">ECS Congelados</th>
              <th className="px-4 py-3 text-left">Custodia (PU-05)</th>
              <th className="px-4 py-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 bg-white">
            {filteredBaselines.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-gray-500">
                  No existen líneas base registradas con los filtros actuales.
                </td>
              </tr>
            ) : (
              filteredBaselines.map((bsl) => (
                <tr
                  key={bsl.id}
                  data-testid={`row-baseline-${bsl.code}`}
                  className={selectedBaseline?.id === bsl.id ? 'bg-indigo-50/40' : 'hover:bg-gray-50'}
                >
                  <td className="px-4 py-3">
                    <div className="font-mono font-bold text-indigo-900">{bsl.code}</div>
                    <div className="text-gray-700">{bsl.name}</div>
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold text-gray-900">{bsl.version_label}</td>
                  <td className="px-4 py-3">
                    {bsl.status === 'CONGELADA' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                        <Lock className="size-3" /> CONGELADA
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 border border-gray-300 px-2.5 py-0.5 text-[11px] font-semibold text-gray-700">
                        <Archive className="size-3" /> OBSOLETA
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-gray-700 font-medium">{bsl.items.length} versiones</td>
                  <td className="px-4 py-3 text-gray-600">
                    <div>{bsl.frozen_by_name || bsl.frozen_by_code || 'PU-05'}</div>
                    <div className="text-[10px] text-gray-400">{new Date(bsl.frozen_at).toLocaleString('es-PE')}</div>
                  </td>
                  <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      data-testid={`btn-view-baseline-${bsl.code}`}
                      onClick={() => setSelectedBaselineId(bsl.id)}
                      className="inline-flex items-center gap-1 text-indigo-700 font-semibold hover:underline"
                    >
                      <Eye className="size-3.5" /> Ficha
                    </button>
                    {canManage && bsl.status === 'CONGELADA' && (
                      <button
                        type="button"
                        data-testid={`btn-obsolete-baseline-${bsl.code}`}
                        disabled={obsoletingId === bsl.id}
                        onClick={() => void handleMarkObsolete(bsl)}
                        className="text-amber-700 font-semibold hover:underline disabled:opacity-50"
                      >
                        Marcar obsoleta
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Ficha Inmutable de Línea Base Seleccionada */}
      {selectedBaseline && (
        <div
          data-testid="baseline-detail-card"
          className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 pb-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-bold bg-indigo-50 text-indigo-900 border border-indigo-200 px-2 py-0.5 rounded">
                  {selectedBaseline.code}
                </span>
                <span className="font-mono text-xs font-bold bg-gray-100 text-gray-900 px-2 py-0.5 rounded">
                  {selectedBaseline.version_label}
                </span>
                <span
                  data-testid="baseline-detail-status"
                  className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                    selectedBaseline.status === 'CONGELADA'
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-gray-100 text-gray-700 border border-gray-300'
                  }`}
                >
                  {selectedBaseline.status}
                </span>
              </div>
              <h3 className="text-base font-bold text-gray-950 mt-1">{selectedBaseline.name}</h3>
            </div>
            <div className="text-right text-[11px] text-gray-500">
              <div>Inmutable a nivel PostgreSQL (<code className="font-mono">trg_baseline_frozen_guard</code>)</div>
              <div>Congelada por: {selectedBaseline.frozen_by_name || 'Bibliotecario SCM'}</div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-xs">
              <thead className="bg-gray-50 text-[11px] text-gray-500 uppercase">
                <tr>
                  <th className="px-3 py-2 text-left">ECS / Ruta</th>
                  <th className="px-3 py-2 text-left">Librería</th>
                  <th className="px-3 py-2 text-left">Versión Autorizada</th>
                  <th className="px-3 py-2 text-left">Huella SHA-256</th>
                  <th className="px-3 py-2 text-left">ECN / RFC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {selectedBaseline.items.map((item) => (
                  <tr key={item.ecs_version_id}>
                    <td className="px-3 py-2">
                      {onSelectEcs ? (
                        <button
                          type="button"
                          onClick={() => onSelectEcs(item.ecs_id)}
                          className="font-mono font-bold text-indigo-700 hover:underline text-left"
                        >
                          {item.ecs_code}
                        </button>
                      ) : (
                        <Link
                          to={`/projects/${encodeURIComponent(projectId)}/ecs/${encodeURIComponent(item.ecs_id)}`}
                          className="font-mono font-bold text-indigo-700 hover:underline"
                        >
                          {item.ecs_code}
                        </Link>
                      )}
                      <div className="text-gray-700">{item.ecs_name}</div>
                      <div className="font-mono text-[11px] text-gray-500">{item.file_path}</div>
                    </td>
                    <td className="px-3 py-2">
                      <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                        {item.current_library}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-mono font-bold text-emerald-800">v{item.version_number}</td>
                    <td className="px-3 py-2 font-mono text-[11px] text-gray-600">{item.sha256_checksum.slice(0, 16)}…</td>
                    <td className="px-3 py-2">
                      {item.rfc_code ? (
                        <Link
                          to={`/rfcs/${encodeURIComponent(item.rfc_code)}`}
                          className="font-mono text-indigo-700 hover:underline"
                        >
                          {item.change_order_code ? `${item.change_order_code} · ` : ''}
                          {item.rfc_code}
                        </Link>
                      ) : (
                        <span className="text-gray-400">Check-In Inicial</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Creación y Congelamiento CU-20 */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl bg-white shadow-xl border border-gray-200">
            <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-gray-900">Crear y Congelar Línea Base (CU-20)</h2>
                <p className="text-xs text-gray-500">
                  Solo admite versiones autorizadas <code className="font-mono">COMMITTED</code> en bibliotecas SOPORTE o MAESTRA.
                </p>
              </div>
              <button type="button" onClick={() => setCreateOpen(false)} className="text-gray-400 hover:text-gray-600">
                <X className="size-5" />
              </button>
            </div>

            <form onSubmit={handleFreezeBaseline} className="p-5 space-y-4">
              {formError && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">{formError}</div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Código de Línea Base *</label>
                  <input
                    type="text"
                    required
                    data-testid="input-baseline-code"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="BSL-2026-0001"
                    className="w-full rounded-md border border-gray-300 px-3 py-1.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Etiqueta SemVer (RN-02) *</label>
                  <input
                    type="text"
                    required
                    data-testid="input-baseline-version"
                    value={versionLabel}
                    onChange={(e) => setVersionLabel(e.target.value)}
                    placeholder="v1.0.0"
                    className="w-full rounded-md border border-gray-300 px-3 py-1.5 text-xs font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Nombre descriptivo del hito *</label>
                <input
                  type="text"
                  required
                  data-testid="input-baseline-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ej. Línea Base Release 1.0 Autenticación Core"
                  className="w-full rounded-md border border-gray-300 px-3 py-1.5 text-xs"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-gray-700">
                    Versiones ECS elegibles para congelar ({eligible.length})
                  </span>
                  <span className="text-[11px] text-gray-500">
                    Seleccionadas: <strong>{selectedVersionIds.length}</strong>
                  </span>
                </div>

                {eligible.length === 0 ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    No hay versiones autorizadas (<code className="font-mono">COMMITTED</code> en SOPORTE/MAESTRA) para congelar todavía.
                  </div>
                ) : (
                  <div className="max-h-56 overflow-y-auto divide-y divide-gray-200 rounded-lg border border-gray-200">
                    {eligible.map((ver) => {
                      const checked = selectedVersionIds.includes(ver.version_id);
                      return (
                        <label
                          key={ver.version_id}
                          data-testid={`chk-baseline-ver-${ver.ecs_code}-${ver.version_number}`}
                          className={`flex items-center justify-between gap-3 px-3 py-2 text-xs cursor-pointer ${
                            checked ? 'bg-indigo-50/70' : 'hover:bg-gray-50'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleVersionSelection(ver.version_id, ver.ecs_id)}
                            />
                            <div className="min-w-0">
                              <div className="font-mono font-bold text-gray-900">
                                {ver.ecs_code} · v{ver.version_number}{' '}
                                <span className="text-[10px] font-normal text-emerald-700">({ver.current_library})</span>
                              </div>
                              <div className="text-[11px] text-gray-600 truncate">
                                {ver.file_path} · SHA {ver.sha256_checksum.slice(0, 10)}…
                              </div>
                            </div>
                          </div>
                          <CheckCircle2 className={`size-4 shrink-0 ${checked ? 'text-indigo-600' : 'text-gray-300'}`} />
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-md border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  data-testid="btn-submit-baseline"
                  disabled={submitting || eligible.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Lock className="size-3.5" />
                  {submitting ? 'Congelando...' : 'Congelar Línea Base Inmutable'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
