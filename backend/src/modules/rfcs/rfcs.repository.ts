import { Injectable, Inject } from '@nestjs/common';
import pg from 'pg';
import { DatabaseService } from '../../database/database.service.js';
import type { RFCStatus, Priority, ChangeClassification } from '../../common/types/index.js';

export interface RfcEntity {
  id: string;
  code: string;
  project_id: string;
  project_code?: string;
  project_name?: string;
  target_ecs_id: string;
  target_ecs_code?: string;
  target_ecs_name?: string;
  title: string;
  description: string;
  justification: string;
  priority: Priority;
  classification: ChangeClassification;
  status: RFCStatus;
  requested_by: string;
  requester_code?: string;
  requester_name?: string;
  observations?: string | null;
  rejection_reason?: string | null;
  created_at: string;
  updated_at: string;
  closed_at?: string | null;
  impact_assessment?: ImpactAssessmentRow | null;
  minor_authorizations?: ChangeAuthorizationRow[];
  ccb?: {
    session: CcbResolutionRow | null;
    votes: CcbVoteRow[];
    tally: { approve: number; reject: number; abstain: number; total: number };
    resolution: CcbResolutionRow | null;
    eligibleMembers: Array<{ id: string; code: string; fullName: string }>;
    requiredQuorum: number;
  };
  change_order?: Record<string, unknown> | null;
  history?: RfcHistoryRow[];
}

export interface ImpactAssessmentRow {
  id: string;
  rfc_id: string;
  architect_id: string;
  architect_name?: string | null;
  architect_code?: string | null;
  classification: 'CAMBIO_MENOR' | 'CAMBIO_MAYOR';
  architecture_impact: string;
  dependencies_impact: string | null;
  affected_ecs_ids: string[];
  effort_hours: number;
  estimated_cost: number;
  estimated_days: number;
  technical_risk: 'BAJO' | 'MEDIO' | 'ALTO';
  scope_affected: boolean;
  schedule_affected: boolean;
  cost_affected: boolean;
  assessed_at: string;
}

export interface ChangeAuthorizationRow {
  id: string;
  rfc_id: string;
  authorizer_role: 'GESTOR' | 'ARQUITECTO';
  authorizer_role_id: 'PU-02' | 'PU-03';
  authorizer_user_id: string;
  authorizer_name?: string | null;
  authorizer_code?: string | null;
  decision: 'APROBADO' | 'RECHAZADO' | 'REESCALADO_CCB';
  justification: string;
  authorized_at: string;
}

export interface CcbResolutionRow {
  id: string;
  rfc_id: string;
  resolution_code: string;
  decision: 'AUTORIZADA' | 'RECHAZADA' | 'EN_DELIBERACION';
  votes_in_favor: number;
  votes_against: number;
  votes_abstention: number;
  observations: string | null;
  resolved_by: string | null;
  resolved_by_name?: string | null;
  resolved_at: string | null;
}

export interface CcbVoteRow {
  id: string;
  resolution_id: string;
  rfc_id: string;
  voter_user_id: string;
  voter_name?: string | null;
  voter_code?: string | null;
  decision: 'APROBAR' | 'RECHAZAR' | 'ABSTENERSE';
  justification: string;
  voted_at: string;
}

export interface RfcHistoryRow {
  id: string;
  sequence_number: number;
  event_code: string | null;
  timestamp: string;
  actor_user_id: string | null;
  actor_role: string;
  actor_name?: string | null;
  actor_code?: string | null;
  operation: string;
  entity_name: string;
  result_status: string;
  payload_diff: Record<string, unknown>;
}

export interface EcsEntity {
  id: string;
  project_id: string;
  code: string;
  name: string;
  item_type: string;
  current_library: string;
  current_version: string;
}

@Injectable()
export class RfcsRepository {
  private ecsList: EcsEntity[] = [
    {
      id: 'c0000001-0000-0000-0000-000000000001',
      project_id: 'b0000001-0000-0000-0000-000000000001',
      code: 'SRC-AUTH-JWT.ts',
      name: 'Módulo de Autenticación y Firma JWT',
      item_type: 'CODIGO_FUENTE',
      current_library: 'TRABAJO',
      current_version: '1.2.1',
    },
    {
      id: 'c0000001-0000-0000-0000-000000000002',
      project_id: 'b0000001-0000-0000-0000-000000000001',
      code: 'DB-SCHEMA-PAYMENTS.sql',
      name: 'Esquema Relacional de Transacciones y Asientos',
      item_type: 'ESQUEMA_BD',
      current_library: 'SOPORTE',
      current_version: '1.2.0',
    },
    {
      id: 'c0000001-0000-0000-0000-000000000005',
      project_id: 'b0000001-0000-0000-0000-000000000002',
      code: 'SRC-UI-CLAIM-FORM.tsx',
      name: 'Componente Formulario de Reclamos y Solicitudes',
      item_type: 'CODIGO_FUENTE',
      current_library: 'SOPORTE',
      current_version: '2.0.1',
    },
    {
      id: 'c0000001-0000-0000-0000-000000000006',
      project_id: 'b0000001-0000-0000-0000-000000000003',
      code: 'SRV-UBL-VALIDATOR.ts',
      name: 'Servicio de Validación de Esquemas XML SUNAT',
      item_type: 'CODIGO_FUENTE',
      current_library: 'MAESTRA',
      current_version: '1.0.0',
    },
  ];

  private rfcs: RfcEntity[] = [
    {
      id: 'd0000001-0000-0000-0000-000000000001',
      code: 'RFC-2026-0001',
      project_id: 'PRJ-001',
      target_ecs_id: 'c0000001-0000-0000-0000-000000000001',
      target_ecs_code: 'SRC-AUTH-JWT.ts',
      title: 'Migración del Mecanismo Criptográfico de Credenciales a Argon2id',
      description: 'Actualización del algoritmo de hashing de contraseñas de bcrypt a Argon2id con parámetros recomendados OWASP para mitigar ataques GPU.',
      justification: 'Cumplimiento mandatorio de la circular de seguridad SBS N° G-140-2025 para entidades financieras.',
      priority: 'ALTA',
      classification: 'CAMBIO_MAYOR',
      status: 'IMPLEMENTADA',
      requested_by: 'USR-001',
      requester_name: 'Joan Cristian Medina Quispe',
      created_at: '2026-09-08T09:00:00Z',
      updated_at: '2026-09-30T17:00:00Z',
      closed_at: '2026-09-30T17:00:00Z',
    },
    {
      id: 'd0000001-0000-0000-0000-000000000002',
      code: 'RFC-2026-0002',
      project_id: 'PRJ-001',
      target_ecs_id: 'c0000001-0000-0000-0000-000000000001',
      target_ecs_code: 'SRC-AUTH-JWT.ts',
      title: 'Rotación Automática y Control de Expiración de Llaves Asimétricas RS256',
      description: 'Implementar el servicio de recambio de claves públicas/privadas RSA cada 30 días con caché de revocación instantánea.',
      justification: 'Evitar interrupciones operativas durante auditorías semestrales de la pasarela.',
      priority: 'MEDIA',
      classification: 'CAMBIO_MENOR',
      status: 'EN_IMPLEMENTACION',
      requested_by: 'USR-001',
      requester_name: 'Joan Cristian Medina Quispe',
      created_at: '2026-09-15T11:00:00Z',
      updated_at: '2026-10-06T10:15:00Z',
    },
  ];

  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  private mockImpactAssessments: ImpactAssessmentRow[] = [];
  private mockAuthorizations: ChangeAuthorizationRow[] = [];
  private mockCcbResolutions: CcbResolutionRow[] = [];
  private mockCcbVotes: CcbVoteRow[] = [];

  private async run<T extends pg.QueryResultRow = any>(
    sql: string,
    params: any[] = [],
    client?: pg.PoolClient | null,
  ): Promise<pg.QueryResult<T>> {
    return client ? client.query<T>(sql, params) : this.db.query<T>(sql, params);
  }

  async findAll(): Promise<RfcEntity[]> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const query = `
        SELECT
          r.*,
          p.code AS project_code,
          p.name AS project_name,
          e.code AS target_ecs_code,
          e.name AS target_ecs_name,
          u.code AS requester_code,
          u.full_name AS requester_name,
          ia.id AS impact_assessment_id
        FROM traceflow.change_request r
        LEFT JOIN traceflow.project p ON r.project_id = p.id
        LEFT JOIN traceflow.config_item e ON r.target_ecs_id = e.id
        LEFT JOIN traceflow.app_user u ON r.requested_by = u.id
        LEFT JOIN traceflow.impact_assessment ia ON ia.rfc_id = r.id
        ORDER BY r.created_at DESC;
      `;
      const res = await this.db.query<RfcEntity>(query);
      return res.rows;
    }
    return [...this.rfcs];
  }

  async findByIdOrCode(idOrCode: string, client?: pg.PoolClient | null): Promise<RfcEntity | null> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const query = `
        SELECT
          r.*,
          p.code AS project_code,
          p.name AS project_name,
          e.code AS target_ecs_code,
          e.name AS target_ecs_name,
          u.code AS requester_code,
          u.full_name AS requester_name
        FROM traceflow.change_request r
        LEFT JOIN traceflow.project p ON r.project_id = p.id
        LEFT JOIN traceflow.config_item e ON r.target_ecs_id = e.id
        LEFT JOIN traceflow.app_user u ON r.requested_by = u.id
        WHERE r.id::text = $1 OR r.code = $1
        LIMIT 1;
      `;
      const res = await this.run<RfcEntity>(query, [idOrCode], client);
      return res.rows.length > 0 ? res.rows[0] : null;
    }
    return this.rfcs.find((r) => r.id === idOrCode || r.code === idOrCode) || null;
  }

  async findWorkflowDetails(rfc: RfcEntity) {
    if (this.db.getDatabaseMode() === 'postgres') {
      const [iaRes, authRes, ccbResRes, votesRes, membersRes, histRes, ecnRes] = await Promise.all([
        this.db.query<ImpactAssessmentRow>(
          `
          SELECT ia.*, u.full_name AS architect_name, u.code AS architect_code
          FROM traceflow.impact_assessment ia
          LEFT JOIN traceflow.app_user u ON u.id = ia.architect_id
          WHERE ia.rfc_id = $1
          LIMIT 1;
        `,
          [rfc.id],
        ),
        this.db.query<ChangeAuthorizationRow>(
          `
          SELECT ca.*, u.full_name AS authorizer_name, u.code AS authorizer_code
          FROM traceflow.change_authorization ca
          LEFT JOIN traceflow.app_user u ON u.id = ca.authorizer_user_id
          WHERE ca.rfc_id = $1
          ORDER BY ca.authorized_at ASC;
        `,
          [rfc.id],
        ),
        this.db.query<CcbResolutionRow>(
          `
          SELECT cr.*, u.full_name AS resolved_by_name
          FROM traceflow.ccb_resolution cr
          LEFT JOIN traceflow.app_user u ON u.id = cr.resolved_by
          WHERE cr.rfc_id = $1
          ORDER BY cr.resolved_at DESC NULLS LAST, cr.id DESC;
        `,
          [rfc.id],
        ),
        this.db.query<CcbVoteRow>(
          `
          SELECT cv.*, u.full_name AS voter_name, u.code AS voter_code
          FROM traceflow.ccb_vote cv
          LEFT JOIN traceflow.app_user u ON u.id = cv.voter_user_id
          WHERE cv.rfc_id = $1
          ORDER BY cv.voted_at ASC;
        `,
          [rfc.id],
        ),
        this.db.query<{ id: string; code: string; full_name: string }>(
          `
          SELECT DISTINCT u.id, u.code, u.full_name
          FROM traceflow.app_user u
          JOIN traceflow.user_project_assignment upa ON upa.user_id = u.id
          JOIN traceflow.user_role_assignment ura ON ura.user_id = u.id AND ura.status = 'ACTIVE'
          JOIN traceflow.app_role r ON r.id = ura.role_id
          WHERE upa.project_id = $1
            AND r.code = 'PU-04'
            AND u.status = 'ACTIVE'
            AND u.id <> $2;
        `,
          [rfc.project_id, rfc.requested_by],
        ),
        this.db.query<RfcHistoryRow>(
          `
          SELECT
            a.id, a.sequence_number, a.event_code, a.timestamp, a.actor_user_id, a.actor_role,
            u.full_name AS actor_name, u.code AS actor_code,
            a.operation, a.entity_name, a.result_status, a.payload_diff
          FROM traceflow.audit_log a
          LEFT JOIN traceflow.app_user u ON u.id = a.actor_user_id
          WHERE (a.entity_id = $1 OR a.payload_diff->>'rfcId' = $1 OR a.payload_diff->>'code' = $2 OR a.payload_diff->>'rfcCode' = $2)
            AND a.entity_name IN ('change_request', 'impact_assessment', 'change_authorization', 'ccb_resolution', 'ccb_vote', 'change_order')
          ORDER BY a.sequence_number ASC;
        `,
          [rfc.id, rfc.code],
        ),
        this.db.query<Record<string, unknown>>(
          `
          SELECT co.id, co.code, co.status, co.issued_by, iss_u.full_name AS issued_by_name,
                 co.assigned_developer_id, dev_u.full_name AS assigned_developer_name,
                 co.issued_at, co.closed_at,
                 sl.work_library_path AS active_lock_path,
                 qa.result AS latest_qa_result, qa.test_suite_summary AS latest_qa_summary,
                 qa.certified_at AS latest_qa_at, qa_u.full_name AS latest_qa_by_name,
                 uat.result AS latest_uat_result, uat.observations AS latest_uat_observations,
                 uat.accepted_at AS latest_uat_at, uat_u.full_name AS latest_uat_by_name
          FROM traceflow.change_order co
          LEFT JOIN traceflow.app_user iss_u ON iss_u.id = co.issued_by
          LEFT JOIN traceflow.app_user dev_u ON dev_u.id = co.assigned_developer_id
          LEFT JOIN traceflow.sync_lock sl ON sl.change_order_id = co.id AND sl.status = 'ACTIVE'
          LEFT JOIN LATERAL (
            SELECT result, test_suite_summary, certified_by, certified_at
            FROM traceflow.qa_certification WHERE change_order_id = co.id ORDER BY certified_at DESC LIMIT 1
          ) qa ON true
          LEFT JOIN traceflow.app_user qa_u ON qa_u.id = qa.certified_by
          LEFT JOIN LATERAL (
            SELECT result, observations, accepted_by, accepted_at
            FROM traceflow.uat_acceptance WHERE change_order_id = co.id ORDER BY accepted_at DESC LIMIT 1
          ) uat ON true
          LEFT JOIN traceflow.app_user uat_u ON uat_u.id = uat.accepted_by
          WHERE co.rfc_id = $1
          LIMIT 1;
        `,
          [rfc.id],
        ),
      ]);

      const resolutions = ccbResRes.rows;
      const session = resolutions.find((r) => r.decision === 'EN_DELIBERACION') ?? resolutions[0] ?? null;
      const resolution = resolutions.find((r) => r.decision === 'AUTORIZADA' || r.decision === 'RECHAZADA') ?? null;
      const votes = votesRes.rows;
      const tally = {
        approve: votes.filter((v) => v.decision === 'APROBAR').length,
        reject: votes.filter((v) => v.decision === 'RECHAZAR').length,
        abstain: votes.filter((v) => v.decision === 'ABSTENERSE').length,
        total: votes.length,
      };
      const eligibleMembers = membersRes.rows.map((m) => ({ id: m.id, code: m.code, fullName: m.full_name }));
      const requiredQuorum = Math.max(1, Math.min(2, eligibleMembers.length || 1));

      return {
        impactAssessment: iaRes.rows[0] ?? null,
        minorAuthorizations: authRes.rows,
        ccb: {
          session,
          votes,
          tally,
          resolution,
          eligibleMembers,
          requiredQuorum,
        },
        changeOrder: ecnRes.rows[0] ?? null,
        history: histRes.rows,
      };
    }

    const impactAssessment = this.mockImpactAssessments.find((i) => i.rfc_id === rfc.id) ?? null;
    const minorAuthorizations = this.mockAuthorizations.filter((a) => a.rfc_id === rfc.id);
    const resolutions = this.mockCcbResolutions.filter((r) => r.rfc_id === rfc.id);
    const votes = this.mockCcbVotes.filter((v) => v.rfc_id === rfc.id);
    return {
      impactAssessment,
      minorAuthorizations,
      ccb: {
        session: resolutions.find((r) => r.decision === 'EN_DELIBERACION') ?? resolutions[0] ?? null,
        votes,
        tally: {
          approve: votes.filter((v) => v.decision === 'APROBAR').length,
          reject: votes.filter((v) => v.decision === 'RECHAZAR').length,
          abstain: votes.filter((v) => v.decision === 'ABSTENERSE').length,
          total: votes.length,
        },
        resolution: resolutions.find((r) => r.decision === 'AUTORIZADA' || r.decision === 'RECHAZADA') ?? null,
        eligibleMembers: [],
        requiredQuorum: 1,
      },
      changeOrder: null,
      history: [],
    };
  }

  async findEcsByIdOrCode(idOrCode: string, client?: pg.PoolClient | null): Promise<EcsEntity | null> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const mockIdMap: Record<string, string> = {
        'ECS-001': 'c0000001-0000-0000-0000-000000000001',
        'ECS-002': 'c0000001-0000-0000-0000-000000000002',
        'ECS-003': 'c0000001-0000-0000-0000-000000000003',
        'ECS-004': 'c0000001-0000-0000-0000-000000000004',
        'ECS-005': 'c0000001-0000-0000-0000-000000000005',
        'ECS-006': 'c0000001-0000-0000-0000-000000000006',
        'ECS-007': 'c0000001-0000-0000-0000-000000000007',
        'ECS-008': 'c0000001-0000-0000-0000-000000000008',
      };
      const resolved = mockIdMap[idOrCode] || idOrCode;
      const query = `
        SELECT c.*, p.code as project_code
        FROM traceflow.config_item c
        JOIN traceflow.project p ON c.project_id = p.id
        WHERE c.id::text = $1 OR c.code = $1
        LIMIT 1
      `;
      const res = await this.run<EcsEntity>(query, [resolved], client);
      return res.rows.length > 0 ? res.rows[0] : null;
    }
    return this.ecsList.find((e) => e.id === idOrCode || e.code === idOrCode) || null;
  }

  async create(entity: RfcEntity, client?: pg.PoolClient | null): Promise<RfcEntity> {
    if (this.db.getDatabaseMode() === 'postgres') {
      let projectId = entity.project_id;
      let requestedBy = entity.requested_by;

      if (!projectId.includes('-') || projectId.startsWith('PRJ-')) {
        const pRes = await this.run<{ id: string }>(
          'SELECT id FROM traceflow.project WHERE code = $1 OR id::text = $1 LIMIT 1',
          [projectId],
          client,
        );
        if (pRes.rows.length > 0) projectId = pRes.rows[0].id;
      }

      if (!requestedBy.includes('-') || requestedBy.startsWith('USR-')) {
        const uRes = await this.run<{ id: string }>(
          'SELECT id FROM traceflow.app_user WHERE code = $1 OR id::text = $1 LIMIT 1',
          [requestedBy],
          client,
        );
        if (uRes.rows.length > 0) requestedBy = uRes.rows[0].id;
      }

      const query = `
        INSERT INTO traceflow.change_request
          (id, code, project_id, target_ecs_id, title, description, justification, priority, classification, status, requested_by, created_at, updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        RETURNING *;
      `;
      const res = await this.run<RfcEntity>(
        query,
        [
          entity.id,
          entity.code,
          projectId,
          entity.target_ecs_id,
          entity.title,
          entity.description,
          entity.justification,
          entity.priority,
          entity.classification,
          entity.status,
          requestedBy,
          entity.created_at,
          entity.updated_at,
        ],
        client,
      );
      return res.rows[0];
    }

    this.rfcs.unshift(entity);
    return entity;
  }

  async updateChangeRequest(
    rfcId: string,
    patch: {
      status?: RFCStatus;
      classification?: ChangeClassification;
      title?: string;
      description?: string;
      justification?: string;
      priority?: Priority;
      targetEcsId?: string;
      observations?: string | null;
      rejectionReason?: string | null;
      close?: boolean;
    },
    client?: pg.PoolClient | null,
  ): Promise<RfcEntity> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const hasObs = patch.observations !== undefined;
      const hasRej = patch.rejectionReason !== undefined;
      const sql = `
        UPDATE traceflow.change_request
        SET
          status = COALESCE($2, status),
          classification = COALESCE($3, classification),
          title = COALESCE($4, title),
          description = COALESCE($5, description),
          justification = COALESCE($6, justification),
          priority = COALESCE($7, priority),
          target_ecs_id = COALESCE($8, target_ecs_id),
          observations = CASE WHEN $9::boolean THEN $10 ELSE observations END,
          rejection_reason = CASE WHEN $11::boolean THEN $12 ELSE rejection_reason END,
          closed_at = CASE WHEN $13::boolean THEN NOW() ELSE closed_at END,
          updated_at = NOW()
        WHERE id = $1
        RETURNING *;
      `;
      const res = await this.run<RfcEntity>(
        sql,
        [
          rfcId,
          patch.status ?? null,
          patch.classification ?? null,
          patch.title ?? null,
          patch.description ?? null,
          patch.justification ?? null,
          patch.priority ?? null,
          patch.targetEcsId ?? null,
          hasObs,
          hasObs ? patch.observations : null,
          hasRej,
          hasRej ? patch.rejectionReason : null,
          Boolean(patch.close),
        ],
        client,
      );
      return res.rows[0];
    }

    const rfc = this.rfcs.find((r) => r.id === rfcId)!;
    if (patch.status) rfc.status = patch.status;
    if (patch.classification) rfc.classification = patch.classification;
    if (patch.title) rfc.title = patch.title;
    if (patch.description) rfc.description = patch.description;
    if (patch.justification) rfc.justification = patch.justification;
    if (patch.priority) rfc.priority = patch.priority;
    if (patch.targetEcsId) rfc.target_ecs_id = patch.targetEcsId;
    if (patch.observations !== undefined) rfc.observations = patch.observations;
    if (patch.rejectionReason !== undefined) rfc.rejection_reason = patch.rejectionReason;
    if (patch.close) rfc.closed_at = new Date().toISOString();
    rfc.updated_at = new Date().toISOString();
    return rfc;
  }

  async insertImpactAssessment(
    data: {
      id: string;
      rfcId: string;
      architectId: string;
      classification: 'CAMBIO_MENOR' | 'CAMBIO_MAYOR';
      architectureImpact: string;
      dependenciesImpact: string | null;
      affectedEcsIds: string[];
      effortHours: number;
      estimatedCost: number;
      estimatedDays: number;
      technicalRisk: 'BAJO' | 'MEDIO' | 'ALTO';
      scopeAffected: boolean;
      scheduleAffected: boolean;
      costAffected: boolean;
    },
    client?: pg.PoolClient | null,
  ): Promise<ImpactAssessmentRow> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const sql = `
        INSERT INTO traceflow.impact_assessment (
          id, rfc_id, architect_id, classification, architecture_impact, dependencies_impact,
          affected_ecs_ids, effort_hours, estimated_cost, estimated_days, technical_risk,
          scope_affected, schedule_affected, cost_affected
        ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12, $13, $14)
        RETURNING *;
      `;
      const res = await this.run<ImpactAssessmentRow>(
        sql,
        [
          data.id,
          data.rfcId,
          data.architectId,
          data.classification,
          data.architectureImpact,
          data.dependenciesImpact,
          JSON.stringify(data.affectedEcsIds),
          data.effortHours,
          data.estimatedCost,
          data.estimatedDays,
          data.technicalRisk,
          data.scopeAffected,
          data.scheduleAffected,
          data.costAffected,
        ],
        client,
      );
      return res.rows[0];
    }

    const row: ImpactAssessmentRow = {
      id: data.id,
      rfc_id: data.rfcId,
      architect_id: data.architectId,
      classification: data.classification,
      architecture_impact: data.architectureImpact,
      dependencies_impact: data.dependenciesImpact,
      affected_ecs_ids: data.affectedEcsIds,
      effort_hours: data.effortHours,
      estimated_cost: data.estimatedCost,
      estimated_days: data.estimatedDays,
      technical_risk: data.technicalRisk,
      scope_affected: data.scopeAffected,
      schedule_affected: data.scheduleAffected,
      cost_affected: data.costAffected,
      assessed_at: new Date().toISOString(),
    };
    this.mockImpactAssessments.push(row);
    return row;
  }

  async insertChangeAuthorization(
    data: {
      id: string;
      rfcId: string;
      authorizerRole: 'GESTOR' | 'ARQUITECTO';
      authorizerRoleId: 'PU-02' | 'PU-03';
      authorizerUserId: string;
      decision: 'APROBADO' | 'RECHAZADO' | 'REESCALADO_CCB';
      justification: string;
    },
    client?: pg.PoolClient | null,
  ): Promise<ChangeAuthorizationRow> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const sql = `
        INSERT INTO traceflow.change_authorization (
          id, rfc_id, authorizer_role, authorizer_role_id, authorizer_user_id, decision, justification
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING *;
      `;
      const res = await this.run<ChangeAuthorizationRow>(
        sql,
        [
          data.id,
          data.rfcId,
          data.authorizerRole,
          data.authorizerRoleId,
          data.authorizerUserId,
          data.decision,
          data.justification,
        ],
        client,
      );
      return res.rows[0];
    }

    const row: ChangeAuthorizationRow = {
      id: data.id,
      rfc_id: data.rfcId,
      authorizer_role: data.authorizerRole,
      authorizer_role_id: data.authorizerRoleId,
      authorizer_user_id: data.authorizerUserId,
      decision: data.decision,
      justification: data.justification,
      authorized_at: new Date().toISOString(),
    };
    this.mockAuthorizations.push(row);
    return row;
  }

  async findChangeAuthorizationsByRfc(rfcId: string, client?: pg.PoolClient | null): Promise<ChangeAuthorizationRow[]> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const res = await this.run<ChangeAuthorizationRow>(
        'SELECT * FROM traceflow.change_authorization WHERE rfc_id = $1 ORDER BY authorized_at ASC',
        [rfcId],
        client,
      );
      return res.rows;
    }
    return this.mockAuthorizations.filter((a) => a.rfc_id === rfcId);
  }

  async ensureCcbDeliberationSession(
    rfcId: string,
    actorId: string,
    client?: pg.PoolClient | null,
  ): Promise<CcbResolutionRow> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const existing = await this.run<CcbResolutionRow>(
        "SELECT * FROM traceflow.ccb_resolution WHERE rfc_id = $1 AND decision = 'EN_DELIBERACION' LIMIT 1",
        [rfcId],
        client,
      );
      if (existing.rows.length > 0) return existing.rows[0];

      const sessionCode = `SES-CCB-${rfcId.replace(/-/g, '').slice(0, 12).toUpperCase()}`;
      const res = await this.run<CcbResolutionRow>(
        `
        INSERT INTO traceflow.ccb_resolution (
          rfc_id, resolution_code, decision, votes_in_favor, votes_against, votes_abstention, observations, resolved_by
        ) VALUES ($1, $2, 'EN_DELIBERACION', 0, 0, 0, 'Sesión colegiada CCB abierta para deliberación CU-07.', $3)
        RETURNING *;
      `,
        [rfcId, sessionCode, actorId],
        client,
      );
      return res.rows[0];
    }

    const found = this.mockCcbResolutions.find((r) => r.rfc_id === rfcId && r.decision === 'EN_DELIBERACION');
    if (found) return found;
    const created: CcbResolutionRow = {
      id: `ses-${rfcId}`,
      rfc_id: rfcId,
      resolution_code: `SES-CCB-${rfcId.slice(0, 8)}`,
      decision: 'EN_DELIBERACION',
      votes_in_favor: 0,
      votes_against: 0,
      votes_abstention: 0,
      observations: 'Sesión abierta',
      resolved_by: actorId,
      resolved_at: null,
    };
    this.mockCcbResolutions.push(created);
    return created;
  }

  async insertCcbVote(
    data: {
      id: string;
      resolutionId: string;
      rfcId: string;
      voterUserId: string;
      decision: 'APROBAR' | 'RECHAZAR' | 'ABSTENERSE';
      justification: string;
    },
    client?: pg.PoolClient | null,
  ): Promise<CcbVoteRow> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const res = await this.run<CcbVoteRow>(
        `
        INSERT INTO traceflow.ccb_vote (id, resolution_id, rfc_id, voter_user_id, decision, justification)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING *;
      `,
        [data.id, data.resolutionId, data.rfcId, data.voterUserId, data.decision, data.justification],
        client,
      );
      return res.rows[0];
    }
    const row: CcbVoteRow = {
      id: data.id,
      resolution_id: data.resolutionId,
      rfc_id: data.rfcId,
      voter_user_id: data.voterUserId,
      decision: data.decision,
      justification: data.justification,
      voted_at: new Date().toISOString(),
    };
    this.mockCcbVotes.push(row);
    return row;
  }

  async findCcbVotesByRfc(rfcId: string, client?: pg.PoolClient | null): Promise<CcbVoteRow[]> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const res = await this.run<CcbVoteRow>(
        'SELECT * FROM traceflow.ccb_vote WHERE rfc_id = $1 ORDER BY voted_at ASC',
        [rfcId],
        client,
      );
      return res.rows;
    }
    return this.mockCcbVotes.filter((v) => v.rfc_id === rfcId);
  }

  async insertCcbFinalResolution(
    data: {
      id: string;
      rfcId: string;
      resolutionCode: string;
      decision: 'AUTORIZADA' | 'RECHAZADA';
      votesInFavor: number;
      votesAgainst: number;
      votesAbstention: number;
      observations: string;
      resolvedBy: string;
    },
    client?: pg.PoolClient | null,
  ): Promise<CcbResolutionRow> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const res = await this.run<CcbResolutionRow>(
        `
        INSERT INTO traceflow.ccb_resolution (
          id, rfc_id, resolution_code, decision, votes_in_favor, votes_against, votes_abstention, observations, resolved_by, resolved_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
        RETURNING *;
      `,
        [
          data.id,
          data.rfcId,
          data.resolutionCode,
          data.decision,
          data.votesInFavor,
          data.votesAgainst,
          data.votesAbstention,
          data.observations,
          data.resolvedBy,
        ],
        client,
      );
      return res.rows[0];
    }

    const row: CcbResolutionRow = {
      id: data.id,
      rfc_id: data.rfcId,
      resolution_code: data.resolutionCode,
      decision: data.decision,
      votes_in_favor: data.votesInFavor,
      votes_against: data.votesAgainst,
      votes_abstention: data.votesAbstention,
      observations: data.observations,
      resolved_by: data.resolvedBy,
      resolved_at: new Date().toISOString(),
    };
    this.mockCcbResolutions.push(row);
    return row;
  }

  async getNextCode(client?: pg.PoolClient | null): Promise<string> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const res = await this.run<{ max_seq: string | null }>(
        `SELECT MAX(SUBSTRING(code FROM 10)::int)::text AS max_seq
         FROM traceflow.change_request
         WHERE code ~ '^RFC-2026-[0-9]+$'`,
        [],
        client,
      );
      const countRes = await this.run<{ cnt: string }>('SELECT count(*)::text AS cnt FROM traceflow.change_request', [], client);
      const nextNum = Math.max(Number(res.rows[0]?.max_seq || 0), Number(countRes.rows[0]?.cnt || 0)) + 1;
      return `RFC-2026-${String(nextNum).padStart(4, '0')}`;
    }
    const nextNum = this.rfcs.length + 1;
    return `RFC-2026-${String(nextNum).padStart(4, '0')}`;
  }
}
