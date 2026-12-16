import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  PreconditionFailedException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type pg from 'pg';
import type { AuthenticatedUser } from '../../common/types/index.js';
import { DatabaseService } from '../../database/database.service.js';
import { AuditService } from '../audit/audit.service.js';
import { GitHubRepository } from '../github/github.repository.js';
import type { GitHubCommitHistoryItem, IGitHubApiClient } from '../github/github-api.client.js';
import { OrganizationsRepository } from '../organizations/organizations.repository.js';
import { ProjectsRepository, type ProjectEntity } from '../projects/projects.repository.js';
import { RfcsRepository } from '../rfcs/rfcs.repository.js';
import { RfcsService } from '../rfcs/rfcs.service.js';
import { EcnsRepository, type ChangeOrderRow } from './ecns.repository.js';
import type {
  CheckInEcnDto,
  CheckOutEcnDto,
  IssueEcnDto,
  RollbackEcnDto,
  SubmitImplementationDto,
  SubmitQaDto,
  SubmitUatDto,
} from './dtos/ecn-workflow.dto.js';

function compareSemVer(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

@Injectable()
export class EcnsService {
  constructor(
    @Inject(EcnsRepository) private readonly ecnsRepo: EcnsRepository,
    @Inject(RfcsRepository) private readonly rfcsRepo: RfcsRepository,
    @Inject(RfcsService) private readonly rfcsService: RfcsService,
    @Inject(ProjectsRepository) private readonly projectsRepo: ProjectsRepository,
    @Inject(AuditService) private readonly auditService: AuditService,
    @Optional() @Inject(DatabaseService) private readonly db?: DatabaseService,
    @Optional() @Inject(OrganizationsRepository) private readonly orgRepo?: OrganizationsRepository,
    @Optional() @Inject(GitHubRepository) private readonly githubRepo?: GitHubRepository,
    @Optional() @Inject('IGitHubApiClient') private readonly githubClient?: IGitHubApiClient,
  ) {}

  private isPostgresMode(): boolean {
    return (process.env.DATABASE_MODE || 'memory').toLowerCase() === 'postgres';
  }

  private async runTx<T>(fn: (client: pg.PoolClient | null) => Promise<T>): Promise<T> {
    const canTransact =
      this.db &&
      this.isPostgresMode() &&
      (typeof (this.db as any).isDatabaseConnected !== 'function' || (this.db as any).isDatabaseConnected());
    if (canTransact && this.db) {
      return this.db.transaction(fn);
    }
    return fn(null);
  }

  private async assertProjectAccess(project: ProjectEntity, user: AuthenticatedUser): Promise<void> {
    if (user.activeRoleId === 'PU-08') {
      throw new ForbiddenException('Violación SoD: El Administrador del Sistema (PU-08) no opera sobre órdenes de cambio.');
    }
    const assigned =
      user.assignedProjectIds.includes(project.id) ||
      user.assignedProjectIds.includes(project.code) ||
      (await this.projectsRepo.findUserProjectAssignments(user.id)).includes(project.id);
    if (!assigned) {
      throw new ForbiddenException(`Acceso denegado: el proyecto '${project.code}' no está asignado a su cuenta.`);
    }
    if (this.isPostgresMode()) {
      if (!this.orgRepo) {
        throw new ServiceUnavailableException('Dependencia organizacional no disponible en PostgreSQL.');
      }
      const member = project.organization_id
        ? await this.orgRepo.findMember(project.organization_id, user.id)
        : null;
      if (!member || member.status !== 'ACTIVE') {
        throw new ForbiddenException(`Aislamiento DA-06: sin membresía activa en la organización de '${project.code}'.`);
      }
    }
  }

  private async resolveEcnWriteContext(idOrCode: string, user: AuthenticatedUser): Promise<{ ecn: ChangeOrderRow; project: ProjectEntity }> {
    const ecn = await this.ecnsRepo.findByIdOrCode(idOrCode);
    if (!ecn) {
      throw new NotFoundException(`La orden de cambio '${idOrCode}' no existe.`);
    }
    const project = await this.projectsRepo.findByIdOrCode(ecn.project_id);
    if (!project) {
      throw new NotFoundException(`El proyecto asociado a la orden '${ecn.code}' no existe.`);
    }
    await this.assertProjectAccess(project, user);
    await this.rfcsService.verifyProjectDa04Active(project, this.isPostgresMode());
    return { ecn, project };
  }

  private buildGitHubEvidenceSummary(
    ecn: ChangeOrderRow,
    events: Array<{
      id: string;
      delivery_id: string;
      event_type: string;
      action: string | null;
      processing_status: string;
      correlation_status: string;
      payload: Record<string, any>;
      created_at: string;
      processed_at: string | null;
    }>,
    remoteCommits: GitHubCommitHistoryItem[],
    remoteStatus: 'AVAILABLE' | 'DEGRADED' | 'UNLINKED',
    remoteWarning: string | null,
  ) {
    const mapped = events.map((ev) => {
      const p = ev.payload || {};
      const afterSha = typeof p.after === 'string' ? p.after : p.pull_request?.head?.sha || null;
      const beforeSha = typeof p.before === 'string' ? p.before : null;
      const gitRef = typeof p.ref === 'string' ? p.ref : p.pull_request?.head?.ref ? `refs/heads/${p.pull_request.head.ref}` : null;
      const commitMsg = p.head_commit?.message || p.pull_request?.title || (Array.isArray(p.commits) ? p.commits[0]?.message : '') || '';
      const commitUrl =
        p.head_commit?.url ||
        p.pull_request?.html_url ||
        (ecn.ecs_repo_full_name && afterSha ? `https://github.com/${ecn.ecs_repo_full_name}/commit/${afterSha}` : null);
      const prNumber = p.pull_request?.number ?? null;
      const prUrl = p.pull_request?.html_url ?? null;
      const prMerged = Boolean(p.pull_request?.merged);
      const rawText = `${commitMsg} ${JSON.stringify(p.commits || '')}`.toUpperCase();
      const mentionsWorkflow =
        rawText.includes(ecn.code.toUpperCase()) ||
        rawText.includes(ecn.rfc_code.toUpperCase()) ||
        (ecn.ecs_target_branch && gitRef === `refs/heads/${ecn.ecs_target_branch}`);
      return {
        id: ev.id,
        delivery_id: ev.delivery_id,
        event_type: ev.event_type,
        action: ev.action,
        processing_status: ev.processing_status,
        correlation_status: ev.correlation_status,
        after_sha: afterSha,
        before_sha: beforeSha,
        git_ref: gitRef,
        branch: gitRef ? gitRef.replace(/^refs\/heads\//, '') : null,
        commit_message: commitMsg || null,
        commit_url: commitUrl,
        pr_number: prNumber,
        pr_url: prUrl,
        pr_merged: prMerged,
        matches_ecn_or_rfc: mentionsWorkflow,
        created_at: ev.created_at,
        processed_at: ev.processed_at,
      };
    });

    const authorizedEvents = mapped.filter((e) => e.correlation_status === 'AUTORIZADO' && e.matches_ecn_or_rfc);
    const outOfBandEvents = mapped.filter((e) => e.correlation_status === 'OUT_OF_BAND' || e.correlation_status === 'RECHAZADO');
    const pendingEvents = mapped.filter((e) => e.correlation_status === 'PENDIENTE_DE_CORRELACION');

    return {
      repositoryFullName: ecn.ecs_repo_full_name,
      targetBranch: ecn.ecs_target_branch,
      remoteStatus,
      remoteWarning,
      remoteCommits: remoteCommits.slice(0, 10),
      authorizedEvents,
      outOfBandEvents,
      pendingEvents,
      allProjectEventsCount: mapped.length,
      policyInvariant: {
        remoteCommitsAutoAuthorizeVersions: false,
        note: 'Los commits o PRs en GitHub nunca promueven ni autorizan versiones ECS automáticamente; requieren Check-In formal PU-05 tras QA+UAT.',
      },
    };
  }

  async listEcns(user: AuthenticatedUser, projectId?: string) {
    if (user.activeRoleId === 'PU-08') {
      throw new ForbiddenException('Violación SoD: El Administrador del Sistema (PU-08) no accede a órdenes ECN.');
    }
    if (projectId) {
      const project = await this.projectsRepo.findByIdOrCode(projectId);
      if (!project) throw new NotFoundException(`Proyecto '${projectId}' no encontrado.`);
      await this.assertProjectAccess(project, user);
      return this.ecnsRepo.findAll(project.id);
    }

    const dynamicIds = await this.projectsRepo.findUserProjectAssignments(user.id);
    const allowedIds = Array.from(new Set([...user.assignedProjectIds, ...dynamicIds])).filter((id) =>
      /^[0-9a-f-]{36}$/i.test(id),
    );
    const rows = await this.ecnsRepo.findAll(undefined, allowedIds);
    if (this.isPostgresMode() && this.orgRepo) {
      const accessible: ChangeOrderRow[] = [];
      for (const row of rows) {
        const proj = await this.projectsRepo.findByIdOrCode(row.project_id);
        const mem = proj?.organization_id ? await this.orgRepo.findMember(proj.organization_id, user.id) : null;
        if (mem?.status === 'ACTIVE') {
          accessible.push(row);
        }
      }
      return accessible;
    }
    return rows;
  }

  async listEligibleDevelopers(projectId: string, user: AuthenticatedUser) {
    const project = await this.projectsRepo.findByIdOrCode(projectId);
    if (!project) throw new NotFoundException(`Proyecto '${projectId}' no encontrado.`);
    await this.assertProjectAccess(project, user);
    return this.ecnsRepo.findProjectDevelopers(project.id);
  }

  private async fetchGitHubEvidenceForEcn(ecn: ChangeOrderRow, project: ProjectEntity) {
    const events = await this.ecnsRepo.findGitHubEventsForProject(project.id);
    let remoteStatus: 'AVAILABLE' | 'DEGRADED' | 'UNLINKED' = 'UNLINKED';
    let remoteWarning: string | null = null;
    let remoteCommits: GitHubCommitHistoryItem[] = [];

    const integration = this.githubRepo ? await this.githubRepo.findByProjectId(project.id) : null;
    if (integration && integration.validation_status === 'VALIDATED' && ecn.ecs_repo_full_name && this.githubClient?.listCommits) {
      const [owner, repo] = ecn.ecs_repo_full_name.split('/');
      if (owner && repo) {
        try {
          remoteCommits = await this.githubClient.listCommits(
            owner,
            repo,
            ecn.ecs_target_branch || integration.default_branch || 'master',
            Number(integration.installation_id),
            ecn.ecs_file_path || undefined,
            10,
          );
          remoteStatus = 'AVAILABLE';
        } catch (err: any) {
          remoteStatus = 'DEGRADED';
          remoteWarning = err?.message || 'Lectura remota de commits GitHub temporalmente degradada.';
        }
      }
    } else if (integration) {
      remoteWarning = `Integración GitHub en estado '${integration.validation_status}' sin enlace vivo del ECS.`;
    }

    return this.buildGitHubEvidenceSummary(ecn, events, remoteCommits, remoteStatus, remoteWarning);
  }

  async getEcnById(idOrCode: string, user: AuthenticatedUser) {
    const ecn = await this.ecnsRepo.findByIdOrCode(idOrCode);
    if (!ecn) throw new NotFoundException(`Orden de cambio '${idOrCode}' no encontrada.`);
    const project = await this.projectsRepo.findByIdOrCode(ecn.project_id);
    if (!project) throw new NotFoundException(`Proyecto de la orden '${ecn.code}' no encontrado.`);
    await this.assertProjectAccess(project, user);

    const [locks, qaCertifications, uatAcceptances, ecsVersions, baselines, history, githubEvidence] = await Promise.all([
      this.ecnsRepo.findLocksByEcn(ecn.id),
      this.ecnsRepo.findQaCertifications(ecn.id),
      this.ecnsRepo.findUatAcceptances(ecn.id),
      this.ecnsRepo.findEcsVersionsByEcs(ecn.ecs_id),
      this.ecnsRepo.findBaselinesForEcsOrProject(project.id, ecn.ecs_id),
      this.ecnsRepo.findAuditHistory(ecn.rfc_id, ecn.id),
      this.fetchGitHubEvidenceForEcn(ecn, project),
    ]);

    return {
      ...ecn,
      locks,
      qa_certifications: qaCertifications,
      uat_acceptances: uatAcceptances,
      ecs_versions: ecsVersions,
      baselines,
      github_evidence: githubEvidence,
      history,
    };
  }

  async getGitHubEvidence(idOrCode: string, user: AuthenticatedUser) {
    const ecn = await this.ecnsRepo.findByIdOrCode(idOrCode);
    if (!ecn) throw new NotFoundException(`Orden de cambio '${idOrCode}' no encontrada.`);
    const project = await this.projectsRepo.findByIdOrCode(ecn.project_id);
    if (!project) throw new NotFoundException(`Proyecto de '${ecn.code}' no encontrado.`);
    await this.assertProjectAccess(project, user);
    return this.fetchGitHubEvidenceForEcn(ecn, project);
  }

  async issueEcn(dto: IssueEcnDto, user: AuthenticatedUser, ip: string, userAgent: string) {
    if (!['PU-02', 'PU-04'].includes(user.activeRoleId)) {
      throw new ForbiddenException('Solo el Gestor SCM (PU-02) o Comité CCB (PU-04) pueden emitir órdenes ECN (CU-08).');
    }

    const rfc = await this.rfcsRepo.findByIdOrCode(dto.rfcId);
    if (!rfc) throw new NotFoundException(`Solicitud RFC '${dto.rfcId}' no encontrada.`);

    const project = await this.projectsRepo.findByIdOrCode(rfc.project_id);
    if (!project) throw new NotFoundException(`Proyecto '${rfc.project_id}' no encontrado.`);
    await this.assertProjectAccess(project, user);
    await this.rfcsService.verifyProjectDa04Active(project, this.isPostgresMode());

    if (rfc.status !== 'AUTORIZADA') {
      throw new ConflictException(`La RFC '${rfc.code}' debe estar en estado 'AUTORIZADA' para emitir una ECN (estado actual: ${rfc.status}).`);
    }

    if (dto.assignedDeveloperId === rfc.requested_by) {
      throw new ForbiddenException('Violación SoD-01: El solicitante original no puede ser asignado como desarrollador ejecutor de su propia RFC.');
    }

    const isDevValid = await this.ecnsRepo.isUserDeveloperInProject(dto.assignedDeveloperId, project.id);
    if (!isDevValid) {
      throw new BadRequestException('El desarrollador asignado debe estar activo, pertenecer al proyecto y contar con perfil PU-06.');
    }

    const createdId = await this.runTx(async (client) => {
      if (!client) throw new ServiceUnavailableException('Transacción PostgreSQL requerida para emisión ECN.');

      const lockedRfc = await client.query<{ id: string; status: string }>(
        'SELECT id, status FROM traceflow.change_request WHERE id = $1 FOR UPDATE',
        [rfc.id],
      );
      if (lockedRfc.rows[0]?.status !== 'AUTORIZADA') {
        throw new ConflictException(`La RFC '${rfc.code}' ya no está disponible para emisión ECN (estado: ${lockedRfc.rows[0]?.status}).`);
      }

      const existing = await client.query<{ code: string }>('SELECT code FROM traceflow.change_order WHERE rfc_id = $1', [rfc.id]);
      if (existing.rows.length > 0) {
        throw new ConflictException(`La RFC '${rfc.code}' ya tiene emitida la orden '${existing.rows[0].code}'.`);
      }

      const code = await this.ecnsRepo.getNextCode(client);
      const inserted = await this.ecnsRepo.insertChangeOrder(
        {
          code,
          rfcId: rfc.id,
          ecsId: rfc.target_ecs_id,
          issuedBy: user.id,
          assignedDeveloperId: dto.assignedDeveloperId,
        },
        client,
      );

      await this.ecnsRepo.updateChangeRequestState(rfc.id, { status: 'ORDEN_EMITIDA' }, client);

      await this.auditService.logEvent(
        {
          eventCode: 'EVT-ECN-ISSUED',
          actorUserId: user.id,
          actorRole: user.activeRoleId,
          operation: 'CU08_ISSUE_ECN',
          entityName: 'change_order',
          entityId: inserted.id,
          projectId: project.id,
          ipAddress: ip,
          userAgent,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            ecnCode: code,
            rfcId: rfc.id,
            rfcCode: rfc.code,
            ecsId: rfc.target_ecs_id,
            assignedDeveloperId: dto.assignedDeveloperId,
            instructions: dto.instructions || null,
          },
        },
        client,
      );

      return inserted.id;
    });

    return this.getEcnById(createdId, user);
  }

  async checkOut(idOrCode: string, dto: CheckOutEcnDto, user: AuthenticatedUser, ip: string, userAgent: string) {
    if (user.activeRoleId !== 'PU-05') {
      throw new ForbiddenException('Exclusivo Bibliotecario SCM (PU-05): solo custodia SCM ejecuta Check-Out y bloqueo RN-06.');
    }
    const { ecn, project } = await this.resolveEcnWriteContext(idOrCode, user);

    await this.runTx(async (client) => {
      if (!client) throw new ServiceUnavailableException('Transacción PostgreSQL requerida.');
      const lockedOrder = await this.ecnsRepo.lockChangeOrderRow(ecn.id, client);
      if (!lockedOrder || lockedOrder.status !== 'EMITIDA') {
        throw new ConflictException(`La orden '${ecn.code}' debe estar en estado 'EMITIDA' para Check-Out (actual: ${lockedOrder?.status}).`);
      }

      const lockedEcs = await this.ecnsRepo.lockConfigItemRow(ecn.ecs_id, client);
      if (!lockedEcs) throw new NotFoundException('ECS vinculado no encontrado.');

      const existingLock = await this.ecnsRepo.findActiveLockByEcs(ecn.ecs_id, client);
      if (existingLock || lockedEcs.is_locked) {
        throw new ConflictException(`Bloqueo RN-06 activo: el ECS '${ecn.ecs_code}' ya se encuentra bloqueado para otra operación concurrente.`);
      }

      await this.ecnsRepo.insertSyncLock(
        {
          ecsId: ecn.ecs_id,
          changeOrderId: ecn.id,
          lockedBy: user.id,
          workLibraryPath: dto.workLibraryPath.trim(),
        },
        client,
      );

      await this.ecnsRepo.updateConfigItemState(
        ecn.ecs_id,
        {
          library: 'TRABAJO',
          isLocked: true,
        },
        client,
      );

      await this.ecnsRepo.updateChangeOrderStatus(ecn.id, 'EN_EJECUCION', false, client);
      await this.ecnsRepo.updateChangeRequestState(ecn.rfc_id, { status: 'EN_IMPLEMENTACION' }, client);

      await this.auditService.logEvent(
        {
          eventCode: 'EVT-SCM-CHECKOUT',
          actorUserId: user.id,
          actorRole: user.activeRoleId,
          operation: 'CU10_CU11_CHECKOUT_LOCK',
          entityName: 'change_order',
          entityId: ecn.id,
          projectId: project.id,
          ipAddress: ip,
          userAgent,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            ecnCode: ecn.code,
            rfcCode: ecn.rfc_code,
            ecsCode: ecn.ecs_code,
            previousLibrary: lockedEcs.current_library,
            newLibrary: 'TRABAJO',
            workLibraryPath: dto.workLibraryPath.trim(),
            targetBranch: dto.targetBranch?.trim() || ecn.ecs_target_branch,
            notes: dto.notes || null,
          },
        },
        client,
      );
    });

    return this.getEcnById(ecn.id, user);
  }

  async submitImplementation(idOrCode: string, dto: SubmitImplementationDto, user: AuthenticatedUser, ip: string, userAgent: string) {
    if (user.activeRoleId !== 'PU-06') {
      throw new ForbiddenException('Solo el Desarrollador (PU-06) puede entregar la implementación hacia pruebas QA.');
    }
    const { ecn, project } = await this.resolveEcnWriteContext(idOrCode, user);
    if (user.id !== ecn.assigned_developer_id) {
      throw new ForbiddenException(`Solo el desarrollador asignado a '${ecn.code}' puede entregar esta implementación.`);
    }

    await this.runTx(async (client) => {
      if (!client) throw new ServiceUnavailableException('Transacción PostgreSQL requerida.');
      const lockedOrder = await this.ecnsRepo.lockChangeOrderRow(ecn.id, client);
      if (!lockedOrder || lockedOrder.status !== 'EN_EJECUCION') {
        throw new ConflictException(`La orden '${ecn.code}' debe estar en ejecución (Check-Out realizado) para entregar a QA.`);
      }
      const reqRes = await client.query<{ status: string }>('SELECT status FROM traceflow.change_request WHERE id = $1 FOR UPDATE', [ecn.rfc_id]);
      if (reqRes.rows[0]?.status !== 'EN_IMPLEMENTACION') {
        throw new ConflictException(`La RFC '${ecn.rfc_code}' debe estar en 'EN_IMPLEMENTACION' (actual: ${reqRes.rows[0]?.status}).`);
      }

      const activeLock = await this.ecnsRepo.findActiveLockByEcs(ecn.ecs_id, client);
      if (!activeLock) {
        throw new PreconditionFailedException(`No existe bloqueo de sincronización RN-06 activo sobre '${ecn.ecs_code}'.`);
      }

      await this.ecnsRepo.updateConfigItemState(
        ecn.ecs_id,
        { library: 'SOPORTE' },
        client,
      );
      await this.ecnsRepo.updateChangeRequestState(ecn.rfc_id, { status: 'EN_PRUEBAS' }, client);

      await this.auditService.logEvent(
        {
          eventCode: 'EVT-ECN-IMPL-READY',
          actorUserId: user.id,
          actorRole: user.activeRoleId,
          operation: 'CU14_SUBMIT_IMPLEMENTATION',
          entityName: 'change_order',
          entityId: ecn.id,
          projectId: project.id,
          ipAddress: ip,
          userAgent,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            ecnCode: ecn.code,
            rfcCode: ecn.rfc_code,
            libraryPromoted: 'SOPORTE',
            summary: dto.summary.trim(),
            commitSha: dto.commitSha || null,
            branchName: dto.branchName || null,
            unitTestsSummary: dto.unitTestsSummary || null,
            remoteCommitAutoAuthorized: false,
          },
        },
        client,
      );
    });

    return this.getEcnById(ecn.id, user);
  }

  async submitQa(idOrCode: string, dto: SubmitQaDto, user: AuthenticatedUser, ip: string, userAgent: string) {
    if (user.activeRoleId !== 'PU-07') {
      throw new ForbiddenException('Exclusivo Responsable de Calidad QA (PU-07) según CU-17 / SoD-02.');
    }
    const { ecn, project } = await this.resolveEcnWriteContext(idOrCode, user);
    if (user.id === ecn.assigned_developer_id) {
      throw new ForbiddenException('Violación SoD-02: El desarrollador asignado no puede certificar en QA su propia implementación.');
    }
    if (user.id === ecn.requested_by) {
      throw new ForbiddenException('Violación SoD-01: El solicitante original no puede dictaminar la certificación QA.');
    }

    await this.runTx(async (client) => {
      if (!client) throw new ServiceUnavailableException('Transacción PostgreSQL requerida.');
      const lockedOrder = await this.ecnsRepo.lockChangeOrderRow(ecn.id, client);
      if (!lockedOrder || lockedOrder.status !== 'EN_EJECUCION') {
        throw new ConflictException(`La orden '${ecn.code}' debe estar en ejecución para certificar QA.`);
      }
      const reqRes = await client.query<{ status: string }>('SELECT status FROM traceflow.change_request WHERE id = $1 FOR UPDATE', [ecn.rfc_id]);
      if (reqRes.rows[0]?.status !== 'EN_PRUEBAS') {
        throw new ConflictException(`La RFC '${ecn.rfc_code}' debe estar en estado 'EN_PRUEBAS' (actual: ${reqRes.rows[0]?.status}).`);
      }

      const qaRow = await this.ecnsRepo.insertQaCertification(
        {
          changeOrderId: ecn.id,
          result: dto.result,
          summary: dto.testSuiteSummary.trim(),
          certifiedBy: user.id,
        },
        client,
      );

      let nextRfcStatus = 'EN_PRUEBAS';
      if (dto.result === 'CONFORME') {
        nextRfcStatus = 'EN_ACEPTACION';
        await this.ecnsRepo.updateChangeRequestState(ecn.rfc_id, { status: nextRfcStatus }, client);
      } else if (dto.returnToDev !== false) {
        nextRfcStatus = 'EN_IMPLEMENTACION';
        await this.ecnsRepo.updateConfigItemState(ecn.ecs_id, { library: 'TRABAJO' }, client);
        await this.ecnsRepo.updateChangeRequestState(ecn.rfc_id, { status: nextRfcStatus }, client);
      }

      await this.auditService.logEvent(
        {
          eventCode: dto.result === 'CONFORME' ? 'EVT-QA-CONFORME' : 'EVT-QA-NO-CONFORME',
          actorUserId: user.id,
          actorRole: user.activeRoleId,
          operation: `CU17_QA_${dto.result}`,
          entityName: 'change_order',
          entityId: ecn.id,
          projectId: project.id,
          ipAddress: ip,
          userAgent,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            qaId: qaRow.id,
            ecnCode: ecn.code,
            rfcCode: ecn.rfc_code,
            result: dto.result,
            nextRfcStatus,
            returnToDev: dto.result === 'NO_CONFORME' ? dto.returnToDev !== false : false,
          },
        },
        client,
      );
    });

    return this.getEcnById(ecn.id, user);
  }

  async submitUat(idOrCode: string, dto: SubmitUatDto, user: AuthenticatedUser, ip: string, userAgent: string) {
    if (user.activeRoleId !== 'PU-01') {
      throw new ForbiddenException('Exclusivo Solicitante (PU-01) según CU-29 para suscribir aceptación UAT.');
    }
    const { ecn, project } = await this.resolveEcnWriteContext(idOrCode, user);
    if (user.id !== ecn.requested_by) {
      throw new ForbiddenException('Solo el solicitante titular de la RFC puede emitir la aceptación UAT (CU-29).');
    }

    await this.runTx(async (client) => {
      if (!client) throw new ServiceUnavailableException('Transacción PostgreSQL requerida.');
      const lockedOrder = await this.ecnsRepo.lockChangeOrderRow(ecn.id, client);
      if (!lockedOrder || lockedOrder.status !== 'EN_EJECUCION') {
        throw new ConflictException(`La orden '${ecn.code}' debe estar en ejecución para UAT.`);
      }
      const reqRes = await client.query<{ status: string }>('SELECT status FROM traceflow.change_request WHERE id = $1 FOR UPDATE', [ecn.rfc_id]);
      if (reqRes.rows[0]?.status !== 'EN_ACEPTACION') {
        throw new ConflictException(`La RFC '${ecn.rfc_code}' requiere certificación QA previa (estado 'EN_ACEPTACION', actual: ${reqRes.rows[0]?.status}).`);
      }

      const qaList = await this.ecnsRepo.findQaCertifications(ecn.id);
      if (qaList[0]?.result !== 'CONFORME') {
        throw new ConflictException('No existe certificación QA CONFORME vigente para proceder con UAT.');
      }

      const uatRow = await this.ecnsRepo.insertUatAcceptance(
        {
          changeOrderId: ecn.id,
          result: dto.result,
          observations: dto.observations.trim(),
          acceptedBy: user.id,
        },
        client,
      );

      let nextRfcStatus = 'EN_ACEPTACION';
      if (dto.result === 'RECHAZADO' && dto.returnToDev) {
        nextRfcStatus = 'EN_IMPLEMENTACION';
        await this.ecnsRepo.updateConfigItemState(ecn.ecs_id, { library: 'TRABAJO' }, client);
        await this.ecnsRepo.updateChangeRequestState(ecn.rfc_id, { status: nextRfcStatus }, client);
      }

      await this.auditService.logEvent(
        {
          eventCode: dto.result === 'ACEPTADO' ? 'EVT-UAT-ACEPTADO' : 'EVT-UAT-RECHAZADO',
          actorUserId: user.id,
          actorRole: user.activeRoleId,
          operation: `CU29_UAT_${dto.result}`,
          entityName: 'change_order',
          entityId: ecn.id,
          projectId: project.id,
          ipAddress: ip,
          userAgent,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            uatId: uatRow.id,
            ecnCode: ecn.code,
            rfcCode: ecn.rfc_code,
            result: dto.result,
            nextRfcStatus,
            returnToDev: Boolean(dto.returnToDev),
          },
        },
        client,
      );
    });

    return this.getEcnById(ecn.id, user);
  }

  async checkIn(idOrCode: string, dto: CheckInEcnDto, user: AuthenticatedUser, ip: string, userAgent: string) {
    if (user.activeRoleId !== 'PU-05') {
      throw new ForbiddenException('Exclusivo Bibliotecario SCM (PU-05): solo custodia SCM ejecuta Check-In a Biblioteca Maestra (CU-12).');
    }
    const { ecn, project } = await this.resolveEcnWriteContext(idOrCode, user);

    await this.runTx(async (client) => {
      if (!client) throw new ServiceUnavailableException('Transacción PostgreSQL requerida.');
      const lockedOrder = await this.ecnsRepo.lockChangeOrderRow(ecn.id, client);
      if (!lockedOrder || lockedOrder.status !== 'EN_EJECUCION') {
        throw new ConflictException(`La orden '${ecn.code}' debe estar 'EN_EJECUCION' para ejecutar Check-In.`);
      }
      const reqRes = await client.query<{ status: string }>('SELECT status FROM traceflow.change_request WHERE id = $1 FOR UPDATE', [ecn.rfc_id]);
      if (reqRes.rows[0]?.status !== 'EN_ACEPTACION') {
        throw new ConflictException(`La RFC '${ecn.rfc_code}' debe encontrarse en 'EN_ACEPTACION' con QA + UAT aprobados.`);
      }

      const [qaList, uatList, activeLock, lockedEcs] = await Promise.all([
        this.ecnsRepo.findQaCertifications(ecn.id),
        this.ecnsRepo.findUatAcceptances(ecn.id),
        this.ecnsRepo.findActiveLockByEcs(ecn.ecs_id, client),
        this.ecnsRepo.lockConfigItemRow(ecn.ecs_id, client),
      ]);

      if (qaList[0]?.result !== 'CONFORME' || uatList[0]?.result !== 'ACEPTADO') {
        throw new PreconditionFailedException(
          'Precondición CU-12 incumplida: se requiere doble conformidad vigente (QA CONFORME y UAT ACEPTADO) antes de promover a MAESTRA.',
        );
      }
      if (!lockedEcs) throw new NotFoundException('ECS vinculado no encontrado.');
      if (compareSemVer(dto.versionNumber, lockedEcs.current_version) <= 0) {
        throw new BadRequestException(
          `Versión SemVer inválida (RN-02): '${dto.versionNumber}' debe ser estrictamente mayor que la versión actual '${lockedEcs.current_version}'.`,
        );
      }

      const checksum =
        dto.sha256Checksum?.toLowerCase() ||
        createHash('sha256')
          .update(`${ecn.id}:${ecn.ecs_id}:${dto.versionNumber}:${dto.commitMessage}:${user.id}`)
          .digest('hex');

      const storagePath = dto.storagePath?.trim() || `master/${ecn.ecs_code.toLowerCase()}/v${dto.versionNumber}/${lockedEcs.file_path.split('/').pop() || 'artifact'}`;

      const verRow = await this.ecnsRepo.insertEcsVersion(
        {
          ecsId: ecn.ecs_id,
          versionNumber: dto.versionNumber,
          sha256Checksum: checksum,
          storagePath,
          checkInBy: user.id,
          changeOrderId: ecn.id,
          commitMessage: dto.commitMessage.trim(),
        },
        client,
      );

      await this.ecnsRepo.updateConfigItemState(
        ecn.ecs_id,
        {
          library: 'MAESTRA',
          version: dto.versionNumber,
          checksum,
          isLocked: false,
        },
        client,
      );

      if (activeLock) {
        await this.ecnsRepo.releaseSyncLock(activeLock.id, 'CHECK_IN', client);
      }

      await this.ecnsRepo.updateChangeOrderStatus(ecn.id, 'CERRADA', true, client);
      await this.ecnsRepo.updateChangeRequestState(ecn.rfc_id, { status: 'IMPLEMENTADA', closedNow: true }, client);

      await this.auditService.logEvent(
        {
          eventCode: 'EVT-SCM-CHECKIN',
          actorUserId: user.id,
          actorRole: user.activeRoleId,
          operation: 'CU12_CHECKIN_IMPLEMENTED',
          entityName: 'change_order',
          entityId: ecn.id,
          projectId: project.id,
          ipAddress: ip,
          userAgent,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            ecnCode: ecn.code,
            rfcCode: ecn.rfc_code,
            ecsCode: ecn.ecs_code,
            ecsVersionId: verRow.id,
            previousVersion: lockedEcs.current_version,
            newVersion: dto.versionNumber,
            newLibrary: 'MAESTRA',
            sha256Checksum: checksum,
            lockReleased: Boolean(activeLock),
          },
        },
        client,
      );
    });

    return this.getEcnById(ecn.id, user);
  }

  async rollbackAndCancel(idOrCode: string, dto: RollbackEcnDto, user: AuthenticatedUser, ip: string, userAgent: string) {
    if (user.activeRoleId !== 'PU-05') {
      throw new ForbiddenException('Exclusivo Bibliotecario SCM (PU-05): solo custodia SCM ejecuta Rollback (CU-21) y cancela la ECN (CU-22).');
    }
    const { ecn, project } = await this.resolveEcnWriteContext(idOrCode, user);

    await this.runTx(async (client) => {
      if (!client) throw new ServiceUnavailableException('Transacción PostgreSQL requerida.');
      const lockedOrder = await this.ecnsRepo.lockChangeOrderRow(ecn.id, client);
      if (!lockedOrder || !['EMITIDA', 'EN_EJECUCION'].includes(lockedOrder.status)) {
        throw new ConflictException(`La orden '${ecn.code}' ya está cerrada (${lockedOrder?.status}) y no admite rollback.`);
      }

      const [activeLock, lockedEcs] = await Promise.all([
        this.ecnsRepo.findActiveLockByEcs(ecn.ecs_id, client),
        this.ecnsRepo.lockConfigItemRow(ecn.ecs_id, client),
      ]);
      if (!lockedEcs) throw new NotFoundException('ECS vinculado no encontrado.');

      const restoreLib = dto.restoreLibrary || 'MAESTRA';
      await this.ecnsRepo.updateConfigItemState(
        ecn.ecs_id,
        { library: restoreLib, isLocked: false },
        client,
      );

      if (activeLock) {
        await this.ecnsRepo.releaseSyncLock(activeLock.id, 'ROLLBACK', client);
      }

      await this.ecnsRepo.updateChangeOrderStatus(ecn.id, 'CANCELADA', true, client);
      await this.ecnsRepo.updateChangeRequestState(
        ecn.rfc_id,
        { status: 'CANCELADA', closedNow: true, rejectionReason: dto.reason.trim() },
        client,
      );

      await this.auditService.logEvent(
        {
          eventCode: 'EVT-SCM-ROLLBACK',
          actorUserId: user.id,
          actorRole: user.activeRoleId,
          operation: 'CU21_CU22_ROLLBACK_CANCEL',
          entityName: 'change_order',
          entityId: ecn.id,
          projectId: project.id,
          ipAddress: ip,
          userAgent,
          resultStatus: 'SUCCESS',
          payloadDiff: {
            ecnCode: ecn.code,
            rfcCode: ecn.rfc_code,
            ecsCode: ecn.ecs_code,
            restoredLibrary: restoreLib,
            lockReleased: Boolean(activeLock),
            reason: dto.reason.trim(),
          },
        },
        client,
      );
    });

    return this.getEcnById(ecn.id, user);
  }
}
