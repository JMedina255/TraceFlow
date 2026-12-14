import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../prototype/node_modules/playwright/index.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
let evidence;
let browser;
let vite;
let currentPage;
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

async function logIn(page, frontend, email, password) {
  await page.goto(frontend + '/login');
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Iniciar Sesión' }).click();
  await page.waitForURL(url => url.pathname !== '/login');
  await page.getByRole('main').waitFor();
}

async function run() {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const { origin, projectCodes, email, password, readerEmail, collaboratorsCheck, capabilitiesCheck } = JSON.parse(input);
  const focusedGitHubCheck = collaboratorsCheck || capabilitiesCheck;
  const [projectCode, secondaryCode] = projectCodes;
  const teamDirectory = projectCode === 'PRJ-B41-DIRECTORIO';
  const teamRoles = projectCode === 'PRJ-B42-EQUIPO';
  const teamConfirm = projectCode === 'PRJ-B43-EQUIPO';
  const deliverablesDir = projectCode === 'PRJ-B51-DEVSECOPS';
  const deliverablesEditor = projectCode === 'PRJ-B52-DEVSECOPS';
  const deliverablesConfirm = projectCode === 'PRJ-B53-DEVSECOPS';
  const githubDiagnostics = projectCode === 'PRJ-C1-GITHUB';
  const githubDirectory = projectCode === 'PRJ-C21-DIR';
  const githubConfig = projectCode === 'PRJ-C22-DEVSECOPS';
  const githubPersist = projectCode === 'PRJ-C23-DEVSECOPS' || projectCode === 'PRJ-C23R-DEVSECOPS';
  const planning = projectCode === 'PRJ-B33-INTERFAZ';
  const editing = projectCode === 'PRJ-B32-EDITOR';
  const schedule = !focusedGitHubCheck && !teamDirectory && !teamRoles && !teamConfirm && !deliverablesDir && !deliverablesEditor && !deliverablesConfirm && !githubDiagnostics && !githubDirectory && !githubConfig && !githubPersist && !planning && !editing && projectCode !== 'PRJ-B23-INTERFAZ';
  const target = new URL(origin);
  assert.ok(target.protocol === 'http:' && target.hostname === '127.0.0.1' && target.port && target.origin === origin);
  assert.ok(schedule
    ? projectCodes.length === 5 && projectCodes.every(code => /^PRJ-B31-(CASCADA|SCRUM|SCRUMBAN|DEVSECOPS|SDD)$/.test(code))
    : (teamRoles || teamConfirm || deliverablesDir || deliverablesEditor || deliverablesConfirm || githubConfig || githubPersist) ? projectCodes.length === 2 : projectCodes.length === 1);
  evidence = path.join(root, 'docs/evidence/mvp-h02',
    teamDirectory ? 'h02-b4.1' : teamRoles ? 'h02-b4.2' : teamConfirm ? 'h02-b4.3' : deliverablesDir ? 'h02-b5.1' : deliverablesEditor ? 'h02-b5.2' : deliverablesConfirm ? 'h02-b5.3' : githubDiagnostics ? 'h02-c1' : githubDirectory ? 'h02-c2.1' : githubConfig ? 'h02-c2.2' : githubPersist ? 'h02-c2.3' : planning ? 'h02-b3.3' : editing ? 'h02-b3.2' : schedule ? 'h02-b3.1' : 'h02-b2.3');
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
  currentPage = page;
  page.setDefaultTimeout(12000);
  if (!focusedGitHubCheck) fs.mkdirSync(evidence, { recursive: true });

  stage = 'inicio de sesión';
  await logIn(page, frontend, email, password);
  if (collaboratorsCheck) {
    await checkGitHubCollaborators(page, frontend, projectCode, collaboratorsCheck);
    return;
  }
  if (capabilitiesCheck) {
    await checkGitHubCapabilities(page, frontend, projectCode, capabilitiesCheck.fullName);
    return;
  }
  if (teamDirectory) {
    await checkTeamDirectory(page, context, frontend, projectCode);
    return;
  }
  if (teamRoles) {
    await checkTeamRoleConfig(page, frontend, projectCode, secondaryCode);
    return;
  }
  if (teamConfirm) {
    await checkTeamPersistence(page, frontend, projectCode, secondaryCode);
    return;
  }
  if (deliverablesDir) {
    await checkDeliverablesDirectory(page, frontend, projectCode, secondaryCode);
    return;
  }
  if (deliverablesEditor) {
    await checkDeliverablesEditor(page, frontend, projectCode, secondaryCode);
    return;
  }
  if (deliverablesConfirm) {
    await checkDeliverablesPersistence(page, frontend, projectCode, secondaryCode);
    return;
  }
  if (githubDiagnostics) {
    await checkGitHubDiagnostics(page, frontend, projectCode);
    return;
  }
  if (githubDirectory) {
    await checkGitHubDirectory(page, frontend, projectCode);
    return;
  }
  if (githubConfig) {
    await checkGitHubConfig(page, frontend, projectCode, secondaryCode);
    return;
  }
  if (githubPersist) {
    await checkGitHubPersistence(page, frontend, projectCode, secondaryCode);
    return;
  }
  if (planning) {
    await checkPlanning(page, context, frontend, projectCode);
    return;
  }
  if (editing) {
    await checkEditor(page, context, frontend, projectCode, readerEmail, password);
    return;
  }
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

async function answerPrompt(page, action, accept, message) {
  await Promise.all([
    page.waitForEvent('dialog').then(async dialog => {
      const actual = dialog.type() === 'beforeunload' ? dialog.type() : dialog.message();
      await (accept ? dialog.accept() : dialog.dismiss());
      assert.match(actual, message);
    }),
    action(),
  ]);
}

async function dragDays(page, bar, days, windowDays) {
  const target = await bar.boundingBox();
  const width = await bar.evaluate(element => element.parentElement.parentElement.getBoundingClientRect().width);
  assert.ok(target && width);
  const x = target.x + target.width / 4;
  const y = target.y + target.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + Math.round(width / windowDays * days), y, { steps: 6 });
  await page.mouse.up();
}

async function checkEditor(page, context, frontend, code, readerEmail, password) {
  stage = 'editor: apertura del asistente';
  const route = frontend + '/projects/' + code;
  const endpoint = frontend + '/api/v1/projects/' + code;
  assert.equal((await context.request.get(endpoint + '/setup')).status(), 200);
  const { data: { snapshot } } = await (await context.request.get(endpoint + '/methodology')).json();
  const writes = [];
  page.on('request', request => {
    if (/\/api\/v1\/projects(?:\/|\?|$)/.test(request.url()) && !['GET', 'HEAD'].includes(request.method())) writes.push(request.method());
  });
  await page.goto(route + '/setup');
  const schedule = page.getByRole('region', { name: 'Cronograma metodológico' });
  const editorButton = schedule.getByRole('button', { name: 'Editar cronograma', exact: true });
  const action = name => schedule.getByRole('button', { name, exact: true });
  const modal = page.getByRole('dialog', { name: /^(Nueva actividad|Nueva subtarea|Editar actividad propuesta)$/ });
  const activity = 'Preparar entorno sintético';
  const subtask = 'Verificar configuración inicial';
  const successor = 'Integrar flujo de prueba';
  const display = new Intl.DateTimeFormat('es-PE', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
  const row = name => schedule.getByRole('row').filter({ has: page.getByRole('rowheader').getByText(name, { exact: true }) });
  const date = async (name, offset, column = 0) => {
    const expected = display.format(new Date(Date.UTC(2027, 0, offset)));
    await row(name).getByRole('cell', { name: expected, exact: true }).nth(column).waitFor();
  };
  async function submit(name, start, duration) {
    await modal.getByLabel('Nombre').fill(name);
    await modal.getByLabel('Inicio previsto').fill(start);
    await modal.getByLabel('Duración en días').fill(String(duration));
    await modal.getByRole('button', { name: 'Aplicar a la copia' }).click();
    await modal.waitFor({ state: 'hidden' });
  }
  await editorButton.click();
  stage = 'editor: alta, subtareas y dependencias';
  await action('Tabular').click();
  await action('Nueva actividad').click();
  await submit(activity, '2027-01-07', 4);
  await action('Añadir subtarea a ' + activity).click();
  await submit(subtask, '2027-01-08', 2);
  await row(subtask).getByText('Subtarea', { exact: false }).waitFor();
  await action('Nueva actividad').click();
  await submit(successor, '2027-01-04', 2);
  await action('Temporal').click();
  const bar = name => action('Editar en Gantt ' + name);
  await bar(successor).click();
  await modal.getByLabel('Añadir dependencia').selectOption({ label: activity });
  await modal.getByRole('button', { name: 'Aplicar a la copia' }).click();
  await modal.waitFor({ state: 'hidden' });
  await action('Tabular').click();
  await date(successor, 11);
  await row(successor).getByRole('cell', { name: activity, exact: true }).waitFor();
  await action('Editar ' + activity).click();
  await modal.getByLabel('Fin previsto').fill('2027-01-11');
  assert.equal(await modal.getByLabel('Duración en días').inputValue(), '5');
  await modal.getByRole('button', { name: 'Aplicar a la copia' }).click();
  await modal.waitFor({ state: 'hidden' });
  await date(successor, 12);
  await action('Deshacer').click();
  await date(successor, 11);

  stage = 'editor: arrastre, duración y sincronización';
  await action('Temporal').click();
  await dragDays(page, bar(activity), 3, 28);
  await action('Tabular').click();
  await date(activity, 10);
  await date(subtask, 10);
  await date(successor, 14);
  await action('Temporal').click();
  await action('Meses').click();
  await dragDays(page, action('Cambiar duración de ' + activity), 2, 90);
  await action('Tabular').click();
  await date(activity, 15);
  await date(successor, 16);
  await row(activity).getByRole('cell', { name: '6', exact: true }).waitFor();
  const originalGate = snapshot.milestonesSnapshot.find(item => item.isFormalGate);
  await row(originalGate.milestoneName).waitFor();
  assert.equal(await row(originalGate.milestoneName).getByRole('button').count(), 0);
  const concurrent = snapshot.phasesSnapshot.find(item => item.isConcurrent);
  await row(concurrent.phaseName).getByText('Fase concurrente', { exact: false }).waitFor();
  await schedule.evaluate(element => element.scrollIntoView({ block: 'start' }));
  await capture(page, '01-edicion-tabular.png', code);
  await action('Temporal').click();
  await schedule.evaluate(element => element.scrollIntoView({ block: 'start' }));
  await capture(page, '02-gantt-interactivo.png', code);

  stage = 'editor: ciclos, restricciones y salida protegida';
  await bar(activity).click();
  await modal.getByLabel('Añadir dependencia').selectOption({ label: successor });
  await modal.getByRole('button', { name: 'Aplicar a la copia' }).click();
  await modal.getByRole('alert').getByText('La dependencia genera un ciclo', { exact: false }).waitFor();
  await capture(page, '03-validacion-dependencias.png', code);
  await modal.getByRole('button', { name: 'Quitar dependencia ' + successor }).click();
  await modal.getByLabel('Duración en días').fill('90');
  await modal.getByRole('button', { name: 'Aplicar a la copia' }).click();
  await modal.getByRole('alert').getByText('excede las fechas', { exact: false }).waitFor();
  await answerPrompt(page, () => modal.getByRole('button', { name: 'Cancelar' }).click(), true, /perder los cambios/);
  await action('Tabular').click();
  await date(successor, 16);
  await answerPrompt(page, () => action('Eliminar ' + activity).click(), true, /sus subtareas/);
  await row(activity).waitFor({ state: 'hidden' });
  await row(subtask).waitFor({ state: 'hidden' });
  await date(successor, 4);
  await action('Deshacer').click();
  await row(subtask).waitFor();
  await date(successor, 16);
  await answerPrompt(page, () => action('Restaurar propuesta original').click(), true, /Restaurar la propuesta/);
  await row(activity).waitFor({ state: 'hidden' });
  await action('Deshacer').click();
  await row(subtask).waitFor();
  await answerPrompt(page, () => action('Descartar cambios').click(), false, /descartar los cambios/);
  await row(activity).waitFor();
  await answerPrompt(page, () => page.evaluate(() => { setTimeout(() => location.reload(), 0); }), false, /^beforeunload$/);
  const back = page.getByRole('link', { name: 'Volver a la ficha' });
  await answerPrompt(page, () => back.click(), false, /copia temporal/);
  await row(activity).waitFor();
  await answerPrompt(page, () => back.click(), true, /copia temporal/);
  const open = page.getByRole('button', { name: 'Ver cronograma' });
  await open.click();
  const detail = page.getByRole('dialog', { name: 'Cronograma del proyecto' });
  assert.equal(await detail.getByText(activity, { exact: true }).count(), 0);
  await detail.getByRole('button', { name: 'Editar cronograma' }).click();
  await detail.getByRole('button', { name: 'Nueva actividad' }).click();
  await submit('Ensayo desde la ficha', '2027-01-05', 2);
  const close = detail.getByRole('button', { name: 'Cerrar ventana' });
  await answerPrompt(page, () => close.click(), false, /copia temporal/);
  await detail.getByText('Ensayo desde la ficha', { exact: true }).waitFor();
  await answerPrompt(page, () => close.click(), true, /copia temporal/);
  await detail.waitFor({ state: 'hidden' });
  await open.click();
  await detail.getByRole('button', { name: 'Editar cronograma' }).click();
  await detail.getByRole('button', { name: 'Nueva actividad' }).click();
  await submit('Prueba de descarte', '2027-01-05', 2);
  await answerPrompt(page, () => detail.getByRole('button', { name: 'Descartar cambios' }).click(), true, /descartar los cambios/);
  await detail.getByRole('button', { name: 'Editar cronograma' }).waitFor();
  assert.equal(await detail.getByText('Prueba de descarte', { exact: true }).count(), 0);
  assert.deepEqual(writes, []);
  assert.deepEqual((await (await context.request.get(endpoint + '/methodology')).json()).data.snapshot, snapshot);

  stage = 'editor: permiso de lectura';
  const reader = await browser.newContext();
  const readerPage = await reader.newPage();
  try {
    await logIn(readerPage, frontend, readerEmail, password);
    await readerPage.goto(route);
    await readerPage.getByRole('button', { name: 'Ver cronograma' }).click();
    const readOnly = readerPage.getByRole('dialog', { name: 'Cronograma del proyecto' });
    await readOnly.getByText('Versión 1 guardada').waitFor();
    assert.equal(await readOnly.getByRole('button', { name: 'Editar cronograma' }).count(), 0);
  } finally {
    await reader.close();
  }
  console.log('Chromium: altas, subtareas, dos escalas, arrastre, recálculo, ciclos, historial, salida y permisos comprobados.');
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function checkPlanning(page, context, frontend, code) {
  const route = frontend + '/projects/' + code;
  const api = frontend + '/api/v1/projects/' + code;
  const readSetup = async () => (await (await context.request.get(api + '/setup')).json()).data;
  const before = await readSetup();
  assert.equal(before.setup.methodology_completed, false);
  assert.equal(before.planning.draft, null);
  stage = 'planificación: guardado y recuperación';
  await page.goto(route + '/setup');
  const schedule = page.getByRole('region', { name: 'Cronograma metodológico' });
  const button = name => schedule.getByRole('button', { name, exact: true });
  await button('Editar cronograma').click();
  await button('Tabular').click();
  await button('Nueva actividad').click();
  const newActivity = page.getByRole('dialog', { name: 'Nueva actividad' });
  const activity = 'Verificar calidad del entorno sintético';
  await newActivity.getByLabel('Nombre').fill(activity);
  await newActivity.getByLabel('Inicio previsto').fill('2027-01-08');
  await newActivity.getByLabel('Duración en días').fill('4');
  await newActivity.getByRole('button', { name: 'Aplicar a la copia' }).click();
  await newActivity.waitFor({ state: 'hidden' });
  await schedule.getByText('Cambios pendientes de guardar.').waitFor();
  assert.equal((await readSetup()).planning.draft, null);
  await schedule.evaluate(element => element.scrollIntoView({ block: 'center' }));
  await capture(page, '01-cambios-pendientes.png', code);
  await button('Guardar borrador').click();
  await schedule.getByText('Borrador guardado', { exact: true }).waitFor();
  const saved = await readSetup();
  assert.equal(saved.setup.wizard_step, 3);
  assert.equal(saved.setup.methodology_completed, false);
  assert.ok(saved.planning.draft.activities.some(item => item.name === activity && item.duration === 4));
  await page.reload();
  await button('Reanudar borrador').click();
  await button('Tabular').click();
  await schedule.getByRole('rowheader').getByText(activity, { exact: true }).waitFor();
  await schedule.evaluate(element => element.scrollIntoView({ block: 'center' }));
  await capture(page, '02-borrador-recuperado.png', code);

  stage = 'planificación: confirmación y avance';
  await button('Confirmar planificación').click();
  const confirmation = page.getByRole('dialog', { name: 'Confirmar planificación' });
  await confirmation.waitFor();
  assert.equal((await readSetup()).planning.confirmed, null);
  await confirmation.getByRole('button', { name: 'Cancelar' }).click();
  await button('Confirmar planificación').click();
  await confirmation.getByRole('button', { name: 'Confirmar versión' }).click();
  const badge = 'Planificación confirmada · Versión 1';
  await schedule.getByText(badge, { exact: true }).waitFor();
  const approved = await readSetup();
  assert.equal(approved.planning.confirmed.id, saved.planning.draft.id);
  assert.deepEqual(approved.planning.confirmed.activities, saved.planning.draft.activities);
  assert.equal(approved.project.status, 'BORRADOR');
  assert.equal(approved.setup.wizard_step, 4);
  assert.equal(approved.setup.validation_completed, false);
  await page.reload();
  await schedule.getByText(badge, { exact: true }).waitFor();
  await page.getByRole('list', { name: 'Progreso del asistente' }).locator('[aria-current="step"]').getByText('Aprobación final').waitFor();
  await page.locator('main header').evaluate(element => element.scrollIntoView({ block: 'start' }));
  await capture(page, '03-planificacion-confirmada.png', code);
  await page.getByRole('link', { name: 'Volver a la ficha' }).click();
  await page.getByText(badge, { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Ver cronograma' }).click();
  const detail = page.getByRole('dialog', { name: 'Cronograma del proyecto' });
  await detail.getByText(badge, { exact: true }).waitFor();
  await detail.getByRole('button', { name: 'Tabular', exact: true }).click();
  await detail.getByRole('rowheader').getByText(activity, { exact: true }).waitFor();

  console.log('Chromium: borrador recuperado, confirmación explícita, avance y consulta desde la ficha comprobados.');
}

async function checkTeamDirectory(page, context, frontend, code) {
  const root = frontend + '/projects/' + code;
  const endpoint = frontend + '/api/v1/projects/' + code + '/team-directory';
  const response = await context.request.get(endpoint);
  assert.equal(response.status(), 200);
  const { data } = await response.json();
  const writes = [];
  page.on('request', request => {
    if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.method());
  });
  stage = 'directorio: carga, reintento y selección';
  let allowFailure;
  const failAfterCheck = new Promise(resolve => { allowFailure = resolve; });
  const showError = async route => {
    await failAfterCheck;
    await route.fulfill({ status: 500, json: { message: 'Error sintético' } });
  };
  await page.route(endpoint, showError);
  await page.goto(root + '/setup?paso=2');
  await page.getByRole('status').getByText('Cargando directorio de integrantes…').waitFor();
  allowFailure();
  await page.getByRole('alert').getByText('No se pudo cargar el directorio de integrantes.').waitFor();
  await page.unroute(endpoint, showError);
  await page.getByRole('button', { name: 'Reintentar' }).click();
  const directory = page.getByRole('region', { name: 'Directorio de integrantes' });
  const shortlist = directory.getByRole('region', { name: 'Selección temporal' });
  const search = directory.getByRole('searchbox', { name: 'Buscar' });
  const ines = directory.getByRole('checkbox', { name: 'Seleccionar Inés Torres' });
  const mateo = directory.getByRole('checkbox', { name: 'Seleccionar Mateo Núñez' });
  await search.fill('ines');
  await ines.check();
  assert.equal(await mateo.count(), 0);
  await search.fill('');
  await directory.getByLabel('Perfil', { exact: true }).selectOption('PU-07');
  await mateo.check();
  assert.equal(await ines.count(), 0);
  await directory.getByLabel('Perfil', { exact: true }).selectOption('');
  await shortlist.getByText('Inés Torres').waitFor();
  await shortlist.getByText('Mateo Núñez').waitFor();
  await shortlist.getByRole('button', { name: 'Retirar Mateo Núñez de la selección' }).click();
  assert.equal(await mateo.isChecked(), false);
  await search.fill('área técnica');
  await mateo.check();
  await directory.getByText('Ingeniero de Software Seguro', { exact: false }).first().waitFor();
  await capture(page, '01-candidatos-paso-2.png', code);
  await search.fill('');
  await directory.getByRole('button', { name: /^Invitaciones pendientes/ }).click();
  await directory.getByText('plataforma@example.invalid', { exact: true }).waitFor();
  assert.equal(await directory.getByRole('checkbox').count(), 0);
  await capture(page, '02-invitaciones-pendientes.png', code);
  await page.getByRole('link', { name: 'Continuar a metodología' }).click();
  await page.getByRole('heading', { name: 'Metodología confirmada' }).waitFor();
  await page.getByRole('link', { name: /Paso 2 · Equipo y roles/ }).click();
  await ines.waitFor();
  assert.equal(await ines.isChecked(), false);

  stage = 'directorio: ficha, vacío y acceso denegado';
  await page.getByRole('link', { name: 'Volver a la ficha' }).click();
  await page.getByRole('button', { name: 'Ver directorio de integrantes' }).click();
  const dialog = page.getByRole('dialog', { name: 'Equipo del proyecto' });
  await dialog.getByRole('button', { name: /^Integrantes actuales/ }).click();
  await dialog.getByText('Sofía Rojas', { exact: false }).waitFor();
  await dialog.getByText('Arquitectura de seguridad', { exact: false }).last().waitFor();
  assert.equal(await dialog.getByRole('checkbox').count(), 0);
  await capture(page, '03-integrantes-ficha.png', code);
  await dialog.getByRole('button', { name: 'Cerrar ventana' }).click();
  await dialog.waitFor({ state: 'hidden' });
  const byId = '**/projects/' + data.project.id + '/team-directory';
  const deny = route => route.fulfill({ status: 403, json: { message: 'Acceso denegado' } });
  await page.route(byId, deny);
  await page.getByRole('button', { name: 'Ver directorio de integrantes' }).click();
  await dialog.getByRole('alert').filter({ hasText: 'Acceso denegado al directorio del proyecto.' }).waitFor();
  await dialog.getByRole('button', { name: 'Cerrar ventana' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.unroute(byId, deny);
  await page.route(byId, route => route.fulfill({ status: 200, json: {
    data: { ...data, candidates: [], members: [], invitations: [] },
  } }));
  await page.getByRole('button', { name: 'Ver directorio de integrantes' }).click();
  await dialog.getByText('No hay candidatos elegibles en esta organización.').waitFor();
  assert.deepEqual(writes, []);
  console.log('Chromium: Paso 2, ficha, búsqueda, filtros, selección y estados comprobados sin escrituras.');
}

async function checkTeamRoleConfig(page, frontend, code, noMetCode) {
  const writes = [];
  page.on('request', request => {
    if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.method());
  });

  stage = 'roles: selección y preservación al navegar tabs';
  await page.goto(frontend + '/projects/' + code + '/setup?paso=2');
  const directory = page.getByRole('region', { name: 'Directorio de integrantes' });
  await directory.getByRole('checkbox', { name: 'Seleccionar Inés Torres' }).check();
  await directory.getByRole('checkbox', { name: 'Seleccionar Mateo Núñez' }).check();
  await directory.getByRole('button', { name: /^Roles y RACI/ }).click();

  const list = directory.getByRole('region', { name: 'Validación y cobertura del equipo' });
  const inesCard = directory.getByRole('listitem').filter({ hasText: 'Inés Torres' }).filter({ hasText: 'USR-B42-01' });
  const mateoCard = directory.getByRole('listitem').filter({ hasText: 'Mateo Núñez' }).filter({ hasText: 'USR-B42-02' });
  const sofiaCard = directory.getByRole('listitem').filter({ hasText: 'Sofía Rojas' }).filter({ hasText: 'USR-B42-03' });
  await inesCard.getByLabel('Rol propuesto en el proyecto (Inés Torres)').selectOption('PU-06');
  await mateoCard.getByLabel('Rol propuesto en el proyecto (Mateo Núñez)').selectOption('PU-07');
  await sofiaCard.getByRole('button', { name: 'Aplicar sugerencia MIMCP' }).click();
  await inesCard.getByRole('button', { name: 'Aplicar sugerencia MIMCP' }).click();
  await mateoCard.getByRole('button', { name: 'Aplicar sugerencia MIMCP' }).click();

  await directory.getByRole('button', { name: /^Candidatos/ }).click();
  assert.equal(await directory.getByRole('checkbox', { name: 'Seleccionar Inés Torres' }).isChecked(), true);
  await directory.getByRole('button', { name: /^Roles y RACI/ }).click();
  assert.equal(await inesCard.getByLabel('Rol propuesto en el proyecto (Inés Torres)').inputValue(), 'PU-06');

  stage = 'roles: sugerencias, RACI y captura limpia';
  await list.locator('summary').click();
  await list.getByRole('table').waitFor();
  await capture(page, '01-roles-sugerencias-raci.png', code);

  stage = 'roles: validación SoD, perfil no elegible, duplicidades y pendientes';
  await inesCard.getByLabel('Rol adicional propuesto (Inés Torres)').selectOption('PU-07');
  await inesCard.getByRole('button', { name: 'Añadir rol' }).click();
  await inesCard.getByLabel('Security Champion', { exact: false }).check();
  const alerts = list.getByRole('alert', { name: 'Errores e incompatibilidades' });
  await alerts.getByText(/no posee el perfil efectivo PU-07/i).waitFor();
  await alerts.getByText(/incompatibilidad SoD entre Desarrollo \(PU-06\) y Calidad QA \(PU-07\)/i).waitFor();
  await alerts.getByText(/Duplicidad en responsabilidad única «Security Champion/i).waitFor();
  await list.evaluate(element => element.scrollIntoView({ block: 'start' }));
  await capture(page, '02-validacion-sod-pendientes.png', code);

  stage = 'roles: aviso antes de descartar cambios';
  await answerPrompt(page, () => page.getByRole('link', { name: 'Continuar a metodología' }).click(), false, /cambios temporales/);
  assert.equal(new URL(page.url()).pathname, '/projects/' + code + '/setup');
  await answerPrompt(page, () => directory.getByRole('button', { name: 'Descartar cambios' }).click(), true, /Descartar los cambios temporales/);
  await alerts.waitFor({ state: 'hidden' });

  stage = 'roles: equipo sin metodología confirmada';
  await page.goto(frontend + '/projects/' + noMetCode + '/setup?paso=2');
  await directory.getByRole('checkbox', { name: 'Seleccionar Inés Torres' }).check();
  await directory.getByRole('button', { name: /^Roles y RACI/ }).click();
  await directory.getByText('Sin metodología confirmada', { exact: true }).waitFor();
  const noMetInes = directory.getByRole('listitem').filter({ hasText: 'Inés Torres' }).filter({ hasText: 'USR-B42-01' });
  await noMetInes.getByLabel('Rol propuesto en el proyecto (Inés Torres)').selectOption('PU-06');
  await noMetInes.getByLabel('Responsabilidad propuesta sin metodología (Inés Torres)').fill('Implementación de módulos núcleo');
  await capture(page, '03-equipo-sin-metodologia.png', noMetCode);
  await answerPrompt(page, () => directory.getByRole('button', { name: 'Descartar cambios' }).click(), true, /Descartar los cambios temporales/);

  stage = 'roles: acceso desde la ficha sin escrituras';
  await page.goto(frontend + '/projects/' + code);
  await page.getByRole('button', { name: 'Ver directorio de integrantes' }).click();
  const modal = page.getByRole('dialog', { name: 'Equipo del proyecto' });
  await modal.getByRole('button', { name: /^Roles y RACI/ }).click();
  await modal.getByRole('region', { name: 'Validación y cobertura del equipo' }).waitFor();
  await modal.getByLabel('Función en el proyecto (Sofía Rojas)').fill('Arquitectura modificada');
  await answerPrompt(page, () => modal.getByRole('button', { name: 'Cerrar ventana' }).click(), false, /cambios temporales/);
  await modal.waitFor({ state: 'visible' });
  await answerPrompt(page, () => modal.getByRole('button', { name: 'Cerrar ventana' }).click(), true, /cambios temporales/);
  await modal.waitFor({ state: 'hidden' });
  assert.deepEqual(writes, []);
  console.log('Chromium: H02-B4.2 roles, RACI, SoD, duplicidades, sin metodología y avisos comprobados sin escrituras.');
}

async function checkTeamPersistence(page, frontend, code, noMetCode) {
  stage = 'equipo: borrador, invitaciones y recuperación tras recarga';
  await page.goto(frontend + '/projects/' + code + '/setup?paso=2');
  const directory = page.getByRole('region', { name: 'Directorio de integrantes' });
  await directory.getByRole('checkbox', { name: 'Seleccionar Inés Torres' }).check();
  await directory.getByRole('checkbox', { name: 'Seleccionar Mateo Núñez' }).check();
  await directory.getByRole('button', { name: /^Roles y RACI/ }).click();

  const pmCard = directory.getByRole('listitem').filter({ hasText: 'Jefe de Proyecto Autorizado' }).filter({ hasText: 'USR-006' });
  const sofiaCard = directory.getByRole('listitem').filter({ hasText: 'Sofía Rojas' }).filter({ hasText: 'USR-B43-03' });
  const inesCard = directory.getByRole('listitem').filter({ hasText: 'Inés Torres' }).filter({ hasText: 'USR-B43-01' });
  const mateoCard = directory.getByRole('listitem').filter({ hasText: 'Mateo Núñez' }).filter({ hasText: 'USR-B43-02' });

  await pmCard.getByRole('button', { name: 'Aplicar sugerencia MIMCP' }).click();
  await pmCard.getByLabel('Ingeniero de Plataforma y CI/CD', { exact: false }).check();
  await sofiaCard.getByRole('button', { name: 'Aplicar sugerencia MIMCP' }).click();
  await inesCard.getByLabel('Rol propuesto en el proyecto (Inés Torres)').selectOption('PU-06');
  await inesCard.getByRole('button', { name: 'Aplicar sugerencia MIMCP' }).click();
  await mateoCard.getByLabel('Rol propuesto en el proyecto (Mateo Núñez)').selectOption('PU-07');
  await mateoCard.getByRole('button', { name: 'Aplicar sugerencia MIMCP' }).click();

  const invPanel = directory.getByRole('region', { name: 'Invitaciones pendientes por registrar' });
  await invPanel.getByLabel('Correo institucional').fill('externo-qa@example.invalid');
  await invPanel.getByLabel('Perfil previsto').selectOption('PU-07');
  await invPanel.getByRole('button', { name: 'Añadir invitación' }).click();
  await invPanel.getByLabel('Canal').selectOption('GITHUB');
  await invPanel.getByLabel('Usuario de GitHub').fill('@dev-colaborador');
  await invPanel.getByLabel('Perfil previsto').selectOption('PU-06');
  await invPanel.getByRole('button', { name: 'Añadir invitación' }).click();

  await directory.getByRole('button', { name: 'Guardar borrador' }).click();
  await directory.getByText('Borrador del equipo guardado.', { exact: true }).waitFor();

  await page.reload();
  await directory.getByRole('button', { name: /^Roles y RACI/ }).click();
  await directory.getByText('Borrador guardado', { exact: true }).waitFor();
  await invPanel.getByText('externo-qa@example.invalid', { exact: false }).waitFor();
  await invPanel.getByText('dev-colaborador', { exact: false }).waitFor();
  await directory.getByText('Cobertura: Completa', { exact: true }).waitFor();
  await capture(page, '01-borrador-equipo-recuperado.png', code);

  stage = 'equipo: confirmación transaccional y avance de Paso 2';
  await directory.getByRole('button', { name: 'Confirmar equipo' }).click();
  const modal = page.getByRole('dialog', { name: 'Confirmar equipo' });
  await modal.getByRole('button', { name: 'Confirmar versión' }).click();
  await directory.getByText('Equipo confirmado · Versión 1', { exact: true }).waitFor();
  await directory.getByText('Incompatibilidades: 0', { exact: true }).waitFor();
  await page.getByRole('list', { name: 'Progreso del asistente' })
    .locator('li', { hasText: 'Equipo y roles' })
    .getByText('Completado', { exact: true })
    .waitFor();
  await capture(page, '02-equipo-confirmado-paso-2.png', code);

  stage = 'equipo: confirmación sin metodología (cobertura no evaluable)';
  await page.goto(frontend + '/projects/' + noMetCode + '/setup?paso=2');
  await directory.getByRole('checkbox', { name: 'Seleccionar Inés Torres' }).check();
  await directory.getByRole('button', { name: /^Roles y RACI/ }).click();
  await directory.getByText('Cobertura: No evaluable (sin metodología)', { exact: true }).waitFor();
  const noMetInes = directory.getByRole('listitem').filter({ hasText: 'Inés Torres' }).filter({ hasText: 'USR-B43-01' });
  await noMetInes.getByLabel('Rol propuesto en el proyecto (Inés Torres)').selectOption('PU-06');
  await directory.getByRole('button', { name: 'Guardar borrador' }).click();
  await directory.getByText('Borrador del equipo guardado.', { exact: true }).waitFor();
  await directory.getByRole('button', { name: 'Confirmar equipo' }).click();
  await page.getByRole('dialog', { name: 'Confirmar equipo' }).getByRole('button', { name: 'Confirmar versión' }).click();
  await directory.getByText('Equipo confirmado · Versión 1', { exact: true }).waitFor();

  stage = 'equipo: verificación en ficha tras confirmación';
  await page.goto(frontend + '/projects/' + code);
  await page.getByText('3 integrantes con roles activos', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Ver directorio de integrantes' }).click();
  const detailDialog = page.getByRole('dialog', { name: 'Equipo del proyecto' });
  await detailDialog.getByRole('button', { name: /^Invitaciones pendientes/ }).click();
  await detailDialog.getByText('externo-qa@example.invalid', { exact: true }).waitFor();
  await detailDialog.getByRole('button', { name: /^Roles y RACI/ }).click();
  await detailDialog.getByText('Equipo confirmado · Versión 1', { exact: true }).waitFor();
  await capture(page, '03-equipo-confirmado-ficha.png', code);
  console.log('Chromium: H02-B4.3 borrador, recuperación, confirmación, invitaciones y ficha verificados.');
}

async function checkDeliverablesDirectory(page, frontend, code, noMetCode) {
  const writes = [];
  page.on('request', request => {
    if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.method());
  });

  stage = 'entregables: paso 4 asistente con catálogo, RACI e hitos';
  await page.goto(frontend + '/projects/' + code + '/setup?paso=4');
  const directory = page.getByRole('region', { name: 'Directorio de entregables' });
  const table = directory.getByRole('table');
  await table.getByText('DEL-THREAT-MODEL', { exact: true }).waitFor();
  await directory.getByText('Consulta sin escrituras', { exact: true }).waitFor();
  const detail = directory.getByRole('complementary', { name: 'Detalle del entregable' });
  await detail.getByText('DEL-THREAT-MODEL', { exact: true }).waitFor();
  await detail.getByText('Matriz RACI', { exact: true }).waitFor();
  await capture(page, '01-directorio-entregables-paso-4.png', code);

  stage = 'entregables: búsqueda, filtro de inconsistencias y detalle oficial';
  await directory.getByLabel('Estado').selectOption('INCONSISTENT');
  await table.getByText('DEL-PIPELINE-CFG', { exact: true }).waitFor();
  await table.getByRole('row', { name: /DEL-PIPELINE-CFG/ }).getByRole('button', { name: /Ver detalle|En vista/ }).click();
  await detail.getByText('DEL-PIPELINE-CFG', { exact: true }).waitFor();
  await detail.getByText('Registro oficial en BD', { exact: true }).waitFor();
  await detail.getByText(/Inconsistencia:/).first().waitFor();
  await capture(page, '02-detalle-raci-inconsistencias.png', code);

  stage = 'entregables: ficha sin metodología, planificación ni equipo';
  await page.goto(frontend + '/projects/' + noMetCode);
  await page.getByRole('button', { name: 'Ver directorio de entregables' }).click();
  const modal = page.getByRole('dialog', { name: 'Directorio de entregables' });
  await modal.getByText('Sin metodología confirmada', { exact: true }).waitFor();
  await modal.getByText('Sin equipo confirmado', { exact: true }).waitFor();
  await modal.getByRole('table').getByText('ENT-HIST-01', { exact: true }).waitFor();
  await capture(page, '03-entregables-ficha-sin-metodologia.png', noMetCode);
  await modal.getByRole('button', { name: 'Cerrar ventana' }).click();
  await modal.waitFor({ state: 'hidden' });

  assert.deepEqual(writes, []);
  console.log('Chromium: H02-B5.1 asistente Paso 4, ficha, filtros, RACI, inconsistencias y solo lectura verificados.');
}

async function checkDeliverablesEditor(page, frontend, code, noMetCode) {
  const writes = [];
  page.on('request', request => {
    if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.method());
  });

  stage = 'entregables: sugerencias ECS MIMCP y preservación entre pestañas';
  await page.goto(frontend + '/projects/' + code + '/setup?paso=4');
  const directory = page.getByRole('region', { name: 'Directorio de entregables' });
  await directory.getByRole('button', { name: /^Configurar entregables y ECS/ }).click();
  await directory.getByRole('button', { name: 'Aplicar sugerencias ECS MIMCP' }).click();
  await directory.getByText('ECS vinculados: 6/6', { exact: true }).waitFor();
  await directory.getByText('Errores: 0', { exact: true }).waitFor();
  await directory.getByRole('button', { name: /^Catálogo y detalle/ }).click();
  await directory.getByRole('button', { name: /^Configurar entregables y ECS/ }).click();
  await directory.getByText(/Cambios pendientes sin guardar|Cambios temporales en memoria/).waitFor();
  await capture(page, '01-ecs-sugerencias-paso-4.png', code);

  stage = 'entregables: validación compuerta formal, ruta duplicada ECS y avisos';
  await directory.getByLabel('Obligatoriedad').selectOption('OPTIONAL');
  await directory.getByRole('button', { name: 'Añadir entregable' }).click();
  const editorCard = directory.getByLabel('Editor de entregable y ECS');
  await editorCard.getByRole('button', { name: 'Sugerir ECS' }).click();
  await editorCard.getByLabel('Ruta ECS en repositorio').fill('docs/seguridad/THREAT_MODEL.md');
  const errorBox = directory.getByRole('alert', { name: 'Errores en configuración de entregables y ECS' });
  await errorBox.getByText(/respalda una compuerta formal/i).waitFor();
  await errorBox.getByText(/Duplicidad de ruta ECS/i).waitFor();
  await capture(page, '02-validacion-compuerta-duplicidad.png', code);

  await answerPrompt(page, () => page.getByRole('link', { name: 'Paso 3 · Metodología y WBS' }).click(), false, /entregables y ECS/);
  assert.equal(new URL(page.url()).search, '?paso=4');
  await answerPrompt(page, () => directory.getByRole('button', { name: 'Descartar cambios' }).click(), true, /Descartar los cambios/);
  await directory.getByText('Errores: 0', { exact: true }).waitFor();

  stage = 'entregables: configuración temporal sin metodología desde la ficha';
  await page.goto(frontend + '/projects/' + noMetCode);
  await page.getByRole('button', { name: 'Ver directorio de entregables' }).click();
  const modal = page.getByRole('dialog', { name: 'Directorio de entregables' });
  await modal.getByRole('button', { name: /^Configurar entregables y ECS/ }).click();
  await modal.getByText(/Configuración (temporal )?sin metodología confirmada/).waitFor();
  await modal.getByRole('button', { name: 'Añadir entregable' }).click();
  await modal.getByRole('button', { name: 'Sugerir ECS' }).click();
  await modal.getByText('ECS vinculados: 1/1', { exact: true }).waitFor();
  await capture(page, '03-entregables-ficha-sin-metodologia.png', noMetCode);
  await answerPrompt(page, () => modal.getByRole('button', { name: 'Cerrar ventana' }).click(), false, /entregables y ECS/);
  await modal.waitFor({ state: 'visible' });
  await answerPrompt(page, () => modal.getByRole('button', { name: 'Cerrar ventana' }).click(), true, /entregables y ECS/);
  await modal.waitFor({ state: 'hidden' });

  assert.deepEqual(writes, []);
  console.log('Chromium: H02-B5.2 configurador temporal de entregables, ECS, compuertas, duplicidades, ficha y avisos verificados sin escrituras.');
}

async function checkDeliverablesPersistence(page, frontend, code, noMetCode) {
  stage = 'entregables: guardado de borrador, vinculación ECS y recuperación tras recarga';
  await page.goto(frontend + '/projects/' + code + '/setup?paso=4');
  const directory = page.getByRole('region', { name: 'Directorio de entregables' });
  await directory.getByRole('button', { name: /^Configurar entregables y ECS/ }).click();
  await directory.getByRole('button', { name: 'Aplicar sugerencias ECS MIMCP' }).click();
  await directory.getByRole('button', { name: 'Añadir entregable' }).click();
  const editorCard = directory.getByLabel('Editor de entregable y ECS');
  await editorCard.getByLabel('Origen del ECS').selectOption('OFFICIAL');
  await directory.getByText('Cambios pendientes sin guardar', { exact: true }).first().waitFor();
  await directory.getByText('Errores: 0', { exact: true }).waitFor();

  await directory.getByRole('button', { name: 'Guardar borrador' }).click();
  await directory.getByText('Borrador de entregables y ECS guardado.', { exact: true }).waitFor();

  await page.reload();
  await directory.getByRole('button', { name: /^Configurar entregables y ECS/ }).click();
  await directory.getByText('Borrador guardado', { exact: true }).first().waitFor();
  await directory.getByText('ECS vinculados: 7/7', { exact: true }).waitFor();
  await directory.getByText('ECS: ECS-OFICIAL-B53', { exact: true }).waitFor();
  await capture(page, '01-borrador-entregables-recuperado.png', code);

  stage = 'entregables: confirmación versionada, trazabilidad en catálogo y avance de Paso 4';
  await directory.getByRole('button', { name: 'Confirmar configuración' }).click();
  const confirmModal = page.getByRole('dialog', { name: 'Confirmar configuración de entregables y ECS' });
  await confirmModal.getByRole('button', { name: 'Confirmar versión' }).click();
  await directory.getByText('Configuración confirmada · Versión 1', { exact: true }).first().waitFor();
  await page.getByRole('list', { name: 'Progreso del asistente' })
    .locator('li', { hasText: 'Aprobación final' })
    .getByText('Completado', { exact: true })
    .waitFor();

  await directory.getByRole('button', { name: /^Catálogo y detalle/ }).click();
  await directory.getByText('Confirmado · v1', { exact: true }).first().waitFor();
  await directory.getByRole('table').getByText('DEL-CUSTOM-01', { exact: true }).waitFor();
  await directory.getByRole('complementary', { name: 'Detalle del entregable' })
    .getByText(/Trazabilidad confirmada · Versión 1/).waitFor();
  await capture(page, '02-entregables-confirmados-paso-4.png', code);

  stage = 'entregables: confirmación desde la ficha sin metodología confirmada';
  await page.goto(frontend + '/projects/' + noMetCode);
  await page.getByRole('button', { name: 'Ver directorio de entregables' }).click();
  const modal = page.getByRole('dialog', { name: 'Directorio de entregables' });
  await modal.getByRole('button', { name: /^Configurar entregables y ECS/ }).click();
  await modal.getByText('Configuración sin metodología confirmada', { exact: true }).waitFor();
  await modal.getByRole('button', { name: 'Añadir entregable' }).click();
  await modal.getByRole('button', { name: 'Sugerir ECS' }).click();
  await modal.getByRole('button', { name: 'Guardar borrador' }).click();
  await modal.getByText('Borrador de entregables y ECS guardado.', { exact: true }).waitFor();
  await modal.getByRole('button', { name: 'Confirmar configuración' }).click();
  await page.getByRole('dialog', { name: 'Confirmar configuración de entregables y ECS' })
    .getByRole('button', { name: 'Confirmar versión' }).click();
  await modal.getByText('Configuración confirmada · Versión 1', { exact: true }).first().waitFor();
  await capture(page, '03-entregables-ficha-sin-metodologia-confirmado.png', noMetCode);
  await modal.getByRole('button', { name: 'Cerrar ventana' }).click();
  await modal.waitFor({ state: 'hidden' });

  console.log('Chromium: H02-B5.3 borrador, recuperación, confirmación versionada, trazabilidad ECS y ficha sin metodología verificados.');
}

async function checkGitHubDiagnostics(page, frontend, code) {
  const writes = [];
  page.on('request', req => {
    const pathname = new URL(req.url()).pathname;
    if (pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method())) {
      writes.push(`${req.method()} ${pathname}`);
    }
  });

  stage = 'github: tarjeta de diagnóstico seguro en ficha del proyecto';
  await page.goto(frontend + '/projects/' + code);
  const card = page.getByTestId('github-diagnostics-card');
  await card.waitFor();
  await card.getByText('Simulado', { exact: true }).waitFor();
  await card.getByText('Sin vincular', { exact: true }).waitFor();
  const detailLink = card.getByRole('link', { name: 'Diagnóstico y guía GitHub App' });
  await detailLink.waitFor();
  await card.scrollIntoViewIfNeeded();
  await capture(page, '01-diagnostico-github-ficha.png', code);

  stage = 'github: vista dedicada de diagnóstico, estados y guía mínima en asistente';
  await detailLink.click();
  await page.waitForURL(url => url.searchParams.get('paso') === 'github');
  await page.getByRole('heading', { name: 'Configuración segura de GitHub App' }).waitFor();
  const statePanel = page.getByRole('region', { name: 'Estado actual de GitHub App' });
  await statePanel.waitFor();
  await statePanel.getByText('Sin fallback silencioso', { exact: true }).waitFor();
  for (const stateCode of [
    'NOT_CONFIGURED',
    'MOCK',
    'AUTHENTICATED',
    'INSTALLATION_AVAILABLE',
    'INSUFFICIENT_PERMISSIONS',
    'CONNECTION_ERROR',
  ]) {
    await statePanel.getByText(stateCode, { exact: true }).waitFor();
  }
  await page.getByText('metadata: read', { exact: true }).waitFor();
  await page.getByText('contents: read', { exact: true }).waitFor();
  await page.getByText('contents: write', { exact: true }).waitFor();
  await page.getByText('GITHUB_APP_PRIVATE_KEY_PATH', { exact: true }).waitFor();
  await capture(page, '02-diagnostico-github-asistente.png', code);

  assert.deepEqual(writes, []);
  console.log('Chromium: H02-C.1 diagnóstico seguro GitHub App, 6 estados, permisos mínimos y guía verificados sin escrituras.');
}

async function checkGitHubDirectory(page, frontend, code) {
  const writes = [];
  page.on('request', req => {
    const pathname = new URL(req.url()).pathname;
    if (pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method())) {
      writes.push(`${req.method()} ${pathname}`);
    }
  });

  stage = 'github: apertura de modal directorio desde la ficha';
  await page.goto(frontend + '/projects/' + code);
  const card = page.getByTestId('github-diagnostics-card');
  await card.waitFor();
  await card.getByRole('button', { name: 'Directorio de repositorios' }).click();
  const modal = page.getByRole('dialog', { name: 'Directorio de repositorios GitHub' });
  await modal.waitFor();
  await modal.getByRole('table').getByText('JMedina255/TraceFlow', { exact: true }).waitFor();
  await modal.getByRole('button', { name: 'Siguiente' }).click();
  await modal.getByRole('table').getByText('JMedina255/TraceFlow_SCM_Sandbox', { exact: true }).waitFor();
  await modal.getByRole('button', { name: 'Anterior' }).click();
  await capture(page, '01-directorio-repositorios-ficha.png', code);
  await modal.getByRole('button', { name: 'Cerrar ventana' }).click();
  await modal.waitFor({ state: 'hidden' });

  stage = 'github: directorio en asistente, búsqueda, detalle, ramas y último commit';
  await page.goto(frontend + '/projects/' + code + '/setup?paso=github&vista=directorio');
  const dir = page.getByRole('region', { name: 'Directorio de repositorios GitHub' });
  await dir.waitFor();
  await dir.getByText('Solo lectura · Sin vinculación automática', { exact: true }).waitFor();
  await dir.getByLabel('Buscar repositorio').fill('Sandbox');
  await dir.getByLabel('Permisos').selectOption('READ_ONLY');
  await dir.getByRole('table').getByText('JMedina255/TraceFlow_SCM_Sandbox', { exact: true }).waitFor();
  const detail = dir.getByRole('complementary', { name: 'Detalle del repositorio' });
  await detail.getByRole('heading', { name: 'JMedina255/TraceFlow_SCM_Sandbox' }).waitFor();
  await detail.getByText('pull: sí · push: no', { exact: true }).waitFor();
  await detail.getByText('develop', { exact: true }).waitFor();
  await detail.getByText('feat: sincronización git de componentes ECS', { exact: true }).waitFor();
  await capture(page, '02-directorio-repositorios-asistente.png', code);

  assert.deepEqual(writes, []);
  console.log('Chromium: H02-C.2.1 directorio, indicadores, filtros, paginación, ramas y último commit verificados sin escrituras.');
}

async function checkGitHubCapabilities(page, frontend, code, fullName) {
  stage = 'github: distinguir flags y escritura acreditada';
  const writes = [];
  page.on('request', req => {
    if (new URL(req.url()).pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method())) {
      writes.push(req.method());
    }
  });
  await page.goto(frontend + '/projects/' + code);
  const card = page.getByTestId('github-diagnostics-card');
  await card.getByRole('button', { name: 'Directorio de repositorios' }).click();
  const modal = page.getByRole('dialog', { name: 'Directorio de repositorios GitHub' });
  const row = modal.getByRole('row').filter({ hasText: fullName });
  await row.getByText('Escritura acreditada', { exact: true }).waitFor();
  const detail = modal.getByRole('complementary', { name: 'Detalle del repositorio' });
  await detail.getByText('pull: no · push: no', { exact: true }).waitFor();
  await detail.getByText('Contents: escritura concedida', { exact: true }).waitFor();
  await detail.getByText('Escritura acreditada en esta rama', { exact: true }).waitFor();
  const filtered = page.waitForResponse(res => res.url().includes('/github/directory') &&
    new URL(res.url()).searchParams.get('permission') === 'PUSH');
  await modal.getByLabel('Permisos').selectOption('PUSH');
  assert.equal((await filtered).status(), 200);
  await row.getByText('Escritura acreditada', { exact: true }).waitFor();
  assert.deepEqual(writes, []);
  console.log('Chromium: flags originales, permiso concedido, escritura acreditada y filtro comprobados.');
}

async function checkGitHubCollaborators(page, frontend, code, { live, expected }) {
  const writes = [];
  page.on('request', req => {
    if (new URL(req.url()).pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method())) {
      writes.push(req.method());
    }
  });
  stage = 'github: apertura de colaboradores';
  await page.goto(frontend + '/projects/' + code);
  const card = page.getByTestId('github-diagnostics-card');
  const collaboratorPath = /\/TraceFlow_SCM_Sandbox\/collaborators\?/;
  let releasePage;
  const pageGate = new Promise(resolve => { releasePage = resolve; });
  await page.route(collaboratorPath, async route => {
    await pageGate;
    await route.continue();
  }, { times: 1 });
  const modal = page.getByRole('dialog', { name: 'Directorio de repositorios GitHub' });
  const collaborators = modal.getByRole('region', { name: 'Colaboradores' });
  try {
    await card.getByRole('button', { name: 'Directorio de repositorios' }).click();
    await collaborators.getByRole('status').filter({ hasText: 'Cargando colaboradores' }).waitFor();
  } finally {
    releasePage();
  }
  stage = 'github: contenido de colaboradores';
  for (const entry of expected) {
    const row = collaborators.getByRole('listitem').filter({ has: page.getByText(entry.login, { exact: true }) });
    await row.waitFor();
    await row.getByText(entry.roleName ? `Rol: ${entry.roleName}` : 'Rol no informado', { exact: true }).waitFor();
    for (const [permission, granted] of Object.entries(entry.permissions)) {
      await row.getByText(`${permission}: ${granted ? 'sí' : 'no'}`, { exact: false }).waitFor();
    }
  }
  if (live) {
    assert.equal(await collaborators.getByRole('listitem').count(), expected.length);
    assert.deepEqual(writes, []);
    console.log('Chromium live: usuarios, roles y permisos coinciden con GitHub. Cero escrituras.');
    return;
  }
  assert.equal(await collaborators.getByRole('listitem').count(), 5);
  await collaborators.getByRole('listitem').first().getByText('Rol: read', { exact: true }).waitFor();
  await collaborators.getByRole('listitem').first().getByText('pull: sí · push: no', { exact: true }).waitFor();
  const next = collaborators.getByRole('button', { name: 'Página siguiente de colaboradores' });
  const previous = collaborators.getByRole('button', { name: 'Página anterior de colaboradores' });
  if (process.env.TRACEFLOW_CERT_GIT04_CAPTURE === 'true') {
    await collaborators.screenshot({
      path: path.join(root, 'docs/evidence/mvp-h02/h02-c2.1/03-colaboradores.png'), animations: 'disabled',
    });
  }
  await next.click();
  await collaborators.getByText('colaborador-6', { exact: true }).waitFor();
  assert.equal(await collaborators.getByRole('listitem').count(), 1);
  assert.equal(await next.isDisabled(), true);
  await previous.click();
  await collaborators.getByText('colaborador-1', { exact: true }).waitFor();

  await page.route(collaboratorPath, route => route.fulfill({
    json: { data: { pagination: { page: 2, pageSize: 5, hasMore: false }, collaborators: [] } },
  }), { times: 1 });
  await next.click();
  await collaborators.getByText('No hay colaboradores en esta página.', { exact: true }).waitFor();
  await previous.click();
  await collaborators.getByText('colaborador-1', { exact: true }).waitFor();

  await page.route(collaboratorPath, route => route.fulfill({
    status: 403, json: { message: 'GitHub denegó la consulta de colaboradores.' },
  }), { times: 1 });
  await next.click();
  await collaborators.getByRole('alert').filter({ hasText: 'GitHub denegó la consulta de colaboradores.' }).waitFor();
  await previous.click();
  await collaborators.getByText('colaborador-1', { exact: true }).waitFor();
  assert.deepEqual(writes, []);
  console.log('Chromium aislado: colaboradores verificados con paginación, carga, vacío y acceso denegado. Cero escrituras.');
}

async function checkGitHubConfig(page, frontend, code, noMetCode) {
  const writes = [];
  page.on('request', req => {
    const pathname = new URL(req.url()).pathname;
    if (pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method())) {
      writes.push(`${req.method()} ${pathname}`);
    }
  });

  stage = 'github: configuración temporal en asistente con estrategia MIMCP';
  await page.goto(frontend + '/projects/' + code + '/setup?paso=github&vista=config');
  const cfg = page.getByRole('region', { name: 'Configuración Git temporal' });
  await cfg.waitFor();
  await cfg.getByText('Snapshot MIMCP vigente: DEVSECOPS · Versión 1', { exact: true }).waitFor();
  await cfg.getByText('TRUNK_BASED', { exact: false }).first().waitFor();
  await cfg.getByLabel('Estrategia Git (personalizable)').selectOption('GIT_FLOW');
  await cfg.getByText('Cambios sin guardar', { exact: true }).waitFor();
  await cfg.getByText('Propuesta sin crear', { exact: true }).first().waitFor();
  await cfg.getByText('Existente (origen no verificado)', { exact: true }).first().waitFor();
  await capture(page, '01-configuracion-git-asistente.png', code);

  stage = 'github: validaciones de nombre/duplicidad y aviso al descartar en ficha';
  await cfg.getByRole('button', { name: 'Añadir rama propuesta' }).click();
  const branchInputs = cfg.getByLabel('Nombre de rama');
  await branchInputs.last().fill('main');
  await cfg.getByText(/duplica la rama principal/).first().waitFor();
  await answerPrompt(page, () => page.getByRole('tab', { name: 'Directorio de repositorios' }).click(), false, /configuración Git/);
  await cfg.waitFor();
  await answerPrompt(page, () => page.getByRole('tab', { name: 'Diagnóstico y guía' }).click(), true, /configuración Git/);

  await page.goto(frontend + '/projects/' + code);
  const card = page.getByTestId('github-diagnostics-card');
  await card.getByRole('button', { name: 'Configurar y vincular Git' }).click();
  const modal = page.getByRole('dialog', { name: 'Configuración y vinculación Git' });
  await modal.waitFor();
  await modal.getByLabel('Repositorio autorizado').selectOption('1479802079');
  await modal.getByText(/solo lectura \(push=false\)/).waitFor();
  await capture(page, '02-configuracion-git-validacion-y-modal.png', code);
  await answerPrompt(page, () => modal.getByRole('button', { name: 'Cerrar ventana' }).click(), true, /configuración Git/);
  await modal.waitFor({ state: 'hidden' });

  stage = 'github: configuración temporal sin metodología confirmada';
  await page.goto(frontend + '/projects/' + noMetCode + '/setup?paso=github&vista=config');
  const noMetCfg = page.getByRole('region', { name: 'Configuración Git temporal' });
  await noMetCfg.waitFor();
  await noMetCfg.getByText('Sin metodología MIMCP confirmada', { exact: true }).waitFor();
  await capture(page, '03-configuracion-git-sin-metodologia.png', noMetCode);

  assert.deepEqual(writes, []);
  console.log('Chromium: H02-C.2.2 estrategia MIMCP, personalización, ramas, validaciones, preview y aviso de descarte verificados sin escrituras.');
}

async function checkGitHubPersistence(page, frontend, code, noMetCode) {
  const writes = [];
  page.on('request', req => {
    const pathname = new URL(req.url()).pathname;
    if (pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method())) {
      writes.push(`${req.method()} ${pathname}`);
    }
  });

  stage = 'github: guardado de borrador solo lectura sin referencias residuales main/master';
  await page.goto(frontend + '/projects/' + code + '/setup?paso=github&vista=config');
  const cfg = page.getByRole('region', { name: 'Configuración Git temporal' });
  await cfg.waitFor();
  await cfg.getByText('Confirmación simulada v2', { exact: true }).waitFor();

  await cfg.getByLabel('Repositorio autorizado').selectOption('2479802079');
  await cfg.getByText('Diferencia de repositorio:', { exact: false }).waitFor();
  await cfg.getByText('Existente (origen no verificado)', { exact: true }).first().waitFor();
  await cfg.getByText('├─ (desde master)', { exact: false }).first().waitFor();
  await cfg.getByText('1. Validez estructural', { exact: true }).waitFor();
  await cfg.getByText('2. Compatibilidad metodológica', { exact: true }).waitFor();
  await cfg.getByText('3. Disponibilidad operativa', { exact: true }).waitFor();
  await cfg.getByText('Solo borrador / bloqueada', { exact: true }).waitFor();

  await cfg.getByRole('button', { name: 'Guardar borrador' }).click();
  await cfg.getByText('Borrador en otro repo (exodo-org/ReadOnly_Sandbox)', { exact: true }).waitFor();
  await cfg.getByText('Sin cambios pendientes', { exact: true }).waitFor();
  await capture(page, '01-persistencia-git-borrador-solo-lectura.png', code);

  await page.reload();
  await cfg.waitFor();
  await cfg.getByText('Borrador en otro repo (exodo-org/ReadOnly_Sandbox)', { exact: true }).waitFor();
  await cfg.getByText('├─ (desde master)', { exact: false }).first().waitFor();

  stage = 'github: confirmación simulada en modal con repo push sin acreditar vinculación real';
  await page.goto(frontend + '/projects/' + code);
  const card = page.getByTestId('github-diagnostics-card');
  await card.getByRole('button', { name: 'Configurar y vincular Git' }).click();
  const modal = page.getByRole('dialog', { name: 'Configuración y vinculación Git' });
  await modal.waitFor();
  await modal.getByLabel('Repositorio autorizado').selectOption('9004');
  await modal.getByText('├─ (desde main)', { exact: false }).first().waitFor();
  await modal.getByText('Simulación lista (mock)', { exact: true }).waitFor();
  await modal.getByRole('button', { name: 'Guardar borrador' }).click();
  await modal.getByText('Sin cambios pendientes', { exact: true }).waitFor();
  await modal.getByRole('button', { name: 'Confirmar simulación' }).click();
  await modal.getByText('Confirmación simulada v3', { exact: true }).waitFor();
  await capture(page, '02-persistencia-git-confirmado-modal.png', code);
  await modal.getByRole('button', { name: 'Cerrar ventana' }).click();
  await modal.waitFor({ state: 'hidden' });

  stage = 'github: borrador sin metodología y revalidación';
  await page.goto(frontend + '/projects/' + noMetCode + '/setup?paso=github&vista=config');
  const noMetCfg = page.getByRole('region', { name: 'Configuración Git temporal' });
  await noMetCfg.waitFor();
  await noMetCfg.getByText('Sin metodología MIMCP confirmada', { exact: true }).waitFor();
  await noMetCfg.getByText('Borrador guardado', { exact: true }).waitFor();
  await noMetCfg.getByRole('button', { name: 'Revalidar configuración' }).click();
  await noMetCfg.getByText('Configuración Git revalidada', { exact: false }).waitFor();
  await capture(page, '03-persistencia-git-sin-metodologia-y-revalidacion.png', noMetCode);

  assert.ok(writes.every(w => /\/github\/config\/(draft|confirm|revalidate)$/.test(w)), `Escritura inesperada: ${writes.join(', ')}`);
  console.log('Chromium: H02-C.2.3 persistencia de borrador, eliminación de residuales main/master, confirmación v3 y revalidación verificadas.');
}

try {
  await run();
} catch (error) {
  console.error('Falló la verificación visual en ' + stage + ' (' + error.name + ').');
  if (stage !== 'inicio de sesión') {
    console.error(error.message.split('\n').slice(0, 4).join('\n'));
    if ((stage === 'editor: apertura del asistente' || stage.startsWith('roles:') || stage.startsWith('equipo:') || stage.startsWith('entregables:') || stage.startsWith('github:')) && currentPage) {
      const path = new URL(currentPage.url()).pathname;
      const alert = await currentPage.getByRole('alert').allTextContents();
      const titles = await currentPage.getByRole('heading').allTextContents();
      console.error(JSON.stringify({ path, alert: alert.slice(0, 3), titles: titles.slice(0, 4) }));
    }
  }
  process.exitCode = 1;
} finally {
  await browser?.close();
  await vite?.close();
}
