import { Injectable, Inject } from '@nestjs/common';
import type pg from 'pg';
import { DatabaseService } from '../../database/database.service.js';

export interface ChangeOrderRow {
  id: string;
  code: string;
  rfc_id: string;
  rfc_code: string;
  rfc_title: string;
  rfc_status: string;
  rfc_classification: string;
  rfc_priority: string;
  requested_by: string;
  requester_name: string | null;
  requester_code: string | null;
  project_id: string;
  project_code: string;
  project_name: string;
  ecs_id: string;
  ecs_code: string;
  ecs_name: string;
  ecs_type: string;
  ecs_library: 'TRABAJO' | 'SOPORTE' | 'MAESTRA';
  ecs_version: string;
  ecs_file_path: string;
  ecs_target_branch: string | null;
  ecs_repo_full_name: string | null;
  ecs_is_locked: boolean;
  status: 'EMITIDA' | 'EN_EJECUCION' | 'CERRADA' | 'CANCELADA';
  issued_by: string;
  issued_by_name: string | null;
  issued_by_code: string | null;
  assigned_developer_id: string;
  assigned_developer_name: string | null;
  assigned_developer_code: string | null;
  issued_at: string;
  closed_at: string | null;
  active_lock_id: string | null;
  active_lock_path: string | null;
  active_lock_at: string | null;
  latest_qa_id: string | null;
  latest_qa_result: 'CONFORME' | 'NO_CONFORME' | null;
  latest_qa_summary: string | null;
  latest_qa_at: string | null;
  latest_qa_by_name: string | null;
  latest_uat_id: string | null;
  latest_uat_result: 'ACEPTADO' | 'RECHAZADO' | null;
  latest_uat_observations: string | null;
  latest_uat_at: string | null;
  latest_uat_by_name: string | null;
}

export interface SyncLockRow {
  id: string;
  ecs_id: string;
  change_order_id: string;
  locked_by: string;
  locked_by_name?: string | null;
  status: 'ACTIVE' | 'RELEASED';
  work_library_path: string;
  locked_at: string;
  released_at: string | null;
  release_reason: 'CHECK_IN' | 'ROLLBACK' | 'CANCELED' | null;
}

export interface QaCertificationRow {
  id: string;
  change_order_id: string;
  ecs_version_id: string | null;
  result: 'CONFORME' | 'NO_CONFORME';
  test_suite_summary: string;
  certified_by: string;
  certified_by_name?: string | null;
  certified_by_code?: string | null;
  certified_at: string;
}

export interface UatAcceptanceRow {
  id: string;
  change_order_id: string;
  ecs_version_id: string | null;
  result: 'ACEPTADO' | 'RECHAZADO';
  observations: string;
  accepted_by: string;
  accepted_by_name?: string | null;
  accepted_by_code?: string | null;
  accepted_at: string;
}

export interface EcsVersionRow {
  id: string;
  ecs_id: string;
  version_number: string;
  sha256_checksum: string;
  storage_path: string;
  storage_status: string;
  file_size_bytes: string | number;
  check_in_by: string;
  check_in_by_name?: string | null;
  change_order_id: string | null;
  commit_message: string;
  created_at: string;
}

@Injectable()
export class EcnsRepository {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  private queryExec(client?: pg.PoolClient | null) {
    return client ? client.query.bind(client) : this.db.query.bind(this.db);
  }

  private readonly baseSelect = `
    SELECT
      co.id, co.code, co.rfc_id,
      r.code AS rfc_code, r.title AS rfc_title, r.status AS rfc_status,
      r.classification AS rfc_classification, r.priority AS rfc_priority,
      r.requested_by, req_u.full_name AS requester_name, req_u.code AS requester_code,
      r.project_id, p.code AS project_code, p.name AS project_name,
      co.ecs_id, ci.code AS ecs_code, ci.name AS ecs_name, ci.item_type AS ecs_type,
      ci.current_library AS ecs_library, ci.current_version AS ecs_version,
      ci.file_path AS ecs_file_path, gi.default_branch AS ecs_target_branch,
      gi.repo_full_name AS ecs_repo_full_name, ci.is_locked AS ecs_is_locked,
      co.status, co.issued_by, iss_u.full_name AS issued_by_name, iss_u.code AS issued_by_code,
      co.assigned_developer_id, dev_u.full_name AS assigned_developer_name, dev_u.code AS assigned_developer_code,
      co.issued_at, co.closed_at,
      sl.id AS active_lock_id, sl.work_library_path AS active_lock_path, sl.locked_at AS active_lock_at,
      qa.id AS latest_qa_id, qa.result AS latest_qa_result, qa.test_suite_summary AS latest_qa_summary,
      qa.certified_at AS latest_qa_at, qa_u.full_name AS latest_qa_by_name,
      uat.id AS latest_uat_id, uat.result AS latest_uat_result, uat.observations AS latest_uat_observations,
      uat.accepted_at AS latest_uat_at, uat_u.full_name AS latest_uat_by_name
    FROM traceflow.change_order co
    JOIN traceflow.change_request r ON r.id = co.rfc_id
    JOIN traceflow.project p ON p.id = r.project_id
    JOIN traceflow.config_item ci ON ci.id = co.ecs_id
    LEFT JOIN traceflow.github_integration gi ON gi.project_id = p.id
    LEFT JOIN traceflow.app_user req_u ON req_u.id = r.requested_by
    LEFT JOIN traceflow.app_user iss_u ON iss_u.id = co.issued_by
    LEFT JOIN traceflow.app_user dev_u ON dev_u.id = co.assigned_developer_id
    LEFT JOIN traceflow.sync_lock sl ON sl.change_order_id = co.id AND sl.status = 'ACTIVE'
    LEFT JOIN LATERAL (
      SELECT id, result, test_suite_summary, certified_by, certified_at
      FROM traceflow.qa_certification
      WHERE change_order_id = co.id
      ORDER BY certified_at DESC
      LIMIT 1
    ) qa ON true
    LEFT JOIN traceflow.app_user qa_u ON qa_u.id = qa.certified_by
    LEFT JOIN LATERAL (
      SELECT id, result, observations, accepted_by, accepted_at
      FROM traceflow.uat_acceptance
      WHERE change_order_id = co.id
      ORDER BY accepted_at DESC
      LIMIT 1
    ) uat ON true
    LEFT JOIN traceflow.app_user uat_u ON uat_u.id = uat.accepted_by
  `;

  async findAll(projectId?: string, allowedProjectIds?: string[]): Promise<ChangeOrderRow[]> {
    const conditions: string[] = [];
    const params: any[] = [];
    let idx = 1;

    if (projectId) {
      conditions.push(`(p.id::text = $${idx} OR p.code = $${idx})`);
      params.push(projectId);
      idx++;
    }
    if (allowedProjectIds) {
      if (allowedProjectIds.length === 0) return [];
      conditions.push(`p.id = ANY($${idx}::uuid[])`);
      params.push(allowedProjectIds);
      idx++;
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await this.db.query<ChangeOrderRow>(
      `${this.baseSelect} ${where} ORDER BY co.issued_at DESC`,
      params,
    );
    return res.rows;
  }

  async findByIdOrCode(idOrCode: string, client?: pg.PoolClient | null): Promise<ChangeOrderRow | null> {
    const run = this.queryExec(client);
    const res = await run<ChangeOrderRow>(
      `${this.baseSelect} WHERE co.id::text = $1 OR co.code = $1 OR co.rfc_id::text = $1 LIMIT 1`,
      [idOrCode],
    );
    return res.rows[0] || null;
  }

  async lockChangeOrderRow(id: string, client: pg.PoolClient): Promise<{ id: string; status: string; rfc_id: string; ecs_id: string } | null> {
    const res = await client.query<{ id: string; status: string; rfc_id: string; ecs_id: string }>(
      'SELECT id, status, rfc_id, ecs_id FROM traceflow.change_order WHERE id = $1 FOR UPDATE',
      [id],
    );
    return res.rows[0] || null;
  }

  async lockConfigItemRow(
    ecsId: string,
    client: pg.PoolClient,
  ): Promise<{ id: string; current_library: string; current_version: string; sha256_checksum: string; is_locked: boolean; file_path: string } | null> {
    const res = await client.query<{
      id: string;
      current_library: string;
      current_version: string;
      sha256_checksum: string;
      is_locked: boolean;
      file_path: string;
    }>(
      'SELECT id, current_library, current_version, sha256_checksum, is_locked, file_path FROM traceflow.config_item WHERE id = $1 FOR UPDATE',
      [ecsId],
    );
    return res.rows[0] || null;
  }

  async findActiveLockByEcs(ecsId: string, client?: pg.PoolClient | null): Promise<SyncLockRow | null> {
    const run = this.queryExec(client);
    const res = await run<SyncLockRow>(
      `SELECT sl.*, u.full_name AS locked_by_name
       FROM traceflow.sync_lock sl
       LEFT JOIN traceflow.app_user u ON u.id = sl.locked_by
       WHERE sl.ecs_id = $1 AND sl.status = 'ACTIVE'
       LIMIT 1`,
      [ecsId],
    );
    return res.rows[0] || null;
  }

  async findLocksByEcn(changeOrderId: string): Promise<SyncLockRow[]> {
    const res = await this.db.query<SyncLockRow>(
      `SELECT sl.*, u.full_name AS locked_by_name
       FROM traceflow.sync_lock sl
       LEFT JOIN traceflow.app_user u ON u.id = sl.locked_by
       WHERE sl.change_order_id = $1
       ORDER BY sl.locked_at DESC`,
      [changeOrderId],
    );
    return res.rows;
  }

  async findQaCertifications(changeOrderId: string): Promise<QaCertificationRow[]> {
    const res = await this.db.query<QaCertificationRow>(
      `SELECT q.*, u.full_name AS certified_by_name, u.code AS certified_by_code
       FROM traceflow.qa_certification q
       LEFT JOIN traceflow.app_user u ON u.id = q.certified_by
       WHERE q.change_order_id = $1
       ORDER BY q.certified_at DESC`,
      [changeOrderId],
    );
    return res.rows;
  }

  async findUatAcceptances(changeOrderId: string): Promise<UatAcceptanceRow[]> {
    const res = await this.db.query<UatAcceptanceRow>(
      `SELECT ua.*, u.full_name AS accepted_by_name, u.code AS accepted_by_code
       FROM traceflow.uat_acceptance ua
       LEFT JOIN traceflow.app_user u ON u.id = ua.accepted_by
       WHERE ua.change_order_id = $1
       ORDER BY ua.accepted_at DESC`,
      [changeOrderId],
    );
    return res.rows;
  }

  async findEcsVersionsByEcs(ecsId: string): Promise<EcsVersionRow[]> {
    const res = await this.db.query<EcsVersionRow>(
      `SELECT ev.*, u.full_name AS check_in_by_name
       FROM traceflow.ecs_version ev
       LEFT JOIN traceflow.app_user u ON u.id = ev.check_in_by
       WHERE ev.ecs_id = $1
       ORDER BY ev.created_at DESC`,
      [ecsId],
    );
    return res.rows;
  }

  async findBaselinesForEcsOrProject(projectId: string, ecsId: string) {
    const res = await this.db.query<{
      id: string;
      code: string;
      name: string;
      version_label: string;
      status: string;
      frozen_at: string;
      includes_ecs: boolean;
    }>(
      `SELECT
         b.id, b.code, b.name, b.version_label, b.status, b.frozen_at,
         EXISTS(
           SELECT 1 FROM traceflow.baseline_item bi
           JOIN traceflow.ecs_version ev ON ev.id = bi.ecs_version_id
           WHERE bi.baseline_id = b.id AND ev.ecs_id = $2
         ) AS includes_ecs
       FROM traceflow.baseline b
       WHERE b.project_id = $1
       ORDER BY b.frozen_at DESC`,
      [projectId, ecsId],
    );
    return res.rows;
  }

  async findGitHubEventsForProject(projectId: string) {
    const res = await this.db.query<{
      id: string;
      delivery_id: string;
      event_type: string;
      action: string | null;
      processing_status: string;
      correlation_status: string;
      payload: Record<string, any>;
      created_at: string;
      processed_at: string | null;
    }>(
      `SELECT id, delivery_id, event_type, action, processing_status, correlation_status, payload, created_at, processed_at
       FROM traceflow.github_event
       WHERE project_id = $1
       ORDER BY created_at DESC
       LIMIT 40`,
      [projectId],
    );
    return res.rows;
  }

  async findAuditHistory(rfcId: string, ecnId: string) {
    const res = await this.db.query<{
      id: string;
      sequence_number: string | number;
      event_code: string | null;
      timestamp: string;
      actor_user_id: string | null;
      actor_role: string;
      actor_name: string | null;
      actor_code: string | null;
      operation: string;
      entity_name: string;
      entity_id: string;
      result_status: string;
      payload_diff: Record<string, unknown>;
    }>(
      `SELECT a.id, a.sequence_number, a.event_code, a.timestamp, a.actor_user_id, a.actor_role,
              u.full_name AS actor_name, u.code AS actor_code, a.operation, a.entity_name, a.entity_id,
              a.result_status, a.payload_diff
       FROM traceflow.audit_log a
       LEFT JOIN traceflow.app_user u ON u.id = a.actor_user_id
       WHERE a.entity_id = $1 OR a.entity_id = $2
       ORDER BY a.sequence_number DESC
       LIMIT 50`,
      [rfcId, ecnId],
    );
    return res.rows;
  }

  async findProjectDevelopers(projectId: string) {
    const res = await this.db.query<{
      id: string;
      code: string;
      full_name: string;
      email: string;
    }>(
      `SELECT DISTINCT u.id, u.code, u.full_name, u.email
       FROM traceflow.app_user u
       JOIN traceflow.user_project_assignment upa ON upa.user_id = u.id
       JOIN traceflow.user_role_assignment ura ON ura.user_id = u.id
       JOIN traceflow.app_role r ON r.id = ura.role_id
       WHERE upa.project_id = $1
         AND u.status = 'ACTIVE'
         AND r.code = 'PU-06'
       ORDER BY u.full_name ASC`,
      [projectId],
    );
    return res.rows;
  }

  async isUserDeveloperInProject(userId: string, projectId: string): Promise<boolean> {
    const res = await this.db.query<{ exists: boolean }>(
      `SELECT EXISTS(
         SELECT 1
         FROM traceflow.app_user u
         JOIN traceflow.user_project_assignment upa ON upa.user_id = u.id
         JOIN traceflow.user_role_assignment ura ON ura.user_id = u.id
         JOIN traceflow.app_role r ON r.id = ura.role_id
         WHERE u.id = $1 AND upa.project_id = $2 AND u.status = 'ACTIVE' AND r.code = 'PU-06'
       ) AS exists`,
      [userId, projectId],
    );
    return Boolean(res.rows[0]?.exists);
  }

  async getNextCode(client?: pg.PoolClient | null): Promise<string> {
    const run = this.queryExec(client);
    const res = await run<{ next_seq: number }>(
      `SELECT COALESCE(MAX(CAST(SUBSTRING(code FROM '([0-9]+)$') AS INTEGER)), 0) + 1 AS next_seq
       FROM traceflow.change_order
       WHERE code ~ '^ECN-[0-9]{4}-[0-9]+$'`,
    );
    const seq = Number(res.rows[0]?.next_seq || 1);
    return `ECN-${new Date().getFullYear()}-${String(seq).padStart(4, '0')}`;
  }

  async insertChangeOrder(
    data: { code: string; rfcId: string; ecsId: string; issuedBy: string; assignedDeveloperId: string },
    client: pg.PoolClient,
  ): Promise<{ id: string }> {
    const res = await client.query<{ id: string }>(
      `INSERT INTO traceflow.change_order(code, rfc_id, ecs_id, status, issued_by, assigned_developer_id)
       VALUES ($1, $2, $3, 'EMITIDA', $4, $5)
       RETURNING id`,
      [data.code, data.rfcId, data.ecsId, data.issuedBy, data.assignedDeveloperId],
    );
    return res.rows[0];
  }

  async updateChangeOrderStatus(
    id: string,
    status: 'EMITIDA' | 'EN_EJECUCION' | 'CERRADA' | 'CANCELADA',
    closeNow: boolean,
    client: pg.PoolClient,
  ): Promise<void> {
    await client.query(
      `UPDATE traceflow.change_order
       SET status = $1, closed_at = CASE WHEN $2 THEN NOW() ELSE closed_at END
       WHERE id = $3`,
      [status, closeNow, id],
    );
  }

  async updateChangeRequestState(
    rfcId: string,
    data: { status: string; closedNow?: boolean; rejectionReason?: string | null },
    client: pg.PoolClient,
  ): Promise<void> {
    await client.query(
      `UPDATE traceflow.change_request
       SET status = $1,
           updated_at = NOW(),
           closed_at = CASE WHEN $2 THEN NOW() ELSE closed_at END,
           rejection_reason = COALESCE($3, rejection_reason)
       WHERE id = $4`,
      [data.status, Boolean(data.closedNow), data.rejectionReason ?? null, rfcId],
    );
  }

  async insertSyncLock(
    data: { ecsId: string; changeOrderId: string; lockedBy: string; workLibraryPath: string },
    client: pg.PoolClient,
  ): Promise<{ id: string }> {
    const res = await client.query<{ id: string }>(
      `INSERT INTO traceflow.sync_lock(ecs_id, change_order_id, locked_by, status, work_library_path)
       VALUES ($1, $2, $3, 'ACTIVE', $4)
       RETURNING id`,
      [data.ecsId, data.changeOrderId, data.lockedBy, data.workLibraryPath],
    );
    return res.rows[0];
  }

  async releaseSyncLock(
    lockId: string,
    reason: 'CHECK_IN' | 'ROLLBACK' | 'CANCELED',
    client: pg.PoolClient,
  ): Promise<void> {
    await client.query(
      `UPDATE traceflow.sync_lock
       SET status = 'RELEASED', released_at = NOW(), release_reason = $1
       WHERE id = $2 AND status = 'ACTIVE'`,
      [reason, lockId],
    );
  }

  async updateConfigItemState(
    ecsId: string,
    data: {
      library?: 'TRABAJO' | 'SOPORTE' | 'MAESTRA';
      version?: string;
      checksum?: string;
      isLocked?: boolean;
    },
    client: pg.PoolClient,
  ): Promise<void> {
    await client.query(
      `UPDATE traceflow.config_item
       SET current_library = COALESCE($1, current_library),
           current_version = COALESCE($2, current_version),
           sha256_checksum = COALESCE($3, sha256_checksum),
           is_locked = COALESCE($4, is_locked),
           updated_at = NOW()
       WHERE id = $5`,
      [
        data.library ?? null,
        data.version ?? null,
        data.checksum ?? null,
        data.isLocked ?? null,
        ecsId,
      ],
    );
  }

  async insertQaCertification(
    data: { changeOrderId: string; result: 'CONFORME' | 'NO_CONFORME'; summary: string; certifiedBy: string },
    client: pg.PoolClient,
  ): Promise<{ id: string }> {
    const res = await client.query<{ id: string }>(
      `INSERT INTO traceflow.qa_certification(change_order_id, result, test_suite_summary, certified_by)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [data.changeOrderId, data.result, data.summary, data.certifiedBy],
    );
    return res.rows[0];
  }

  async insertUatAcceptance(
    data: { changeOrderId: string; result: 'ACEPTADO' | 'RECHAZADO'; observations: string; acceptedBy: string },
    client: pg.PoolClient,
  ): Promise<{ id: string }> {
    const res = await client.query<{ id: string }>(
      `INSERT INTO traceflow.uat_acceptance(change_order_id, result, observations, accepted_by)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [data.changeOrderId, data.result, data.observations, data.acceptedBy],
    );
    return res.rows[0];
  }

  async insertEcsVersion(
    data: {
      ecsId: string;
      versionNumber: string;
      sha256Checksum: string;
      storagePath: string;
      checkInBy: string;
      changeOrderId: string;
      commitMessage: string;
    },
    client: pg.PoolClient,
  ): Promise<{ id: string }> {
    const res = await client.query<{ id: string }>(
      `INSERT INTO traceflow.ecs_version(
         ecs_id, version_number, sha256_checksum, storage_path, storage_status,
         file_size_bytes, check_in_by, change_order_id, commit_message
       )
       VALUES ($1, $2, $3, $4, 'COMMITTED', 0, $5, $6, $7)
       RETURNING id`,
      [
        data.ecsId,
        data.versionNumber,
        data.sha256Checksum,
        data.storagePath,
        data.checkInBy,
        data.changeOrderId,
        data.commitMessage,
      ],
    );
    return res.rows[0];
  }
}
