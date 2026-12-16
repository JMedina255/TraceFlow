import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type pg from 'pg';
import {
  assertCertLease, assertCertServer, blockLegacyRemoteCertification, requireCertRuntime, requireCertTarget,
} from './helpers/cert-target.js';
import { resolveRealPostgresPlan } from './scripts/run-real-postgres.js';

const role = 'traceflow_cert_run_' + 'ab'.repeat(12);
const password = 'cd'.repeat(32);
const url = `postgresql://${role}:${password}@127.0.0.1:5433/traceflow_cert`;
const env = {
  TEST_DB_HOST: '127.0.0.1', TEST_DB_PORT: '5433', TEST_DB_NAME: 'traceflow_cert',
  TEST_DATABASE_URL: url, DATABASE_URL: url, TEST_DB_APP_USER: role, TEST_DB_APP_PASSWORD: password,
  TRACEFLOW_CERT_LOCK_PID: '42', RUN_REAL_POSTGRES_CERT: 'true',
  ALLOW_DESTRUCTIVE_DATABASE_RESET: 'true', ALLOW_REMOTE_TEST_DML: 'false',
};

describe('Destino y sesión local CERT', () => {
  it.each([
    { TEST_DB_PORT: '5432' }, { TEST_DB_NAME: 'traceflow_mvp_dev' }, { TEST_DB_HOST: 'localhost' },
    { TEST_DATABASE_URL: new URL('/traceflow_mvp_dev', url).href },
    { TEST_DATABASE_URL: url + '?host=example.invalid' },
    { TEST_DATABASE_URL: 'postgresql://example.invalid:5433/traceflow_cert' },
    { ALLOW_REMOTE_TEST_DML: 'true' },
  ])('rechaza una configuración fuera de la lista local', (override) => {
    expect(() => requireCertTarget({ ...env, ...override })).toThrow(/Destino CERT rechazado/);
  });

  it.each([
    { RUN_REAL_POSTGRES_CERT: 'false' }, { ALLOW_DESTRUCTIVE_DATABASE_RESET: 'false' },
    { TEST_DB_APP_USER: 'traceflow_app' }, { DATABASE_URL: '' }, { TRACEFLOW_CERT_LOCK_PID: '' },
  ])('rechaza la entrada física sin sesión y rol de la corrida', (override) => {
    expect(() => requireCertRuntime({ ...env, ...override })).toThrow(/Ejecución física rechazada/);
  });

  it('admite únicamente el contexto coherente del runner', () => {
    expect(requireCertRuntime(env)).toMatchObject({ appUser: role, lockPid: 42 });
  });

  it('impide el inicio de las suites remotas históricas', () => {
    expect(blockLegacyRemoteCertification).toThrow(/remota deshabilitada/);
  });

  it('rechaza una versión distinta de PostgreSQL 17 aun con URL válida', async () => {
    const client = { query: vi.fn().mockResolvedValue({
      rows: [{ port: 5433, database: 'postgres', major: 16, loopback: true }],
    }) } as unknown as pg.Client;
    await expect(assertCertServer(client, 'postgres')).rejects.toThrow(/PostgreSQL 17/);
  });

  it('rechaza un PID declarado sin bloqueo y rol marcados en el clúster', async () => {
    const client = { query: vi.fn().mockResolvedValue({ rows: [{ held: false }] }) } as unknown as pg.Client;
    await expect(assertCertLease(client, 42, role)).rejects.toThrow(/sesión de certificación activa/);
  });

  it('rechaza selectores vacíos, desconocidos o destructivos sin confirmación y admite planes focalizados', () => {
    expect(() => resolveRealPostgresPlan([])).toThrow(/Selector obligatorio/);
    expect(() => resolveRealPostgresPlan([''])).toThrow(/Selector obligatorio/);
    expect(() => resolveRealPostgresPlan(['--inexistente'])).toThrow(/Selector CERT inválido/);
    expect(() => resolveRealPostgresPlan(['--full-reset'])).toThrow(/confirm-destructive-reset/);
    expect(() => resolveRealPostgresPlan(['--act05-only', '--extra'])).toThrow(/Argumentos inesperados/);

    expect(resolveRealPostgresPlan(['--act05-only', '--plan'])).toEqual({
      selector: '--act05-only',
      suites: ['test/real-postgres-act05-branches-eligibility.spec.ts'],
      recoveryRole: '',
      nonDestructive: true,
      planOnly: true,
    });
    expect(resolveRealPostgresPlan(['--act06-only', '--plan'])).toEqual({
      selector: '--act06-only',
      suites: ['test/real-postgres-act06-webhook-eligibility.spec.ts'],
      recoveryRole: '',
      nonDestructive: true,
      planOnly: true,
    });

    const backendDir = path.resolve(__dirname, '..');
    const tsxCli = path.join(backendDir, 'node_modules', 'tsx', 'dist', 'cli.mjs');
    const runnerPath = path.join(backendDir, 'test', 'scripts', 'run-real-postgres.ts');

    const emptyRun = spawnSync(process.execPath, [tsxCli, runnerPath], { cwd: backendDir, encoding: 'utf8' });
    expect(emptyRun.status).toBe(1);
    expect(emptyRun.stderr).toContain('Selector obligatorio');

    const invalidRun = spawnSync(process.execPath, [tsxCli, runnerPath, '--desconocido'], { cwd: backendDir, encoding: 'utf8' });
    expect(invalidRun.status).toBe(1);
    expect(invalidRun.stderr).toContain('Selector CERT inválido');

    const planRun = spawnSync(process.execPath, [tsxCli, runnerPath, '--act06-only', '--plan'], { cwd: backendDir, encoding: 'utf8' });
    expect(planRun.status).toBe(0);
    expect(JSON.parse(planRun.stdout.trim())).toEqual({
      selector: '--act06-only',
      suites: ['test/real-postgres-act06-webhook-eligibility.spec.ts'],
      resetAllowed: false,
    });
  });
});
