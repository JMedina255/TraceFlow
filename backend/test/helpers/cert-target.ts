import type pg from 'pg';

export const CERT_HOST = '127.0.0.1';
export const CERT_PORT = 5433;
export const CERT_DATABASE = 'traceflow_cert';
export const CERT_LOCK = [23117, 5433] as const;
export const CERT_ROLE_MARKER = 'TraceFlow SCM CERT local traceflow_cert v1';

export function blockLegacyRemoteCertification(): never {
  throw new Error('Certificación remota deshabilitada. Use el runner local de traceflow_cert.');
}

export function isCertRole(name: string): boolean {
  return /^traceflow_cert_run_[a-f0-9]{24}$/.test(name);
}

export function requireCertTarget(env: NodeJS.ProcessEnv): URL {
  const configured = env.TEST_DATABASE_URL ?? '';
  const url = URL.canParse(configured) ? new URL(configured) : null;
  if (
    env.TEST_DB_HOST !== CERT_HOST || env.TEST_DB_PORT !== String(CERT_PORT) ||
    env.TEST_DB_NAME !== CERT_DATABASE || env.ALLOW_REMOTE_TEST_DML === 'true' ||
    !url || !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.hostname !== CERT_HOST || url.port !== String(CERT_PORT) ||
    url.pathname !== '/' + CERT_DATABASE || url.search || url.hash
  ) {
    throw new Error('Destino CERT rechazado. Se requiere PostgreSQL local 127.0.0.1:5433/traceflow_cert.');
  }
  return url;
}

export function requireCertRuntime(env: NodeJS.ProcessEnv = process.env) {
  const url = requireCertTarget(env);
  const appUser = env.TEST_DB_APP_USER ?? '';
  const appPassword = env.TEST_DB_APP_PASSWORD ?? '';
  const lockPid = Number(env.TRACEFLOW_CERT_LOCK_PID);
  const validResetMode = env.ALLOW_DESTRUCTIVE_DATABASE_RESET === 'true' ||
    (env.TRACEFLOW_CERT_NONDESTRUCTIVE === 'true' && env.ALLOW_DESTRUCTIVE_DATABASE_RESET === 'false');
  if (
    env.RUN_REAL_POSTGRES_CERT !== 'true' || !validResetMode ||
    !isCertRole(appUser) || !/^[a-f0-9]{64}$/.test(appPassword) ||
    url.username !== appUser || url.password !== appPassword || env.DATABASE_URL !== url.href ||
    !Number.isSafeInteger(lockPid) || lockPid <= 0
  ) {
    throw new Error('Ejecución física rechazada. Use npm run test:real-postgres y su rol efímero.');
  }
  return { appUser, appPassword, lockPid };
}

export function certAdminConfig(env = process.env): pg.ClientConfig {
  return {
    host: CERT_HOST,
    port: CERT_PORT,
    database: 'postgres',
    user: env.TEST_DB_ADMIN_USER || 'postgres',
    password: env.TEST_DB_ADMIN_PASSWORD,
    connectionTimeoutMillis: 5000,
  };
}

export async function assertCertServer(client: pg.Client, database: string): Promise<void> {
  const { rows: [server] } = await client.query(
    `SELECT inet_server_addr() = '127.0.0.1'::inet AS loopback,
            inet_server_port() AS port, current_database() AS database,
            current_setting('server_version_num')::int / 10000 AS major`,
  );
  if (!server.loopback || server.port !== CERT_PORT || server.database !== database || server.major !== 17) {
    throw new Error('El servidor conectado no es el PostgreSQL 17 local autorizado.');
  }
}

export async function assertCertLease(client: pg.Client, lockPid: number, role: string): Promise<void> {
  const { rows: [lease] } = await client.query(
    `SELECT EXISTS (
        SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND granted AND mode = 'ExclusiveLock'
          AND classid = $1 AND objid = $2 AND objsubid = 2 AND pid = $3
          AND database = (SELECT oid FROM pg_database WHERE datname = 'postgres')
      ) AND EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = $4 AND rolcanlogin AND NOT rolsuper
          AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolinherit AND NOT rolreplication AND NOT rolbypassrls
          AND shobj_description(oid, 'pg_authid') = $5
      ) AS held`,
    [...CERT_LOCK, lockPid, role, CERT_ROLE_MARKER],
  );
  if (!lease.held) throw new Error('No se encontró una sesión de certificación activa con rol aislado.');
}
