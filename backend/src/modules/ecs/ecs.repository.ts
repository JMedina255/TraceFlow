import { Inject, Injectable } from '@nestjs/common';
import * as crypto from 'node:crypto';
import pg from 'pg';
import { DatabaseService } from '../../database/database.service.js';

export interface EcsInventoryRow {
  id: string;
  project_id: string;
  code: string;
  name: string;
  description: string | null;
  item_type: string;
  current_library: 'TRABAJO' | 'SOPORTE' | 'MAESTRA';
  current_version: string;
  file_path: string;
  sha256_checksum: string;
  is_locked: boolean;
  author_id: string | null;
  author_name?: string | null;
  author_code?: string | null;
  created_at: string;
  updated_at: string;
  authorized_version?: string | null;
  authorized_checksum?: string | null;
  authorized_at?: string | null;
  version_count?: number;
  path_history_count?: number;
  related_rfc_count?: number;
  bound_branch?: string | null;
  bound_resource_kind?: 'FILE' | 'DIRECTORY' | null;
}

export interface EcsVersionRow {
  id: string;
  ecs_id: string;
  version_number: string;
  sha256_checksum: string;
  storage_path: string;
  storage_status: string;
  file_size_bytes: number;
  check_in_by: string;
  check_in_by_name?: string | null;
  check_in_by_code?: string | null;
  change_order_id: string | null;
  change_order_code?: string | null;
  commit_message: string;
  created_at: string;
}

export interface EcsPathHistoryRow {
  id: string;
  config_item_id: string;
  project_id: string;
  old_path: string;
  new_path: string;
  change_type: string;
  git_commit_sha: string;
  status?: string;
  applied_to_ecs?: boolean;
  detected_at: string;
}

export interface EcsRelatedRfcRow {
  id: string;
  code: string;
  title: string;
  status: string;
  priority: string;
  classification: string;
  requester_name?: string | null;
  created_at: string;
}

export interface BaselineRow {
  id: string;
  project_id: string;
  code: string;
  name: string;
  version_label: string;
  status: 'CONGELADA' | 'OBSOLETA';
  frozen_by: string;
  frozen_by_name?: string | null;
  frozen_by_code?: string | null;
  frozen_at: string;
  item_count?: number;
}

export interface BaselineItemDetailRow {
  baseline_id: string;
  ecs_version_id: string;
  added_at: string;
  ecs_id: string;
  ecs_code: string;
  ecs_name: string;
  item_type: string;
  current_library: 'TRABAJO' | 'SOPORTE' | 'MAESTRA';
  file_path: string;
  version_number: string;
  sha256_checksum: string;
  storage_status: string;
  commit_message: string;
  change_order_id: string | null;
  change_order_code: string | null;
  rfc_id: string | null;
  rfc_code: string | null;
}

export interface EligibleBaselineVersionRow {
  version_id: string;
  ecs_id: string;
  ecs_code: string;
  ecs_name: string;
  item_type: string;
  current_library: 'TRABAJO' | 'SOPORTE' | 'MAESTRA';
  file_path: string;
  version_number: string;
  sha256_checksum: string;
  storage_status: string;
  commit_message: string;
  change_order_id: string | null;
  change_order_code: string | null;
  created_at: string;
}

@Injectable()
export class EcsRepository {
  private mockItems: EcsInventoryRow[] = [
    {
      id: 'c0000001-0000-0000-0000-000000000001',
      project_id: 'b0000001-0000-0000-0000-000000000001',
      code: 'SRC-AUTH-JWT.ts',
      name: 'Módulo de Autenticación y Firma JWT',
      description: 'Servicio central de generación y validación de tokens.',
      item_type: 'CODIGO_FUENTE',
      current_library: 'TRABAJO',
      current_version: '1.2.1',
      file_path: 'src/auth/jwt.service.ts',
      sha256_checksum: crypto.createHash('sha256').update('SRC-AUTH-JWT.ts').digest('hex'),
      is_locked: false,
      author_id: 'a0000001-0000-0000-0000-000000000002',
      author_name: 'Desarrollador Mock',
      author_code: 'USR-002',
      created_at: '2026-08-01T08:00:00Z',
      updated_at: '2026-10-01T15:30:00Z',
      authorized_version: '1.2.0',
      authorized_checksum: crypto.createHash('sha256').update('1.2.0').digest('hex'),
      authorized_at: '2026-09-20T12:00:00Z',
      version_count: 1,
      path_history_count: 0,
      related_rfc_count: 1,
      bound_branch: 'main',
      bound_resource_kind: 'FILE',
    },
  ];

  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  private async run<T extends pg.QueryResultRow = any>(
    sql: string,
    params: any[] = [],
    client?: pg.PoolClient | null,
  ): Promise<pg.QueryResult<T>> {
    return client ? client.query<T>(sql, params) : this.db.query<T>(sql, params);
  }

  async findInventoryByProject(projectId: string, client?: pg.PoolClient | null): Promise<EcsInventoryRow[]> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const sql = `
        SELECT
          c.*,
          u.full_name AS author_name,
          u.code AS author_code,
          ev.version_number AS authorized_version,
          ev.sha256_checksum AS authorized_checksum,
          ev.created_at AS authorized_at,
          COALESCE(ev_cnt.cnt, 0)::int AS version_count,
          COALESCE(ph_cnt.cnt, 0)::int AS path_history_count,
          COALESCE(rfc_cnt.cnt, 0)::int AS related_rfc_count,
          link_aud.branch AS bound_branch,
          link_aud.resource_kind AS bound_resource_kind
        FROM traceflow.config_item c
        LEFT JOIN traceflow.app_user u ON u.id = c.author_id
        LEFT JOIN LATERAL (
          SELECT v.version_number, v.sha256_checksum, v.created_at
          FROM traceflow.ecs_version v
          WHERE v.ecs_id = c.id AND v.storage_status = 'COMMITTED'
          ORDER BY v.created_at DESC
          LIMIT 1
        ) ev ON TRUE
        LEFT JOIN LATERAL (
          SELECT COUNT(*) AS cnt FROM traceflow.ecs_version v2 WHERE v2.ecs_id = c.id
        ) ev_cnt ON TRUE
        LEFT JOIN LATERAL (
          SELECT COUNT(*) AS cnt FROM traceflow.config_item_path_history ph WHERE ph.config_item_id = c.id
        ) ph_cnt ON TRUE
        LEFT JOIN LATERAL (
          SELECT COUNT(*) AS cnt FROM traceflow.change_request r WHERE r.project_id = c.project_id AND r.target_ecs_id = c.id
        ) rfc_cnt ON TRUE
        LEFT JOIN LATERAL (
          SELECT
            a.payload_diff->>'targetBranch' AS branch,
            a.payload_diff->>'resourceKind' AS resource_kind
          FROM traceflow.audit_log a
          WHERE a.entity_name = 'config_item'
            AND a.entity_id = c.id::text
            AND a.event_code IN ('EVT-ECS-REGISTERED', 'EVT-ECS-GITHUB-LINKED')
            AND a.result_status = 'SUCCESS'
          ORDER BY a.sequence_number DESC
          LIMIT 1
        ) link_aud ON TRUE
        WHERE c.project_id = $1
        ORDER BY c.current_library DESC, c.code ASC;
      `;
      const res = await this.run<EcsInventoryRow>(sql, [projectId], client);
      return res.rows;
    }

    return this.mockItems.filter((item) => item.project_id === projectId);
  }

  async findByIdOrCodeInProject(
    projectId: string,
    ecsIdOrCode: string,
    client?: pg.PoolClient | null,
  ): Promise<EcsInventoryRow | null> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const list = await this.findInventoryByProject(projectId, client);
      return list.find((row) => row.id === ecsIdOrCode || row.code === ecsIdOrCode) ?? null;
    }
    return this.mockItems.find((row) => row.project_id === projectId && (row.id === ecsIdOrCode || row.code === ecsIdOrCode)) ?? null;
  }

  async findVersions(ecsId: string, client?: pg.PoolClient | null): Promise<EcsVersionRow[]> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const sql = `
        SELECT
          v.*,
          u.full_name AS check_in_by_name,
          u.code AS check_in_by_code,
          co.code AS change_order_code
        FROM traceflow.ecs_version v
        LEFT JOIN traceflow.app_user u ON u.id = v.check_in_by
        LEFT JOIN traceflow.change_order co ON co.id = v.change_order_id
        WHERE v.ecs_id = $1
        ORDER BY v.created_at DESC;
      `;
      const res = await this.run<EcsVersionRow>(sql, [ecsId], client);
      return res.rows;
    }
    return [];
  }

  async findPathHistory(ecsId: string, client?: pg.PoolClient | null): Promise<EcsPathHistoryRow[]> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const sql = `
        SELECT *
        FROM traceflow.config_item_path_history
        WHERE config_item_id = $1
        ORDER BY detected_at DESC;
      `;
      const res = await this.run<EcsPathHistoryRow>(sql, [ecsId], client);
      return res.rows;
    }
    return [];
  }

  async findRelatedRfcs(projectId: string, ecsId: string, client?: pg.PoolClient | null): Promise<EcsRelatedRfcRow[]> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const sql = `
        SELECT
          r.id,
          r.code,
          r.title,
          r.status,
          r.priority,
          r.classification,
          u.full_name AS requester_name,
          r.created_at
        FROM traceflow.change_request r
        LEFT JOIN traceflow.app_user u ON u.id = r.requested_by
        WHERE r.project_id = $1 AND r.target_ecs_id = $2
        ORDER BY r.created_at DESC;
      `;
      const res = await this.run<EcsRelatedRfcRow>(sql, [projectId, ecsId], client);
      return res.rows;
    }
    return [];
  }

  async createConfigItem(
    data: {
      id: string;
      projectId: string;
      code: string;
      name: string;
      description: string | null;
      itemType: string;
      currentLibrary: 'TRABAJO' | 'SOPORTE' | 'MAESTRA';
      currentVersion: string;
      filePath: string;
      sha256Checksum: string;
      authorId: string | null;
    },
    client?: pg.PoolClient | null,
  ): Promise<EcsInventoryRow> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const sql = `
        INSERT INTO traceflow.config_item (
          id, project_id, code, name, description, item_type, current_library,
          current_version, file_path, sha256_checksum, is_locked, author_id
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, false, $11)
        RETURNING *;
      `;
      const res = await this.run<EcsInventoryRow>(
        sql,
        [
          data.id,
          data.projectId,
          data.code,
          data.name,
          data.description,
          data.itemType,
          data.currentLibrary,
          data.currentVersion,
          data.filePath,
          data.sha256Checksum,
          data.authorId,
        ],
        client,
      );
      return res.rows[0];
    }

    const now = new Date().toISOString();
    const created: EcsInventoryRow = {
      id: data.id,
      project_id: data.projectId,
      code: data.code,
      name: data.name,
      description: data.description,
      item_type: data.itemType,
      current_library: data.currentLibrary,
      current_version: data.currentVersion,
      file_path: data.filePath,
      sha256_checksum: data.sha256Checksum,
      is_locked: false,
      author_id: data.authorId,
      created_at: now,
      updated_at: now,
    };
    this.mockItems.push(created);
    return created;
  }

  async updateConfigItemMetadata(
    ecsId: string,
    patch: {
      name?: string;
      description?: string | null;
      itemType?: string;
      filePath?: string;
      sha256Checksum?: string;
      authorId?: string | null;
    },
    client?: pg.PoolClient | null,
  ): Promise<EcsInventoryRow> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const sql = `
        UPDATE traceflow.config_item
        SET
          name = COALESCE($2, name),
          description = CASE WHEN $3::boolean THEN $4 ELSE description END,
          item_type = COALESCE($5, item_type),
          file_path = COALESCE($6, file_path),
          sha256_checksum = COALESCE($7, sha256_checksum),
          author_id = CASE WHEN $8::boolean THEN $9 ELSE author_id END,
          updated_at = NOW()
        WHERE id = $1
        RETURNING *;
      `;
      const hasDesc = patch.description !== undefined;
      const hasAuthor = patch.authorId !== undefined;
      const res = await this.run<EcsInventoryRow>(
        sql,
        [
          ecsId,
          patch.name ?? null,
          hasDesc,
          hasDesc ? patch.description : null,
          patch.itemType ?? null,
          patch.filePath ?? null,
          patch.sha256Checksum ?? null,
          hasAuthor,
          hasAuthor ? patch.authorId : null,
        ],
        client,
      );
      return res.rows[0];
    }

    const existing = this.mockItems.find((i) => i.id === ecsId)!;
    if (patch.name !== undefined) existing.name = patch.name;
    if (patch.description !== undefined) existing.description = patch.description;
    if (patch.itemType !== undefined) existing.item_type = patch.itemType;
    if (patch.filePath !== undefined) existing.file_path = patch.filePath;
    if (patch.sha256Checksum !== undefined) existing.sha256_checksum = patch.sha256Checksum;
    if (patch.authorId !== undefined) existing.author_id = patch.authorId;
    existing.updated_at = new Date().toISOString();
    return existing;
  }

  async insertPathHistory(
    data: {
      configItemId: string;
      projectId: string;
      oldPath: string;
      newPath: string;
      gitCommitSha: string;
    },
    client?: pg.PoolClient | null,
  ): Promise<void> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const sql = `
        INSERT INTO traceflow.config_item_path_history (
          config_item_id, project_id, old_path, new_path, change_type, git_commit_sha, status, applied_to_ecs, applied_at
        ) VALUES ($1, $2, $3, $4, 'MOVE', $5, 'APPLIED', true, NOW())
        ON CONFLICT (config_item_id, git_commit_sha, change_type) DO NOTHING;
      `;
      await this.run(
        sql,
        [data.configItemId, data.projectId, data.oldPath, data.newPath, data.gitCommitSha],
        client,
      );
    }
  }

  async findBaselinesByProject(projectId: string, client?: pg.PoolClient | null): Promise<BaselineRow[]> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const sql = `
        SELECT
          b.*,
          u.full_name AS frozen_by_name,
          u.code AS frozen_by_code,
          COALESCE(cnt.total, 0)::int AS item_count
        FROM traceflow.baseline b
        LEFT JOIN traceflow.app_user u ON u.id = b.frozen_by
        LEFT JOIN LATERAL (
          SELECT COUNT(*) AS total FROM traceflow.baseline_item bi WHERE bi.baseline_id = b.id
        ) cnt ON TRUE
        WHERE b.project_id = $1
        ORDER BY b.frozen_at DESC, b.code DESC;
      `;
      const res = await this.run<BaselineRow>(sql, [projectId], client);
      return res.rows;
    }
    return [];
  }

  async findBaselineByIdOrCodeInProject(
    projectId: string,
    baselineIdOrCode: string,
    client?: pg.PoolClient | null,
  ): Promise<BaselineRow | null> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const rows = await this.findBaselinesByProject(projectId, client);
      return rows.find((b) => b.id === baselineIdOrCode || b.code.toUpperCase() === baselineIdOrCode.toUpperCase()) ?? null;
    }
    return null;
  }

  async findBaselineItems(baselineId: string, client?: pg.PoolClient | null): Promise<BaselineItemDetailRow[]> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const sql = `
        SELECT
          bi.baseline_id,
          bi.ecs_version_id,
          bi.added_at,
          ci.id AS ecs_id,
          ci.code AS ecs_code,
          ci.name AS ecs_name,
          ci.item_type,
          ci.current_library,
          ci.file_path,
          ev.version_number,
          ev.sha256_checksum,
          ev.storage_status,
          ev.commit_message,
          ev.change_order_id,
          co.code AS change_order_code,
          rfc.id AS rfc_id,
          rfc.code AS rfc_code
        FROM traceflow.baseline_item bi
        JOIN traceflow.ecs_version ev ON ev.id = bi.ecs_version_id
        JOIN traceflow.config_item ci ON ci.id = ev.ecs_id
        LEFT JOIN traceflow.change_order co ON co.id = ev.change_order_id
        LEFT JOIN traceflow.change_request rfc ON rfc.id = co.rfc_id
        WHERE bi.baseline_id = $1
        ORDER BY ci.current_library DESC, ci.code ASC;
      `;
      const res = await this.run<BaselineItemDetailRow>(sql, [baselineId], client);
      return res.rows;
    }
    return [];
  }

  async findEligibleVersionsForBaseline(
    projectId: string,
    client?: pg.PoolClient | null,
  ): Promise<EligibleBaselineVersionRow[]> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const sql = `
        SELECT
          ev.id AS version_id,
          ci.id AS ecs_id,
          ci.code AS ecs_code,
          ci.name AS ecs_name,
          ci.item_type,
          ci.current_library,
          ci.file_path,
          ev.version_number,
          ev.sha256_checksum,
          ev.storage_status,
          ev.commit_message,
          ev.change_order_id,
          co.code AS change_order_code,
          ev.created_at
        FROM traceflow.ecs_version ev
        JOIN traceflow.config_item ci ON ci.id = ev.ecs_id
        LEFT JOIN traceflow.change_order co ON co.id = ev.change_order_id
        WHERE ci.project_id = $1
        ORDER BY ci.code ASC, ev.created_at DESC;
      `;
      const res = await this.run<EligibleBaselineVersionRow>(sql, [projectId], client);
      return res.rows;
    }
    return [];
  }

  async createBaselineWithItems(
    data: {
      id: string;
      projectId: string;
      code: string;
      name: string;
      versionLabel: string;
      frozenBy: string;
      ecsVersionIds: string[];
    },
    client?: pg.PoolClient | null,
  ): Promise<BaselineRow> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const insertBaselineSql = `
        INSERT INTO traceflow.baseline (
          id, project_id, code, name, version_label, status, frozen_by
        ) VALUES ($1, $2, $3, $4, $5, 'CONGELADA', $6)
        RETURNING *;
      `;
      const baselineRes = await this.run<BaselineRow>(
        insertBaselineSql,
        [data.id, data.projectId, data.code, data.name, data.versionLabel, data.frozenBy],
        client,
      );

      const insertItemSql = `
        INSERT INTO traceflow.baseline_item (baseline_id, ecs_version_id)
        VALUES ($1, $2);
      `;
      for (const versionId of data.ecsVersionIds) {
        await this.run(insertItemSql, [data.id, versionId], client);
      }

      return baselineRes.rows[0];
    }

    return {
      id: data.id,
      project_id: data.projectId,
      code: data.code,
      name: data.name,
      version_label: data.versionLabel,
      status: 'CONGELADA',
      frozen_by: data.frozenBy,
      frozen_at: new Date().toISOString(),
      item_count: data.ecsVersionIds.length,
    };
  }

  async markBaselineObsolete(baselineId: string, client?: pg.PoolClient | null): Promise<BaselineRow> {
    if (this.db.getDatabaseMode() === 'postgres') {
      const sql = `
        UPDATE traceflow.baseline
        SET status = 'OBSOLETA'
        WHERE id = $1
        RETURNING *;
      `;
      const res = await this.run<BaselineRow>(sql, [baselineId], client);
      return res.rows[0];
    }
    throw new Error('markBaselineObsolete solo disponible en modo PostgreSQL.');
  }

  async findProjectTraceabilityData(projectId: string) {
    if (this.db.getDatabaseMode() !== 'postgres') {
      return {
        rfcs: [],
        changeOrders: [],
        baselineLinks: [],
        githubEvents: [],
        audits: [],
      };
    }

    const [rfcsRes, ecnRes, bslRes, ghEvtRes, audRes] = await Promise.all([
      this.db.query(
        `
        SELECT
          r.id, r.code, r.title, r.status, r.priority, r.classification, r.target_ecs_id,
          ci.code AS target_ecs_code, ci.name AS target_ecs_name,
          u.full_name AS requester_name, r.created_at, r.updated_at
        FROM traceflow.change_request r
        JOIN traceflow.config_item ci ON ci.id = r.target_ecs_id
        LEFT JOIN traceflow.app_user u ON u.id = r.requested_by
        WHERE r.project_id = $1
        ORDER BY r.created_at DESC;
      `,
        [projectId],
      ),
      this.db.query(
        `
        SELECT
          co.id, co.code, co.rfc_id, co.ecs_id, co.status, co.issued_at, co.closed_at,
          rfc.code AS rfc_code, rfc.title AS rfc_title,
          ci.code AS ecs_code, ci.name AS ecs_name,
          dev.full_name AS developer_name,
          iss.full_name AS issued_by_name,
          qa.result AS qa_result, qa.certified_at AS qa_at,
          uat.result AS uat_result, uat.accepted_at AS uat_at,
          ev.id AS version_id, ev.version_number, ev.sha256_checksum AS version_checksum
        FROM traceflow.change_order co
        JOIN traceflow.change_request rfc ON rfc.id = co.rfc_id
        JOIN traceflow.config_item ci ON ci.id = co.ecs_id
        LEFT JOIN traceflow.app_user dev ON dev.id = co.assigned_developer_id
        LEFT JOIN traceflow.app_user iss ON iss.id = co.issued_by
        LEFT JOIN LATERAL (
          SELECT result, certified_at FROM traceflow.qa_certification WHERE change_order_id = co.id ORDER BY certified_at DESC LIMIT 1
        ) qa ON TRUE
        LEFT JOIN LATERAL (
          SELECT result, accepted_at FROM traceflow.uat_acceptance WHERE change_order_id = co.id ORDER BY accepted_at DESC LIMIT 1
        ) uat ON TRUE
        LEFT JOIN LATERAL (
          SELECT id, version_number, sha256_checksum FROM traceflow.ecs_version WHERE change_order_id = co.id ORDER BY created_at DESC LIMIT 1
        ) ev ON TRUE
        WHERE rfc.project_id = $1
        ORDER BY co.issued_at DESC;
      `,
        [projectId],
      ),
      this.db.query(
        `
        SELECT
          b.id AS baseline_id, b.code AS baseline_code, b.name AS baseline_name, b.version_label, b.status AS baseline_status, b.frozen_at,
          bi.ecs_version_id, ev.ecs_id, ev.version_number, ev.change_order_id
        FROM traceflow.baseline b
        JOIN traceflow.baseline_item bi ON bi.baseline_id = b.id
        JOIN traceflow.ecs_version ev ON ev.id = bi.ecs_version_id
        WHERE b.project_id = $1
        ORDER BY b.frozen_at DESC;
      `,
        [projectId],
      ),
      this.db.query(
        `
        SELECT
          id, delivery_id, event_type, processing_status, correlation_status,
          created_at AS received_at, processed_at,
          payload->>'after' AS after_sha,
          payload->>'before' AS before_sha,
          payload->>'ref' AS git_ref,
          payload->'head_commit'->>'message' AS head_commit_message
        FROM traceflow.github_event
        WHERE project_id = $1
        ORDER BY created_at DESC
        LIMIT 25;
      `,
        [projectId],
      ),
      this.db.query(
        `
        SELECT
          id, sequence_number, event_code, timestamp, actor_role, operation,
          entity_name, entity_id, result_status, curr_log_hash, payload_diff
        FROM traceflow.audit_log
        WHERE project_id = $1
          AND entity_name IN ('config_item', 'baseline', 'change_request', 'change_order')
        ORDER BY sequence_number DESC
        LIMIT 40;
      `,
        [projectId],
      ),
    ]);

    return {
      rfcs: rfcsRes.rows,
      changeOrders: ecnRes.rows,
      baselineLinks: bslRes.rows,
      githubEvents: ghEvtRes.rows,
      audits: audRes.rows,
    };
  }
}
