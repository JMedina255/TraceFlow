import { generateKeyPairSync } from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../src/common/types/index.js';
import { DatabaseService } from '../src/database/database.service.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { HttpGitHubApiClient, MockGitHubApiClient } from '../src/modules/github/github-api.client.js';
import { GitHubRepository } from '../src/modules/github/github.repository.js';
import { GitHubService } from '../src/modules/github/github.service.js';
import { createGitHubApiClient } from '../src/modules/github/github.module.js';
import { OrganizationsRepository } from '../src/modules/organizations/organizations.repository.js';
import { ProjectPlanningRepository } from '../src/modules/projects/project-planning.repository.js';
import { ProjectsRepository } from '../src/modules/projects/projects.repository.js';

const { privateKey: TEST_RSA_PEM } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

describe('H02-C.1: Diagnóstico seguro y sin fallback de GitHub App', () => {
  let db: DatabaseService;
  let orgsRepo: OrganizationsRepository;
  let projectsRepo: ProjectsRepository;
  let planningRepo: ProjectPlanningRepository;
  let githubRepo: GitHubRepository;
  let auditService: AuditService;
  const envBackup = { ...process.env };

  const userJoanManager: AuthenticatedUser = {
    id: 'a0000001-0000-0000-0000-000000000001',
    code: 'USR-001',
    username: 'jmedina',
    email: 'jmedina@exodo.pe',
    fullName: 'Joan Cristian Medina Quispe',
    organization: 'ÉXODO S.A.C.',
    position: 'Director de Calidad',
    activeRoleId: 'PU-02',
    allowedRoleIds: ['PU-01', 'PU-02'],
    assignedProjectIds: ['PRJ-001'],
  };

  const userDevReader: AuthenticatedUser = {
    id: 'a0000001-0000-0000-0000-000000000002',
    code: 'USR-002',
    username: 'rantayhua',
    email: 'rantayhua@exodo.pe',
    fullName: 'Renzo Antonio Antayhua Mamani',
    organization: 'ÉXODO S.A.C.',
    position: 'Arquitecto de Software',
    activeRoleId: 'PU-03',
    allowedRoleIds: ['PU-03', 'PU-06'],
    assignedProjectIds: ['PRJ-001'],
  };

  const userPu08Admin: AuthenticatedUser = {
    id: 'a0000001-0000-0000-0000-000000000008',
    code: 'USR-008',
    username: 'sysadmin',
    email: 'admin@exodo.pe',
    fullName: 'Administrador Global',
    organization: 'ÉXODO S.A.C.',
    position: 'Admin',
    activeRoleId: 'PU-08',
    allowedRoleIds: ['PU-08'],
    assignedProjectIds: [],
  };

  const userExternal: AuthenticatedUser = {
    id: 'a0000001-0000-0000-0000-000000000099',
    code: 'USR-099',
    username: 'externo',
    email: 'externo@inca.pe',
    fullName: 'Externo Inca',
    organization: 'INCA S.A.C.',
    position: 'Gestor',
    activeRoleId: 'PU-09',
    allowedRoleIds: ['PU-09'],
    assignedProjectIds: [],
  };

  beforeEach(() => {
    db = new DatabaseService('mock');
    auditService = new AuditService(db);
    orgsRepo = new OrganizationsRepository(db, new AuthRepository(db));
    projectsRepo = new ProjectsRepository(db);
    planningRepo = new ProjectPlanningRepository(db);
    githubRepo = new GitHubRepository(db);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...envBackup };
  });

  it('impide fallback silencioso ante modo inválido o combinación live + ALLOW_MOCK_GITHUB', () => {
    process.env.NODE_ENV = 'development';
    process.env.DATABASE_MODE = 'mock';
    process.env.GITHUB_CLIENT_MODE = 'invalid_mode';
    delete process.env.ALLOW_MOCK_GITHUB;
    expect(() => createGitHubApiClient()).toThrow(/Valor inválido para GITHUB_CLIENT_MODE/);

    process.env.GITHUB_CLIENT_MODE = 'live';
    process.env.ALLOW_MOCK_GITHUB = 'true';
    process.env.GITHUB_APP_ID = '987654';
    process.env.GITHUB_APP_PRIVATE_KEY = TEST_RSA_PEM;
    expect(() => createGitHubApiClient()).toThrow(/Configuración contradictoria/);
  });

  it('diferencia los 6 estados diagnósticos (MOCK, NOT_CONFIGURED, CONNECTION_ERROR, AUTHENTICATED, INSUFFICIENT_PERMISSIONS, INSTALLATION_AVAILABLE)', async () => {
    // 1. MOCK explícito nunca suplanta conexión real
    process.env.GITHUB_CLIENT_MODE = 'mock';
    process.env.ALLOW_MOCK_GITHUB = 'true';
    const mockSvc = new GitHubService(
      db, projectsRepo, orgsRepo, planningRepo, githubRepo, new MockGitHubApiClient(), auditService,
    );
    const mockDiag = await mockSvc.getDiagnostics('PRJ-001', userJoanManager);
    expect(mockDiag.state).toBe('MOCK');
    expect(mockDiag.mode).toBe('mock');
    expect(mockDiag.silentFallbackAllowed).toBe(false);
    expect(mockDiag.app.verified).toBe(false);

    // 2. NOT_CONFIGURED en cliente live sin credenciales
    process.env.GITHUB_CLIENT_MODE = 'live';
    process.env.ALLOW_MOCK_GITHUB = 'false';
    delete process.env.GITHUB_APP_ID;
    delete process.env.GITHUB_APP_PRIVATE_KEY;
    delete process.env.GITHUB_APP_PRIVATE_KEY_PATH;
    const liveClient = new HttpGitHubApiClient();
    const liveSvc = new GitHubService(
      db, projectsRepo, orgsRepo, planningRepo, githubRepo, liveClient, auditService,
    );
    const notConf = await liveSvc.getDiagnostics('PRJ-001', userJoanManager);
    expect(notConf.state).toBe('NOT_CONFIGURED');
    expect(notConf.mode).toBe('live');
    expect(notConf.credentials.appIdConfigured).toBe(false);
    expect(notConf.credentials.privateKeyConfigured).toBe(false);

    // 3. CONNECTION_ERROR ante clave PEM inválida (sin filtrar la clave en JSON ni errores)
    process.env.GITHUB_APP_ID = '987654';
    process.env.GITHUB_APP_PRIVATE_KEY =
      ['-----BEGIN ', 'PRIVATE KEY-----\nINVALIDO_SECRETO\n-----END ', 'PRIVATE KEY-----'].join('');
    const badPem = await liveSvc.getDiagnostics('PRJ-001', userJoanManager);
    expect(badPem.state).toBe('CONNECTION_ERROR');
    expect(JSON.stringify(badPem)).not.toContain('INVALIDO_SECRETO');
    expect(JSON.stringify(badPem)).not.toContain('BEGIN PRIVATE KEY');

    // 4. AUTHENTICATED cuando GET /app responde 200 pero no hay instalación registrada en la org
    process.env.GITHUB_APP_PRIVATE_KEY = TEST_RSA_PEM;
    process.env.GITHUB_APP_SLUG = 'traceflow-scm-exodo';
    process.env.GITHUB_WEBHOOK_SECRET = 'secreto_webhook_super_largo_local';
    (githubRepo as any).mockInstallations = [];

    const fetchStub = vi.fn(async (url: string) => {
      if (url === 'https://api.github.com/app') {
        return new Response(
          JSON.stringify({
            id: 987654,
            slug: 'traceflow-scm-exodo',
            name: 'TraceFlow SCM Exodo',
            html_url: 'https://github.com/apps/traceflow-scm-exodo',
            permissions: { contents: 'write', metadata: 'read', pull_requests: 'write', issues: 'write' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/app/installations/12345678')) {
        return new Response(
          JSON.stringify({
            id: 12345678,
            account: { login: 'exodo-org', id: 501, type: 'Organization' },
            repository_selection: 'selected',
            permissions: { metadata: 'read', contents: 'read' }, // faltan write de contents/pull_requests/issues
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('Not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchStub);

    const authenticated = await liveSvc.getDiagnostics('PRJ-001', userJoanManager);
    expect(authenticated.state).toBe('AUTHENTICATED');
    expect(authenticated.app.verified).toBe(true);
    expect(authenticated.app.installUrl).toBe('https://github.com/apps/traceflow-scm-exodo/installations/new');
    expect(authenticated.credentials.webhookSecretConfigured).toBe(true);
    expect(JSON.stringify(authenticated)).not.toContain('secreto_webhook_super_largo_local');
    expect(JSON.stringify(authenticated)).not.toContain('PRIVATE KEY');

    // 4b. App solo lectura (metadata:read, contents:read) mantiene conexión AUTHENTICATED y separa capacidades pendientes
    fetchStub.mockImplementationOnce(async (url: string) => {
      if (url === 'https://api.github.com/app') {
        return new Response(
          JSON.stringify({
            id: 6014041,
            slug: 'traceflow-scm-dev',
            name: 'TraceFlow-SCM-Dev',
            html_url: 'https://github.com/apps/traceflow-scm-dev',
            permissions: { contents: 'read', metadata: 'read', pull_requests: 'read' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('Not found', { status: 404 });
    });
    const appReadOnly = await liveSvc.getDiagnostics('PRJ-001', userJoanManager);
    expect(appReadOnly.state).toBe('AUTHENTICATED');
    expect(appReadOnly.capabilities.readCatalog.enabled).toBe(true);
    expect(appReadOnly.capabilities.linkRepository.enabled).toBe(false);
    expect(appReadOnly.capabilities.linkRepository.missingRequirements).toEqual(
      expect.arrayContaining(['contents:write', 'instalación organizacional activa']),
    );
    expect(appReadOnly.capabilities.writeOperations.enabled).toBe(false);
    expect(appReadOnly.capabilities.webhooks.enabled).toBe(false);
    expect(appReadOnly.capabilities.projectActivation.enabled).toBe(false);

    // 5. INSUFFICIENT_PERMISSIONS cuando la instalación registrada carece de permisos mínimos de lectura
    await githubRepo.saveOrganizationInstallation({
      organizationId: 'c0000001-0000-0000-0000-000000000001',
      installationId: 12345678,
      accountLogin: 'exodo-org',
      accountType: 'Organization',
      targetId: 501,
      permissions: { metadata: 'read' },
      status: 'ACTIVE',
      installedBy: userJoanManager.id,
    });
    fetchStub.mockImplementation(async (url: string) => {
      if (url === 'https://api.github.com/app') {
        return new Response(
          JSON.stringify({ id: 987654, slug: 'traceflow-scm-exodo', permissions: { metadata: 'read', contents: 'read' } }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/app/installations/12345678')) {
        return new Response(
          JSON.stringify({
            id: 12345678,
            account: { login: 'exodo-org', id: 501, type: 'Organization' },
            repository_selection: 'selected',
            permissions: { metadata: 'read' }, // falta contents:read
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('Not found', { status: 404 });
    });
    const insufficient = await liveSvc.getDiagnostics('PRJ-001', userJoanManager);
    expect(insufficient.state).toBe('INSUFFICIENT_PERMISSIONS');
    expect(insufficient.installations[0].missingPermissions).toEqual(
      expect.arrayContaining(['contents:read']),
    );
    expect(insufficient.capabilities.readCatalog.enabled).toBe(false);

    // 5b. Instalación en solo lectura (metadata:read, contents:read) -> INSTALLATION_AVAILABLE en lectura, pero link/write bloqueados
    fetchStub.mockImplementation(async (url: string) => {
      if (url === 'https://api.github.com/app') {
        return new Response(
          JSON.stringify({
            id: 6014041,
            slug: 'traceflow-scm-dev',
            permissions: { metadata: 'read', contents: 'read' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/app/installations/12345678')) {
        return new Response(
          JSON.stringify({
            id: 12345678,
            account: { login: 'exodo-org', id: 501, type: 'Organization' },
            repository_selection: 'selected',
            permissions: { metadata: 'read', contents: 'read' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('Not found', { status: 404 });
    });
    const readOnlyInstalled = await liveSvc.getDiagnostics('PRJ-001', userJoanManager);
    expect(readOnlyInstalled.state).toBe('INSTALLATION_AVAILABLE');
    expect(readOnlyInstalled.capabilities.readCatalog.enabled).toBe(true);
    expect(readOnlyInstalled.capabilities.linkRepository.enabled).toBe(false);
    expect(readOnlyInstalled.capabilities.writeOperations.enabled).toBe(false);
    expect(readOnlyInstalled.capabilities.projectActivation.enabled).toBe(false);

    // 6. INSTALLATION_AVAILABLE cuando la instalación cubre lectura + escritura/push y webhooks
    fetchStub.mockImplementation(async (url: string) => {
      if (url === 'https://api.github.com/app') {
        return new Response(
          JSON.stringify({
            id: 987654,
            slug: 'traceflow-scm-exodo',
            name: 'TraceFlow SCM Exodo',
            html_url: 'https://github.com/apps/traceflow-scm-exodo',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/app/installations/12345678')) {
        return new Response(
          JSON.stringify({
            id: 12345678,
            account: { login: 'exodo-org', id: 501, type: 'Organization' },
            repository_selection: 'selected',
            permissions: { metadata: 'read', contents: 'write', pull_requests: 'write', issues: 'write' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const ready = await liveSvc.getDiagnostics('PRJ-001', userJoanManager);
    expect(ready.state).toBe('INSTALLATION_AVAILABLE');
    expect(ready.installations[0].missingPermissions).toEqual([]);
    expect(auditService.getAuditChain()).toHaveLength(0); // consulta sin escrituras
  });

  it('aplica RBAC, bloquea PU-08 y aislamiento multitenant en diagnóstico', async () => {
    const svc = new GitHubService(
      db, projectsRepo, orgsRepo, planningRepo, githubRepo, new MockGitHubApiClient(), auditService,
    );

    await expect(svc.getDiagnostics('PRJ-001', userPu08Admin)).rejects.toThrow(ForbiddenException);
    await expect(svc.getDiagnostics('PRJ-001', userExternal)).rejects.toThrow(ForbiddenException);

    const readerDiag = await svc.getDiagnostics('PRJ-001', userDevReader);
    expect(readerDiag.canConfigure).toBe(false);

    const mgrDiag = await svc.getDiagnostics('PRJ-001', userJoanManager);
    expect(mgrDiag.canConfigure).toBe(true);
  });
});
