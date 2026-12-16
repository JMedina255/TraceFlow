import { ConflictException, ForbiddenException, PreconditionFailedException, BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { EcnsService } from '../src/modules/ecns/ecns.service.js';

const mkUser = (id: string, role: string, projects = ['PRJ-01']) => ({
  id,
  code: `USR-${id}`,
  username: id,
  email: `${id}@exodo.pe`,
  fullName: `User ${id}`,
  organization: 'ORG-01',
  position: 'Rol SCM',
  activeRoleId: role as any,
  assignedProjectIds: projects,
  allowedRoleIds: [role] as any,
});

function buildFixture() {
  const state = {
    rfcStatus: 'AUTORIZADA',
    ecnStatus: 'EMITIDA' as 'EMITIDA' | 'EN_EJECUCION' | 'CERRADA' | 'CANCELADA',
    ecsLibrary: 'MAESTRA' as 'TRABAJO' | 'SOPORTE' | 'MAESTRA',
    ecsVersion: '1.0.0',
    activeLock: null as any,
    qa: [] as any[],
    uat: [] as any[],
    issuedCount: 0,
  };

  const clientMock: any = {
    query: vi.fn(async (sql: string) => {
      if (sql.includes('FROM traceflow.change_request WHERE id = $1 FOR UPDATE')) {
        return { rows: [{ id: 'rfc-1', status: state.rfcStatus }] };
      }
      if (sql.includes('FROM traceflow.change_order WHERE rfc_id = $1')) {
        return { rows: state.issuedCount > 0 ? [{ code: 'ECN-2026-0001' }] : [] };
      }
      return { rows: [] };
    }),
  };

  const ecnRow = () => ({
    id: 'ecn-1',
    code: 'ECN-2026-0001',
    rfc_id: 'rfc-1',
    rfc_code: 'RFC-2026-0001',
    rfc_title: 'Cambio Auth',
    rfc_status: state.rfcStatus,
    rfc_classification: 'CAMBIO_MENOR',
    rfc_priority: 'MEDIA',
    requested_by: 'u-req',
    requester_name: 'Req',
    requester_code: 'USR-REQ',
    project_id: 'prj-1',
    project_code: 'PRJ-01',
    project_name: 'Proyecto 01',
    ecs_id: 'ecs-1',
    ecs_code: 'SRC-AUTH-01',
    ecs_name: 'Auth Module',
    ecs_type: 'CODIGO_FUENTE',
    ecs_library: state.ecsLibrary,
    ecs_version: state.ecsVersion,
    ecs_file_path: 'src/auth.ts',
    ecs_target_branch: 'traceflow-mvp',
    ecs_repo_full_name: 'org/repo',
    ecs_is_locked: Boolean(state.activeLock),
    status: state.ecnStatus,
    issued_by: 'u-gestor',
    issued_by_name: 'Gestor',
    issued_by_code: 'USR-GES',
    assigned_developer_id: 'u-dev',
    assigned_developer_name: 'Dev',
    assigned_developer_code: 'USR-DEV',
    issued_at: new Date().toISOString(),
    closed_at: null,
    active_lock_id: state.activeLock?.id || null,
    active_lock_path: state.activeLock?.work_library_path || null,
    active_lock_at: state.activeLock?.locked_at || null,
    latest_qa_id: state.qa[0]?.id || null,
    latest_qa_result: state.qa[0]?.result || null,
    latest_qa_summary: null,
    latest_qa_at: null,
    latest_qa_by_name: null,
    latest_uat_id: state.uat[0]?.id || null,
    latest_uat_result: state.uat[0]?.result || null,
    latest_uat_observations: null,
    latest_uat_at: null,
    latest_uat_by_name: null,
  });

  const ecnsRepo: any = {
    findByIdOrCode: vi.fn(async () => (state.issuedCount > 0 || state.ecnStatus !== 'EMITIDA' ? ecnRow() : null)),
    isUserDeveloperInProject: vi.fn(async (uid: string) => uid === 'u-dev'),
    getNextCode: vi.fn(async () => 'ECN-2026-0001'),
    insertChangeOrder: vi.fn(async () => {
      state.issuedCount = 1;
      state.ecnStatus = 'EMITIDA';
      return { id: 'ecn-1' };
    }),
    updateChangeRequestState: vi.fn(async (_id: string, d: any) => {
      state.rfcStatus = d.status;
    }),
    lockChangeOrderRow: vi.fn(async () => ({ id: 'ecn-1', status: state.ecnStatus, rfc_id: 'rfc-1', ecs_id: 'ecs-1' })),
    lockConfigItemRow: vi.fn(async () => ({
      id: 'ecs-1',
      current_library: state.ecsLibrary,
      current_version: state.ecsVersion,
      sha256_checksum: 'a'.repeat(64),
      is_locked: Boolean(state.activeLock),
      file_path: 'src/auth.ts',
      target_branch: 'traceflow-mvp',
    })),
    findActiveLockByEcs: vi.fn(async () => state.activeLock),
    insertSyncLock: vi.fn(async (d: any) => {
      state.activeLock = { id: 'lock-1', status: 'ACTIVE', work_library_path: d.workLibraryPath, locked_at: new Date().toISOString() };
      return state.activeLock;
    }),
    releaseSyncLock: vi.fn(async () => {
      state.activeLock = null;
    }),
    updateConfigItemState: vi.fn(async (_id: string, d: any) => {
      if (d.library) state.ecsLibrary = d.library;
      if (d.version) state.ecsVersion = d.version;
    }),
    updateChangeOrderStatus: vi.fn(async (_id: string, s: any) => {
      state.ecnStatus = s;
    }),
    insertQaCertification: vi.fn(async (d: any) => {
      const r = { id: 'qa-1', result: d.result };
      state.qa.unshift(r);
      return r;
    }),
    findQaCertifications: vi.fn(async () => state.qa),
    insertUatAcceptance: vi.fn(async (d: any) => {
      const r = { id: 'uat-1', result: d.result };
      state.uat.unshift(r);
      return r;
    }),
    findUatAcceptances: vi.fn(async () => state.uat),
    insertEcsVersion: vi.fn(async () => ({ id: 'ver-2' })),
    findLocksByEcn: vi.fn(async () => []),
    findEcsVersionsByEcs: vi.fn(async () => []),
    findBaselinesForEcsOrProject: vi.fn(async () => []),
    findAuditHistory: vi.fn(async () => []),
    findGitHubEventsForProject: vi.fn(async () => []),
  };

  const rfcsRepo: any = {
    findByIdOrCode: vi.fn(async () => ({
      id: 'rfc-1',
      code: 'RFC-2026-0001',
      project_id: 'prj-1',
      target_ecs_id: 'ecs-1',
      requested_by: 'u-req',
      status: state.rfcStatus,
    })),
  };

  const rfcsService: any = { verifyProjectDa04Active: vi.fn(async () => undefined) };
  const projectsRepo: any = {
    findByIdOrCode: vi.fn(async () => ({ id: 'prj-1', code: 'PRJ-01', organization_id: 'org-1', status: 'ACTIVO' })),
    findUserProjectAssignments: vi.fn(async () => ['prj-1']),
  };
  const auditService: any = { logEvent: vi.fn(async () => ({ curr_log_hash: 'h1' })) };
  const db: any = { isDatabaseConnected: () => true, transaction: (fn: any) => fn(clientMock) };
  const orgRepo: any = { findMember: vi.fn(async () => ({ status: 'ACTIVE' })) };

  const service = new EcnsService(ecnsRepo, rfcsRepo, rfcsService, projectsRepo, auditService, db, orgRepo);
  return { service, state };
}

describe('RFC-04..06 · EcnsService ciclo de orden, Check-Out/In, QA/UAT y Rollback', () => {
  it('recorre flujo completo: emisión ECN -> Check-Out + Lock -> Impl -> QA NO_CONFORME -> fix -> QA CONFORME -> UAT ACEPTADO -> Check-In MAESTRA', async () => {
    const { service, state } = buildFixture();
    await service.issueEcn({ rfcId: 'rfc-1', assignedDeveloperId: 'u-dev' }, mkUser('u-gestor', 'PU-02'), '127.0.0.1', 'vitest');
    expect(state.rfcStatus).toBe('ORDEN_EMITIDA');

    await service.checkOut('ecn-1', { workLibraryPath: 'work/ecn-0001' }, mkUser('u-lib', 'PU-05'), '127.0.0.1', 'vitest');
    expect(state.rfcStatus).toBe('EN_IMPLEMENTACION');
    expect(state.ecsLibrary).toBe('TRABAJO');
    expect(state.activeLock).not.toBeNull();

    await service.submitImplementation('ecn-1', { summary: 'Ajuste de timeout validado localmente' }, mkUser('u-dev', 'PU-06'), '127.0.0.1', 'vitest');
    expect(state.rfcStatus).toBe('EN_PRUEBAS');
    expect(state.ecsLibrary).toBe('SOPORTE');

    await service.submitQa('ecn-1', { result: 'NO_CONFORME', testSuiteSummary: 'Falla en caso borde timeout nulo', returnToDev: true }, mkUser('u-qa', 'PU-07'), '127.0.0.1', 'vitest');
    expect(state.rfcStatus).toBe('EN_IMPLEMENTACION');
    expect(state.ecsLibrary).toBe('TRABAJO');

    await service.submitImplementation('ecn-1', { summary: 'Corrección timeout nulo con cobertura 100%' }, mkUser('u-dev', 'PU-06'), '127.0.0.1', 'vitest');
    await service.submitQa('ecn-1', { result: 'CONFORME', testSuiteSummary: 'Regresión 100% aprobada en Soporte' }, mkUser('u-qa', 'PU-07'), '127.0.0.1', 'vitest');
    expect(state.rfcStatus).toBe('EN_ACEPTACION');

    await expect(
      service.checkIn('ecn-1', { versionNumber: '1.1.0', commitMessage: 'Sin UAT' }, mkUser('u-lib', 'PU-05'), '127.0.0.1', 'vitest'),
    ).rejects.toBeInstanceOf(PreconditionFailedException);

    await service.submitUat('ecn-1', { result: 'ACEPTADO', observations: 'Aceptación UAT conforme en validación' }, mkUser('u-req', 'PU-01'), '127.0.0.1', 'vitest');

    await expect(
      service.checkIn('ecn-1', { versionNumber: '1.0.0', commitMessage: 'SemVer igual rechazado' }, mkUser('u-lib', 'PU-05'), '127.0.0.1', 'vitest'),
    ).rejects.toBeInstanceOf(BadRequestException);

    await service.checkIn('ecn-1', { versionNumber: '1.1.0', commitMessage: 'Promoción oficial ECN-2026-0001' }, mkUser('u-lib', 'PU-05'), '127.0.0.1', 'vitest');
    expect(state.rfcStatus).toBe('IMPLEMENTADA');
    expect(state.ecnStatus).toBe('CERRADA');
    expect(state.ecsLibrary).toBe('MAESTRA');
    expect(state.ecsVersion).toBe('1.1.0');
    expect(state.activeLock).toBeNull();
  });

  it('hace cumplir RBAC, SoD-01/SoD-02, conflicto lock activo y Rollback RN-08', async () => {
    const { service, state } = buildFixture();
    await expect(
      service.issueEcn({ rfcId: 'rfc-1', assignedDeveloperId: 'u-req' }, mkUser('u-gestor', 'PU-02'), '127.0.0.1', 'vitest'),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await service.issueEcn({ rfcId: 'rfc-1', assignedDeveloperId: 'u-dev' }, mkUser('u-gestor', 'PU-02'), '127.0.0.1', 'vitest');
    await service.checkOut('ecn-1', { workLibraryPath: 'work/ecn-rollback' }, mkUser('u-lib', 'PU-05'), '127.0.0.1', 'vitest');

    await expect(
      service.checkOut('ecn-1', { workLibraryPath: 'work/dup' }, mkUser('u-lib', 'PU-05'), '127.0.0.1', 'vitest'),
    ).rejects.toBeInstanceOf(ConflictException);

    await expect(
      service.submitImplementation('ecn-1', { summary: 'Otro desarrollador no autorizado' }, mkUser('u-dev-2', 'PU-06'), '127.0.0.1', 'vitest'),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await service.submitImplementation('ecn-1', { summary: 'Entrega inicial hacia QA' }, mkUser('u-dev', 'PU-06'), '127.0.0.1', 'vitest');

    await expect(
      service.submitQa('ecn-1', { result: 'CONFORME', testSuiteSummary: 'Auto QA prohibido' }, mkUser('u-dev', 'PU-07'), '127.0.0.1', 'vitest'),
    ).rejects.toBeInstanceOf(ForbiddenException);

    await service.submitQa('ecn-1', { result: 'NO_CONFORME', testSuiteSummary: 'Fallo arquitectural insubsanable', returnToDev: false }, mkUser('u-qa', 'PU-07'), '127.0.0.1', 'vitest');
    await service.rollbackAndCancel('ecn-1', { reason: 'Fallo insubsanable RN-08 requiere reversión a Maestra' }, mkUser('u-lib', 'PU-05'), '127.0.0.1', 'vitest');

    expect(state.rfcStatus).toBe('CANCELADA');
    expect(state.ecnStatus).toBe('CANCELADA');
    expect(state.ecsLibrary).toBe('MAESTRA');
    expect(state.activeLock).toBeNull();
  });
});
