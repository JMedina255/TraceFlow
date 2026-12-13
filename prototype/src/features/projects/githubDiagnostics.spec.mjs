import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getGitHubCardHeadline,
  getGitHubCredentialChecklist,
  getInstallationAccreditationBadge,
  GITHUB_CAPABILITY_LABELS,
  GITHUB_ENV_PLACEHOLDERS,
  GITHUB_MINIMAL_SETUP_GUIDE,
  GITHUB_REQUIRED_PERMISSION_ITEMS,
  GITHUB_STATES_ORDER,
  WEBHOOK_READINESS_META,
} from './githubDiagnostics.ts';
import { GITHUB_STATE_META } from '../../types/github.ts';

function buildFixture(overrides = {}) {
  return {
    project: { id: 'proj-1', code: 'PRJ-01', name: 'Proyecto Alpha', organizationId: 'org-1' },
    canConfigure: true,
    state: 'NOT_CONFIGURED',
    mode: 'live',
    silentFallbackAllowed: false,
    summary: 'Faltan credenciales.',
    checkedAt: '2026-12-01T18:00:00.000Z',
    credentials: {
      appIdConfigured: false,
      privateKeyConfigured: false,
      privateKeySource: 'NONE',
      webhookSecretConfigured: false,
      clientMode: 'live',
      allowMockEnv: false,
    },
    app: {
      verified: false,
      slug: null,
      name: null,
      htmlUrl: null,
      installUrl: null,
    },
    requiredPermissions: {
      metadata: 'read',
      contents: 'read',
    },
    linkRequiredPermissions: {
      metadata: 'read',
      contents: 'write',
    },
    capabilities: {
      readCatalog: { enabled: false, missingRequirements: ['credenciales'], reason: 'Pendiente.' },
      linkRepository: { enabled: false, missingRequirements: ['contents:write'], reason: 'Pendiente.' },
      writeOperations: { enabled: false, missingRequirements: ['contents:write'], reason: 'Pendiente.' },
      webhooks: { enabled: false, missingRequirements: ['GITHUB_WEBHOOK_SECRET'], reason: 'Pendiente.' },
      projectActivation: { enabled: false, missingRequirements: ['github_completed'], reason: 'Pendiente.' },
    },
    installations: [],
    repository: {
      linked: false,
      repoFullName: null,
      defaultBranch: null,
      visibility: null,
      validationStatus: null,
      hasPushPermission: false,
      lastValidatedAt: null,
      validationErrorMessage: null,
    },
    remediationSteps: [],
    ...overrides,
  };
}

test('GITHUB_STATES_ORDER y GITHUB_STATE_META cubren los 6 estados diferenciados sin fallback silencioso', () => {
  assert.equal(GITHUB_STATES_ORDER.length, 6);
  const labels = new Set();
  for (const state of GITHUB_STATES_ORDER) {
    const meta = GITHUB_STATE_META[state];
    assert.ok(meta.label.length > 0);
    assert.ok(meta.badgeClass.length > 0);
    labels.add(meta.label);

    const headline = getGitHubCardHeadline(buildFixture({
      state,
      mode: state === 'MOCK' ? 'mock' : 'live',
      installations: state === 'INSTALLATION_AVAILABLE' ? [{ installationId: 101 }] : [],
    }));
    assert.ok(headline.title.length > 0);
    assert.ok(headline.subtitle.length > 0);
  }
  assert.equal(labels.size, 6);
});

test('Checklist de credenciales redacta clave PEM y reporta permisos mínimos y guía segura', () => {
  const checklist = getGitHubCredentialChecklist(buildFixture({
    state: 'AUTHENTICATED',
    credentials: {
      appIdConfigured: true,
      privateKeyConfigured: true,
      privateKeySource: 'FILE',
      webhookSecretConfigured: true,
      clientMode: 'live',
      allowMockEnv: false,
    },
  }));
  assert.equal(checklist.every(item => item.configured), true);
  assert.match(checklist.find(item => item.id === 'private-key').detail, /origen: FILE, redactada/);
  assert.equal(GITHUB_REQUIRED_PERMISSION_ITEMS.length, 3);
  assert.equal(GITHUB_CAPABILITY_LABELS.length, 5);
  assert.equal(GITHUB_MINIMAL_SETUP_GUIDE.length, 4);
  assert.ok(GITHUB_ENV_PLACEHOLDERS.some(item => item.variable === 'GITHUB_APP_PRIVATE_KEY_PATH'));
});

test('getInstallationAccreditationBadge distingue explícitamente modo mock, acreditación en vivo y suspendida', () => {
  const mockBadge = getInstallationAccreditationBadge({
    status: 'ACTIVE',
    simulatedMode: true,
    realInstallationAccredited: false,
    remoteSuspended: false,
    identityVerified: true,
  });
  assert.match(mockBadge.label, /Simulado/i);

  const liveBadge = getInstallationAccreditationBadge({
    status: 'ACTIVE',
    simulatedMode: false,
    realInstallationAccredited: true,
    remoteSuspended: false,
    identityVerified: true,
  });
  assert.match(liveBadge.label, /Acreditada en vivo/i);

  const suspendedBadge = getInstallationAccreditationBadge({
    status: 'ACTIVE',
    simulatedMode: false,
    realInstallationAccredited: false,
    remoteSuspended: true,
    identityVerified: true,
  });
  assert.match(suspendedBadge.label, /Suspendida/i);
});

test('WEBHOOK_READINESS_META cubre todos los estados de diagnóstico webhook de solo lectura', () => {
  const keys = Object.keys(WEBHOOK_READINESS_META);
  assert.deepEqual(keys.sort(), [
    'BLOCKED_MOCK_MODE',
    'MISSING_SECRET',
    'NO_ACTIVE_INSTALLATION',
    'NO_VALIDATED_REPO',
    'READY_LIVE',
  ]);
  for (const state of keys) {
    assert.ok(WEBHOOK_READINESS_META[state].label.length > 0);
    assert.ok(WEBHOOK_READINESS_META[state].description.length > 0);
  }
});
