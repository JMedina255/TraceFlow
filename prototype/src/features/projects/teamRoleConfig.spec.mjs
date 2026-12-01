import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createInitialTeamDraft,
  hasTeamDraftChanges,
  suggestMimcpConfigForPerson,
  validateTeamConfiguration,
} from './teamRoleConfig.ts';

const baseDirectory = () => ({
  project: { id: 'p1', code: 'PRJ-B42', name: 'Proyecto prueba' },
  completedSteps: [1, 3],
  methodology: { snapshotId: 's1', code: 'DEVSECOPS', version: 1 },
  members: [
    {
      id: 'u-arch', code: 'USR-01', name: 'Sofía Rojas', position: 'Arquitecta',
      profiles: ['PU-03'], accountActive: true, membershipActive: true,
      projectAssigned: true, competencies: null,
      roles: [{ profile: 'PU-03', title: 'Arquitectura de seguridad' }],
    },
  ],
  candidates: [
    {
      id: 'u-dev', code: 'USR-02', name: 'Inés Torres', position: 'Desarrolladora',
      profiles: ['PU-06'], accountActive: true, membershipActive: true,
      projectAssigned: false, competencies: null, roles: [],
    },
    {
      id: 'u-qa', code: 'USR-03', name: 'Mateo Núñez', position: 'QA',
      profiles: ['PU-07'], accountActive: true, membershipActive: true,
      projectAssigned: false, competencies: null, roles: [],
    },
    {
      id: 'u-req', code: 'USR-04', name: 'Lucía Vega', position: 'Negocio',
      profiles: ['PU-01', 'PU-02'], accountActive: true, membershipActive: true,
      projectAssigned: false, competencies: null, roles: [],
    },
    {
      id: 'u-admin', code: 'USR-05', name: 'Admin Global', position: 'TI',
      profiles: ['PU-08'], accountActive: true, membershipActive: true,
      projectAssigned: false, competencies: null, roles: [],
    },
  ],
  invitations: [],
  responsibilities: [
    {
      id: 'SECURITY_CHAMPION', name: 'Security Champion', description: 'Seguridad',
      profile: 'PU-03', isMandatory: true, canBeShared: false, raciDefault: 'RESPONSIBLE',
    },
    {
      id: 'SECURE_DEVELOPER', name: 'Ingeniero de Software Seguro', description: 'Código seguro',
      profile: 'PU-06', isMandatory: true, canBeShared: true, raciDefault: 'RESPONSIBLE',
    },
    {
      id: 'COMPLIANCE_ANALYST', name: 'Analista de Cumplimiento', description: 'QA',
      profile: 'PU-07', isMandatory: false, canBeShared: true, raciDefault: 'CONSULTED',
    },
  ],
  deliverables: [
    {
      code: 'D-STRIDE', name: 'Modelo de amenazas', phaseCode: 'F1',
      responsibleRole: 'SECURITY_CHAMPION',
      raci: { accountable: 'SECURITY_CHAMPION', responsible: ['SECURE_DEVELOPER'], consulted: ['COMPLIANCE_ANALYST'], informed: [] },
    },
  ],
  activities: [
    { code: 'A-STRIDE', name: 'Preparar Modelo de amenazas', phaseCode: 'F1', deliverableCode: 'D-STRIDE' },
  ],
});

test('propone sugerencias MIMCP y cubre responsabilidades, actividades y RACI sin conceder perfiles', () => {
  const dir = baseDirectory();
  const arch = dir.members[0];
  const dev = dir.candidates[0];
  const qa = dir.candidates[1];
  const archDraft = suggestMimcpConfigForPerson(arch, dir, createInitialTeamDraft(arch));
  const devDraft = suggestMimcpConfigForPerson(dev, dir, { ...createInitialTeamDraft(dev), assignedRoles: ['PU-06'] });
  const qaDraft = suggestMimcpConfigForPerson(qa, dir, { ...createInitialTeamDraft(qa), assignedRoles: ['PU-07'] });
  const summary = validateTeamConfiguration(dir, [arch, dev, qa], {
    [arch.id]: archDraft,
    [dev.id]: devDraft,
    [qa.id]: qaDraft,
  });
  assert.equal(summary.errors.length, 0);
  assert.equal(summary.pendingMandatoryResponsibilities.length, 0);
  assert.deepEqual(summary.coveredActivityCodes, ['A-STRIDE']);
  assert.equal(summary.deliverableCoverage[0].missingPrimary, false);
});

test('detecta perfil no elegible, SoD PU-06/PU-07, antiautoevaluación PU-01/PU-02, PU-08 y duplicidades', () => {
  const dir = baseDirectory();
  const arch = dir.members[0];
  const dev = dir.candidates[0];
  const req = dir.candidates[2];
  const admin = dir.candidates[3];
  const summary = validateTeamConfiguration(dir, [arch, dev, req, admin], {
    [arch.id]: {
      ...createInitialTeamDraft(arch),
      assignedRoles: ['PU-03', 'PU-03'],
      responsibilityIds: ['SECURITY_CHAMPION'],
      deliverableLinks: [{ deliverableCode: 'D-STRIDE', raciRole: 'ACCOUNTABLE' }],
    },
    [dev.id]: {
      ...createInitialTeamDraft(dev),
      assignedRoles: ['PU-06', 'PU-07'],
      responsibilityIds: ['SECURITY_CHAMPION'],
      deliverableLinks: [{ deliverableCode: 'D-STRIDE', raciRole: 'ACCOUNTABLE' }],
    },
    [req.id]: {
      ...createInitialTeamDraft(req),
      assignedRoles: ['PU-01', 'PU-02'],
    },
    [admin.id]: {
      ...createInitialTeamDraft(admin),
      assignedRoles: ['PU-08'],
    },
  });
  const messages = summary.errors.map(item => item.message).join('\n');
  assert.match(messages, /no posee el perfil efectivo PU-07/i);
  assert.match(messages, /incompatibilidad SoD entre Desarrollo \(PU-06\) y Calidad QA \(PU-07\)/i);
  assert.match(messages, /antiautoevaluación entre Solicitante \(PU-01\) y PU-02/i);
  assert.match(messages, /PU-08 no es asignable como rol operativo/i);
  assert.match(messages, /rol de proyecto PU-03 está duplicado/i);
  assert.match(messages, /Duplicidad en responsabilidad única «Security Champion»/i);
  assert.match(messages, /Duplicidad RACI en «Modelo de amenazas»/i);
});

test('permite configurar equipo sin metodología confirmada y detecta cambios temporales', () => {
  const dir = {
    ...baseDirectory(),
    methodology: null,
    responsibilities: [],
    deliverables: [],
    activities: [],
  };
  const arch = dir.members[0];
  const dev = dir.candidates[0];
  const baseline = { [arch.id]: createInitialTeamDraft(arch) };
  assert.equal(hasTeamDraftChanges([arch], baseline, baseline), false);
  const drafts = {
    [arch.id]: baseline[arch.id],
    [dev.id]: { ...createInitialTeamDraft(dev), assignedRoles: ['PU-06'], customResponsibility: 'Implementación backend' },
  };
  assert.equal(hasTeamDraftChanges([arch, dev], drafts, baseline), true);
  const summary = validateTeamConfiguration(dir, [arch, dev], drafts);
  assert.equal(summary.errors.length, 0);
  assert.equal(summary.warnings.length, 0);
});
