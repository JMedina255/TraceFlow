import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGitStructurePreview,
  createInitialTempGitConfig,
  DEFAULT_GIT_STRATEGIES,
  getActiveLinkBannerMeta,
  getConfirmedGitConfigMeta,
  hasTempGitConfigChanges,
  rebaseTempGitConfigPrimary,
  summarizeBranchSync,
  validateGitBranchName,
  validateTempGitConfig,
} from './githubConfig.ts';

const mockContext = {
  project: { id: 'p1', code: 'PRJ-C22', name: 'Proyecto C22', organizationId: 'org-1' },
  canConfigure: true,
  readOnlyNotice: 'Solo memoria',
  methodology: {
    hasConfirmedSnapshot: true,
    snapshotId: 'snap-1',
    snapshotVersion: 1,
    templateId: 'tpl-devsecops-continuous-v1',
    templateCode: 'DEVSECOPS',
    templateName: 'DevSecOps Continuo',
    suggestedStrategy: 'TRUNK_BASED',
    requiresFormalCCB: true,
    autoTagPattern: 'v{major}.{minor}.{patch}-devsecops',
    scmDirectories: ['src/', 'docs/devsecops/'],
  },
  ecsReferences: [
    { code: 'ECS-001', name: 'Pipeline', path: 'docs/devsecops/pipeline.yml', source: 'SNAPSHOT' },
  ],
  strategies: Object.values(DEFAULT_GIT_STRATEGIES),
};

const mockRepo = {
  id: 1479802079,
  installationId: 187993171,
  name: 'TraceFlow_SCM_Sandbox',
  fullName: 'JMedina255/TraceFlow_SCM_Sandbox',
  ownerLogin: 'JMedina255',
  ownerType: 'User',
  visibility: 'public',
  isPrivate: false,
  defaultBranch: 'master',
  htmlUrl: 'https://github.com/JMedina255/TraceFlow_SCM_Sandbox',
  description: 'Sandbox',
  permissions: { pull: true, push: false, admin: false },
  effectiveAccess: 'READ_ONLY',
  linkStatus: 'UNLINKED',
  linkedProjectCode: null,
  canLinkWithCurrentPermissions: false,
};

test('createInitialTempGitConfig adopta estrategia MIMCP y detecta cambios temporales', () => {
  const initial = createInitialTempGitConfig(mockContext, 187993171, mockRepo);
  assert.equal(initial.strategy, 'TRUNK_BASED');
  assert.equal(initial.primaryBranch, 'master');
  assert.equal(initial.proposedBranches.length, 1);
  assert.equal(hasTempGitConfigChanges(initial, initial), false);

  const edited = { ...initial, primaryBranch: 'main' };
  assert.equal(hasTempGitConfigChanges(edited, initial), true);
});

test('validateTempGitConfig diferencia ramas existentes, vacías, duplicadas, permisos y cambio metodológico', () => {
  assert.equal(validateGitBranchName('release/v1.0'), null);
  assert.ok(validateGitBranchName('mala rama'));

  const draft = createInitialTempGitConfig(mockContext, 187993171, mockRepo);
  draft.proposedBranches.push({
    id: 'dup',
    name: 'master',
    purpose: 'INTEGRATION',
    baseBranch: 'master',
    protected: false,
    ecsPathPrefix: '../invalido',
  });

  const result = validateTempGitConfig({
    draft,
    canConfigure: true,
    canReadCatalog: true,
    canWriteSelectedBranch: false,
    selectedRepo: mockRepo,
    existingBranches: [],
    ecsReferences: mockContext.ecsReferences,
    currentSnapshotId: 'snap-2',
    currentSnapshotVersion: 2,
  });

  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes('duplica la rama principal')));
  assert.ok(result.errors.some(e => e.includes('Ruta ECS inválida')));
  assert.ok(result.warnings.some(w => w.includes('escritura acreditada')));
  assert.ok(result.warnings.some(w => w.includes('Repositorio vacío')));
  assert.ok(result.warnings.some(w => w.includes('v1 -> v2')));
});

test('validateTempGitConfig usa la capacidad de la rama aunque el flag push sea falso', () => {
  const draft = createInitialTempGitConfig(mockContext, 187993171, mockRepo);
  draft.proposedBranches = [];
  const input = {
    draft, canConfigure: true, canReadCatalog: true, canLinkApp: true, selectedRepo: mockRepo,
    existingBranches: ['master'], ecsReferences: [], currentSnapshotId: null, currentSnapshotVersion: null,
  };
  assert.equal(validateTempGitConfig({ ...input, canWriteSelectedBranch: true }).dimensions.operational.canConfirmOperational, true);
  assert.equal(validateTempGitConfig({ ...input, canWriteSelectedBranch: false }).dimensions.operational.canConfirmOperational, false);
});

test('buildGitStructurePreview distingue ramas existentes de propuestas nuevas', () => {
  const draft = createInitialTempGitConfig(mockContext, 187993171, {
    ...mockRepo,
    defaultBranch: 'main',
  });
  draft.proposedBranches.push({
    id: 'extra',
    name: 'develop',
    purpose: 'INTEGRATION',
    baseBranch: 'main',
    protected: true,
    ecsPathPrefix: 'src/',
  });

  const preview = buildGitStructurePreview({
    draft,
    selectedRepo: mockRepo,
    existingBranches: ['main', 'develop'],
    ecsReferences: mockContext.ecsReferences,
  });

  assert.equal(preview.nodes.find(n => n.name === 'main')?.kind, 'PRIMARY_EXISTING');
  const remoteNode = preview.nodes.find(n => n.name === 'release/v1.0') ?? preview.nodes.find(n => n.kind === 'EXISTING_REMOTE');
  if (remoteNode?.kind === 'EXISTING_REMOTE') {
    assert.equal(remoteNode.baseBranch, undefined);
  }
  assert.equal(preview.nodes.find(n => n.name === 'develop')?.kind, 'PROPOSED_EXISTING');
  assert.equal(preview.nodes.find(n => n.name === 'release/v1.0')?.kind, 'PROPOSED_NEW');
});

test('rebaseTempGitConfigPrimary elimina referencias residuales main/master y diferencia las 3 dimensiones', () => {
  const initialMain = createInitialTempGitConfig(mockContext, 187993171, {
    ...mockRepo,
    defaultBranch: 'main',
    permissions: { pull: true, push: false, admin: false },
  });
  assert.equal(initialMain.proposedBranches[0].baseBranch, 'main');

  const rebased = rebaseTempGitConfigPrimary(initialMain, 'master', { repoId: 1479802079 });
  assert.equal(rebased.primaryBranch, 'master');
  assert.equal(rebased.proposedBranches[0].baseBranch, 'master');

  const res = validateTempGitConfig({
    draft: rebased,
    canConfigure: true,
    canReadCatalog: true,
    canLinkApp: false,
    canWriteSelectedBranch: false,
    selectedRepo: mockRepo,
    existingBranches: ['master'],
    ecsReferences: mockContext.ecsReferences,
    hasConfirmedMethodology: true,
    suggestedStrategy: 'TRUNK_BASED',
    currentSnapshotId: 'snap-1',
    currentSnapshotVersion: 1,
  });

  assert.equal(res.dimensions.structural.valid, true);
  assert.equal(res.dimensions.methodological.compatible, true);
  assert.equal(res.dimensions.operational.canSaveDraft, true);
  assert.equal(res.dimensions.operational.canConfirmOperational, false);

  const previewNoAncestry = buildGitStructurePreview({
    draft: rebased,
    selectedRepo: mockRepo,
    existingBranches: ['master', 'rama-existente-externa'],
    ecsReferences: mockContext.ecsReferences,
  });
  const extNode = previewNoAncestry.nodes.find(n => n.name === 'rama-existente-externa');
  assert.equal(extNode?.kind, 'EXISTING_REMOTE');
  assert.equal(extNode?.baseBranch, undefined);
});

test('la revisión confirmada distingue mock, live acreditado, live degradado y desvinculado', () => {
  const base = { confirmed: { version: 1 }, linkedIntegration: { validationStatus: 'VALIDATED' } };
  const mock = getConfirmedGitConfigMeta({ ...base, clientMode: 'mock', realLinkAccredited: false });
  const accredited = getConfirmedGitConfigMeta({ ...base, clientMode: 'live', realLinkAccredited: true });
  const expired = getConfirmedGitConfigMeta({ ...base, clientMode: 'live', realLinkAccredited: false,
    revalidation: { checks: { permissionsRevoked: true } } });

  assert.equal(mock.label, 'Confirmación simulada v1');
  assert.equal(accredited.label, 'Vinculación real v1');
  assert.equal(expired.label, 'Vinculación live degradada v1');
  assert.equal(expired.detail, 'vínculo live sin acreditación vigente');
  assert.equal(new Set([mock.badgeClass, accredited.badgeClass, expired.badgeClass]).size, 3);
  assert.equal(getConfirmedGitConfigMeta({ ...base, clientMode: 'live', linkedIntegration: null }).label,
    'Revisión desvinculada v1');
  assert.equal(getConfirmedGitConfigMeta(undefined), null);
});

test('summarizeBranchSync y getActiveLinkBannerMeta reportan brecha de ramas y estado UNLINKED (H02-C.2.4)', () => {
  const draft = createInitialTempGitConfig(mockContext, 187993171, {
    ...mockRepo,
    defaultBranch: 'main',
  });
  draft.proposedBranches.push({
    id: 'b-existing',
    name: 'develop',
    purpose: 'INTEGRATION',
    baseBranch: 'main',
    protected: true,
    ecsPathPrefix: 'src/',
  });

  const sync = summarizeBranchSync(draft, 'JMedina255/TraceFlow_SCM_Sandbox', ['main', 'develop']);
  assert.equal(sync.readOnly, true);
  assert.equal(sync.primaryBranchExistsRemote, true);
  assert.equal(sync.proposedTotal, 2);
  assert.equal(sync.proposedExistingRemote, 1);
  assert.equal(sync.proposedPendingCreation, 1);

  const unlinkedBanner = getActiveLinkBannerMeta({
    available: true,
    clientMode: 'live',
    realLinkAccredited: false,
    draft: null,
    confirmed: {
      id: 'rev-1',
      projectId: 'p1',
      snapshotId: null,
      deliverablesRevisionId: null,
      githubIntegrationId: null,
      baseVersion: 0,
      version: 1,
      installationId: 187993171,
      githubRepoId: 1479802079,
      repoFullName: 'JMedina255/TraceFlow_SCM_Sandbox',
      config: {},
      contentHash: 'abcd1234',
      actorId: 'u1',
      updatedAt: '2026-12-03T00:00:00Z',
    },
    linkedIntegration: null,
    revalidation: {
      required: true,
      status: 'OPERATIONAL_BLOCKED',
      reasons: [],
      checks: {
        methodologyChanged: false,
        deliverablesChanged: false,
        permissionsRevoked: false,
        repoChangedOrUnavailable: false,
        primaryBranchMissing: false,
        ecsReferencesChanged: false,
        unlinkedIntegration: true,
      },
    },
  });
  assert.equal(unlinkedBanner.kind, 'UNLINKED');
  assert.ok(unlinkedBanner.label.includes('UNLINKED'));
});
