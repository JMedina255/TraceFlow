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
const modes = new Map([
  ['', [
    'test/real-postgres-certification.spec.ts', h03Suite,
    'test/real-postgres-h04a-certification.spec.ts', 'test/real-postgres-h04b-certification.spec.ts',
    'test/real-postgres-mvp-h01-certification.spec.ts', ...mimcpSuites,
  ]],
  ['--http-only', [httpSuite]],
  ['--mimcp', mimcpSuites],
  ['--h03-only', [h03Suite]],
  ['--git06-only', ['test/real-postgres-git06-webhook.spec.ts']],
  ['--git07-only', ['test/real-postgres-git07-correlation.spec.ts']],
  ['--act02-only', ['test/real-postgres-act02-team-eligibility.spec.ts']],
  ['--act03-only', ['test/real-postgres-act03-methodology-eligibility.spec.ts']],
  ['--act04-only', ['test/real-postgres-act04-github-eligibility.spec.ts']],
  ['--act05-only', ['test/real-postgres-act05-branches-eligibility.spec.ts']],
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
  const args = process.argv.slice(2);
  const mode = args[0] ?? '';
  const recovery = mode.startsWith('--cleanup-role=') ? mode.slice('--cleanup-role='.length) : '';
  const suites = modes.get(mode);
  const nonDestructive = ['--git07-only', '--act02-only', '--act03-only', '--act04-only', '--act05-only'].includes(mode);
  if (nonDestructive && args.length === 2 && args[1] === '--plan') {
    console.log(JSON.stringify({ selector: mode, suites, resetAllowed: false }));
    return 0;
  }
  if (args.length > 1 || (!suites && !isCertRole(recovery))) {
    throw new Error('Uso: npm run test:real-postgres -- [--http-only|--mimcp|--h03-only|--git06-only|--git07-only|--act02-only|--act03-only|--act04-only|--act05-only|--b23-only|--b31-only|--b32-only|--b33-only|--b41-only|--b42-only|--b43-only|--b51-only|--b52-only|--b53-only|--c1-only|--c21-only|--c22-only|--c23-only|--c23r-only|--cleanup-role=<rol exacto>]');
  }
  if (nonDestructive) console.log(JSON.stringify({ selector: mode, suites, resetAllowed: false }));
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

main().then(
  (status) => { process.exitCode = status; },
  () => {
    console.error('Certificación abortada. Verifique el destino local, la disponibilidad y la sesión CERT.');
    process.exitCode = 1;
  },
);
