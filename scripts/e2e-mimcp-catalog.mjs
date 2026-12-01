import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium } from '../prototype/node_modules/playwright/index.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const frontend = path.join(root, 'prototype');
const backend = createRequire(new URL('../backend/package.json', import.meta.url));
const evidence = path.join(root, 'docs/evidence/mvp-h02/h02-b2.2');

// El servidor de prueba usa Nest, sus DTO y guardas, con repositorios en memoria.
Object.assign(process.env, {
  NODE_ENV: 'test', DATABASE_MODE: 'mock', DATABASE_URL: '', TEST_DATABASE_URL: '',
  SESSION_COOKIE_SECURE: 'false', SESSION_COOKIE_SAME_SITE: 'lax',
  ALLOW_MOCK_GITHUB: 'true', GITHUB_CLIENT_MODE: 'mock', VITE_SERVICE_MODE: 'api',
});

backend('reflect-metadata');
const { NestFactory } = backend('@nestjs/core');
const { ValidationPipe } = backend('@nestjs/common');
const { AppModule } = backend('./dist/app.module.js');
const { HttpExceptionFilter } = backend('./dist/common/filters/http-exception.filter.js');
const { AuthService } = backend('./dist/modules/auth/auth.service.js');
const { AuthRepository } = backend('./dist/modules/auth/auth.repository.js');
const { OrganizationsRepository } = backend('./dist/modules/organizations/organizations.repository.js');

let stage = 'preparación';
let app;
let vite;
let browser;

async function seed(app) {
  const auth = app.get(AuthRepository);
  const organizations = app.get(OrganizationsRepository);
  const own = await organizations.create({ code: 'ORG-TEST-MIMCP', slug: 'mimcp-test', name: 'Laboratorio de Proyectos', status: 'ACTIVE' });
  const foreign = await organizations.create({ code: 'ORG-TEST-OTHER', slug: 'mimcp-other', name: 'Organización Externa de Prueba', status: 'ACTIVE' });
  const password = randomBytes(24).toString('hex');
  const passwordHash = await app.get(AuthService).hashPassword(password);
  const entries = [
    ['owner', 'PU-09', own, 'OWNER', true],
    ['other', 'PU-09', foreign, 'OWNER', true],
    ['admin', 'PU-08', own, 'ADMIN', false],
    ['peer', 'PU-09', own, 'ADMIN', true],
    ['analyst', 'PU-02', own, 'ADMIN', false],
  ];
  const users = {};
  for (const [index, [name, role, org, membership, canCreate]] of entries.entries()) {
    const id = randomUUID();
    const email = `mimcp-${name}@example.invalid`;
    auth.getMockUsersRef().push({
      id, code: `USR-${901 + index}`, username: `mimcp_${name}`, email, password_hash: passwordHash,
      full_name: name === 'owner' ? 'Jefatura de Prueba' : 'Perfil de Prueba',
      organization: org.name, position: 'Evaluación sintética', status: 'ACTIVE',
      primary_role_code: role, assigned_role_codes: [role], assigned_project_codes: [],
      can_create_projects: canCreate,
    });
    await organizations.addMember({ organization_id: org.id, user_id: id, role_in_org: membership, status: 'ACTIVE' });
    users[name] = { email, password, requestedRoleId: role };
  }
  return { own, users };
}

async function screenshot(page, name) {
  await page.evaluate(async () => {
    const { useProjectStore } = await import('/src/store/useProjectStore.ts');
    await useProjectStore.getState().loadProjectsFromApi();
  });
  await page.screenshot({ path: path.join(evidence, name), animations: 'disabled', fullPage: true });
}

async function signIn(page, url, user) {
  await page.goto(url + '/login');
  await page.locator('#login-email').fill(user.email);
  await page.locator('#login-password').fill(user.password);
  await page.getByRole('button', { name: 'Iniciar Sesión' }).click();
  await page.waitForURL(current => current.pathname !== '/login');
}

async function run() {
  app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  app.setGlobalPrefix('api/v1');
  app.use(backend('cookie-parser')());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new HttpExceptionFilter());
  let frontendUrl;
  app.enableCors({ credentials: true, origin: (origin, callback) => callback(null, !origin || origin === frontendUrl) });
  await app.listen(0, '127.0.0.1');
  const api = `http://127.0.0.1:${app.getHttpServer().address().port}/api/v1`;
  assert.equal((await (await fetch(api + '/health')).json()).mode, 'mock');
  const { own, users } = await seed(app);

  stage = 'servicios locales';
  process.env.VITE_API_BASE_URL = api;
  const { createServer } = await import('../prototype/node_modules/vite/dist/node/index.js');
  vite = await createServer({ root: frontend, mode: 'development', logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, strictPort: true, hmr: false, watch: null } });
  await vite.listen();
  frontendUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
  const installedChromium = chromium.executablePath();
  const executablePath = fs.existsSync(installedChromium)
    ? installedChromium : path.join(process.env.ProgramFiles, 'Google/Chrome/Application/chrome.exe');
  browser = await chromium.launch({ executablePath, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1280 }, locale: 'es-PE' });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  fs.mkdirSync(evidence, { recursive: true });

  stage = 'alta de borrador y entrada a Paso 3';
  await signIn(page, frontendUrl, users.owner);
  await page.goto(frontendUrl + '/projects/new');
  await page.getByTestId('select-organization').selectOption(own.id);
  await page.getByTestId('input-project-code').fill('PRJ-MIMCP-DEMO');
  await page.getByTestId('input-project-key').fill('MIMCP-DEMO');
  await page.getByTestId('input-project-name').fill('Portal de servicios de prueba');
  await page.getByTestId('input-project-client').fill('Entidad sintética');
  await page.getByTestId('btn-submit-create-project').click();
  await page.getByRole('link', { name: 'Continuar configuración' }).click();
  await page.getByRole('link', { name: 'Continuar a metodología' }).click();
  await page.getByRole('heading', { name: 'Catálogo metodológico' }).waitFor();
  const pathToSetup = '/projects/PRJ-MIMCP-DEMO/setup';
  assert.equal(new URL(page.url()).pathname, pathToSetup);
  await page.getByText('5 plantillas', { exact: true }).waitFor();
  await screenshot(page, '01-catalogo.png');

  stage = 'filtros y selección para comparar';
  await page.getByRole('checkbox', { name: /^Comparar Scrum\b/ }).check();
  await page.getByLabel('Categoría', { exact: true }).selectOption('HIBRIDA');
  await page.getByText('1 plantilla', { exact: true }).waitFor();
  await page.getByRole('checkbox', { name: /^Comparar Scrumban\b/ }).check();
  stage = 'diálogo y datos de comparación';
  await page.getByRole('button', { name: 'Comparar (2/2)' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('table', { name: 'Comparación de metodologías' }).waitFor();
  await screenshot(page, '02-comparacion.png');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Comparar (2/2)');
  stage = 'filtro por modelo y detalle';
  await page.getByRole('button', { name: 'Limpiar filtros' }).click();
  await page.getByLabel('Modelo', { exact: true }).selectOption('CONTINUOUS_FLOW');
  await page.getByText('1 plantilla', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Limpiar filtros' }).click();
  await page.getByLabel('Buscar metodología').fill('licitaciones');
  await page.getByText('1 plantilla', { exact: true }).waitFor();
  await page.getByRole('button', { name: /^Ver detalle de Cascada\b/ }).click();
  await dialog.getByRole('heading', { name: 'Fases e hitos de control' }).waitFor();
  await screenshot(page, '03-detalle.png');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Limpiar filtros' }).click();

  stage = 'parámetros y persistencia REST';
  await page.getByRole('button', { name: /^Seleccionar Scrum\b/ }).click();
  assert.equal(await page.getByLabel('Duración total en días').count(), 0);
  await page.getByLabel('Fecha de inicio').fill('2027-01-04');
  await page.getByLabel('Tamaño estimado del equipo').fill('7');
  await page.getByLabel('Semanas por sprint').fill('5');
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await page.getByText('Introduce un número entero entre 1 y 4.').waitFor();
  await page.getByLabel('Semanas por sprint').fill('3');
  await page.getByLabel('Número estimado de sprints').fill('4');
  const patchRequest = page.waitForRequest(request => request.method() === 'PATCH' && request.url().endsWith('/setup/progress'));
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  const sent = (await patchRequest).postDataJSON();
  assert.deepEqual(Object.keys(sent).sort(), ['draftPayload', 'wizardStep']);
  assert.equal(sent.wizardStep, 3);
  await page.getByText('Borrador guardado en el servidor.').waitFor();
  await page.reload();
  await page.getByText('Borrador recuperado desde el servidor.').waitFor();
  assert.equal(await page.getByLabel('Fecha de inicio').inputValue(), '2027-01-04');
  assert.equal(await page.getByLabel('Tamaño estimado del equipo').inputValue(), '7');
  assert.equal(await page.getByLabel('Semanas por sprint').inputValue(), '3');
  assert.equal(await page.getByLabel('Número estimado de sprints').inputValue(), '4');
  await screenshot(page, '04-borrador-recuperado.png');
  await page.setViewportSize({ width: 390, height: 990 });
  await screenshot(page, '05-borrador-movil.png');
  await page.setViewportSize({ width: 1440, height: 1280 });

  await page.getByRole('button', { name: 'Cambiar plantilla' }).click();
  await page.getByRole('button', { name: /^Seleccionar Scrumban\b/ }).click();
  await page.getByLabel('Límite WIP por desarrollador').waitFor();
  assert.equal(await page.getByLabel('Semanas por sprint').count(), 0);
  assert.equal(await page.getByLabel('Fecha de inicio').inputValue(), '2027-01-04');
  assert.equal(await page.getByLabel('Tamaño estimado del equipo').inputValue(), '7');
  const projectApi = api + '/projects/PRJ-MIMCP-DEMO';
  const { data: persisted } = await (await context.request.get(projectApi + '/setup')).json();
  assert.equal(persisted.project.status, 'BORRADOR');
  assert.equal(persisted.methodology, null);
  assert.equal(persisted.setup.methodology_completed, false);
  assert.equal(persisted.setup.draft_payload.mimcp.parameters.sprintDurationWeeks, 3);
  assert.equal((await context.request.patch(projectApi + '/setup/progress', { data: { currentStep: 3, draftData: {} } })).status(), 400);

  stage = 'carga, error y catálogo vacío';
  const catalogUrl = url => url.pathname === '/api/v1/methodologies';
  let respond;
  const release = new Promise(resolve => { respond = resolve; });
  await page.route(catalogUrl, async route => {
    await release;
    await route.fulfill({ status: 503, headers: { 'access-control-allow-origin': frontendUrl, 'access-control-allow-credentials': 'true' }, json: {} });
  });
  page.once('dialog', dialog => dialog.accept());
  await page.reload();
  await page.getByText('Cargando configuración metodológica…').waitFor();
  respond();
  await page.getByText('No fue posible cargar el catálogo metodológico.').waitFor();
  await page.unroute(catalogUrl);
  await page.route(catalogUrl, async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { total: 0, data: [] } });
  });
  await page.getByRole('button', { name: 'Reintentar', exact: true }).click();
  await page.getByText('No hay metodologías activas').waitFor();
  await page.unroute(catalogUrl);

  stage = 'RBAC y separación multitenant';
  for (const name of ['other', 'admin', 'peer', 'analyst']) {
    const restricted = await browser.newContext();
    try {
      assert.equal((await restricted.request.post(api + '/auth/login', { data: users[name] })).status(), 200);
      assert.equal((await restricted.request.patch(projectApi + '/setup/progress', { data: sent })).status(), 403);
      const read = await restricted.request.get(projectApi + '/setup');
      if (name === 'other') {
        assert.equal(read.status(), 403);
        const outside = await restricted.newPage();
        await signIn(outside, frontendUrl, users.other);
        await outside.goto(frontendUrl + pathToSetup);
        await outside.getByRole('heading', { name: /Acceso no disponible/ }).waitFor();
        assert.equal(await outside.getByRole('heading', { name: 'Catálogo metodológico' }).count(), 0);
      } else {
        assert.equal(read.status(), 200);
        assert.equal((await read.json()).data.setup.draft_payload.mimcp, undefined);
      }
    } finally {
      await restricted.close();
    }
  }
  const owner = app.get(AuthRepository).getMockUsersRef().find(user => user.email === users.owner.email);
  owner.can_create_projects = false;
  assert.equal((await context.request.patch(projectApi + '/setup/progress', { data: sent })).status(), 403);
  console.log('H02-B2.2 · Alta y Paso 3, catálogo, filtros, detalle, comparación, parámetros, PATCH, recarga, estados y RBAC comprobados.');
}

try {
  await run();
} catch (error) {
  console.error('Falló la verificación H02-B2.2 en ' + stage + ' (' + error.name + ').');
  if (error instanceof assert.AssertionError) console.error(error.stack?.split('\n')[2]);
  else if (/filtros?|comparación|parámetros|catálogo/.test(stage)) console.error(error.message.split('\n').slice(0, 4).join('\n'));
  process.exitCode = 1;
} finally {
  await browser?.close();
  await vite?.close();
  await app?.close();
}
