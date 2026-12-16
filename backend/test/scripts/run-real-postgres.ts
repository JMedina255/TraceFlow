import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import pg from 'pg';
import { quoteSqlIdentifier } from '../../src/common/guards/test-isolation.guard.js';
import {
  assertCertServer, certAdminConfig, CERT_DATABASE, CERT_LOCK, CERT_ROLE_MARKER, isCertRole, requireCertTarget,
} from '../helpers/cert-target.js';

const certPath = path.resolve('.env.cert');
if (fs.existsSync(certPath)) dotenv.config({ path: certPath, override: true });

const httpSuite = 'test/real-postgres-mimcp-http.e2e-spec.ts';
const h03Suite = 'test/real-postgres-h03-certification.spec.ts';
const mimcpSuites = [
  'test/real-postgres-mimcp-persistence.spec.ts',
  'test/real-postgres-mimcp-endpoints.spec.ts',
  httpSuite,
];
const fullCertificationSuites = [
  'test/real-postgres-certification.spec.ts', h03Suite,
  'test/real-postgres-h04a-certification.spec.ts', 'test/real-postgres-h04b-certification.spec.ts',
  'test/real-postgres-mvp-h01-certification.spec.ts', ...mimcpSuites,
];
const nonDestructiveModes = new Set([
  '--git07-only', '--act02-only', '--act03-only', '--act04-only', '--act05-only', '--act06-only', '--act0709-only', '--act10-only', '--gcs0105-only', '--gcs0609-only', '--rfc0103-only', '--rfc0407-only',
]);
const modes = new Map<string, string[]>([
  ['--http-only', [httpSuite]],
  ['--mimcp', mimcpSuites],
  ['--h03-only', [h03Suite]],
  ['--git06-only', ['test/real-postgres-git06-webhook.spec.ts']],
  ['--git07-only', ['test/real-postgres-git07-correlation.spec.ts']],
  ['--act02-only', ['test/real-postgres-act02-team-eligibility.spec.ts']],
  ['--act03-only', ['test/real-postgres-act03-methodology-eligibility.spec.ts']],
  ['--act04-only', ['test/real-postgres-act04-github-eligibility.spec.ts']],
  ['--act05-only', ['test/real-postgres-act05-branches-eligibility.spec.ts']],
  ['--act06-only', ['test/real-postgres-act06-webhook-eligibility.spec.ts']],
  ['--act0709-only', ['test/real-postgres-act0709-activation-da04.spec.ts']],
  ['--act10-only', ['test/real-postgres-act10-phase2-closure.spec.ts']],
  ['--gcs0105-only', ['test/real-postgres-gcs0105-config-management.spec.ts']],
  ['--gcs0609-only', ['test/real-postgres-gcs0609-baselines-traceability.spec.ts']],
  ['--rfc0103-only', ['test/real-postgres-rfc0103-change-control.spec.ts']],
  ['--rfc0407-only', ['test/real-postgres-rfc0407-closure.spec.ts']],
  ['--b23-only', [httpSuite, '--testNamePattern', 'H02-B2[.]3']],
  ['--b31-only', [httpSuite, '--testNamePattern', 'H02-B3[.]1']],
  ['--b32-only', [httpSuite, '--testNamePattern', 'H02-B3[.]2']],
  ['--b33-only', [httpSuite, '--testNamePattern', 'H02-B3[.]3']],
  ['--b41-only', [httpSuite, '--testNamePattern', 'H02-B4[.]1']],
  ['--b42-only', [httpSuite, '--testNamePattern', 'H02-B4[.]2']],
  ['--b43-only', [httpSuite, '--testNamePattern', 'H02-B4[.]3']],
  ['--b51-only', [httpSuite, '--testNamePattern', 'H02-B5[.]1']],
  ['--b52-only', [httpSuite, '--testNamePattern', 'H02-B5[.]2']],
  ['--b53-only', [httpSuite, '--testNamePattern', 'H02-B5[.]3']],
  ['--c1-only', [httpSuite, '--testNamePattern', 'H02-C[.]1']],
  ['--c21-only', [httpSuite, '--testNamePattern', 'H02-C[.]2[.]1']],
  ['--c22-only', [httpSuite, '--testNamePattern', 'H02-C[.]2[.]2']],
  ['--c23-only', [httpSuite, '--testNamePattern', 'H02-C[.]2[.]3']],
  ['--c23r-only', [httpSuite, '--testNamePattern', 'H02-C[.]2[.]3-R']],
]);

export interface RealPostgresExecutionPlan {
  selector: string;
  suites: string[] | null;
  recoveryRole: string;
  nonDestructive: boolean;
  planOnly: boolean;
}

/**
 * Resolves and validates the CERT runner arguments fail-closed so lost or empty
 * arguments never trigger a destructive full-database certification run.
 */
export function resolveRealPostgresPlan(args: string[]): RealPostgresExecutionPlan {
  const usage =
    'Selector obligatorio. Uso: tsx test/scripts/run-real-postgres.ts <selector> [--plan] | --full-reset --confirm-destructive-reset | --cleanup-role=<rol>';
  if (args.length === 0) throw new Error(usage);
  const mode = args[0] ?? '';
  if (!mode) throw new Error(usage);

  if (mode === '--full-reset') {
    if (args.length !== 2 || args[1] !== '--confirm-destructive-reset') {
      throw new Error('La suite destructiva requiere exactamente: --full-reset --confirm-destructive-reset');
    }
    return {
      selector: mode,
      suites: fullCertificationSuites,
      recoveryRole: '',
      nonDestructive: false,
      planOnly: false,
    };
  }

  if (mode.startsWith('--cleanup-role=')) {
    const recoveryRole = mode.slice('--cleanup-role='.length);
    if (args.length !== 1 || !isCertRole(recoveryRole)) {
      throw new Error('Identidad de limpieza CERT inválida.');
    }
    return { selector: mode, suites: null, recoveryRole, nonDestructive: true, planOnly: false };
  }

  const suites = modes.get(mode);
  if (!suites) {
    throw new Error(`Selector CERT inválido o desconocido: '${mode}'. ${usage}`);
  }
  const planOnly = args.length === 2 && args[1] === '--plan';
  if (args.length > 2 || (args.length === 2 && !planOnly)) {
    throw new Error(`Argumentos inesperados para '${mode}'. ${usage}`);
  }

  return {
    selector: mode,
    suites,
    recoveryRole: '',
    nonDestructive: nonDestructiveModes.has(mode),
    planOnly,
  };
}

async function cleanRole(admin: pg.Client, role: string): Promise<void> {
  if (!isCertRole(role)) throw new Error('Identidad de limpieza no válida.');
  const { rows: [state] } = await admin.query(
    `SELECT r.oid, shobj_description(r.oid, 'pg_authid') AS marker,
            r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolinherit OR
              r.rolreplication OR r.rolbypassrls AS privileged,
            EXISTS (SELECT 1 FROM pg_auth_members WHERE member = r.oid OR roleid = r.oid) AS memberships,
            EXISTS (SELECT 1 FROM pg_stat_activity WHERE usename = r.rolname) AS in_use,
            (SELECT oid FROM pg_database WHERE datname = $2) AS cert_oid
     FROM pg_roles r WHERE r.rolname = $1`, [role, CERT_DATABASE],
  );
  if (!state) return;
  if (state.marker !== CERT_ROLE_MARKER || state.privileged || state.memberships || state.in_use) {
    throw new Error('La limpieza requiere un rol de CERT marcado, aislado y sin sesiones.');
  }
  const foreign = await admin.query(
    `SELECT 1 FROM pg_shdepend
     WHERE refclassid = 'pg_authid'::regclass AND refobjid = $1
       AND (dbid IS DISTINCT FROM $2::oid OR deptype = 'o') LIMIT 1`,
    [state.oid, state.cert_oid],
  );
  if (foreign.rowCount) throw new Error('La limpieza encontró dependencias ajenas a las ACL de CERT.');

  const identifier = quoteSqlIdentifier(role);
  if (!state.cert_oid) {
    await admin.query(`DROP ROLE ${identifier}`);
    return;
  }
  const db = new pg.Client({ ...certAdminConfig(), database: CERT_DATABASE });
  try {
    await db.connect();
    await assertCertServer(db, CERT_DATABASE);
    await db.query('BEGIN');
    await db.query(`DROP OWNED BY ${identifier} RESTRICT`);
    await db.query(`DROP ROLE ${identifier}`);
    await db.query('COMMIT');
  } finally {
    await db.end();
  }
}

async function runVitest(suites: string[], env: NodeJS.ProcessEnv): Promise<number> {
  const child = spawn(process.execPath, [
    path.resolve('node_modules/vitest/vitest.mjs'), 'run', '--fileParallelism=false', ...suites,
  ], { env, stdio: 'inherit' });
  const stop = () => { child.kill(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    return await new Promise<number>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code) => resolve(code ?? 1));
    });
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

async function main(): Promise<number> {
  const plan = resolveRealPostgresPlan(process.argv.slice(2));
  const { selector: mode, suites, recoveryRole: recovery, nonDestructive, planOnly } = plan;
  if (planOnly) {
    console.log(JSON.stringify({ selector: mode, suites, resetAllowed: !nonDestructive }));
    return 0;
  }
  if (nonDestructive && suites) {
    console.log(JSON.stringify({ selector: mode, suites, resetAllowed: false }));
  }
  const url = requireCertTarget(process.env);
  const admin = new pg.Client(certAdminConfig());
  try {
    await admin.connect();
    await assertCertServer(admin, 'postgres');
    const { rows: [lock] } = await admin.query(
      'SELECT pg_try_advisory_lock($1, $2) AS acquired, pg_backend_pid() AS pid', [...CERT_LOCK],
    );
    if (!lock.acquired) throw new Error('Ya hay una certificación física activa.');
    if (recovery) {
      await cleanRole(admin, recovery);
      return 0;
    }
    const role = `traceflow_cert_run_${randomBytes(12).toString('hex')}`;
    const password = randomBytes(32).toString('hex');
    const identifier = quoteSqlIdentifier(role);
    const { rows: [sql] } = await admin.query(
      `SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD %L', $1::text, $2::text) AS create_role,
              format('COMMENT ON ROLE %I IS %L', $1::text, $3::text) AS mark_role`,
      [role, password, CERT_ROLE_MARKER],
    );
    // Creación y marca se confirman juntas. Si el nombre preexiste, nunca entra en limpieza.
    await admin.query('BEGIN');
    await admin.query(sql.create_role);
    await admin.query(sql.mark_role);
    await admin.query('COMMIT');
    url.username = role;
    url.password = password;
    try {
      return await runVitest(suites!, {
        ...process.env,
        NODE_ENV: 'test',
        DATABASE_MODE: 'postgres',
        DATABASE_URL: url.href,
        TEST_DATABASE_URL: url.href,
        TEST_DB_APP_USER: role,
        TEST_DB_APP_PASSWORD: password,
        RUN_REAL_POSTGRES_CERT: 'true',
        ALLOW_DESTRUCTIVE_DATABASE_RESET: String(!nonDestructive),
        TRACEFLOW_CERT_NONDESTRUCTIVE: String(nonDestructive),
        ALLOW_REMOTE_TEST_DML: 'false',
        TRACEFLOW_CERT_LOCK_PID: String(lock.pid),
      });
    } finally {
      try {
        await cleanRole(admin, role);
      } catch {
        console.error(`Recuperación CERT pendiente para ${identifier}. Use --cleanup-role con el nombre exacto.`);
        throw new Error('No se pudo limpiar el rol de certificación.');
      }
    }
  } finally {
    await admin.end();
  }
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (invokedDirectly) {
  main().then(
    (status) => { process.exitCode = status; },
    (error: unknown) => {
      const msg = error instanceof Error ? error.message : 'Error de ejecución CERT.';
      console.error(`Certificación abortada: ${msg}`);
      process.exitCode = 1;
    },
  );
}
