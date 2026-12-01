/**
 * ============================================================================
 * TRACEFLOW SCM — MIMCP: REPOSITORIO DE PERSISTENCIA
 * Archivo: backend/src/modules/projects/mimcp/persistence/methodology-persistence.repository.ts
 *
 * Repositorio relacional para almacenamiento versionado, inmutable e idempotente
 * de plantillas metodológicas y snapshots del plan de proyecto en PostgreSQL.
 * ============================================================================
 */
import { Inject, Injectable, BadRequestException, ConflictException, NotFoundException, Logger } from '@nestjs/common';
import * as crypto from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type pg from 'pg';
import { DatabaseService } from '../../../../database/database.service.js';
import type { MethodologyTemplateContract } from '../contracts/methodology-template.contract.js';
import type { GeneratedProjectPlan } from '../contracts/plan-generation.contract.js';
import type {
  MethodologyTemplateEntity,
  ProjectMethodologySnapshotEntity,
  SaveProjectPlanSnapshotParams,
} from './methodology-persistence.types.js';

function matchesSnapshotContent(snapshot: ProjectMethodologySnapshotEntity, plan: GeneratedProjectPlan): boolean {
  const { parameters, summary, phases, cycles, milestones, deliverables, suggestedEcs, roles, wbs, scmGovernance } = plan;
  // JSONB conserva el contenido de snapshots históricos, incluidas las omisiones de campos opcionales.
  const content = JSON.parse(JSON.stringify({ parameters, summary, phases, cycles: cycles ?? null, milestones, deliverables, suggestedEcs, roles, wbs, scmGovernance }));
  return isDeepStrictEqual(content, {
    parameters: snapshot.parameters, summary: snapshot.planSummary, phases: snapshot.phasesSnapshot,
    cycles: snapshot.cyclesSnapshot ?? null, milestones: snapshot.milestonesSnapshot,
    deliverables: snapshot.deliverablesSnapshot, suggestedEcs: snapshot.suggestedEcsSnapshot,
    roles: snapshot.rolesSnapshot, wbs: snapshot.wbsSnapshot, scmGovernance: snapshot.scmGovernanceSnapshot,
  });
}

@Injectable()
export class MethodologyPersistenceRepository {
  private readonly logger = new Logger(MethodologyPersistenceRepository.name);

  constructor(@Inject(DatabaseService) private readonly databaseService: DatabaseService) {}

  /**
   * Calcula el hash criptográfico SHA-256 canónico del contenido de una plantilla declarativa.
   */
  public computeTemplateContentHash(tpl: MethodologyTemplateContract): string {
    const canonical = JSON.stringify({
      id: tpl.id,
      code: tpl.code,
      name: tpl.name,
      version: tpl.version,
      category: tpl.category,
      planningModel: tpl.planningModel,
      description: tpl.description,
      recommendedFor: tpl.recommendedFor,
      historicalMapping: tpl.historicalMapping,
      defaultParameters: tpl.defaultParameters,
      roles: tpl.roles,
      phases: tpl.phases,
      suggestedDirectoryStructure: tpl.suggestedDirectoryStructure,
      suggestedEcs: tpl.suggestedEcs,
      baselineRules: tpl.baselineRules,
    });
    return crypto.createHash('sha256').update(canonical).digest('hex');
  }

  /**
   * Siembra e inserta las plantillas del catálogo en traceflow.methodology_template.
   * - Es idempotente si la plantilla ya existe con idéntico content_hash.
   * - Rechaza categóricamente cualquier intento de mutar una versión existente con content_hash divergente.
   */
  public async seedTemplates(
    templates: MethodologyTemplateContract[],
    client?: pg.PoolClient,
  ): Promise<{ inserted: number; skipped: number }> {
    let inserted = 0;
    let skipped = 0;

    for (const tpl of templates) {
      const contentHash = this.computeTemplateContentHash(tpl);

      const checkSql = `
        SELECT id, code, version, content_hash
        FROM traceflow.methodology_template
        WHERE code = $1 AND version = $2
      `;
      const checkRes = client
        ? await client.query(checkSql, [tpl.code, tpl.version])
        : await this.databaseService.query(checkSql, [tpl.code, tpl.version]);

      if (checkRes.rows.length > 0) {
        const existing = checkRes.rows[0];
        if (existing.content_hash !== contentHash) {
          throw new BadRequestException(
            `[MIMCP_DIVERGENCE_ERROR] La plantilla '${tpl.code}' versión '${tpl.version}' ya está persistida en PostgreSQL con un content_hash diferente (${existing.content_hash} !== ${contentHash}). No se permite modificar el contenido de versiones históricas inmutables.`,
          );
        }
        skipped++;
        continue;
      }

      const insertSql = `
        INSERT INTO traceflow.methodology_template (
          id, code, name, version, category, planning_model, description,
          recommended_for, historical_mapping, default_parameters,
          roles_spec, phases_spec, suggested_directory_structure,
          suggested_ecs, baseline_rules, content_hash, is_active
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7,
          $8, $9, $10,
          $11, $12, $13,
          $14, $15, $16, TRUE
        )
      `;

      const values = [
        tpl.id,
        tpl.code,
        tpl.name,
        tpl.version,
        tpl.category,
        tpl.planningModel,
        tpl.description,
        JSON.stringify(tpl.recommendedFor),
        tpl.historicalMapping,
        JSON.stringify(tpl.defaultParameters),
        JSON.stringify(tpl.roles),
        JSON.stringify(tpl.phases),
        JSON.stringify(tpl.suggestedDirectoryStructure),
        JSON.stringify(tpl.suggestedEcs),
        JSON.stringify(tpl.baselineRules),
        contentHash,
      ];

      if (client) {
        await client.query(insertSql, values);
      } else {
        await this.databaseService.query(insertSql, values);
      }
      inserted++;
    }

    this.logger.log(`[MIMCP_PERSISTENCE] Sembrado de plantillas completado: ${inserted} nuevas, ${skipped} preservadas.`);
    return { inserted, skipped };
  }

  public async findTemplateById(
    id: string,
    client?: pg.PoolClient,
  ): Promise<MethodologyTemplateEntity | null> {
    const sql = `SELECT * FROM traceflow.methodology_template WHERE id = $1`;
    const res = client
      ? await client.query(sql, [id])
      : await this.databaseService.query(sql, [id]);

    if (res.rows.length === 0) return null;
    return this.mapTemplateRow(res.rows[0]);
  }

  public async findTemplateByCodeAndVersion(
    code: string,
    version = '1.0.0',
    client?: pg.PoolClient,
  ): Promise<MethodologyTemplateEntity | null> {
    const sql = `SELECT * FROM traceflow.methodology_template WHERE code = $1 AND version = $2`;
    const res = client
      ? await client.query(sql, [code, version])
      : await this.databaseService.query(sql, [code, version]);

    if (res.rows.length === 0) return null;
    return this.mapTemplateRow(res.rows[0]);
  }

  public async listTemplates(
    activeOnly = true,
    client?: pg.PoolClient,
  ): Promise<MethodologyTemplateEntity[]> {
    const sql = activeOnly
      ? `SELECT * FROM traceflow.methodology_template WHERE is_active = TRUE ORDER BY code ASC, version DESC`
      : `SELECT * FROM traceflow.methodology_template ORDER BY code ASC, version DESC`;

    const res = client ? await client.query(sql) : await this.databaseService.query(sql);
    return res.rows.map((r: any) => this.mapTemplateRow(r));
  }

  /**
   * Guarda de forma atómica y serializada un snapshot metodológico de proyecto.
   * - Adquiere bloqueo FOR UPDATE a nivel de proyecto para prevenir carreras concurrentes.
   * - Desactiva de forma controlada el snapshot previo (`is_current = FALSE`).
   * - Asigna secuencialmente el siguiente `snapshot_version`.
   * - Emite el evento de auditoría criptográfica `MIMCP_SNAPSHOT_CREATED`.
   */
  public async saveProjectPlanSnapshot(
    params: SaveProjectPlanSnapshotParams,
  ): Promise<ProjectMethodologySnapshotEntity> {
    return this.databaseService.transaction(async (client) => {
      if (!client) {
        throw new Error('Conexión PostgreSQL no disponible para transacción de snapshot.');
      }
      return (await this.saveProjectPlanSnapshotInTransaction(params, client)).snapshot;
    });
  }

  public async saveProjectPlanSnapshotInTransaction(
    params: SaveProjectPlanSnapshotParams,
    client: pg.PoolClient,
  ): Promise<{ snapshot: ProjectMethodologySnapshotEntity; wasIdempotent: boolean }> {
    // 1. Bloqueo pesimista a nivel de proyecto para serializar snapshots concurrentes
    const prjCheck = await client.query(
      `SELECT id, code, name FROM traceflow.project WHERE id = $1 FOR UPDATE`,
      [params.projectId],
    );
    if (prjCheck.rows.length === 0) {
      throw new NotFoundException(`Proyecto con ID '${params.projectId}' no existe.`);
    }

    await this.assertActiveTemplate(params.plan.metadata.templateId, client);
    const current = await this.getCurrentSnapshot(params.projectId, client);
    if (
      current?.templateId === params.plan.metadata.templateId &&
      (current.deterministicHash === params.plan.metadata.deterministicHash || matchesSnapshotContent(current, params.plan))
    ) {
      return { snapshot: current, wasIdempotent: true };
    }
    if (params.baseSnapshotVersion !== undefined && params.baseSnapshotVersion !== (current?.snapshotVersion ?? null)) {
      throw new ConflictException('La versión vigente cambió. Revisa el snapshot y genera de nuevo la vista previa.');
    }

    // 3. Determinar siguiente versión de snapshot
    const verRes = await client.query(
      `SELECT COALESCE(MAX(snapshot_version), 0) + 1 AS next_ver
       FROM traceflow.project_methodology_snapshot
       WHERE project_id = $1`,
      [params.projectId],
    );
    const nextVersion = parseInt(verRes.rows[0].next_ver, 10);

    // 4. Retirar vigencia al snapshot activo anterior (permitido por trigger de inmutabilidad)
    await client.query(
      `UPDATE traceflow.project_methodology_snapshot
       SET is_current = FALSE
       WHERE project_id = $1 AND is_current = TRUE`,
      [params.projectId],
    );

    // 5. Insertar nuevo snapshot inmutable
    const insertSql = `
      INSERT INTO traceflow.project_methodology_snapshot (
        project_id,
        template_id,
        snapshot_version,
        project_code,
        methodology_code,
        planning_model,
        parameters,
        plan_summary,
        phases_snapshot,
        cycles_snapshot,
        milestones_snapshot,
        deliverables_snapshot,
        suggested_ecs_snapshot,
        roles_snapshot,
        wbs_snapshot,
        scm_governance_snapshot,
        deterministic_hash,
        created_by,
        is_current
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, TRUE
      ) RETURNING *;
    `;

    const insertRes = await client.query(insertSql, [
      params.projectId,
      params.plan.metadata.templateId,
      nextVersion,
      params.plan.metadata.projectCode,
      params.plan.metadata.templateCode,
      params.plan.metadata.planningModel,
      JSON.stringify(params.plan.parameters),
      JSON.stringify(params.plan.summary),
      JSON.stringify(params.plan.phases),
      params.plan.cycles ? JSON.stringify(params.plan.cycles) : null,
      JSON.stringify(params.plan.milestones),
      JSON.stringify(params.plan.deliverables),
      JSON.stringify(params.plan.suggestedEcs),
      JSON.stringify(params.plan.roles),
      JSON.stringify(params.plan.wbs),
      JSON.stringify(params.plan.scmGovernance),
      params.plan.metadata.deterministicHash,
      params.actorUserId || null,
    ]);

    const snapshotRow = insertRes.rows[0];

    // 6. Vincular o insertar referencia en traceflow.project_methodology
    await client.query(
      `INSERT INTO traceflow.project_methodology (
         project_id,
         methodology_type,
         active_template_id,
         current_snapshot_id,
         configuration_params,
         updated_at
       ) VALUES (
         $1, $2, $3, $4, $5, NOW()
       )
       ON CONFLICT (project_id) DO UPDATE SET
         active_template_id = EXCLUDED.active_template_id,
         current_snapshot_id = EXCLUDED.current_snapshot_id,
         methodology_type = EXCLUDED.methodology_type,
         configuration_params = EXCLUDED.configuration_params,
         updated_at = NOW();`,
      [
        params.projectId,
        params.plan.metadata.historicalMapping,
        params.plan.metadata.templateId,
        snapshotRow.id,
        JSON.stringify(params.plan.parameters),
      ],
    );

    // 7. Registro de auditoría append-only
    const actorId = params.actorUserId || null;
    const actorRole = params.actorRole || 'PU-09';
    const auditDiff = {
      templateId: params.plan.metadata.templateId,
      snapshotVersion: nextVersion,
      deterministicHash: params.plan.metadata.deterministicHash,
      totalPhases: params.plan.summary.totalPhases,
      totalDeliverables: params.plan.summary.totalDeliverables,
    };

    await client.query(
      `SELECT traceflow.append_audit_log(
        'MIMCP_SNAPSHOT_CREATED',
        $1,
        $2,
        'CREATE_METHODOLOGY_SNAPSHOT',
        'project_methodology_snapshot',
        $3,
        $4,
        NULL,
        'SUCCESS',
        $5::jsonb,
        $6,
        $7
      )`,
      [
        actorId,
        actorRole,
        snapshotRow.id,
        params.projectId,
        JSON.stringify(auditDiff),
        params.ipAddress || '127.0.0.1',
        params.userAgent || 'TraceFlow-MIMCP/1.0',
      ],
    );

    return { snapshot: this.mapSnapshotRow(snapshotRow), wasIdempotent: false };
  }

  public async getCurrentSnapshot(
    projectId: string,
    client?: pg.PoolClient,
  ): Promise<ProjectMethodologySnapshotEntity | null> {
    const sql = `
      SELECT * FROM traceflow.project_methodology_snapshot
      WHERE project_id = $1 AND is_current = TRUE
    `;
    const res = client
      ? await client.query(sql, [projectId])
      : await this.databaseService.query(sql, [projectId]);

    if (res.rows.length === 0) return null;
    return this.mapSnapshotRow(res.rows[0]);
  }

  public async assertActiveTemplate(templateId: string, client?: pg.PoolClient): Promise<void> {
    const sql = 'SELECT is_active FROM traceflow.methodology_template WHERE id = $1' +
      (client ? ' FOR SHARE' : '');
    const { rows: [template] } = client
      ? await client.query(sql, [templateId])
      : await this.databaseService.query(sql, [templateId]);
    if (!template) throw new BadRequestException('La plantilla metodológica no está registrada en PostgreSQL.');
    if (!template.is_active) throw new BadRequestException('La plantilla metodológica está inactiva.');
  }

  public async getSnapshotHistory(
    projectId: string,
    client?: pg.PoolClient,
  ): Promise<ProjectMethodologySnapshotEntity[]> {
    const sql = `
      SELECT * FROM traceflow.project_methodology_snapshot
      WHERE project_id = $1
      ORDER BY snapshot_version DESC
    `;
    const res = client
      ? await client.query(sql, [projectId])
      : await this.databaseService.query(sql, [projectId]);

    return res.rows.map((r: any) => this.mapSnapshotRow(r));
  }

  public async getSnapshotByVersion(
    projectId: string,
    version: number,
    client?: pg.PoolClient,
  ): Promise<ProjectMethodologySnapshotEntity | null> {
    const sql = `
      SELECT * FROM traceflow.project_methodology_snapshot
      WHERE project_id = $1 AND snapshot_version = $2
    `;
    const res = client
      ? await client.query(sql, [projectId, version])
      : await this.databaseService.query(sql, [projectId, version]);

    if (res.rows.length === 0) return null;
    return this.mapSnapshotRow(res.rows[0]);
  }

  // ==========================================================================
  // MAPEO DE FILAS A ENTIDADES FUERTEMENTE TIPADAS
  // ==========================================================================

  private mapTemplateRow(row: any): MethodologyTemplateEntity {
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      version: row.version,
      category: row.category,
      planningModel: row.planning_model,
      description: row.description,
      recommendedFor: typeof row.recommended_for === 'string' ? JSON.parse(row.recommended_for) : row.recommended_for,
      historicalMapping: row.historical_mapping,
      defaultParameters: typeof row.default_parameters === 'string' ? JSON.parse(row.default_parameters) : row.default_parameters,
      rolesSpec: typeof row.roles_spec === 'string' ? JSON.parse(row.roles_spec) : row.roles_spec,
      phasesSpec: typeof row.phases_spec === 'string' ? JSON.parse(row.phases_spec) : row.phases_spec,
      suggestedDirectoryStructure: typeof row.suggested_directory_structure === 'string' ? JSON.parse(row.suggested_directory_structure) : row.suggested_directory_structure,
      suggestedEcs: typeof row.suggested_ecs === 'string' ? JSON.parse(row.suggested_ecs) : row.suggested_ecs,
      baselineRules: typeof row.baseline_rules === 'string' ? JSON.parse(row.baseline_rules) : row.baseline_rules,
      contentHash: row.content_hash,
      isActive: row.is_active,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private mapSnapshotRow(row: any): ProjectMethodologySnapshotEntity {
    return {
      id: row.id,
      projectId: row.project_id,
      templateId: row.template_id,
      snapshotVersion: row.snapshot_version,
      projectCode: row.project_code,
      methodologyCode: row.methodology_code,
      planningModel: row.planning_model,
      parameters: typeof row.parameters === 'string' ? JSON.parse(row.parameters) : row.parameters,
      planSummary: typeof row.plan_summary === 'string' ? JSON.parse(row.plan_summary) : row.plan_summary,
      phasesSnapshot: typeof row.phases_snapshot === 'string' ? JSON.parse(row.phases_snapshot) : row.phases_snapshot,
      cyclesSnapshot: row.cycles_snapshot ? (typeof row.cycles_snapshot === 'string' ? JSON.parse(row.cycles_snapshot) : row.cycles_snapshot) : null,
      milestonesSnapshot: typeof row.milestones_snapshot === 'string' ? JSON.parse(row.milestones_snapshot) : row.milestones_snapshot,
      deliverablesSnapshot: typeof row.deliverables_snapshot === 'string' ? JSON.parse(row.deliverables_snapshot) : row.deliverables_snapshot,
      suggestedEcsSnapshot: typeof row.suggested_ecs_snapshot === 'string' ? JSON.parse(row.suggested_ecs_snapshot) : row.suggested_ecs_snapshot,
      rolesSnapshot: typeof row.roles_snapshot === 'string' ? JSON.parse(row.roles_snapshot) : row.roles_snapshot,
      wbsSnapshot: typeof row.wbs_snapshot === 'string' ? JSON.parse(row.wbs_snapshot) : row.wbs_snapshot,
      scmGovernanceSnapshot: typeof row.scm_governance_snapshot === 'string' ? JSON.parse(row.scm_governance_snapshot) : row.scm_governance_snapshot,
      deterministicHash: row.deterministic_hash,
      createdBy: row.created_by,
      createdAt: row.created_at,
      isCurrent: row.is_current,
    };
  }
}
