import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  PreconditionFailedException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../src/common/types/index.js';
import { EcsService } from '../src/modules/ecs/ecs.service.js';

function makeCaller(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    id: 'usr-pu05',
    code: 'USR-009',
    username: 'librarian',
    email: 'librarian@traceflow.local',
    fullName: 'Bibliotecario SCM',
    organization: 'TraceFlow',
    position: 'SCM Librarian',
    activeRoleId: 'PU-05',
    allowedRoleIds: ['PU-05'],
    assignedProjectIds: ['proj-1'],
    canCreateProjects: false,
    ...overrides,
  };
}

function buildBaselineMocks(overrides: {
  baselines?: any[];
  eligibleVersions?: any[];
  compareResult?: any;
  compareThrows?: boolean;
  linked?: boolean;
} = {}) {
  const db = {
    getDatabaseMode: vi.fn(() => 'postgres'),
    transaction: vi.fn(async (fn: (client: unknown) => Promise<unknown>) => fn({ tx: true })),
  };

  const v1 = '11111111-1111-4111-8111-111111111111';
  const v2 = '22222222-2222-4222-8222-222222222222';
  const vTrabajo = '33333333-3333-4333-8333-333333333333';
  const vPending = '44444444-4444-4444-8444-444444444444';

  const defaultVersions = overrides.eligibleVersions ?? [
    {
      version_id: v1,
      ecs_id: 'ecs-1',
      ecs_code: 'SRC-AUTH-01',
      ecs_name: 'Motor Auth',
      item_type: 'CODIGO_FUENTE',
      current_library: 'MAESTRA',
      file_path: 'src/auth/login.ts',
      version_number: '1.0.0',
      sha256_checksum: 'sha-v1',
      storage_status: 'COMMITTED',
      commit_message: 'Check-In autorizado',
      change_order_id: 'ecn-1',
      change_order_code: 'ECN-2026-0001',
      created_at: '2026-12-16T08:00:00Z',
    },
    {
      version_id: v2,
      ecs_id: 'ecs-1',
      ecs_code: 'SRC-AUTH-01',
      ecs_name: 'Motor Auth',
      item_type: 'CODIGO_FUENTE',
      current_library: 'MAESTRA',
      file_path: 'src/auth/login.ts',
      version_number: '1.1.0',
      sha256_checksum: 'sha-v2',
      storage_status: 'COMMITTED',
      commit_message: 'Check-In autorizado v1.1.0',
      change_order_id: 'ecn-2',
      change_order_code: 'ECN-2026-0002',
      created_at: '2026-12-16T10:00:00Z',
    },
    {
      version_id: vTrabajo,
      ecs_id: 'ecs-2',
      ecs_code: 'SRC-WORK-02',
      ecs_name: 'Draft Dev',
      item_type: 'CODIGO_FUENTE',
      current_library: 'TRABAJO',
      file_path: 'src/work.ts',
      version_number: '1.0.0',
      sha256_checksum: 'sha-work',
      storage_status: 'COMMITTED',
      commit_message: 'Trabajo',
      change_order_id: null,
      change_order_code: null,
      created_at: '2026-12-16T10:00:00Z',
    },
    {
      version_id: vPending,
      ecs_id: 'ecs-3',
      ecs_code: 'DOC-PEND-03',
      ecs_name: 'Doc Pending',
      item_type: 'DOCUMENTO_TECNICO',
      current_library: 'SOPORTE',
      file_path: 'docs/a.md',
      version_number: '1.0.0',
      sha256_checksum: 'sha-pend',
      storage_status: 'PENDING_STORAGE',
      commit_message: 'Pendiente',
      change_order_id: null,
      change_order_code: null,
      created_at: '2026-12-16T10:00:00Z',
    },
  ];

  const ecsRepo = {
    findInventoryByProject: vi.fn(async () => [
      {
        id: 'ecs-1',
        project_id: 'proj-1',
        code: 'SRC-AUTH-01',
        name: 'Motor Auth',
        item_type: 'CODIGO_FUENTE',
        current_library: 'MAESTRA',
        current_version: '1.1.0',
        authorized_version: '1.1.0',
        file_path: 'src/auth/login.ts',
        sha256_checksum: 'sha-v2',
        is_locked: false,
        author_id: 'usr-pu06',
        bound_branch: 'traceflow-mvp',
      },
    ]),
    findBaselinesByProject: vi.fn(async () => overrides.baselines ?? []),
    findBaselineByIdOrCodeInProject: vi.fn(async (_pid: string, idOrCode: string) =>
      (overrides.baselines ?? []).find((b) => b.id === idOrCode || b.code === idOrCode) ?? null,
    ),
    findBaselineItems: vi.fn(async () => []),
    findEligibleVersionsForBaseline: vi.fn(async () => defaultVersions),
    createBaselineWithItems: vi.fn(async (input: any) => ({
      id: input.id,
      project_id: input.projectId,
      code: input.code,
      name: input.name,
      version_label: input.versionLabel,
      status: 'CONGELADA',
      frozen_by: input.frozenBy,
      frozen_at: '2026-12-16T12:00:00Z',
    })),
    markBaselineObsolete: vi.fn(async (id: string) => ({
      id,
      project_id: 'proj-1',
      code: 'BSL-2026-0001',
      name: 'Release 1',
      version_label: 'v1.0.0',
      status: 'OBSOLETA',
      frozen_by: 'usr-pu05',
      frozen_at: '2026-12-16T12:00:00Z',
    })),
    findVersions: vi.fn(async () => []),
    findPathHistory: vi.fn(async () => []),
    findProjectTraceabilityData: vi.fn(async () => ({
      rfcs: [{ id: 'rfc-1', code: 'RFC-2026-0001', target_ecs_id: 'ecs-1', title: 'Ajuste JWT', status: 'IMPLEMENTADA' }],
      changeOrders: [{ id: 'ecn-1', code: 'ECN-2026-0001', rfc_id: 'rfc-1', rfc_code: 'RFC-2026-0001', ecs_id: 'ecs-1', status: 'CERRADA' }],
      baselineLinks: [{ baseline_id: 'bsl-1', baseline_code: 'BSL-2026-0001', ecs_id: 'ecs-1', version_number: '1.1.0' }],
      githubEvents: [{ id: 'evt-1', delivery_id: 'del-1', event_type: 'push', correlation_status: 'AUTORIZADO' }],
      audits: [{ id: 'aud-1', sequence_number: 1, operation: 'FREEZE_BASELINE_CU20', entity_name: 'baseline' }],
    })),
  };

  const projectsRepo = {
    findByIdOrCode: vi.fn(async () => ({
      id: 'proj-1',
      code: 'PRJ-GCS',
      name: 'Proyecto GCS',
      organization_id: 'org-1',
      status: 'ACTIVO',
      manager_id: 'usr-pu09',
      librarian_id: 'usr-pu05',
    })),
    findUserProjectAssignments: vi.fn(async () => ['proj-1']),
  };

  const planningRepo = {
    findSetupByProjectId: vi.fn(async () => ({
      wizard_completed: true,
      validation_completed: true,
      github_completed: true,
      draft_payload: { da04: { da04Confirmed: true } },
    })),
    findTeamRolesByProjectId: vi.fn(async () => []),
  };

  const orgRepo = {
    findMember: vi.fn(async () => ({ organization_id: 'org-1', user_id: 'usr-pu05', status: 'ACTIVE' })),
  };

  const linked = overrides.linked ?? true;
  const githubRepo = {
    findByProjectId: vi.fn(async () =>
      linked
        ? {
            id: 'ghi-1',
            project_id: 'proj-1',
            installation_id: 187993171,
            repo_owner: 'JMedina255',
            repo_name: 'TraceFlow_SCM_Sandbox',
            repo_full_name: 'JMedina255/TraceFlow_SCM_Sandbox',
            default_branch: 'traceflow-mvp',
            validation_status: 'VALIDATED',
          }
        : null,
    ),
    findInstallationByOrgAndId: vi.fn(async () => ({ id: 'inst-1', installation_id: 187993171, status: 'ACTIVE' })),
    hasGitHubConfigRevisions: vi.fn(async () => true),
    findGitConfigRevisions: vi.fn(async () => ({
      draft: null,
      confirmed: { config: { primaryBranch: 'traceflow-mvp', proposedBranches: [] } },
    })),
  };

  const githubClient = {
    listBranches: vi.fn(async () => ({
      branches: [{ name: 'traceflow-mvp', protected: false }],
      hasMore: false,
    })),
    listCommits: vi.fn(async () => [
      { sha: 'head-sha-2222', shortSha: 'head-sha', message: 'feat: login harden', authorName: 'Dev', date: '2026-12-16T11:00:00Z', htmlUrl: null },
      { sha: 'base-sha-1111', shortSha: 'base-sha', message: 'chore: base', authorName: 'Dev', date: '2026-12-16T09:00:00Z', htmlUrl: null },
    ]),
    compareRefs: overrides.compareThrows
      ? vi.fn(async () => {
          throw new Error('GitHub compare timeout');
        })
      : vi.fn(
          async () =>
            overrides.compareResult ?? {
              baseRef: 'base-sha-1111',
              headRef: 'head-sha-2222',
              status: 'ahead',
              aheadBy: 1,
              behindBy: 0,
              totalCommits: 1,
              htmlUrl: 'https://github.com/JMedina255/TraceFlow_SCM_Sandbox/compare/base...head',
              files: [
                { filename: 'src/a.ts', previousFilename: null, status: 'added', additions: 10, deletions: 0, changes: 10, patch: '+a' },
                { filename: 'src/b.ts', previousFilename: null, status: 'modified', additions: 4, deletions: 2, changes: 6, patch: '+b' },
                { filename: 'src/old.ts', previousFilename: null, status: 'removed', additions: 0, deletions: 8, changes: 8, patch: '-c' },
                { filename: 'src/newname.ts', previousFilename: 'src/prevname.ts', status: 'renamed', additions: 1, deletions: 1, changes: 2, patch: null },
              ],
              commits: [],
            },
        ),
  };

  const auditService = {
    logEvent: vi.fn(async () => ({ id: 'aud-1', curr_log_hash: 'hash-1' })),
  };

  const service = new EcsService(
    db as any,
    ecsRepo as any,
    projectsRepo as any,
    planningRepo as any,
    orgRepo as any,
    { findProjectDirectoryAccounts: vi.fn(async () => []) } as any,
    githubRepo as any,
    githubClient as any,
    auditService as any,
  );

  return { service, ecsRepo, auditService, v1, v2, vTrabajo, vPending };
}

describe('EcsService — GCS-06..09 Líneas Base, Comparador y Trazabilidad', () => {
  it('restringe congelamiento de Línea Base (CU-20) exclusivamente a PU-05 y bloquea TRABAJO, PENDING_STORAGE y duplicados', async () => {
    const { service, ecsRepo, auditService, v1, v2, vTrabajo, vPending } = buildBaselineMocks();

    await expect(
      service.createBaseline(
        'proj-1',
        { code: 'BSL-01', name: 'Release 1', versionLabel: 'v1.0.0', ecsVersionIds: [v1] },
        makeCaller({ id: 'usr-pu09', activeRoleId: 'PU-09', allowedRoleIds: ['PU-09'] }),
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.createBaseline(
        'proj-1',
        { code: 'BSL-01', name: 'Release Trabajo', versionLabel: 'v1.0.0', ecsVersionIds: [vTrabajo] },
        makeCaller(),
      ),
    ).rejects.toThrow(PreconditionFailedException);

    await expect(
      service.createBaseline(
        'proj-1',
        { code: 'BSL-01', name: 'Release Pending', versionLabel: 'v1.0.0', ecsVersionIds: [vPending] },
        makeCaller(),
      ),
    ).rejects.toThrow(PreconditionFailedException);

    await expect(
      service.createBaseline(
        'proj-1',
        { code: 'BSL-01', name: 'Release Dup ECS', versionLabel: 'v1.0.0', ecsVersionIds: [v1, v2] },
        makeCaller(),
      ),
    ).rejects.toThrow(ConflictException);

    await expect(
      service.createBaseline(
        'proj-1',
        { code: 'BSL-01', name: 'Unknown', versionLabel: 'v1.0.0', ecsVersionIds: ['99999999-9999-4999-8999-999999999999'] },
        makeCaller(),
      ),
    ).rejects.toThrow(BadRequestException);

    const frozen = await service.createBaseline(
      'proj-1',
      { code: 'BSL-2026-0001', name: 'Línea Base Oficial v1.0.0', versionLabel: 'v1.0.0', ecsVersionIds: [v1] },
      makeCaller(),
    );

    expect(frozen.status).toBe('CONGELADA');
    expect(ecsRepo.createBaselineWithItems).toHaveBeenCalledTimes(1);
    expect(auditService.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventCode: 'EVT-BSL-FROZEN', entityName: 'baseline' }),
      expect.anything(),
    );
  });

  it('impide duplicidad de código/versión de línea base y registra transición a OBSOLETA con auditoría (GCS-06)', async () => {
    const existing = {
      id: 'bsl-1',
      project_id: 'proj-1',
      code: 'BSL-2026-0001',
      name: 'Release 1',
      version_label: 'v1.0.0',
      status: 'CONGELADA',
    };
    const { service, v1, auditService } = buildBaselineMocks({ baselines: [existing] });

    await expect(
      service.createBaseline(
        'proj-1',
        { code: 'BSL-2026-0001', name: 'Duplicado', versionLabel: 'v1.1.0', ecsVersionIds: [v1] },
        makeCaller(),
      ),
    ).rejects.toThrow(ConflictException);

    await expect(
      service.createBaseline(
        'proj-1',
        { code: 'BSL-2026-0002', name: 'Dup Version', versionLabel: 'v1.0.0', ecsVersionIds: [v1] },
        makeCaller(),
      ),
    ).rejects.toThrow(ConflictException);

    const obsoleted = await service.markBaselineObsolete(
      'proj-1',
      'bsl-1',
      { reason: 'Reemplazada por v1.1.0' },
      makeCaller(),
    );
    expect(obsoleted.status).toBe('OBSOLETA');
    expect(auditService.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventCode: 'EVT-BSL-OBSOLETED', entityName: 'baseline' }),
      expect.anything(),
    );
  });

  it('diferencia añadidos/modificados/eliminados/renombrados en solo lectura sin auto-autorizar versiones y reporta DEGRADED (GCS-07)', async () => {
    const { service } = buildBaselineMocks();
    const res = await service.compareVersionsAndCommits('proj-1', makeCaller({ activeRoleId: 'PU-03' }), { ecsId: 'ecs-1' });

    expect(res.remoteStatus).toBe('AVAILABLE');
    expect(res.policyInvariant.remoteCommitsAutoAuthorizeVersions).toBe(false);
    expect(res.summary).toEqual({ added: 1, modified: 1, removed: 1, renamed: 1, totalFiles: 4 });
    expect(res.comparison?.files.find((f) => f.status === 'renamed')?.previousFilename).toBe('src/prevname.ts');

    const degraded = buildBaselineMocks({ compareThrows: true });
    const degradedRes = await degraded.service.compareVersionsAndCommits('proj-1', makeCaller(), {});
    expect(degradedRes.remoteStatus).toBe('DEGRADED');
    expect(degradedRes.remoteError).toContain('GitHub compare timeout');
  });

  it('expone matriz de trazabilidad bidireccional ECS ↔ RFC ↔ ECN ↔ Baseline ↔ Auditoría bajo aislamiento (GCS-08 / GCS-09)', async () => {
    const { service } = buildBaselineMocks({
      baselines: [{ id: 'bsl-1', code: 'BSL-2026-0001', version_label: 'v1.0.0', status: 'CONGELADA' }],
    });

    const trace = await service.getProjectTraceability('proj-1', makeCaller({ activeRoleId: 'PU-02' }), { ecsId: 'ecs-1' });
    expect(trace.matrices).toHaveLength(1);
    expect(trace.matrices[0].rfcs).toHaveLength(1);
    expect(trace.matrices[0].changeOrders).toHaveLength(1);
    expect(trace.matrices[0].baselines).toHaveLength(1);
    expect(trace.audits).toHaveLength(1);

    await expect(
      service.getProjectTraceability('proj-1', makeCaller({ activeRoleId: 'PU-01' }), {}),
    ).rejects.toThrow(ForbiddenException);
  });
});
