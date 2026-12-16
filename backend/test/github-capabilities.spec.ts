import { afterEach, expect, it, vi } from 'vitest';
import { HttpGitHubApiClient, MockGitHubApiClient } from '../src/modules/github/github-api.client.js';
import { evaluateRepositoryCapabilities } from '../src/modules/github/github-capabilities.js';
import type { GitHubRepoDetails } from '../src/modules/github/github.entity.js';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

it('reutiliza GIT-05-R3 únicamente para crear y eliminar su referencia temporal', async () => {
  const installationId = 187993171;
  const repositoryId = 1479802079;
  const temporary = 'traceflow-git05-r3-7aa2e4226e4745bdb67d55d61e48eea9';
  const ref = `refs/heads/${temporary}`;
  const verifiedAt = '2026-12-14T12:07:00Z';
  const expiresAt = '2026-12-15T12:07:00Z';
  const evidence = ['CREATE_REF', 'DELETE_REF'].map(operation => ({
    installationId, repositoryId, ref, operation, verifiedAt, expiresAt,
  }));
  vi.stubEnv('GITHUB_REF_OPERATION_EVIDENCE', JSON.stringify(evidence));
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-14T12:30:00Z'));

  const client = new HttpGitHubApiClient();
  const rules = vi.spyOn(client, 'getBranchRules').mockResolvedValue([]);
  const permissions = { contents: 'write', metadata: 'read' };
  const token = { token: 'fixture-solo-memoria', expiresAt: '2026-12-14T13:00:00Z', permissions };
  const repository: GitHubRepoDetails = {
    id: repositoryId, name: 'TraceFlow_SCM_Sandbox', full_name: 'JMedina255/TraceFlow_SCM_Sandbox',
    owner: { login: 'JMedina255', id: 127976668, type: 'User' }, private: false, visibility: 'public',
    default_branch: 'master', permissions: { pull: false, push: false, admin: false },
    html_url: 'https://github.com/JMedina255/TraceFlow_SCM_Sandbox',
  };
  const input = { client, installationId, installationPermissions: permissions, accountIdVerified: true, token, repository, branch: 'master' };
  const capabilities = await evaluateRepositoryCapabilities(input);
  expect(capabilities).toMatchObject({
    read: true, writeGranted: true, canLink: false, writeStatus: 'NOT_VERIFIED',
    verifiedOperations: [{ ref, operation: 'CREATE_REF', expiresAt }, { ref, operation: 'DELETE_REF', expiresAt }],
  });
  expect(rules).toHaveBeenCalledExactlyOnceWith('JMedina255', 'TraceFlow_SCM_Sandbox', temporary, installationId, token.token);
  expect((await evaluateRepositoryCapabilities({ ...input, branch: temporary })).canLink).toBe(false);
  expect((await evaluateRepositoryCapabilities({ ...input, installationId: 2 })).verifiedOperations).toEqual([]);
  expect((await evaluateRepositoryCapabilities({ ...input, repository: { ...repository, id: 2 } })).verifiedOperations).toEqual([]);
  expect((await evaluateRepositoryCapabilities({ ...input, accountIdVerified: false })).verifiedOperations).toEqual([]);
  expect((await evaluateRepositoryCapabilities({ ...input, client: new MockGitHubApiClient() }))).toMatchObject({
    writeGranted: false, canLink: false, writeStatus: 'SIMULATED', verifiedOperations: [],
  });
  vi.setSystemTime(new Date(expiresAt));
  expect((await evaluateRepositoryCapabilities({ ...input, token: { ...token, expiresAt: '2026-12-15T13:00:00Z' } }))
    .verifiedOperations).toEqual([]);
});
