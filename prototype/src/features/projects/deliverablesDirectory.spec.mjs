import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_DELIVERABLE_FILTERS, ecsTypeLabel, filterDeliverables } from './deliverablesDirectory.ts';

const sampleItems = [
  {
    key: 'SNAPSHOT_PROPOSAL:DEL-THREAT-MODEL:snapshot',
    code: 'DEL-THREAT-MODEL',
    name: 'Documento de Modelado de Amenazas (Threat Model)',
    description: 'Análisis STRIDE',
    origin: 'SNAPSHOT_PROPOSAL',
    requirement: 'MANDATORY_GATE',
    isMandatory: true,
    ecsType: 'DOCUMENTO',
    officialExpectedType: null,
    suggestedPath: 'docs/seguridad/THREAT_MODEL.md',
    phase: { code: 'FASE-SEC-MOD', name: 'Modelado de Amenazas', startDate: '2027-01-04', endDate: '2027-01-26' },
    dueDate: '2027-01-26',
    officialTargetDate: null,
    activityRange: { startDate: '2027-01-04', endDate: '2027-01-18' },
    activities: [{ code: 'ACT-1', name: 'Modelado STRIDE', startDate: '2027-01-04', endDate: '2027-01-18', durationDays: 15, source: 'CONFIRMED_PLANNING' }],
    milestones: [{ code: 'M-PIPELINE-READY', name: 'Pipeline CI/CD Listo', targetDate: '2027-01-26', isFormalGate: true, source: 'SNAPSHOT' }],
    raci: {
      accountable: [{ roleId: 'DEVSECOPS_LEAD', roleName: 'Líder DevSecOps', suggestedProfile: 'PU-09', assignees: [{ userId: 'u1', code: 'USR-006', name: 'Jefe Proyecto', active: true, via: 'DELIVERABLE_RACI' }] }],
      responsible: [{ roleId: 'SECURITY_CHAMPION', roleName: 'Security Champion', suggestedProfile: 'PU-03', assignees: [{ userId: 'u2', code: 'USR-007', name: 'Sofía Rojas', active: true, via: 'RESPONSIBILITY' }] }],
      consulted: [],
      informed: [],
    },
    officialRecord: null,
    pendingReferences: ['Propuesta metodológica aún no materializada como registro oficial.'],
    inconsistencies: [],
  },
  {
    key: 'OFFICIAL_MATCHED:DEL-SB-METRICS:off-1',
    code: 'DEL-SB-METRICS',
    name: 'Métricas de Flujo Scrumban',
    description: 'Lead time y throughput',
    origin: 'OFFICIAL_MATCHED',
    requirement: 'OPTIONAL',
    isMandatory: false,
    ecsType: 'DOCUMENTO',
    officialExpectedType: 'TECHNICAL_DOCUMENT',
    suggestedPath: 'docs/metricas.md',
    phase: { code: 'FASE-DEV', name: 'Desarrollo', startDate: '2027-02-01', endDate: '2027-03-01' },
    dueDate: '2027-03-01',
    officialTargetDate: '2027-04-01',
    activityRange: null,
    activities: [],
    milestones: [],
    raci: { accountable: [], responsible: [], consulted: [], informed: [] },
    officialRecord: {
      id: 'off-1',
      code: 'DEL-SB-METRICS',
      status: 'ACCEPTED',
      expectedType: 'TECHNICAL_DOCUMENT',
      targetDate: '2027-04-01',
      responsibleUserId: 'u2',
      responsibleUserName: 'Sofía Rojas',
      associatedEcsId: null,
    },
    pendingReferences: ['Sin actividades vinculadas en la planificación.'],
    inconsistencies: ['La fecha objetivo oficial (2027-04-01) difiere de la estimada en el snapshot (2027-03-01).'],
  },
  {
    key: 'OFFICIAL_ONLY:ENT-01:off-2',
    code: 'ENT-01',
    name: 'Acta heredada sin plantilla',
    description: '',
    origin: 'OFFICIAL_ONLY',
    requirement: 'UNCLASSIFIED_OFFICIAL',
    isMandatory: false,
    ecsType: 'TECHNICAL_DOCUMENT',
    officialExpectedType: 'TECHNICAL_DOCUMENT',
    suggestedPath: null,
    phase: { code: null, name: null, startDate: null, endDate: null },
    dueDate: '2026-12-20',
    officialTargetDate: '2026-12-20',
    activityRange: null,
    activities: [],
    milestones: [],
    raci: { accountable: [], responsible: [], consulted: [], informed: [] },
    officialRecord: {
      id: 'off-2',
      code: 'ENT-01',
      status: 'PENDING',
      expectedType: 'TECHNICAL_DOCUMENT',
      targetDate: '2026-12-20',
      responsibleUserId: null,
      responsibleUserName: null,
      associatedEcsId: null,
    },
    pendingReferences: ['Registro oficial sin usuario responsable asignado.'],
    inconsistencies: ['Registro oficial no contemplado en el snapshot metodológico vigente.'],
  },
];

test('filtra por búsqueda de responsable/hito, origen, obligatoriedad e inconsistencias sin mutar', () => {
  assert.equal(filterDeliverables(sampleItems, DEFAULT_DELIVERABLE_FILTERS).length, 3);
  assert.deepEqual(
    filterDeliverables(sampleItems, { ...DEFAULT_DELIVERABLE_FILTERS, search: 'Sofía Rojas' }).map(i => i.code),
    ['DEL-THREAT-MODEL'],
  );
  assert.deepEqual(
    filterDeliverables(sampleItems, { ...DEFAULT_DELIVERABLE_FILTERS, requirement: 'MANDATORY' }).map(i => i.code),
    ['DEL-THREAT-MODEL'],
  );
  assert.deepEqual(
    filterDeliverables(sampleItems, { ...DEFAULT_DELIVERABLE_FILTERS, requirement: 'OPTIONAL' }).map(i => i.code),
    ['DEL-SB-METRICS'],
  );
  assert.deepEqual(
    filterDeliverables(sampleItems, { ...DEFAULT_DELIVERABLE_FILTERS, origin: 'OFFICIAL_ONLY' }).map(i => i.code),
    ['ENT-01'],
  );
  assert.deepEqual(
    filterDeliverables(sampleItems, { ...DEFAULT_DELIVERABLE_FILTERS, health: 'INCONSISTENT' }).map(i => i.code),
    ['DEL-SB-METRICS', 'ENT-01'],
  );
  assert.equal(ecsTypeLabel('CONTRATO_API'), 'Contrato API / OpenAPI');
});
