import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../prototype/node_modules/playwright/index.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
let evidence;
let browser;
let vite;
let stage = 'preparación';

async function capture(page, file, projectCode) {
  await page.evaluate(async code => {
    const { useProjectStore } = await import('/src/store/useProjectStore.ts');
    const projects = await useProjectStore.getState().loadProjectsFromApi();
    const activeProject = projects.find(project => project.code === code);
    if (activeProject) useProjectStore.setState({ activeProject });
  }, projectCode);
  await page.screenshot({ path: path.join(evidence, file), animations: 'disabled' });
}

async function run() {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const { origin, projectCodes, email, password } = JSON.parse(input);
  const [projectCode] = projectCodes;
  const schedule = projectCode !== 'PRJ-B23-INTERFAZ';
  const target = new URL(origin);
  assert.ok(target.protocol === 'http:' && target.hostname === '127.0.0.1' && target.port && target.origin === origin);
  assert.ok(schedule
    ? projectCodes.length === 5 && projectCodes.every(code => /^PRJ-B31-(CASCADA|SCRUM|SCRUMBAN|DEVSECOPS|SDD)$/.test(code))
    : projectCodes.length === 1);
  evidence = path.join(root, 'docs/evidence/mvp-h02', schedule ? 'h02-b3.1' : 'h02-b2.3');
  Object.assign(process.env, { VITE_SERVICE_MODE: 'api', VITE_API_BASE_URL: '/api/v1' });
  const { createServer } = await import('../prototype/node_modules/vite/dist/node/index.js');
  vite = await createServer({
    root: path.join(root, 'prototype'), mode: 'development', logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, strictPort: true, hmr: false, watch: null, proxy: { '/api': origin } },
  });
  await vite.listen();
  const frontend = `http://127.0.0.1:${vite.httpServer.address().port}`;
  const chromiumPath = chromium.executablePath();
  const executablePath = fs.existsSync(chromiumPath) ? chromiumPath
    : path.join(process.env.ProgramFiles, 'Google/Chrome/Application/chrome.exe');
  browser = await chromium.launch({ executablePath, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1280 }, locale: 'es-PE' });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  fs.mkdirSync(evidence, { recursive: true });

  stage = 'inicio de sesión';
  await page.goto(frontend + '/login');
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Iniciar Sesión' }).click();
  await page.waitForURL(url => url.pathname !== '/login');
  if (schedule) {
    await checkSchedules(page, context, frontend, projectCodes);
    return;
  }
  await page.goto(frontend + '/projects/' + projectCode + '/setup');
  const base = frontend + '/api/v1/projects/' + projectCode;

  stage = 'validación y regeneración';
  await page.getByRole('button', { name: /^Seleccionar Scrum\b/ }).click();
  await page.getByRole('button', { name: 'Generar vista previa' }).click();
  await page.getByText('Indica una fecha de inicio.').waitFor();
  await page.getByLabel('Fecha de inicio').fill('2027-01-04');
  await page.getByLabel('Tamaño estimado del equipo').fill('6');
  await page.getByLabel('Número estimado de sprints').fill('3');
  const preview = async () => {
    const response = page.waitForResponse(value => value.url().endsWith('/methodology/preview') && value.request().method() === 'POST');
    await page.getByRole('button', { name: 'Generar vista previa' }).click();
    assert.equal((await response).status(), 201);
    await page.getByRole('heading', { name: 'Vista previa metodológica' }).waitFor();
    return (await (await response).json()).data;
  };
  const first = await preview();
  await page.getByRole('button', { name: 'Editar parámetros' }).click();
  await page.getByLabel('Semanas por sprint').fill('3');
  assert.equal(await page.getByRole('button', { name: 'Aplicar metodología' }).count(), 0);
  const second = await preview();
  assert.notEqual(first.metadata.deterministicHash, second.metadata.deterministicHash);
  assert.equal((await (await context.request.get(base + '/methodology')).json()).data, null);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await page.getByText('Borrador guardado en el servidor.').waitFor();
  await page.reload();
  await page.getByRole('heading', { name: 'Vista previa metodológica' }).waitFor();
  assert.equal(await page.getByLabel('Semanas por sprint').inputValue(), '3');
  const proposal = page.getByRole('region', { name: 'Vista previa metodológica' });
  await proposal.evaluate(element => element.scrollIntoView({ block: 'start' }));
  await capture(page, '01-vista-previa.png', projectCode);
  await page.getByRole('button', { name: 'Entregables y RACI' }).click();
  await proposal.getByRole('heading', { name: 'Matriz RACI propuesta' }).waitFor();
  await proposal.evaluate(element => element.scrollIntoView({ block: 'start' }));
  await capture(page, '02-matriz-raci.png', projectCode);
  await page.getByRole('button', { name: 'ECS y gobernanza' }).click();
  await proposal.getByRole('heading', { name: 'ECS candidatos' }).waitFor();
  await proposal.evaluate(element => element.scrollIntoView({ block: 'start' }));
  await capture(page, '03-ecs-propuestos.png', projectCode);

  stage = 'confirmación explícita y recuperación';
  await page.getByRole('button', { name: 'Aplicar metodología' }).click();
  await page.getByRole('dialog', { name: 'Confirmar metodología' }).waitFor();
  assert.equal((await (await context.request.get(base + '/methodology')).json()).data, null);
  await capture(page, '04-confirmacion.png', projectCode);
  const confirmation = page.waitForResponse(value => value.url().endsWith('/setup/step-3') && value.request().method() === 'PUT');
  await page.getByRole('button', { name: 'Confirmar versión' }).click();
  const response = await confirmation;
  assert.equal(response.status(), 200);
  assert.equal(response.request().postDataJSON().confirmation.previewHash, second.metadata.deterministicHash);
  await page.getByText('Versión 1 guardada').waitFor();
  await page.reload();
  await page.getByRole('heading', { name: 'Metodología confirmada' }).waitFor();
  await page.getByText('Versión 1 guardada').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Confirmar versión' }).count(), 0);
  const { data } = await (await context.request.get(base + '/setup')).json();
  assert.equal(data.project.status, 'BORRADOR');
  assert.equal(data.setup.wizard_step, 3);
  assert.equal(data.setup.methodology_completed, false);
  assert.equal(data.setup.validation_completed, false);
  await capture(page, '05-snapshot-recuperado.png', projectCode);
  await page.getByRole('link', { name: 'Volver a la ficha' }).click();
  await page.getByRole('button', { name: 'Ver metodología' }).click();
  await page.getByRole('dialog').getByText('Versión 1 guardada').waitFor();
  console.log('Chromium: parámetros, recarga de vista previa, confirmación, snapshot y consulta desde la ficha comprobados.');
}

async function checkSchedules(page, context, frontend, projectCodes) {
  const writes = [];
  page.on('request', request => {
    if (request.url().includes('/api/v1/projects/') && !['GET', 'HEAD'].includes(request.method())) writes.push(request.method());
  });
  for (const code of projectCodes) {
    stage = 'cronograma de ' + code;
    const base = frontend + '/api/v1/projects/' + code;
    const { data: { snapshot } } = await (await context.request.get(base + '/methodology')).json();
    await page.goto(frontend + '/projects/' + code + '/setup');
    const schedule = page.getByRole('region', { name: 'Cronograma metodológico' });
    const timeline = schedule.getByRole('region', { name: 'Diagrama de Gantt' });
    await timeline.waitFor();
    await page.getByText('Versión 1 guardada').waitFor();
    const first = snapshot.phasesSnapshot[0];
    const firstPhase = timeline.getByRole('button', { name: new RegExp('^' + escapeRegExp(first.phaseName)) });
    assert.equal(await firstPhase.getAttribute('aria-expanded'), 'true');
    await firstPhase.click();
    assert.equal(await firstPhase.getAttribute('aria-expanded'), 'false');
    await schedule.getByRole('button', { name: 'Expandir fases' }).click();
    assert.equal(await firstPhase.getAttribute('aria-expanded'), 'true');
    const next = schedule.getByRole('button', { name: 'Semana siguiente' });
    const initial = await schedule.getByRole('status').textContent();
    await next.click();
    assert.notEqual(await schedule.getByRole('status').textContent(), initial);
    await schedule.getByRole('button', { name: 'Semana anterior' }).click();
    assert.equal(await schedule.getByRole('status').textContent(), initial);
    if (code.endsWith('-SCRUM')) {
      await schedule.getByText('5 sprints').waitFor();
      await schedule.getByText('Preparación 1 · Desarrollo 3 · Cierre 1', { exact: false }).waitFor();
      await schedule.getByRole('button', { name: 'Contraer fases' }).click();
      await firstPhase.click();
      await schedule.evaluate(element => element.scrollIntoView({ block: 'center' }));
      await capture(page, '01-asistente-semanas.png', code);
    }
    await schedule.getByRole('button', { name: 'Meses' }).click();
    await timeline.getByText('enero de 2027', { exact: true }).waitFor();
    assert.ok(await timeline.locator('svg path[stroke-dasharray]').count() > 0);
    if (!code.endsWith('-SCRUM')) {
      await schedule.getByRole('button', { name: 'Mes siguiente' }).click();
      assert.equal(await timeline.getByText('enero de 2027', { exact: true }).count(), 0);
    }
    await schedule.getByRole('button', { name: 'Tabular' }).click();
    const table = schedule.getByRole('table');
    for (const phase of snapshot.phasesSnapshot) {
      await table.getByRole('rowheader').getByText(phase.phaseName, { exact: true }).waitFor();
    }
    const firstWork = first.deliverables[0];
    await table.getByRole('rowheader').getByText('Preparar ' + firstWork.deliverableName, { exact: true }).waitFor();
    await table.getByRole('rowheader').getByText(firstWork.deliverableName, { exact: true }).waitFor();
    const dependent = snapshot.phasesSnapshot[1];
    const dependentRow = table.getByRole('row').filter({ has: page.getByRole('rowheader').getByText(dependent.phaseName, { exact: true }) });
    await dependentRow.getByRole('cell', { name: first.phaseName, exact: true }).waitFor();
    if (first.milestones.length) await table.getByRole('rowheader').getByText(first.milestones[0].milestoneName, { exact: true }).waitFor();
    if (code.endsWith('-DEVSECOPS')) {
      await schedule.getByRole('button', { name: 'Contraer fases' }).click();
      await table.getByRole('button', { name: new RegExp('^' + escapeRegExp(first.phaseName)) }).click();
      await schedule.evaluate(element => element.scrollIntoView({ block: 'center' }));
      await capture(page, '02-asistente-tabular.png', code);
    }
    await page.getByRole('link', { name: 'Volver a la ficha' }).click();
    await page.getByRole('button', { name: 'Ver cronograma' }).click();
    const dialog = page.getByRole('dialog', { name: 'Cronograma del proyecto' });
    await dialog.getByRole('region', { name: 'Diagrama de Gantt' }).waitFor();
    await dialog.getByText('Versión 1 guardada').waitFor();
    if (code.endsWith('-SCRUMBAN')) {
      await dialog.getByRole('button', { name: 'Meses' }).click();
      const flow = snapshot.phasesSnapshot[1];
      await dialog.getByRole('button', { name: new RegExp('^' + escapeRegExp(first.phaseName)) }).click();
      await dialog.getByRole('button', { name: new RegExp('^' + escapeRegExp(flow.phaseName)) }).click();
      const cycle = snapshot.cyclesSnapshot.find(item => item.associatedPhaseCode === flow.phaseCode);
      await dialog.getByText(cycle.name, { exact: true }).waitFor();
      await capture(page, '03-ficha-meses.png', code);
    }
    await dialog.getByRole('button', { name: 'Cerrar ventana' }).click();
    await dialog.waitFor({ state: 'hidden' });
  }
  assert.deepEqual(writes, []);
  console.log('Chromium: cinco cronogramas, escalas, expansión, tabla, ficha y ausencia de escrituras comprobados.');
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

try {
  await run();
} catch (error) {
  console.error('Falló la verificación visual en ' + stage + ' (' + error.name + ').');
  if (stage !== 'inicio de sesión') console.error(error.message.split('\n').slice(0, 4).join('\n'));
  process.exitCode = 1;
} finally {
  await browser?.close();
  await vite?.close();
}
