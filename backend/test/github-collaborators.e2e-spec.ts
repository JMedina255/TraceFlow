import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { hash } from '@node-rs/argon2';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterEach, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import type { IGitHubApiClient, MockGitHubApiClient } from '../src/modules/github/github-api.client.js';
import type { GitHubCollaboratorSummary } from '../src/modules/github/github.entity.js';
import { GitHubRepository } from '../src/modules/github/github.repository.js';
import { ProjectsRepository } from '../src/modules/projects/projects.repository.js';

const organizationId = 'c0000001-0000-0000-0000-000000000001';
const projectCode = 'PRJ-001';
const installationId = 187993171;
const suspendedId = 12345678;
const owner = 'JMedina255';
const repo = 'TraceFlow_SCM_Sandbox';
const fullName = `${owner}/${repo}`;
const path = `/api/v1/projects/${projectCode}/github/repositories/${fullName}/collaborators`;
let app: INestApplication | undefined;

afterEach(async () => {
  try {
    await app?.close();
  } finally {
    app = undefined;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

async function start(live: boolean) {
  vi.stubEnv('DATABASE_MODE', 'mock');
  vi.stubEnv('GITHUB_CLIENT_MODE', live ? 'live' : 'mock');
  vi.stubEnv('ALLOW_MOCK_GITHUB', live ? 'false' : 'true');
  vi.stubEnv('SESSION_COOKIE_SECURE', 'false');
  const server = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  app = server;
  server.setGlobalPrefix('api/v1');
  server.use(cookieParser());
  await server.listen(0, '127.0.0.1');

  const gitHub = server.get<IGitHubApiClient>('IGitHubApiClient');
  expect(gitHub.isMock).toBe(!live);
  const installations = server.get(GitHubRepository);
  const install = await installations.saveOrganizationInstallation({
    organizationId, installationId, accountLogin: owner, accountType: 'User', targetId: 127976668,
    permissions: { metadata: 'read', contents: 'read', pull_requests: 'read' }, repositorySelection: 'selected',
  });
  await installations.saveOrganizationInstallation({
    organizationId, installationId: suspendedId, accountLogin: 'exodo-org', accountType: 'Organization', status: 'SUSPENDED',
  });

  // Use fresh credentials in the isolated store. No operational user secrets are needed.
  const auth = server.get(AuthRepository);
  const password = randomUUID();
  const passwordHash = await hash(password);
  const users = await Promise.all(['USR-001', 'USR-005'].map(code => auth.findById(code)));
  const [manager, admin] = users.map((user, index) => ({
    ...user!, email: `git04-cert-${index}@example.test`, password_hash: passwordHash,
    assigned_role_codes: user!.assigned_role_codes.slice(0, 1),
  }));
  const foreign = { ...manager, id: randomUUID(), code: 'USR-OUTSIDE', email: 'git04-outside@example.test' };
  const originalFindById = auth.findById.bind(auth);
  const actors = [manager, admin, foreign];
  vi.spyOn(auth, 'findById').mockImplementation(id => Promise.resolve(actors.find(actor => actor.id === id) ?? originalFindById(id)));
  vi.spyOn(auth, 'findByEmail').mockImplementation(async email => actors.find(actor => actor.email === email) ?? null);
  const api = request(server.getHttpServer());
  async function login(email: string) {
    const response = await api.post('/api/v1/auth/login').send({ email, password });
    expect(response.status).toBe(200);
    return response.get('Set-Cookie')![0];
  }
  const projects = server.get(ProjectsRepository);
  const audit = server.get(AuditService);
  const project = (await projects.findByIdOrCode(projectCode))!;
  const functionalState = async () => structuredClone({
    project: await projects.findByIdOrCode(projectCode),
    integration: await installations.findByProjectId(project.id),
    installations: await installations.findActiveInstallationsByOrg(organizationId),
    audit: audit.getAuditChain().filter(entry => entry.operation !== 'AUTH_LOGIN_SUCCESS'),
  });
  return { server, api, login, gitHub, install, installations, manager, admin, foreign, password, functionalState };
}

async function checkInChromium(server: INestApplication, email: string, password: string, live: boolean, expected: GitHubCollaboratorSummary[]) {
  const origin = await server.getUrl();
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(?:PG|DATABASE|TEST_DB|GITHUB_|ALLOW_MOCK_GITHUB|NODE_OPTIONS)/.test(key)));
  await new Promise<void>((done, fail) => {
    const browser = spawn(process.execPath, [resolve('../scripts/e2e-mimcp-plan.mjs')], {
      env, stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true,
    });
    browser.stdin.on('error', fail);
    browser.once('error', fail);
    browser.once('close', code => code === 0 ? done() : fail(new Error('Falló la verificación de colaboradores en Chromium.')));
    browser.stdin.end(JSON.stringify({ origin, projectCodes: [projectCode], email, password, collaboratorsCheck: { live, expected } }));
  });
}

const runBrowser = process.env.TRACEFLOW_CERT_GIT04 === 'true' || process.env.TRACEFLOW_CERT_GIT04_LIVE === 'true';

it.skipIf(!runBrowser)('GIT-04-C autentica, aísla, pagina y renderiza colaboradores en un entorno desechable', async () => {
  const ctx = await start(false);
  const mock = ctx.gitHub as MockGitHubApiClient;
  mock.addMockInstallation({ id: installationId, account: { login: owner, id: 127976668, type: 'User' },
    repository_selection: 'selected', permissions: { metadata: 'read', contents: 'read' } });
  mock.addMockRepository({ id: 1479802079, name: repo, full_name: fullName,
    owner: { login: owner, id: 127976668, type: 'User' }, default_branch: 'master', private: false,
    visibility: 'public', permissions: { pull: true, push: false, admin: false }, html_url: `https://github.com/${fullName}` });
  const selectedCatalog = (await mock.listInstallationRepositories(installationId)).filter(item => item.full_name === fullName);
  vi.spyOn(mock, 'listInstallationRepositories').mockResolvedValue(selectedCatalog);
  const users = Array.from({ length: 6 }, (_, index) => ({
    login: `colaborador-${index + 1}`, roleName: 'read', permissions: { pull: true, push: false },
  }));
  const originalList = mock.listCollaborators.bind(mock);
  const query = vi.spyOn(mock, 'listCollaborators').mockImplementation((repoOwner, name, id, page, size) => {
    if (name !== repo) return originalList(repoOwner, name, id, page, size);
    const start = (page - 1) * size;
    return Promise.resolve({ collaborators: users.slice(start, start + size), hasMore: start + size < users.length });
  });
  const [cookie, adminCookie, foreignCookie] = await Promise.all([
    ctx.login(ctx.manager.email), ctx.login(ctx.admin.email), ctx.login(ctx.foreign.email),
  ]);
  const before = await ctx.functionalState();
  for (const [page, expected] of [[1, users.slice(0, 5)], [2, users.slice(5)], [3, []]] as const) {
    const response = await ctx.api.get(path).query({ page, pageSize: 5, installationId }).set('Cookie', cookie);
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      installationId, repoFullName: fullName, pagination: { page, pageSize: 5, hasMore: page === 1 }, collaborators: expected,
    });
  }
  query.mockClear();
  await ctx.api.get(path).expect(401);
  await ctx.api.get(path).set('Cookie', adminCookie).expect(403);
  await ctx.api.get(path).set('Cookie', foreignCookie).expect(403);
  await ctx.api.get(path.replace(repo, 'TraceFlow')).set('Cookie', cookie).expect(403);
  await ctx.api.get(path).query({ pageSize: 51 }).set('Cookie', cookie).expect(400);
  await ctx.api.get(path).query({ installationId: `${installationId}x` }).set('Cookie', cookie).expect(400);
  await ctx.api.get(path).query({ installationId: suspendedId }).set('Cookie', cookie).expect(403);
  expect(query).not.toHaveBeenCalled();
  expect(await ctx.installations.findActiveInstallationsByOrg(organizationId)).toContainEqual(ctx.install);

  await checkInChromium(ctx.server, ctx.manager.email, ctx.password, false, users.slice(0, 5));
  expect(await ctx.functionalState()).toEqual(before);
}, 90_000);

it.skipIf(process.env.TRACEFLOW_CERT_GIT04_LIVE !== 'true')('GIT-04-C contrasta API y Chromium con el sandbox GitHub live', async () => {
  const realFetch = globalThis.fetch;
  const requests: Array<[string, string]> = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const endpoint = new URL(url);
    const method = init?.method ?? 'GET';
    const tokenPath = `/app/installations/${installationId}/access_tokens`;
    requests.push([method, endpoint.pathname]);
    if (endpoint.origin !== 'https://api.github.com' || (method !== 'GET' && !(method === 'POST' && endpoint.pathname === tokenPath))) {
      throw new Error('Solicitud inesperada durante la comprobación live.');
    }
    return realFetch(url, init);
  });
  const ctx = await start(true);
  expect((await ctx.gitHub.getInstallation(installationId)).repository_selection).toBe('selected');
  expect((await ctx.gitHub.listInstallationRepositories(installationId)).map(item => item.full_name)).toEqual([fullName]);
  const { token } = await ctx.gitHub.getInstallationAccessToken(installationId);
  const direct = await fetch(`https://api.github.com/repos/${fullName}/collaborators?per_page=5&page=1`, {
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' },
    redirect: 'error',
  });
  expect(direct.status).toBe(200);
  const raw = await direct.json() as Array<{ login: string; role_name?: string; permissions?: GitHubCollaboratorSummary['permissions'] }>;
  expect(raw.length).toBeGreaterThan(0);
  const expected = raw.map(({ login, role_name, permissions }) => ({
    login, roleName: role_name ?? null, permissions: permissions ?? {},
  }));
  const cookie = await ctx.login(ctx.manager.email);
  const before = await ctx.functionalState();
  const response = await ctx.api.get(path).query({ installationId, pageSize: 5 }).set('Cookie', cookie);
  expect(response.status).toBe(200);
  expect(response.body.data).toMatchObject({ installationId, repoFullName: fullName, collaborators: expected });
  expect(response.body.data.collaborators).toEqual(expected);
  await ctx.api.get(path.replace(repo, 'fuera-del-catalogo')).query({ installationId }).set('Cookie', cookie).expect(403);
  await checkInChromium(ctx.server, ctx.manager.email, ctx.password, true, expected);
  expect(await ctx.functionalState()).toEqual(before);
  expect(requests.filter(([method]) => method !== 'GET')).toEqual([['POST', `/app/installations/${installationId}/access_tokens`]]);
}, 90_000);
