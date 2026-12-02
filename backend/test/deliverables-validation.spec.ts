import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  evaluateDeliverablesRevalidation,
  validateAndNormalizeDeliverablesConfig,
  type DeliverableConfigItem,
} from '../src/modules/projects/deliverables/validate-deliverables.js';
import type { ProjectMethodologySnapshotEntity } from '../src/modules/projects/mimcp/persistence/methodology-persistence.types.js';
import type { PlanningState } from '../src/modules/projects/project-planning.repository.js';
import type { ProjectEntity } from '../src/modules/projects/projects.repository.js';
import type { ProjectDirectoryAccount } from '../src/modules/users/users.repository.js';

const orgId = '10000000-0000-4000-8000-000000000001';
const projectId = '20000000-0000-4000-8000-000000000001';
const snapshotId = '30000000-0000-4000-8000-000000000001';
const planningRevId = '40000000-0000-4000-8000-000000000001';
const teamRevId = '50000000-0000-4000-8000-000000000001';
const managerId = '60000000-0000-4000-8000-000000000006';
const devId = '60000000-0000-4000-8000-000000000010';
const adminPu08Id = '60000000-0000-4000-8000-000000000008';
const officialEcsId = '70000000-0000-4000-8000-000000000001';
const officialDelivId = '80000000-0000-4000-8000-000000000001';

const project: ProjectEntity = {
  id: projectId,
  code: 'PRJ-B53',
  project_key: 'PRJB53',
  name: 'Proyecto B53',
  description: 'Prueba unitaria B53',
  client_name: 'Exodo',
  status: 'BORRADOR',
  organization_id: orgId,
  manager_id: managerId,
  created_by: managerId,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
};

const snapshot = {
  id: snapshotId,
  projectId,
  templateId: 'tpl-1',
  templateVersion: '1.0.0',
  methodologyCode: 'DEVSECOPS',
  planningModel: 'CONTINUOUS_FLOW',
  snapshotVersion: 1,
  deterministicHash: 'a'.repeat(64),
  parameters: { startDate: '2027-01-04', endDate: '2027-03-31' },
  phasesSnapshot: [
    {
      phaseCode: 'FASE-1',
      phaseName: 'Modelado',
      sequenceOrder: 1,
      startDate: '2027-01-04',
      endDate: '2027-02-01',
      milestones: [
        {
          milestoneCode: 'M-GATE-1',
          milestoneName: 'Compuerta',
          targetDate: '2027-02-01',
          isFormalGate: true,
          requiredDeliverables: ['DEL-GATE'],
        },
      ],
      deliverables: [
        {
          deliverableCode: 'DEL-GATE',
          deliverableName: 'Documento Compuerta',
          description: 'Obligatorio',
          phaseCode: 'FASE-1',
          isBaselineItem: true,
          candidateEcsType: 'DOCUMENTO',
          suggestedPath: 'docs/gate.md',
          estimatedDueDate: '2027-01-25',
          responsibleRole: 'DEV',
          raci: { accountable: 'PM', responsible: ['DEV'], consulted: [], informed: [] },
        },
      ],
    },
  ],
  wbsSnapshot: [
    {
      code: 'ACT-1',
      name: 'Redactar compuerta',
      phaseCode: 'FASE-1',
      deliverableCode: 'DEL-GATE',
      durationDays: 5,
      effortHours: 20,
      isCriticalPath: true,
      dependsOn: [],
    },
  ],
  deliverablesSnapshot: [],
  rolesSnapshot: [],
  suggestedEcsSnapshot: [],
  cyclesSnapshot: null,
  createdAt: '2026-12-01T00:00:00Z',
} as unknown as ProjectMethodologySnapshotEntity;

const planning: PlanningState = {
  snapshotId,
  draft: null,
  confirmed: {
    id: planningRevId,
    snapshotId,
    baseVersion: 0,
    version: 1,
    activities: [
      {
        code: 'ACT-1',
        name: 'Redactar compuerta',
        phaseCode: 'FASE-1',
        deliverableCode: 'DEL-GATE',
        requestedStart: 0,
        duration: 5,
        dependencies: [],
        start: 20822,
        end: 20826,
      },
    ],
    contentHash: 'b'.repeat(64),
    actorId: managerId,
    updatedAt: '2026-12-01T00:00:00Z',
  },
};

const accounts: ProjectDirectoryAccount[] = [
  {
    id: managerId,
    code: 'USR-006',
    name: 'PM',
    position: 'Jefe',
    accountActive: true,
    membershipActive: true,
    projectAssigned: true,
    profiles: ['PU-09'],
  },
  {
    id: devId,
    code: 'USR-010',
    name: 'Dev',
    position: 'Ingeniero',
    accountActive: true,
    membershipActive: true,
    projectAssigned: true,
    profiles: ['PU-06'],
  },
  {
    id: adminPu08Id,
    code: 'USR-008',
    name: 'Admin',
    position: 'Admin',
    accountActive: true,
    membershipActive: true,
    projectAssigned: false,
    profiles: ['PU-08'],
  },
];

const officialEcs = [
  {
    id: officialEcsId,
    code: 'ECS-CORE',
    name: 'Núcleo existente',
    item_type: 'CODIGO_FUENTE',
    file_path: 'src/core/index.ts',
    current_library: 'TRABAJO',
    current_version: '1.0.0',
    is_locked: false,
  },
];

const officialDeliverables = [
  {
    id: officialDelivId,
    project_id: projectId,
    code: 'DEL-LEGACY',
    name: 'Legado',
    expected_type: 'SOFTWARE_RELEASE' as const,
    status: 'PENDING' as const,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
  },
];

function validItem(overrides: Partial<DeliverableConfigItem> = {}): DeliverableConfigItem {
  return {
    key: 'SNAPSHOT_PROPOSAL:DEL-GATE',
    code: 'DEL-GATE',
    name: 'Documento Compuerta',
    description: 'Obligatorio',
    origin: 'SNAPSHOT_PROPOSAL',
    requirement: 'MANDATORY_GATE',
    isMandatory: true,
    ecsType: 'DOCUMENTO',
    phaseCode: 'FASE-1',
    dueDate: '2027-01-25',
    suggestedPath: 'docs/gate.md',
    milestoneCodes: ['M-GATE-1'],
    activityCodes: ['ACT-1'],
    accountableUserId: managerId,
    responsibleUserId: devId,
    ecsMode: 'NEW_CANDIDATE',
    ecsCode: 'ECS-GATE',
    ecsName: 'ECS Compuerta',
    ecsItemType: 'DOCUMENTO',
    ecsPath: 'docs/gate/',
    officialEcsId: null,
    officialDeliverableId: null,
    ...overrides,
  };
}

describe('validateAndNormalizeDeliverablesConfig y evaluateDeliverablesRevalidation', () => {
  it('normaliza configuración válida, preserva ECS oficiales y calcula SHA-256 determinista', () => {
    const teamConfig = {
      snapshotId,
      planningRevisionId: planningRevId,
      draft: null,
      confirmed: {
        id: teamRevId,
        projectId,
        snapshotId,
        planningRevisionId: planningRevId,
        baseVersion: 0,
        version: 1,
        config: {
          assignments: [{
            userId: devId, roleCodes: ['PU-06' as const], functionalTitle: '', responsibilityIds: [],
            customResponsibility: '', activityCodes: ['ACT-1'], deliverableLinks: [],
          }],
          invitations: [],
          coverage: {
            evaluationStatus: 'EVALUATED' as const,
            pendingMandatoryResponsibilities: [],
            pendingDeliverables: [],
            coveredActivitiesCount: 1,
            totalActivitiesCount: 1,
          },
        },
        contentHash: 'c'.repeat(64),
        actorId: managerId,
        updatedAt: '2026-12-01T00:00:00Z',
      },
      revalidation: { required: false, reasons: [] },
    };

    const customOfficial = validItem({
      key: 'OFFICIAL_ONLY:DEL-LEGACY',
      code: 'DEL-LEGACY',
      name: 'Legado',
      origin: 'OFFICIAL_ONLY',
      requirement: 'UNCLASSIFIED_OFFICIAL',
      isMandatory: false,
      milestoneCodes: [],
      activityCodes: [],
      ecsMode: 'OFFICIAL',
      officialEcsId,
      officialDeliverableId: officialDelivId,
      ecsCode: 'WRONG-CLIENT-CODE',
      ecsName: 'Tampered',
      ecsItemType: 'DOCUMENTO',
      ecsPath: 'tampered/path',
    });

    const first = validateAndNormalizeDeliverablesConfig({
      project, snapshot, planning, teamConfig, teamRoles: [], accounts,
      officialPhases: [], officialMilestones: [], officialDeliverables, officialEcs,
      items: [customOfficial, validItem()],
    });
    const second = validateAndNormalizeDeliverablesConfig({
      project, snapshot, planning, teamConfig, teamRoles: [], accounts,
      officialPhases: [], officialMilestones: [], officialDeliverables, officialEcs,
      items: [validItem(), customOfficial],
    });

    expect(first.hash).toBe(second.hash);
    expect(first.config.summary.officialEcsCount).toBe(1);
    const syncedLegacy = first.config.items.find(i => i.code === 'DEL-LEGACY');
    expect(syncedLegacy?.ecsCode).toBe('ECS-CORE');
    expect(syncedLegacy?.ecsPath).toBe('src/core/index.ts');
  });

  it('bloquea degradación de compuertas, colisiones con ECS oficial, PU-08 y aislamiento externo', () => {
    const baseArgs = {
      project, snapshot, planning, teamConfig: null, teamRoles: [], accounts,
      officialPhases: [], officialMilestones: [], officialDeliverables, officialEcs,
    };

    expect(() => validateAndNormalizeDeliverablesConfig({
      ...baseArgs,
      items: [validItem({ requirement: 'OPTIONAL', isMandatory: false })],
    })).toThrow(BadRequestException);

    expect(() => validateAndNormalizeDeliverablesConfig({
      ...baseArgs,
      items: [validItem({ dueDate: '2027-02-15' })],
    })).toThrow(BadRequestException);

    expect(() => validateAndNormalizeDeliverablesConfig({
      ...baseArgs,
      items: [validItem({ ecsPath: 'src/core/index.ts', ecsCode: 'ECS-OTRO' })],
    })).toThrow(BadRequestException);

    expect(() => validateAndNormalizeDeliverablesConfig({
      ...baseArgs,
      items: [validItem({ accountableUserId: adminPu08Id })],
    })).toThrow(ForbiddenException);

    expect(() => validateAndNormalizeDeliverablesConfig({
      ...baseArgs,
      items: [validItem({ responsibleUserId: '99999999-0000-4000-8000-000000000999' })],
    })).toThrow(ForbiddenException);

    expect(() => validateAndNormalizeDeliverablesConfig({
      ...baseArgs,
      items: [validItem(), validItem({
        key: 'CUSTOM:1', code: 'DEL-2', origin: 'CUSTOM', ecsMode: 'OFFICIAL',
        officialEcsId: '99999999-0000-4000-8000-000000000888', milestoneCodes: [], activityCodes: [],
      })],
    })).toThrow(NotFoundException);
  });

  it('detecta revalidación ante cambios metodológicos, planificación, equipo o ECS oficial eliminado', () => {
    const { config } = validateAndNormalizeDeliverablesConfig({
      project, snapshot, planning, teamConfig: null, teamRoles: [], accounts,
      officialPhases: [], officialMilestones: [], officialDeliverables, officialEcs,
      items: [validItem()],
    });

    const rev = evaluateDeliverablesRevalidation({
      confirmed: {
        snapshotId,
        planningRevisionId: planningRevId,
        teamRevisionId: teamRevId,
        config,
      },
      currentSnapshot: snapshot,
      currentPlanningRevisionId: '40000000-0000-4000-8000-000000000002',
      currentTeamRevisionId: '50000000-0000-4000-8000-000000000002',
      accounts: accounts.filter(a => a.id !== devId),
      teamRoles: [],
      activeTeamRev: null,
      officialEcs,
      managerId,
    });

    expect(rev.required).toBe(true);
    expect(rev.reasons.length).toBeGreaterThanOrEqual(3);
  });
});
