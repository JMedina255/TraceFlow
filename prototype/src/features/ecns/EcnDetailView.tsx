import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  ExternalLink,
  FolderGit2,
  GitBranch,
  GitCommit,
  GitPullRequest,
  Layers,
  Lock,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  Upload,
} from 'lucide-react';
import { useAuthStore } from '../../store/useAuthStore';
import { useProjectStore } from '../../store/useProjectStore';
import { useRfcStore } from '../../store/useRfcStore';
import { ecnsApi, type EcnDetailData } from '../../services/api/apiClient';
import { traceFlowAdapter } from '../../services/api/apiAdapter';

interface EcnDetailViewProps {
  mode?: 'ecn' | 'qa' | 'uat';
}

function nextPatchSemVer(ver: string): string {
  const parts = ver.split('.').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return '1.1.0';
  return `${parts[0]}.${parts[1] + 1}.0`;
}

export const EcnDetailView: React.FC<EcnDetailViewProps> = ({ mode = 'ecn' }) => {
  const { ecnId, rfcId } = useParams<{ ecnId?: string; rfcId?: string }>();
  const targetLookupId = ecnId || rfcId || '';

  const { currentUser, activeRoleId } = useAuthStore();
  const { loadProjectsFromApi } = useProjectStore();
  const { fetchRfcsFromApi } = useRfcStore();
  const isApiMode = traceFlowAdapter.isApiMode();

  const [ecn, setEcn] = useState<EcnDetailData | null>(null);
  const [loading, setLoading] = useState<boolean>(isApiMode);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Check-Out form (PU-05)
  const [workLibraryPath, setWorkLibraryPath] = useState<string>('');
  const [targetBranch, setTargetBranch] = useState<string>('');
  const [checkoutNotes, setCheckoutNotes] = useState<string>('');

  // Implementation form (PU-06)
  const [implSummary, setImplSummary] = useState<string>('');
  const [implCommitSha, setImplCommitSha] = useState<string>('');
  const [implBranch, setImplBranch] = useState<string>('');
  const [implTests, setImplTests] = useState<string>('');

  // QA form (PU-07)
  const [qaResult, setQaResult] = useState<'CONFORME' | 'NO_CONFORME'>('CONFORME');
  const [qaSummary, setQaSummary] = useState<string>('');
  const [qaReturnToDev, setQaReturnToDev] = useState<boolean>(true);

  // UAT form (PU-01)
  const [uatResult, setUatResult] = useState<'ACEPTADO' | 'RECHAZADO'>('ACEPTADO');
  const [uatObs, setUatObs] = useState<string>('');
  const [uatReturnToDev, setUatReturnToDev] = useState<boolean>(true);

  // Check-In form (PU-05)
  const [checkInVersion, setCheckInVersion] = useState<string>('');
  const [checkInMessage, setCheckInMessage] = useState<string>('');

  // Rollback form (PU-05)
  const [showRollback, setShowRollback] = useState<boolean>(false);
  const [rollbackReason, setRollbackReason] = useState<string>('');

  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      if (!isApiMode || !targetLookupId || !currentUser) return;
      try {
        const res = await ecnsApi.getById(targetLookupId, signal);
        const d = res.data;
        setEcn(d);
        setWorkLibraryPath((prev) => prev || `work/${d.code.toLowerCase()}/${d.ecs_file_path}`);
        setTargetBranch((prev) => prev || d.ecs_target_branch || 'traceflow-mvp');
        setImplBranch((prev) => prev || d.ecs_target_branch || 'traceflow-mvp');
        setCheckInVersion((prev) => prev || nextPatchSemVer(d.ecs_version));
        setCheckInMessage((prev) => prev || `${d.code}: promoción controlada tras QA + UAT`);
        setError(null);
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'No se pudo cargar la orden de cambio ECN.');
      } finally {
        setLoading(false);
      }
    },
    [isApiMode, targetLookupId, currentUser],
  );

  useEffect(() => {
    if (!isApiMode || !currentUser) return;
    void loadProjectsFromApi(currentUser);
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [isApiMode, currentUser, loadProjectsFromApi, refresh]);

  const runAction = async (fn: () => Promise<{ message: string; data: EcnDetailData }>) => {
    setActionError(null);
    setActionSuccess(null);
    try {
      setSubmitting(true);
      const res = await fn();
      setEcn(res.data);
      setActionSuccess(res.message);
      void fetchRfcsFromApi();
    } catch (err: any) {
      setActionError(err?.message || 'Error al procesar operación sobre la ECN.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!currentUser) return null;

  if (loading && !ecn) {
    return (
      <div className="max-w-5xl mx-auto py-16 text-center space-y-3">
        <Clock className="w-8 h-8 mx-auto animate-spin text-upt-secondary" />
        <p className="text-sm font-semibold text-upt-primary">Cargando orden ECN y trazabilidad GitHub...</p>
      </div>
    );
  }

  if (error || !ecn) {
    return (
      <div className="max-w-4xl mx-auto py-12 px-4 space-y-4">
        <div className="p-6 rounded-2xl bg-red-50 border border-red-200 text-red-900 space-y-2">
          <div className="flex items-center gap-2 font-bold text-sm">
            <AlertTriangle className="w-5 h-5 text-red-600" />
            <span>Orden de Cambio no disponible</span>
          </div>
          <p className="text-xs">{error || `No se encontró la orden para '${targetLookupId}'.`}</p>
        </div>
        <Link to="/ecns" className="inline-flex items-center gap-2 text-xs font-semibold text-upt-primary hover:underline">
          <ArrowLeft className="w-4 h-4" /> Volver a Bandeja ECN
        </Link>
      </div>
    );
  }

  const isQaConformed = ecn.latest_qa_result === 'CONFORME';
  const isUatAccepted = ecn.latest_uat_result === 'ACEPTADO';
  const isReadyCheckIn =
    ecn.status === 'EN_EJECUCION' &&
    ecn.rfc_status === 'EN_ACEPTACION' &&
    isQaConformed &&
    isUatAccepted;
  const isRejectedPendingRollback =
    ecn.status === 'EN_EJECUCION' &&
    (ecn.latest_qa_result === 'NO_CONFORME' || ecn.latest_uat_result === 'RECHAZADO');
  const isDevOwner = currentUser.id === ecn.assigned_developer_id;
  const isRequesterOwner = currentUser.id === ecn.requested_by;
  const isQaSodViolation = currentUser.id === ecn.assigned_developer_id || currentUser.id === ecn.requested_by;
  const gh = ecn.github_evidence;

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-16" data-testid="ecn-detail-view">
      {/* Navegación superior */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/ecns" className="inline-flex items-center gap-2 text-xs font-semibold text-upt-secondary hover:text-upt-primary">
          <ArrowLeft className="w-4 h-4" />
          <span>Volver a Bandeja de Órdenes ECN</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={`/rfcs/${ecn.rfc_id}`}
            data-testid="link-ecn-to-rfc"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-upt-border bg-white hover:bg-upt-bg text-xs font-semibold text-upt-text"
          >
            <span>Expediente {ecn.rfc_code}</span>
          </Link>
          <Link
            to={`/projects/${ecn.project_code}/ecs/${ecn.ecs_id}`}
            data-testid="link-ecn-to-ecs"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-semibold text-upt-primary"
          >
            <FolderGit2 className="w-3.5 h-3.5" />
            <span>Ficha ECS y Líneas Base</span>
          </Link>
        </div>
      </div>

      {/* Cabecera ECN + Lock RN-06 */}
      <div className="p-6 rounded-2xl bg-white border border-upt-border shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 border-b border-upt-border pb-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-extrabold px-2.5 py-0.5 rounded bg-purple-50 text-purple-900 border border-purple-200">
                {ecn.code}
              </span>
              <span
                data-testid="badge-ecn-status"
                className={`font-mono text-xs font-bold px-2.5 py-0.5 rounded-full border ${
                  ecn.status === 'CERRADA'
                    ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                    : ecn.status === 'CANCELADA'
                    ? 'bg-red-50 text-red-900 border-red-300'
                    : ecn.status === 'EN_EJECUCION'
                    ? 'bg-amber-50 text-amber-900 border-amber-300'
                    : 'bg-blue-50 text-blue-900 border-blue-300'
                }`}
              >
                Orden: {ecn.status}
              </span>
              <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-800 border border-slate-200" data-testid="badge-rfc-status">
                RFC: {ecn.rfc_status}
              </span>
              {mode !== 'ecn' && (
                <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-900 border border-indigo-200">
                  Vista Focalizada: {mode.toUpperCase()}
                </span>
              )}
            </div>
            <h1 className="text-xl font-bold text-upt-primary">{ecn.rfc_title}</h1>
          </div>

          <div className="text-left md:text-right font-mono text-xs space-y-1 shrink-0">
            <div className="text-upt-muted">
              Emitida por: <strong className="text-upt-text">{ecn.issued_by_name}</strong>
            </div>
            <div className="text-upt-muted">
              {new Date(ecn.issued_at).toLocaleString('es-PE')}
            </div>
          </div>
        </div>

        {/* Estado ECS + Biblioteca + Lock */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-upt-bg/60 border border-upt-border">
            <span className="text-[11px] text-upt-muted block">ECS Autorizado:</span>
            <span className="font-mono font-bold text-upt-primary block">{ecn.ecs_code}</span>
            <span className="text-[11px] text-upt-text-secondary truncate block">{ecn.ecs_name}</span>
          </div>
          <div className="p-3 rounded-xl bg-upt-bg/60 border border-upt-border">
            <span className="text-[11px] text-upt-muted block">Biblioteca y Versión:</span>
            <span className="font-mono font-bold text-sm text-upt-text block" data-testid="ecs-library-version">
              {ecn.ecs_library} • v{ecn.ecs_version}
            </span>
            <span className="text-[10px] font-mono text-upt-muted truncate block">{ecn.ecs_file_path}</span>
          </div>
          <div className="p-3 rounded-xl bg-upt-bg/60 border border-upt-border">
            <span className="text-[11px] text-upt-muted block">Desarrollador Asignado (PU-06):</span>
            <span className="font-bold text-upt-text block">{ecn.assigned_developer_name || ecn.assigned_developer_id}</span>
            <span className="text-[10px] font-mono text-upt-muted">Rama: {ecn.ecs_target_branch || 'master'}</span>
          </div>
          <div className={`p-3 rounded-xl border ${ecn.ecs_is_locked ? 'bg-red-50 border-red-200' : 'bg-emerald-50 border-emerald-200'}`}>
            <span className="text-[11px] font-semibold block">Bloqueo Sincronización (RN-06):</span>
            <span className="font-mono font-bold text-xs flex items-center gap-1.5 mt-0.5">
              {ecn.ecs_is_locked ? <Lock className="w-3.5 h-3.5 text-red-700" /> : <Unlock className="w-3.5 h-3.5 text-emerald-700" />}
              <span>{ecn.ecs_is_locked ? 'BLOQUEO ACTIVO' : 'LIBERADO'}</span>
            </span>
            <span className="text-[10px] font-mono text-upt-muted truncate block">
              {ecn.active_lock_path || (ecn.status === 'CERRADA' ? 'Liberado por CHECK_IN' : 'Sin lock activo')}
            </span>
          </div>
        </div>
      </div>

      {/* Banners resultado */}
      {actionError && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 flex items-center gap-2 font-medium">
          <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}
      {actionSuccess && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2 font-medium">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {/* ===================================================================== */}
      {/* ETAPA ACTIVA DEL FLUJO SCM (RFC-04 / RFC-06) */}
      {/* ===================================================================== */}

      {/* 1. CHECK-OUT (CU-10 + CU-11) */}
      {ecn.status === 'EMITIDA' && (
        <div className="p-6 rounded-2xl bg-white border-2 border-blue-300 shadow-xs space-y-4" data-testid="panel-checkout">
          <div className="flex items-center justify-between border-b border-upt-border pb-3">
            <div>
              <h2 className="text-base font-bold text-upt-primary">1. Check-Out hacia Biblioteca de Trabajo y Bloqueo RN-06</h2>
              <p className="text-xs text-upt-muted">CU-10 / CU-11 • Exclusivo Bibliotecario SCM (PU-05)</p>
            </div>
            <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded bg-blue-50 text-blue-900 border border-blue-200">
              PU-05 Custodio
            </span>
          </div>

          {activeRoleId === 'PU-05' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(() =>
                  ecnsApi.checkOut(ecn.id, {
                    workLibraryPath,
                    targetBranch: targetBranch.trim() || undefined,
                    notes: checkoutNotes.trim() || undefined,
                  }),
                );
              }}
              className="space-y-4 text-xs"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="font-bold text-upt-text block">Ruta Biblioteca de Trabajo *</label>
                  <input
                    type="text"
                    value={workLibraryPath}
                    onChange={(e) => setWorkLibraryPath(e.target.value)}
                    data-testid="input-checkout-path"
                    className="w-full px-3 py-2 rounded-xl border border-upt-border font-mono text-xs"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-upt-text block">Rama Git de Implementación</label>
                  <input
                    type="text"
                    value={targetBranch}
                    onChange={(e) => setTargetBranch(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-upt-border font-mono text-xs"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="font-bold text-upt-text block">Notas de Custodia Check-Out</label>
                <input
                  type="text"
                  value={checkoutNotes}
                  onChange={(e) => setCheckoutNotes(e.target.value)}
                  placeholder="Aislamiento en biblioteca de trabajo autorizado..."
                  className="w-full px-3 py-2 rounded-xl border border-upt-border text-xs"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submitting}
                  data-testid="btn-ecn-checkout"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-upt-institutional hover:bg-upt-primary text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <Lock className="w-4 h-4" />
                  <span>{submitting ? 'Ejecutando...' : 'Ejecutar Check-Out + Bloqueo RN-06'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 text-xs text-blue-950">
              Pendiente de Check-Out e imposición de bloqueo exclusivo por el <strong>Bibliotecario SCM (PU-05)</strong>. Su rol actual es <strong>{activeRoleId}</strong>.
            </div>
          )}
        </div>
      )}

      {/* 2. ESPACIO DE TRABAJO DE IMPLEMENTACIÓN (CU-14 / PU-06) */}
      {ecn.status === 'EN_EJECUCION' && ecn.rfc_status === 'EN_IMPLEMENTACION' && (
        <div className="p-6 rounded-2xl bg-white border-2 border-amber-300 shadow-xs space-y-4" data-testid="panel-implementation">
          <div className="flex items-center justify-between border-b border-upt-border pb-3">
            <div>
              <h2 className="text-base font-bold text-upt-primary">2. Espacio de Trabajo de Implementación (Biblioteca TRABAJO &rarr; SOPORTE)</h2>
              <p className="text-xs text-upt-muted">CU-14 / CU-15 • Exclusivo Desarrollador Asignado ({ecn.assigned_developer_name})</p>
            </div>
            <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200">
              PU-06 Implementación
            </span>
          </div>

          {ecn.latest_qa_result === 'NO_CONFORME' && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-950">
              <strong>Observación QA Previa (NO_CONFORME):</strong> {ecn.latest_qa_summary} — Corrija y vuelva a promover a Biblioteca de Soporte.
            </div>
          )}
          {ecn.latest_uat_result === 'RECHAZADO' && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-950">
              <strong>Observación UAT Previa (RECHAZADO):</strong> {ecn.latest_uat_observations} — Corrija y reenvíe a verificación QA.
            </div>
          )}

          {activeRoleId === 'PU-06' && isDevOwner ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(() =>
                  ecnsApi.submitImplementation(ecn.id, {
                    summary: implSummary,
                    commitSha: implCommitSha.trim() || undefined,
                    branchName: implBranch.trim() || undefined,
                    unitTestsSummary: implTests.trim() || undefined,
                  }),
                );
              }}
              className="space-y-4 text-xs"
            >
              <div className="space-y-1">
                <label className="font-bold text-upt-text block">Resumen Técnico de Modificaciones Realizadas *</label>
                <textarea
                  rows={3}
                  value={implSummary}
                  onChange={(e) => setImplSummary(e.target.value)}
                  data-testid="input-impl-summary"
                  placeholder="Describa los cambios implementados en biblioteca de trabajo y resultados de pruebas unitarias..."
                  className="w-full px-3 py-2 rounded-xl border border-upt-border text-xs"
                  required
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <label className="font-bold text-upt-text block">Commit SHA GitHub (opcional)</label>
                  <input
                    type="text"
                    value={implCommitSha}
                    onChange={(e) => setImplCommitSha(e.target.value)}
                    data-testid="input-impl-commit"
                    placeholder="sha1 (7..40 hex)"
                    className="w-full px-3 py-2 rounded-xl border border-upt-border font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-upt-text block">Rama Git</label>
                  <input
                    type="text"
                    value={implBranch}
                    onChange={(e) => setImplBranch(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-upt-border font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-upt-text block">Pruebas Unitarias Locales</label>
                  <input
                    type="text"
                    value={implTests}
                    onChange={(e) => setImplTests(e.target.value)}
                    placeholder="Ej. 14/14 unit tests pass"
                    className="w-full px-3 py-2 rounded-xl border border-upt-border text-xs"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submitting || implSummary.trim().length < 10}
                  data-testid="btn-ecn-submit-impl"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-4 h-4" />
                  <span>{submitting ? 'Enviando...' : 'Entregar a Biblioteca Soporte para QA (CU-14)'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-amber-950">
              Implementación asignada exclusivamente al desarrollador <strong>{ecn.assigned_developer_name}</strong> (`PU-06`).
            </div>
          )}
        </div>
      )}

      {/* 3. PANEL CERTIFICACIÓN QA (CU-17 / PU-07) */}
      {ecn.status === 'EN_EJECUCION' && ecn.rfc_status === 'EN_PRUEBAS' && (
        <div className="p-6 rounded-2xl bg-white border-2 border-indigo-300 shadow-xs space-y-4" data-testid="panel-qa">
          <div className="flex items-center justify-between border-b border-upt-border pb-3">
            <div>
              <h2 className="text-base font-bold text-upt-primary">3. Verificación y Certificación de Calidad QA (Biblioteca SOPORTE)</h2>
              <p className="text-xs text-upt-muted">CU-17 • Exclusivo Responsable de Calidad QA (PU-07) • SoD-02 activo</p>
            </div>
            <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded bg-indigo-50 text-indigo-900 border border-indigo-200">
              PU-07 QA
            </span>
          </div>

          {activeRoleId === 'PU-07' ? (
            isQaSodViolation ? (
              <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-red-700 shrink-0" />
                <span>Incompatibilidad SoD-02: No puede certificar en QA una orden donde participa como desarrollador o solicitante.</span>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAction(() =>
                    ecnsApi.submitQa(ecn.id, {
                      result: qaResult,
                      testSuiteSummary: qaSummary,
                      returnToDev: qaResult === 'NO_CONFORME' ? qaReturnToDev : undefined,
                    }),
                  );
                }}
                className="space-y-4 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className={`p-3.5 rounded-xl border cursor-pointer flex items-center gap-2.5 ${qaResult === 'CONFORME' ? 'bg-emerald-50 border-emerald-400 font-bold' : 'bg-white border-upt-border'}`}>
                    <input type="radio" name="qaResult" value="CONFORME" checked={qaResult === 'CONFORME'} onChange={() => setQaResult('CONFORME')} />
                    <span>CONFORME (Derivar a Aceptación UAT)</span>
                  </label>
                  <label className={`p-3.5 rounded-xl border cursor-pointer flex items-center gap-2.5 ${qaResult === 'NO_CONFORME' ? 'bg-red-50 border-red-400 font-bold' : 'bg-white border-upt-border'}`}>
                    <input type="radio" name="qaResult" value="NO_CONFORME" checked={qaResult === 'NO_CONFORME'} onChange={() => setQaResult('NO_CONFORME')} />
                    <span>NO_CONFORME (Rechazo técnico / corrección)</span>
                  </label>
                </div>

                {qaResult === 'NO_CONFORME' && (
                  <label className="flex items-center gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 font-semibold cursor-pointer">
                    <input type="checkbox" checked={qaReturnToDev} onChange={(e) => setQaReturnToDev(e.target.checked)} />
                    <span>Retornar al desarrollador (TRABAJO / EN_IMPLEMENTACION). Desmarcar para exigir Rollback obligatorio RN-08.</span>
                  </label>
                )}

                <div className="space-y-1">
                  <label className="font-bold text-upt-text block">Resumen de Pruebas de Integración y Regresión QA *</label>
                  <textarea
                    rows={3}
                    value={qaSummary}
                    onChange={(e) => setQaSummary(e.target.value)}
                    data-testid="input-qa-summary"
                    placeholder="Detalle suite ejecutada en Biblioteca de Soporte, casos aprobados o defectos observados..."
                    className="w-full px-3 py-2 rounded-xl border border-upt-border text-xs"
                    required
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={submitting || qaSummary.trim().length < 10}
                    data-testid="btn-ecn-submit-qa"
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    <Activity className="w-4 h-4" />
                    <span>{submitting ? 'Registrando...' : 'Emitir Dictamen QA (CU-17)'}</span>
                  </button>
                </div>
              </form>
            )
          ) : (
            <div className="p-4 rounded-xl bg-indigo-50/70 border border-indigo-200 text-xs text-indigo-950">
              Pendiente de certificación técnica QA por un especialista con perfil <strong>PU-07</strong> en Biblioteca de Soporte.
            </div>
          )}
        </div>
      )}

      {/* 4. PANEL ACEPTACIÓN UAT (CU-29 / PU-01) */}
      {ecn.status === 'EN_EJECUCION' && ecn.rfc_status === 'EN_ACEPTACION' && !isUatAccepted && (
        <div className="p-6 rounded-2xl bg-white border-2 border-teal-300 shadow-xs space-y-4" data-testid="panel-uat">
          <div className="flex items-center justify-between border-b border-upt-border pb-3">
            <div>
              <h2 className="text-base font-bold text-upt-primary">4. Aceptación Formal de Usuario (UAT)</h2>
              <p className="text-xs text-upt-muted">CU-29 • Exclusivo Solicitante Original ({ecn.requester_name})</p>
            </div>
            <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded bg-teal-50 text-teal-900 border border-teal-200">
              PU-01 Solicitante
            </span>
          </div>

          {activeRoleId === 'PU-01' && isRequesterOwner ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(() =>
                  ecnsApi.submitUat(ecn.id, {
                    result: uatResult,
                    observations: uatObs,
                    returnToDev: uatResult === 'RECHAZADO' ? uatReturnToDev : undefined,
                  }),
                );
              }}
              className="space-y-4 text-xs"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className={`p-3.5 rounded-xl border cursor-pointer flex items-center gap-2.5 ${uatResult === 'ACEPTADO' ? 'bg-emerald-50 border-emerald-400 font-bold' : 'bg-white border-upt-border'}`}>
                  <input type="radio" name="uatResult" value="ACEPTADO" checked={uatResult === 'ACEPTADO'} onChange={() => setUatResult('ACEPTADO')} />
                  <span>ACEPTADO (Habilitar Check-In a Biblioteca Maestra)</span>
                </label>
                <label className={`p-3.5 rounded-xl border cursor-pointer flex items-center gap-2.5 ${uatResult === 'RECHAZADO' ? 'bg-red-50 border-red-400 font-bold' : 'bg-white border-upt-border'}`}>
                  <input type="radio" name="uatResult" value="RECHAZADO" checked={uatResult === 'RECHAZADO'} onChange={() => setUatResult('RECHAZADO')} />
                  <span>RECHAZADO (No cumple criterios de aceptación)</span>
                </label>
              </div>

              {uatResult === 'RECHAZADO' && (
                <label className="flex items-center gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 font-semibold cursor-pointer">
                  <input type="checkbox" checked={uatReturnToDev} onChange={(e) => setUatReturnToDev(e.target.checked)} />
                  <span>Permitir retorno al flujo de corrección (EN_IMPLEMENTACION). Desmarcar para cierre con Rollback RN-08.</span>
                </label>
              )}

              <div className="space-y-1">
                <label className="font-bold text-upt-text block">Observaciones del Acta UAT *</label>
                <textarea
                  rows={3}
                  value={uatObs}
                  onChange={(e) => setUatObs(e.target.value)}
                  data-testid="input-uat-obs"
                  placeholder="Consigne conformidad de criterios funcionales o motivo de rechazo UAT..."
                  className="w-full px-3 py-2 rounded-xl border border-upt-border text-xs"
                  required
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submitting || uatObs.trim().length < 10}
                  data-testid="btn-ecn-submit-uat"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{submitting ? 'Suscribiendo...' : 'Suscribir Aceptación UAT (CU-29)'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="p-4 rounded-xl bg-teal-50/70 border border-teal-200 text-xs text-teal-950">
              QA Conforme emitido. Pendiente de suscripción del acta UAT por el solicitante titular <strong>{ecn.requester_name}</strong> (`PU-01`).
            </div>
          )}
        </div>
      )}

      {/* 5. CHECK-IN A BIBLIOTECA MAESTRA Y CIERRE RFC (CU-12 / PU-05) */}
      {isReadyCheckIn && (
        <div className="p-6 rounded-2xl bg-white border-2 border-emerald-400 shadow-xs space-y-4" data-testid="panel-checkin">
          <div className="flex items-center justify-between border-b border-upt-border pb-3">
            <div>
              <h2 className="text-base font-bold text-emerald-950">5. Check-In a Biblioteca Maestra y Cierre Formal (CU-12)</h2>
              <p className="text-xs text-emerald-800">Doble conformidad QA CONFORME + UAT ACEPTADO verificada • Exclusivo Bibliotecario SCM (PU-05)</p>
            </div>
            <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-300">
              PU-05 Check-In
            </span>
          </div>

          {activeRoleId === 'PU-05' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(() =>
                  ecnsApi.checkIn(ecn.id, {
                    versionNumber: checkInVersion.trim(),
                    commitMessage: checkInMessage.trim(),
                  }),
                );
              }}
              className="space-y-4 text-xs"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="font-bold text-upt-text block">Nueva Versión SemVer (actual: v{ecn.ecs_version}) *</label>
                  <input
                    type="text"
                    value={checkInVersion}
                    onChange={(e) => setCheckInVersion(e.target.value)}
                    data-testid="input-checkin-version"
                    className="w-full px-3 py-2 rounded-xl border border-upt-border font-mono text-xs"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-upt-text block">Mensaje de Promoción a Maestra *</label>
                  <input
                    type="text"
                    value={checkInMessage}
                    onChange={(e) => setCheckInMessage(e.target.value)}
                    data-testid="input-checkin-message"
                    className="w-full px-3 py-2 rounded-xl border border-upt-border text-xs"
                    required
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submitting}
                  data-testid="btn-ecn-checkin"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{submitting ? 'Cerrando...' : 'Ejecutar Check-In a MAESTRA y Cerrar RFC (IMPLEMENTADA)'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950">
              Doble conformidad QA + UAT completada. Pendiente de ejecución de <strong>Check-In a Biblioteca Maestra</strong> y liberación del bloqueo RN-06 por el Bibliotecario SCM (`PU-05`).
            </div>
          )}
        </div>
      )}

      {/* ROLLBACK OBLIGATORIO (CU-21 / CU-22 / RN-08) */}
      {['EMITIDA', 'EN_EJECUCION'].includes(ecn.status) && activeRoleId === 'PU-05' && (
        <div className="p-5 rounded-2xl bg-red-50/40 border border-red-200 space-y-3" data-testid="panel-rollback">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-red-950">
              <RotateCcw className="w-4 h-4 text-red-700" />
              <span>Reversión y Cancelación Formal de Orden (CU-21 / CU-22 / RN-08)</span>
            </div>
            <button
              type="button"
              onClick={() => setShowRollback(!showRollback)}
              data-testid="btn-toggle-rollback"
              className="text-xs font-bold text-red-800 hover:underline cursor-pointer"
            >
              {showRollback ? 'Ocultar Rollback' : isRejectedPendingRollback ? 'Ejecutar Rollback Obligatorio (RN-08)' : 'Abrir Rollback'}
            </button>
          </div>
          {showRollback && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(() => ecnsApi.rollback(ecn.id, { reason: rollbackReason, restoreLibrary: 'MAESTRA' }));
              }}
              className="space-y-3 text-xs pt-2 border-t border-red-200"
            >
              <textarea
                rows={2}
                value={rollbackReason}
                onChange={(e) => setRollbackReason(e.target.value)}
                data-testid="input-rollback-reason"
                placeholder="Motivo normativo de reversión en Biblioteca de Trabajo y cancelación (mín. 10 caracteres)..."
                className="w-full px-3 py-2 rounded-xl border border-red-300 bg-white text-xs"
                required
              />
              <button
                type="submit"
                disabled={submitting || rollbackReason.trim().length < 10}
                data-testid="btn-ecn-rollback"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Ejecutar Rollback y Cancelar ECN</span>
              </button>
            </form>
          )}
        </div>
      )}

      {/* RESUMEN DE CIERRE E INTEGRACIÓN CU-20 */}
      {ecn.status === 'CERRADA' && (
        <div className="p-6 rounded-2xl bg-emerald-50/70 border-2 border-emerald-300 space-y-4" data-testid="panel-ecn-closure">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-emerald-200 pb-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-6 h-6 text-emerald-700" />
              <div>
                <h2 className="text-base font-bold text-emerald-950">Cierre Formal Exitoso — Solicitud IMPLEMENTADA</h2>
                <p className="text-xs text-emerald-800">Versión v{ecn.ecs_version} promovida a Biblioteca MAESTRA y bloqueo RN-06 liberado.</p>
              </div>
            </div>
            <Link
              to={`/projects/${ecn.project_code}/ecs`}
              data-testid="btn-closure-baselines"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-colors"
            >
              <Layers className="w-4 h-4" />
              <span>Congelar / Consultar Líneas Base (CU-20)</span>
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="p-3.5 rounded-xl bg-white border border-emerald-200 space-y-1">
              <span className="font-bold text-emerald-950 block">Versiones Inmutables de {ecn.ecs_code}:</span>
              {ecn.ecs_versions.slice(0, 3).map((v) => (
                <div key={v.id} className="font-mono text-[11px] flex items-center justify-between border-t border-slate-100 pt-1">
                  <span><strong>v{v.version_number}</strong> ({v.storage_status})</span>
                  <span className="text-upt-muted truncate max-w-[180px]" title={v.sha256_checksum}>{v.sha256_checksum.slice(0, 14)}...</span>
                </div>
              ))}
            </div>
            <div className="p-3.5 rounded-xl bg-white border border-emerald-200 space-y-1">
              <span className="font-bold text-emerald-950 block">Líneas Base del Proyecto ({ecn.baselines.length}):</span>
              {ecn.baselines.length === 0 ? (
                <p className="text-upt-muted">Sin líneas base congeladas aún. El Bibliotecario PU-05 puede congelar CU-20 desde Gestión de Configuración.</p>
              ) : (
                ecn.baselines.slice(0, 3).map((b) => (
                  <div key={b.id} className="font-mono text-[11px] flex items-center justify-between border-t border-slate-100 pt-1">
                    <span><strong>{b.code}</strong> ({b.version_label})</span>
                    <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-900">{b.status}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* RFC-05: EVIDENCIAS DE IMPLEMENTACIÓN GITHUB (CORRELACIÓN GIT-07) */}
      {/* ===================================================================== */}
      <div className="p-6 rounded-2xl bg-white border border-upt-border shadow-xs space-y-4" data-testid="panel-github-evidence">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-upt-border pb-3">
          <div>
            <h2 className="text-base font-bold text-upt-primary flex items-center gap-2">
              <GitBranch className="w-5 h-5 text-upt-secondary" />
              <span>Evidencias de Implementación GitHub (Correlación GIT-07)</span>
            </h2>
            <p className="text-xs text-upt-muted">
              Repositorio: <strong className="font-mono">{gh.repositoryFullName || 'No vinculado'}</strong> &bull; Estado remoto: <strong className="font-mono">{gh.remoteStatus}</strong>
            </p>
          </div>
          <span className="text-[11px] font-mono font-semibold px-2.5 py-1 rounded bg-blue-50 text-blue-900 border border-blue-200">
            Commits remotos NO auto-autorizan ECS
          </span>
        </div>

        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-800">
          <strong>Política de Integridad (RFC-05 / RN-02):</strong> {gh.policyInvariant.note}
          {gh.remoteWarning && <div className="text-amber-800 mt-1">Aviso remoto: {gh.remoteWarning}</div>}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {/* Eventos Autorizados correlacionados */}
          <div className="p-4 rounded-xl bg-emerald-50/40 border border-emerald-200 space-y-2">
            <span className="font-bold text-emerald-950 block">Evidencias Autorizadas Correlacionadas ({gh.authorizedEvents.length})</span>
            {gh.authorizedEvents.length === 0 ? (
              <p className="text-upt-muted text-[11px]">No hay entregas push/pull_request correlacionadas con {ecn.code} / {ecn.rfc_code}.</p>
            ) : (
              gh.authorizedEvents.map((ev) => (
                <div key={ev.id} className="p-2.5 rounded-lg bg-white border border-emerald-200 space-y-1">
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="font-bold text-emerald-900 inline-flex items-center gap-1">
                      {ev.event_type === 'pull_request' ? <GitPullRequest className="w-3.5 h-3.5" /> : <GitCommit className="w-3.5 h-3.5" />}
                      {ev.event_type.toUpperCase()} {ev.pr_number ? `#${ev.pr_number}` : ''}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 font-bold">{ev.correlation_status}</span>
                  </div>
                  <div className="text-[11px] text-upt-text font-medium">{ev.commit_message || ev.git_ref}</div>
                  <div className="flex items-center justify-between font-mono text-[10px] text-upt-muted">
                    <span>SHA: {ev.after_sha ? ev.after_sha.slice(0, 12) : '--'} • Rama: {ev.branch || '--'}</span>
                    {ev.commit_url && (
                      <a href={ev.commit_url} target="_blank" rel="noreferrer" className="text-upt-secondary hover:underline inline-flex items-center gap-0.5">
                        GitHub <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Cambios Fuera de Banda / Remote Commits */}
          <div className="p-4 rounded-xl bg-amber-50/40 border border-amber-200 space-y-2">
            <span className="font-bold text-amber-950 block">Cambios Fuera de Banda y Alertas ({gh.outOfBandEvents.length})</span>
            {gh.outOfBandEvents.length === 0 ? (
              <p className="text-upt-muted text-[11px]">Cero entregas fuera de banda o rechazadas en el repositorio.</p>
            ) : (
              gh.outOfBandEvents.map((ev) => (
                <div key={ev.id} className="p-2.5 rounded-lg bg-white border border-red-200 space-y-1">
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="font-bold text-red-900">{ev.event_type.toUpperCase()}</span>
                    <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-900 font-bold">{ev.correlation_status}</span>
                  </div>
                  <div className="text-[11px] text-upt-text">{ev.commit_message || ev.git_ref}</div>
                  <div className="font-mono text-[10px] text-upt-muted">SHA: {ev.after_sha ? ev.after_sha.slice(0, 12) : '--'}</div>
                </div>
              ))
            )}

            {gh.remoteCommits.length > 0 && (
              <div className="pt-2 border-t border-amber-200 space-y-1">
                <span className="font-bold text-[11px] text-upt-primary block">Últimos commits en {gh.targetBranch || 'rama'} (solo lectura):</span>
                {gh.remoteCommits.slice(0, 3).map((c) => (
                  <div key={c.sha} className="font-mono text-[10px] text-upt-text-secondary flex items-center justify-between gap-2">
                    <span className="truncate">{c.sha.slice(0, 8)} — {c.message}</span>
                    {c.htmlUrl && (
                      <a href={c.htmlUrl} target="_blank" rel="noreferrer" className="text-upt-secondary hover:underline shrink-0">
                        Ver
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Historial QA / UAT / Auditoría */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="p-5 rounded-2xl bg-white border border-upt-border space-y-3">
          <h3 className="font-bold text-upt-primary">Historial QA ({ecn.qa_certifications.length}) & UAT ({ecn.uat_acceptances.length})</h3>
          {ecn.qa_certifications.map((q) => (
            <div key={q.id} className="p-3 rounded-xl bg-upt-bg/50 border border-upt-border space-y-1">
              <div className="flex items-center justify-between font-mono text-[11px]">
                <strong className={q.result === 'CONFORME' ? 'text-emerald-800' : 'text-red-800'}>QA: {q.result}</strong>
                <span className="text-upt-muted">{q.certified_by_name}</span>
              </div>
              <p className="text-upt-text-secondary">{q.test_suite_summary}</p>
            </div>
          ))}
          {ecn.uat_acceptances.map((u) => (
            <div key={u.id} className="p-3 rounded-xl bg-blue-50/40 border border-blue-200 space-y-1">
              <div className="flex items-center justify-between font-mono text-[11px]">
                <strong className={u.result === 'ACEPTADO' ? 'text-emerald-800' : 'text-red-800'}>UAT: {u.result}</strong>
                <span className="text-upt-muted">{u.accepted_by_name}</span>
              </div>
              <p className="text-upt-text-secondary">{u.observations}</p>
            </div>
          ))}
          {ecn.qa_certifications.length === 0 && ecn.uat_acceptances.length === 0 && (
            <p className="text-upt-muted">Aún no se han registrado dictámenes QA o actas UAT para esta orden.</p>
          )}
        </div>

        <div className="p-5 rounded-2xl bg-white border border-upt-border space-y-3">
          <h3 className="font-bold text-upt-primary">Trazabilidad y Eventos Auditoría ({ecn.history.length})</h3>
          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {ecn.history.map((h) => (
              <div key={h.id} className="p-2.5 rounded-xl bg-upt-bg/40 border border-upt-border font-mono text-[11px] space-y-0.5">
                <div className="flex items-center justify-between">
                  <strong className="text-upt-primary">{h.operation}</strong>
                  <span className="text-upt-muted">{h.actor_role} • #{String(h.sequence_number)}</span>
                </div>
                <div className="text-upt-text-secondary">{h.actor_name || 'Sistema'} — {new Date(h.timestamp).toLocaleString('es-PE')}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
