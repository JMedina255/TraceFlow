import { spawn } from 'node:child_process';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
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

async function start(live: boolean, fixture = { id: installationId, login: owner, targetId: 127976668, contents: 'read' }) {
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
    organizationId, installationId: fixture.id, accountLogin: fixture.login, accountType: 'User', targetId: fixture.targetId,
    permissions: { metadata: 'read', contents: fixture.contents, pull_requests: 'read' }, repositorySelection: 'selected',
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

async function checkInChromium(server: INestApplication, email: string, password: string, check:
  | { collaboratorsCheck: { live: boolean; expected: GitHubCollaboratorSummary[] } }
  | { capabilitiesCheck: { fullName: string } },
) {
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
    browser.stdin.end(JSON.stringify({ origin, projectCodes: [projectCode], email, password, ...check }));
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

  await checkInChromium(ctx.server, ctx.manager.email, ctx.password, { collaboratorsCheck: { live: false, expected: users.slice(0, 5) } });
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
  await checkInChromium(ctx.server, ctx.manager.email, ctx.password, { collaboratorsCheck: { live: true, expected } });
  expect(await ctx.functionalState()).toEqual(before);
  expect(requests.filter(([method]) => method !== 'GET')).toEqual([['POST', `/app/installations/${installationId}/access_tokens`]]);
}, 90_000);

it.skipIf(process.env.TRACEFLOW_CERT_GIT05 !== 'true')('GIT-05-C separa grant, evidencia, protección y flags por rama con API y Chromium', async () => {
  const fixture = { id: 4317, login: 'owner-cert', targetId: 4429, contents: 'write' };
  const testRepo = 'engineering';
  const qualified = `${fixture.login}/${testRepo}`;
  const repoId = 8007;
  const permissions = { pull: false, push: false, admin: false };
  const repoRecord = {
    id: repoId, name: testRepo, full_name: qualified, owner: { login: fixture.login, id: fixture.targetId, type: 'User' },
    private: false, default_branch: 'main', visibility: 'public', permissions,
  };
  const privateKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  vi.stubEnv('GITHUB_APP_ID', '1234');
  vi.stubEnv('GITHUB_APP_PRIVATE_KEY', privateKey.export({ type: 'pkcs8', format: 'pem' }).toString());
  const now = Date.now();
  const proof = { installationId: fixture.id, repositoryId: repoId, ref: 'refs/heads/main', operation: 'UPDATE_REF',
    verifiedAt: new Date(now - 60_000).toISOString(), expiresAt: new Date(now + 60 * 60_000).toISOString() };
  const temporary = { ...proof, ref: 'refs/heads/other', operation: 'CREATE_REF' };
  const setEvidence = (...records: typeof proof[]) => vi.stubEnv('GITHUB_REF_OPERATION_EVIDENCE', JSON.stringify(records));
  setEvidence(proof, temporary);
  let tokenHasWrite = true;
  let installationHasWrite = true;
  let expireOnIssue = false;
  let suspended = false;
  let wrongIdentity = false;
  let branchProtected = false;
  let branchRule: 'none' | 'restricted' | 'error' = 'none';
  let catalogError = false;
  let groupToken = 0;
  const remoteMutations: string[] = [];
  const metadataRequests: string[] = [];
  const grants = (write: boolean) => ({ metadata: 'read', contents: write ? 'write' : 'read' });
  const ghPath = `/repos/${qualified}`;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const upstream = new URL(url);
    const endpoint = upstream.pathname;
    const method = init?.method ?? 'GET';
    if (upstream.origin !== 'https://api.github.com') return new Response(null, { status: 500 });
    if (method === 'POST' && endpoint === `/app/installations/${fixture.id}/access_tokens`) {
      groupToken++;
      return Response.json({
        token: `cert-session-${groupToken}`,
        expires_at: new Date(Date.now() + (expireOnIssue ? -1 : 4000)).toISOString(),
        permissions: grants(tokenHasWrite),
      }, { status: 201 });
    }
    if (method !== 'GET') {
      remoteMutations.push(method);
      return new Response(null, { status: 500 });
    }
    if (endpoint === '/app') return Response.json({ id: 1234, slug: 'cert-app', permissions: grants(true) });
    if (endpoint === `/app/installations/${fixture.id}`) return Response.json({
      id: fixture.id, account: { login: fixture.login, id: wrongIdentity ? 4430 : fixture.targetId, type: 'User' },
      repository_selection: 'selected', suspended_at: suspended ? new Date().toISOString() : null,
      permissions: grants(installationHasWrite),
    });
    if (endpoint === '/installation/repositories') {
      return catalogError ? new Response(null, { status: 503 }) : Response.json({ repositories: [repoRecord] });
    }
    if (endpoint.startsWith('/repos/') && !endpoint.startsWith(ghPath + '/')) metadataRequests.push(endpoint);
    if (endpoint === ghPath) return Response.json(repoRecord);
    if (endpoint === ghPath + '/branches') return Response.json([{ name: 'main', protected: branchProtected, commit: { sha: 'b'.repeat(40) } }]);
    if (endpoint === ghPath + '/branches/main') return Response.json({ name: 'main', protected: branchProtected, commit: { sha: 'b'.repeat(40) } });
    if (endpoint.startsWith(ghPath + '/rules/branches/')) {
      if (branchRule === 'error') return new Response(null, { status: 502 });
      return Response.json(branchRule === 'restricted' ? [{ type: 'update' }] : []);
    }
    return new Response(null, { status: 404 });
  });

  const ctx = await start(true, fixture);
  const [cookie, adminCookie, foreignCookie] = await Promise.all([
    ctx.login(ctx.manager.email), ctx.login(ctx.admin.email), ctx.login(ctx.foreign.email),
  ]);
  const github = `/api/v1/projects/${projectCode}/github`;
  const capability = (branch = 'main', projectCookie = cookie, name = testRepo) =>
    ctx.api.get(`${github}/repositories/${fixture.login}/${name}/capabilities`)
      .query({ installationId: fixture.id, branch }).set('Cookie', projectCookie);
  const readDirectory = () => ctx.api.get(`${github}/directory`).query({ installationId: fixture.id }).set('Cookie', cookie);
  const directory = await readDirectory().expect(200);
  expect(directory.body.data.items).toMatchObject([{
    permissions, effectiveAccess: 'WRITE_PUSH', canLinkWithCurrentPermissions: true,
    capabilities: { read: true, writeGranted: true, canLink: true, writeStatus: 'VERIFIED' },
  }]);
  const beforeBrowser = await ctx.functionalState();
  await checkInChromium(ctx.server, ctx.manager.email, ctx.password, { capabilitiesCheck: { fullName: qualified } });
  expect(await ctx.functionalState()).toEqual(beforeBrowser);

  await capability('main', adminCookie).expect(403);
  await capability('main', foreignCookie).expect(403);
  await capability('main', cookie, 'outside').expect(403);
  expect(metadataRequests).not.toContain(`/repos/${fixture.login}/outside`);
  const other = await capability('other').expect(200);
  expect(other.body.data).toMatchObject({ writeGranted: true, canLink: false, writeStatus: 'NOT_VERIFIED' });
  expect(other.body.data.verifiedOperations).toContainEqual(expect.objectContaining({ ref: temporary.ref, operation: 'CREATE_REF' }));
  wrongIdentity = true;
  await capability().expect(403);
  wrongIdentity = false;
  suspended = true;
  await capability().expect(403);
  expect((await readDirectory().expect(200)).body.data.items).toEqual([]);
  suspended = false;

  installationHasWrite = false;
  expect((await capability().expect(200)).body.data).toMatchObject({ writeGranted: false, canLink: false, writeStatus: 'NOT_GRANTED' });
  installationHasWrite = true;
  tokenHasWrite = false;
  expect((await capability().expect(200)).body.data).toMatchObject({ writeGranted: false, canLink: false, writeStatus: 'NOT_GRANTED' });
  tokenHasWrite = true;
  expireOnIssue = true;
  await capability().expect(502);
  expireOnIssue = false;
  setEvidence({ ...proof, repositoryId: repoId + 1 }, { ...proof, installationId: fixture.id + 1 }, temporary);
  expect((await capability().expect(200)).body.data).toMatchObject({ canLink: false, writeStatus: 'NOT_VERIFIED' });
  setEvidence({ ...proof, verifiedAt: new Date(now - 120_000).toISOString(), expiresAt: new Date(now - 60_000).toISOString() }, temporary);
  expect((await capability().expect(200)).body.data).toMatchObject({ writeGranted: true, canLink: false, writeStatus: 'NOT_VERIFIED' });
  setEvidence(proof, temporary);
  branchProtected = true;
  expect((await capability().expect(200)).body.data.writeStatus).toBe('RESTRICTED');
  branchProtected = false;
  branchRule = 'restricted';
  expect((await capability().expect(200)).body.data.writeStatus).toBe('RESTRICTED');
  branchRule = 'error';
  expect((await capability().expect(200)).body.data.writeStatus).toBe('UNAVAILABLE');
  catalogError = true;
  await capability().expect(502);
  catalogError = false;
  branchRule = 'none';

  const draft = await ctx.api.patch(`${github}/config/draft`).set('Cookie', cookie).send({
    installationId: fixture.id, repoId, repoOwner: fixture.login, repoName: testRepo, primaryBranch: 'main',
    strategy: 'GITHUB_FLOW', proposedBranches: [], snapshotId: null, deliverablesRevisionId: null, baseVersion: 0, expectedRevision: null,
  }).expect(200);
  const confirmation = { draftRevision: draft.body.data.draft.id, snapshotId: null, deliverablesRevisionId: null };
  setEvidence(temporary);
  await ctx.api.put(`${github}/config/confirm`).set('Cookie', cookie).send(confirmation).expect(403);
  await ctx.api.post(`${github}/link`).set('Cookie', cookie).send({
    installationId: fixture.id, repoOwner: fixture.login, repoName: testRepo, defaultBranch: 'main',
  }).expect(403);
  setEvidence(proof, temporary);
  const linked = await ctx.api.post(`${github}/link`).set('Cookie', cookie).send({
    installationId: fixture.id, repoOwner: fixture.login, repoName: testRepo, defaultBranch: 'main',
  }).expect(201);
  expect(linked.body.data).toMatchObject({ permissions, validation_status: 'VALIDATED' });
  const confirmed = await ctx.api.put(`${github}/config/confirm`).set('Cookie', cookie).send(confirmation).expect(200);
  expect(confirmed.body.data.integration).toMatchObject({ permissions, validation_status: 'VALIDATED' });
  expect((await ctx.api.get(`${github}/diagnostics`).set('Cookie', cookie).expect(200)).body.data.repository)
    .toMatchObject({ hasPushPermission: false, capabilities: { canLink: true, writeStatus: 'VERIFIED' } });
  setEvidence(temporary);
  await ctx.api.put(`${github}/config/confirm`).set('Cookie', cookie).send(confirmation).expect(403);
  const revalidation = await ctx.api.post(`${github}/config/revalidate`).set('Cookie', cookie).expect(200);
  expect(revalidation.body.data.context.persistence.revalidation.checks.permissionsRevoked).toBe(true);
  const access = await ctx.api.post(`${github}/validate`).set('Cookie', cookie).expect(201);
  expect(access.body.data.validation_status).toBe('PERMISSION_DENIED');
  expect((await ctx.api.get(github).set('Cookie', cookie).expect(200)).body.data.configured).toBe(false);
  setEvidence(proof, temporary);
  expect((await ctx.api.post(`${github}/validate`).set('Cookie', cookie).expect(201)).body.data)
    .toMatchObject({ permissions, validation_status: 'VALIDATED' });
  expect((await ctx.api.get(github).set('Cookie', cookie).expect(200)).body.data.configured).toBe(true);
  expect(remoteMutations).toEqual([]);
}, 90_000);
