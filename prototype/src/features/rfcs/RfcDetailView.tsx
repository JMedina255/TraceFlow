import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  Sparkles,
  FileText,
  ArrowLeft,
  ShieldAlert,
  Building2,
  Layers,
  FileCheck2,
  Lock,
  Paperclip,
  CheckCircle2,
  AlertTriangle,
  FolderGit2,
  Clock,
  GitCommit,
  User,
  Activity,
  FileCode,
  CheckCircle,
  XCircle,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useRfcStore } from '../../store/useRfcStore';
import { useProjectStore } from '../../store/useProjectStore';
import { useAuthStore } from '../../store/useAuthStore';
import { ecsService } from '../../services/ecs.service';
import { auditService } from '../../services/audit.service';
import { minorApprovalService } from '../../services/minorApproval.service';
import { ccbService } from '../../services/ccb.service';
import { traceFlowAdapter } from '../../services/api/apiAdapter';
import { rfcsApi, ecsApi, ecnsApi } from '../../services/api/apiClient';
import { mapEcsInventoryItemToFrontend, mapRfcWorkflowDetail, type MappedRfcWorkflowDetail } from '../../services/api/rfcWorkflowMapper';
import { INITIAL_ECNS } from '../../data/initialEcns';
import {
  RFC_STATUS_CATALOG,
  type RFCStatus,
  type Priority,
  type ChangeClassification,
  type AuditEvent,
  type ECS,
} from '../../types';

type DetailTab = 'resumen' | 'ecs' | 'impacto' | 'dictamen' | 'ecn' | 'qa' | 'auditoria';

export const RfcDetailView: React.FC = () => {
  const { rfcId } = useParams<{ rfcId: string }>();

  const { admitRfc, observeRfc, dismissRfc, fetchRfcsFromApi } = useRfcStore();
  const rfcs = useRfcStore((state) => state.rfcs);
  const { activeProject, projects, setActiveProject, loadProjectsFromApi } = useProjectStore();
  const { currentUser, activeRoleId } = useAuthStore();

  const isApiMode = traceFlowAdapter.isApiMode();
  const [apiDetail, setApiDetail] = useState<MappedRfcWorkflowDetail | null>(null);
  const [apiEcsItem, setApiEcsItem] = useState<ECS | undefined>(undefined);
  const [loadingApi, setLoadingApi] = useState<boolean>(isApiMode);
  const [apiLoadError, setApiLoadError] = useState<string | null>(null);

  const refreshApiDetail = useCallback(
    async (signal?: AbortSignal) => {
      if (!isApiMode || !rfcId) return;
      setLoadingApi(true);
      setApiLoadError(null);
      try {
        const res = await rfcsApi.getRfcById(rfcId, signal);
        const mapped = mapRfcWorkflowDetail(res.data);
        setApiDetail(mapped);
        if (res.data.project_id && res.data.target_ecs_id) {
          try {
            const ecsRes = await ecsApi.getDetail(res.data.project_id, res.data.target_ecs_id);
            setApiEcsItem(mapEcsInventoryItemToFrontend(ecsRes.data.item));
          } catch {
            // Non-blocking fallback to summary target_ecs fields on RFC
          }
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        setApiLoadError(err instanceof Error ? err.message : 'No se pudo cargar el expediente desde PostgreSQL.');
      } finally {
        setLoadingApi(false);
      }
    },
    [isApiMode, rfcId],
  );

  useEffect(() => {
    if (isApiMode && currentUser) {
      void loadProjectsFromApi(currentUser);
      void fetchRfcsFromApi();
      const controller = new AbortController();
      void refreshApiDetail(controller.signal);
      return () => controller.abort();
    }
  }, [isApiMode, currentUser, loadProjectsFromApi, fetchRfcsFromApi, refreshApiDetail]);

  const [activeTab, setActiveTab] = useState<DetailTab>('resumen');

  // Estados interactivos para CU-05 (Revisión Inicial del Gestor PU-02)
  const [decisionMode, setDecisionMode] = useState<'admit' | 'observe' | 'dismiss'>('admit');
  const [admissionNotes, setAdmissionNotes] = useState<string>(
    'Solicitud admitida formalmente tras verificación de completitud y pertinencia.'
  );
  const [observationNotes, setObservationNotes] = useState<string>('');
  const [dismissalReason, setDismissalReason] = useState<string>('');
  const [confirmDismiss, setConfirmDismiss] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccessMessage, setActionSuccessMessage] = useState<string | null>(null);
  const [submittingReview, setSubmittingReview] = useState<boolean>(false);

  // Estado emisión ECN (CU-08) en modo API
  const [eligibleDevs, setEligibleDevs] = useState<Array<{ id: string; code: string; full_name: string; email: string }>>([]);
  const [selectedDevId, setSelectedDevId] = useState<string>('');
  const [ecnInstructions, setEcnInstructions] = useState<string>('');
  const [issuingEcn, setIssuingEcn] = useState<boolean>(false);

  // Buscar el expediente en el store de RFCs o en apiDetail
  const rfc = useMemo(() => {
    if (isApiMode && apiDetail) return apiDetail.rfc;
    if (!rfcId) return undefined;
    return rfcs.find((r) => r.id === rfcId || r.code === rfcId);
  }, [isApiMode, apiDetail, rfcId, rfcs]);

  useEffect(() => {
    if (
      traceFlowAdapter.isApiMode() &&
      rfc &&
      rfc.projectId !== activeProject.id &&
      projects.some((p) => p.id === rfc.projectId)
    ) {
      setActiveProject(rfc.projectId);
    }
  }, [rfc, activeProject.id, projects, setActiveProject]);

  // Estado del flujo de autorización delegada (CU-30: Cambio Menor)
  const delegatedStatus = useMemo(() => {
    if (isApiMode && apiDetail) return apiDetail.delegatedStatus;
    if (!rfc) return null;
    return minorApprovalService.getDelegatedStatus(rfc.id);
  }, [isApiMode, apiDetail, rfc]);

  // Sesión y votos del Comité CCB (CU-07: Cambio Mayor)
  const ccbSession = useMemo(() => {
    if (isApiMode && apiDetail) return apiDetail.ccbSession;
    if (!rfc) return undefined;
    return ccbService.getSessionByRfcId(rfc.id);
  }, [isApiMode, apiDetail, rfc]);

  const ccbVotes = useMemo(() => {
    if (isApiMode && apiDetail) return apiDetail.ccbVotes;
    if (!ccbSession) return [];
    return ccbService.getVotesBySessionId(ccbSession.id);
  }, [isApiMode, apiDetail, ccbSession]);

  const ccbTally = useMemo(() => {
    if (isApiMode && apiDetail) return apiDetail.ccbTally;
    if (!ccbSession) return { approve: 0, reject: 0, abstain: 0, total: 0 };
    return ccbService.getVoteTally(ccbSession.id);
  }, [isApiMode, apiDetail, ccbSession]);

  // Historial de autorizaciones previas y eventual reescalamiento
  const minorApprovals = useMemo(() => {
    if (isApiMode && apiDetail) return apiDetail.minorApprovals;
    if (!rfc) return [];
    return minorApprovalService.getByRfcId(rfc.id);
  }, [isApiMode, apiDetail, rfc]);

  const reescalationRecord = useMemo(() => {
    if (isApiMode && apiDetail) return apiDetail.reescalationRecord;
    return minorApprovals.find((a) => a.escalateToCcb);
  }, [isApiMode, apiDetail, minorApprovals]);

  // Handlers para las 3 decisiones de CU-05
  const handleAdmit = async () => {
    if (!rfc || !currentUser || submittingReview) return;
    setActionError(null);
    setActionSuccessMessage(null);
    try {
      if (isApiMode) {
        setSubmittingReview(true);
        const res = await rfcsApi.reviewRfc(rfc.id, {
          decision: 'ADMIT',
          notes: admissionNotes.trim() || undefined,
        });
        setApiDetail(mapRfcWorkflowDetail(res.data));
        void fetchRfcsFromApi();
      } else {
        admitRfc(rfc.id, admissionNotes, currentUser);
      }
      setActionSuccessMessage(`La solicitud ${rfc.code} fue admitida formalmente (REGISTRADA -> CLASIFICADA).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al admitir la solicitud.';
      setActionError(msg);
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleObserve = async () => {
    if (!rfc || !currentUser || submittingReview) return;
    setActionError(null);
    setActionSuccessMessage(null);
    const trimmed = observationNotes.trim();
    if (!trimmed || trimmed.length < 10) {
      setActionError('El pliego de observaciones debe contener al menos 10 caracteres descriptivos.');
      return;
    }
    try {
      if (isApiMode) {
        setSubmittingReview(true);
        const res = await rfcsApi.reviewRfc(rfc.id, {
          decision: 'OBSERVE',
          notes: trimmed,
        });
        setApiDetail(mapRfcWorkflowDetail(res.data));
        void fetchRfcsFromApi();
      } else {
        observeRfc(rfc.id, trimmed, currentUser);
      }
      setActionSuccessMessage(`Se emitió el pliego de observaciones para ${rfc.code} (REGISTRADA -> EN_SUBSANACION).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al formular observaciones.';
      setActionError(msg);
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleDismiss = async () => {
    if (!rfc || !currentUser || submittingReview) return;
    setActionError(null);
    setActionSuccessMessage(null);
    const trimmed = dismissalReason.trim();
    if (!trimmed || trimmed.length < 10) {
      setActionError('La justificación de desestimación es obligatoria y debe contener al menos 10 caracteres.');
      return;
    }
    if (!confirmDismiss) {
      setActionError('Debe marcar la casilla de confirmación para desestimar definitivamente el expediente.');
      return;
    }
    try {
      if (isApiMode) {
        setSubmittingReview(true);
        const res = await rfcsApi.reviewRfc(rfc.id, {
          decision: 'DISMISS',
          notes: trimmed,
        });
        setApiDetail(mapRfcWorkflowDetail(res.data));
        void fetchRfcsFromApi();
      } else {
        dismissRfc(rfc.id, trimmed, currentUser);
      }
      setActionSuccessMessage(`La solicitud ${rfc.code} fue desestimada y archivada definitivamente (REGISTRADA -> DESESTIMADA).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al desestimar la solicitud.';
      setActionError(msg);
    } finally {
      setSubmittingReview(false);
    }
  };

  // Consultar ECS afectado
  const ecsInfo = useMemo(() => {
    if (isApiMode) return apiEcsItem;
    if (!rfc?.affectedEcsId) return undefined;
    return ecsService.getById(rfc.affectedEcsId);
  }, [isApiMode, apiEcsItem, rfc]);

  // Consultar orden ECN vinculada
  const linkedEcn = useMemo(() => {
    if (isApiMode && apiDetail?.changeOrder) {
      const co = apiDetail.changeOrder;
      return {
        id: co.id,
        code: co.code,
        status: co.status,
        instructions: `Orden formal de implementación emitida por ${co.issued_by_name || 'Gestión SCM'}. Bloqueo/custodia gestionada en Workspace ECN.`,
        assignedDeveloperName: co.assigned_developer_name || co.assigned_developer_id,
        affectedEcsCode: rfc?.affectedEcsName || rfc?.affectedEcsId || '',
        emittedAt: co.issued_at,
        plannedCompletionDate: co.closed_at ? new Date(co.closed_at).toLocaleDateString('es-PE') : 'Según plan ECN',
      };
    }
    if (!rfc) return undefined;
    return INITIAL_ECNS.find((e) => e.id === rfc.ecnId || e.rfcId === rfc.id || e.rfcCode === rfc.code);
  }, [isApiMode, apiDetail, rfc]);

  useEffect(() => {
    if (!isApiMode || !rfc || rfc.status !== 'AUTORIZADA' || apiDetail?.changeOrder) return;
    if (activeRoleId !== 'PU-02' && activeRoleId !== 'PU-04') return;
    let cancelled = false;
    void ecnsApi
      .listEligibleDevelopers(rfc.projectId)
      .then((res) => {
        if (cancelled) return;
        const devs = res.data || [];
        setEligibleDevs(devs);
        if (devs[0]) setSelectedDevId((prev) => prev || devs[0].id);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isApiMode, rfc, apiDetail?.changeOrder, activeRoleId]);

  const handleIssueEcn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rfc || !selectedDevId || issuingEcn) return;
    setActionError(null);
    setActionSuccessMessage(null);
    try {
      setIssuingEcn(true);
      const res = await ecnsApi.issueEcn({
        rfcId: rfc.id,
        assignedDeveloperId: selectedDevId,
        instructions: ecnInstructions.trim() || undefined,
      });
      await refreshApiDetail();
      void fetchRfcsFromApi();
      setActionSuccessMessage(`Orden de Cambio '${res.data.code}' emitida formalmente (CU-08).`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Error al emitir la Orden de Cambio ECN.');
    } finally {
      setIssuingEcn(false);
    }
  };

  // Consultar eventos de auditoría para este expediente
  const rfcAuditEvents = useMemo(() => {
    if (isApiMode && apiDetail) return apiDetail.auditEvents;
    if (!rfc) return [];
    const allEvents = auditService.getAll();
    return allEvents.filter(
      (ev: AuditEvent) => ev.entityId === rfc.id || ev.entityId === rfc.code
    );
  }, [isApiMode, apiDetail, rfc]);

  // =========================================================================
  if (!currentUser) return null;

  if (isApiMode && loadingApi && !rfc) {
    return (
      <div className="max-w-4xl mx-auto py-16 px-4 text-center space-y-3">
        <Clock className="w-8 h-8 text-upt-secondary mx-auto animate-spin" />
        <p className="text-sm font-semibold text-upt-primary">Cargando expediente desde PostgreSQL...</p>
      </div>
    );
  }

  // CASO 1: EXPEDIENTE NO ENCONTRADO
  // =========================================================================
  if (!rfc) {
    return (
      <div className="max-w-4xl mx-auto py-12 px-4 text-center space-y-6">
        <div className="w-16 h-16 rounded-full bg-red-50 border border-red-200 text-upt-error mx-auto flex items-center justify-center">
          <AlertTriangle className="w-8 h-8" />
        </div>
        <div className="space-y-2">
          <span className="font-mono text-xs px-2.5 py-0.5 rounded bg-upt-bg border border-upt-border text-upt-muted">
            Error 404 &bull; Expediente No Encontrado
          </span>
          <h1 className="text-2xl font-bold text-upt-primary">
            La Solicitud de Cambio no existe en el catálogo
          </h1>
          <p className="text-xs sm:text-sm text-upt-muted max-w-lg mx-auto">
            {apiLoadError || (
              <>
                El identificador de expediente solicitado (<strong className="font-mono text-upt-text">{rfcId}</strong>) no se encuentra registrado en los repositorios de TraceFlow SCM. Verifique el código o consulte la bandeja general.
              </>
            )}
          </p>
        </div>
        <div className="pt-2">
          <Link
            to="/rfcs"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-upt-institutional hover:bg-upt-primary text-white text-xs font-semibold transition-colors shadow-sm"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Volver a la Bandeja de Solicitudes</span>
          </Link>
        </div>
      </div>
    );
  }

  // =========================================================================
  // CASO 2: AISLAMIENTO MULTITENANT DE PROYECTO (SEGURIDAD Y CONTROL DE ACCESO)
  // =========================================================================
  const isCrossProjectAccess = rfc.projectId !== activeProject.id;
  if (isCrossProjectAccess) {
    return (
      <div className="max-w-4xl mx-auto py-10 px-4 space-y-6">
        <div className="bg-amber-50 border-2 border-amber-400 rounded-2xl p-6 sm:p-8 shadow-sm space-y-4">
          <div className="flex items-start gap-3">
            <div className="p-3 bg-amber-500 text-upt-text rounded-xl shrink-0 mt-0.5">
              <ShieldAlert className="w-6 h-6 text-amber-950" />
            </div>
            <div className="space-y-1">
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-amber-900 bg-amber-200/60 px-2 py-0.5 rounded border border-amber-300">
                Aislamiento de Proyecto &bull; Restricción Multitenant
              </span>
              <h2 className="text-lg sm:text-xl font-bold text-amber-950 pt-1">
                Acceso Bloqueado: Expediente de Proyecto Externo
              </h2>
              <p className="text-xs sm:text-sm text-amber-900 leading-relaxed pt-1">
                Por políticas de gobierno y aislamiento de proyectos, 
                no está permitido consultar solicitudes de cambio pertenecientes a proyectos distintos 
                al actualmente seleccionado en la sesión activa.
              </p>
            </div>
          </div>

          {/* Comparación de Proyectos */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-white/80 p-4 rounded-xl border border-amber-200 text-xs">
            <div>
              <span className="text-amber-800 font-semibold block text-[11px]">Proyecto del Expediente Solicitado:</span>
              <div className="font-bold text-upt-primary text-sm mt-0.5">{rfc.projectName}</div>
              <div className="font-mono text-upt-muted text-[11px]">ID: {rfc.projectId} &bull; Código RFC: {rfc.code}</div>
            </div>
            <div>
              <span className="text-amber-800 font-semibold block text-[11px]">Tu Proyecto Activo Actual:</span>
              <div className="font-bold text-upt-primary text-sm mt-0.5">{activeProject.name}</div>
              <div className="font-mono text-upt-muted text-[11px]">ID: {activeProject.id} ({activeProject.code})</div>
            </div>
          </div>

          {/* Opciones de Solución */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-amber-200">
            {currentUser.assignedProjectIds.includes(rfc.projectId) ? (
              <button
                type="button"
                onClick={() => {
                  setActiveProject(rfc.projectId);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-amber-950 font-bold text-xs transition-colors shadow-xs cursor-pointer"
              >
                <FolderGit2 className="w-4 h-4" />
                <span>Conmutar al proyecto &quot;{rfc.projectName}&quot; y abrir expediente</span>
              </button>
            ) : (
              <span className="text-xs text-red-900 font-semibold bg-red-100 px-3 py-1.5 rounded-lg border border-red-300">
                Acceso denegado: Su cuenta no tiene asignado el proyecto &quot;{rfc.projectName}&quot;.
              </span>
            )}

            <Link
              to="/rfcs"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-amber-100 text-amber-900 text-xs font-semibold border border-amber-300 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Regresar a la Bandeja de mi Proyecto</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // CASO 2B: RESTRICCIÓN DE PROPIEDAD PARA SOLICITANTE (PU-01)
  // =========================================================================
  const isUnauthorizedRequesterAccess = activeRoleId === 'PU-01' && rfc.requesterId !== currentUser.id;
  if (isUnauthorizedRequesterAccess) {
    return (
      <div className="max-w-4xl mx-auto py-10 px-4 space-y-6">
        <div className="bg-amber-50 border-2 border-amber-400 rounded-2xl p-6 sm:p-8 shadow-sm space-y-4">
          <div className="flex items-start gap-3">
            <div className="p-3 bg-amber-500 text-upt-text rounded-xl shrink-0 mt-0.5">
              <ShieldAlert className="w-6 h-6 text-amber-950" />
            </div>
            <div className="space-y-1">
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-amber-900 bg-amber-200/60 px-2 py-0.5 rounded border border-amber-300">
                Restricción de Propiedad &bull; Política de Privacidad RFC
              </span>
              <h2 className="text-lg sm:text-xl font-bold text-amber-950 pt-1">
                Acceso Restringido: Expediente de Otro Solicitante
              </h2>
              <p className="text-xs sm:text-sm text-amber-900 leading-relaxed pt-1">
                Como <strong>Solicitante</strong>, solo tiene autorización para consultar los expedientes de Solicitud de Cambio de los cuales sea el titular o autor original. No puede visualizar expedientes pertenecientes a otros usuarios.
              </p>
            </div>
          </div>
          <div className="pt-2 border-t border-amber-300 flex items-center gap-3">
            <Link
              to="/rfcs"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-800 hover:bg-amber-900 text-white text-xs font-semibold transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Volver a Mis Solicitudes</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // CASO 3: RENDERIZADO DEL EXPEDIENTE 360° (PROYECTO AUTORIZADO)
  // =========================================================================
  const statusMeta = RFC_STATUS_CATALOG[rfc.status];

  // Helper para badge de prioridad
  const renderPriorityBadge = (priority: Priority) => {
    const config: Record<Priority, { label: string; bg: string; text: string; border: string }> = {
      BAJA: { label: 'Baja', bg: 'bg-gray-100', text: 'text-gray-800', border: 'border-gray-300' },
      MEDIA: { label: 'Media', bg: 'bg-blue-50', text: 'text-blue-800', border: 'border-blue-200' },
      ALTA: { label: 'Alta', bg: 'bg-amber-50', text: 'text-amber-900', border: 'border-amber-300' },
      CRITICA: { label: 'Crítica / Urgente', bg: 'bg-red-50', text: 'text-red-900', border: 'border-red-300' },
    };
    const c = config[priority] || config.MEDIA;
    return (
      <span className={`inline-flex items-center px-2.5 py-0.5 rounded text-xs font-bold border ${c.bg} ${c.text} ${c.border}`}>
        {c.label}
      </span>
    );
  };

  // Helper para badge de clasificación
  const renderClassificationBadge = (classification?: ChangeClassification) => {
    if (!classification) {
      return (
        <span className="text-xs text-upt-muted italic bg-upt-bg px-2.5 py-0.5 rounded border border-upt-border">
          Pendiente de Clasificación
        </span>
      );
    }
    if (classification === 'CAMBIO_MAYOR') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded text-xs font-bold bg-purple-50 text-purple-900 border border-purple-300">
          Cambio Mayor (Requiere Deliberación CCB)
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded text-xs font-bold bg-blue-50 text-blue-900 border border-blue-300">
        Cambio Menor (Autoridad Delegada Doble Llave)
      </span>
    );
  };

  // Helper para estado oficial
  const renderOfficialStateBadge = (status: RFCStatus) => {
    const variantStyles: Record<string, string> = {
      neutral: 'bg-gray-100 text-gray-800 border-gray-300',
      info: 'bg-blue-50 text-upt-secondary border-blue-300',
      warning: 'bg-amber-50 text-amber-900 border-amber-300',
      purple: 'bg-purple-50 text-purple-900 border-purple-300',
      success: 'bg-emerald-50 text-emerald-900 border-emerald-300',
      danger: 'bg-red-50 text-red-900 border-red-300',
    };
    const badgeClass = variantStyles[statusMeta?.badgeVariant || 'neutral'];

    return (
      <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${badgeClass}`}>
        <span className="w-2 h-2 rounded-full bg-current opacity-80" />
        <span>{statusMeta?.label || status}</span>
      </span>
    );
  };

  // Determinación de la Variante Contextual Oficial (WF-06A, WF-06B, WF-06C)
  const isVariantA = ['REGISTRADA', 'EN_SUBSANACION', 'CLASIFICADA', 'DESESTIMADA'].includes(rfc.status);
  const isVariantB = ['EN_ANALISIS_TECNICO', 'EN_EVALUACION'].includes(rfc.status);
  const isVariantC = ['AUTORIZADA', 'ORDEN_EMITIDA', 'EN_IMPLEMENTACION', 'EN_PRUEBAS', 'EN_ACEPTACION', 'IMPLEMENTADA', 'RECHAZADA', 'CANCELADA'].includes(rfc.status);
  const resolvedProjectSlug = projects.find((p) => p.id === rfc.projectId)?.code || rfc.projectId;

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-16">
      {/* Barra de Navegación Superior y Retorno */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link
          to="/rfcs"
          className="inline-flex items-center gap-2 text-xs font-semibold text-upt-secondary hover:text-upt-primary transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Volver a la Bandeja de Solicitudes</span>
        </Link>

        {rfc.affectedEcsId && activeRoleId !== 'PU-01' && activeRoleId !== 'PU-08' && (
          <Link
            to={`/projects/${encodeURIComponent(resolvedProjectSlug)}/ecs/${encodeURIComponent(rfc.affectedEcsId)}`}
            data-testid="btn-rfc-go-ecs"
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
          >
            <FolderGit2 className="w-4 h-4" />
            <span>Ver ECS afectado en Gestión de Configuración</span>
          </Link>
        )}
      </div>

      {/* Cabecera Principal del Expediente 360° */}
      <div className="bg-upt-surface border border-upt-border rounded-2xl p-6 sm:p-7 shadow-xs space-y-5">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 border-b border-upt-border pb-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-sm font-extrabold px-2.5 py-0.5 rounded bg-blue-50 text-upt-primary border border-blue-200">
                {rfc.code}
              </span>
              {renderOfficialStateBadge(rfc.status)}
              <span className="text-[11px] font-mono text-upt-muted bg-upt-bg px-2 py-0.5 rounded border border-upt-border">
                {rfc.category || 'CAMBIO'}
              </span>
            </div>

            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-upt-text pt-1">
              {rfc.title}
            </h1>
          </div>

          <div className="flex flex-col items-start md:items-end gap-1.5 shrink-0 text-xs font-mono">
            <span className="text-upt-muted text-[11px]">Fecha de Radicación:</span>
            <span className="font-semibold text-upt-text">
              {new Date(rfc.createdAt).toLocaleString('es-PE', {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </span>
          </div>
        </div>

        {/* Ficha Resumida de Metadatos Clave (Grid 2x3) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 text-xs">
          {/* Proyecto */}
          <div className="p-3 rounded-xl bg-upt-bg/60 border border-upt-border space-y-1">
            <span className="text-[11px] text-upt-muted flex items-center gap-1">
              <Building2 className="w-3.5 h-3.5 text-upt-secondary" />
              Proyecto de Software:
            </span>
            <div className="font-semibold text-upt-text truncate">{rfc.projectName}</div>
            <div className="text-[10px] font-mono text-upt-muted">{rfc.projectId}</div>
          </div>

          {/* Solicitante */}
          <div className="p-3 rounded-xl bg-upt-bg/60 border border-upt-border space-y-1">
            <span className="text-[11px] text-upt-muted flex items-center gap-1">
              <User className="w-3.5 h-3.5 text-upt-secondary" />
              Solicitante:
            </span>
            <div className="font-semibold text-upt-text truncate">{rfc.requesterName}</div>
            <div className="text-[10px] font-mono text-upt-muted">{rfc.requesterId}</div>
          </div>

          {/* Prioridad */}
          <div className="p-3 rounded-xl bg-upt-bg/60 border border-upt-border space-y-1">
            <span className="text-[11px] text-upt-muted flex items-center gap-1">
              <Activity className="w-3.5 h-3.5 text-upt-secondary" />
              Prioridad Solicitada:
            </span>
            <div>{renderPriorityBadge(rfc.priority)}</div>
          </div>

          {/* Clasificación Oficial */}
          <div className="p-3 rounded-xl bg-upt-bg/60 border border-upt-border space-y-1">
            <span className="text-[11px] text-upt-muted flex items-center gap-1">
              <FileCheck2 className="w-3.5 h-3.5 text-upt-secondary" />
              Clasificación:
            </span>
            <div>{renderClassificationBadge(rfc.classification)}</div>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* PANEL DE PRESENTACIÓN CONTEXTUAL POR ESTADO (WF-06A / WF-06B / WF-06C) */}
      {/* ========================================================================= */}

      {/* VARIANTE WF-06A: REGISTRADA / EN_SUBSANACION / CLASIFICADA / DESESTIMADA */}
      {isVariantA && (
        <div className="bg-blue-50/70 border border-blue-200 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-blue-100 text-upt-primary rounded-lg shrink-0 mt-0.5">
                <FileText className="w-5 h-5 text-upt-primary" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-blue-200/60 text-upt-primary">
                    Admisión y Filtro de Completitud
                  </span>
                </div>
                <h3 className="text-sm font-bold text-upt-primary">
                  {rfc.status === 'REGISTRADA' && 'Solicitud registrada pendiente de evaluación formal de completitud'}
                  {rfc.status === 'EN_SUBSANACION' && 'Solicitud observada en proceso de subsanación por el solicitante'}
                  {rfc.status === 'CLASIFICADA' && 'Solicitud admitida formalmente y clasificada para análisis técnico'}
                  {rfc.status === 'DESESTIMADA' && 'Solicitud desestimada — Expediente cerrado anticipadamente'}
                </h3>
                <p className="text-xs text-upt-text-secondary leading-relaxed">
                  {rfc.status === 'REGISTRADA' &&
                    'El Gestor de Cambios verificará la consistencia, completitud de la justificación y pertinencia del elemento de configuración antes de admitir, observar o desestimar la solicitud.'}
                  {rfc.status === 'EN_SUBSANACION' &&
                    `El Gestor registró observaciones formales sobre la solicitud. El Solicitante (${rfc.requesterName}) dispone del plazo para subsanar los datos o formular su descargo técnico.`}
                  {rfc.status === 'CLASIFICADA' &&
                    'La solicitud ha superado el filtro formal de admisión y se encuentra lista para la elaboración del informe técnico de impacto.'}
                  {rfc.status === 'DESESTIMADA' &&
                    'El expediente ha concluido de forma anticipada y se encuentra cerrado. No admite nuevas modificaciones.'}
                </p>
              </div>
            </div>

            {/* Acción Contextual Informativa para Roles */}
            <div className="shrink-0 text-right">
              <span className="text-[10px] font-mono text-upt-muted block">Actor Responsable:</span>
              <span className="text-xs font-bold text-upt-primary">{statusMeta.responsibleActor}</span>
            </div>
          </div>

          {/* Toast / Alerta de Acción Exitosa */}
          {actionSuccessMessage && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-300 rounded-xl text-xs text-emerald-950 flex items-center justify-between gap-2 animate-in fade-in">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="font-semibold">{actionSuccessMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setActionSuccessMessage(null)}
                className="text-emerald-700 hover:text-emerald-900 p-0.5 rounded cursor-pointer"
                title="Cerrar notificación"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* CASO 1: RFC EN REGISTRADA - EVALUACIÓN CU-05 */}
          {rfc.status === 'REGISTRADA' && (
            <>
              {activeRoleId === 'PU-02' ? (
                /* Consola Activa de Revisión Inicial (PU-02 Gestor) */
                <div className="p-4 sm:p-5 bg-white border-2 border-blue-300 rounded-xl shadow-2xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-upt-border pb-3">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-5 h-5 text-upt-primary" />
                      <div>
                        <h4 className="text-xs sm:text-sm font-bold text-upt-primary">
                          Revisión Inicial y Dictamen de Admisión
                        </h4>
                        <p className="text-[11px] text-upt-muted">
                          Acción exclusiva del Gestor de Cambios
                        </p>
                      </div>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-blue-50 text-upt-primary font-bold border border-blue-200 self-start sm:self-auto">
                      Rol Activo: Gestor
                    </span>
                  </div>

                  {actionError && (
                    <div className="p-3 bg-red-50 border border-red-200 text-upt-error text-xs rounded-xl flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <strong className="block font-semibold">Error en la operación:</strong>
                        <span>{actionError}</span>
                      </div>
                    </div>
                  )}

                  {/* Selector de Decisión: 3 Opciones Normativas */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setDecisionMode('admit');
                        setActionError(null);
                      }}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        decisionMode === 'admit'
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-950 shadow-2xs font-semibold'
                          : 'bg-upt-bg/50 border-upt-border text-upt-text hover:bg-emerald-50/40'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        <span className="text-xs font-bold">Opción A: Admitir RFC</span>
                      </div>
                      <p className="text-[11px] text-upt-muted mt-1 leading-snug">
                        Pasa a estado CLASIFICADA para posterior análisis técnico.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setDecisionMode('observe');
                        setActionError(null);
                      }}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        decisionMode === 'observe'
                          ? 'bg-amber-50 border-amber-400 text-amber-950 shadow-2xs font-semibold'
                          : 'bg-upt-bg/50 border-upt-border text-upt-text hover:bg-amber-50/40'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-600" />
                        <span className="text-xs font-bold">Opción B: Observar RFC</span>
                      </div>
                      <p className="text-[11px] text-upt-muted mt-1 leading-snug">
                        Exige pliego de subsanación. Transiciona a EN_SUBSANACION.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setDecisionMode('dismiss');
                        setActionError(null);
                      }}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        decisionMode === 'dismiss'
                          ? 'bg-red-50 border-red-400 text-red-950 shadow-2xs font-semibold'
                          : 'bg-upt-bg/50 border-upt-border text-upt-text hover:bg-red-50/40'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <XCircle className="w-4 h-4 text-upt-error" />
                        <span className="text-xs font-bold">Opción C: Desestimar RFC</span>
                      </div>
                      <p className="text-[11px] text-upt-muted mt-1 leading-snug">
                        Cierre formal de la solicitud. Pasa a estado DESESTIMADA.
                      </p>
                    </button>
                  </div>

                  {/* Panel de Formulario Específico según la Decisión */}
                  {decisionMode === 'admit' && (
                    <div className="p-4 bg-emerald-50/50 border border-emerald-200 rounded-xl space-y-3">
                      <div className="space-y-1">
                        <label htmlFor="admitNotesInput" className="text-xs font-bold text-emerald-950 block">
                          Dictamen Preliminar / Observaciones de Admisión:
                        </label>
                        <textarea
                          id="admitNotesInput"
                          rows={2}
                          value={admissionNotes}
                          onChange={(e) => setAdmissionNotes(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-emerald-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-emerald-200"
                          placeholder="Ingrese las observaciones o confirmación de completitud..."
                        />
                      </div>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-emerald-800">
                          * La clasificación técnica definitiva será determinada tras el informe de impacto.
                        </span>
                        <button
                          type="button"
                          data-testid="btn-rfc-admit"
                          disabled={submittingReview}
                          onClick={handleAdmit}
                          className="inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors shadow-xs cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Admitir Solicitud (REGISTRADA &rarr; CLASIFICADA)</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {decisionMode === 'observe' && (
                    <div className="p-4 bg-amber-50/50 border border-amber-200 rounded-xl space-y-3">
                      <div className="space-y-1">
                        <label htmlFor="observeNotesInput" className="text-xs font-bold text-amber-950 flex items-center justify-between">
                          <span>Pliego Formal de Observaciones para Subsanación *</span>
                          <span className="font-mono text-[10px] text-amber-800">Mínimo 10 caracteres</span>
                        </label>
                        <textarea
                          id="observeNotesInput"
                          rows={3}
                          value={observationNotes}
                          onChange={(e) => setObservationNotes(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-amber-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-amber-200"
                          placeholder="Indique detalladamente al solicitante qué campos corregir (justificación, alcance, evidencias probatorias)..."
                        />
                      </div>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-amber-900">
                          * La solicitud pasará a estado de subsanación para que el solicitante formule sus descargos.
                        </span>
                        <button
                          type="button"
                          data-testid="btn-rfc-observe"
                          disabled={submittingReview}
                          onClick={handleObserve}
                          className="inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors shadow-xs cursor-pointer disabled:opacity-50"
                        >
                          <AlertTriangle className="w-4 h-4" />
                          <span>Emitir Pliego de Observaciones (REGISTRADA &rarr; EN_SUBSANACION)</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {decisionMode === 'dismiss' && (
                    <div className="p-4 bg-red-50/50 border border-red-200 rounded-xl space-y-3">
                      <div className="space-y-1">
                        <label htmlFor="dismissReasonInput" className="text-xs font-bold text-red-950 flex items-center justify-between">
                          <span>Fundamentación Mandatoria de Desestimación *</span>
                          <span className="font-mono text-[10px] text-red-800">Mínimo 10 caracteres</span>
                        </label>
                        <textarea
                          id="dismissReasonInput"
                          rows={3}
                          value={dismissalReason}
                          onChange={(e) => setDismissalReason(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-red-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-red-200"
                          placeholder="Explique las razones de improcedencia, falta de justificación o inviabilidad del cambio..."
                        />
                      </div>

                      <label className="flex items-start gap-2 text-xs text-red-950 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={confirmDismiss}
                          onChange={(e) => setConfirmDismiss(e.target.checked)}
                          className="mt-0.5 rounded border-red-300 text-red-600 focus:ring-red-300 cursor-pointer"
                        />
                        <span>
                          Confirmo la desestimación definitiva de este expediente y su archivo en estado <strong>DESESTIMADA</strong>.
                        </span>
                      </label>

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-red-200">
                        <span className="text-[11px] text-red-800 font-mono">
                          * Esta acción es irreversible e inhabilita ulteriores modificaciones.
                        </span>
                        <button
                          type="button"
                          data-testid="btn-rfc-dismiss"
                          disabled={submittingReview}
                          onClick={handleDismiss}
                          className="inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-colors shadow-xs cursor-pointer disabled:opacity-50"
                        >
                          <XCircle className="w-4 h-4" />
                          <span>Desestimar Definitivamente (REGISTRADA &rarr; DESESTIMADA)</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                /* Aviso Informativo SoD cuando el usuario no es PU-02 */
                <div className="p-4 bg-blue-50/80 border border-blue-200 rounded-xl text-xs space-y-2">
                  <div className="flex items-center gap-2 text-upt-primary font-semibold">
                    <Lock className="w-4 h-4" />
                    <span>Revisión Inicial Reservada al Gestor</span>
                  </div>
                  <p className="text-upt-text-secondary leading-relaxed">
                    Esta solicitud está a la espera de validación formal de completitud por parte del Gestor de Cambios. Su rol activo es <strong>{currentUser.roleLabel}</strong>.
                  </p>
                  {currentUser.allowedRoleIds.includes('PU-02') ? (
                    <p className="text-[11px] text-upt-muted italic mt-1">
                      Su cuenta tiene asignado el rol de Gestor. Para evaluar esta solicitud, cierre sesión e inicie con dicho perfil.
                    </p>
                  ) : (
                    <p className="text-[11px] text-upt-muted italic mt-1">
                      Su cuenta no tiene asignado el perfil de Gestor.
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          {/* CASO 2: RFC EN SUBSANACIÓN (CU-04.1) */}
          {rfc.status === 'EN_SUBSANACION' && (
            <div className="p-4 bg-amber-50 border-2 border-amber-300 rounded-xl text-xs space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-amber-950">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>Pliego de Observaciones Pendiente de Subsanación</span>
                </div>
                <span className="font-mono text-[11px] text-amber-800 bg-amber-200/60 px-2 py-0.5 rounded border border-amber-300">
                  Acción del Solicitante
                </span>
              </div>

              <div className="bg-white/95 p-3 rounded-lg border border-amber-200 text-amber-950 leading-relaxed whitespace-pre-line font-sans">
                {rfc.subsanacionNotes || 'Faltan antecedentes probatorios del impacto transaccional en la pasarela.'}
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px] text-amber-900 border-t border-amber-200/80 pt-2 font-mono">
                <span>Observado por Gestor: <strong>{rfc.observedBy || 'Analista de Requerimientos'}</strong></span>
                {rfc.observedAt && (
                  <span>Fecha: {new Date(rfc.observedAt).toLocaleString('es-PE')}</span>
                )}
              </div>

              {/* Botón para que el Solicitante subsane */}
              <div className="pt-2 border-t border-amber-200 flex flex-wrap items-center justify-between gap-3">
                {activeRoleId === 'PU-01' ? (
                  (rfc.requesterId === currentUser.id) ? (
                    <Link
                      to={`/rfcs/${rfc.id}/edit`}
                      data-testid="btn-go-subsanacion"
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition-colors shadow-xs cursor-pointer"
                    >
                      <FileCode className="w-4 h-4" />
                      <span>Subsanar Solicitud</span>
                    </Link>
                  ) : (
                    <span className="text-xs text-amber-900 italic">
                      * Solicitud registrada por {rfc.requesterName}. La subsanación está reservada al autor del expediente.
                    </span>
                  )
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] text-amber-900">
                      * La subsanación debe ser efectuada por el Solicitante ({rfc.requesterName}).
                    </span>
                    {currentUser.allowedRoleIds.includes('PU-01') && (
                      <span className="text-[11px] font-medium text-amber-950 italic">
                        (Su cuenta tiene asignado el rol de Solicitante. Inicie sesión con dicho perfil para subsanar).
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* CASO 3: RFC CLASIFICADA O EN ANALISIS TECNICO TRAS ADMISIÓN */}
          {(rfc.status === 'CLASIFICADA' || rfc.status === 'EN_ANALISIS_TECNICO') && !rfc.technicalImpact && (
            <div className="p-4 bg-emerald-50 border border-emerald-300 rounded-xl text-xs space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-emerald-950">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Solicitud Admitida Formalmente — Pendiente de Dictamen de Arquitectura</span>
                </div>
                <span className="font-mono text-[11px] text-emerald-800 bg-emerald-200/60 px-2 py-0.5 rounded border border-emerald-300">
                  Evaluación Técnica
                </span>
              </div>
              <p className="text-emerald-900 leading-relaxed bg-white/80 p-3 rounded-lg border border-emerald-200">
                {rfc.admissionNotes || 'Solicitud admitida formalmente tras verificación de completitud y pertinencia.'}
              </p>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px] text-emerald-800 border-t border-emerald-200 pt-1.5 font-mono">
                <span>Admitido por: <strong>{rfc.admittedBy || 'Gestor SCM'}</strong></span>
                {rfc.admittedAt && (
                  <span>Fecha: {new Date(rfc.admittedAt).toLocaleString('es-PE')}</span>
                )}
              </div>

              {/* Botón de acción contextual para Arquitecto (PU-03) */}
              <div className="pt-2 border-t border-emerald-200 flex flex-wrap items-center justify-between gap-3">
                {activeRoleId === 'PU-03' ? (
                  rfc.requesterId !== currentUser.id ? (
                    <Link
                      to={`/rfcs/${rfc.id}/impact-analysis`}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-upt-primary hover:bg-upt-primary-hover text-white font-bold text-xs transition-colors shadow-xs cursor-pointer"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>Realizar Análisis de Impacto Técnico</span>
                    </Link>
                  ) : (
                    <span className="text-xs text-amber-900 italic font-medium">
                      * Incompatibilidad SoD: Usted registró esta solicitud como Solicitante y tiene prohibido evaluarla técnicamente (RN-05).
                    </span>
                  )
                ) : (
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-emerald-900">
                    <span>* El análisis de impacto técnico debe ser elaborado por el Arquitecto / Especialista Técnico (PU-03).</span>
                    {currentUser.allowedRoleIds.includes('PU-03') && (
                      <span className="font-semibold text-emerald-950 italic">
                        (Su cuenta tiene asignado el rol de Arquitecto. Inicie sesión con dicho perfil para evaluar).
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* CASO 4: RFC DESESTIMADA */}
          {rfc.status === 'DESESTIMADA' && (
            <div className="p-4 bg-gray-100 border border-gray-300 rounded-xl text-xs space-y-2">
              <div className="flex items-center gap-2 font-bold text-gray-900">
                <XCircle className="w-4 h-4 text-gray-600 shrink-0" />
                <span>Solicitud Desestimada</span>
              </div>
              <p className="text-gray-700 leading-relaxed bg-white/80 p-3 rounded-lg border border-gray-200">
                <strong>Fundamentación del cierre:</strong> {rfc.dismissalReason || 'Cierre formal anticipado por falta de sustento técnico o desistimiento voluntario.'}
              </p>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px] text-gray-600 border-t border-gray-200 pt-1.5 font-mono">
                <span>Responsable del cierre: <strong>{rfc.dismissedBy || 'Gestor SCM'}</strong></span>
                {rfc.dismissedAt && (
                  <span>Fecha: {new Date(rfc.dismissedAt).toLocaleString('es-PE')}</span>
                )}
              </div>
            </div>
          )}

          {/* Footer de Estado */}
          <div className="pt-2 border-t border-blue-200/80 flex items-center justify-between text-xs text-upt-muted">
            <span className="text-[11px]">
              Fase de admisión y subsanación de la solicitud
            </span>
            <span className="font-mono text-[11px] text-upt-secondary font-semibold">
              Estado Actual: {rfc.status}
            </span>
          </div>
        </div>
      )}

      {/* VARIANTE WF-06B: EN_ANALISIS_TECNICO / EN_EVALUACION */}
      {isVariantB && (
        <div className="bg-purple-50/70 border border-purple-200 rounded-2xl p-5 shadow-xs space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-purple-100 text-purple-900 rounded-lg shrink-0 mt-0.5">
                <FileCode className="w-5 h-5 text-purple-800" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-purple-200/70 text-purple-900">
                    Evaluación de Impacto y Dictamen
                  </span>
                </div>
                <h3 className="text-sm font-bold text-purple-950">
                  {rfc.status === 'EN_ANALISIS_TECNICO'
                    ? 'Evaluación Técnica de Impacto en Curso'
                    : 'Deliberación Colegiada y Dictamen'}
                </h3>
                <p className="text-xs text-purple-900 leading-relaxed">
                  {rfc.status === 'EN_ANALISIS_TECNICO'
                    ? 'El Arquitecto está evaluando la afectación a la Triple Restricción (Alcance, Tiempo, Costo) y el nivel de riesgo técnico para ratificar la clasificación.'
                    : `La solicitud cuenta con informe técnico de impacto y está siendo evaluada por ${
                        rfc.classification === 'CAMBIO_MAYOR'
                          ? 'el Comité de Control de Cambios (CCB)'
                          : 'la Autoridad Operativa Delegada (Cambio Menor)'
                      }.`}
                </p>
              </div>
            </div>

            <div className="shrink-0 text-right">
              <span className="text-[10px] font-mono text-purple-800 block">Actor Responsable:</span>
              <span className="text-xs font-bold text-purple-950">{statusMeta.responsibleActor}</span>
            </div>
          </div>

          {rfc.status === 'EN_EVALUACION' && rfc.classification === 'CAMBIO_MENOR' && (
            <div className="pt-2 border-t border-purple-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-purple-900">
              <span className="font-medium">
                {delegatedStatus?.overallStatus === 'PENDIENTE' && (delegatedStatus.gestorApproval || delegatedStatus.architectApproval)
                  ? 'Autorización delegada en curso: 1 de 2 firmas registradas.'
                  : 'Autorización delegada pendiente: requiere la doble firma de Gestor SCM y Arquitecto.'}
              </span>
              {['PU-02', 'PU-03'].includes(activeRoleId || '') && (
                <Link
                  to={`/rfcs/${rfc.id}/minor-approval`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-purple-700 text-white hover:bg-purple-800 transition-colors shadow-xs shrink-0"
                >
                  <ShieldCheck className="w-4 h-4" />
                  Gestionar Autorización Delegada
                </Link>
              )}
            </div>
          )}

          {rfc.status === 'EN_EVALUACION' && rfc.classification === 'CAMBIO_MAYOR' && (
            <div className="pt-2 border-t border-purple-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-purple-900">
              <span className="font-medium">
                {ccbSession
                  ? `Deliberación colegiada del CCB en curso (${ccbTally.total} voto(s) registrado(s)).`
                  : 'Expediente a la espera de convocatoria y deliberación del Comité de Control de Cambios.'}
              </span>
              {activeRoleId === 'PU-04' && (
                <Link
                  to={`/rfcs/${rfc.id}/ccb-deliberation`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-purple-700 text-white hover:bg-purple-800 transition-colors shadow-xs shrink-0"
                >
                  <Users className="w-4 h-4" />
                  Acceder a la Sala CCB
                </Link>
              )}
            </div>
          )}

          <div className="pt-2 border-t border-purple-200/80 flex items-center justify-between text-xs text-purple-800">
            <span className="text-[11px]">
              * Las operaciones de dictamen colegiado se gestionan a través del comité de cambios.
            </span>
            <span className="font-mono text-[11px] font-semibold">{rfc.status}</span>
          </div>
        </div>
      )}

      {/* VARIANTE WF-06C: AUTORIZADA / ORDEN_EMITIDA / IMPLEMENTACION / PRUEBAS / ACEPTACION / IMPLEMENTADA */}
      {isVariantC && (
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-5 shadow-xs space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-emerald-100 text-emerald-900 rounded-lg shrink-0 mt-0.5">
                <CheckCircle className="w-5 h-5 text-emerald-800" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-200/70 text-emerald-900">
                    Ejecución, Calidad y Cierre de Configuración
                  </span>
                </div>
                <h3 className="text-sm font-bold text-emerald-950">
                  {rfc.status === 'IMPLEMENTADA'
                    ? 'Expediente Cerrado Exitosamente con Doble Conformidad (QA + UAT)'
                    : `Expediente en Ejecución Operativa SCM — Estado: ${statusMeta.label}`}
                </h3>
                <p className="text-xs text-emerald-900 leading-relaxed">
                  {rfc.status === 'IMPLEMENTADA'
                    ? 'La modificación fue incorporada a la Biblioteca Maestra, se congeló la nueva Línea Base con firma SHA-256 y se formalizó el cierre del cambio.'
                    : `El expediente avanza a través de las fases de implementación, verificación de calidad en Biblioteca de Soporte y suscripción formal de Acta UAT.`}
                </p>
              </div>
            </div>

            <div className="shrink-0 text-right">
              <span className="text-[10px] font-mono text-emerald-800 block">Actor Responsable:</span>
              <span className="text-xs font-bold text-emerald-950">{statusMeta.responsibleActor}</span>
            </div>
          </div>

          {linkedEcn && (
            <div className="p-3 bg-white/80 border border-emerald-200 rounded-xl text-xs flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-upt-primary">Orden de Cambio Asociada:</span>
                <span className="font-mono font-bold text-emerald-800 bg-emerald-100/70 px-2 py-0.5 rounded">
                  {linkedEcn.code}
                </span>
                <span className="text-upt-muted hidden sm:inline">({linkedEcn.status})</span>
              </div>
              <span className="text-[11px] text-upt-muted font-mono">
                Desarrollador: {linkedEcn.assignedDeveloperName}
              </span>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* PESTAÑAS ESTRUCTURADAS DEL EXPEDIENTE 360° (PRES-04 / PRES-07) */}
      {/* ========================================================================= */}
      <div className="bg-upt-surface border border-upt-border rounded-2xl shadow-xs overflow-hidden">
        {/* Barra de Pestañas */}
        <div className="flex items-center overflow-x-auto border-b border-upt-border bg-upt-bg/30 px-3 scrollbar-none select-none">
          {[
            { id: 'resumen', label: 'Resumen y justificación' },
            { id: 'ecs', label: 'Elementos afectados (ECS)' },
            { id: 'impacto', label: 'Análisis de impacto' },
            { id: 'dictamen', label: 'Evaluación y dictamen' },
            { id: 'ecn', label: 'Orden de cambio (ECN)' },
            { id: 'qa', label: 'Calidad y pruebas' },
            { id: 'auditoria', label: 'Historial y auditoría' },
          ].map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id as DetailTab)}
                className={`px-4 py-3 text-xs font-semibold whitespace-nowrap border-b-2 transition-all cursor-pointer ${
                  isActive
                    ? 'border-upt-bright text-upt-primary bg-white shadow-2xs font-bold'
                    : 'border-transparent text-upt-muted hover:text-upt-text hover:bg-upt-bg/60'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Contenido de la Pestaña Activa */}
        <div className="p-6 sm:p-8">
          
          {/* ===================================================================== */}
          {/* PESTAÑA 1: RESUMEN Y JUSTIFICACIÓN */}
          {/* ===================================================================== */}
          {activeTab === 'resumen' && (
            <div className="space-y-6 animate-in fade-in">
              <div className="space-y-1">
                <h3 className="text-base font-bold text-upt-primary">
                  Descripción y Justificación de Negocio
                </h3>
                <p className="text-xs text-upt-muted">
                  Fundamentación operativa y técnica radicada por el Solicitante para la apertura del expediente.
                </p>
              </div>

              {/* Título Formal */}
              <div className="p-4 rounded-xl bg-upt-bg/50 border border-upt-border space-y-1">
                <span className="text-[11px] font-semibold text-upt-muted block uppercase tracking-wide">
                  Título Formal de la Solicitud
                </span>
                <p className="text-sm font-bold text-upt-primary">{rfc.title}</p>
              </div>

              {/* Descripción Detallada */}
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-upt-text flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-upt-secondary" />
                  Descripción Detallada del Requerimiento o Falla:
                </span>
                <div className="p-4 rounded-xl bg-white border border-upt-border text-xs sm:text-sm text-upt-text leading-relaxed whitespace-pre-line shadow-2xs">
                  {rfc.description}
                </div>
              </div>

              {/* Justificación de Negocio */}
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-upt-text flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-upt-secondary" />
                  Justificación de Negocio / Valor Agregado:
                </span>
                <div className="p-4 rounded-xl bg-white border border-upt-border text-xs sm:text-sm text-upt-text leading-relaxed whitespace-pre-line shadow-2xs">
                  {rfc.justification}
                </div>
              </div>

              {/* Propuesta Técnica Sugerida */}
              {rfc.proposedSolution ? (
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-upt-text flex items-center gap-1.5">
                    <FileCode className="w-4 h-4 text-upt-secondary" />
                    Propuesta Técnica Sugerida por el Solicitante:
                  </span>
                  <div className="p-4 rounded-xl bg-white border border-upt-border text-xs sm:text-sm text-upt-text leading-relaxed whitespace-pre-line shadow-2xs">
                    {rfc.proposedSolution}
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-upt-bg/40 border border-upt-border text-xs text-upt-muted italic">
                  No se registró propuesta técnica preliminar. La solución técnica será formulada en la fase de análisis de impacto.
                </div>
              )}

              {/* Notas de Descargo y Subsanación */}
              {rfc.subsanacionResponseNotes && (
                <div className="space-y-1.5 p-4 rounded-xl bg-blue-50/70 border border-blue-200">
                  <span className="text-xs font-semibold text-upt-primary flex items-center gap-1.5">
                    <FileCheck2 className="w-4 h-4 text-upt-secondary" />
                    Notas de Descargo y Subsanación formuladas por el Solicitante:
                  </span>
                  <div className="p-3 rounded-lg bg-white border border-blue-100 text-xs sm:text-sm text-upt-text leading-relaxed whitespace-pre-line shadow-2xs">
                    {rfc.subsanacionResponseNotes}
                  </div>
                  {rfc.subsanatedAt && (
                    <span className="text-[10px] font-mono text-upt-muted block pt-1">
                      Fecha de Subsanación: {new Date(rfc.subsanatedAt).toLocaleString('es-PE')}
                    </span>
                  )}
                </div>
              )}

              {/* Archivos de Sustento Adjuntos */}
              <div className="space-y-2 pt-2 border-t border-upt-border">
                <span className="text-xs font-semibold text-upt-text flex items-center gap-1.5">
                  <Paperclip className="w-4 h-4 text-upt-secondary" />
                  Documentación Técnica y Evidencias Adjuntas:
                </span>

                {rfc.attachments && rfc.attachments.length > 0 ? (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {rfc.attachments.map((file) => (
                      <div
                        key={file}
                        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-blue-50/70 border border-blue-200 text-xs font-mono text-upt-secondary shadow-2xs"
                      >
                        <Paperclip className="w-3.5 h-3.5 text-upt-secondary" />
                        <span className="font-medium text-upt-text">{file}</span>
                        <span className="text-[10px] text-upt-muted bg-white px-1.5 py-0.5 rounded border border-blue-100">
                          Registrado
                        </span>
                      </div>
                    ))}
                    <div className="w-full text-[11px] text-upt-muted italic pt-1">
                      * Archivos probatorios referenciados formalmente en el registro. En el prototipo no se ejecutan descargas ficticias de binarios.
                    </div>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-xl bg-upt-bg/40 border border-upt-border text-xs text-upt-muted">
                    No se adjuntaron archivos adicionales de respaldo para esta solicitud.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ===================================================================== */}
          {/* PESTAÑA 2: ECS AFECTADOS */}
          {/* ===================================================================== */}
          {activeTab === 'ecs' && (
            <div className="space-y-6 animate-in fade-in">
              <div className="space-y-1">
                <h3 className="text-base font-bold text-upt-primary">
                  Elementos de Configuración de Software (ECS) Vinculados
                </h3>
                <p className="text-xs text-upt-muted">
                  Artefactos de software identificados para intervención y sujetos a control de bibliotecas y bloqueos.
                </p>
              </div>

              {/* Tarjeta del ECS Principal */}
              {ecsInfo ? (
                <div className="p-5 rounded-2xl bg-white border border-upt-border shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-upt-border pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2 rounded-lg bg-blue-50 text-upt-primary border border-blue-200">
                        <Layers className="w-5 h-5" />
                      </div>
                      <div>
                        <span className="font-mono text-xs font-bold text-upt-primary">{ecsInfo.code}</span>
                        <h4 className="text-sm font-bold text-upt-text">
                          <Link
                            to={`/projects/${resolvedProjectSlug}/ecs/${ecsInfo.id}`}
                            className="hover:text-upt-primary hover:underline transition-colors"
                          >
                            {ecsInfo.name}
                          </Link>
                        </h4>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold ${
                          ecsInfo.currentLibrary === 'MAESTRA'
                            ? 'bg-emerald-50 text-emerald-900 border border-emerald-300'
                            : ecsInfo.currentLibrary === 'SOPORTE'
                            ? 'bg-blue-50 text-upt-secondary border border-blue-200'
                            : 'bg-amber-50 text-amber-900 border border-amber-300'
                        }`}
                      >
                        Biblioteca {ecsInfo.currentLibrary}
                      </span>
                      {ecsInfo.lock?.isLocked && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-red-50 text-red-900 border border-red-300">
                          <Lock className="w-3 h-3" />
                          Bloqueado
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs font-mono">
                    <div>
                      <span className="text-upt-muted block text-[11px]">Tipo de ECS:</span>
                      <span className="font-semibold text-upt-text">{ecsInfo.type}</span>
                    </div>
                    <div>
                      <span className="text-upt-muted block text-[11px]">Versión en Línea Base:</span>
                      <span className="font-semibold text-upt-text">v{ecsInfo.currentVersion}</span>
                    </div>
                    <div>
                      <span className="text-upt-muted block text-[11px]">Proyecto Propietario:</span>
                      <span className="font-semibold text-upt-text">{rfc.projectName} ({ecsInfo.projectId})</span>
                    </div>
                  </div>

                  {ecsInfo.description && (
                    <div className="pt-2 border-t border-upt-border/80 text-xs text-upt-muted">
                      <span className="font-semibold text-upt-text-secondary block mb-0.5">Propósito del ECS:</span>
                      <p>{ecsInfo.description}</p>
                    </div>
                  )}

                  {/* Estado de Bloqueo RN-06 */}
                  {ecsInfo.lock?.isLocked && (
                    <div className="p-3 bg-red-50/70 border border-red-200 rounded-xl text-xs space-y-1">
                      <div className="font-semibold text-red-900 flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-red-700" />
                        <span>Bloqueo de Sincronización Activo</span>
                      </div>
                      <p className="text-red-800 text-[11px]">
                        Bloqueado por <strong className="font-semibold">{ecsInfo.lock.lockedByUserName || 'Administrador SCM'}</strong> para la orden{' '}
                        <strong className="font-mono">{ecsInfo.lock.ecnId || 'ECN activa'}</strong>
                        {ecsInfo.lock.lockedAt && ` desde el ${new Date(ecsInfo.lock.lockedAt).toLocaleString()}`}.
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-upt-bg border border-upt-border text-xs text-upt-muted flex items-center justify-between gap-2">
                  <span>
                    ECS referenciado: <strong className="font-mono text-upt-text">{rfc.affectedEcsName}</strong> ({rfc.affectedEcsId}).
                  </span>
                  <Link
                    to={`/projects/${resolvedProjectSlug}/ecs/${rfc.affectedEcsId}`}
                    className="font-semibold text-upt-primary hover:underline"
                  >
                    Ver ficha del ECS &rarr;
                  </Link>
                </div>
              )}

              {/* ECS adicionales identificados en el análisis técnico */}
              {rfc.technicalImpact?.affectedEcsIds && rfc.technicalImpact.affectedEcsIds.length > 1 && (
                <div className="space-y-2 pt-2">
                  <span className="text-xs font-semibold text-upt-text">
                    ECS Secundarios Identificados en Evaluación de Impacto:
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {rfc.technicalImpact.affectedEcsIds
                      .filter((id) => id !== rfc.affectedEcsId)
                      .map((id) => (
                        <Link
                          key={id}
                          to={`/projects/${resolvedProjectSlug}/ecs/${id}`}
                          className="font-mono text-xs px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-upt-primary font-semibold hover:bg-blue-100 transition-colors"
                        >
                          {id}
                        </Link>
                      ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ===================================================================== */}
          {/* PESTAÑA 3: ANÁLISIS DE IMPACTO TÉCNICO (CU-06) */}
          {/* ===================================================================== */}
          {activeTab === 'impacto' && (
            <div className="space-y-6 animate-in fade-in">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-upt-border pb-3">
                <div className="space-y-0.5">
                  <h3 className="text-base font-bold text-upt-primary">
                    Informe Técnico de Impacto
                  </h3>
                  <p className="text-xs text-upt-muted">
                    Evaluación de viabilidad, dependencias y afectación a la Triple Restricción emitida por Arquitectura (RN-05).
                  </p>
                </div>
                {rfc.technicalImpact && (
                  <span className="text-[11px] font-mono font-bold px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-300 self-start sm:self-auto">
                    Dictamen Congelado
                  </span>
                )}
              </div>

              {rfc.technicalImpact ? (
                <div className="space-y-5">
                  {/* Ficha Resumen del Dictamen de Arquitectura */}
                  <div className="p-5 rounded-2xl bg-white border border-upt-border shadow-xs space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-upt-border pb-3">
                      <div>
                        <span className="text-[11px] text-upt-muted font-mono block">Especialista Evaluador (Arquitecto PU-03):</span>
                        <div className="font-bold text-upt-primary text-sm flex items-center gap-2">
                          <span>{rfc.technicalImpact.architectName}</span>
                          <span className="text-[10px] font-mono text-upt-muted">({rfc.technicalImpact.architectId})</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className={`text-xs font-bold px-3 py-1 rounded-xl border ${
                          (rfc.classification || rfc.technicalImpact.classification) === 'CAMBIO_MAYOR'
                            ? 'bg-purple-50 text-purple-900 border-purple-200'
                            : 'bg-blue-50 text-blue-900 border-blue-200'
                        }`}>
                          {(rfc.classification || rfc.technicalImpact.classification) === 'CAMBIO_MAYOR' ? 'Cambio Mayor (CCB)' : 'Cambio Menor (Doble Llave)'}
                        </span>
                        <div className="text-right text-[11px] text-upt-muted font-mono">
                          <span>Fecha: </span>
                          <span className="text-upt-text font-semibold">
                            {new Date(rfc.technicalImpact.reportDate).toLocaleDateString('es-PE')}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Descripción de impacto */}
                    <div className="space-y-1">
                      <span className="text-xs font-semibold text-upt-text">
                        Afectación Arquitectural y de Seguridad:
                      </span>
                      <p className="text-xs sm:text-sm text-upt-text-secondary leading-relaxed bg-upt-bg/40 p-3.5 rounded-xl border border-upt-border">
                        {rfc.technicalImpact.architectureImpactDescription}
                      </p>
                    </div>

                    {/* Métricas de la Triple Restricción */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-2">
                      <div className="p-3 rounded-xl bg-upt-bg/50 border border-upt-border">
                        <span className="text-upt-muted block text-[11px]">Esfuerzo Estimado:</span>
                        <span className="font-bold text-upt-primary text-sm font-mono">
                          {rfc.technicalImpact.estimatedEffortHours} hrs
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-upt-bg/50 border border-upt-border">
                        <span className="text-upt-muted block text-[11px]">Presupuesto Estimado:</span>
                        <span className="font-bold text-upt-primary text-sm font-mono">
                          S/. {rfc.technicalImpact.estimatedCost.toLocaleString()}
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-upt-bg/50 border border-upt-border">
                        <span className="text-upt-muted block text-[11px]">Plazo de Ejecución:</span>
                        <span className="font-bold text-upt-primary text-sm font-mono">
                          {rfc.technicalImpact.estimatedDurationDays} días útiles
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-upt-bg/50 border border-upt-border">
                        <span className="text-upt-muted block text-[11px]">Riesgo Técnico:</span>
                        <span
                          className={`font-bold text-xs uppercase ${
                            rfc.technicalImpact.technicalRisk === 'ALTO'
                              ? 'text-red-700'
                              : rfc.technicalImpact.technicalRisk === 'MEDIO'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {rfc.technicalImpact.technicalRisk}
                        </span>
                      </div>
                    </div>

                    {/* Indicador de Triple Restricción */}
                    <div className="p-3 bg-blue-50/50 rounded-xl border border-blue-200 text-xs flex flex-wrap items-center justify-between gap-3">
                      <span className="font-semibold text-upt-primary">Afectación de Alcance, Tiempo y Costo:</span>
                      <div className="flex items-center gap-3 text-[11px]">
                        <span className={rfc.technicalImpact.tripleConstraintImpact.scopeAffected ? 'text-upt-primary font-bold' : 'text-upt-muted'}>
                          {rfc.technicalImpact.tripleConstraintImpact.scopeAffected ? '✓ Alcance Afectado' : '✗ Alcance No Afectado'}
                        </span>
                        <span className={rfc.technicalImpact.tripleConstraintImpact.scheduleAffected ? 'text-upt-primary font-bold' : 'text-upt-muted'}>
                          {rfc.technicalImpact.tripleConstraintImpact.scheduleAffected ? '✓ Cronograma Afectado' : '✗ Cronograma Intacto'}
                        </span>
                        <span className={rfc.technicalImpact.tripleConstraintImpact.costAffected ? 'text-upt-primary font-bold' : 'text-upt-muted'}>
                          {rfc.technicalImpact.tripleConstraintImpact.costAffected ? '✓ Presupuesto Adicional' : '✗ Sin Costo Adicional'}
                        </span>
                      </div>
                    </div>

                    {/* ECS Afectados y Plan de Contingencia */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs pt-2">
                      <div className="space-y-1.5 p-3 rounded-xl bg-slate-50 border border-slate-200">
                        <span className="font-bold text-upt-primary block">ECS Involucrados:</span>
                        <div className="flex flex-wrap gap-1.5">
                          {rfc.technicalImpact.affectedEcsIds.map((id) => (
                            <span key={id} className="font-mono text-[10px] px-2 py-0.5 rounded bg-white border border-slate-300 font-semibold text-slate-800">
                              {id}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5 p-3 rounded-xl bg-slate-50 border border-slate-200">
                        <span className="font-bold text-upt-primary block">Plan de Contingencia / Rollback:</span>
                        <p className="text-upt-muted text-[11px] leading-relaxed">
                          {(rfc.technicalImpact as any).rollbackPlan || 'Restauración de versión anterior desde Biblioteca Maestra y rollback de scripts.'}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                /* Estado Pendiente Real con Acción Contextual */
                <div className="p-8 rounded-2xl bg-upt-bg/50 border border-upt-border text-center space-y-4">
                  <Clock className="w-10 h-10 text-upt-secondary mx-auto" />
                  <div className="max-w-md mx-auto space-y-1.5">
                    <h4 className="text-sm font-bold text-upt-text">
                      Informe Técnico de Impacto Pendiente
                    </h4>
                    <p className="text-xs text-upt-muted leading-relaxed">
                      Esta solicitud aún no cuenta con informe técnico de impacto registrado. Conforme a RN-05, el Arquitecto de Software emitirá este dictamen una vez admitida la solicitud.
                    </p>
                  </div>
                  <div className="flex flex-col items-center gap-3 pt-2">
                    <span className="text-[11px] font-mono font-medium text-blue-900 bg-blue-50 px-3 py-1 rounded-lg border border-blue-200">
                      Estado actual: {rfc.status} &bull; Requiere evaluación técnica
                    </span>

                    {(rfc.status === 'CLASIFICADA' || rfc.status === 'EN_ANALISIS_TECNICO') && activeRoleId === 'PU-03' && (
                      rfc.requesterId !== currentUser.id ? (
                        <Link
                          to={`/rfcs/${rfc.id}/impact-analysis`}
                          data-testid="btn-go-impact-analysis"
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-upt-primary hover:bg-upt-primary-hover text-white text-xs font-bold transition-all shadow-md cursor-pointer"
                        >
                          <Sparkles className="w-4 h-4" />
                          <span>Realizar Análisis de Impacto Técnico</span>
                        </Link>
                      ) : (
                        <span className="text-xs text-amber-800 bg-amber-50 px-3 py-1.5 rounded-lg border border-amber-200">
                          Incompatibilidad SoD: Usted registró esta solicitud y no puede evaluar su impacto técnico.
                        </span>
                      )
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ===================================================================== */}
          {/* PESTAÑA 4: EVALUACIÓN Y DICTAMEN */}
          {/* ===================================================================== */}
          {activeTab === 'dictamen' && (
            <div className="space-y-6 animate-in fade-in">
              <div className="space-y-1">
                <h3 className="text-base font-bold text-upt-primary">
                  Evaluación Colegiada y Dictamen de Decisión
                </h3>
                <p className="text-xs text-upt-muted">
                  Resolución emitida por el Comité de Control de Cambios (CCB) o por la Autoridad Delegada (Doble Llave).
                </p>
              </div>

              {['AUTORIZADA', 'ORDEN_EMITIDA', 'EN_IMPLEMENTACION', 'EN_PRUEBAS', 'EN_ACEPTACION', 'IMPLEMENTADA'].includes(rfc.status) ? (
                <div className="p-5 rounded-2xl bg-white border border-emerald-300 shadow-xs space-y-4">
                  <div className="flex items-center justify-between border-b border-upt-border pb-3">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                      <span className="font-bold text-sm text-emerald-950">
                        DICTAMEN APROBATORIO FORMAL EMITIDO
                      </span>
                    </div>
                    <span className="font-mono text-xs font-bold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded border border-emerald-200">
                      {rfc.classification === 'CAMBIO_MAYOR' ? 'Aprobación del Comité (CCB)' : 'Autorización Delegada'}
                    </span>
                  </div>

                  <p className="text-xs sm:text-sm text-upt-text-secondary leading-relaxed">
                    {rfc.classification === 'CAMBIO_MAYOR'
                      ? 'El Comité de Control de Cambios (CCB) evaluó colegiadamente el informe técnico de impacto y aprobó unánimemente la procedencia del cambio para emisión de la correspondiente orden ECN.'
                      : 'El Gestor y el Especialista Técnico ejercieron la Autorización Delegada Compartida (regla de Doble Llave sin quorum CCB) para este Cambio Menor.'}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono pt-2 border-t border-upt-border/80">
                    <div>
                      <span className="text-upt-muted block text-[11px]">Tipo de Votación:</span>
                      <span className="font-semibold text-upt-text">
                        {rfc.classification === 'CAMBIO_MAYOR' ? 'Votación Colegiada Ordinaria' : 'Doble Firma Delegada'}
                      </span>
                    </div>
                    <div>
                      <span className="text-upt-muted block text-[11px]">Habilitación Operativa:</span>
                      <span className="font-semibold text-emerald-800">Emisión de ECN / Check-Out de ECS</span>
                    </div>
                    {rfc.authorizedBy && (
                      <div>
                        <span className="text-upt-muted block text-[11px]">Autorizado por:</span>
                        <span className="font-semibold text-upt-text">{rfc.authorizedBy}</span>
                      </div>
                    )}
                    {rfc.authorizedAt && (
                      <div>
                        <span className="text-upt-muted block text-[11px]">Fecha de Autorización:</span>
                        <span className="font-semibold text-upt-text">{new Date(rfc.authorizedAt).toLocaleString('es-PE')}</span>
                      </div>
                    )}
                  </div>
                </div>
              ) : rfc.status === 'RECHAZADA' ? (
                <div className="p-5 rounded-2xl bg-red-50 border border-red-300 shadow-xs space-y-3">
                  <div className="flex items-center gap-2 text-red-900 font-bold">
                    <XCircle className="w-5 h-5 text-upt-error" />
                    <span>Dictamen Negativo / Cambio Rechazado</span>
                  </div>
                  <p className="text-xs text-red-800 leading-relaxed">
                    {rfc.rejectionReason || 'El cambio fue rechazado por el Comité debido a inviabilidad operativa en ventana de producción.'}
                  </p>
                </div>
              ) : rfc.status === 'DESESTIMADA' ? (
                <div className="p-5 rounded-2xl bg-gray-100 border border-gray-300 text-xs space-y-3">
                  <div className="flex items-center gap-2 font-bold text-gray-900">
                    <XCircle className="w-5 h-5 text-gray-700" />
                    <span>Solicitud Desestimada en Revisión Inicial</span>
                  </div>
                  <p className="text-gray-800 leading-relaxed bg-white/80 p-3 rounded-lg border border-gray-200">
                    {rfc.dismissalReason || 'Cierre formal anticipado por falta de sustento técnico o desistimiento voluntario.'}
                  </p>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px] text-gray-600 border-t border-gray-200 pt-2 font-mono">
                    <span>Responsable del cierre: {rfc.dismissedBy || 'Gestor SCM'}</span>
                    {rfc.dismissedAt && (
                      <span>Fecha: {new Date(rfc.dismissedAt).toLocaleString('es-PE')}</span>
                    )}
                  </div>
                </div>
              ) : rfc.status === 'CLASIFICADA' ? (
                <div className="p-5 rounded-2xl bg-blue-50 border border-blue-300 text-xs space-y-3">
                  <div className="flex items-center gap-2 font-bold text-upt-primary">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                    <span>Dictamen Preliminar de Admisión</span>
                  </div>
                  <p className="text-upt-text-secondary leading-relaxed bg-white/90 p-3 rounded-lg border border-blue-200">
                    {rfc.admissionNotes || 'Solicitud admitida formalmente tras verificación de completitud y pertinencia.'}
                  </p>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px] text-upt-muted border-t border-blue-200 pt-2 font-mono">
                    <span>Admitido por: {rfc.admittedBy || 'Gestor SCM'}</span>
                    {rfc.admittedAt && (
                      <span>Fecha: {new Date(rfc.admittedAt).toLocaleString('es-PE')}</span>
                    )}
                  </div>
                  <div className="pt-1 text-[11px] text-upt-primary font-semibold">
                    * El dictamen definitivo se emitirá tras la elaboración del informe técnico de impacto.
                  </div>
                </div>
              ) : rfc.status === 'EN_EVALUACION' && rfc.classification === 'CAMBIO_MENOR' ? (
                /* Proceso Activo de Autorización Delegada (CU-30: Doble Llave) */
                <div className="p-6 rounded-2xl bg-white border border-purple-200 shadow-xs space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-upt-border pb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="w-5 h-5 text-purple-700" />
                        <h4 className="text-base font-bold text-upt-primary">
                          Autorización Delegada Compartida (Doble Llave)
                        </h4>
                      </div>
                      <p className="text-xs text-upt-muted mt-1 leading-relaxed">
                        Este cambio menor requiere la concurrencia independiente de dos vistos buenos (Gestor SCM y Arquitecto de Software) con cuentas de usuario distintas.
                      </p>
                    </div>
                    <span className="shrink-0 self-start sm:self-auto font-mono text-xs font-bold text-purple-900 bg-purple-100 px-3 py-1 rounded-full border border-purple-200">
                      {delegatedStatus?.gestorApproval && delegatedStatus?.architectApproval
                        ? '2 de 2 Firmas'
                        : delegatedStatus?.gestorApproval || delegatedStatus?.architectApproval
                        ? '1 de 2 Firmas'
                        : '0 de 2 Firmas'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Llave 1: Gestor SCM */}
                    <div className={`p-4 rounded-xl border ${delegatedStatus?.gestorApproval ? 'bg-emerald-50/60 border-emerald-200' : 'bg-amber-50/60 border-amber-200'} space-y-2`}>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-upt-primary">Visto Bueno de Viabilidad Operativa</span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded font-mono ${delegatedStatus?.gestorApproval ? 'bg-emerald-200/80 text-emerald-900' : 'bg-amber-200/80 text-amber-900'}`}>
                          {delegatedStatus?.gestorApproval ? 'FIRMADO (GESTOR)' : 'PENDIENTE (GESTOR)'}
                        </span>
                      </div>
                      {delegatedStatus?.gestorApproval ? (
                        <div className="space-y-1.5 text-xs text-upt-text">
                          <p className="font-semibold text-emerald-950">{delegatedStatus.gestorApproval.userName}</p>
                          <p className="text-[11px] text-upt-muted font-mono">{new Date(delegatedStatus.gestorApproval.decidedAt).toLocaleString('es-PE')}</p>
                          <p className="text-xs text-upt-text-secondary italic bg-white/70 p-2 rounded border border-emerald-100">
                            "{delegatedStatus.gestorApproval.justification}"
                          </p>
                        </div>
                      ) : (
                        <p className="text-xs text-amber-900 leading-relaxed">
                          Pendiente de evaluación y visto bueno por un Gestor de Configuración de Software.
                        </p>
                      )}
                    </div>

                    {/* Llave 2: Arquitecto de Software */}
                    <div className={`p-4 rounded-xl border ${delegatedStatus?.architectApproval ? 'bg-emerald-50/60 border-emerald-200' : 'bg-amber-50/60 border-amber-200'} space-y-2`}>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-upt-primary">Visto Bueno de Viabilidad Técnica</span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded font-mono ${delegatedStatus?.architectApproval ? 'bg-emerald-200/80 text-emerald-900' : 'bg-amber-200/80 text-amber-900'}`}>
                          {delegatedStatus?.architectApproval ? 'FIRMADO (ARQUITECTO)' : 'PENDIENTE (ARQUITECTO)'}
                        </span>
                      </div>
                      {delegatedStatus?.architectApproval ? (
                        <div className="space-y-1.5 text-xs text-upt-text">
                          <p className="font-semibold text-emerald-950">{delegatedStatus.architectApproval.userName}</p>
                          <p className="text-[11px] text-upt-muted font-mono">{new Date(delegatedStatus.architectApproval.decidedAt).toLocaleString('es-PE')}</p>
                          <p className="text-xs text-upt-text-secondary italic bg-white/70 p-2 rounded border border-emerald-100">
                            "{delegatedStatus.architectApproval.justification}"
                          </p>
                        </div>
                      ) : (
                        <p className="text-xs text-amber-900 leading-relaxed">
                          Pendiente de evaluación y visto bueno por un Arquitecto de Software.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Acciones para roles autorizados */}
                  {['PU-02', 'PU-03'].includes(activeRoleId || '') ? (
                    <div className="p-4 rounded-xl bg-purple-50/60 border border-purple-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <span className="text-xs font-bold text-purple-950 block">Espacio de Decisión Delegada Disponible</span>
                        <p className="text-xs text-purple-900 leading-relaxed">
                          Como {activeRoleId === 'PU-02' ? 'Gestor SCM' : 'Arquitecto de Software'}, puede emitir su voto, solicitar reescalamiento al CCB o denegar el cambio.
                        </p>
                      </div>
                      <Link
                        to={`/rfcs/${rfc.id}/minor-approval`}
                        data-testid="btn-go-minor-approval"
                        className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-purple-700 text-white hover:bg-purple-800 transition-colors shadow-xs"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        Acceder a la Doble Llave
                      </Link>
                    </div>
                  ) : (
                    <div className="p-3 rounded-lg bg-upt-bg border border-upt-border text-xs text-upt-muted">
                      Su rol actual ({activeRoleId || 'Sin rol'}) no posee atribuciones de firma delegada. Este flujo es gestionado por Gestor SCM (PU-02) y Arquitecto (PU-03).
                    </div>
                  )}
                </div>
              ) : rfc.status === 'EN_EVALUACION' && rfc.classification === 'CAMBIO_MAYOR' ? (
                /* Proceso Activo de Deliberación Colegiada del CCB (CU-07) */
                <div className="p-6 rounded-2xl bg-white border border-purple-200 shadow-xs space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-upt-border pb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <Users className="w-5 h-5 text-purple-700" />
                        <h4 className="text-base font-bold text-upt-primary">
                          Deliberación Colegiada del Comité de Control de Cambios (CCB)
                        </h4>
                      </div>
                      <p className="text-xs text-upt-muted mt-1 leading-relaxed">
                        Este cambio mayor requiere la evaluación integral colegiada y registro de votos de los miembros del CCB sobre la Triple Restricción y riesgos.
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 self-start sm:self-auto font-mono text-xs font-bold">
                      <span className="px-2.5 py-0.5 rounded bg-purple-50 text-purple-900 border border-purple-200">
                        {ccbSession?.id || 'Sesión en Convocatoria'}
                      </span>
                    </div>
                  </div>

                  {/* Alerta si vino de reescalamiento */}
                  {reescalationRecord && (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1">
                      <span className="font-bold flex items-center gap-1.5 text-amber-900">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        Expediente Reescalado desde Cambio Menor
                      </span>
                      <p className="text-amber-900">
                        La Autoridad Delegada determinó que este requerimiento encubre impactos mayores y fue elevado al CCB.
                      </p>
                    </div>
                  )}

                  {/* Panel de escrutinio / votos registrados */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-upt-primary">Escrutinio de Votos Emitidos:</span>
                      <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold">
                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                          {ccbTally.approve} Favor
                        </span>
                        <span className="px-2 py-0.5 rounded bg-red-50 text-red-800 border border-red-200">
                          {ccbTally.reject} Contra
                        </span>
                        <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-800 border border-gray-200">
                          {ccbTally.abstain} Abst.
                        </span>
                        <span className="px-2 py-0.5 rounded bg-purple-100 text-purple-900 border border-purple-200">
                          {ccbTally.total} Total
                        </span>
                      </div>
                    </div>

                    {ccbVotes.length === 0 ? (
                      <div className="p-4 rounded-xl bg-upt-bg/40 border border-upt-border text-center text-xs text-upt-muted space-y-1">
                        <p className="font-semibold text-upt-text">Aún no se han emitido votos en el comité</p>
                        <p>Los integrantes autorizados registrarán sus decisiones en la Sala de Deliberación.</p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {ccbVotes.map((v) => (
                          <div
                            key={v.id}
                            className="p-3 rounded-xl border border-upt-border bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-xs"
                          >
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-bold text-upt-text">{v.voterUserName}</span>
                                <span className="text-[10px] font-mono text-purple-800 bg-purple-50 px-1.5 py-0.5 rounded border border-purple-200">
                                  {v.voterRoleId}
                                </span>
                              </div>
                              <p className="text-xs text-upt-text-secondary italic">"{v.justification}"</p>
                            </div>
                            <div className="text-right shrink-0">
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded font-mono ${
                                  v.decision === 'APROBAR'
                                    ? 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                                    : v.decision === 'RECHAZAR'
                                    ? 'bg-red-100 text-red-900 border border-red-200'
                                    : 'bg-gray-100 text-gray-900 border border-gray-200'
                                }`}
                              >
                                {v.decision}
                              </span>
                              <span className="text-[10px] text-upt-muted font-mono block mt-0.5">
                                {new Date(v.votedAt).toLocaleTimeString('es-PE')}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Acciones para miembros del CCB */}
                  {activeRoleId === 'PU-04' ? (
                    <div className="p-4 rounded-xl bg-purple-50/60 border border-purple-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <span className="text-xs font-bold text-purple-950 block">Sesión Colegiada Disponible</span>
                        <p className="text-xs text-purple-900 leading-relaxed">
                          Como Miembro del CCB, puede acceder a la sala para emitir su voto fundamentado y revisar el acta de sesión.
                        </p>
                      </div>
                      <Link
                        to={`/rfcs/${rfc.id}/ccb-deliberation`}
                        data-testid="btn-go-ccb"
                        className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-purple-700 text-white hover:bg-purple-800 transition-colors shadow-xs"
                      >
                        <Users className="w-4 h-4" />
                        Acceder a la Sala CCB
                      </Link>
                    </div>
                  ) : (
                    <div className="p-3 rounded-lg bg-upt-bg border border-upt-border text-xs text-upt-muted">
                      Su rol actual ({activeRoleId || 'Sin rol'}) no pertenece al Comité de Control de Cambios (PU-04). Las deliberaciones y votos son gestionados por los miembros del comité.
                    </div>
                  )}

                  {isApiMode ? (
                    <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-200 text-[11px] text-blue-950 leading-relaxed flex items-start gap-2">
                      <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                      <div>
                        <strong>Quórum CCB Reglamentado:</strong> Se requieren al menos{' '}
                        <strong>{apiDetail?.requiredQuorum || 2} votos</strong> emitidos de integrantes CCB distintos para emitir la resolución definitiva (AUTORIZADA / RECHAZADA).
                      </div>
                    </div>
                  ) : (
                    <div className="p-3 rounded-lg bg-amber-50/80 border border-amber-200 text-[11px] text-amber-950 leading-relaxed flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <strong>Aviso de Gobernanza:</strong> La resolución definitiva de este expediente se encuentra salvaguardada a la espera de la reglamentación formal de cuórum y mayorías por la Dirección del Proyecto. La solicitud permanece custodiada en estado <strong>En Evaluación</strong>.
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                /* Estado Pendiente Real */
                <div className="p-6 rounded-2xl bg-upt-bg/50 border border-upt-border text-center space-y-3">
                  <Clock className="w-8 h-8 text-upt-muted mx-auto" />
                  <div className="max-w-md mx-auto space-y-1">
                    <h4 className="text-sm font-bold text-upt-text">
                      Evaluación Formal y Dictamen Pendientes
                    </h4>
                    <p className="text-xs text-upt-muted leading-relaxed">
                      El expediente aún no ha alcanzado la fase de deliberación y votación de dictamen. Esta acción se habilitará tras la emisión del informe técnico.
                    </p>
                  </div>
                  <span className="inline-block text-[11px] font-mono font-medium text-upt-muted bg-white px-3 py-1 rounded-lg border border-upt-border">
                    Estado Actual: {rfc.status}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* ===================================================================== */}
          {/* PESTAÑA 5: ORDEN DE CAMBIO (ECN/ECO) */}
          {/* ===================================================================== */}
          {activeTab === 'ecn' && (
            <div className="space-y-6 animate-in fade-in">
              <div className="space-y-1">
                <h3 className="text-base font-bold text-upt-primary">
                  Orden de Cambio de Ingeniería (ECN/ECO)
                </h3>
                <p className="text-xs text-upt-muted">
                  Instrumento contractual y normativo que autoriza la asignación de recursos y el Check-Out en SCM.
                </p>
              </div>

              {linkedEcn ? (
                <div className="p-5 rounded-2xl bg-white border border-upt-border shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-upt-border pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2 bg-purple-50 text-purple-900 rounded-lg border border-purple-200">
                        <GitCommit className="w-5 h-5 text-purple-800" />
                      </div>
                      <div>
                        <span className="font-mono text-xs font-bold text-upt-primary">{linkedEcn.code}</span>
                        <h4 className="text-sm font-bold text-upt-text">Orden Formalizada y Vigente</h4>
                      </div>
                    </div>

                    <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded bg-blue-50 text-upt-secondary border border-blue-200">
                      Estado ECN: {linkedEcn.status}
                    </span>
                  </div>

                  {/* Instrucciones de Trabajo */}
                  <div className="space-y-1">
                    <span className="text-xs font-semibold text-upt-text">Instrucciones de Implementación:</span>
                    <p className="text-xs sm:text-sm text-upt-text-secondary bg-upt-bg/40 p-3.5 rounded-xl border border-upt-border leading-relaxed">
                      {linkedEcn.instructions}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono pt-1">
                    <div className="p-3 rounded-xl bg-upt-bg/50 border border-upt-border">
                      <span className="text-upt-muted block text-[11px]">Desarrollador Asignado:</span>
                      <span className="font-bold text-upt-primary truncate block">{linkedEcn.assignedDeveloperName}</span>
                    </div>
                    <div className="p-3 rounded-xl bg-upt-bg/50 border border-upt-border">
                      <span className="text-upt-muted block text-[11px]">ECS Autorizado:</span>
                      <span className="font-bold text-upt-text truncate block">{linkedEcn.affectedEcsCode}</span>
                    </div>
                    <div className="p-3 rounded-xl bg-upt-bg/50 border border-upt-border">
                      <span className="text-upt-muted block text-[11px]">Fecha de Emisión:</span>
                      <span className="font-semibold text-upt-text block">{new Date(linkedEcn.emittedAt).toLocaleDateString()}</span>
                    </div>
                    <div className="p-3 rounded-xl bg-upt-bg/50 border border-upt-border">
                      <span className="text-upt-muted block text-[11px]">Fecha Límite / Cierre:</span>
                      <span className="font-semibold text-amber-800 block">{linkedEcn.plannedCompletionDate}</span>
                    </div>
                  </div>

                  {isApiMode && (
                    <div className="pt-3 border-t border-upt-border flex flex-wrap items-center justify-between gap-3">
                      <span className="text-xs text-upt-muted">
                        Check-Out, Implementación, Evidencias GitHub, QA/UAT y Check-In en el espacio ECN:
                      </span>
                      <Link
                        to={`/ecns/${linkedEcn.id}`}
                        data-testid="btn-go-ecn-workspace"
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold transition-colors"
                      >
                        <GitCommit className="w-4 h-4" />
                        <span>Abrir Espacio de Trabajo {linkedEcn.code}</span>
                      </Link>
                    </div>
                  )}
                </div>
              ) : isApiMode && rfc.status === 'AUTORIZADA' && (activeRoleId === 'PU-02' || activeRoleId === 'PU-04') ? (
                <form onSubmit={handleIssueEcn} className="p-5 rounded-2xl bg-white border-2 border-purple-200 shadow-xs space-y-4">
                  <div className="flex items-center justify-between border-b border-upt-border pb-3">
                    <div>
                      <h4 className="text-sm font-bold text-upt-primary">Emitir Orden de Cambio de Ingeniería (CU-08)</h4>
                      <p className="text-xs text-upt-muted">La RFC cuenta con dictamen AUTORIZADA. Asigne un desarrollador PU-06 del proyecto para habilitar el Check-Out.</p>
                    </div>
                    <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded bg-purple-50 text-purple-900 border border-purple-200">
                      AUTORIZADA &rarr; ORDEN_EMITIDA
                    </span>
                  </div>

                  {actionError && (
                    <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900">{actionError}</div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div className="space-y-1">
                      <label className="font-bold text-upt-text block">Desarrollador Asignado (PU-06) *</label>
                      <select
                        value={selectedDevId}
                        onChange={(e) => setSelectedDevId(e.target.value)}
                        data-testid="select-rfc-ecn-dev"
                        className="w-full px-3 py-2 rounded-xl border border-upt-border bg-white text-xs"
                        required
                      >
                        <option value="">-- Seleccione desarrollador --</option>
                        {eligibleDevs.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.full_name} ({d.code})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="font-bold text-upt-text block">Instrucciones de Orden ECN</label>
                      <input
                        type="text"
                        value={ecnInstructions}
                        onChange={(e) => setEcnInstructions(e.target.value)}
                        placeholder="Directrices de implementación y entrega..."
                        className="w-full px-3 py-2 rounded-xl border border-upt-border text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={!selectedDevId || issuingEcn}
                      data-testid="btn-issue-ecn-from-rfc"
                      className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      <GitCommit className="w-4 h-4" />
                      <span>{issuingEcn ? 'Emitiendo ECN...' : 'Emitir Orden ECN (CU-08)'}</span>
                    </button>
                  </div>
                </form>
              ) : (
                /* Sin Orden Emitida Aún */
                <div className="p-6 rounded-2xl bg-upt-bg/50 border border-upt-border text-center space-y-3">
                  <Clock className="w-8 h-8 text-upt-muted mx-auto" />
                  <div className="max-w-md mx-auto space-y-1">
                    <h4 className="text-sm font-bold text-upt-text">
                      Orden de Cambio (ECN) Pendiente de Emisión
                    </h4>
                    <p className="text-xs text-upt-muted leading-relaxed">
                      No se ha emitido orden de cambio formal para esta solicitud. La orden se generará una vez obtenido el dictamen aprobatorio.
                    </p>
                  </div>
                  <span className="inline-block text-[11px] font-mono font-medium text-upt-muted bg-white px-3 py-1 rounded-lg border border-upt-border">
                    Prerrequisito: Estado AUTORIZADA
                  </span>
                </div>
              )}
            </div>
          )}

          {/* ===================================================================== */}
          {/* PESTAÑA 6: QA Y ACEPTACIÓN UAT */}
          {/* ===================================================================== */}
          {activeTab === 'qa' && (
            <div className="space-y-6 animate-in fade-in">
              <div className="space-y-1">
                <h3 className="text-base font-bold text-upt-primary">
                  Aseguramiento de Calidad (QA) y Aceptación de Usuario (UAT)
                </h3>
                <p className="text-xs text-upt-muted">
                  Verificación técnica de calidad y suscripción de acta de conformidad (UAT).
                </p>
              </div>

              {rfc.status === 'IMPLEMENTADA' ? (
                <div className="space-y-4">
                  <div className="p-5 rounded-2xl bg-white border border-emerald-300 shadow-xs space-y-3">
                    <div className="flex items-center justify-between border-b border-upt-border pb-3">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                        <span className="font-bold text-sm text-emerald-950">
                          Certificación Técnica de Calidad Conforme
                        </span>
                      </div>
                      <span className="font-mono text-xs font-bold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded border border-emerald-200">
                        {apiDetail?.changeOrder?.latest_qa_result || '100% PASS'}
                      </span>
                    </div>

                    <p className="text-xs sm:text-sm text-upt-text-secondary leading-relaxed">
                      {apiDetail?.changeOrder?.latest_qa_summary ||
                        'El equipo de Calidad ejecutó la suite completa de pruebas de regresión e integración en la Biblioteca de Soporte. Certificado de Calidad archivado con segregación de funciones SoD-02.'}
                    </p>
                  </div>

                  <div className="p-5 rounded-2xl bg-white border border-emerald-300 shadow-xs space-y-3">
                    <div className="flex items-center justify-between border-b border-upt-border pb-3">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                        <span className="font-bold text-sm text-emerald-950">
                          Acta de Aceptación (UAT) Suscrita
                        </span>
                      </div>
                      <span className="font-mono text-xs font-bold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded border border-emerald-200">
                        {apiDetail?.changeOrder?.latest_uat_result || 'CONFORME'}
                      </span>
                    </div>

                    <p className="text-xs sm:text-sm text-upt-text-secondary leading-relaxed">
                      {apiDetail?.changeOrder?.latest_uat_observations ||
                        'El Solicitante autorizó formalmente la promoción a Biblioteca Maestra tras validar los criterios funcionales.'}
                    </p>
                  </div>

                  {isApiMode && linkedEcn && (
                    <div className="flex justify-end">
                      <Link
                        to={`/ecns/${linkedEcn.id}`}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
                      >
                        Ver Evidencias, Versiones y Líneas Base en {linkedEcn.code}
                      </Link>
                    </div>
                  )}
                </div>
              ) : rfc.status === 'EN_PRUEBAS' ? (
                <div className="p-5 rounded-2xl bg-amber-50/70 border border-amber-300 shadow-xs space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-amber-900 font-bold text-sm">
                      <Activity className="w-5 h-5 text-amber-700" />
                      <span>Pruebas de Integración en Ejecución</span>
                    </div>
                    {isApiMode && activeRoleId === 'PU-07' && (
                      <Link
                        to={`/qa/validation/${rfc.id}`}
                        className="px-3.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold"
                      >
                        Certificar en Panel QA (PU-07)
                      </Link>
                    )}
                  </div>
                  <p className="text-xs text-amber-800 leading-relaxed">
                    El elemento modificado se encuentra en validación en Biblioteca de Soporte. Pendiente de emisión del certificado QA.
                  </p>
                </div>
              ) : rfc.status === 'EN_ACEPTACION' ? (
                <div className="p-5 rounded-2xl bg-blue-50/70 border border-blue-300 shadow-xs space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-upt-primary font-bold text-sm">
                      <FileCheck2 className="w-5 h-5 text-upt-secondary" />
                      <span>Certificado QA Conforme &bull; Aceptación UAT / Check-In</span>
                    </div>
                    {isApiMode && activeRoleId === 'PU-01' && rfc.requesterId === currentUser.id && (
                      <Link
                        to={`/rfcs/${rfc.id}/uat`}
                        className="px-3.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold"
                      >
                        Suscribir Aceptación UAT (PU-01)
                      </Link>
                    )}
                    {isApiMode && activeRoleId === 'PU-05' && linkedEcn && (
                      <Link
                        to={`/ecns/${linkedEcn.id}`}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
                      >
                        Check-In a MAESTRA en {linkedEcn.code}
                      </Link>
                    )}
                  </div>
                  <p className="text-xs text-upt-text-secondary leading-relaxed">
                    {apiDetail?.changeOrder?.latest_uat_result === 'ACEPTADO'
                      ? `UAT ACEPTADO por ${apiDetail.changeOrder.latest_uat_by_name}. Listo para Check-In formal a Biblioteca Maestra por PU-05.`
                      : `Las pruebas QA resultaron conformes. Pendiente de suscripción UAT por ${rfc.requesterName}.`}
                  </p>
                </div>
              ) : (
                /* Estado Pendiente */
                <div className="p-6 rounded-2xl bg-upt-bg/50 border border-upt-border text-center space-y-3">
                  <Clock className="w-8 h-8 text-upt-muted mx-auto" />
                  <div className="max-w-md mx-auto space-y-1">
                    <h4 className="text-sm font-bold text-upt-text">
                      Aseguramiento de Calidad y UAT Pendientes
                    </h4>
                    <p className="text-xs text-upt-muted leading-relaxed">
                      El cambio aún no ha concluido la fase de implementación. La entrega a calidad se habilitará al finalizar las modificaciones.
                    </p>
                  </div>
                  <span className="inline-block text-[11px] font-mono font-medium text-upt-muted bg-white px-3 py-1 rounded-lg border border-upt-border">
                    Prerrequisito: Culminación de Implementación en Biblioteca de Trabajo
                  </span>
                </div>
              )}
            </div>
          )}

          {/* ===================================================================== */}
          {/* PESTAÑA 7: HISTORIAL Y AUDITORÍA FORENSE (SHA-256) */}
          {/* ===================================================================== */}
          {activeTab === 'auditoria' && (
            <div className="space-y-6 animate-in fade-in">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-upt-border pb-3">
                <div className="space-y-0.5">
                  <h3 className="text-base font-bold text-upt-primary">
                    Registro de Auditoría y Trazabilidad (Demostrativo)
                  </h3>
                  <p className="text-xs text-upt-muted">
                    Historial cronológico de eventos vinculados a este expediente. Los identificadores hash operan bajo un modelo demostrativo local.
                  </p>
                </div>

                <span className="text-[11px] font-mono text-upt-secondary bg-blue-50 px-2.5 py-1 rounded border border-blue-200 font-semibold self-start sm:self-auto">
                  {rfcAuditEvents.length} {rfcAuditEvents.length === 1 ? 'evento registrado' : 'eventos registrados'}
                </span>
              </div>

              {rfcAuditEvents.length > 0 ? (
                <div className="space-y-3">
                  {rfcAuditEvents.map((evt: AuditEvent) => (
                    <div
                      key={evt.id}
                      className="p-4 rounded-xl bg-white border border-upt-border shadow-2xs space-y-2 text-xs"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 font-mono">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-upt-primary text-xs">{evt.id}</span>
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-upt-secondary border border-blue-200">
                            {evt.action}
                          </span>
                        </div>
                        <span className="text-[11px] text-upt-muted">
                          {new Date(evt.timestamp).toLocaleString('es-PE')}
                        </span>
                      </div>

                      <p className="text-xs text-upt-text-secondary leading-snug">
                        {evt.details}
                      </p>

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 pt-2 border-t border-upt-border/60 text-[11px]">
                        <span className="text-upt-muted">
                          Actor: <strong className="text-upt-text">{evt.userName}</strong> ({evt.userRole})
                        </span>
                        <div className="flex items-center gap-1 font-mono text-[10px] text-upt-muted truncate max-w-sm" title={`SHA-256: ${evt.sha256Hash}`}>
                          <span>Hash:</span>
                          <span className="text-upt-primary truncate">{evt.sha256Hash}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                /* Si no hay eventos específicos todavía para este ID recién creado */
                <div className="p-6 rounded-2xl bg-upt-bg/40 border border-upt-border text-center space-y-2">
                  <div className="font-semibold text-xs text-upt-text">
                    Registro de apertura formal en proceso de consolidación de bloque
                  </div>
                  <p className="text-xs text-upt-muted max-w-md mx-auto">
                    La creación formal de este expediente fue registrada en el almacén de auditoría con fecha {new Date(rfc.createdAt).toLocaleString()}.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
