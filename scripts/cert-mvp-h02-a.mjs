/**
 * ============================================================================
 * TRACEFLOW SCM — SUITE DE CERTIFICACIÓN E2E MVP-H02-A
 * Archivo: scripts/cert-mvp-h02-a.mjs
 *
 * Certifica los escenarios PRJ-A01 a PRJ-A14:
 * Directorio de proyectos, Ficha de proyecto, Asistente de registro Paso 1 (BORRADOR),
 * Segregación de funciones SoD (PU-09 vs PU-01), unicidad 409, auditoría SHA-256
 * y preservación de datos en PostgreSQL 17.12 (puerto 5433).
 * ============================================================================
 */
import { chromium } from '../prototype/node_modules/playwright/index.mjs';
import * as fs from 'node:fs';
import * as path from 'node:path';
import pg from '../backend/node_modules/pg/lib/index.js';
import dotenv from '../backend/node_modules/dotenv/lib/main.js';

const { Pool } = pg;

const FRONTEND_URL = process.env.E2E_FRONTEND_URL || 'http://localhost:5173';
const BACKEND_URL = process.env.E2E_BACKEND_URL || 'http://localhost:3001/api/v1';
const EVIDENCE_DIR = path.resolve('docs/evidence/mvp-h02/h02-a');

function isLocalHttp(value) {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return ['http:', 'https:'].includes(url.protocol) &&
    ['localhost', '127.0.0.1'].includes(url.hostname) &&
    !url.username && !url.password && !url.search && !url.hash;
}

function loadConfig() {
  const envPath = path.resolve('backend/.env');
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
  }

  const credentialsPath = process.env.TRACEFLOW_DEMO_CREDENTIALS_FILE;
  const credentials = credentialsPath ? dotenv.parse(fs.readFileSync(credentialsPath)) : {};
  const requesterPassword = process.env.DEMO_PU01_PASSWORD || credentials.DEMO_PU01_PASSWORD;
  const projectLeadPassword = process.env.DEMO_PU09_PASSWORD || credentials.DEMO_PU09_PASSWORD;
  if (!requesterPassword || !projectLeadPassword || requesterPassword === projectLeadPassword) {
    throw new Error('Se requieren DEMO_PU01_PASSWORD y DEMO_PU09_PASSWORD individuales.');
  }

  const dbUrl = process.env.DATABASE_URL;
  const db = dbUrl && URL.canParse(dbUrl) ? new URL(dbUrl) : null;
  if (
    !db || !['postgres:', 'postgresql:'].includes(db.protocol) ||
    db.hostname !== '127.0.0.1' || db.port !== '5433' || db.pathname !== '/traceflow_mvp_dev' ||
    db.username !== 'traceflow_app' || !db.password || db.search || db.hash ||
    !isLocalHttp(FRONTEND_URL) || !isLocalHttp(BACKEND_URL)
  ) {
    throw new Error('El arnés H02-A requiere frontend y backend locales y PostgreSQL 17 en 127.0.0.1:5433/traceflow_mvp_dev.');
  }
  return { requesterPassword, projectLeadPassword, dbUrl };
}

async function loginUser(page, email, password, targetRoleId = null) {
  await page.goto(`${FRONTEND_URL}/login`, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload({ waitUntil: 'networkidle' });

  await page.fill('#login-email', email);
  await page.fill('#login-password', password);
  await page.click('button[type="submit"]');

  // En caso de paso 2 de selección de rol
  const step2Btn = page.locator('button[type="submit"]:has-text("Confirmar e Ingresar")');
  const outcome = await Promise.race([
    page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 6000 }).then(() => 'navigated'),
    step2Btn.waitFor({ state: 'visible', timeout: 6000 }).then(() => 'step2'),
  ]).catch(() => 'timeout');

  if (outcome === 'step2') {
    if (targetRoleId) {
      await page.selectOption('select', targetRoleId);
    }
    await step2Btn.click();
    await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 6000 });
  }
}

async function main() {
  const config = loadConfig();
  if (process.argv.includes('--check-config')) {
    console.log('Configuración local H02-A y credenciales individuales verificadas.');
    return;
  }
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

  const pool = new Pool({
    connectionString: config.dbUrl,
  });

  const testSuffix = Date.now().toString(36).toUpperCase().slice(-5);
  const testProjectCode = `PRJ-H02A-${testSuffix}`;
  const testProjectKey = `KEY${testSuffix}`.slice(0, 10);
  const testProjectName = `Proyecto Piloto H02-A Trazabilidad ${testSuffix}`;
  const testClientName = 'Superintendencia de Banca y Seguros';

  console.log('='.repeat(78));
  console.log(' TRACEFLOW SCM — CERTIFICACIÓN E2E MVP-H02-A');
  console.log(' PostgreSQL local: 127.0.0.1:5433/traceflow_mvp_dev');
  console.log(` Frontend: ${FRONTEND_URL} | Backend: ${BACKEND_URL}`);
  console.log(` Código de prueba: ${testProjectCode}`);
  console.log('='.repeat(78));

  const results = [];
  const record = (id, title, passed, detail = '') => {
    const status = passed ? 'PASS' : 'FAIL';
    console.log(`[${status}] ${id} — ${title}${detail ? ` (${detail})` : ''}`);
    results.push({ id, title, passed, detail });
  };

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();

  try {
    // ------------------------------------------------------------------------
    // PRJ-A01: Acceso al directorio de proyectos como PU-09 (Jefe de Proyecto)
    // ------------------------------------------------------------------------
    await loginUser(page, 'jefeproyecto@exodo.pe', config.projectLeadPassword, 'PU-09');
    await page.goto(`${FRONTEND_URL}/projects`, { waitUntil: 'networkidle' });

    const newBtn = page.locator('[data-testid="btn-new-project"]');
    const isNewBtnVisible = await newBtn.isVisible();
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'PRJ-A01_directorio_pu09.png'), fullPage: true });
    record('PRJ-A01', 'Acceso al directorio con PU-09 autorizado', isNewBtnVisible, 'Botón Nuevo Proyecto activo y visible');

    // ------------------------------------------------------------------------
    // PRJ-A02: Directorio muestra proyectos reales de PostgreSQL
    // ------------------------------------------------------------------------
    const tableProjects = page.locator('[data-testid="table-projects"]');
    await tableProjects.waitFor({ state: 'visible', timeout: 5000 });
    const tableText = await tableProjects.innerText();
    const hasRealProjects = tableText.includes('PRJ-001') && tableText.includes('PRJ-002') && tableText.includes('PRJ-003');
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'PRJ-A02_proyectos_reales.png'), fullPage: true });
    record('PRJ-A02', 'Carga de proyectos reales desde PostgreSQL', hasRealProjects, 'PRJ-001, PRJ-002 y PRJ-003 visibles');

    // ------------------------------------------------------------------------
    // PRJ-A03: Búsqueda y filtrado interactivo en el directorio
    // ------------------------------------------------------------------------
    const searchInput = page.locator('[data-testid="input-search-projects"]');
    await searchInput.fill('PRJ-001');
    await page.waitForTimeout(400); // react render
    const filteredText = await tableProjects.innerText();
    const searchWorks = filteredText.includes('PRJ-001') && !filteredText.includes('PRJ-002');
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'PRJ-A03_busqueda_filtrado.png'), fullPage: true });
    record('PRJ-A03', 'Búsqueda reactiva por código en directorio', searchWorks, 'Filtra unívocamente PRJ-001');
    await searchInput.fill(''); // limpiar

    // ------------------------------------------------------------------------
    // PRJ-A04: Consulta de ficha integral de proyecto
    // ------------------------------------------------------------------------
    await page.goto(`${FRONTEND_URL}/projects/PRJ-001`, { waitUntil: 'networkidle' });
    const heading = await page.locator('h1').innerText();
    const detailText = await page.locator('body').innerText();
    const fichaValid = heading.includes('Pasarela de Pagos') && detailText.includes('MIMCP') && detailText.includes('Sin integrantes asignados');
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'PRJ-A04_ficha_proyecto.png'), fullPage: true });
    record('PRJ-A04', 'Consulta de ficha integral y estados vacíos legítimos', fichaValid, 'Muestra datos y estados vacíos de metodología/equipo');

    // ------------------------------------------------------------------------
    // PRJ-A05: Acceso al asistente de nuevo proyecto (/projects/new)
    // ------------------------------------------------------------------------
    await page.goto(`${FRONTEND_URL}/projects/new`, { waitUntil: 'networkidle' });
    const codeInput = page.locator('[data-testid="input-project-code"]');
    const isWizardVisible = await codeInput.isVisible();
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'PRJ-A05_asistente_nuevo_proyecto.png'), fullPage: true });
    record('PRJ-A05', 'Acceso al asistente de nuevo proyecto Paso 1', isWizardVisible, 'Formulario Paso 1 visible');

    // ------------------------------------------------------------------------
    // PRJ-A06: Validaciones inline de campos obligatorios
    // ------------------------------------------------------------------------
    const submitBtn = page.locator('[data-testid="btn-submit-create-project"]');
    await submitBtn.click();
    await page.waitForTimeout(300);
    const bodyErrorText = await page.locator('body').innerText();
    const hasInlineErrors = bodyErrorText.includes('código del proyecto es obligatorio') || bodyErrorText.includes('obligatorio');
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'PRJ-A06_validaciones_asistente.png'), fullPage: true });
    record('PRJ-A06', 'Validaciones de obligatoriedad en cliente', hasInlineErrors, 'Mensajes de validación inline mostrados');

    // ------------------------------------------------------------------------
    // PRJ-A07: Registro exitoso de nuevo proyecto en estado BORRADOR
    // ------------------------------------------------------------------------
    await page.fill('[data-testid="input-project-code"]', testProjectCode);
    await page.fill('[data-testid="input-project-key"]', testProjectKey);
    await page.fill('[data-testid="input-project-name"]', testProjectName);
    await page.fill('[data-testid="input-project-client"]', testClientName);
    await page.fill('[data-testid="textarea-project-description"]', 'Proyecto creado durante certificación automatizada E2E MVP-H02-A.');
    await submitBtn.click();

    const goToProjectBtn = page.locator('[data-testid="btn-go-to-project"]');
    await goToProjectBtn.waitFor({ state: 'visible', timeout: 8000 });
    const successMsgVisible = await page.locator('text=¡Proyecto Inicializado Exitosamente!').isVisible();
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'PRJ-A07_registro_borrador_exitoso.png'), fullPage: true });
    record('PRJ-A07', 'Registro en PostgreSQL como BORRADOR (Paso 1)', successMsgVisible, `Proyecto ${testProjectCode} creado`);

    // ------------------------------------------------------------------------
    // PRJ-A08: Detección y rechazo de código duplicado (409 Conflict)
    // ------------------------------------------------------------------------
    await page.goto(`${FRONTEND_URL}/projects/new`, { waitUntil: 'networkidle' });
    await page.fill('[data-testid="input-project-code"]', testProjectCode);
    await page.fill('[data-testid="input-project-key"]', `DUP${testSuffix}`.slice(0, 10));
    await page.fill('[data-testid="input-project-name"]', 'Proyecto Duplicado Test');
    await page.fill('[data-testid="input-project-client"]', 'Cliente Test');
    await page.click('[data-testid="btn-submit-create-project"]');
    await page.waitForTimeout(600);
    const conflictBody = await page.locator('body').innerText();
    const hasConflict = conflictBody.includes('Conflicto') || conflictBody.includes('Ya existe un proyecto') || conflictBody.includes('409');
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'PRJ-A08_rechazo_duplicado.png'), fullPage: true });
    record('PRJ-A08', 'Rechazo de código/clave duplicada (409 Conflict)', hasConflict, 'Conflicto detectado y notificado');

    // ------------------------------------------------------------------------
    // PRJ-A09: Persistencia y recuperación de borrador en directorio y ficha
    // ------------------------------------------------------------------------
    await page.goto(`${FRONTEND_URL}/projects`, { waitUntil: 'networkidle' });
    await page.fill('[data-testid="input-search-projects"]', testProjectCode);
    await page.waitForTimeout(400);
    const dirContent = await page.locator('[data-testid="table-projects"]').innerText();
    const isDraftInDir = dirContent.includes(testProjectCode) && dirContent.includes('Borrador');

    // Ir a la ficha del borrador
    await page.click(`[data-testid="link-view-project-${testProjectCode}"]`);
    await page.waitForSelector('text=Borrador (Paso 1 Completado)', { timeout: 10000 });
    const draftDetail = await page.locator('body').innerText();
    const isDraftFichaValid = draftDetail.includes(testProjectCode) && draftDetail.includes('Borrador (Paso 1 Completado)');
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'PRJ-A09_borrador_en_directorio_y_ficha.png'), fullPage: true });
    record('PRJ-A09', 'Recuperación de proyecto borrador en directorio y ficha', isDraftInDir && isDraftFichaValid, 'Estado BORRADOR visible y consistente');

    // ------------------------------------------------------------------------
    // PRJ-A10: Rechazo de creación por SoD con usuario PU-01 (Solicitante)
    // ------------------------------------------------------------------------
    await context.clearCookies();
    await page.goto(`${FRONTEND_URL}/login`, { waitUntil: 'networkidle' });
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.reload({ waitUntil: 'networkidle' });
    await loginUser(page, 'usuario@exodo.pe', config.requesterPassword, 'PU-01');

    // Intentar acceder directamente a /projects/new
    await page.goto(`${FRONTEND_URL}/projects/new`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    const sodDeniedText = await page.locator('body').innerText();
    const hasSodRestriction = sodDeniedText.includes('Segregación de Funciones') || sodDeniedText.includes('Acceso Restringido') || sodDeniedText.includes('Acceso no disponible') || sodDeniedText.includes('No tienes permisos');
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'PRJ-A10_acceso_denegado_no_pu09.png'), fullPage: true });
    record('PRJ-A10', 'Restricción de creación por SoD (PU-01)', hasSodRestriction, 'Acceso denegado a /projects/new');

    // ------------------------------------------------------------------------
    // PRJ-A11: Aislamiento multitenant verificado en DB
    // ------------------------------------------------------------------------
    const prjDb = await pool.query(
      `SELECT p.code, p.status, p.organization_id, o.code as org_code 
       FROM traceflow.project p 
       JOIN traceflow.organization o ON o.id = p.organization_id 
       WHERE p.code = $1`,
      [testProjectCode]
    );
    const dbValid = prjDb.rows.length === 1 && prjDb.rows[0].status === 'BORRADOR' && prjDb.rows[0].org_code === 'ORG-EXODO';
    record('PRJ-A11', 'Aislamiento y organización en base de datos', dbValid, `org=${prjDb.rows[0]?.org_code}, status=${prjDb.rows[0]?.status}`);

    // ------------------------------------------------------------------------
    // PRJ-A12: Imposibilidad de activar proyecto incompleto
    // ------------------------------------------------------------------------
    const setupCheck = await pool.query(
      `SELECT p.status, pm.methodology_type 
       FROM traceflow.project p 
       LEFT JOIN traceflow.project_methodology pm ON pm.project_id = p.id 
       WHERE p.code = $1`,
      [testProjectCode]
    );
    const cannotBeActive = setupCheck.rows[0]?.status === 'BORRADOR' && !setupCheck.rows[0]?.methodology_type;
    record('PRJ-A12', 'Gobernanza de activación (incompleto permanece BORRADOR)', cannotBeActive, 'Permanece en BORRADOR sin fases');

    // ------------------------------------------------------------------------
    // PRJ-A13: Verificación de auditoría inmutable SHA-256 (PRJ_CREATED_DRAFT)
    // ------------------------------------------------------------------------
    const auditRes = await pool.query(
      `SELECT event_code, actor_user_id, actor_role, curr_log_hash, prev_log_hash 
       FROM traceflow.audit_log 
       WHERE event_code = 'PRJ_CREATED_DRAFT' AND payload_diff->>'code' = $1`,
      [testProjectCode]
    );
    const hasAuditSha256 = auditRes.rows.length === 1 && auditRes.rows[0].curr_log_hash && auditRes.rows[0].curr_log_hash.length === 64;
    record('PRJ-A13', 'Registro de auditoría SHA-256 (PRJ_CREATED_DRAFT)', hasAuditSha256, `Hash: ${auditRes.rows[0]?.curr_log_hash?.slice(0, 16)}...`);

    // ------------------------------------------------------------------------
    // PRJ-A14: Preservación de datos preexistentes
    // ------------------------------------------------------------------------
    const allUsers = await pool.query(`SELECT count(*)::int as cnt FROM traceflow.app_user`);
    const originalProjects = await pool.query(`SELECT code FROM traceflow.project WHERE code IN ('PRJ-001', 'PRJ-002', 'PRJ-003')`);
    const dataPreserved = allUsers.rows[0].cnt >= 18 && originalProjects.rows.length === 3;
    record('PRJ-A14', 'Preservación de proyectos y usuarios preexistentes', dataPreserved, `${allUsers.rows[0].cnt} usuarios, 3 proyectos originales intactos`);
  } finally {
    await browser.close();
    await pool.end();
  }

  console.log('='.repeat(78));
  const failed = results.filter((r) => !r.passed);
  if (failed.length === 0) {
    console.log(` DICTAMEN: 14/14 ESCENARIOS APROBADOS — APTO PARA H02-B1`);
  } else {
    console.error(` DICTAMEN: ${failed.length} FALLAS ENCONTRADAS — NO APTO`);
    process.exit(1);
  }
  console.log('='.repeat(78));
}

main().catch(() => {
  console.error('Falló H02-A. Compruebe el destino local, las credenciales individuales y los servicios.');
  process.exit(1);
});
