import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FolderGit2,
  GitCommit,
  Lock,
  PlusCircle,
  Search,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useAuthStore } from '../../store/useAuthStore';
import { useProjectStore } from '../../store/useProjectStore';
import { useRfcStore } from '../../store/useRfcStore';
import { ecnsApi, type EcnRecordData } from '../../services/api/apiClient';
import { traceFlowAdapter } from '../../services/api/apiAdapter';
import { INITIAL_ECNS } from '../../data/initialEcns';

interface EcnsDirectoryViewProps {
  mode?: 'directory' | 'scm-operations';
}

export const EcnsDirectoryView: React.FC<EcnsDirectoryViewProps> = ({ mode = 'directory' }) => {
  const navigate = useNavigate();
  const { currentUser, activeRoleId } = useAuthStore();
  const { activeProject, projects, loadProjectsFromApi } = useProjectStore();
  const { rfcs, fetchRfcsFromApi } = useRfcStore();
  const isApiMode = traceFlowAdapter.isApiMode();

  const [ecns, setEcns] = useState<EcnRecordData[]>([]);
  const [loading, setLoading] = useState<boolean>(isApiMode);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>(mode === 'scm-operations' ? 'PENDING_SCM' : 'ALL');

  const [issueRfcId, setIssueRfcId] = useState<string>('');
  const [issueProjectId, setIssueProjectId] = useState<string>('');
  const [developers, setDevelopers] = useState<Array<{ id: string; code: string; full_name: string; email: string }>>([]);
  const [selectedDevId, setSelectedDevId] = useState<string>('');
  const [issueInstructions, setIssueInstructions] = useState<string>('');
  const [issuing, setIssuing] = useState<boolean>(false);
  const [issueError, setIssueError] = useState<string | null>(null);

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      if (!isApiMode || !currentUser) return;
      try {
        const res = await ecnsApi.list(undefined, signal);
        setEcns(res.data || []);
        setError(null);
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'No se pudieron consultar las órdenes de cambio ECN.');
      } finally {
        setLoading(false);
      }
    },
    [isApiMode, currentUser],
  );

  useEffect(() => {
    if (!isApiMode || !currentUser) return;
    void loadProjectsFromApi(currentUser);
    void fetchRfcsFromApi();
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [isApiMode, currentUser, loadProjectsFromApi, fetchRfcsFromApi, loadData]);

  const authorizedPendingRfcs = useMemo(() => {
    return rfcs.filter((r) => r.status === 'AUTORIZADA' && !ecns.some((e) => e.rfc_id === r.id));
  }, [rfcs, ecns]);

  const handleOpenIssue = async (rfcId: string, projectId: string) => {
    setIssueError(null);
    setIssueRfcId(rfcId);
    setIssueProjectId(projectId);
    setSelectedDevId('');
    setIssueInstructions('');
    if (isApiMode) {
      try {
        const res = await ecnsApi.listEligibleDevelopers(projectId);
        const list = res.data || [];
        setDevelopers(list);
        if (list[0]) setSelectedDevId(list[0].id);
      } catch (err: any) {
        setIssueError(err?.message || 'Error al cargar desarrolladores PU-06 del proyecto.');
      }
    }
  };

  const handleSubmitIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!issueRfcId || !selectedDevId || issuing) return;
    setIssueError(null);
    try {
      setIssuing(true);
      const res = await ecnsApi.issueEcn({
        rfcId: issueRfcId,
        assignedDeveloperId: selectedDevId,
        instructions: issueInstructions.trim() || undefined,
      });
      setIssueRfcId('');
      void fetchRfcsFromApi();
      await loadData();
      navigate(`/ecns/${res.data.id}`);
    } catch (err: any) {
      setIssueError(err?.message || 'Error al emitir la orden de cambio ECN.');
    } finally {
      setIssuing(false);
    }
  };

  const effectiveList = useMemo<EcnRecordData[]>(() => {
    if (isApiMode) return ecns;
    return INITIAL_ECNS.map((e) => ({
      id: e.id,
      code: e.code,
      rfc_id: e.rfcId,
      rfc_code: e.rfcCode,
      rfc_title: e.instructions,
      rfc_status: e.status === 'CERRADA' ? 'IMPLEMENTADA' : e.status === 'CANCELADA' ? 'CANCELADA' : 'EN_IMPLEMENTACION',
      rfc_classification: 'CAMBIO_MENOR',
      rfc_priority: 'MEDIA',
      requested_by: '',
      requester_name: 'Solicitante',
      requester_code: 'PU-01',
      project_id: e.projectId,
      project_code: e.projectId,
      project_name: activeProject.name,
      ecs_id: e.affectedEcsId,
      ecs_code: e.affectedEcsCode,
      ecs_name: e.affectedEcsCode,
      ecs_type: 'CODIGO_FUENTE',
      ecs_library: e.status === 'CERRADA' ? 'MAESTRA' : 'TRABAJO',
      ecs_version: '1.0.0',
      ecs_file_path: 'src/module.ts',
      ecs_target_branch: 'master',
      ecs_repo_full_name: null,
      ecs_is_locked: e.status === 'EN_CURSO',
      status: e.status === 'EN_CURSO' ? 'EN_EJECUCION' : (e.status as any),
      issued_by: '',
      issued_by_name: e.authorizers[0] || 'CCB',
      issued_by_code: 'PU-04',
      assigned_developer_id: e.assignedDeveloperId,
      assigned_developer_name: e.assignedDeveloperName,
      assigned_developer_code: 'PU-06',
      issued_at: e.emittedAt,
      closed_at: e.closedAt || null,
      active_lock_id: null,
      active_lock_path: null,
      active_lock_at: null,
      latest_qa_id: null,
      latest_qa_result: null,
      latest_qa_summary: null,
      latest_qa_at: null,
      latest_qa_by_name: null,
      latest_uat_id: null,
      latest_uat_result: null,
      latest_uat_observations: null,
      latest_uat_at: null,
      latest_uat_by_name: null,
    }));
  }, [isApiMode, ecns, activeProject.name]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return effectiveList.filter((item) => {
      if (statusFilter === 'PENDING_SCM') {
        const isPendingCheckout = item.status === 'EMITIDA';
        const isReadyCheckin = item.rfc_status === 'EN_ACEPTACION' && item.latest_qa_result === 'CONFORME' && item.latest_uat_result === 'ACEPTADO';
        const isNeedsRollback = item.latest_qa_result === 'NO_CONFORME' || item.latest_uat_result === 'RECHAZADO';
        if (!isPendingCheckout && !isReadyCheckin && !isNeedsRollback && item.status === 'CERRADA') return false;
      } else if (statusFilter !== 'ALL' && item.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.code.toLowerCase().includes(q) ||
        item.rfc_code.toLowerCase().includes(q) ||
        item.rfc_title.toLowerCase().includes(q) ||
        item.ecs_code.toLowerCase().includes(q) ||
        (item.assigned_developer_name || '').toLowerCase().includes(q)
      );
    });
  }, [effectiveList, search, statusFilter]);

  const canIssueEcn = activeRoleId === 'PU-02' || activeRoleId === 'PU-04';
  const kpis = useMemo(() => {
    return {
      total: effectiveList.length,
      emitted: effectiveList.filter((e) => e.status === 'EMITIDA').length,
      running: effectiveList.filter((e) => e.status === 'EN_EJECUCION').length,
      closed: effectiveList.filter((e) => e.status === 'CERRADA').length,
    };
  }, [effectiveList]);

  if (!currentUser) return null;

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12" data-testid="ecns-directory-view">
      {/* Cabecera */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-upt-border pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded bg-purple-50 text-purple-900 border border-purple-200">
              {mode === 'scm-operations' ? 'Custodia SCM • CU-10 / CU-11 / CU-12 / CU-21' : 'Fase IV • Control de Cambios ECN'}
            </span>
            {isApiMode && (
              <span className="text-[11px] font-mono text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                PostgreSQL Activo
              </span>
            )}
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-upt-primary">
            {mode === 'scm-operations' ? 'Centro de Operaciones SCM (Check-Out / Check-In / Rollback)' : 'Bandeja de Órdenes de Cambio (ECN/ECO)'}
          </h1>
          <p className="text-xs text-upt-muted">
            Trazabilidad operativa desde emisión formal hasta promoción inmutable en Biblioteca Maestra.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <Link
            to="/rfcs"
            className="px-3.5 py-2 rounded-xl border border-upt-border text-xs font-semibold text-upt-text hover:bg-upt-bg transition-colors"
          >
            Bandeja RFCs
          </Link>
          {activeProject?.code && (
            <Link
              to={`/projects/${activeProject.code}/ecs`}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-upt-institutional hover:bg-upt-primary text-white text-xs font-bold transition-colors"
            >
              <FolderGit2 className="w-4 h-4" />
              <span>Catálogo ECS y Líneas Base</span>
            </Link>
          )}
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-white border border-upt-border shadow-2xs">
          <span className="text-[11px] text-upt-muted font-medium">Total Órdenes ECN</span>
          <div className="text-2xl font-bold text-upt-primary font-mono mt-1">{kpis.total}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-blue-200 shadow-2xs">
          <span className="text-[11px] text-blue-800 font-medium">Emitidas (Pend. Check-Out)</span>
          <div className="text-2xl font-bold text-blue-900 font-mono mt-1">{kpis.emitted}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-amber-200 shadow-2xs">
          <span className="text-[11px] text-amber-800 font-medium">En Ejecución / QA / UAT</span>
          <div className="text-2xl font-bold text-amber-900 font-mono mt-1">{kpis.running}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-emerald-200 shadow-2xs">
          <span className="text-[11px] text-emerald-800 font-medium">Cerradas (Check-In Maestra)</span>
          <div className="text-2xl font-bold text-emerald-900 font-mono mt-1">{kpis.closed}</div>
        </div>
      </div>

      {/* RFCs AUTORIZADAS pendientes de emisión ECN */}
      {canIssueEcn && authorizedPendingRfcs.length > 0 && (
        <div className="p-5 rounded-2xl bg-emerald-50/70 border border-emerald-300 space-y-3" data-testid="pending-ecn-rfcs-panel">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-sm text-emerald-950">
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              <span>RFCs Autorizadas Listas para Emisión de Orden ECN ({authorizedPendingRfcs.length})</span>
            </div>
            <span className="text-[11px] font-mono text-emerald-800 bg-white px-2 py-0.5 rounded border border-emerald-200">
              CU-08 • Exclusivo PU-02 / PU-04
            </span>
          </div>

          <div className="space-y-2">
            {authorizedPendingRfcs.map((r) => (
              <div
                key={r.id}
                className="p-3.5 rounded-xl bg-white border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-upt-primary">{r.code}</span>
                    <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[10px] font-bold">
                      {r.classification || 'AUTORIZADA'}
                    </span>
                    <span className="text-[11px] text-upt-muted">{r.projectName}</span>
                  </div>
                  <div className="font-semibold text-upt-text">{r.title}</div>
                </div>
                <button
                  type="button"
                  data-testid={`btn-open-issue-ecn-${r.code}`}
                  onClick={() => handleOpenIssue(r.id, r.projectId)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>Emitir Orden ECN</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal / Panel Inline Emisión ECN */}
      {issueRfcId && (
        <form onSubmit={handleSubmitIssue} className="p-5 rounded-2xl bg-white border-2 border-purple-300 shadow-md space-y-4">
          <div className="flex items-center justify-between border-b border-upt-border pb-3">
            <div>
              <h3 className="text-sm font-bold text-upt-primary">Formalizar Emisión de Orden de Cambio (CU-08)</h3>
              <p className="text-[11px] text-upt-muted">
                Asigne un desarrollador activo PU-06 del proyecto ({projects.find((p) => p.id === issueProjectId)?.code || issueProjectId}).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIssueRfcId('')}
              className="text-xs text-upt-muted hover:text-upt-text font-semibold cursor-pointer"
            >
              Cancelar
            </button>
          </div>

          {issueError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900">{issueError}</div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-1">
              <label className="font-bold text-upt-text block">Desarrollador Asignado (PU-06) *</label>
              <select
                value={selectedDevId}
                onChange={(e) => setSelectedDevId(e.target.value)}
                data-testid="select-ecn-developer"
                className="w-full px-3 py-2 rounded-xl border border-upt-border bg-white text-xs"
                required
              >
                <option value="">-- Seleccione desarrollador --</option>
                {developers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.full_name} ({d.code})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="font-bold text-upt-text block">Instrucciones Operativas (opcional)</label>
              <input
                type="text"
                value={issueInstructions}
                onChange={(e) => setIssueInstructions(e.target.value)}
                placeholder="Directrices de implementación y pruebas locales..."
                className="w-full px-3 py-2 rounded-xl border border-upt-border text-xs"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!selectedDevId || issuing}
              data-testid="btn-confirm-issue-ecn"
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <GitCommit className="w-4 h-4" />
              <span>{issuing ? 'Emitiendo...' : 'Confirmar Emisión ECN (CU-08)'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Filtros y Tabla */}
      <div className="bg-white border border-upt-border rounded-2xl shadow-xs overflow-hidden">
        <div className="p-4 border-b border-upt-border flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between bg-upt-bg/30">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-upt-muted absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por ECN, RFC, ECS o desarrollador..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-upt-border text-xs bg-white focus:outline-none focus:ring-2 focus:ring-upt-bright"
            />
          </div>

          <div className="flex items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-upt-border text-xs bg-white font-medium"
            >
              <option value="ALL">Todos los estados ECN</option>
              <option value="PENDING_SCM">Pendientes Operación SCM (PU-05)</option>
              <option value="EMITIDA">EMITIDA (Lista para Check-Out)</option>
              <option value="EN_EJECUCION">EN_EJECUCION</option>
              <option value="CERRADA">CERRADA (Implementada)</option>
              <option value="CANCELADA">CANCELADA (Rollback)</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="p-10 text-center space-y-2 text-xs text-upt-muted">
            <Clock className="w-6 h-6 mx-auto animate-spin text-upt-secondary" />
            <p>Cargando órdenes ECN desde PostgreSQL...</p>
          </div>
        ) : error ? (
          <div className="p-6 m-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
            <span>{error}</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-xs text-upt-muted space-y-1">
            <p className="font-semibold text-upt-text">No hay órdenes de cambio que coincidan con el filtro.</p>
            <p>Las órdenes ECN se emiten a partir de solicitudes RFC en estado AUTORIZADA.</p>
          </div>
        ) : (
          <div className="divide-y divide-upt-border">
            {filtered.map((ecn) => (
              <div
                key={ecn.id}
                data-testid={`row-ecn-${ecn.code}`}
                className="p-4 hover:bg-upt-bg/30 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-upt-primary bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                      {ecn.code}
                    </span>
                    <Link
                      to={`/rfcs/${ecn.rfc_id}`}
                      className="font-mono text-[11px] font-semibold text-upt-secondary hover:underline"
                    >
                      {ecn.rfc_code} ({ecn.rfc_status})
                    </Link>
                    <span
                      className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                        ecn.status === 'CERRADA'
                          ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                          : ecn.status === 'CANCELADA'
                          ? 'bg-red-50 text-red-900 border-red-200'
                          : ecn.status === 'EN_EJECUCION'
                          ? 'bg-amber-50 text-amber-900 border-amber-200'
                          : 'bg-blue-50 text-blue-900 border-blue-200'
                      }`}
                    >
                      ECN: {ecn.status}
                    </span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200">
                      {ecn.ecs_code} • {ecn.ecs_library} v{ecn.ecs_version}
                    </span>
                    {ecn.ecs_is_locked && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-red-50 text-red-800 border border-red-200">
                        <Lock className="w-3 h-3" /> Lock RN-06
                      </span>
                    )}
                  </div>

                  <div className="text-sm font-bold text-upt-text truncate">{ecn.rfc_title}</div>

                  <div className="flex flex-wrap items-center gap-4 text-[11px] text-upt-muted">
                    <span>Proyecto: <strong className="text-upt-text">{ecn.project_name}</strong></span>
                    <span className="inline-flex items-center gap-1">
                      <UserCheck className="w-3.5 h-3.5 text-upt-secondary" />
                      Dev: <strong className="text-upt-text">{ecn.assigned_developer_name || ecn.assigned_developer_id}</strong>
                    </span>
                    {ecn.latest_qa_result && (
                      <span className={`inline-flex items-center gap-1 font-mono font-semibold ${ecn.latest_qa_result === 'CONFORME' ? 'text-emerald-700' : 'text-red-700'}`}>
                        {ecn.latest_qa_result === 'CONFORME' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                        QA: {ecn.latest_qa_result}
                      </span>
                    )}
                    {ecn.latest_uat_result && (
                      <span className={`inline-flex items-center gap-1 font-mono font-semibold ${ecn.latest_uat_result === 'ACEPTADO' ? 'text-emerald-700' : 'text-red-700'}`}>
                        <ShieldCheck className="w-3.5 h-3.5" />
                        UAT: {ecn.latest_uat_result}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Link
                    to={`/ecns/${ecn.id}`}
                    data-testid={`btn-open-ecn-${ecn.code}`}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-upt-primary hover:bg-upt-primary-hover text-white text-xs font-bold transition-colors"
                  >
                    <span>Gestionar Orden ECN</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
