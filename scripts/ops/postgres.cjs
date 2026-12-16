'use strict';

const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const dotenv = require('../../backend/node_modules/dotenv');
const { Client } = require('../../backend/node_modules/pg');

const backend = path.resolve(__dirname, '../../backend');
const host = '127.0.0.1';
const port = 5433;
const defaultDatabase = 'traceflow_mvp_dev';
const allowedBackupDatabases = new Set(['traceflow_mvp_dev', 'traceflow_lab', 'traceflow_demo']);
const readOnly = '-c default_transaction_read_only=on';
const bin = path.join(process.env.ProgramFiles, 'PostgreSQL', '17', 'bin');

function readConfig(name) {
  return dotenv.parse(fs.readFileSync(path.join(backend, name)));
}

function appUrl(config, targetDatabase = defaultDatabase) {
  const url = new URL(config.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== host ||
      url.port !== String(port) || url.pathname !== '/' + targetDatabase ||
      url.username !== 'traceflow_app' || !url.password || url.search || url.hash) {
    throw new Error('destino');
  }
  return url;
}

async function requireLocalServer(user, password, targetDatabase = defaultDatabase) {
  const client = new Client({
    host, port, database: targetDatabase, user, password, ssl: false, options: readOnly, connectionTimeoutMillis: 4000,
  });
  try {
    await client.connect();
    const { rows: [row] } = await client.query(
      "SELECT inet_server_addr() = inet '127.0.0.1' AND inet_server_port() = $1 " +
      "AND current_database() = $2 AND current_setting('server_version_num')::int / 10000 = 17 " +
      "AND current_setting('transaction_read_only') = 'on' AS valid",
      [port, targetDatabase],
    );
    if (!row.valid) throw new Error('servidor');
  } finally {
    await client.end();
  }
}

async function sha256(archive) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(archive)) hash.update(chunk);
  return hash.digest('hex');
}

function postgresCli(tool, args, env = process.env) {
  // Los diagnósticos de libpq pueden contener datos privados.
  const result = spawnSync(path.join(bin, tool + '.exe'), args, { env, stdio: 'ignore', windowsHide: true });
  if (result.status !== 0) throw new Error(tool);
}

async function verifyBackup(archive, expected) {
  const digest = await sha256(archive);
  if (expected && digest !== expected.toLowerCase()) throw new Error('SHA-256');
  postgresCli('pg_restore', ['--list', archive]);
  postgresCli('pg_restore', ['--file=-', archive]);
  if (await sha256(archive) !== digest) throw new Error('archivo alterado durante lectura');
  console.log(JSON.stringify({ archivo: archive, bytes: fs.statSync(archive).size, sha256: digest }));
}

async function backup(archive, targetDatabase = defaultDatabase) {
  if (!allowedBackupDatabases.has(targetDatabase)) {
    throw new Error('base de respaldo no autorizada');
  }
  const cert = readConfig('.env.cert');
  if (cert.TEST_DB_ADMIN_USER !== 'postgres' || !cert.TEST_DB_ADMIN_PASSWORD) {
    throw new Error('configuración administrativa');
  }
  await requireLocalServer('postgres', cert.TEST_DB_ADMIN_PASSWORD, targetDatabase);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG/i.test(key)));
  Object.assign(env, { PGPASSWORD: cert.TEST_DB_ADMIN_PASSWORD, PGSSLMODE: 'disable', PGOPTIONS: readOnly });
  fs.closeSync(fs.openSync(archive, 'wx'));
  postgresCli('pg_dump', [
    '--host', host, '--port', String(port), '--username', 'postgres', '--dbname', targetDatabase,
    '--no-password', '--format=custom', '--file', archive,
  ], env);
  await verifyBackup(archive);
}

async function main() {
  const [action, ...args] = process.argv.slice(2);
  if (action === 'verify' && args.length === 2 && /^[a-f0-9]{64}$/i.test(args[1])) {
    await verifyBackup(args[0], args[1]);
    return;
  }
  if (action === 'backup' && args[0] === '--authorized' && (args.length === 2 || (args.length === 4 && args[2] === '--database'))) {
    await backup(args[1], args.length === 4 ? args[3] : defaultDatabase);
    return;
  }
  const check = action === 'check-dev' && args.length === 0;
  const startMock = action === 'dev' && args.length === 1 && args[0] === '--authorized';
  const startLive = action === 'dev' && args.length === 2 && args[0] === '--authorized' && args[1] === '--github-live';
  if (check || startMock || startLive) {
    const config = readConfig('.env');
    const url = appUrl(config);
    await requireLocalServer(url.username, decodeURIComponent(url.password));
    if (check) {
      console.log('PostgreSQL 17 local comprobado con una sesión de solo lectura.');
      return;
    }
    const githubEnv = { GITHUB_CLIENT_MODE: 'mock', ALLOW_MOCK_GITHUB: 'true' };
    if (startLive) {
      if (config.GITHUB_CLIENT_MODE !== 'live' || config.ALLOW_MOCK_GITHUB !== 'false') {
        throw new Error('github-live');
      }
      const keyPath = (config.GITHUB_APP_PRIVATE_KEY_PATH || '').trim();
      const keyInline = (config.GITHUB_APP_PRIVATE_KEY || '').trim();
      if (!(config.GITHUB_APP_ID || '').trim() || (!keyInline && (!keyPath || !fs.existsSync(keyPath)))) {
        throw new Error('github-credenciales');
      }
      Object.assign(githubEnv, {
        GITHUB_CLIENT_MODE: 'live',
        ALLOW_MOCK_GITHUB: 'false',
        GITHUB_APP_ID: config.GITHUB_APP_ID.trim(),
        GITHUB_APP_SLUG: (config.GITHUB_APP_SLUG || '').trim(),
        GITHUB_APP_PRIVATE_KEY_PATH: keyPath,
        ...(keyInline ? { GITHUB_APP_PRIVATE_KEY: config.GITHUB_APP_PRIVATE_KEY } : {}),
        ...(config.GITHUB_WEBHOOK_SECRET ? { GITHUB_WEBHOOK_SECRET: config.GITHUB_WEBHOOK_SECRET } : {}),
      });
    }
    Object.assign(process.env, {
      NODE_ENV: 'development', DATABASE_MODE: 'postgres', DATABASE_URL: url.href,
      PGOPTIONS: readOnly, PGSSLMODE: 'disable', PORT: '3001',
      TRACEFLOW_BIND_LOOPBACK: 'true', CORS_ORIGIN: 'http://127.0.0.1:5173,http://localhost:5173',
      ...githubEnv,
      ALLOW_REMOTE_TEST_DML: 'false', ALLOW_DESTRUCTIVE_DATABASE_RESET: 'false',
    });
    await import(pathToFileURL(path.join(backend, 'src/main.ts')).href);
    return;
  }
  throw new Error('argumentos');
}

main().catch(() => {
  console.error('La operación PostgreSQL falló. Compruebe el destino 17 local, la configuración o el respaldo.');
  process.exitCode = 1;
});
