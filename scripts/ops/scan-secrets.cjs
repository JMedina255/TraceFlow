'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('../../backend/node_modules/dotenv');

const root = process.cwd();
const maxBuffer = 96 * 1024 * 1024;
const gitEnv = { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' };
const objectId = /^[a-f0-9]{40}$|^[a-f0-9]{64}$/;
let phase = 'rango e índice Git';
const rules = [
  ['clave privada', /-----BEGIN (?:ENCRYPTED |RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
  ['token GitHub', /\b(?:gh[pousr]_[\w]{30,}|github_pat_[\w]{30,})\b/],
  ['clave AWS', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['JWT', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{15,}\b/],
  ['token de servicio', /\b(?:sk_live_[A-Za-z0-9]{16,}|xox[baprs]-[A-Za-z0-9-]{20,}|AIza[A-Za-z0-9_-]{35})\b/],
];

function git(args, { input, encoding = 'utf8' } = {}) {
  const result = spawnSync('git.exe', ['--no-replace-objects', ...args], {
    cwd: root, env: gitEnv, input, encoding, maxBuffer, stdio: ['pipe','pipe','ignore'], windowsHide: true,
  });
  if (result.status !== 0) throw new Error('Git');
  return result.stdout;
}

function readDotenv(file, required = false) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat && !required) return {};
  if (!stat?.isFile()) throw new Error('archivo privado');
  return dotenv.parse(fs.readFileSync(file));
}

function knownSecrets() {
  const dev = readDotenv(path.join(root, 'backend', '.env'));
  const cert = readDotenv(path.join(root, 'backend', '.env.cert'));
  let demo = {};
  if (dev.TRACEFLOW_DEMO_CREDENTIALS_FILE) {
    const file = dev.TRACEFLOW_DEMO_CREDENTIALS_FILE;
    if (!/^[a-z]:[/\\]/i.test(file)) throw new Error('ruta del archivo privado');
    const resolved = fs.realpathSync(file);
    const relative = path.relative(root, resolved);
    if (!/^[a-z]:[/\\]/i.test(resolved) || (!path.isAbsolute(relative) && !relative.startsWith('..'+path.sep))) {
      throw new Error('ruta del archivo privado');
    }
    demo = readDotenv(file, true);
  }
  const values = [dev, cert, demo].flatMap(config => Object.entries(config)
    .filter(([key]) => /(?:PASSWORD|TOKEN|SECRET|PRIVATE_KEY)$/.test(key))
    .map(([key, value]) => ({ value, identifier: key === 'TEST_DB_ADMIN_PASSWORD' && value === cert.TEST_DB_ADMIN_USER })));
  for (const value of [dev.DATABASE_URL, cert.TEST_DATABASE_URL, demo.DATABASE_URL]) {
    if (value) values.push({ value: decodeURIComponent(new URL(value).password), identifier: false });
  }
  return [...new Map(values.filter(({ value }) => value.length >= 8).map(secret => [secret.value, secret])).values()];
}

function inspectText(text, secrets, isOcr) {
  const findings = new Set(rules.filter(([, pattern]) => pattern.test(text)).map(([name]) => name));
  const searched = isOcr ? text.replace(/\s/g,'').toLowerCase() : text;
  for (const { value, identifier } of secrets) {
    const variants = [value, encodeURIComponent(value), Buffer.from(value).toString('base64'), Buffer.from(value).toString('base64url')];
    for (const candidate of new Set(variants)) {
      if (!searched.includes(isOcr ? candidate.toLowerCase() : candidate)) continue;
      if (identifier && candidate === value) {
        const escaped = value.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
        const context = new RegExp(
          "(?:\\b(?:PGPASSWORD|TEST_DB_ADMIN_PASSWORD|password)\\s*[:=]\\s*['\"]?|postgres(?:ql)?://[^\\s:@]+:)" +
          escaped + "(?=$|[\\s,;'\"@])",
          'i',
        );
        if (!context.test(text)) continue;
      }
      findings.add('valor de configuración privada');
    }
  }
  for (const [, password, hostname] of text.matchAll(/postgres(?:ql)?:\/\/[\w.-]+:([\w~.!%+-]+)@([\w.-]+)/g)) {
    const placeholder = /^(?:test(?:_?pass(?:word)?)?|pass(?:word)?|secret|example|p|USER_PASSWORD|PASSWORD_[A-Z_]+)$/i.test(password);
    if (!placeholder && !hostname.endsWith('.invalid')) findings.add('contraseña literal en URI PostgreSQL');
  }
  if (text.startsWith('version https://git-lfs.github.com/spec/v1')) findings.add('contenido Git LFS sin inspeccionar');
  return findings;
}

function isPrivatePath(file) {
  return file.split('/').some(part => /^(?:backup-|\.traceflow-)/i.test(part)) ||
    /(?:^|\/)(?:\.pgpass|pgpass\.conf)$|\.(?:local\.md|pem|key|cert|dump|bundle|backup|p12|pfx)$/i.test(file) ||
    /(?:^|\/)\.env(?:\.|$)/i.test(file) && !/(?:^|\/)\.env(?:\.cert)?\.example$/i.test(file);
}

function isImage(file, bytes) {
  return /\.(?:png|jpe?g|webp|gif|bmp|tiff?)$/i.test(file) ||
    bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a','hex')) ||
    bytes.subarray(0, 3).equals(Buffer.from('ffd8ff','hex'));
}

function readImage(bytes) {
  const installed = path.join(process.env.ProgramFiles, 'Tesseract-OCR', 'tesseract.exe');
  const result = spawnSync(fs.existsSync(installed) ? installed : 'tesseract.exe',
    ['stdin','stdout','-l','eng','--psm','11'], {
      input: bytes, encoding: 'utf8', stdio: ['pipe','pipe','ignore'], windowsHide: true, timeout: 30000,
    });
  if (result.status !== 0) throw new Error('OCR');
  return result.stdout;
}

function main() {
  const [ref, ...extra] = process.argv.slice(2);
  if (extra.length || (ref && !/^[a-f0-9]{7,64}$/i.test(ref))) throw new Error('base');
  const base = git(['rev-parse','--verify',(ref || '@{upstream}') + '^{commit}']).trim();
  if (!objectId.test(base)) throw new Error('base');
  git(['merge-base','--is-ancestor',base,'HEAD']);
  const range = base + '..HEAD';
  const entries = new Map(git(['rev-list','--objects',range]).split('\n').filter(Boolean)
    .map(line => {
      const oid = line.split(' ',1)[0];
      return [oid, line.slice(oid.length + 1)];
    }));
  const staged = git(['diff','--cached','--raw','--diff-filter=ACMT','--no-renames','--no-abbrev','-z','--']).split('\0');
  const paths = git(['log','--format=','--name-only','-z','--diff-filter=ACMT','--no-renames','-m',range,'--'])
    .split('\0').map(file=>file.replace(/^\n+/, ''));
  for (let index = 0; index + 1 < staged.length; index += 2) {
    const [, , , oid] = staged[index].split(' ');
    const file = staged[index+1];
    if (!objectId.test(oid) || !file) throw new Error('índice');
    entries.set(oid, file);
    paths.push(file);
  }
  if (![...entries.keys()].every(oid => objectId.test(oid))) throw new Error('objetos');
  phase = 'lectura de objetos Git';
  const ids = entries.size ? Buffer.from([...entries.keys()].join('\n') + '\n', 'ascii') : Buffer.alloc(0);
  const output = git(['cat-file','--batch'], { input: ids, encoding: 'buffer' });
  phase = 'configuración privada';
  const secrets = knownSecrets();
  phase = 'inspección de objetos';
  let offset = 0;
  const counts = { commits: 0, archivos: 0, imagenesOcr: 0, rutasPrivadas: new Set(paths.filter(isPrivatePath)).size };
  const findings = [];
  for (const [oid, file] of entries) {
    const end = output.indexOf(10, offset);
    if (end < 0) throw new Error('objeto');
    const [id, type, size] = output.toString('utf8', offset, end).split(' ');
    const length = Number(size);
    if (id !== oid || !Number.isSafeInteger(length) || length < 0) throw new Error('objeto');
    const bytes = output.subarray(end + 1, end + 1 + length);
    offset = end + length + 2;
    const matched = inspectText(file, secrets, false);
    if (isPrivatePath(file)) matched.add('ruta privada');
    if (type === 'commit') counts.commits++;
    if (type === 'blob') counts.archivos++;
    if (type === 'blob' || type === 'commit') {
      for (const value of inspectText(bytes.toString('utf8'), secrets, false)) matched.add(value);
    }
    if (type === 'blob' && isImage(file, bytes)) {
      counts.imagenesOcr++;
      phase = 'OCR local';
      for (const value of inspectText(readImage(bytes), secrets, true)) matched.add(value);
      phase = 'inspección de objetos';
    }
    if (matched.size) findings.push({ objeto: oid.slice(0, 12), reglas: [...matched] });
  }
  if (offset !== output.length) throw new Error('lectura de objetos');
  console.log(JSON.stringify({ base, ...counts, hallazgos: findings }));
  if (findings.length || counts.rutasPrivadas) process.exitCode = 2;
}

try {
  main();
} catch {
  console.error('Escaneo incompleto en ' + phase + '.');
  process.exitCode = 1;
}
