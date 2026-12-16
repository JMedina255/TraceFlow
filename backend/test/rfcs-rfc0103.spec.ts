import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  PreconditionFailedException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../src/common/types/index.js';
import { RfcsService } from '../src/modules/rfcs/rfcs.service.js';

function makeCaller(role: AuthenticatedUser['activeRoleId'], id: string, code: string): AuthenticatedUser {
  return {
    id,
    code,
    username: code.toLowerCase(),
    email: `${code.toLowerCase()}@traceflow.local`,
    fullName: `Actor ${code}`,
    organization: 'TraceFlow',
    position: role,
    activeRoleId: role,
    allowedRoleIds: [role],
    assignedProjectIds: ['proj-1', 'PRJ-01'],
    canCreateProjects: role === 'PU-09',
  };
}

function buildMocks(overrides: {
  rfcStatus?: string;
  classification?: string;
  requestedBy?: string;
  existingImpact?: any;
  existingKeys?: any[];
  existingVotes?: any[];
  existingResolution?: any;
  eligibleMembersCount?: number;
} = {}) {
  const rfcRow: any = {
    id: 'rfc-1',
    code: 'RFC-2026-0001',
    project_id: 'proj-1',
    project_code: 'PRJ-01',
    target_ecs_id: 'ecs-1',
    target_ecs_code: 'SRC-AUTH-01',
    title: 'Endurecimiento rotación JWT',
    description: 'Actualizar rotación y expiración estricta de tokens.',
    justification: 'Cumplimiento auditoría seguridad corporativa.',
    priority: 'ALTA',
    classification: overrides.classification ?? 'PENDIENTE',
    status: overrides.rfcStatus ?? 'REGISTRADA',
    requested_by: overrides.requestedBy ?? 'usr-req',
    requester_code: 'USR-REQ',
    created_at: '2026-12-16T10:00:00Z',
    updated_at: '2026-12-16T10:00:00Z',
  };

  const votes = [...(overrides.existingVotes ?? [])];
  const authKeys = [...(overrides.existingKeys ?? [])];
  const impact = overrides.existingImpact ?? null;
  let resolution = overrides.existingResolution ?? null;
  const memberCount = overrides.eligibleMembersCount ?? 2;

  const rfcsRepo = {
    findByIdOrCode: vi.fn(async () => ({ ...rfcRow })),
    findEcsByIdOrCode: vi.fn(async (id: string) => ({
      id,
      project_id: 'proj-1',
      project_code: 'PRJ-01',
      code: 'SRC-AUTH-01',
      name: 'Auth',
      item_type: 'CODIGO_FUENTE',
      current_library: 'MAESTRA',
      current_version: '1.0.0',
    })),
    findWorkflowDetails: vi.fn(async () => ({
      impactAssessment: impact,
      minorAuthorizations: authKeys,
      ccb: {
        session: { id: 'ses-1', rfc_id: 'rfc-1', resolution_code: 'SES-CCB-1', decision: 'EN_DELIBERACION' },
        votes,
        tally: {
          approve: votes.filter((v) => v.decision === 'APROBAR').length,
          reject: votes.filter((v) => v.decision === 'RECHAZAR').length,
          abstain: votes.filter((v) => v.decision === 'ABSTENERSE').length,
          total: votes.length,
        },
        resolution,
        eligibleMembers: Array.from({ length: memberCount }, (_, idx) => ({ id: `ccb-${idx}`, code: `C${idx}`, fullName: `CCB ${idx}` })),
        requiredQuorum: Math.max(1, Math.min(2, memberCount || 1)),
      },
      history: [],
    })),
    updateChangeRequest: vi.fn(async (_id: string, patch: any) => {
      if (patch.status) rfcRow.status = patch.status;
      if (patch.classification) rfcRow.classification = patch.classification;
      return { ...rfcRow };
    }),
    insertImpactAssessment: vi.fn(async (d: any) => d),
    insertChangeAuthorization: vi.fn(async (d: any) => {
      const row = {
        id: d.id,
        rfc_id: d.rfcId,
        authorizer_role: d.authorizerRole,
        authorizer_role_id: d.authorizerRoleId,
        authorizer_user_id: d.authorizerUserId,
        decision: d.decision,
        justification: d.justification,
      };
      authKeys.push(row);
      return row;
    }),
    findChangeAuthorizationsByRfc: vi.fn(async () => authKeys),
    ensureCcbDeliberationSession: vi.fn(async () => ({ id: 'ses-1' })),
    insertCcbVote: vi.fn(async (d: any) => {
      const row = { id: d.id, resolution_id: d.resolutionId, rfc_id: d.rfcId, voter_user_id: d.voterUserId, decision: d.decision, justification: d.justification };
      votes.push(row);
      return row;
    }),
    insertCcbFinalResolution: vi.fn(async (d: any) => {
      resolution = { id: d.id, resolution_code: d.resolutionCode, decision: d.decision };
      return resolution;
    }),
  };

  const projectsRepo = {
    findByIdOrCode: vi.fn(async () => ({
      id: 'proj-1',
      code: 'PRJ-01',
      organization_id: 'org-1',
      status: 'ACTIVO',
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
  };

  const githubRepo = {
    findByProjectId: vi.fn(async () => ({ id: 'ghi-1', installation_id: 1, validation_status: 'VALIDATED' })),
    findInstallationByOrgAndId: vi.fn(async () => ({ id: 'inst-1', status: 'ACTIVE' })),
    hasGitHubConfigRevisions: vi.fn(async () => true),
    findGitConfigRevisions: vi.fn(async () => ({ confirmed: { githubIntegrationId: 'ghi-1' } })),
    hasLiveGitConfigConfirmation: vi.fn(async () => true),
  };

  const orgRepo = {
    findMember: vi.fn(async () => ({ status: 'ACTIVE' })),
  };

  const db = {
    getDatabaseMode: vi.fn(() => 'postgres'),
    transaction: vi.fn(async (fn: (client: unknown) => Promise<unknown>) => fn({ tx: true })),
  };

  const auditService = { logEvent: vi.fn(async () => ({ id: 'aud-1' })) };

  const service = new RfcsService(
    rfcsRepo as any,
    projectsRepo as any,
    auditService as any,
    orgRepo as any,
    db as any,
    githubRepo as any,
    planningRepo as any,
  );

  return { service, rfcsRepo, rfcRow, auditService };
}

describe('RfcsService — RFC-01..RFC-03 Control de Cambios', () => {
  it('CU-05 y CU-04.1: PU-02 observa, PU-01 subsana y PU-02 admite hacia CLASIFICADA con auditoría SHA-256', async () => {
    const { service, rfcRow, auditService } = buildMocks({ rfcStatus: 'REGISTRADA' });
    const gestor = makeCaller('PU-02', 'usr-pu02', 'USR-002');
    const req = makeCaller('PU-01', 'usr-req', 'USR-REQ');

    await expect(
      service.reviewRfc('rfc-1', { decision: 'ADMIT' }, req),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.reviewRfc('rfc-1', { decision: 'OBSERVE', notes: 'corta' }, gestor),
    ).rejects.toThrow(BadRequestException);

    const observed = await service.reviewRfc(
      'rfc-1',
      { decision: 'OBSERVE', notes: 'Adjuntar evidencia técnica y alcance exacto de tokens.' },
      gestor,
    );
    expect(observed.status).toBe('EN_SUBSANACION');

    await expect(
      service.reviewRfc('rfc-1', { decision: 'ADMIT' }, gestor),
    ).rejects.toThrow(ConflictException);

    const resubmitted = await service.resubmitRfc(
      'rfc-1',
      { title: 'Endurecimiento rotación JWT con evidencia', notes: 'Se precisó alcance y evidencia técnica.' },
      req,
    );
    expect(resubmitted.status).toBe('REGISTRADA');

    const admitted = await service.reviewRfc('rfc-1', { decision: 'ADMIT', notes: 'Completa y pertinente.' }, gestor);
    expect(admitted.status).toBe('CLASIFICADA');
    expect(rfcRow.status).toBe('CLASIFICADA');
    expect(auditService.logEvent).toHaveBeenCalledTimes(3);
  });

  it('CU-06: PU-03 emite Análisis Técnico de Impacto, bloquea auto-evaluación SoD-01 y transiciona a EN_EVALUACION', async () => {
    const { service } = buildMocks({ rfcStatus: 'CLASIFICADA', requestedBy: 'usr-arch' });
    await expect(
      service.submitImpactAssessment(
        'rfc-1',
        {
          classification: 'CAMBIO_MENOR',
          architectureImpact: 'Impacto localizado en el validador de tokens JWT.',
          affectedEcsIds: ['ecs-1'],
          effortHours: 8,
          estimatedCost: 400,
          estimatedDays: 2,
          technicalRisk: 'BAJO',
        },
        makeCaller('PU-03', 'usr-arch', 'USR-003'),
      ),
    ).rejects.toThrow(ForbiddenException);

    const valid = buildMocks({ rfcStatus: 'CLASIFICADA', requestedBy: 'usr-req' });
    const assessed = await valid.service.submitImpactAssessment(
      'rfc-1',
      {
        classification: 'CAMBIO_MENOR',
        architectureImpact: 'Impacto controlado en servicio de tokens sin cambio de contrato.',
        affectedEcsIds: ['ecs-1'],
        effortHours: 10,
        estimatedCost: 550,
        estimatedDays: 2,
        technicalRisk: 'BAJO',
        scopeAffected: false,
      },
      makeCaller('PU-03', 'usr-arch', 'USR-003'),
    );
    expect(assessed.classification).toBe('CAMBIO_MENOR');
    expect(assessed.status).toBe('EN_EVALUACION');
  });

  it('CU-30 Doble Llave: exige dos identidades físicas distintas PU-02 + PU-03 y bloquea firma repetida', async () => {
    const { service } = buildMocks({
      rfcStatus: 'EN_EVALUACION',
      classification: 'CAMBIO_MENOR',
      existingImpact: { id: 'ia-1', classification: 'CAMBIO_MENOR' },
    });

    const firstKeyActor = makeCaller('PU-02', 'usr-dual', 'USR-DUAL');
    const step1 = await service.submitMinorAuthorization(
      'rfc-1',
      { decision: 'APROBADO', justification: 'Aprobación de gestión conforme a alcance menor.' },
      firstKeyActor,
    );
    expect(step1.status).toBe('EN_EVALUACION');

    // Misma persona física con perfil PU-03 bloqueada por ADR-005 / CU-30
    await expect(
      service.submitMinorAuthorization(
        'rfc-1',
        { decision: 'APROBADO', justification: 'Intento segunda llave por misma persona física.' },
        makeCaller('PU-03', 'usr-dual', 'USR-DUAL'),
      ),
    ).rejects.toThrow(ForbiddenException);

    const step2 = await service.submitMinorAuthorization(
      'rfc-1',
      { decision: 'APROBADO', justification: 'Aprobación técnica de arquitectura conforme.' },
      makeCaller('PU-03', 'usr-arch', 'USR-003'),
    );
    expect(step2.status).toBe('AUTORIZADA');
  });

  it('CU-07 CCB Cambio Mayor: impide voto duplicado, exige quórum y formaliza resolución AUTORIZADA/RECHAZADA', async () => {
    const { service } = buildMocks({
      rfcStatus: 'EN_EVALUACION',
      classification: 'CAMBIO_MAYOR',
      existingImpact: { id: 'ia-2', classification: 'CAMBIO_MAYOR' },
      eligibleMembersCount: 2,
    });

    const ccb1 = makeCaller('PU-04', 'usr-ccb-1', 'USR-CCB1');
    const ccb2 = makeCaller('PU-04', 'usr-ccb-2', 'USR-CCB2');

    await service.castCcbVote('rfc-1', { decision: 'APROBAR', justification: 'Conforme en seguridad.' }, ccb1);

    await expect(
      service.castCcbVote('rfc-1', { decision: 'RECHAZAR', justification: 'Intento voto doble.' }, ccb1),
    ).rejects.toThrow(ConflictException);

    // Quórum insuficiente (1/2)
    await expect(
      service.resolveCcb('rfc-1', { decision: 'AUTORIZADA', observations: 'Resolución anticipada.' }, ccb1),
    ).rejects.toThrow(PreconditionFailedException);

    await service.castCcbVote('rfc-1', { decision: 'APROBAR', justification: 'Viable operativamente.' }, ccb2);

    const resolved = await service.resolveCcb(
      'rfc-1',
      { decision: 'AUTORIZADA', observations: 'Aprobado por unanimidad del comité CCB.' },
      ccb1,
    );
    expect(resolved.status).toBe('AUTORIZADA');
  });
});
