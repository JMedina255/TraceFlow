/**
 * ============================================================================
 * TRACEFLOW SCM — INICIALIZACIÓN Y ACTUALIZACIÓN REPRODUCIBLE LOCAL (PORT-01)
 * Archivo: backend/src/scripts/init-local-mvp-db.ts
 * Uso: Invocado por scripts/ops/instalar-mvp.ps1
 * ============================================================================
 */
import 'dotenv/config';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { hash } from '@node-rs/argon2';
import pg from 'pg';
import {
  isDisposableDatabaseName,
  isLocalDatabaseHost,
  isRemoteDatabaseHost,
  quoteSqlIdentifier,
} from '../common/guards/test-isolation.guard.js';
import { DatabaseService } from '../database/database.service.js';
import { AuditService } from '../modules/audit/audit.service.js';
import { AuthRepository } from '../modules/auth/auth.repository.js';
import { AuthService } from '../modules/auth/auth.service.js';
import { OrganizationsRepository } from '../modules/organizations/organizations.repository.js';
import { MethodologyCatalogService } from '../modules/projects/mimcp/catalog/methodology-catalog.service.js';
import { MethodologyPersistenceRepository } from '../modules/projects/mimcp/persistence/methodology-persistence.repository.js';
import { UsersRepository } from '../modules/users/users.repository.js';
import { UsersService } from '../modules/users/users.service.js';
import { assertSafeLocalDemoDatabase, provisionDemoAccounts } from './provision-demo.js';

const { Client } = pg;

interface CliOptions {
  mode: 'Demo' | 'Desarrollo' | 'Lab';
  action: 'Instalar' | 'Actualizar';
  pgHost: string;
  pgPort: number;
  pgBinDir: string;
  databaseName: string;
  certDatabaseName: string;
  appRole: string;
  backupDump: string;
  backupSha256: string;
  resetDemoPasswords: boolean;
}

function parseCliArgs(argv: string[]): CliOptions {
  const map = new Map<string, string>();
  const flags = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq > 0) {
        map.set(arg.slice(2, eq), arg.slice(eq + 1));
      } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
        map.set(arg.slice(2), argv[++i]);
      } else {
        flags.add(arg.slice(2));
      }
    }
  }

  const modeRaw = (map.get('mode') || 'Demo').trim();
  if (modeRaw !== 'Demo' && modeRaw !== 'Desarrollo' && modeRaw !== 'Lab') {
    throw new Error(`Modo no válido: ${modeRaw}`);
  }
  const actionRaw = (map.get('action') || 'Instalar').trim();
  if (actionRaw !== 'Instalar' && actionRaw !== 'Actualizar') {
    throw new Error(`Acción no válida: ${actionRaw}`);
  }
  const pgHost = (map.get('pg-host') || '127.0.0.1').trim();
  const pgPort = Number(map.get('pg-port') || '5433');
  if (!isLocalDatabaseHost(pgHost) || isRemoteDatabaseHost(pgHost)) {
    throw new Error(`Host no autorizado (${pgHost}). Solo PostgreSQL local.`);
  }
  if (pgPort === 5432 || !Number.isInteger(pgPort) || pgPort <= 0) {
    throw new Error(`Puerto no autorizado (${pgPort}). TraceFlow exige PostgreSQL 17 en puerto distinto de 5432 (estándar: 5433).`);
  }

  const defaultDb =
    modeRaw === 'Demo' ? 'traceflow_demo' : modeRaw === 'Lab' ? 'traceflow_lab' : 'traceflow_mvp_dev';
  const databaseName = (map.get('database') || defaultDb).trim();
  quoteSqlIdentifier(databaseName);
  const certDatabaseName = (map.get('cert-database') || 'traceflow_cert').trim();
  quoteSqlIdentifier(certDatabaseName);
  const appRole = (map.get('app-role') || 'traceflow_app').trim();
  quoteSqlIdentifier(appRole);

  return {
    mode: modeRaw,
    action: actionRaw,
    pgHost,
    pgPort,
    pgBinDir: (map.get('pg-bin-dir') || 'C:\\Program Files\\PostgreSQL\\17\\bin').trim(),
    databaseName,
    certDatabaseName,
    appRole,
    backupDump: (map.get('backup-dump') || '').trim(),
    backupSha256: (map.get('backup-sha256') || '').trim(),
    resetDemoPasswords: flags.has('reset-demo-passwords'),
  };
}

function sha256File(filePath: string): string {
  return createHash('sha256').update(fs.readFileSync(filePath)).digest('hex').toLowerCase();
}

async function assertPg17Local(client: pg.Client, expectedPort: number, expectedDb: string): Promise<void> {
  const { rows: [srv] } = await client.query<{
    loopback: boolean;
    port: number;
    db: string;
    major: number;
  }>(
    `SELECT (inet_server_addr() = '127.0.0.1'::inet OR inet_server_addr() = '::1'::inet) AS loopback,
            inet_server_port()::int AS port,
            current_database() AS db,
            current_setting('server_version_num')::int / 10000 AS major`
  );
  if (!srv.loopback || srv.port !== expectedPort || srv.db !== expectedDb || srv.major !== 17) {
    throw new Error(
      `Destino PostgreSQL rechazado: se requiere PostgreSQL 17 local en loopback:${expectedPort}/${expectedDb}.`
    );
  }
}

async function seedFounderUsers(dbClient: pg.Client, customPassword?: string): Promise<void> {
  const pwdHash = await hash(customPassword || 'SecurePassword123!', {
    memoryCost: 65536,
    timeCost: 3,
    outputLen: 32,
    parallelism: 4,
  });
  const founders = [
    { id: 'a0000001-0000-0000-0000-000000000001', code: 'USR-001', username: 'jmedina', email: 'jmedina@exodo.pe', name: 'Joan Cristian Medina Quispe', roleId: 2, roles: [2, 1], prjs: ['PRJ-001', 'PRJ-002', 'PRJ-003'] },
    { id: 'a0000001-0000-0000-0000-000000000002', code: 'USR-002', username: 'rantayhua', email: 'rantayhua@exodo.pe', name: 'Renzo Antonio Antayhua Mamani', roleId: 3, roles: [3, 6], prjs: ['PRJ-001', 'PRJ-002', 'PRJ-003'] },
    { id: 'a0000001-0000-0000-0000-000000000003', code: 'USR-003', username: 'arivera', email: 'arivera@exodo.pe', name: 'Augusto Joaquin Rivera Muñoz', roleId: 5, roles: [5, 7], prjs: ['PRJ-001', 'PRJ-002', 'PRJ-003'] },
    { id: 'a0000001-0000-0000-0000-000000000004', code: 'USR-004', username: 'rloyola', email: 'rloyola@exodo.pe', name: 'Renzo Fernando Loyola Vilca Choque', roleId: 4, roles: [4], prjs: ['PRJ-001', 'PRJ-002'] },
  ];

  for (const u of founders) {
    await dbClient.query(
      `INSERT INTO traceflow.app_user (id, code, username, email, password_hash, full_name, organization, position, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'ÉXODO S.A.C.', 'Ingeniero', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING`,
      [u.id, u.code, u.username, u.email, pwdHash, u.name]
    );
    for (const roleId of u.roles) {
      await dbClient.query(
        `INSERT INTO traceflow.user_role_assignment (user_id, role_id, is_primary)
         VALUES ($1, $2, $3) ON CONFLICT (user_id, role_id) DO NOTHING`,
        [u.id, roleId, roleId === u.roleId]
      );
    }
    for (const prj of u.prjs) {
      await dbClient.query(
        `INSERT INTO traceflow.user_project_assignment (user_id, project_id)
         SELECT $1, id FROM traceflow.project WHERE code = $2
         ON CONFLICT (user_id, project_id) DO NOTHING`,
        [u.id, prj]
      );
    }
  }
}

function migrationObjectExistsSql(filename: string): string | null {
  switch (filename) {
    case '202611250001_initial_traceflow.sql':
      return "to_regclass('traceflow.app_user') IS NOT NULL";
    case '202611250002_structural_seeds.sql':
      return "EXISTS (SELECT 1 FROM traceflow.app_role WHERE code = 'PU-01')";
    case '202611250003_secure_app_role_least_privilege.sql':
      return "has_table_privilege('traceflow_app', 'traceflow.app_user', 'SELECT')";
    case '202611260001_init_h02_organizations_and_projects.sql':
      return "to_regclass('traceflow.organization') IS NOT NULL";
    case '202611260002_init_h03_team_methodology_planning.sql':
      return "to_regclass('traceflow.project_setup') IS NOT NULL";
    case '202611260003_init_h04a_github_integration.sql':
      return "to_regclass('traceflow.github_integration') IS NOT NULL";
    case '202611260004_init_h04a_r_github_security.sql':
      return "to_regclass('traceflow.organization_github_installation') IS NOT NULL";
    case '202611260005_init_h04b_github_installations_remediation.sql':
      return "EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='traceflow' AND table_name='organization_github_installation' AND column_name='target_id')";
    case '202611260006_init_h04b_webhooks_and_git_sync.sql':
      return "to_regclass('traceflow.github_event') IS NOT NULL";
    case '202611260007_init_h04b_r_webhooks_governance_and_worker.sql':
      return "EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='traceflow' AND table_name='github_event' AND column_name='lease_expires_at')";
    case '202611260008_init_h04b_c_governance_and_leases.sql':
      return "EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='traceflow' AND table_name='github_event' AND column_name='claim_token')";
    case '202611260009_mvp_roles_pu08_pu09_and_admin.sql':
      return "to_regclass('traceflow.user_invitation') IS NOT NULL";
    case '202611270001_mimcp_template_engine.sql':
      return "to_regclass('traceflow.methodology_template') IS NOT NULL";
    case '202611270002_mimcp_template_content_immutability.sql':
      return "EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_prevent_template_divergence')";
    case '202611270003_mimcp_reference_integrity.sql':
      return "EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'traceflow.project_methodology'::regclass AND conname = 'fk_mimcp_current_snapshot')";
    case '202612010001_mimcp_planning_versions.sql':
      return "to_regclass('traceflow.project_planning_revision') IS NOT NULL";
    case '202612010002_mimcp_team_versions.sql':
      return "to_regclass('traceflow.project_team_revision') IS NOT NULL";
    case '202612010003_mimcp_deliverables_versions.sql':
      return "to_regclass('traceflow.project_deliverables_revision') IS NOT NULL";
    case '202612020001_github_config_versions.sql':
      return "to_regclass('traceflow.project_github_config_revision') IS NOT NULL";
    case '202612160001_gcs_baseline_app_grants.sql':
      return "has_table_privilege('traceflow_app', 'traceflow.baseline', 'INSERT') AND has_table_privilege('traceflow_app', 'traceflow.baseline_item', 'INSERT')";
    default:
      return null;
  }
}

async function applyIncrementalMigrations(
  dbClient: pg.Client,
  mode: 'Demo' | 'Desarrollo' | 'Lab',
  action: 'Instalar' | 'Actualizar',
  labSeedPassword?: string
): Promise<{ appliedCount: number; totalFiles: number }> {
  const migrationsDir = path.resolve(process.cwd(), '../supabase/migrations');
  const seedsDir = path.resolve(process.cwd(), '../supabase/seeds');
  const migFiles = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql') && !file.endsWith('_rollback.sql'))
    .sort();

  const { rows: [tableCheck] } = await dbClient.query<{ has_schema: boolean }>(
    "SELECT to_regclass('traceflow.app_user') IS NOT NULL AS has_schema"
  );
  const freshDb = !tableCheck?.has_schema;

  if (!freshDb && action === 'Instalar') {
    return { appliedCount: 0, totalFiles: migFiles.length };
  }

  await dbClient.query(`
    CREATE SCHEMA IF NOT EXISTS extensions;
    CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA extensions;
    GRANT USAGE ON SCHEMA extensions TO traceflow_app;
    GRANT EXECUTE ON ALL ROUTINES IN SCHEMA extensions TO traceflow_app;
  `);

  let appliedCount = 0;
  for (const file of migFiles) {
    if (!freshDb) {
      const probeSql = migrationObjectExistsSql(file);
      if (probeSql) {
        const { rows: [probe] } = await dbClient.query<{ exists_flag: boolean }>(`SELECT (${probeSql}) AS exists_flag`);
        if (probe?.exists_flag) continue;
      }
    }

    if (file.startsWith('202611260005')) {
      await dbClient.query("SET traceflow.is_test_environment = 'true';");
    }
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    await dbClient.query(sql);
    appliedCount++;

    if (freshDb && file === '202611250002_structural_seeds.sql') {
      const demoSeedsSql = fs.readFileSync(path.join(seedsDir, 'demo_seeds.sql.example'), 'utf8');
      await dbClient.query(demoSeedsSql);
      await seedFounderUsers(dbClient, mode === 'Lab' ? labSeedPassword : undefined);
    }
  }

  if (freshDb && (mode === 'Demo' || mode === 'Lab')) {
    await dbClient.query(`
      UPDATE traceflow.organization_github_installation
      SET status = 'ACTIVE',
          target_id = 501,
          account_login = 'exodo-org',
          permissions = '{"issues":"write","contents":"write","pull_requests":"write","metadata":"read"}'::jsonb
      WHERE organization_id = 'c0000001-0000-0000-0000-000000000001'
        AND installation_id = 12345678
    `);
  }

  return { appliedCount, totalFiles: migFiles.length };
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const adminPass = process.env.TRACEFLOW_PG_ADMIN_PASSWORD || '';
  const appPass = process.env.TRACEFLOW_APP_PASSWORD || '';
  const demoPass = process.env.DEMO_PROVISION_PASSWORD || '';

  if (!adminPass || !appPass) {
    throw new Error('Faltan credenciales locales de conexión PostgreSQL en sesión.');
  }

  // 1. Verificar servidor PostgreSQL 17 local y preparar rol/bases sin sobrescribir existentes
  const pgAdmin = new Client({
    host: opts.pgHost,
    port: opts.pgPort,
    database: 'postgres',
    user: 'postgres',
    password: adminPass,
    ssl: false,
    connectionTimeoutMillis: 5000,
  });
  await pgAdmin.connect();

  let targetExisted = false;
  try {
    await assertPg17Local(pgAdmin, opts.pgPort, 'postgres');

    const escapedPass = appPass.replace(/'/g, "''");
    const roleIdent = quoteSqlIdentifier(opts.appRole);
    const { rows: [roleRow] } = await pgAdmin.query<{ exists_flag: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $1) AS exists_flag',
      [opts.appRole]
    );
    if (!roleRow?.exists_flag) {
      await pgAdmin.query(
        `CREATE ROLE ${roleIdent} LOGIN PASSWORD '${escapedPass}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`
      );
    } else if (process.env.TRACEFLOW_SYNC_APP_ROLE_PASSWORD === 'true') {
      await pgAdmin.query(`ALTER ROLE ${roleIdent} WITH LOGIN PASSWORD '${escapedPass}'`);
    }

    const dbIdent = quoteSqlIdentifier(opts.databaseName);
    const certIdent = quoteSqlIdentifier(opts.certDatabaseName);

    const { rows: existingDbs } = await pgAdmin.query<{ datname: string }>(
      'SELECT datname FROM pg_database WHERE datname = ANY($1::text[])',
      [[opts.databaseName, opts.certDatabaseName]]
    );
    const existingSet = new Set(existingDbs.map((r) => r.datname));
    targetExisted = existingSet.has(opts.databaseName);

    if (!targetExisted) {
      await pgAdmin.query(`CREATE DATABASE ${dbIdent} TEMPLATE template0 ENCODING 'UTF8'`);
    }
    if (!existingSet.has(opts.certDatabaseName)) {
      await pgAdmin.query(`CREATE DATABASE ${certIdent} TEMPLATE template0 ENCODING 'UTF8'`);
    }

    await pgAdmin.query(`GRANT CONNECT ON DATABASE ${dbIdent} TO ${roleIdent}`);
    await pgAdmin.query(`GRANT CONNECT ON DATABASE ${certIdent} TO ${roleIdent}`);
  } finally {
    await pgAdmin.end();
  }

  // 2. Restaurar desde respaldo privado (solo si Desarrollo + dump + base nueva/vacía) o aplicar migraciones
  const targetAdmin = new Client({
    host: opts.pgHost,
    port: opts.pgPort,
    database: opts.databaseName,
    user: 'postgres',
    password: adminPass,
    ssl: false,
  });
  await targetAdmin.connect();
  let migrationInfo = { appliedCount: 0, totalFiles: 0 };
  let restoredFromDump = false;

  try {
    await assertPg17Local(targetAdmin, opts.pgPort, opts.databaseName);
    const { rows: [tableState] } = await targetAdmin.query<{ tables: number }>(
      "SELECT count(*)::int AS tables FROM information_schema.tables WHERE table_schema = 'traceflow'"
    );

    if (opts.backupDump) {
      if (opts.mode !== 'Desarrollo' && opts.mode !== 'Lab') {
        throw new Error('La restauración desde respaldo privado solo aplica en modo Desarrollo o Lab.');
      }
      if (targetExisted && tableState.tables > 0) {
        throw new Error(`La base '${opts.databaseName}' ya contiene datos. Se canceló la restauración para no sobrescribirla.`);
      }
      if (!fs.existsSync(opts.backupDump)) {
        throw new Error(`Respaldo no encontrado: ${opts.backupDump}`);
      }
      if (opts.backupSha256) {
        const actualHash = sha256File(opts.backupDump);
        if (actualHash !== opts.backupSha256.toLowerCase()) {
          throw new Error(`SHA-256 inválido para respaldo privado. Esperado ${opts.backupSha256}, actual ${actualHash}.`);
        }
      }
      const pgRestoreExe = path.join(opts.pgBinDir, 'pg_restore.exe');
      const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^PG/i.test(k)));
      Object.assign(cleanEnv, { PGPASSWORD: adminPass, PGSSLMODE: 'disable' });

      const listRes = spawnSync(pgRestoreExe, ['--list', opts.backupDump], { env: cleanEnv, stdio: 'ignore', windowsHide: true });
      if (listRes.status !== 0) throw new Error('El respaldo privado está corrupto o es ilegible.');

      const restoreRes = spawnSync(
        pgRestoreExe,
        ['--host', opts.pgHost, '--port', String(opts.pgPort), '--username', 'postgres', '--dbname', opts.databaseName, '--no-password', '--single-transaction', '--exit-on-error', opts.backupDump],
        { env: cleanEnv, stdio: 'inherit', windowsHide: true }
      );
      if (restoreRes.status !== 0) throw new Error('Falló pg_restore del respaldo privado.');
      restoredFromDump = true;
    }

    migrationInfo = await applyIncrementalMigrations(
      targetAdmin,
      opts.mode,
      opts.action,
      opts.mode === 'Lab' && demoPass.length >= 8 ? demoPass : undefined
    );
  } finally {
    await targetAdmin.end();
  }

  // 3. Sembrar plantillas MIMCP (idempotente) y aprovisionar cuentas DEMO-01 cuando corresponda
  const encodedPass = encodeURIComponent(appPass);
  const appDbUrl = `postgresql://${opts.appRole}:${encodedPass}@${opts.pgHost}:${opts.pgPort}/${opts.databaseName}`;
  assertSafeLocalDemoDatabase(appDbUrl, 'development');

  process.env.NODE_ENV = 'development';
  process.env.DATABASE_MODE = 'postgres';
  process.env.DATABASE_URL = appDbUrl;
  process.env.PGSSLMODE = 'disable';

  const db = new DatabaseService('postgres');
  await db.onModuleInit();
  let templateSeed = { inserted: 0, skipped: 0 };
  let demoResults: Awaited<ReturnType<typeof provisionDemoAccounts>> = [];

  try {
    const persistenceRepo = new MethodologyPersistenceRepository(db);
    templateSeed = await persistenceRepo.seedTemplates(new MethodologyCatalogService().getAllTemplates());

    const shouldProvisionDemo = opts.mode === 'Demo' || opts.mode === 'Lab' || Boolean(demoPass);
    if (shouldProvisionDemo && !restoredFromDump) {
      if (!demoPass || demoPass.length < 8) {
        throw new Error('Se requiere contraseña común DEMO-01 (mínimo 8 caracteres).');
      }
      const authRepo = new AuthRepository(db);
      const usersRepo = new UsersRepository(db, authRepo);
      const orgRepo = new OrganizationsRepository(db, authRepo);
      const auditService = new AuditService(db);
      const authService = new AuthService(authRepo, auditService);
      const usersService = new UsersService(db, usersRepo, authRepo, authService, orgRepo, auditService);

      const allowReset = opts.resetDemoPasswords && isDisposableDatabaseName(opts.databaseName);
      demoResults = await provisionDemoAccounts(
        { db, authRepo, usersRepo, orgRepo, authService, usersService, auditService },
        demoPass,
        { resetPasswords: allowReset }
      );
    }
  } finally {
    await db.onModuleDestroy();
  }

  console.log(JSON.stringify({
    mode: opts.mode,
    action: opts.action,
    database: opts.databaseName,
    certDatabase: opts.certDatabaseName,
    targetExisted,
    restoredFromDump,
    migrationsApplied: migrationInfo.appliedCount,
    migrationsTotal: migrationInfo.totalFiles,
    mimcpTemplates: templateSeed,
    demoAccounts: demoResults.map((r) => ({ role: r.roleCode, status: r.status, canCreateProjects: r.canCreateProjects })),
  }, null, 2));
}

main().catch((err) => {
  console.error('Error en init-local-mvp-db:', err.message);
  process.exit(1);
});
