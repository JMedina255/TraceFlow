import { GITHUB_STATE_META } from '../../types/github';
import type { GitHubConnectionState, GitHubDiagnosticsData } from '../../types/github';

export const GITHUB_STATES_ORDER: GitHubConnectionState[] = [
  'NOT_CONFIGURED',
  'MOCK',
  'AUTHENTICATED',
  'INSTALLATION_AVAILABLE',
  'INSUFFICIENT_PERMISSIONS',
  'CONNECTION_ERROR',
];

export const GITHUB_REQUIRED_PERMISSION_ITEMS: ReadonlyArray<{
  key: 'metadata' | 'contents' | 'pull_requests' | 'issues';
  level: 'read' | 'write';
  label: string;
}> = [
  { key: 'metadata', level: 'read', label: 'Metadatos del repositorio (read)' },
  { key: 'contents', level: 'write', label: 'Contenidos y ramas (read/write)' },
  { key: 'pull_requests', level: 'write', label: 'Pull requests y estado SCM (read/write)' },
  { key: 'issues', level: 'write', label: 'Incidencias y trazabilidad (read/write)' },
];

export const GITHUB_ENV_PLACEHOLDERS: ReadonlyArray<{
  variable: string;
  purpose: string;
  example: string;
}> = [
  { variable: 'GITHUB_CLIENT_MODE', purpose: 'Modo explícito sin fallback silencioso', example: 'live | mock' },
  { variable: 'GITHUB_APP_ID', purpose: 'Identificador numérico de la GitHub App', example: '123456' },
  { variable: 'GITHUB_APP_PRIVATE_KEY_PATH', purpose: 'Ruta segura al archivo .pem fuera del repo', example: 'C:/secrets/traceflow-app.pem' },
  { variable: 'GITHUB_WEBHOOK_SECRET', purpose: 'Secreto HMAC-SHA256 de 32+ bytes', example: '<generado-con-openssl-rand-hex-32>' },
];

export const GITHUB_MINIMAL_SETUP_GUIDE: ReadonlyArray<{
  step: number;
  title: string;
  detail: string;
}> = [
  {
    step: 1,
    title: 'Crear GitHub App con permisos mínimos',
    detail: 'En GitHub Settings → Developer settings → GitHub Apps, habilitar únicamente Metadata (Read), Contents (Read & Write), Pull requests (Read & Write) e Issues (Read & Write).',
  },
  {
    step: 2,
    title: 'Generar clave privada (.pem) y secreto webhook',
    detail: 'Descargar la clave privada RSA y definir un GITHUB_WEBHOOK_SECRET aleatorio de alta entropía; nunca guardar credenciales dentro del repositorio ni en variables VITE_*.',
  },
  {
    step: 3,
    title: 'Configurar variables del backend y desactivar simulación',
    detail: 'Establecer GITHUB_CLIENT_MODE=live, GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY_PATH (o GITHUB_APP_PRIVATE_KEY), GITHUB_WEBHOOK_SECRET y ALLOW_MOCK_GITHUB=false.',
  },
  {
    step: 4,
    title: 'Instalar la App solo en los repositorios del proyecto',
    detail: 'Instalar la GitHub App en la organización correspondiente con acceso "Only select repositories" y reverificar en este panel hasta obtener "Instalación disponible".',
  },
];

export interface CredentialCheckItem {
  id: string;
  label: string;
  configured: boolean;
  detail: string;
}

export function getGitHubCredentialChecklist(data: GitHubDiagnosticsData): CredentialCheckItem[] {
  const { credentials, mode } = data;
  return [
    {
      id: 'client-mode',
      label: 'Modo de cliente explícito',
      configured: mode === 'live' || credentials.clientMode === 'mock',
      detail: mode === 'live'
        ? 'live (sin fallback silencioso a simulado)'
        : `${credentials.clientMode || 'mock'} (entorno simulado explícito)`,
    },
    {
      id: 'app-id',
      label: 'GITHUB_APP_ID',
      configured: credentials.appIdConfigured,
      detail: credentials.appIdConfigured ? 'Configurado en backend' : 'Pendiente',
    },
    {
      id: 'private-key',
      label: 'Clave privada PEM',
      configured: credentials.privateKeyConfigured,
      detail: credentials.privateKeyConfigured
        ? `Configurada (origen: ${credentials.privateKeySource}, redactada)`
        : 'No configurada',
    },
    {
      id: 'webhook-secret',
      label: 'GITHUB_WEBHOOK_SECRET',
      configured: credentials.webhookSecretConfigured,
      detail: credentials.webhookSecretConfigured ? 'Configurado (HMAC-SHA256)' : 'Pendiente',
    },
  ];
}

export function getGitHubCardHeadline(data: GitHubDiagnosticsData): { title: string; subtitle: string } {
  const meta = GITHUB_STATE_META[data.state];
  switch (data.state) {
    case 'INSTALLATION_AVAILABLE':
      return {
        title: `${meta.label} · ${data.installations.length} instalación(es)`,
        subtitle: data.repository.linked && data.repository.repoFullName
          ? `Repositorio vinculado: ${data.repository.repoFullName}`
          : 'GitHub App lista para vincular repositorio en H02-C.2.',
      };
    case 'AUTHENTICATED':
      return {
        title: `${meta.label}${data.app.slug ? ` · ${data.app.slug}` : ''}`,
        subtitle: 'App autenticada sin instalación organizacional asociada al proyecto.',
      };
    case 'INSUFFICIENT_PERMISSIONS':
      return {
        title: meta.label,
        subtitle: 'La instalación existe, pero faltan permisos mínimos requeridos en GitHub.',
      };
    case 'CONNECTION_ERROR':
      return {
        title: meta.label,
        subtitle: 'No fue posible validar la GitHub App ante api.github.com; sin fallback silencioso.',
      };
    case 'MOCK':
      return {
        title: `${meta.label} · Sin conexión externa`,
        subtitle: 'Modo simulado explícito activo para pruebas locales/certificación.',
      };
    case 'NOT_CONFIGURED':
    default:
      return {
        title: meta.label,
        subtitle: 'Faltan credenciales seguras de GitHub App en el servidor.',
      };
  }
}
