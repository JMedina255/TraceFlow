import type { IGitHubApiClient, InstallationToken } from './github-api.client.js';
import type { GitHubRepoDetails } from './github.entity.js';
import { validateGitBranchName } from './github-config-context.js';
import {
  evaluateMissingAppPermissions,
  LINK_GITHUB_APP_PERMISSIONS,
  READ_GITHUB_APP_PERMISSIONS,
} from './github-diagnostics.js';

const operations = ['CREATE_REF', 'DELETE_REF', 'UPDATE_REF'] as const;
export type RefOperation = typeof operations[number];
const maxAgeMs = 24 * 60 * 60 * 1000;

export interface RefEvidence {
  installationId: number;
  repositoryId: number;
  ref: string;
  operation: RefOperation;
  verifiedAt: string;
  expiresAt: string;
}

export interface RepositoryCapabilities {
  branch: string;
  read: boolean;
  writeGranted: boolean;
  canLink: boolean;
  simulatedLink: boolean;
  writeStatus: 'SIMULATED' | 'NOT_GRANTED' | 'NOT_VERIFIED' | 'RESTRICTED' | 'UNAVAILABLE' | 'VERIFIED';
  verifiedOperations: Pick<RefEvidence, 'ref' | 'operation' | 'expiresAt'>[];
}

function activeEvidence(installationId: number, repositoryId: number): RefEvidence[] {
  try {
    const entries = JSON.parse(process.env.GITHUB_REF_OPERATION_EVIDENCE ?? '[]') as RefEvidence[];
    const now = Date.now();
    if (!Array.isArray(entries)) return [];
    return entries.filter(entry => {
      if (!entry || entry.installationId !== installationId || entry.repositoryId !== repositoryId ||
          !operations.includes(entry.operation) || typeof entry.ref !== 'string' ||
          !entry.ref.startsWith('refs/heads/') || validateGitBranchName(entry.ref.slice('refs/heads/'.length)) ||
          typeof entry.verifiedAt !== 'string' || typeof entry.expiresAt !== 'string') return false;
      const start = Date.parse(entry.verifiedAt);
      const end = Date.parse(entry.expiresAt);
      return start <= now && now < end && end - start <= maxAgeMs;
    });
  } catch {
    return [];
  }
}

// The caller supplies a repository verified against this installation's token catalog.
export async function evaluateRepositoryCapabilities(input: {
  client: IGitHubApiClient;
  installationId: number;
  installationPermissions: Record<string, string>;
  accountIdVerified: boolean;
  token?: InstallationToken;
  repository: GitHubRepoDetails;
  branch: string;
  selectedBranchOnly?: boolean;
}): Promise<RepositoryCapabilities> {
  const { client, installationId, installationPermissions, token, repository, branch } = input;
  const validToken = token && Date.parse(token.expiresAt) > Date.now();
  const grants = [installationPermissions, token?.permissions];
  const read = client.isMock || Boolean(validToken) && grants.every(permissions =>
    evaluateMissingAppPermissions(permissions, READ_GITHUB_APP_PERMISSIONS).length === 0);
  const writeGranted = !client.isMock && Boolean(validToken) && grants.every(permissions =>
    evaluateMissingAppPermissions(permissions, LINK_GITHUB_APP_PERMISSIONS).length === 0);
  const result: RepositoryCapabilities = {
    branch, read, writeGranted, canLink: false,
    simulatedLink: client.isMock && repository.permissions.push &&
      evaluateMissingAppPermissions(installationPermissions, LINK_GITHUB_APP_PERMISSIONS).length === 0,
    writeStatus: client.isMock ? 'SIMULATED' : writeGranted ? 'NOT_VERIFIED' : 'NOT_GRANTED',
    verifiedOperations: [],
  };
  if (!writeGranted || !input.accountIdVerified) return result;

  const target = `refs/heads/${branch}`;
  const byRef = new Map<string, RefEvidence[]>();
  for (const entry of activeEvidence(installationId, repository.id)) {
    if (input.selectedBranchOnly && entry.ref !== target) continue;
    const existing = byRef.get(entry.ref) ?? [];
    if (!existing.some(previous => previous.operation === entry.operation)) {
      existing.push(entry);
      byRef.set(entry.ref, existing);
    }
  }

  await Promise.all([...byRef].map(async ([ref, entries]) => {
    const name = ref.slice('refs/heads/'.length);
    const tracksUpdate = entries.some(entry => entry.operation === 'UPDATE_REF');
    try {
      const rules = await client.getBranchRules(repository.owner.login, repository.name, name, installationId, token?.token);
      const current = tracksUpdate
        ? await client.getBranch(repository.owner.login, repository.name, name, installationId, token?.token)
        : null;
      // A rule or indeterminate protection status requires a separate authorization assessment.
      if (rules.length > 0 || (tracksUpdate && (current?.protected !== false || current.name !== name))) {
        if (target === ref) result.writeStatus = 'RESTRICTED';
        return;
      }
      for (const { operation, expiresAt } of entries) {
        if (Date.parse(expiresAt) > Date.now()) result.verifiedOperations.push({ ref, operation, expiresAt });
      }
    } catch {
      if (target === ref) result.writeStatus = 'UNAVAILABLE';
    }
  }));
  result.verifiedOperations.sort((a, b) => a.ref.localeCompare(b.ref) || a.operation.localeCompare(b.operation));
  if (token && Date.parse(token.expiresAt) <= Date.now()) {
    return { ...result, read: false, writeGranted: false, writeStatus: 'NOT_GRANTED', verifiedOperations: [] };
  }
  result.canLink = result.verifiedOperations.some(item => item.ref === target && item.operation === 'UPDATE_REF');
  if (result.canLink) result.writeStatus = 'VERIFIED';
  return result;
}
