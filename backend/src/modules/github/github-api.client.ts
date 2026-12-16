import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import { Injectable, Logger } from '@nestjs/common';
import type {
  GitHubBranchSummary,
  GitHubCollaboratorSummary,
  GitHubCommitDetails,
  GitHubInstallationDetails,
  GitHubRepoDetails,
} from './github.entity.js';
import {
  type GitHubAppProbeResult,
  LINK_GITHUB_APP_PERMISSIONS,
  sanitizeGitHubDiagnosticText,
} from './github-diagnostics.js';

export interface InstallationToken {
  token: string;
  expiresAt: string;
  permissions?: Record<string, string>;
}

export interface GitHubAppWebhookConfigResult {
  configured: boolean;
  active: boolean;
  url: string | null;
  tlsVerified: boolean;
  secretConfiguredOnGitHub: boolean;
  contentType: string | null;
  appEvents: string[];
}

export interface GitHubRepoTreeEntry {
  path: string;
  type: 'blob' | 'tree';
  sha: string;
  size: number | null;
}

export interface GitHubCommitHistoryItem {
  sha: string;
  shortSha: string;
  message: string;
  authorName: string;
  authorLogin: string | null;
  authorEmail: string | null;
  date: string;
  htmlUrl: string | null;
}

export interface GitHubCommitDiffFile {
  filename: string;
  previousFilename: string | null;
  status: 'added' | 'modified' | 'removed' | 'renamed' | 'copied' | 'changed';
  additions: number;
  deletions: number;
  changes: number;
  patch?: string | null;
}

export interface GitHubCompareCommitsResult {
  baseRef: string;
  headRef: string;
  status: 'identical' | 'ahead' | 'behind' | 'diverged';
  aheadBy: number;
  behindBy: number;
  totalCommits: number;
  htmlUrl: string | null;
  files: GitHubCommitDiffFile[];
  commits: GitHubCommitHistoryItem[];
}

export interface IGitHubApiClient {
  readonly isMock: boolean;
  generateAppJwt(): string;
  probeAppConnection(): Promise<GitHubAppProbeResult>;
  getAppWebhookConfig(): Promise<GitHubAppWebhookConfigResult>;
  getInstallationAccessToken(installationId: number): Promise<InstallationToken>;
  getInstallation(installationId: number): Promise<GitHubInstallationDetails>;
  listInstallationRepositories(installationId: number, accessToken?: string): Promise<GitHubRepoDetails[]>;
  listBranches(
    owner: string,
    repo: string,
    installationId?: number,
    page?: number,
    perPage?: number,
  ): Promise<{ branches: GitHubBranchSummary[]; hasMore: boolean }>;
  listCollaborators(
    owner: string,
    repo: string,
    installationId: number,
    page: number,
    perPage: number,
  ): Promise<{ collaborators: GitHubCollaboratorSummary[]; hasMore: boolean }>;
  getRepository(owner: string, repo: string, installationId?: number, accessToken?: string): Promise<GitHubRepoDetails>;
  getBranch(owner: string, repo: string, branch: string, installationId?: number, accessToken?: string): Promise<{ name: string; sha: string; protected?: boolean }>;
  getBranchRules(owner: string, repo: string, branch: string, installationId: number, accessToken?: string): Promise<string[]>;
  getCommit(owner: string, repo: string, commitSha: string, installationId?: number): Promise<GitHubCommitDetails>;
  listRepositoryPaths?(
    owner: string,
    repo: string,
    branch: string,
    installationId: number,
  ): Promise<{ branch: string; truncated: boolean; entries: GitHubRepoTreeEntry[] }>;
  listCommits?(
    owner: string,
    repo: string,
    branchOrSha: string,
    installationId: number,
    filePath?: string,
    perPage?: number,
  ): Promise<GitHubCommitHistoryItem[]>;
  compareRefs?(
    owner: string,
    repo: string,
    baseRef: string,
    headRef: string,
    installationId: number,
  ): Promise<GitHubCompareCommitsResult>;
  validateRepoDraft(dto: { name: string; owner: string; visibility: string }): { valid: boolean; errors?: string[] };
}

@Injectable()
export class HttpGitHubApiClient implements IGitHubApiClient {
  readonly isMock = false;
  private readonly logger = new Logger(HttpGitHubApiClient.name);
  private readonly tokenCache = new Map<number, InstallationToken>();

  private async fetchGitHubRead(
    url: string,
    headers: Record<string, string>,
    timeoutMs = 8000,
  ): Promise<Response> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await fetch(url, {
          headers,
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (attempt === 0 && (res.status === 502 || res.status === 503 || res.status === 504)) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          continue;
        }
        return res;
      } catch (err) {
        lastError = err;
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          continue;
        }
      }
    }
    throw lastError;
  }

  private getPrivateKey(): string | null {
    if (process.env.GITHUB_APP_PRIVATE_KEY) {
      const raw = process.env.GITHUB_APP_PRIVATE_KEY;
      return raw.includes('\\n') ? raw.replace(/\\n/g, '\n') : raw;
    }
    if (process.env.GITHUB_APP_PRIVATE_KEY_PATH && fs.existsSync(process.env.GITHUB_APP_PRIVATE_KEY_PATH)) {
      return fs.readFileSync(process.env.GITHUB_APP_PRIVATE_KEY_PATH, 'utf8');
    }
    return null;
  }

  async probeAppConnection(): Promise<GitHubAppProbeResult> {
    const appId = process.env.GITHUB_APP_ID?.trim();
    const keyPath = process.env.GITHUB_APP_PRIVATE_KEY_PATH?.trim();
    const keyInline = process.env.GITHUB_APP_PRIVATE_KEY?.trim();

    if (!appId) {
      return {
        ok: false,
        state: 'NOT_CONFIGURED',
        reason: 'Falta definir GITHUB_APP_ID en el entorno del backend.',
        app: null,
      };
    }
    if (!keyInline && !keyPath) {
      return {
        ok: false,
        state: 'NOT_CONFIGURED',
        reason: 'Falta configurar GITHUB_APP_PRIVATE_KEY o GITHUB_APP_PRIVATE_KEY_PATH.',
        app: null,
      };
    }
    const privateKey = this.getPrivateKey();
    if (!privateKey || !privateKey.trim()) {
      return {
        ok: false,
        state: 'NOT_CONFIGURED',
        reason: 'El archivo indicado en GITHUB_APP_PRIVATE_KEY_PATH no está accesible o está vacío.',
        app: null,
      };
    }

    let jwt = '';
    try {
      jwt = this.generateAppJwt();
    } catch {
      return {
        ok: false,
        state: 'CONNECTION_ERROR',
        reason: 'No se pudo firmar el JWT RS256: verifica el formato PEM de la clave privada.',
        app: null,
      };
    }

    try {
      const response = await this.fetchGitHubRead('https://api.github.com/app', {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${jwt}`,
        'X-GitHub-Api-Version': '2022-11-28',
      });
      if (!response.ok) {
        return {
          ok: false,
          state: 'CONNECTION_ERROR',
          reason: `GitHub rechazó la autenticación de la GitHub App (HTTP ${response.status}).`,
          app: null,
        };
      }
      const data: any = await response.json();
      return {
        ok: true,
        state: 'AUTHENTICATED',
        reason: null,
        app: {
          id: typeof data.id === 'number' ? data.id : null,
          slug: typeof data.slug === 'string' ? data.slug : (process.env.GITHUB_APP_SLUG?.trim() || null),
          name: typeof data.name === 'string' ? data.name : null,
          htmlUrl: typeof data.html_url === 'string' ? data.html_url : null,
          permissions: (data.permissions && typeof data.permissions === 'object') ? data.permissions : {},
        },
      };
    } catch (err: any) {
      return {
        ok: false,
        state: 'CONNECTION_ERROR',
        reason: sanitizeGitHubDiagnosticText(
          err?.message || 'Error de red o tiempo de espera al conectar con api.github.com.',
        ),
        app: null,
      };
    }
  }

  /**
   * Inspects the GitHub App subscriptions and webhook configuration via App JWT
   * without returning any secret value.
   */
  async getAppWebhookConfig(): Promise<GitHubAppWebhookConfigResult> {
    const jwt = this.generateAppJwt();
    const headers = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${jwt}`,
      'X-GitHub-Api-Version': '2022-11-28',
    };
    const [appRes, hookRes] = await Promise.all([
      this.fetchGitHubRead('https://api.github.com/app', headers),
      this.fetchGitHubRead('https://api.github.com/app/hook/config', headers),
    ]);

    if (!appRes.ok) {
      throw Object.assign(new Error(`GitHub rechazó consulta /app (HTTP ${appRes.status}).`), { status: appRes.status });
    }
    const appData: any = await appRes.json();
    const appEvents = Array.isArray(appData.events) ? appData.events.map(String) : [];

    if (hookRes.status === 404) {
      return {
        configured: false,
        active: false,
        url: null,
        tlsVerified: false,
        secretConfiguredOnGitHub: false,
        contentType: null,
        appEvents,
      };
    }
    if (!hookRes.ok) {
      throw Object.assign(new Error(`GitHub rechazó consulta /app/hook/config (HTTP ${hookRes.status}).`), {
        status: hookRes.status,
      });
    }

    const hookData: any = await hookRes.json();
    const rawUrl = typeof hookData.url === 'string' ? hookData.url.trim() : '';
    let parsedUrl: URL | null = null;
    try {
      if (rawUrl) parsedUrl = new URL(rawUrl);
    } catch {
      parsedUrl = null;
    }
    const insecureRaw = hookData.insecure_ssl;
    const insecureSslEnabled = insecureRaw === '1' || insecureRaw === 1 || insecureRaw === true;
    const tlsVerified = Boolean(parsedUrl && parsedUrl.protocol === 'https:' && !insecureSslEnabled);
    const secretConfiguredOnGitHub = Boolean(
      typeof hookData.secret === 'string' ? hookData.secret.trim() : hookData.secret,
    );
    const sanitizedUrl = parsedUrl ? sanitizeGitHubDiagnosticText(`${parsedUrl.origin}${parsedUrl.pathname}`) : null;
    const configured = Boolean(parsedUrl);

    return {
      configured,
      active: configured && secretConfiguredOnGitHub,
      url: sanitizedUrl,
      tlsVerified,
      secretConfiguredOnGitHub,
      contentType: typeof hookData.content_type === 'string' ? hookData.content_type : null,
      appEvents,
    };
  }

  generateAppJwt(): string {
    const appId = process.env.GITHUB_APP_ID;
    const privateKey = this.getPrivateKey();

    if (!appId || !privateKey) {
      throw new Error(
        '[GitHubAuthError] Credenciales incompletas de GitHub App: GITHUB_APP_ID o GITHUB_APP_PRIVATE_KEY ausentes.'
      );
    }

    const now = Math.floor(Date.now() / 1000);
    const payload = {
      iat: now - 60, // 60 segundos en el pasado para drift de reloj
      exp: now + 600, // Máximo 10 minutos según documentación GitHub
      iss: appId,
    };

    const header = { alg: 'RS256', typ: 'JWT' };
    const encodedHeader = Buffer.from(JSON.stringify(header)).toString('base64url');
    const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');

    const sign = crypto.createSign('RSA-SHA256');
    sign.update(`${encodedHeader}.${encodedPayload}`);
    const signature = sign.sign(privateKey, 'base64url');

    return `${encodedHeader}.${encodedPayload}.${signature}`;
  }

  async getInstallationAccessToken(installationId: number): Promise<InstallationToken> {
    // 1. Revisar caché en memoria (reutilizar si faltan más de 5 minutos para expirar)
    const cached = this.tokenCache.get(installationId);
    const nowMs = Date.now();
    if (cached && Date.parse(cached.expiresAt) - nowMs > 5 * 60 * 1000) return cached;

    // 2. Generar JWT de GitHub App bajo demanda
    const appJwt = this.generateAppJwt();

    // 3. Solicitar Installation Access Token a la API de GitHub
    const url = `https://api.github.com/app/installations/${installationId}/access_tokens`;
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${appJwt}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });

    if (!response.ok) {
      this.logger.error(`GitHub rechazó la solicitud de token de instalación con HTTP ${response.status}.`);
      throw new Error(`[GitHubApiError ${response.status}] No se pudo generar token para la instalación ${installationId}`);
    }

    const data: any = await response.json();
    if (typeof data.token !== 'string' || !data.token || !(Date.parse(data.expires_at) > Date.now())) {
      throw new Error('GitHub devolvió un token de instalación inválido o vencido.');
    }
    const token: InstallationToken = {
      token: data.token,
      expiresAt: data.expires_at,
      permissions: data.permissions,
    };
    this.tokenCache.set(installationId, token);
    return token;
  }

  async getInstallation(installationId: number): Promise<GitHubInstallationDetails> {
    const jwt = this.generateAppJwt();
    const url = `https://api.github.com/app/installations/${installationId}`;

    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${jwt}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });

    if (!response.ok) {
      this.logger.error(`Error al consultar instalación ${installationId} con HTTP ${response.status}.`);
      const error: any = new Error(`[GitHubApiError ${response.status}] Instalación ${installationId} no encontrada`);
      error.status = response.status;
      error.code = response.status === 404 ? 'INSTALLATION_NOT_FOUND' : 'GITHUB_API_ERROR';
      throw error;
    }

    const data: any = await response.json();
    return {
      id: data.id,
      account: {
        login: data.account?.login || 'unknown',
        id: data.account?.id || 0,
        type: data.account?.type === 'User' ? 'User' : 'Organization',
      },
      repository_selection: data.repository_selection || 'selected',
      permissions: data.permissions || {},
      html_url: data.html_url || '',
      app_id: typeof data.app_id === 'number' ? data.app_id : undefined,
      target_type: data.target_type || undefined,
      suspended_at: data.suspended_at ?? null,
      events: Array.isArray(data.events) ? data.events.map(String) : undefined,
    };
  }

  async getBranch(
    owner: string,
    repo: string,
    branch: string,
    installationId?: number,
    accessToken?: string,
  ): Promise<{ name: string; sha: string; protected?: boolean }> {
    if (!installationId) {
      throw new Error('[GitHubError] installationId obligatorio para consultar ramas en repositorios.');
    }
    const token = accessToken ?? (await this.getInstallationAccessToken(installationId)).token;
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches/${encodeURIComponent(branch)}`;

    const response = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `token ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      this.logger.error(`GitHub rechazó la consulta de rama con HTTP ${response.status}.`);
      const error: any = new Error(
        `[GitHubApiError ${response.status}] Rama '${branch}' no encontrada en '${owner}/${repo}'`
      );
      error.status = response.status;
      error.code = response.status === 404 ? 'BRANCH_NOT_FOUND' : 'GITHUB_API_ERROR';
      throw error;
    }

    const data: any = await response.json();
    if (data.name !== branch || !/^[a-f0-9]{40}$/i.test(data.commit?.sha ?? '')) {
      throw new Error('GitHub devolvió metadatos de rama inválidos.');
    }
    return {
      name: data.name,
      sha: data.commit.sha,
      protected: typeof data.protected === 'boolean' ? data.protected : undefined,
    };
  }

  async getBranchRules(owner: string, repo: string, branch: string, installationId: number, accessToken?: string): Promise<string[]> {
    const token = accessToken ?? (await this.getInstallationAccessToken(installationId)).token;
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/rules/branches/${encodeURIComponent(branch)}?per_page=100`;
    const response = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `token ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`No se pudieron consultar las reglas de rama (HTTP ${response.status}).`);
    const rules = await response.json() as Array<{ type: string }>;
    if (!Array.isArray(rules) || rules.some(rule => typeof rule?.type !== 'string')) {
      throw new Error('GitHub devolvió reglas de rama inválidas.');
    }
    return rules.map(rule => rule.type);
  }

  async listInstallationRepositories(installationId: number, accessToken?: string): Promise<GitHubRepoDetails[]> {
    const token = accessToken ?? (await this.getInstallationAccessToken(installationId)).token;
    const allRepos: GitHubRepoDetails[] = [];
    for (let page = 1; page <= 5; page++) {
      const url = `https://api.github.com/installation/repositories?per_page=100&page=${page}`;
      const response = await fetch(url, {
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `token ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
        },
        signal: AbortSignal.timeout(8000),
        redirect: 'error',
      });

      if (!response.ok) {
        throw new Error(`[GitHubApiError ${response.status}] Error al listar repositorios de la instalación ${installationId}`);
      }

      const data: any = await response.json();
      const batch = (data.repositories || []).map((r: any) => ({
        id: r.id,
        name: r.name,
        full_name: r.full_name,
        owner: {
          login: r.owner.login,
          id: r.owner.id,
          type: r.owner.type,
        },
        private: r.private,
        default_branch: r.default_branch || 'main',
        visibility: r.visibility || (r.private ? 'private' : 'public'),
        permissions: {
          admin: r.permissions?.admin ?? false,
          push: r.permissions?.push ?? false,
          pull: r.permissions?.pull ?? false,
        },
        html_url: r.html_url,
        description: r.description,
      }));
      allRepos.push(...batch);
      if (batch.length < 100) break;
    }
    return allRepos;
  }

  async listBranches(
    owner: string,
    repo: string,
    installationId?: number,
    page = 1,
    perPage = 20,
  ): Promise<{ branches: GitHubBranchSummary[]; hasMore: boolean }> {
    if (!installationId) {
      throw new Error('[GitHubError] installationId obligatorio para listar ramas en repositorios.');
    }
    const { token } = await this.getInstallationAccessToken(installationId);
    const safePage = Math.max(1, Math.min(page, 100));
    const safePerPage = Math.max(1, Math.min(perPage, 50));
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches?per_page=${safePerPage}&page=${safePage}`;
    const response = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `token ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      const error: any = new Error(
        `[GitHubApiError ${response.status}] No fue posible listar ramas de '${owner}/${repo}'.`
      );
      error.status = response.status;
      error.code = response.status === 404 ? 'REPO_NOT_FOUND' : 'GITHUB_API_ERROR';
      throw error;
    }

    const data: any[] = await response.json();
    const branches: GitHubBranchSummary[] = (Array.isArray(data) ? data : []).map((b: any) => ({
      name: String(b.name || ''),
      commitSha: String(b.commit?.sha || ''),
      protected: Boolean(b.protected),
    }));
    return { branches, hasMore: branches.length >= safePerPage };
  }

  async listCollaborators(
    owner: string,
    repo: string,
    installationId: number,
    page: number,
    perPage: number,
  ): Promise<{ collaborators: GitHubCollaboratorSummary[]; hasMore: boolean }> {
    const { token } = await this.getInstallationAccessToken(installationId);
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/collaborators?per_page=${perPage}&page=${page}`;
    const response = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `token ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      throw Object.assign(new Error('GitHub no permitió consultar los colaboradores.'), { status: response.status });
    }

    const data = await response.json() as Array<{
      login: string;
      role_name?: string;
      permissions?: GitHubCollaboratorSummary['permissions'];
    }>;
    if (!Array.isArray(data) || data.some(item => typeof item?.login !== 'string' || !item.login)) {
      throw new Error('Respuesta inválida de colaboradores GitHub.');
    }
    const collaborators = data.map(({ login, role_name, permissions }) => {
      const available: GitHubCollaboratorSummary['permissions'] = {};
      for (const key of ['pull', 'triage', 'push', 'maintain', 'admin'] as const) {
        const value = permissions?.[key];
        if (typeof value === 'boolean') available[key] = value;
      }
      return { login, roleName: typeof role_name === 'string' ? role_name : null, permissions: available };
    });
    const hasMore = (response.headers.get('link') ?? '').split(',').some(link => /;\s*rel="next"\s*$/i.test(link));
    return { collaborators, hasMore };
  }

  async getRepository(owner: string, repo: string, installationId?: number, accessToken?: string): Promise<GitHubRepoDetails> {
    let authHeader = '';
    if (installationId) {
      const token = accessToken ?? (await this.getInstallationAccessToken(installationId)).token;
      authHeader = `token ${token}`;
    } else {
      const appJwt = this.generateAppJwt();
      authHeader = `Bearer ${appJwt}`;
    }

    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    const response = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: authHeader,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });

    if (response.status === 404) {
      const error: any = new Error(`Repositorio '${owner}/${repo}' no encontrado en GitHub.`);
      error.code = 'REPO_NOT_FOUND';
      throw error;
    }

    if (!response.ok) {
      const error: any = new Error(`[GitHubApiError ${response.status}] Error al consultar repositorio '${owner}/${repo}'.`);
      error.status = response.status;
      throw error;
    }

    const r: any = await response.json();
    return {
      id: r.id,
      name: r.name,
      full_name: r.full_name,
      owner: {
        login: r.owner.login,
        id: r.owner.id,
        type: r.owner.type,
      },
      private: r.private,
      default_branch: r.default_branch || 'main',
      visibility: r.visibility || (r.private ? 'private' : 'public'),
      permissions: {
        admin: r.permissions?.admin ?? false,
        push: r.permissions?.push ?? false,
        pull: r.permissions?.pull ?? true,
      },
      html_url: r.html_url,
      description: r.description,
    };
  }

  async getCommit(
    owner: string,
    repo: string,
    commitSha: string,
    installationId?: number
  ): Promise<GitHubCommitDetails> {
    if (!installationId) {
      throw new Error('[GitHubError] installationId obligatorio para consultar commits en repositorios.');
    }
    const { token } = await this.getInstallationAccessToken(installationId);
    const url = `https://api.github.com/repos/${owner}/${repo}/commits/${commitSha}`;

    const response = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `token ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });

    if (!response.ok) {
      const errText = await response.text();
      this.logger.error(`Commit '${commitSha}' no encontrado en '${owner}/${repo}': ${errText}`);
      const error: any = new Error(
        `[GitHubApiError ${response.status}] Commit '${commitSha}' no encontrado en '${owner}/${repo}'`
      );
      error.status = response.status;
      error.code = response.status === 404 ? 'COMMIT_NOT_FOUND' : 'GITHUB_API_ERROR';
      throw error;
    }

    const data: any = await response.json();
    return {
      sha: data.sha,
      message: data.commit?.message || '',
      author: {
        name: data.commit?.author?.name || 'unknown',
        email: data.commit?.author?.email || 'unknown',
        date: data.commit?.author?.date || new Date().toISOString(),
      },
      files: (data.files || []).map((f: any) => ({
        filename: f.filename,
        status: f.status,
        previous_filename: f.previous_filename,
        additions: f.additions || 0,
        deletions: f.deletions || 0,
        changes: f.changes || 0,
        patch: f.patch,
      })),
    };
  }

  async listRepositoryPaths(
    owner: string,
    repo: string,
    branch: string,
    installationId: number,
  ): Promise<{ branch: string; truncated: boolean; entries: GitHubRepoTreeEntry[] }> {
    const { token } = await this.getInstallationAccessToken(installationId);
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`;
    const response = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `token ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });

    if (response.status === 404 || response.status === 409) {
      return { branch, truncated: false, entries: [] };
    }
    if (!response.ok) {
      throw Object.assign(
        new Error(`[GitHubApiError ${response.status}] No fue posible listar recursos del repositorio '${owner}/${repo}'.`),
        { status: response.status },
      );
    }

    const data = (await response.json()) as {
      truncated?: boolean;
      tree?: Array<{ path?: string; type?: string; sha?: string; size?: number }>;
    };
    const entries: GitHubRepoTreeEntry[] = (Array.isArray(data.tree) ? data.tree : [])
      .filter((item) => typeof item.path === 'string' && (item.type === 'blob' || item.type === 'tree'))
      .map((item) => ({
        path: item.path!,
        type: item.type as 'blob' | 'tree',
        sha: String(item.sha || ''),
        size: typeof item.size === 'number' ? item.size : null,
      }))
      .sort((a, b) => a.path.localeCompare(b.path))
      .slice(0, 300);

    return {
      branch,
      truncated: Boolean(data.truncated) || (data.tree?.length ?? 0) > 300,
      entries,
    };
  }

  async listCommits(
    owner: string,
    repo: string,
    branchOrSha: string,
    installationId: number,
    filePath?: string,
    perPage = 15,
  ): Promise<GitHubCommitHistoryItem[]> {
    const { token } = await this.getInstallationAccessToken(installationId);
    const safePerPage = Math.max(1, Math.min(perPage, 30));
    const params = new URLSearchParams({
      sha: branchOrSha,
      per_page: String(safePerPage),
    });
    if (filePath && filePath.trim()) {
      params.set('path', filePath.trim());
    }
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?${params.toString()}`;
    const response = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `token ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });

    if (response.status === 404 || response.status === 409) {
      return [];
    }
    if (!response.ok) {
      throw Object.assign(
        new Error(`[GitHubApiError ${response.status}] No fue posible consultar commits de '${owner}/${repo}'.`),
        { status: response.status },
      );
    }

    const data = (await response.json()) as Array<{
      sha?: string;
      html_url?: string;
      author?: { login?: string } | null;
      commit?: {
        message?: string;
        author?: { name?: string; email?: string; date?: string };
      };
    }>;

    return (Array.isArray(data) ? data : [])
      .filter((item) => typeof item.sha === 'string' && item.sha.length > 0)
      .map((item) => ({
        sha: item.sha!,
        shortSha: item.sha!.slice(0, 8),
        message: String(item.commit?.message || '').split('\n')[0],
        authorName: String(item.commit?.author?.name || 'Desconocido'),
        authorLogin: item.author?.login ? String(item.author.login) : null,
        authorEmail: item.commit?.author?.email ? String(item.commit.author.email) : null,
        date: String(item.commit?.author?.date || new Date().toISOString()),
        htmlUrl: item.html_url ? String(item.html_url) : null,
      }));
  }

  async compareRefs(
    owner: string,
    repo: string,
    baseRef: string,
    headRef: string,
    installationId: number,
  ): Promise<GitHubCompareCommitsResult> {
    if (!installationId) {
      throw new Error('[GitHubError] installationId obligatorio para comparar versiones en repositorio.');
    }
    const { token } = await this.getInstallationAccessToken(installationId);
    const url = `https://api.github.com/repos/${owner}/${repo}/compare/${encodeURIComponent(baseRef)}...${encodeURIComponent(headRef)}`;

    const response = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `token ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      throw Object.assign(
        new Error(`[GitHubApiError ${response.status}] No fue posible comparar '${baseRef}...${headRef}' en '${owner}/${repo}'.`),
        { status: response.status },
      );
    }

    const data = (await response.json()) as {
      status?: string;
      ahead_by?: number;
      behind_by?: number;
      total_commits?: number;
      html_url?: string;
      files?: Array<{
        filename?: string;
        previous_filename?: string;
        status?: string;
        additions?: number;
        deletions?: number;
        changes?: number;
        patch?: string;
      }>;
      commits?: Array<{
        sha?: string;
        html_url?: string;
        author?: { login?: string } | null;
        commit?: {
          message?: string;
          author?: { name?: string; email?: string; date?: string };
        };
      }>;
    };

    const normalizeFileStatus = (raw?: string): GitHubCommitDiffFile['status'] => {
      switch (raw) {
        case 'added':
        case 'modified':
        case 'removed':
        case 'renamed':
        case 'copied':
          return raw;
        default:
          return 'changed';
      }
    };

    const normalizeCompareStatus = (raw?: string): GitHubCompareCommitsResult['status'] => {
      switch (raw) {
        case 'identical':
        case 'ahead':
        case 'behind':
          return raw;
        default:
          return 'diverged';
      }
    };

    return {
      baseRef,
      headRef,
      status: normalizeCompareStatus(data.status),
      aheadBy: Number(data.ahead_by ?? 0),
      behindBy: Number(data.behind_by ?? 0),
      totalCommits: Number(data.total_commits ?? (data.commits?.length ?? 0)),
      htmlUrl: data.html_url ? String(data.html_url) : null,
      files: (Array.isArray(data.files) ? data.files : [])
        .filter((f) => typeof f.filename === 'string' && f.filename.length > 0)
        .map((f) => ({
          filename: String(f.filename),
          previousFilename: f.previous_filename ? String(f.previous_filename) : null,
          status: normalizeFileStatus(f.status),
          additions: Number(f.additions ?? 0),
          deletions: Number(f.deletions ?? 0),
          changes: Number(f.changes ?? 0),
          patch: f.patch ? String(f.patch).slice(0, 4000) : null,
        })),
      commits: (Array.isArray(data.commits) ? data.commits : [])
        .filter((item) => typeof item.sha === 'string' && item.sha.length > 0)
        .map((item) => ({
          sha: item.sha!,
          shortSha: item.sha!.slice(0, 8),
          message: String(item.commit?.message || '').split('\n')[0],
          authorName: String(item.commit?.author?.name || 'Desconocido'),
          authorLogin: item.author?.login ? String(item.author.login) : null,
          authorEmail: item.commit?.author?.email ? String(item.commit.author.email) : null,
          date: String(item.commit?.author?.date || new Date().toISOString()),
          htmlUrl: item.html_url ? String(item.html_url) : null,
        })),
    };
  }

  validateRepoDraft(dto: { name: string; owner: string; visibility: string }): { valid: boolean; errors?: string[] } {
    const errors: string[] = [];
    if (!dto.name || !/^[a-zA-Z0-9_.-]+$/.test(dto.name)) {
      errors.push('El nombre del repositorio solo puede contener caracteres alfanuméricos, guiones y puntos.');
    }
    if (dto.name && dto.name.length > 100) {
      errors.push('El nombre del repositorio no puede exceder 100 caracteres.');
    }
    if (!['public', 'private', 'internal'].includes(dto.visibility)) {
      errors.push("La visibilidad debe ser 'public', 'private' o 'internal'.");
    }
    return {
      valid: errors.length === 0,
      errors: errors.length > 0 ? errors : undefined,
    };
  }
}

@Injectable()
export class MockGitHubApiClient implements IGitHubApiClient {
  readonly isMock = true;

  async getAppWebhookConfig(): Promise<GitHubAppWebhookConfigResult> {
    return {
      configured: false,
      active: false,
      url: null,
      tlsVerified: false,
      secretConfiguredOnGitHub: false,
      contentType: null,
      appEvents: [],
    };
  }

  async getBranchRules(): Promise<string[]> {
    return [];
  }

  private mockInstallations: GitHubInstallationDetails[] = [
    {
      id: 12345678,
      account: { login: 'exodo-org', id: 501, type: 'Organization' },
      repository_selection: 'selected',
      permissions: { issues: 'write', contents: 'write', pull_requests: 'write', metadata: 'read' },
      html_url: 'https://github.com/organizations/exodo-org/settings/installations/12345678',
    },
    {
      id: 87654321,
      account: { login: 'otra-org', id: 999, type: 'Organization' },
      repository_selection: 'selected',
      permissions: { issues: 'write', contents: 'write', pull_requests: 'write', metadata: 'read' },
      html_url: 'https://github.com/organizations/otra-org/settings/installations/87654321',
    },
  ];

  private mockRepositories: GitHubRepoDetails[] = [
    {
      id: 101010101,
      name: 'TraceFlow',
      full_name: 'JMedina255/TraceFlow',
      owner: { login: 'JMedina255', id: 101, type: 'User' },
      private: true,
      default_branch: 'main',
      visibility: 'private',
      permissions: { admin: true, push: true, pull: true },
      html_url: 'https://github.com/JMedina255/TraceFlow',
      description: 'TraceFlow SCM Official Repository',
    },
    {
      id: 101010102,
      name: 'TraceFlow-Backend',
      full_name: 'JMedina255/TraceFlow-Backend',
      owner: { login: 'JMedina255', id: 101, type: 'User' },
      private: true,
      default_branch: 'main',
      visibility: 'private',
      permissions: { admin: true, push: true, pull: true },
      html_url: 'https://github.com/JMedina255/TraceFlow-Backend',
      description: 'TraceFlow SCM Backend Repository',
    },
    {
      id: 9001,
      name: 'pasarela-core',
      full_name: 'exodo-org/pasarela-core',
      owner: { login: 'exodo-org', id: 501, type: 'Organization' },
      private: true,
      default_branch: 'main',
      visibility: 'private',
      permissions: { admin: true, push: true, pull: true },
      html_url: 'https://github.com/exodo-org/pasarela-core',
      description: 'Motor transaccional de pagos de ÉXODO S.A.C.',
    },
    {
      id: 9002,
      name: 'traceflow-mobile',
      full_name: 'exodo-org/traceflow-mobile',
      owner: { login: 'exodo-org', id: 501, type: 'Organization' },
      private: true,
      default_branch: 'main',
      visibility: 'private',
      permissions: { admin: false, push: true, pull: true },
      html_url: 'https://github.com/exodo-org/traceflow-mobile',
      description: 'Aplicación móvil de gobernanza SCM',
    },
    {
      id: 9003,
      name: 'repositorio-solo-lectura',
      full_name: 'exodo-org/repositorio-solo-lectura',
      owner: { login: 'exodo-org', id: 501, type: 'Organization' },
      private: false,
      default_branch: 'main',
      visibility: 'public',
      permissions: { admin: false, push: false, pull: true }, // Push deshabilitado (para pruebas negativas)
      html_url: 'https://github.com/exodo-org/repositorio-solo-lectura',
      description: 'Repositorio público con permisos de solo lectura',
    },
    {
      id: 9004,
      name: 'billetera-fintech-repo',
      full_name: 'exodo-org/billetera-fintech-repo',
      owner: { login: 'exodo-org', id: 501, type: 'Organization' },
      private: true,
      default_branch: 'main',
      visibility: 'private',
      permissions: { admin: true, push: true, pull: true },
      html_url: 'https://github.com/exodo-org/billetera-fintech-repo',
      description: 'Repositorio oficial para pruebas de certificación',
    },
  ];

  generateAppJwt(): string {
    return 'mock_jwt_header.mock_jwt_payload.mock_signature';
  }

  async probeAppConnection(): Promise<GitHubAppProbeResult> {
    return {
      ok: true,
      state: 'MOCK',
      reason: 'Cliente simulado activo (ALLOW_MOCK_GITHUB=true / entorno de pruebas).',
      app: {
        id: 1234,
        slug: process.env.GITHUB_APP_SLUG?.trim() || 'traceflow-scm-mock',
        name: 'TraceFlow SCM (Simulado)',
        htmlUrl: null,
        permissions: { ...LINK_GITHUB_APP_PERMISSIONS },
      },
    };
  }

  async getInstallationAccessToken(installationId: number): Promise<{ token: string; expiresAt: string }> {
    if (installationId <= 0) {
      throw new Error(`[GitHubApiError 404] Instalación ${installationId} no encontrada`);
    }
    const expiresAt = new Date(Date.now() + 3600 * 1000).toISOString();
    return {
      token: `ghs_mockToken_${installationId}_${Date.now()}`,
      expiresAt,
    };
  }

  async getInstallation(installationId: number): Promise<GitHubInstallationDetails> {
    if (installationId <= 0) {
      const error: any = new Error(`Instalación ${installationId} inválida.`);
      error.status = 400;
      error.code = 'INVALID_INSTALLATION_ID';
      throw error;
    }
    const found = this.mockInstallations.find((inst) => inst.id === installationId);
    if (!found) {
      const error: any = new Error(`[GitHubApiError 404] Instalación GitHub '${installationId}' no encontrada.`);
      error.code = 'INSTALLATION_NOT_FOUND';
      error.status = 404;
      throw error;
    }
    return {
      ...found,
      suspended_at: found.suspended_at ?? null,
    };
  }

  async getBranch(
    owner: string,
    repo: string,
    branch: string,
    _installationId?: number
  ): Promise<{ name: string; sha: string }> {
    const repoDetails = await this.getRepository(owner, repo, _installationId);
    const customBranches = this.mockBranchesByRepo.get(repoDetails.id);
    if (customBranches !== undefined) {
      if (customBranches.includes(branch)) {
        return {
          name: branch,
          sha: 'e10adc3949ba59abbe56e057f20f883e12345678',
        };
      }
      const error: any = new Error(
        `[GitHubApiError 404] Rama '${branch}' no encontrada en el repositorio '${owner}/${repo}'.`
      );
      error.code = 'BRANCH_NOT_FOUND';
      error.status = 404;
      throw error;
    }
    if (
      branch === repoDetails.default_branch ||
      ['main', 'develop', 'staging', 'master'].includes(branch)
    ) {
      return {
        name: branch,
        sha: 'e10adc3949ba59abbe56e057f20f883e12345678',
      };
    }
    const error: any = new Error(
      `[GitHubApiError 404] Rama '${branch}' no encontrada en el repositorio '${owner}/${repo}'.`
    );
    error.code = 'BRANCH_NOT_FOUND';
    error.status = 404;
    throw error;
  }

  async listInstallationRepositories(installationId: number): Promise<GitHubRepoDetails[]> {
    if (installationId === 999999) {
      // Simula instalación sin repositorios asignados o permisos revocados
      return [];
    }
    return [...this.mockRepositories];
  }

  async listBranches(
    owner: string,
    repo: string,
    _installationId?: number,
    page = 1,
    perPage = 20,
  ): Promise<{ branches: GitHubBranchSummary[]; hasMore: boolean }> {
    const repoDetails = await this.getRepository(owner, repo, _installationId);
    const customBranches = this.mockBranchesByRepo.get(repoDetails.id);
    const names = customBranches !== undefined
      ? [...customBranches]
      : Array.from(new Set([repoDetails.default_branch, 'develop', 'release/v1']));
    const allBranches: GitHubBranchSummary[] = names.map((name, idx) => ({
      name,
      commitSha: `${String(idx + 1).repeat(8)}49ba59abbe56e057f20f883e12345678`,
      protected: name === repoDetails.default_branch,
    }));
    const safePage = Math.max(1, page);
    const safeSize = Math.max(1, perPage);
    const start = (safePage - 1) * safeSize;
    const branches = allBranches.slice(start, start + safeSize);
    return { branches, hasMore: start + safeSize < allBranches.length };
  }

  async listCollaborators(
    owner: string,
    repo: string,
    installationId: number,
    page: number,
    perPage: number,
  ): Promise<{ collaborators: GitHubCollaboratorSummary[]; hasMore: boolean }> {
    await this.getRepository(owner, repo, installationId);
    const collaborators: GitHubCollaboratorSummary[] = [
      { login: 'responsable-scm', roleName: 'admin', permissions: { pull: true, push: true, admin: true } },
      { login: 'lector-scm', roleName: 'read', permissions: { pull: true, push: false, admin: false } },
    ];
    const start = (page - 1) * perPage;
    return { collaborators: collaborators.slice(start, start + perPage), hasMore: start + perPage < collaborators.length };
  }

  async getRepository(owner: string, repo: string, _installationId?: number): Promise<GitHubRepoDetails> {
    const full = `${owner}/${repo}`.toLowerCase();
    const found = this.mockRepositories.find(
      (r) => r.full_name.toLowerCase() === full || (r.owner.login.toLowerCase() === owner.toLowerCase() && r.name.toLowerCase() === repo.toLowerCase())
    );

    if (!found) {
      const error: any = new Error(`Repositorio '${owner}/${repo}' no encontrado en GitHub.`);
      error.code = 'REPO_NOT_FOUND';
      error.status = 404;
      throw error;
    }

    return { ...found };
  }

  private mockCommits: Map<string, GitHubCommitDetails> = new Map();
  private mockBranchesByRepo: Map<number, string[]> = new Map();

  setMockRepoBranches(repoId: number, branches: string[] | null): void {
    if (branches === null) this.mockBranchesByRepo.delete(repoId);
    else this.mockBranchesByRepo.set(repoId, [...branches]);
  }

  addMockCommit(commit: GitHubCommitDetails): void {
    this.mockCommits.set(commit.sha, commit);
  }

  async getCommit(
    _owner: string,
    _repo: string,
    commitSha: string,
    _installationId?: number
  ): Promise<GitHubCommitDetails> {
    if (this.mockCommits.has(commitSha)) {
      return this.mockCommits.get(commitSha)!;
    }
    return {
      sha: commitSha,
      message: 'feat: sincronización git de componentes ECS',
      author: {
        name: 'Joan Medina',
        email: 'jmedina@exodo.pe',
        date: new Date().toISOString(),
      },
      files: [
        {
          filename: 'src/main.ts',
          status: 'modified',
          additions: 10,
          deletions: 2,
          changes: 12,
        },
      ],
    };
  }

  async listRepositoryPaths(
    _owner: string,
    _repo: string,
    branch: string,
  ): Promise<{ branch: string; truncated: boolean; entries: GitHubRepoTreeEntry[] }> {
    return {
      branch,
      truncated: false,
      entries: [
        { path: 'src', type: 'tree', sha: '1'.repeat(40), size: null },
        { path: 'src/auth/jwt.service.ts', type: 'blob', sha: '2'.repeat(40), size: 2048 },
        { path: 'docs', type: 'tree', sha: '3'.repeat(40), size: null },
        { path: 'docs/architecture.md', type: 'blob', sha: '4'.repeat(40), size: 4096 },
      ],
    };
  }

  async listCommits(
    owner: string,
    repo: string,
    branchOrSha: string,
    _installationId: number,
    filePath?: string,
  ): Promise<GitHubCommitHistoryItem[]> {
    const shaVal = 'a'.repeat(40);
    return [
      {
        sha: shaVal,
        shortSha: shaVal.slice(0, 8),
        message: filePath ? `feat: actualización en ${filePath}` : `feat: estado base de rama ${branchOrSha}`,
        authorName: 'Joan Medina',
        authorLogin: 'JMedina255',
        authorEmail: 'jmedina@exodo.pe',
        date: new Date().toISOString(),
        htmlUrl: `https://github.com/${owner}/${repo}/commit/${shaVal}`,
      },
    ];
  }

  async compareRefs(
    owner: string,
    repo: string,
    baseRef: string,
    headRef: string,
  ): Promise<GitHubCompareCommitsResult> {
    const identical = baseRef === headRef;
    return {
      baseRef,
      headRef,
      status: identical ? 'identical' : 'ahead',
      aheadBy: identical ? 0 : 1,
      behindBy: 0,
      totalCommits: identical ? 0 : 1,
      htmlUrl: `https://github.com/${owner}/${repo}/compare/${encodeURIComponent(baseRef)}...${encodeURIComponent(headRef)}`,
      files: identical
        ? []
        : [
            {
              filename: 'src/auth/jwt.service.ts',
              previousFilename: null,
              status: 'modified',
              additions: 14,
              deletions: 3,
              changes: 17,
              patch: '@@ -10,3 +10,14 @@ export function verifyToken() {}',
            },
          ],
      commits: identical
        ? []
        : [
            {
              sha: 'a'.repeat(40),
              shortSha: 'aaaaaaaa',
              message: `feat: cambios entre ${baseRef} y ${headRef}`,
              authorName: 'Joan Medina',
              authorLogin: 'JMedina255',
              authorEmail: 'jmedina@exodo.pe',
              date: new Date().toISOString(),
              htmlUrl: `https://github.com/${owner}/${repo}/commit/${'a'.repeat(40)}`,
            },
          ],
    };
  }

  validateRepoDraft(dto: { name: string; owner: string; visibility: string }): { valid: boolean; errors?: string[] } {
    const errors: string[] = [];
    if (!dto.name || !/^[a-zA-Z0-9_.-]+$/.test(dto.name)) {
      errors.push('El nombre del repositorio solo puede contener caracteres alfanuméricos, guiones y puntos.');
    }
    if (dto.name && dto.name.length > 100) {
      errors.push('El nombre del repositorio no puede exceder 100 caracteres.');
    }
    if (!['public', 'private', 'internal'].includes(dto.visibility)) {
      errors.push("La visibilidad debe ser 'public', 'private' o 'internal'.");
    }
    return {
      valid: errors.length === 0,
      errors: errors.length > 0 ? errors : undefined,
    };
  }

  // Métodos de apoyo para pruebas TDD
  addMockInstallation(installation: GitHubInstallationDetails): void {
    this.mockInstallations.push(installation);
  }

  addMockRepository(repo: GitHubRepoDetails): void {
    this.mockRepositories.push(repo);
  }

  setRepoPermissions(
    owner: string,
    repo: string,
    permissions: { push: boolean; pull: boolean; admin: boolean }
  ): void {
    const full = `${owner}/${repo}`.toLowerCase();
    const found = this.mockRepositories.find(
      (r) =>
        r.full_name.toLowerCase() === full ||
        (r.owner.login.toLowerCase() === owner.toLowerCase() &&
          r.name.toLowerCase() === repo.toLowerCase())
    );
    if (found) {
      found.permissions = permissions;
    }
  }

  resetMockRepositories(): void {
    this.mockRepositories = this.mockRepositories.slice(0, 4);
  }
}
