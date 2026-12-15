import fs from 'node:fs';
import path from 'node:path';
import { hash } from '@node-rs/argon2';
import pg from 'pg';
import { quoteSqlIdentifier } from '../../src/common/guards/test-isolation.guard.js';
import {
  assertCertLease, assertCertServer, certAdminConfig, CERT_DATABASE, requireCertRuntime,
} from './cert-target.js';

const { Pool, Client } = pg;

export interface RealDbSetupOptions {
  targetMigration?: 'H02' | 'H03' | 'H04A' | 'H04A-R' | 'H04B-PRE' | 'H04B' | 'H04B-R' | 'H04B-C'
    | 'MVP-H01' | 'MVP-H02-B1.3' | 'MVP-H02-B1.4' | 'MVP-H02-B1';
}

export function certMigrationSql(sql: string): string {
  return sql.replace(/\btraceflow_app\b/g, quoteSqlIdentifier(requireCertRuntime().appUser));
}

export async function resetAndMigrateRealPostgres(
  options: RealDbSetupOptions = {}
): Promise<{
  adminPool: pg.Pool;
  appPool: pg.Pool;
  appliedMigrations: string[];
}> {
  if (process.env.ALLOW_DESTRUCTIVE_DATABASE_RESET !== 'true') {
    throw new Error('El perfil CERT activo prohíbe reinicializar la base.');
  }
  const target = options.targetMigration ?? 'MVP-H01';
  const runtime = requireCertRuntime();
  const adminConfig = certAdminConfig();
  const dbIdent = quoteSqlIdentifier(CERT_DATABASE);
  const adminClient = new Client(adminConfig);
  try {
    await adminClient.connect();
    await assertCertServer(adminClient, 'postgres');
    await assertCertLease(adminClient, runtime.lockPid, runtime.appUser);
    // Sin FORCE: una conexión externa a CERT detiene la recreación.
    await adminClient.query(`DROP DATABASE IF EXISTS ${dbIdent}`);
    await adminClient.query(`CREATE DATABASE ${dbIdent} TEMPLATE template0`);
  } finally {
    await adminClient.end();
  }

  const databaseConfig = { ...adminConfig, database: CERT_DATABASE };
  const adminDbClient = new Client(databaseConfig);
  await adminDbClient.connect();

  const appliedMigrations: string[] = [];

  try {
    await assertCertServer(adminDbClient, CERT_DATABASE);
    // Crear esquema extensions y pgcrypto en extensions (tal como en Supabase y como requiere append_audit_log)
    await adminDbClient.query(`
      CREATE SCHEMA IF NOT EXISTS extensions;
      CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA extensions;
    `);

    // Otorgar permisos al usuario de aplicación usando format() seguro
    const grantPermsStmt = await adminDbClient.query(
      'SELECT format(\'GRANT USAGE ON SCHEMA extensions TO %I; GRANT EXECUTE ON ALL ROUTINES IN SCHEMA extensions TO %I;\', $1::text, $1::text) AS stmt',
      [runtime.appUser]
    );
    await adminDbClient.query(grantPermsStmt.rows[0].stmt);

    const migrationsDir = path.resolve(process.cwd(), '../supabase/migrations');
    const seedsDir = path.resolve(process.cwd(), '../supabase/seeds');
    // Las migraciones históricas conservan su texto en disco. En CERT, sus ACL
    // se aplican únicamente al rol de aplicación de la base recreada.
    const readMigration = (name: string) =>
      certMigrationSql(fs.readFileSync(path.join(migrationsDir, name), 'utf8'));

    // Paso 1: Migración inicial (21 tablas, secuencias, funciones base)
    const mig1 = readMigration('202611250001_initial_traceflow.sql');
    await adminDbClient.query(mig1);
    appliedMigrations.push('202611250001_initial_traceflow.sql');

    // Paso 2: Catálogo estructural de roles
    const mig2 = readMigration('202611250002_structural_seeds.sql');
    await adminDbClient.query(mig2);
    appliedMigrations.push('202611250002_structural_seeds.sql');

    // Paso 3: Estado pre-H02 histórico (proyectos PRJ-001..PRJ-003 y usuarios USR-001..USR-004 de ÉXODO S.A.C.)
    const demoSeedsSql = fs.readFileSync(path.join(seedsDir, 'demo_seeds.sql.example'), 'utf8');
    await adminDbClient.query(demoSeedsSql);

    const pwdHash = await hash('SecurePassword123!', {
      memoryCost: 65536,
      timeCost: 3,
      outputLen: 32,
      parallelism: 4,
    });

    const users = [
      { id: 'a0000001-0000-0000-0000-000000000001', code: 'USR-001', username: 'jmedina', email: 'jmedina@exodo.pe', name: 'Joan Cristian Medina Quispe', roleId: 2, roles: [2, 1], prjs: ['PRJ-001', 'PRJ-002', 'PRJ-003'] },
      { id: 'a0000001-0000-0000-0000-000000000002', code: 'USR-002', username: 'rantayhua', email: 'rantayhua@exodo.pe', name: 'Renzo Antonio Antayhua Mamani', roleId: 3, roles: [3, 6], prjs: ['PRJ-001', 'PRJ-002', 'PRJ-003'] },
      { id: 'a0000001-0000-0000-0000-000000000003', code: 'USR-003', username: 'arivera', email: 'arivera@exodo.pe', name: 'Augusto Joaquin Rivera Muñoz', roleId: 5, roles: [5, 7], prjs: ['PRJ-001', 'PRJ-002', 'PRJ-003'] },
      { id: 'a0000001-0000-0000-0000-000000000004', code: 'USR-004', username: 'rloyola', email: 'rloyola@exodo.pe', name: 'Renzo Fernando Loyola Vilca Choque', roleId: 4, roles: [4], prjs: ['PRJ-001', 'PRJ-002'] },
    ];

    for (const u of users) {
      await adminDbClient.query(
        `INSERT INTO traceflow.app_user (id, code, username, email, password_hash, full_name, organization, position, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'ÉXODO S.A.C.', 'Ingeniero', 'ACTIVE')
         ON CONFLICT (id) DO NOTHING;`,
        [u.id, u.code, u.username, u.email, pwdHash, u.name]
      );

      for (const r of u.roles) {
        await adminDbClient.query(
          `INSERT INTO traceflow.user_role_assignment (user_id, role_id, is_primary)
           VALUES ($1, $2, $3)
           ON CONFLICT (user_id, role_id) DO NOTHING;`,
          [u.id, r, r === u.roleId]
        );
      }

      for (const p of u.prjs) {
        await adminDbClient.query(
          `INSERT INTO traceflow.user_project_assignment (user_id, project_id)
           SELECT $1, id FROM traceflow.project WHERE code = $2
           ON CONFLICT (user_id, project_id) DO NOTHING;`,
          [u.id, p]
        );
      }
    }

    // Paso 4: Mínimo privilegio histórico de aplicación
    const mig3 = readMigration('202611250003_secure_app_role_least_privilege.sql');
    await adminDbClient.query(mig3);
    appliedMigrations.push('202611250003_secure_app_role_least_privilege.sql');

    // Paso 5: Migración INIT-H02 (organizaciones, miembros, restricciones canónicas, least privilege actualizado)
    const migH02 = readMigration('202611260001_init_h02_organizations_and_projects.sql');
    await adminDbClient.query(migH02);
    appliedMigrations.push('202611260001_init_h02_organizations_and_projects.sql');

    // Paso 6: Migración INIT-H03 (equipos, metodologías, fases, hitos, entregables, setup progresivo)
    if (target !== 'H02') {
      const migH03 = readMigration('202611260002_init_h03_team_methodology_planning.sql');
      await adminDbClient.query(migH03);
      appliedMigrations.push('202611260002_init_h03_team_methodology_planning.sql');
    }

    // Paso 7: Migración INIT-H04A (integración segura de repositorios GitHub, permisos, no DELETE)
    if (target !== 'H02' && target !== 'H03') {
      const migH04A = readMigration('202611260003_init_h04a_github_integration.sql');
      await adminDbClient.query(migH04A);
      appliedMigrations.push('202611260003_init_h04a_github_integration.sql');
    }

    // Paso 8: Migración INIT-H04A-R (asociación de instalaciones, unicidad canónica por github_repo_id)
    if (target !== 'H02' && target !== 'H03' && target !== 'H04A') {
      const migH04AR = readMigration('202611260004_init_h04a_r_github_security.sql');
      await adminDbClient.query(migH04AR);
      appliedMigrations.push('202611260004_init_h04a_r_github_security.sql');
    }

    // Paso 9: Migración INIT-H04B (saneamiento de instalaciones y precondiciones SEC-02)
    if (
      target !== 'H02' &&
      target !== 'H03' &&
      target !== 'H04A' &&
      target !== 'H04A-R'
    ) {
      const migH04BPre = readMigration('202611260005_init_h04b_github_installations_remediation.sql');
      await adminDbClient.query("SET traceflow.is_test_environment = 'true';");
      await adminDbClient.query(migH04BPre);
      appliedMigrations.push('202611260005_init_h04b_github_installations_remediation.sql');
    }

    // Paso 10: Migración INIT-H04B (webhooks y sincronización git con historial de rutas)
    if (
      target !== 'H02' &&
      target !== 'H03' &&
      target !== 'H04A' &&
      target !== 'H04A-R' &&
      target !== 'H04B-PRE'
    ) {
      const migH04B = readMigration('202611260006_init_h04b_webhooks_and_git_sync.sql');
      await adminDbClient.query(migH04B);
      appliedMigrations.push('202611260006_init_h04b_webhooks_and_git_sync.sql');
    }

    // Paso 11: Migración INIT-H04B-R (gobernanza, trabajador recuperable, lease e idempotencia)
    if (
      target !== 'H02' &&
      target !== 'H03' &&
      target !== 'H04A' &&
      target !== 'H04A-R' &&
      target !== 'H04B-PRE' &&
      target !== 'H04B'
    ) {
      const migH04BR = readMigration('202611260007_init_h04b_r_webhooks_governance_and_worker.sql');
      await adminDbClient.query(migH04BR);
      appliedMigrations.push('202611260007_init_h04b_r_webhooks_governance_and_worker.sql');
    }

    // Paso 12: Migración INIT-H04B-C (cierre final de gobernanza SCM, claim_token y estados de instalación)
    if (
      target !== 'H02' &&
      target !== 'H03' &&
      target !== 'H04A' &&
      target !== 'H04A-R' &&
      target !== 'H04B-PRE' &&
      target !== 'H04B' &&
      target !== 'H04B-R'
    ) {
      const migH04BC = readMigration('202611260008_init_h04b_c_governance_and_leases.sql');
      await adminDbClient.query(migH04BC);
      appliedMigrations.push('202611260008_init_h04b_c_governance_and_leases.sql');
    }

    // Paso 13: Migración MVP-H01 (roles PU-08/PU-09, can_create_projects, revocación lógica e invitaciones)
    if (target === 'MVP-H01' || target.startsWith('MVP-H02-B1')) {
      const migMvpH01 = readMigration('202611260009_mvp_roles_pu08_pu09_and_admin.sql');
      await adminDbClient.query(migMvpH01);
      appliedMigrations.push('202611260009_mvp_roles_pu08_pu09_and_admin.sql');
    }

    // Paso 14: Migración MVP-H02-B1 (MIMCP: catálogo persistido y snapshots inmutables)
    if (target.startsWith('MVP-H02-B1')) {
      const migMimcp = readMigration('202611270001_mimcp_template_engine.sql');
      await adminDbClient.query(migMimcp);
      appliedMigrations.push('202611270001_mimcp_template_engine.sql');

      // Paso 15: Migración MVP-H02-B1.4 (MIMCP: inmutabilidad estricta de contenido de plantillas)
      if (target !== 'MVP-H02-B1.3') {
        const migration = '202611270002_mimcp_template_content_immutability.sql';
        await adminDbClient.query(readMigration(migration));
        appliedMigrations.push(migration);
      }
      if (target === 'MVP-H02-B1') {
        const migration = '202611270003_mimcp_reference_integrity.sql';
        await adminDbClient.query(readMigration(migration));
        appliedMigrations.push(migration);
      }
    }
  } finally {
    await adminDbClient.end();
  }

  // 3. Crear pools listos para pruebas: admin (superuser) y app (least privilege)
  const adminPool = new Pool({ ...databaseConfig, max: 10 });
  const appPool = new Pool({
    ...databaseConfig, user: runtime.appUser, password: runtime.appPassword, max: 10,
  });

  return { adminPool, appPool, appliedMigrations };
}
