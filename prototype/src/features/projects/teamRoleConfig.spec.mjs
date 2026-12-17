import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createCandidateSelectionDraft,
  createInitialTeamDraft,
  getSingleEligibleOperationalRole,
  hasTeamDraftChanges,
  hydrateTeamFromRevision,
  serializeTeamDraftPayload,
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
  assert.equal(summary.coverageStatus, 'NOT_EVALUABLE_NO_METHODOLOGY');
});

test('reconoce responsabilidad PU-09 del jefe de proyecto, valida invitaciones y distingue cobertura pendiente', () => {
  const dir = {
    ...baseDirectory(),
    project: { id: 'p1', code: 'PRJ-B43', name: 'Proyecto prueba', managerId: 'u-pm' },
    members: [
      {
        id: 'u-pm', code: 'USR-00', name: 'Jefe de Proyecto', position: 'PM',
        profiles: ['PU-09'], accountActive: true, membershipActive: true,
        projectAssigned: true, competencies: null, roles: [],
      },
      ...baseDirectory().members,
    ],
    responsibilities: [
      {
        id: 'DEVSECOPS_LEAD', name: 'Líder DevSecOps / Gestor', description: 'Liderazgo',
        profile: 'PU-09', isMandatory: true, canBeShared: false, raciDefault: 'ACCOUNTABLE',
      },
      ...baseDirectory().responsibilities,
    ],
    deliverables: [
      {
        code: 'D-STRIDE', name: 'Modelo de amenazas', phaseCode: 'F1',
        responsibleRole: 'SECURITY_CHAMPION',
        raci: { accountable: 'DEVSECOPS_LEAD', responsible: ['SECURE_DEVELOPER'], consulted: ['SECURITY_CHAMPION'], informed: [] },
      },
    ],
  };
  const pm = dir.members[0];
  const arch = dir.members[1];
  const dev = dir.candidates[0];
  const pmDraft = suggestMimcpConfigForPerson(pm, dir, createInitialTeamDraft(pm));
  const archDraft = suggestMimcpConfigForPerson(arch, dir, createInitialTeamDraft(arch));
  const devDraft = suggestMimcpConfigForPerson(dev, dir, { ...createInitialTeamDraft(dev), assignedRoles: ['PU-06'] });
  const covered = validateTeamConfiguration(dir, [pm, arch, dev], {
    [pm.id]: pmDraft,
    [arch.id]: archDraft,
    [dev.id]: devDraft,
  }, [
    { channel: 'EMAIL', recipient: 'nuevo@ejemplo.invalid', intendedProfile: 'PU-07', functionalTitle: 'QA', notes: '' },
  ]);
  assert.equal(covered.errors.length, 0);
  assert.equal(covered.coverageStatus, 'COVERED');

  const pending = validateTeamConfiguration(dir, [pm], { [pm.id]: pmDraft }, [
    { channel: 'EMAIL', recipient: 'qa@ejemplo.invalid', intendedProfile: 'PU-07', functionalTitle: '', notes: '' },
  ]);
  assert.equal(pending.coverageStatus, 'PENDING_COVERAGE');
  assert.ok(pending.pendingMandatoryResponsibilities.length > 0);

  const payload = serializeTeamDraftPayload(dir, [pm, arch, dev], {
    [pm.id]: pmDraft, [arch.id]: archDraft, [dev.id]: devDraft,
  }, [
    { channel: 'GITHUB', recipient: '@dev-externo', intendedProfile: 'PU-06', functionalTitle: '', notes: '' },
  ]);
  const hydrated = hydrateTeamFromRevision(dir, {
    id: 'rev-1', projectId: 'p1', snapshotId: 's1', planningRevisionId: null, baseVersion: 0, version: null,
    config: {
      assignments: payload.assignments,
      invitations: payload.invitations,
      coverage: {
        evaluationStatus: 'EVALUATED', pendingMandatoryResponsibilities: [], pendingDeliverables: [],
        coveredActivitiesCount: 1, totalActivitiesCount: 1,
      },
    },
    contentHash: 'a'.repeat(64), actorId: 'u-pm', updatedAt: new Date().toISOString(),
  });
  assert.deepEqual(hydrated.selectedIds, [dev.id]);
  assert.equal(hydrated.invitations.length, 1);
});

test('serializeTeamDraftPayload emite UUID persistente (históricos y admin) y nunca código USR-XXX', () => {
  const pmId = 'b26d6ea3-a0f8-4dda-a771-a3855575e570';
  const historicalIds = [
    'a0000001-0000-0000-0000-000000000001',
    'a0000001-0000-0000-0000-000000000002',
    'a0000001-0000-0000-0000-000000000003',
    'a0000001-0000-0000-0000-000000000004',
  ];
  const adminUserId = '3491daff-202c-4457-9816-693de42261d0';
  const dir = {
    project: { id: '2675a064-55dc-4aa0-9f6f-5f980da4c1eb', code: 'PRJ123', name: 'Proyecto prueba', managerId: pmId },
    completedSteps: [1],
    methodology: null,
    members: [
      {
        id: pmId, code: 'USR-013', name: 'Jefe Proyecto', position: 'PM',
        profiles: ['PU-09'], accountActive: true, membershipActive: true,
        projectAssigned: true, competencies: null, roles: [],
      },
    ],
    candidates: [
      ...historicalIds.map((id, idx) => ({
        id, code: `USR-00${idx + 1}`, name: `Histórico ${idx + 1}`, position: 'Ingeniero',
        profiles: ['PU-02'], accountActive: true, membershipActive: true,
        projectAssigned: false, competencies: null, roles: [],
      })),
      {
        id: adminUserId, code: 'USR-014', name: 'Admin User', position: 'Desarrollador',
        profiles: ['PU-06'], accountActive: true, membershipActive: true,
        projectAssigned: false, competencies: null, roles: [],
      },
    ],
    invitations: [],
    responsibilities: [],
    deliverables: [],
    activities: [],
  };

  const participants = [dir.members[0], ...dir.candidates];
  const drafts = Object.fromEntries(
    dir.candidates.map((person) => [person.id, { ...createInitialTeamDraft(person), assignedRoles: [person.profiles[0]] }]),
  );
  const payload = serializeTeamDraftPayload(dir, participants, drafts, []);
  assert.deepEqual(
    payload.assignments.map((item) => item.userId),
    [...historicalIds, adminUserId],
  );
  for (const item of payload.assignments) {
    assert.doesNotMatch(item.userId, /^USR-/i);
  }
});

test('propone automáticamente un rol único operativo elegible para candidatos nuevos, sujeto a confirmación manual', () => {
  const dir = baseDirectory();
  const singleDev = dir.candidates[0]; // ['PU-06']
  const multiReq = dir.candidates[2]; // ['PU-01', 'PU-02']
  const globalAdmin = dir.candidates[3]; // ['PU-08']
  const inactiveCandidate = { ...singleDev, id: 'u-inact', accountActive: false };
  const suspendedMember = { ...singleDev, id: 'u-susp', membershipActive: false };

  assert.equal(getSingleEligibleOperationalRole(singleDev), 'PU-06');
  assert.equal(getSingleEligibleOperationalRole(multiReq), null);
  assert.equal(getSingleEligibleOperationalRole(globalAdmin), null);
  assert.equal(getSingleEligibleOperationalRole(inactiveCandidate), null);
  assert.equal(getSingleEligibleOperationalRole(suspendedMember), null);

  const proposedDraft = createCandidateSelectionDraft(singleDev);
  assert.deepEqual(proposedDraft.assignedRoles, ['PU-06']);
  assert.equal(proposedDraft.functionalTitle, 'Ingeniero de Software / Desarrollador');

  const multiDraft = createCandidateSelectionDraft(multiReq);
  assert.deepEqual(multiDraft.assignedRoles, []);
});
