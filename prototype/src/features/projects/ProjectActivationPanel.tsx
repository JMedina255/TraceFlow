import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  FilePlus2,
  FolderGit2,
  RefreshCw,
  Rocket,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { AdminModal } from '../../components/common/AdminModal';
import { projectsApi, TraceFlowApiError } from '../../services/api/apiClient';
import type {
  ActivateProjectReceipt,
  ActivationCheckItem,
  ActivationEligibilityData,
  ProjectRecord,
  ProjectSetupProgress,
} from '../../services/api/apiClient';
import { useAuthStore } from '../../store/useAuthStore';
import { useProjectStore } from '../../store/useProjectStore';
import { ProjectWizardSteps } from './ProjectWizardSteps';

interface ProjectActivationPanelProps {
  project: ProjectRecord;
  setup: ProjectSetupProgress | null;
  canManageActivation: boolean;
  wizard?: boolean;
  onActivated?: (receipt: ActivateProjectReceipt) => void;
}

function stepRoute(projectCode: string, step: ActivationCheckItem['targetStep']) {
  const base = `/projects/${encodeURIComponent(projectCode)}/setup`;
  if (step === '2') return `${base}?paso=2`;
  if (step === '3') return base;
  if (step === '4') return `${base}?paso=4`;
  if (step === 'github') return `${base}?paso=github`;
  return null;
}

export function ProjectActivationPanel({
  project,
  setup,
  canManageActivation,
  wizard = false,
  onActivated,
}: ProjectActivationPanelProps) {
  const activeRoleId = useAuthStore((state) => state.activeRoleId);
  const currentUser = useAuthStore((state) => state.currentUser);
  const loadProjectsFromApi = useProjectStore((state) => state.loadProjectsFromApi);

  const [eligibility, setEligibility] = useState<ActivationEligibilityData | null>(null);
  const [loading, setLoading] = useState<boolean>(canManageActivation);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [activating, setActivating] = useState<boolean>(false);
  const [activateError, setActivateError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const fetchEligibility = useCallback(async (signal?: AbortSignal) => {
    if (!canManageActivation) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setLoadError(null);
      const res = await projectsApi.getActivationEligibility(project.code || project.id, signal);
      if (!signal?.aborted) {
        setEligibility(res.data);
      }
    } catch (error) {
      if (signal?.aborted) return;
      if (error instanceof TraceFlowApiError) {
        setLoadError(error.message);
      } else {
        setLoadError('No fue posible verificar la elegibilidad SCM del proyecto.');
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, [canManageActivation, project.code, project.id]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchEligibility(controller.signal);
    return () => controller.abort();
  }, [fetchEligibility]);

  const handleConfirmActivate = async () => {
    try {
      setActivating(true);
      setActivateError(null);
      const res = await projectsApi.activateProject(project.code || project.id);
      setEligibility(res.data.eligibility);
      setConfirmOpen(false);
      setSuccessMessage(res.message);
      if (onActivated) {
        onActivated(res.data);
      }
      if (currentUser) {
        await loadProjectsFromApi(currentUser);
      }
    } catch (error) {
      if (error instanceof TraceFlowApiError) {
        const extra = error.impediments?.length
          ? ` Pendientes: ${error.impediments.map((i) => i.label).join(', ')}.`
          : '';
        setActivateError(`${error.message}${extra}`);
        void fetchEligibility();
      } else {
        setActivateError('No se pudo completar la activación formal del proyecto SCM.');
      }
    } finally {
      setActivating(false);
    }
  };

  const isProjectActive = (eligibility?.project.rawStatus ?? project.status) === 'ACTIVO';
  const da04Active = Boolean(
    eligibility?.da04Confirmed ??
      (isProjectActive &&
        setup?.wizard_completed &&
        setup?.validation_completed &&
        setup?.github_completed),
  );
  const failedChecks = eligibility?.checks.filter((check) => !check.passed) ?? [];
  const transientRemoteCodes = new Set([
    'GITHUB_REMOTE_UNVERIFIED',
    'GITHUB_WEBHOOK_REMOTE_UNVERIFIED',
  ]);
  const remoteVerificationOnly =
    failedChecks.length > 0 &&
    failedChecks.every(
      (check) =>
        Boolean(check.errorCode && transientRemoteCodes.has(check.errorCode)) &&
        check.details?.remoteFailureKind !== 'REMOTE_REJECTION',
    );
  const eligibilityDegraded = Boolean(
    isProjectActive && eligibility && !eligibility.overallEligible,
  );
  const hardGovernanceDegraded = eligibilityDegraded && !remoteVerificationOnly;
  const canCreateRfc =
    activeRoleId === 'PU-01' && isProjectActive && da04Active && !hardGovernanceDegraded;

  const badgeIcon = (check: ActivationCheckItem) => {
    if (check.passed) return <CheckCircle2 className="size-4 text-emerald-600 shrink-0" />;
    if (check.status === 'BLOCKED') return <XCircle className="size-4 text-rose-600 shrink-0" />;
    return <Clock className="size-4 text-amber-600 shrink-0" />;
  };

  const badgeStyle = (check: ActivationCheckItem) => {
    if (check.passed) return 'border-emerald-200 bg-emerald-50/70';
    if (check.status === 'BLOCKED') return 'border-rose-200 bg-rose-50/70';
    return 'border-amber-200 bg-amber-50/60';
  };

  const statusTag = (check: ActivationCheckItem) => {
    if (check.passed) {
      return (
        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 border border-emerald-200">
          Aprobado
        </span>
      );
    }
    if (check.status === 'BLOCKED') {
      return (
        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-800 border border-rose-200">
          Bloqueado
        </span>
      );
    }
    return (
      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 border border-amber-200">
        Pendiente
      </span>
    );
  };

  const summaryBanner = () => {
    if (eligibilityDegraded) {
      const failedSummary = failedChecks
        .map((c) => (c.errorCode ? `${c.label} (${c.errorCode})` : c.label))
        .join(', ');
      return (
        <div
          data-testid="activation-degraded-banner"
          className={`rounded-lg border p-4 flex items-start gap-3 ${
            remoteVerificationOnly
              ? 'border-amber-200 bg-amber-50'
              : 'border-rose-200 bg-rose-50'
          }`}
        >
          <AlertTriangle
            className={`size-5 shrink-0 mt-0.5 ${
              remoteVerificationOnly ? 'text-amber-600' : 'text-rose-600'
            }`}
          />
          <div className="text-xs space-y-1">
            <p
              className={`font-bold ${
                remoteVerificationOnly ? 'text-amber-900' : 'text-rose-900'
              }`}
            >
              {remoteVerificationOnly
                ? 'Verificación remota GitHub no disponible temporalmente — Acreditación DA-04 vigente'
                : 'Elegibilidad SCM degradada — Requiere revisión de precondiciones'}
            </p>
            <p className={remoteVerificationOnly ? 'text-amber-800' : 'text-rose-800'}>
              {remoteVerificationOnly
                ? 'La activación ACTIVO y DA-04 siguen vigentes en el servidor, pero la consulta en vivo a GitHub API no respondió a tiempo. Usa «Revalidar» para confirmar.'
                : 'Aunque el proyecto registró activación previa, una o más precondiciones obligatorias no se encuentran vigentes actualmente.'}
              {failedSummary ? ` Requisitos afectados: ${failedSummary}.` : ''}
            </p>
          </div>
        </div>
      );
    }

    if (isProjectActive && da04Active) {
      return (
        <div
          data-testid="activation-active-banner"
          className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <ShieldCheck className="size-5 text-emerald-600 shrink-0 mt-0.5" />
            <div className="text-xs space-y-0.5">
              <p className="font-bold text-emerald-900">
                Proyecto ACTIVO · Acreditación DA-04 vigente
              </p>
              <p className="text-emerald-800">
                La configuración metodológica, RACI, integración GitHub live y webhook RN-12 están acreditados. Las solicitudes de cambio (RFC) y operaciones SCM autorizadas quedan habilitadas.
              </p>
            </div>
          </div>
          {canCreateRfc && (
            <Link
              to={`/rfcs/new?projectId=${encodeURIComponent(project.id)}`}
              data-testid="btn-go-create-rfc"
              className="inline-flex items-center gap-1.5 shrink-0 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              <FilePlus2 className="size-3.5" />
              Registrar RFC
            </Link>
          )}
        </div>
      );
    }

    if (eligibility?.overallEligible) {
      return (
        <div
          data-testid="activation-ready-banner"
          className="rounded-lg border border-indigo-200 bg-indigo-50 p-4 flex items-start gap-3"
        >
          <Rocket className="size-5 text-indigo-600 shrink-0 mt-0.5" />
          <div className="text-xs space-y-0.5">
            <p className="font-bold text-indigo-900">
              Elegibilidad completa ({eligibility.summary.passedCount}/{eligibility.summary.totalCount}) — Listo para activar SCM
            </p>
            <p className="text-indigo-800">
              Todos los requisitos de equipo, metodología, planificación, entregables, GitHub live, ramas y webhook RN-12 están aprobados. Confirma la activación para pasar a estado ACTIVO.
            </p>
          </div>
        </div>
      );
    }

    if (eligibility) {
      return (
        <div
          data-testid="activation-pending-banner"
          className="rounded-lg border border-amber-200 bg-amber-50 p-4 flex items-start gap-3"
        >
          <AlertCircle className="size-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-xs space-y-0.5">
            <p className="font-bold text-amber-900">
              Activación SCM pendiente ({eligibility.summary.passedCount}/{eligibility.summary.totalCount} requisitos aprobados)
            </p>
            <p className="text-amber-800">
              Resuelve los {eligibility.impediments.length} impedimento(s) indicado(s) abajo antes de activar formalmente el proyecto.
            </p>
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <div className={wizard ? 'mx-auto max-w-6xl space-y-5' : 'space-y-4'}>
      {wizard && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              to={`/projects/${encodeURIComponent(project.id)}`}
              className="inline-flex items-center gap-2 text-sm font-medium text-gray-600 hover:text-indigo-800"
            >
              <ArrowLeft aria-hidden="true" className="size-4" /> Volver a la ficha
            </Link>
            <div className="flex flex-wrap gap-2">
              <Link
                to={`/projects/${encodeURIComponent(project.code)}/setup?paso=2`}
                className="rounded-lg border border-indigo-200 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50"
              >
                Paso 2 · Equipo
              </Link>
              <Link
                to={`/projects/${encodeURIComponent(project.code)}/setup`}
                className="rounded-lg border border-indigo-200 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50"
              >
                Paso 3 · Metodología
              </Link>
              <Link
                to={`/projects/${encodeURIComponent(project.code)}/setup?paso=4`}
                className="rounded-lg border border-indigo-200 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50"
              >
                Paso 4 · Entregables
              </Link>
              <Link
                to={`/projects/${encodeURIComponent(project.code)}/setup?paso=github`}
                className="rounded-lg border border-indigo-200 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50"
              >
                GitHub
              </Link>
            </div>
          </div>

          <header className="flex flex-wrap items-start justify-between gap-4 border-b border-gray-200 pb-4">
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-indigo-50 p-2.5 text-indigo-700 ring-1 ring-indigo-100">
                <FolderGit2 aria-hidden="true" className="size-6" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-gray-950">
                  Aprobación Final y Activación SCM
                </h1>
                <p className="mt-1 text-sm text-gray-600">
                  <span className="font-mono font-semibold text-indigo-800">{project.code}</span> · {project.name}
                </p>
              </div>
            </div>
            <span
              className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                isProjectActive
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {isProjectActive ? 'ACTIVO' : project.status}
            </span>
          </header>

          <ProjectWizardSteps
            current={6}
            completed={[
              ...(setup?.identity_completed ? [1] : []),
              ...(setup?.team_completed ? [2] : []),
              ...(setup?.methodology_completed ? [3] : []),
              ...(setup?.validation_completed ? [4] : []),
              ...(setup?.github_completed ? [5] : []),
              ...(isProjectActive && da04Active ? [6] : []),
            ]}
          />
        </>
      )}

      <div
        data-testid="project-activation-panel"
        className="bg-white border border-gray-200 rounded-lg p-5 shadow-sm space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-indigo-600" />
            <div>
              <h2 className="text-base font-bold text-gray-900">
                Resumen de Activación SCM y Acreditación DA-04
              </h2>
              <p className="text-xs text-gray-500">
                Verificación en servidor de equipo, metodología, planificación, entregables, GitHub live, ramas y webhook RN-12.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canManageActivation && (
              <button
                type="button"
                onClick={() => void fetchEligibility()}
                disabled={loading || activating}
                data-testid="btn-refresh-activation-eligibility"
                className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
                Revalidar
              </button>
            )}

            {canManageActivation && !isProjectActive && (
              <button
                type="button"
                disabled={loading || activating || !eligibility?.overallEligible}
                onClick={() => {
                  setActivateError(null);
                  setConfirmOpen(true);
                }}
                data-testid="btn-open-activate-project"
                className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-gray-300 disabled:text-gray-600"
              >
                <Rocket className="size-3.5" />
                Activar Proyecto SCM
              </button>
            )}
          </div>
        </div>

        {successMessage && (
          <div
            role="status"
            data-testid="activation-success-notice"
            className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900 flex items-center gap-2"
          >
            <CheckCircle2 className="size-4 text-emerald-600 shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {summaryBanner()}

        {canManageActivation ? (
          loading && !eligibility ? (
            <div className="py-8 text-center text-xs text-gray-500">
              <RefreshCw className="size-5 text-indigo-500 animate-spin mx-auto mb-2" />
              Evaluando requisitos SCM en servidor...
            </div>
          ) : loadError ? (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-800 flex items-start gap-2">
              <AlertCircle className="size-4 text-red-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">No se pudo obtener la elegibilidad de activación</p>
                <p className="mt-0.5">{loadError}</p>
              </div>
            </div>
          ) : eligibility ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {eligibility.checks.map((check) => {
                const actionHref = stepRoute(project.code, check.targetStep);
                return (
                  <div
                    key={check.key}
                    data-testid={`activation-check-${check.key}`}
                    className={`rounded-lg border p-3.5 space-y-2 ${badgeStyle(check)}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {badgeIcon(check)}
                        <h3 className="text-xs font-bold text-gray-900">{check.label}</h3>
                      </div>
                      {statusTag(check)}
                    </div>
                    <p className="text-xs text-gray-700 leading-relaxed">{check.summary}</p>
                    {!check.passed && check.correctiveAction && (
                      <div className="pt-1 border-t border-black/5 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-gray-700">
                          {check.correctiveAction}
                        </span>
                        {actionHref && (
                          <Link
                            to={actionHref}
                            className="inline-flex items-center gap-1 rounded bg-white px-2 py-1 text-[11px] font-semibold text-indigo-700 border border-indigo-200 hover:bg-indigo-50"
                          >
                            Corregir <ArrowRight className="size-3" />
                          </Link>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : null
        ) : (
          <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 text-xs text-gray-700 space-y-2">
            <p className="font-semibold text-gray-900">
              Estado de Gobernanza y Activación SCM
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
              <div className="rounded border border-gray-200 bg-white px-2.5 py-2">
                <span className="text-gray-500 block">Equipo (Paso 2)</span>
                <strong className={setup?.team_completed ? 'text-emerald-700' : 'text-amber-700'}>
                  {setup?.team_completed ? 'Confirmado' : 'Pendiente'}
                </strong>
              </div>
              <div className="rounded border border-gray-200 bg-white px-2.5 py-2">
                <span className="text-gray-500 block">Metodología (Paso 3)</span>
                <strong className={setup?.methodology_completed ? 'text-emerald-700' : 'text-amber-700'}>
                  {setup?.methodology_completed ? 'Confirmada' : 'Pendiente'}
                </strong>
              </div>
              <div className="rounded border border-gray-200 bg-white px-2.5 py-2">
                <span className="text-gray-500 block">Entregables (Paso 4)</span>
                <strong className={setup?.validation_completed ? 'text-emerald-700' : 'text-amber-700'}>
                  {setup?.validation_completed ? 'Confirmados' : 'Pendiente'}
                </strong>
              </div>
              <div className="rounded border border-gray-200 bg-white px-2.5 py-2">
                <span className="text-gray-500 block">GitHub / DA-04</span>
                <strong className={da04Active ? 'text-emerald-700' : 'text-amber-700'}>
                  {da04Active ? 'Acreditado' : setup?.github_completed ? 'En curso' : 'Pendiente'}
                </strong>
              </div>
            </div>
            <p className="text-[11px] text-gray-500">
              Solo el Jefe de Proyecto asignado (PU-09) puede ejecutar la validación final y transición a estado ACTIVO.
            </p>
          </div>
        )}

        {/* Navegación contextual post-activación */}
        {isProjectActive && da04Active && (
          <div className="pt-2 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-gray-600">
              Operación SCM habilitada para <strong>{project.code}</strong>
              {eligibility?.references.repositoryFullName ? ` (${eligibility.references.repositoryFullName})` : ''}.
            </span>
            <div className="flex flex-wrap gap-2">
              {activeRoleId !== 'PU-08' && activeRoleId !== 'PU-01' && (
                <>
                  <Link
                    to={`/projects/${encodeURIComponent(project.code)}/ecs`}
                    data-testid="btn-panel-go-ecs"
                    className="rounded-md bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700"
                  >
                    Gestión de Configuración (ECS)
                  </Link>
                  <Link
                    to="/ecns"
                    data-testid="btn-panel-go-ecns"
                    className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-800 hover:bg-indigo-100"
                  >
                    Órdenes ECN
                  </Link>
                </>
              )}
              {canManageActivation && (
                <Link
                  to={`/projects/${encodeURIComponent(project.code)}/setup?paso=github`}
                  className="rounded-md border border-gray-200 bg-white px-2.5 py-1.5 font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Gestión Git y Diagnóstico
                </Link>
              )}
              {activeRoleId === 'PU-01' ? (
                <Link
                  to={`/rfcs/new?projectId=${encodeURIComponent(project.id)}`}
                  className="rounded-md bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700"
                >
                  Nueva Solicitud RFC
                </Link>
              ) : (
                activeRoleId !== 'PU-08' && (
                  <Link
                    to="/rfcs"
                    className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-800 hover:bg-indigo-100"
                  >
                    Ver Bandeja de RFCs
                  </Link>
                )
              )}
            </div>
          </div>
        )}
      </div>

      <AdminModal
        open={confirmOpen}
        title="Confirmar activación formal SCM"
        subtitle={`${project.code} · ${project.name}`}
        error={activateError}
        closedBy={activating ? 'none' : 'closerequest'}
        onClose={() => {
          if (!activating) setConfirmOpen(false);
        }}
      >
        <div className="space-y-3 text-xs text-gray-700">
          <p>
            Esta operación ejecutará la transición formal del proyecto a estado{' '}
            <strong className="text-emerald-800">ACTIVO</strong>, persistirá la acreditación{' '}
            <strong>DA-04</strong> y habilitará la radicación de Solicitudes de Cambio (RFC) bajo control GitHub live y RN-12.
          </p>
          {eligibility?.references.repositoryFullName && (
            <div className="rounded-md border border-gray-200 bg-gray-50 p-3 font-mono text-[11px] space-y-1">
              <div>Repositorio: {eligibility.references.repositoryFullName}</div>
              <div>Rama principal: {eligibility.references.primaryBranch}</div>
              <div>Webhook: {eligibility.references.webhookOperationalState}</div>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={activating}
              onClick={() => setConfirmOpen(false)}
              className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={activating}
              data-testid="btn-confirm-activate-project"
              onClick={() => void handleConfirmActivate()}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {activating ? 'Activando…' : 'Confirmar Activación ACTIVO'}
            </button>
          </div>
        </div>
      </AdminModal>
    </div>
  );
}
