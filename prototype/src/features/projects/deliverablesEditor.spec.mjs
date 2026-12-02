import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyEcsSuggestionsToAll,
  createCustomDeliverableDraft,
  createInitialDeliverablesDraft,
  hasDeliverablesDraftChanges,
  hydrateDeliverablesFromRevision,
  isValidRepoPath,
  serializeDeliverablesDraftPayload,
  suggestEcsForDeliverable,
  validateDeliverablesDraft,
} from './deliverablesEditor.ts';

function makeDirectoryData(code = 'DEVSECOPS', withMethod = true) {
  return {
    project: { id: 'p-1', code: 'PRJ-B52', name: 'Demo', status: 'BORRADOR' },
    completedSteps: [1, 2, 3],
    readOnly: true,
    canConfigure: true,
    sources: {
      methodology: withMethod
        ? { status: 'CONFIRMED', snapshotId: 's-1', code, version: 1, planningModel: 'CONTINUOUS_FLOW', startDate: '2027-01-04', endDate: '2027-03-31' }
        : { status: 'MISSING', snapshotId: null, code: null, version: null, planningModel: null, startDate: null, endDate: null },
      planning: { status: withMethod ? 'CONFIRMED' : 'MISSING', revisionId: withMethod ? 'pl-1' : null, version: withMethod ? 1 : null, activityCount: withMethod ? 2 : 0 },
      team: { status: withMethod ? 'CONFIRMED' : 'MISSING', revisionId: withMethod ? 'tm-1' : null, version: withMethod ? 1 : null, revalidationRequired: false, revalidationReasons: [] },
      officialRecordsCount: 0,
    },
    phases: withMethod
      ? [{ code: 'FASE-1', name: 'Fase 1', startDate: '2027-01-04', endDate: '2027-02-01' }]
      : [],
    suggestedEcs: withMethod
      ? [
          {
            id: 'se-1', ecsCode: 'ECS-SEC-PIPELINE', name: 'Pipeline CI/CD', type: 'CONFIGURACION_INFRA',
            defaultPath: '.github/workflows/ci.yml', description: 'CI', originDeliverableCode: 'DEL-PIPELINE-CFG',
          },
        ]
      : [],
    officialEcs: [
      {
        id: 'ecs-off-1', code: 'ECS-EXISTENTE', name: 'Módulo núcleo', itemType: 'CODIGO_FUENTE',
        filePath: 'src/core/index.ts', currentLibrary: 'TRABAJO', currentVersion: '1.0.0', isLocked: false,
      },
    ],
    milestonesCatalog: withMethod
      ? [{ code: 'M-GATE-1', name: 'Compuerta 1', targetDate: '2027-02-01', isFormalGate: true, phaseCode: 'FASE-1' }]
      : [],
    activitiesCatalog: withMethod
      ? [{ code: 'ACT-1', name: 'Act 1', startDate: '2027-01-04', endDate: '2027-01-20', durationDays: 17 }]
      : [],
    teamParticipants: [
      { userId: 'u-pm', code: 'USR-006', name: 'Jefe Proyecto', profiles: ['PU-09'], active: true },
      { userId: 'u-dev', code: 'USR-010', name: 'Inés Torres', profiles: ['PU-06'], active: true },
    ],
    summary: { total: 2, proposals: 2, mandatory: 1, optional: 1, official: 0, pendingRaci: 0, pendingActivities: 0, inconsistent: 0 },
    globalIssues: [],
    items: withMethod
      ? [
          {
            key: 'SNAPSHOT_PROPOSAL:DEL-PIPELINE-CFG:snapshot',
            code: 'DEL-PIPELINE-CFG',
            name: 'Pipeline de Seguridad',
            description: 'Workflows CI',
            origin: 'SNAPSHOT_PROPOSAL',
            requirement: 'MANDATORY_GATE',
            isMandatory: true,
            ecsType: 'CONFIGURACION_INFRA',
            officialExpectedType: null,
            suggestedPath: '.github/workflows/ci.yml',
            phase: { code: 'FASE-1', name: 'Fase 1', startDate: '2027-01-04', endDate: '2027-02-01' },
            dueDate: '2027-02-01',
            officialTargetDate: null,
            activityRange: { startDate: '2027-01-04', endDate: '2027-01-20' },
            activities: [{ code: 'ACT-1', name: 'Act 1', startDate: '2027-01-04', endDate: '2027-01-20', durationDays: 17, source: 'CONFIRMED_PLANNING' }],
            milestones: [{ code: 'M-GATE-1', name: 'Compuerta 1', targetDate: '2027-02-01', isFormalGate: true, source: 'SNAPSHOT' }],
            raci: {
              accountable: [{ roleId: 'PM', roleName: 'Líder', suggestedProfile: 'PU-09', assignees: [{ userId: 'u-pm', code: 'USR-006', name: 'Jefe Proyecto', active: true, via: 'DELIVERABLE_RACI' }] }],
              responsible: [{ roleId: 'DEV', roleName: 'Dev', suggestedProfile: 'PU-06', assignees: [{ userId: 'u-dev', code: 'USR-010', name: 'Inés Torres', active: true, via: 'RESPONSIBILITY' }] }],
              consulted: [],
              informed: [],
            },
            officialRecord: null,
            pendingReferences: [],
            inconsistencies: [],
          },
          {
            key: 'SNAPSHOT_PROPOSAL:DEL-OPT:snapshot',
            code: 'DEL-OPT',
            name: 'Métricas opcionales',
            description: 'Reportes',
            origin: 'SNAPSHOT_PROPOSAL',
            requirement: 'OPTIONAL',
            isMandatory: false,
            ecsType: 'DOCUMENTO',
            officialExpectedType: null,
            suggestedPath: 'docs/metricas.md',
            phase: { code: 'FASE-1', name: 'Fase 1', startDate: '2027-01-04', endDate: '2027-02-01' },
            dueDate: '2027-01-25',
            officialTargetDate: null,
            activityRange: null,
            activities: [],
            milestones: [],
            raci: { accountable: [], responsible: [], consulted: [], informed: [] },
            officialRecord: null,
            pendingReferences: [],
            inconsistencies: [],
          },
        ]
      : [],
  };
}

test('aplica sugerencias ECS MIMCP, detecta cambios temporales y valida sin persistir', () => {
  const data = makeDirectoryData();
  const base = createInitialDeliverablesDraft(data);
  assert.equal(hasDeliverablesDraftChanges(base, base), false);

  const suggested = applyEcsSuggestionsToAll(base, data);
  assert.equal(hasDeliverablesDraftChanges(suggested, base), true);
  assert.equal(suggested[0].ecsMode, 'SUGGESTED');
  assert.equal(suggested[0].ecsCode, 'ECS-SEC-PIPELINE');
  assert.equal(suggested[1].ecsMode, 'NEW_CANDIDATE');
  assert.equal(suggested[1].ecsCode, 'ECS-OPT');

  const summary = validateDeliverablesDraft(data, suggested);
  assert.equal(summary.errors.length, 0);
  assert.equal(summary.linkedEcsCount, 2);
});

test('bloquea degradar compuerta formal, fechas fuera de fase, rutas duplicadas y soporta ausencia de metodología', () => {
  const data = makeDirectoryData();
  const base = applyEcsSuggestionsToAll(createInitialDeliverablesDraft(data), data);
  const broken = [
    { ...base[0], isMandatory: false, requirement: 'OPTIONAL', dueDate: '2027-04-15' },
    { ...base[1], ecsPath: base[0].ecsPath, accountableUserId: 'u-foreign' },
  ];
  const result = validateDeliverablesDraft(data, broken);
  assert.ok(result.errors.some(e => /compuerta formal/i.test(e.message)));
  assert.ok(result.errors.some(e => /fuera de la fase/i.test(e.message)));
  assert.ok(result.errors.some(e => /Duplicidad de ruta ECS/i.test(e.message)));
  assert.ok(result.errors.some(e => /no mantiene asignación vigente/i.test(e.message)));

  const noMet = makeDirectoryData('DEVSECOPS', false);
  const custom = suggestEcsForDeliverable(createCustomDeliverableDraft(noMet, 1), noMet);
  const noMetVal = validateDeliverablesDraft(noMet, [custom]);
  assert.equal(noMetVal.errors.length, 0);
  assert.ok(noMetVal.warnings.some(w => /sin metodología confirmada/i.test(w.message)));

  assert.equal(isValidRepoPath('src/'), true);
  assert.equal(isValidRepoPath('.github/workflows/'), true);
  assert.equal(isValidRepoPath('/abs/path'), false);
  assert.equal(isValidRepoPath('../secret'), false);
  assert.equal(isValidRepoPath('a//b'), false);
  assert.equal(isValidRepoPath('   '), false);
  assert.equal(isValidRepoPath('docs/my file.md'), false);
});

test('hidrata desde revisión persistida y serializa el borrador para la API', () => {
  const data = makeDirectoryData();
  const base = createInitialDeliverablesDraft(data);
  const edited = applyEcsSuggestionsToAll(base, data);
  const payload = serializeDeliverablesDraftPayload(data, edited);
  assert.equal(payload.snapshotId, 's-1');
  assert.equal(payload.planningRevisionId, 'pl-1');
  assert.equal(payload.baseVersion, 0);
  assert.equal(payload.items[0].ecsCode, 'ECS-SEC-PIPELINE');

  const revision = {
    id: 'rev-1',
    projectId: 'p-1',
    snapshotId: 's-1',
    planningRevisionId: 'pl-1',
    teamRevisionId: 'tm-1',
    baseVersion: 0,
    version: null,
    config: {
      items: payload.items,
      summary: {
        total: payload.items.length,
        linkedEcsCount: 2,
        officialEcsCount: 0,
        suggestedEcsCount: 1,
        newCandidateEcsCount: 1,
        mandatoryCount: 1,
        optionalCount: 1,
        customCount: 0,
        pendingRaciCount: 1,
        pendingActivitiesCount: 1,
      },
    },
    contentHash: 'f'.repeat(64),
    actorId: 'u-pm',
    updatedAt: '2026-12-01T10:00:00Z',
  };
  const hydrated = hydrateDeliverablesFromRevision(data, revision);
  assert.equal(hasDeliverablesDraftChanges(hydrated, edited), false);
  assert.equal(hydrated[0].lockedGate, true);
});
