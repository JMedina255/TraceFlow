import 'reflect-metadata';
import { ForbiddenException, PreconditionFailedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter.js';
import type { AuthenticatedUser } from '../src/common/types/index.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { OrganizationsRepository } from '../src/modules/organizations/organizations.repository.js';
import { ProjectsRepository } from '../src/modules/projects/projects.repository.js';
import { RfcsRepository } from '../src/modules/rfcs/rfcs.repository.js';
import { RfcsService } from '../src/modules/rfcs/rfcs.service.js';
import { DatabaseService } from '../src/database/database.service.js';

describe('ACT-07 / ACT-09 · Filtros de error estructurados y salvaguarda DA-04', () => {
  it('HttpExceptionFilter preserva code, impediments y checks en HTTP 412 sin exponer internos', () => {
    const filter = new HttpExceptionFilter();
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({ url: '/api/v1/projects/PRJ-001/activate' }),
      }),
    } as any;

    filter.catch(
      new PreconditionFailedException({
        code: 'PROJECT_ACTIVATION_PRECONDITIONS_FAILED',
        message: 'Precondiciones pendientes.',
        impediments: [{ key: 'webhook', label: 'Webhook RN-12', code: 'GITHUB_WEBHOOK_NOT_CONFIGURED' }],
      }),
      host,
    );

    expect(status).toHaveBeenCalledWith(412);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 412,
        message: 'Precondiciones pendientes.',
        code: 'PROJECT_ACTIVATION_PRECONDITIONS_FAILED',
        impediments: expect.arrayContaining([
          expect.objectContaining({ key: 'webhook', code: 'GITHUB_WEBHOOK_NOT_CONFIGURED' }),
        ]),
      }),
    );
  });

  it('RfcsService bloquea en modo PostgreSQL proyectos ACTIVO sin integración GitHub o sin DA-04, y rechaza bypass fuera de test', async () => {
    const db = new DatabaseService('postgres');
    const authRepo = new AuthRepository(db);
    const orgRepo = new OrganizationsRepository(db, authRepo);
    const projectsRepo = new ProjectsRepository(db);
    const rfcsRepo = new RfcsRepository(db);
    const auditService = new AuditService(db);
    vi.spyOn(auditService, 'logEvent').mockResolvedValue({
      id: 'aud-mock',
      sequenceNumber: 1,
      eventCode: 'EVT-RFC-CREATED',
      currLogHash: 'hash',
      prevLogHash: '0'.repeat(64),
    } as any);

    const project = {
      id: 'b0000001-0000-0000-0000-000000000099',
      code: 'PRJ-DA04-TEST',
      project_key: 'DA04-TST',
      name: 'Proyecto DA-04 Test',
      description: '',
      client_name: 'Cliente',
      status: 'ACTIVO',
      organization_id: 'c0000001-0000-0000-0000-000000000001',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    vi.spyOn(projectsRepo, 'findByIdOrCode').mockResolvedValue(project as any);
    vi.spyOn(orgRepo, 'findMember').mockResolvedValue({
      id: 'm-1',
      organization_id: project.organization_id,
      user_id: 'a0000001-0000-0000-0000-000000000001',
      role_in_org: 'OWNER',
      status: 'ACTIVE',
      joined_at: new Date().toISOString(),
    });
    vi.spyOn(rfcsRepo, 'findEcsByIdOrCode').mockResolvedValue({
      id: 'c0000001-0000-0000-0000-000000000001',
      project_id: project.id,
      code: 'ECS-TEST',
      name: 'ECS Test',
      item_type: 'CODIGO_FUENTE',
      current_library: 'TRABAJO',
      current_version: '1.0.0',
    });
    vi.spyOn(rfcsRepo, 'getNextCode').mockResolvedValue('RFC-2026-9999');
    vi.spyOn(rfcsRepo, 'create').mockImplementation(async (entity) => entity);

    const caller: AuthenticatedUser = {
      id: 'a0000001-0000-0000-0000-000000000001',
      code: 'USR-001',
      username: 'jmedina',
      email: 'jmedina@exodo.pe',
      fullName: 'Joan Medina',
      organization: 'ÉXODO S.A.C.',
      position: 'Solicitante',
      activeRoleId: 'PU-01',
      allowedRoleIds: ['PU-01'],
      assignedProjectIds: [project.id],
    };

    const payload = {
      projectId: project.code,
      targetEcsId: 'ECS-TEST',
      title: 'Prueba de salvaguarda DA-04 estricta',
      description: 'Descripción suficientemente larga para validación.',
      justification: 'Justificación suficientemente larga para validación.',
      priority: 'MEDIA' as const,
    };

    const mockGitHubRepo = {
      findByProjectId: vi.fn().mockResolvedValue({
        id: 'gh-1',
        project_id: project.id,
        installation_id: 187993171,
        validation_status: 'VALIDATED',
      }),
      findInstallationByOrgAndId: vi.fn().mockResolvedValue({
        id: 'inst-1',
        organization_id: project.organization_id,
        installation_id: 187993171,
        status: 'ACTIVE',
      }),
      hasGitHubConfigRevisions: vi.fn().mockResolvedValue(true),
      findGitConfigRevisions: vi.fn().mockResolvedValue({
        confirmed: { id: 'rev-1', projectId: project.id, githubIntegrationId: 'gh-1', contentHash: 'abc' },
      }),
      hasLiveGitConfigConfirmation: vi.fn().mockResolvedValue(true),
    } as any;

    const mockPlanningRepo = {
      findSetupByProjectId: vi.fn().mockResolvedValue({
        id: 'setup-1',
        project_id: project.id,
        wizard_completed: false,
        validation_completed: true,
        github_completed: true,
        draft_payload: {},
      }),
    } as any;

    const service = new RfcsService(
      rfcsRepo,
      projectsRepo,
      auditService,
      orgRepo,
      db,
      mockGitHubRepo,
      mockPlanningRepo,
    );

    // Sin da04Confirmed / wizard_completed -> rechazado 403
    await expect(service.createRfc(payload, caller)).rejects.toThrow(ForbiddenException);

    // En NODE_ENV=development, ALLOW_MOCK_GITHUB_ACTIVATION=true NO debe saltar DA-04
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ALLOW_MOCK_GITHUB_ACTIVATION', 'true');
    try {
      await expect(service.createRfc(payload, caller)).rejects.toThrow(ForbiddenException);
    } finally {
      vi.unstubAllEnvs();
    }

    // Con integración UNLINKED -> rechazado incluso si setup estuviera completo
    mockPlanningRepo.findSetupByProjectId.mockResolvedValue({
      id: 'setup-1',
      project_id: project.id,
      wizard_completed: true,
      validation_completed: true,
      github_completed: true,
      draft_payload: { da04: { da04Confirmed: true } },
    });
    mockGitHubRepo.findByProjectId.mockResolvedValueOnce({
      id: 'gh-1',
      project_id: project.id,
      installation_id: 187993171,
      validation_status: 'UNLINKED',
    });
    await expect(service.createRfc(payload, caller)).rejects.toThrow(/UNLINKED|no dispone de una integración GitHub validada/i);

    // Con estado ACTIVO + VALIDATED + ACTIVE installation + live confirmation + DA-04 -> PERMITIDO
    const created = await service.createRfc(payload, caller);
    expect(created.status).toBe('REGISTRADA');
    expect(created.code).toBe('RFC-2026-9999');
  });
});
