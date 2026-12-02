import { describe, expect, it } from 'vitest';
import { MethodologyCatalogService } from '../src/modules/projects/mimcp/catalog/methodology-catalog.service.js';
import { ProjectPlanGeneratorService } from '../src/modules/projects/mimcp/generator/project-plan-generator.service.js';
import type { ProjectMethodologySnapshotEntity } from '../src/modules/projects/mimcp/persistence/methodology-persistence.types.js';
import { buildDeliverablesDirectory } from '../src/modules/projects/deliverables/build-deliverables-directory.js';
import { buildSchedule, originalActivities, placeActivities } from '../src/modules/projects/planning/shared/schedule.js';
import type { ProjectEntity } from '../src/modules/projects/projects.repository.js';
import type { PlanningState, TeamConfigurationState } from '../src/modules/projects/project-planning.repository.js';

const catalog = new MethodologyCatalogService();
const generator = new ProjectPlanGeneratorService(catalog);

const baseProject: ProjectEntity = {
  id: 'b0000001-0000-0000-0000-000000000010',
  code: 'PRJ-DELIV-01',
  name: 'Portal TraceFlow',
  project_key: 'PDEL',
  description: 'Proyecto de prueba B5.1',
  client_name: 'Cliente Éxodo',
  organization_id: 'c0000001-0000-0000-0000-000000000001',
  status: 'BORRADOR',
  created_by: 'u-pm',
  manager_id: 'u-pm',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
};

function snapshotFor(code: 'CASCADA' | 'SCRUM' | 'SCRUMBAN' | 'DEVSECOPS' | 'SDD'): ProjectMethodologySnapshotEntity {
  const tpl = catalog.getTemplateByCode(code)!;
  const plan = generator.generatePlan({
    projectCode: baseProject.code,
    projectName: baseProject.name,
    templateId: tpl.id,
    startDate: '2027-01-04',
    estimatedTeamSize: 6,
    ...(code === 'SCRUM' ? { sprintDurationWeeks: 2, totalCyclesEstimated: 4 } : { totalDurationDays: 90 }),
  });
  return {
    id: `snap-${code.toLowerCase()}`,
    projectId: baseProject.id,
    templateId: tpl.id,
    snapshotVersion: 1,
    projectCode: baseProject.code,
    methodologyCode: tpl.code,
    planningModel: tpl.planningModel,
    parameters: plan.parameters,
    planSummary: plan.summary as unknown as Record<string, unknown>,
    phasesSnapshot: plan.phases,
    cyclesSnapshot: plan.cycles ?? null,
    milestonesSnapshot: plan.phases.flatMap((p) => p.milestones) as unknown as Record<string, unknown>[],
    deliverablesSnapshot: plan.deliverables as unknown as Record<string, unknown>[],
    suggestedEcsSnapshot: plan.suggestedEcs as unknown as Record<string, unknown>[],
    rolesSnapshot: tpl.roles as unknown as Record<string, unknown>[],
    wbsSnapshot: plan.wbs,
    scmGovernanceSnapshot: plan.scmGovernance as unknown as Record<string, unknown>,
    deterministicHash: plan.metadata.deterministicHash,
    createdBy: 'u-pm',
    createdAt: new Date('2026-12-01T00:00:00Z'),
    isCurrent: true,
  };
}

describe('H02-B5.1 buildDeliverablesDirectory', () => {
  it.each(['CASCADA', 'SCRUM', 'SCRUMBAN', 'DEVSECOPS', 'SDD'] as const)(
    'agrega entregables, fechas, hitos, actividades y RACI para %s en solo lectura',
    (code) => {
      const snapshot = snapshotFor(code);
      const schedule = buildSchedule({
        parameters: snapshot.parameters,
        phases: snapshot.phasesSnapshot,
        cycles: snapshot.cyclesSnapshot ?? undefined,
        wbs: snapshot.wbsSnapshot,
      });
      const rawActs = originalActivities(schedule);
      const placed = placeActivities(schedule, rawActs);
      if (!placed.ok) throw new Error(placed.error);
      const activities = [...placed.placed.values()];
      const planning: PlanningState = {
        snapshotId: snapshot.id,
        draft: null,
        confirmed: {
          id: 'plan-1',
          snapshotId: snapshot.id,
          baseVersion: 0,
          version: 1,
          activities,
          contentHash: 'a'.repeat(64),
          actorId: 'u-pm',
          updatedAt: '2026-12-01T00:00:00Z',
        },
      };
      const firstDeliv = snapshot.phasesSnapshot.flatMap((p) => p.deliverables)[0]!;
      const teamConfig: TeamConfigurationState = {
        snapshotId: snapshot.id,
        planningRevisionId: 'plan-1',
        draft: null,
        confirmed: {
          id: 'team-1',
          projectId: baseProject.id,
          snapshotId: snapshot.id,
          planningRevisionId: 'plan-1',
          baseVersion: 0,
          version: 1,
          config: {
            assignments: [
              {
                userId: 'u-pm',
                roleCodes: [],
                functionalTitle: 'PM',
                responsibilityIds: [],
                customResponsibility: '',
                activityCodes: [],
                deliverableLinks: [{ deliverableCode: firstDeliv.deliverableCode, raciRole: 'ACCOUNTABLE' }],
              },
              {
                userId: 'u-dev',
                roleCodes: ['PU-06'],
                functionalTitle: 'Dev',
                responsibilityIds: [],
                customResponsibility: '',
                activityCodes: [],
                deliverableLinks: [{ deliverableCode: firstDeliv.deliverableCode, raciRole: 'RESPONSIBLE' }],
              },
            ],
            invitations: [],
            coverage: {
              evaluationStatus: 'EVALUATED',
              pendingMandatoryResponsibilities: [],
              pendingDeliverables: [],
              coveredActivitiesCount: 0,
              totalActivitiesCount: activities.length,
            },
          },
          contentHash: 'b'.repeat(64),
          actorId: 'u-pm',
          updatedAt: '2026-12-01T00:00:00Z',
        },
        revalidation: { required: false, reasons: [] },
      };

      const result = buildDeliverablesDirectory({
        project: baseProject,
        completedSteps: [1, 2, 3],
        snapshot,
        planning,
        teamConfig,
        teamRoles: [],
        accounts: [
          {
            id: 'u-pm',
            code: 'USR-006',
            name: 'Jefe Proyecto',
            position: 'PM',
            profiles: ['PU-09'],
            accountActive: true,
            membershipActive: true,
            projectAssigned: true,
          },
          {
            id: 'u-dev',
            code: 'USR-010',
            name: 'Inés Torres',
            position: 'Dev',
            profiles: ['PU-06'],
            accountActive: true,
            membershipActive: true,
            projectAssigned: true,
          },
        ],
        officialPhases: [],
        officialMilestones: [],
        officialDeliverables: [],
        officialEcs: [
          {
            id: 'ecs-off-1',
            code: 'ECS-OFFICIAL-01',
            name: 'Código Núcleo',
            item_type: 'CODIGO_FUENTE',
            file_path: 'src/core',
            current_library: 'TRABAJO',
            current_version: '1.0.0',
            is_locked: false,
          },
        ],
        canConfigure: true,
      });

      expect(result.readOnly).toBe(true);
      expect(result.canConfigure).toBe(true);
      expect(result.sources.methodology.code).toBe(code);
      expect(result.sources.planning.status).toBe('CONFIRMED');
      expect(result.sources.team.status).toBe('CONFIRMED');
      expect(result.suggestedEcs.length).toBeGreaterThan(0);
      expect(result.officialEcs.map((e) => e.code)).toEqual(['ECS-OFFICIAL-01']);
      expect(result.milestonesCatalog.length).toBeGreaterThan(0);
      expect(result.activitiesCatalog.length).toBeGreaterThan(0);
      expect(result.teamParticipants.map((p) => p.code)).toEqual(['USR-006', 'USR-010']);
      expect(result.summary.total).toBeGreaterThanOrEqual(6);
      if (code === 'SCRUMBAN') {
        expect(result.summary.mandatory).toBe(5);
        expect(result.summary.optional).toBe(1);
      } else {
        expect(result.summary.mandatory).toBe(result.items.length);
      }
      if (code === 'CASCADA') {
        expect(result.items.some((item) => item.requirement === 'MANDATORY_BASELINE')).toBe(true);
        expect(result.items.some((item) => item.requirement === 'MANDATORY_GATE')).toBe(true);
      }
      const first = result.items[0]!;
      expect(first.activities.length).toBeGreaterThan(0);
      expect(first.raci.accountable[0]?.assignees.map((a) => a.code)).toContain('USR-006');
      expect(first.raci.responsible[0]?.assignees.map((a) => a.code)).toContain('USR-010');
    },
  );

  it('diferencia propuestas, obligatorios, opcionales, registros oficiales, inconsistencias y estado sin metodología', () => {
    const snapshot = snapshotFor('SCRUM');
    const delivMatched = snapshot.phasesSnapshot.flatMap((p) => p.deliverables)[0]!;
    // Inyectar un entregable complementario opcional (sin compuerta ni línea base) para verificar clasificación OPTIONAL
    snapshot.phasesSnapshot[0]!.deliverables.push({
      id: 'opt-deliv-1',
      deliverableCode: 'DEL-OPT-NOTES',
      deliverableName: 'Bitácora complementaria del equipo',
      description: 'Registro opcional',
      phaseCode: snapshot.phasesSnapshot[0]!.phaseCode,
      candidateEcsType: 'DOCUMENTO',
      suggestedPath: 'docs/BITACORA.md',
      isBaselineItem: false,
      estimatedDueDate: snapshot.phasesSnapshot[0]!.endDate,
      responsibleRole: delivMatched.responsibleRole,
      raci: delivMatched.raci,
    });
    const resultWithMethod = buildDeliverablesDirectory({
      project: baseProject,
      completedSteps: [1],
      snapshot,
      planning: null,
      teamConfig: null,
      teamRoles: [],
      accounts: [
        {
          id: 'u-inactive',
          code: 'USR-INACT',
          name: 'Usuario Suspendido',
          position: 'QA',
          profiles: ['PU-07'],
          accountActive: false,
          membershipActive: true,
          projectAssigned: true,
        },
      ],
      officialPhases: [],
      officialMilestones: [],
      officialDeliverables: [
        {
          id: 'off-1',
          project_id: baseProject.id,
          phase_id: null,
          milestone_id: null,
          code: delivMatched.deliverableCode,
          name: delivMatched.deliverableName,
          description: 'Oficial enlazado',
          expected_type: 'TECHNICAL_DOCUMENT',
          status: 'ACCEPTED',
          responsible_user_id: 'u-inactive',
          target_date: '2028-12-31',
          associated_ecs_id: null,
          created_at: '2026-12-01T00:00:00Z',
          updated_at: '2026-12-01T00:00:00Z',
        },
        {
          id: 'off-2',
          project_id: baseProject.id,
          phase_id: null,
          milestone_id: 'ms-missing',
          code: 'ENT-LEGACY-99',
          name: 'Acta heredada sin plantilla',
          description: 'Registro oficial previo',
          expected_type: 'TECHNICAL_DOCUMENT',
          status: 'PENDING',
          responsible_user_id: null,
          target_date: '2026-12-15',
          associated_ecs_id: null,
          created_at: '2026-12-01T00:00:00Z',
          updated_at: '2026-12-01T00:00:00Z',
        },
      ],
    });

    expect(resultWithMethod.globalIssues.map((g) => g.code)).toEqual(
      expect.arrayContaining(['NO_CONFIRMED_PLANNING', 'NO_CONFIRMED_TEAM', 'OFFICIAL_OUTSIDE_SNAPSHOT']),
    );
    const matched = resultWithMethod.items.find((i) => i.code === delivMatched.deliverableCode)!;
    expect(matched.origin).toBe('OFFICIAL_MATCHED');
    expect(matched.officialRecord?.status).toBe('ACCEPTED');
    expect(matched.inconsistencies.length).toBeGreaterThanOrEqual(2);

    const optionalItem = resultWithMethod.items.find((i) => i.code === 'DEL-OPT-NOTES')!;
    expect(optionalItem.requirement).toBe('OPTIONAL');
    expect(optionalItem.isMandatory).toBe(false);
    expect(resultWithMethod.summary.optional).toBe(1);

    const officialOnly = resultWithMethod.items.find((i) => i.code === 'ENT-LEGACY-99')!;
    expect(officialOnly.origin).toBe('OFFICIAL_ONLY');
    expect(officialOnly.requirement).toBe('UNCLASSIFIED_OFFICIAL');
    expect(officialOnly.inconsistencies.length).toBeGreaterThanOrEqual(2);

    const noMethod = buildDeliverablesDirectory({
      project: baseProject,
      completedSteps: [1],
      snapshot: null,
      planning: null,
      teamConfig: null,
      teamRoles: [],
      accounts: [],
      officialPhases: [],
      officialMilestones: [],
      officialDeliverables: [],
    });
    expect(noMethod.sources.methodology.status).toBe('MISSING');
    expect(noMethod.globalIssues.some((g) => g.code === 'NO_METHODOLOGY')).toBe(true);
    expect(noMethod.items).toEqual([]);
  });
});
