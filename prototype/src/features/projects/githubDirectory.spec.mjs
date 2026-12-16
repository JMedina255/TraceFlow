import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ACCESS_META,
  getDirectoryEmptyState,
  LINK_STATUS_META,
  resolveSelectedRepository,
  VISIBILITY_LABELS,
} from './githubDirectory.ts';

function buildDirectoryFixture(overrides = {}) {
  return {
    project: { id: 'proj-1', code: 'PRJ-01', name: 'Alpha', organizationId: 'org-1' },
    canConfigure: true,
    state: 'INSTALLATION_AVAILABLE',
    mode: 'mock',
    silentFallbackAllowed: false,
    summary: 'OK',
    checkedAt: '2026-12-02T15:00:00.000Z',
    capabilities: {
      readCatalog: { enabled: true, missingRequirements: [], reason: 'Lectura lista' },
      linkRepository: { enabled: false, missingRequirements: ['contents:write'], reason: 'Solo lectura' },
      writeOperations: { enabled: false, missingRequirements: ['contents:write'], reason: 'Solo lectura' },
      webhooks: { enabled: false, missingRequirements: ['GITHUB_WEBHOOK_SECRET'], reason: 'Pendiente' },
      projectActivation: { enabled: false, missingRequirements: ['github_completed'], reason: 'Pendiente' },
    },
    installations: [
      {
        installationId: 187993171,
        accountLogin: 'JMedina255',
        accountType: 'User',
        status: 'ACTIVE',
        repositorySelection: 'selected',
        reachable: true,
        identityVerified: true,
        permissions: { metadata: 'read', contents: 'read' },
        missingPermissions: [],
        missingLinkPermissions: ['contents:write'],
        error: null,
      },
    ],
    selectedInstallationId: 187993171,
    indicators: {
      totalInstallations: 1,
      reachableInstallations: 1,
      totalRepositories: 1,
      filteredRepositories: 1,
      linkedCurrentCount: 0,
      linkedOtherCount: 0,
      pushReadyCount: 0,
      readOnlyCount: 1,
    },
    pagination: { page: 1, pageSize: 10, totalItems: 1, totalPages: 1 },
    items: [
      {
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
      },
    ],
    remediationSteps: [],
    ...overrides,
  };
}

test('getDirectoryEmptyState distingue sin instalación, permisos insuficientes, instalación vacía y catálogo operativo', () => {
  assert.equal(getDirectoryEmptyState(buildDirectoryFixture()).kind, 'OK');
  assert.equal(getDirectoryEmptyState(buildDirectoryFixture({ installations: [] })).kind, 'NO_INSTALLATION');
  assert.equal(
    getDirectoryEmptyState(buildDirectoryFixture({
      state: 'INSUFFICIENT_PERMISSIONS',
      capabilities: {
        ...buildDirectoryFixture().capabilities,
        readCatalog: { enabled: false, missingRequirements: ['contents:read'], reason: 'Falta' },
      },
    })).kind,
    'INSUFFICIENT_PERMISSIONS',
  );
  assert.equal(
    getDirectoryEmptyState(buildDirectoryFixture({
      indicators: { ...buildDirectoryFixture().indicators, totalRepositories: 0, filteredRepositories: 0 },
      items: [],
    })).kind,
    'EMPTY_REPO_LIST',
  );
});

test('metadatos y selección de repositorio preservan acceso en solo lectura sin vinculación', () => {
  const data = buildDirectoryFixture();
  assert.equal(ACCESS_META.READ_ONLY.label, 'Solo lectura acreditada');
  assert.equal(ACCESS_META.WRITE_PUSH.label, 'Escritura acreditada');
  assert.equal(LINK_STATUS_META.UNLINKED.label, 'Disponible');
  assert.equal(VISIBILITY_LABELS.public, 'Público');
  const selected = resolveSelectedRepository(data.items, null);
  assert.equal(selected?.fullName, 'JMedina255/TraceFlow_SCM_Sandbox');
  assert.equal(selected?.canLinkWithCurrentPermissions, false);
});
