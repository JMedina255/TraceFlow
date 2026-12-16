import type { EcsInventoryItem, RfcWorkflowDetailData } from './apiClient';
import type {
  AuditActionType,
  AuditEvent,
  CcbResolution,
  CcbVote,
  CcbVoteTally,
  CcbSession,
  DelegatedMinorApproval,
  ECS,
  MinorApprovalRecord,
  RFC,
  RFCStatus,
  TechnicalImpactReport,
} from '../../types';

export function mapEcsInventoryItemToFrontend(item: EcsInventoryItem): ECS {
  return {
    id: item.id,
    code: item.code,
    name: item.name,
    description: item.description || '',
    type: item.item_type as ECS['type'],
    projectId: item.project_id,
    currentLibrary: item.current_library,
    currentVersion: item.current_version,
    filePath: item.file_path || '',
    sha256Checksum: item.sha256_checksum || '',
    lock: {
      isLocked: Boolean(item.is_locked),
      lockedByUserId: item.locked_by || undefined,
      lockedAt: item.locked_at || undefined,
    },
    authorId: item.author_id || '',
    authorName: item.author_name || item.author_code || 'Responsable SCM',
    createdAt: item.created_at,
    updatedAt: item.updated_at,
  };
}

export interface MappedRfcWorkflowDetail {
  rfc: RFC;
  impactReport?: TechnicalImpactReport;
  delegatedStatus: DelegatedMinorApproval | null;
  minorApprovals: MinorApprovalRecord[];
  reescalationRecord?: MinorApprovalRecord;
  ccbSession?: CcbSession;
  ccbVotes: CcbVote[];
  ccbTally: CcbVoteTally;
  ccbResolution?: CcbResolution;
  ccbMembers: Array<{ id: string; fullName: string; roleLabel: string }>;
  requiredQuorum: number;
  changeOrder?: RfcWorkflowDetailData['change_order'];
  auditEvents: AuditEvent[];
}

export function mapRfcWorkflowDetail(detail: RfcWorkflowDetailData): MappedRfcWorkflowDetail {
  const ia = detail.impact_assessment;
  const impactReport: TechnicalImpactReport | undefined = ia
    ? {
        id: ia.id,
        rfcId: ia.rfc_id,
        rfcCode: detail.code,
        architectId: ia.architect_id,
        architectName: ia.architect_name || ia.architect_code || ia.architect_id,
        classification: ia.classification,
        proposedClassification: ia.classification,
        architectureImpactDescription: ia.architecture_impact,
        technicalSummary: ia.architecture_impact,
        affectedEcsIds: ia.affected_ecs_ids && ia.affected_ecs_ids.length > 0 ? ia.affected_ecs_ids : [detail.target_ecs_id],
        estimatedEffortHours: Number(ia.effort_hours ?? 0),
        estimatedCost: Number(ia.estimated_cost ?? 0),
        estimatedDurationDays: Number(ia.estimated_days ?? 0),
        technicalRisk: ia.technical_risk,
        identifiedRisks: ia.dependencies_impact ? ia.dependencies_impact.split('\n').filter(Boolean) : [],
        recommendation: ia.classification === 'CAMBIO_MAYOR' ? 'PROCEDE_MAYOR' : 'PROCEDE_MENOR',
        rollbackPlan: ia.dependencies_impact || undefined,
        tripleConstraintImpact: {
          scopeAffected: Boolean(ia.scope_affected),
          scheduleAffected: Boolean(ia.schedule_affected),
          costAffected: Boolean(ia.cost_affected),
        },
        reportDate: ia.assessed_at,
        status: 'COMPLETADO',
      }
    : undefined;

  const minorApprovals: MinorApprovalRecord[] = (detail.minor_authorizations || []).map((m) => ({
    id: m.id,
    rfcId: m.rfc_id,
    impactReportId: ia?.id || '',
    role: m.authorizer_role,
    roleId: m.authorizer_role_id,
    userId: m.authorizer_user_id,
    userName: m.authorizer_name || m.authorizer_code || m.authorizer_user_id,
    decision: m.decision === 'REESCALADO_CCB' ? 'RECHAZADO' : m.decision,
    justification: m.justification,
    decidedAt: m.authorized_at,
    escalateToCcb: m.decision === 'REESCALADO_CCB',
  }));

  const gestorApproval = minorApprovals.find((m) => m.role === 'GESTOR');
  const architectApproval = minorApprovals.find((m) => m.role === 'ARQUITECTO');
  const reescalationRecord = minorApprovals.find((m) => m.escalateToCcb);

  const delegatedStatus: DelegatedMinorApproval | null =
    detail.classification === 'CAMBIO_MENOR' || minorApprovals.length > 0
      ? {
          rfcId: detail.id,
          impactReportId: ia?.id || '',
          gestorApproval,
          architectApproval,
          overallStatus: reescalationRecord
            ? 'REESCALADA_CCB'
            : detail.status === 'AUTORIZADA'
            ? 'AUTORIZADA'
            : detail.status === 'RECHAZADA'
            ? 'RECHAZADA'
            : 'PENDIENTE',
        }
      : null;

  const ccbVotes: CcbVote[] = (detail.ccb?.votes || []).map((v) => ({
    id: v.id,
    sessionId: detail.ccb?.session?.id || detail.id,
    rfcId: detail.id,
    voterUserId: v.voter_user_id,
    voterUserName: v.voter_name || v.voter_code || v.voter_user_id,
    voterRoleId: 'PU-04',
    decision: v.decision === 'ABSTENERSE' ? 'ABSTENCION' : v.decision,
    justification: v.justification,
    votedAt: v.voted_at,
  }));

  const ccbTally: CcbVoteTally = detail.ccb?.tally || {
    approve: 0,
    reject: 0,
    abstain: 0,
    total: 0,
  };

  const rawSession = detail.ccb?.session || null;
  const ccbSession: CcbSession | undefined = rawSession
    ? {
        id: rawSession.resolution_code || rawSession.id,
        rfcId: detail.id,
        rfcCode: detail.code,
        projectId: detail.project_id,
        impactReportId: ia?.id || '',
        convenedBy: '',
        convenedByName: 'Comité CCB',
        openedAt: detail.updated_at,
        status: rawSession.decision === 'EN_DELIBERACION' ? 'EN_DELIBERACION' : 'CERRADA',
        participants: (detail.ccb?.eligibleMembers || []).map((m) => m.id),
      }
    : undefined;

  const rawRes = detail.ccb?.resolution || null;
  const ccbResolution: CcbResolution | undefined = rawRes
    ? {
        id: rawRes.resolution_code || rawRes.id,
        sessionId: ccbSession?.id || rawRes.id,
        rfcId: detail.id,
        rfcCode: detail.code,
        projectId: detail.project_id,
        votes: ccbVotes,
        tally: ccbTally,
        resolution:
          rawRes.decision === 'AUTORIZADA'
            ? 'APROBADO'
            : rawRes.decision === 'RECHAZADA'
            ? 'RECHAZADO'
            : 'PENDIENTE',
        justification: rawRes.observations || '',
        issuedBy: '',
        issuedByName: rawRes.resolved_by_name || 'Comité CCB',
        issuedAt: rawRes.resolved_at || detail.updated_at,
        status: rawRes.decision === 'EN_DELIBERACION' ? 'BORRADOR' : 'DEFINITIVA',
      }
    : undefined;

  const authorizedBy =
    rawRes?.decision === 'AUTORIZADA'
      ? rawRes.resolved_by_name || 'Comité CCB'
      : detail.status === 'AUTORIZADA' && minorApprovals.length > 0
      ? minorApprovals.map((m) => `${m.userName} (${m.roleId})`).join(' + ')
      : undefined;

  const authorizedAt =
    rawRes?.decision === 'AUTORIZADA'
      ? rawRes.resolved_at || undefined
      : detail.status === 'AUTORIZADA' && minorApprovals.length > 0
      ? minorApprovals[minorApprovals.length - 1]?.decidedAt
      : undefined;

  const rfc: RFC = {
    id: detail.id,
    code: detail.code,
    projectId: detail.project_id,
    projectName: detail.project_name || detail.project_code || detail.project_id,
    requesterId: detail.requested_by,
    requesterName: detail.requester_name || detail.requester_code || detail.requested_by,
    title: detail.title,
    description: detail.description,
    justification: detail.justification,
    priority: detail.priority,
    affectedEcsId: detail.target_ecs_id,
    affectedEcsName: detail.target_ecs_name || detail.target_ecs_code || detail.target_ecs_id,
    status: detail.status as RFCStatus,
    classification:
      detail.classification === 'CAMBIO_MENOR' || detail.classification === 'CAMBIO_MAYOR'
        ? detail.classification
        : undefined,
    subsanacionNotes: detail.status === 'EN_SUBSANACION' ? detail.observations || undefined : undefined,
    admissionNotes: detail.status !== 'EN_SUBSANACION' ? detail.observations || undefined : undefined,
    dismissalReason: detail.status === 'DESESTIMADA' ? detail.rejection_reason || undefined : undefined,
    rejectionReason: detail.rejection_reason || undefined,
    impactAnalysisId: ia?.id,
    ccbSessionId: ccbSession?.id,
    ccbResolutionId: ccbResolution?.id,
    ecnId: detail.change_order?.id,
    technicalImpact: impactReport,
    authorizedBy,
    authorizedAt,
    createdAt: detail.created_at,
    updatedAt: detail.updated_at,
    closedAt: detail.closed_at || undefined,
  };

  const auditEvents: AuditEvent[] = (detail.history || []).map((h) => ({
    id: `AUD-${String(h.sequence_number).padStart(4, '0')}`,
    timestamp: h.timestamp,
    userId: h.actor_user_id || '',
    userName: h.actor_name || h.actor_code || 'Sistema',
    userRole: h.actor_role,
    action: h.operation as AuditActionType,
    entityType: 'RFC',
    entityId: detail.id,
    details: `${h.operation} (${h.result_status})${
      h.payload_diff && Object.keys(h.payload_diff).length > 0
        ? ` — ${JSON.stringify(h.payload_diff)}`
        : ''
    }`,
    ipAddress: '127.0.0.1',
    sha256Hash: h.event_code || h.id,
  }));

  return {
    rfc,
    impactReport,
    delegatedStatus,
    minorApprovals,
    reescalationRecord,
    ccbSession,
    ccbVotes,
    ccbTally,
    ccbResolution,
    ccbMembers: (detail.ccb?.eligibleMembers || []).map((m) => ({
      id: m.id,
      fullName: m.fullName,
      roleLabel: m.code || 'Miembro del CCB',
    })),
    requiredQuorum: detail.ccb?.requiredQuorum || 2,
    changeOrder: detail.change_order ?? null,
    auditEvents,
  };
}
