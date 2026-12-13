import { GITHUB_STATE_META } from '../../types/github';
import type {
  GitHubConnectionState,
  GitHubDiagnosticsData,
  OrganizationInstallationSummary,
  WebhookReadinessState,
} from '../../types/github';

export const GITHUB_STATES_ORDER: GitHubConnectionState[] = [
  'NOT_CONFIGURED',
  'MOCK',
  'AUTHENTICATED',
  'INSTALLATION_AVAILABLE',
  'INSUFFICIENT_PERMISSIONS',
  'CONNECTION_ERROR',
];

export const GITHUB_REQUIRED_PERMISSION_ITEMS: ReadonlyArray<{
  key: 'metadata' | 'contents';
  level: 'read' | 'write';
  scopeGroup: 'Consulta (H02-C.2)' | 'Vinculación y escritura (push)';
  label: string;
}> = [
  { key: 'metadata', level: 'read', scopeGroup: 'Consulta (H02-C.2)', label: 'Metadatos de App, instalaciones y repositorios (solo lectura)' },
  { key: 'contents', level: 'read', scopeGroup: 'Consulta (H02-C.2)', label: 'Lectura de ramas y commits (getBranch / getCommit)' },
  { key: 'contents', level: 'write', scopeGroup: 'Vinculación y escritura (push)', label: 'Guarda push en linkExistingRepository / validateIntegrationAccess' },
];

export const GITHUB_CAPABILITY_LABELS: ReadonlyArray<{
  key: 'readCatalog' | 'linkRepository' | 'writeOperations' | 'webhooks' | 'projectActivation';
  label: string;
}> = [
  { key: 'readCatalog', label: 'Consulta y catálogo (solo lectura)' },
  { key: 'linkRepository', label: 'Vinculación de repositorio (link)' },
  { key: 'writeOperations', label: 'Escritura SCM (push)' },
  { key: 'webhooks', label: 'Webhooks HMAC entrantes' },
  { key: 'projectActivation', label: 'Activación integral (github_completed)' },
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
    title: 'Crear GitHub App con permisos separados por capacidad',
    detail: 'Para diagnóstico y catálogo de solo lectura basta Metadata (Read) y Contents (Read). Para vinculación SCM (guarda push) habilitar Contents (Read & Write).',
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

export function getInstallationAccreditationBadge(inst: Pick<
  OrganizationInstallationSummary,
  'status' | 'simulatedMode' | 'realInstallationAccredited' | 'remoteSuspended' | 'identityVerified'
>): { label: string; toneClass: string } {
  if (inst.remoteSuspended || inst.status === 'SUSPENDED') {
    return { label: 'Suspendida', toneClass: 'bg-rose-100 text-rose-900 border border-rose-200' };
  }
  if (inst.status !== 'ACTIVE') {
    return { label: inst.status, toneClass: 'bg-slate-100 text-slate-800 border border-slate-200' };
  }
  if (inst.simulatedMode) {
    return {
      label: 'Simulado (mock — no acredita real)',
      toneClass: 'bg-amber-100 text-amber-950 border border-amber-200',
    };
  }
  if (inst.realInstallationAccredited && inst.identityVerified) {
    return {
      label: 'Acreditada en vivo',
      toneClass: 'bg-emerald-100 text-emerald-950 border border-emerald-200',
    };
  }
  return {
    label: 'Sin verificación remota',
    toneClass: 'bg-orange-100 text-orange-950 border border-orange-200',
  };
}

export const WEBHOOK_READINESS_META: Record<
  WebhookReadinessState,
  { label: string; badgeClass: string; description: string }
> = {
  READY_LIVE: {
    label: 'Listo para recepción en vivo',
    badgeClass: 'bg-emerald-100 text-emerald-950 border-emerald-200',
    description: 'Modo live con secreto HMAC, instalación activa y repositorio VALIDATED.',
  },
  BLOCKED_MOCK_MODE: {
    label: 'Modo simulado (webhooks reales inactivos)',
    badgeClass: 'bg-amber-100 text-amber-950 border-amber-200',
    description: 'El entorno ejecuta cliente mock; los eventos no acreditan recepción real desde GitHub.',
  },
  MISSING_SECRET: {
    label: 'Falta GITHUB_WEBHOOK_SECRET',
    badgeClass: 'bg-rose-100 text-rose-950 border-rose-200',
    description: 'La firma HMAC-SHA256 no está configurada para validar entregas entrantes.',
  },
  NO_ACTIVE_INSTALLATION: {
    label: 'Sin instalación activa',
    badgeClass: 'bg-orange-100 text-orange-950 border-orange-200',
    description: 'La organización aún no tiene una instalación GitHub App activa asociada.',
  },
  NO_VALIDATED_REPO: {
    label: 'Sin repositorio VALIDATED',
    badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
    description: 'Se requiere un repositorio vinculado en estado VALIDATED para correlacionar entregas.',
  },
};
