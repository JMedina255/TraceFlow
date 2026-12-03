# TraceFlow SCM — Guía Completa de Distribución y Uso del MVP

Manual autónomo para integrantes del equipo **C-SharkTeam** y evaluadores en estaciones **Windows 11**. Consolida la instalación desde GitHub, operación local, cuentas `DEMO-01`, guion de prueba paso a paso, matriz funcional vigente y solución de problemas.

> [!IMPORTANT]
> Este manual **no contiene contraseñas ni secretos**. Las credenciales locales se generan y custodian exclusivamente en archivos privados excluidos por `.gitignore`.

---

## 1. Requisitos, versiones compatibles y obtención del código

### Requisitos de estación Windows 11
- **Git for Windows:** `v2.40+` (verificado `2.53.0`)
- **Node.js:** `v20+` / `v22+` LTS o superior (verificado `v24.21.0`) y **npm** `v10+` (`11.19.0`)
- **PowerShell:** `v7.4+` (`pwsh`, verificado `7.7.0`)
- **PostgreSQL:** `17.x` (`17.12`) ejecutándose localmente en `127.0.0.1:5433` (servicio `postgresql-x64-17`)

> [!CAUTION]
> **Aislamiento de puertos:** TraceFlow SCM utiliza **exclusivamente el puerto `5433`**. Si existe PostgreSQL 16 u otra instancia compartida en `5432`, **está prohibido conectarla o modificarla**.

### Clonación y rama de trabajo
```powershell
git clone https://github.com/JMedina255/TraceFlow.git
cd TraceFlow
git checkout feat/mvp-integral-traceflow
```

---

## 2. Instalación DEMO desde cero

1. Verifique requisitos, puertos y estado previo:
   ```powershell
   npm run mvp:diagnostico
   ```
2. Ejecute la instalación completa en modo **Demo** (predeterminado):
   ```powershell
   npm run mvp:instalar
   ```

Durante la primera ejecución se solicitará de forma oculta (sin eco en pantalla):
- Contraseña del superusuario local `postgres` en `127.0.0.1:5433`.
- Contraseña común local (mín. `8` caracteres) para las nueve cuentas `DEMO-01`.

`mvp:instalar` automatiza sin sobrescribir bases existentes:
- Validación de PostgreSQL `17` en `127.0.0.1:5433` (bloquea `5432` y hosts remotos).
- `npm ci` y compilación (`npm run build`) en `backend/` y `prototype/`.
- Creación de custodia privada (`$env:LOCALAPPDATA\TraceFlow\privado\`) con ACL exclusiva del titular (`icacls`).
- Generación de `backend/.env`, `backend/.env.cert`, `prototype/.env.local`, `credenciales.env` y `docs/evidence/mvp-h01/DEMO_ACCOUNTS.local.md`.
- Creación de `traceflow_demo` (y `traceflow_cert` vacía si no existiera), aplicación de las 19 migraciones de [supabase/migrations/](supabase/migrations), carga de semillas históricas, activación de instalación simulada GitHub (`12345678`, `exodo-org`), sembrado de 5 plantillas MIMCP y aprovisionamiento Argon2id de las 9 cuentas `DEMO-01`.
- Arranque del backend (`:3001`) y frontend (`:5173`) con verificación `GET /api/v1/health`.

La segunda ejecución de `npm run mvp:instalar` es **idempotente**: preserva bases, proyectos, usuarios y configuraciones existentes.

---

## 3. Comandos de operación diaria y recuperación

| Operación | Comando corto | Equivalente PowerShell |
|---|---|---|
| Diagnóstico del entorno | `npm run mvp:diagnostico` | `pwsh -File scripts/ops/instalar-mvp.ps1 -Accion Diagnostico` |
| Instalar (Demo) | `npm run mvp:instalar` | `pwsh -File scripts/ops/instalar-mvp.ps1 -Accion Instalar -Modo Demo` |
| Instalar (Desarrollo) | `npm run mvp:instalar:dev` | `pwsh -File scripts/ops/instalar-mvp.ps1 -Accion Instalar -Modo Desarrollo` |
| Actualizar dependencias y BD | `npm run mvp:actualizar` | `pwsh -File scripts/ops/instalar-mvp.ps1 -Accion Actualizar` |
| Iniciar servicios | `npm run mvp:iniciar` | `pwsh -File scripts/ops/instalar-mvp.ps1 -Accion Iniciar` |
| Detener servicios | `npm run mvp:detener` | `pwsh -File scripts/ops/instalar-mvp.ps1 -Accion Detener` |
| Estado ECO-02 | `npm run ops:estado` | `pwsh -File scripts/ops/operar.ps1 -Accion Estado` |
| Escaneo de secretos (ECO-02) | `npm run ops:seguridad` | `pwsh -File scripts/ops/operar.ps1 -Accion Seguridad` |

### Alternar entre Demostración y Desarrollo
Detenga siempre el entorno activo antes de cambiar de modo, ya que ambos utilizan los puertos `3001` y `5173`:

```powershell
# Detener servicios activos
npm run mvp:detener
# (Si se iniciaron con ECO-02: pwsh -File scripts/ops/operar.ps1 -Accion Detener -Autorizado)

# Cambiar a Demostración (traceflow_demo, GitHub mock)
npm run mvp:iniciar

# Cambiar a Desarrollo (traceflow_mvp_dev, GitHub según backend/.env)
pwsh -File scripts/ops/instalar-mvp.ps1 -Accion Iniciar -Modo Desarrollo
# (O en solo lectura con GitHub live: pwsh -File scripts/ops/operar.ps1 -Accion Iniciar -GitHubLive -Autorizado)

# Verificar estado de PostgreSQL 17, backend y frontend
npm run ops:estado
```

### Recuperación en Desarrollo desde respaldo privado `.dump`
```powershell
pwsh -File scripts/ops/instalar-mvp.ps1 -Accion Instalar -Modo Desarrollo `
  -BackupDump "C:\RutaPrivada\traceflow_mvp_dev.dump" `
  -BackupSha256 "<SHA256_ESPERADO>"
```
*(Solo restaura si `traceflow_mvp_dev` es nueva o está vacía).*

### Restablecimiento de contraseñas y sesiones DEMO en base descartable de pruebas
Para unificar las contraseñas `DEMO-01` con sal Argon2id nueva y **revocar todas las sesiones previas** (restringido a `ALLOWED_DISPOSABLE_DATABASES`, ej. `traceflow_cert`; bloqueado en `traceflow_mvp_dev` y remotos):
```powershell
cd backend
npx tsx src/scripts/provision-demo.ts --reset-passwords
```

---

## 4. Configuración PostgreSQL 17 (`:5433`) y separación de bases

| Base de datos | Modo / Propósito | GitHub por defecto | Regla de protección |
|---|---|---|---|
| `traceflow_demo` | **Demo** (evaluación manual del equipo) | `mock` (`ALLOW_MOCK_GITHUB=true`) | Independiente; conserva datos entre reinicios |
| `traceflow_mvp_dev` | **Desarrollo** (continuidad del repositorio) | Configurable (`mock` o `live` lectura) | Excluida de resets destructivos y `--reset-passwords` |
| `traceflow_cert` | **CERT** (suites físicas automatizadas) | `mock` | Recreable únicamente bajo guardas y lock consultivo de `operar.ps1` |

El rol aplicativo `traceflow_app` opera con mínimo privilegio (`NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`), sin `DELETE` en tablas protegidas (`audit_log`, `project_methodology_snapshot`, `project_planning_revision`, `project_team_revision`, `project_deliverables_revision`, `project_github_config_revision`).

---

## 5. URLs, perfiles DEMO, permisos y custodia privada

- **Aplicación Web (Frontend SPA):** `http://localhost:5173`
- **API REST (Backend NestJS):** `http://127.0.0.1:3001/api/v1` (Salud: `GET /api/v1/health`)
- **Archivos privados locales con credenciales generadas:**
  - `$env:LOCALAPPDATA\TraceFlow\privado\credenciales.env`
  - `docs/evidence/mvp-h01/DEMO_ACCOUNTS.local.md` *(excluido por `.gitignore`, tabla con correo, contraseña local, perfil y responsabilidad)*

| Perfil | Correo institucional | Rol canónico | Alcance y permisos clave |
|---|---|---|---|
| `PU-01` | `usuario@exodo.pe` | Solicitante | Registro y subsanación de RFCs; miembro elegible de equipo |
| `PU-02` | `analistarequerimientos@exodo.pe` | Analista / Gestor SCM | Validación RFC, doble llave, lectura de proyectos asignados (no crea proyectos) |
| `PU-03` | `arquitecto@exodo.pe` | Arquitecto de Software | Análisis de impacto técnico, doble llave, lectura de proyectos asignados |
| `PU-04` | `ccb@exodo.pe` | Comité CCB | Deliberación colegiada y votación en cambios |
| `PU-05` | `bibliotecario@exodo.pe` | Bibliotecario SCM | Custodia de bibliotecas, locks y líneas base |
| `PU-06` | `desarrollador@exodo.pe` | Desarrollador | Implementación técnica en proyectos asignados |
| `PU-07` | `qa@exodo.pe` | Responsable QA | Certificación de conformidad y pruebas |
| `PU-08` | `admin@exodo.pe` | Administrador del Sistema | Exclusivo `/admin/users`, organizaciones, invitaciones y autorización `PU-09` (sin proyectos/SCM) |
| `PU-09` | `jefeproyecto@exodo.pe` | Jefe de Proyecto | `can_create_projects = true`; crea proyectos y dirige las 4 fases de inicialización |

---

## 6. Guion detallado de demostración (`PU-08` → `PU-09`)

1. **Inicio de Administrador (`PU-08`):**
   - Ingresar en `http://localhost:5173/login` con `admin@exodo.pe` y la contraseña custodiada en `DEMO_ACCOUNTS.local.md`.
   - Verificar acceso exclusivo a `/admin/users` y ausencia de vistas operativas de proyectos o RFCs (SoD).
2. **Registro y autorización del Jefe de Proyecto (`PU-09`):**
   - En `/admin/users`, consultar cuentas registradas (`USR-001..USR-013`) o crear un nuevo usuario.
   - Localizar a `jefeproyecto@exodo.pe` (`PU-09`), comprobar que cuenta con autorización `can_create_projects = true` (opcionalmente revocar y volver a autorizar para verificar control en vivo).
   - Cerrar sesión.
3. **Creación del proyecto (`PU-09`):**
   - Iniciar sesión con `jefeproyecto@exodo.pe` (`PU-09`).
   - Ir a `/projects` → **Nuevo proyecto** (`/projects/new`).
   - Completar organización (`ORG-EXODO`), código (ej. `PRJ-DEMO-01`), clave, nombre y cliente; guardar en estado `BORRADOR`.
4. **Las cuatro fases de configuración (`/projects/:id/setup`):**
   - **Fase 1 — Equipo, roles y RACI (`?paso=2`):** En *Candidatos*, seleccionar integrantes (históricos `USR-001..USR-004` y/o registrados por administración), abrir *Roles y RACI*, asignar perfiles (`PU-01..PU-07`), responsabilidades, vinculación RACI/actividades (o descripción sin metodología), **Guardar borrador** y **Confirmar equipo**.
   - **Fase 2 — Metodología y planificación (`?paso=3` o raíz `/setup`):** Elegir una de las 5 plantillas MIMCP (`CASCADA`, `SCRUM`, `SCRUMBAN`, `DEVSECOPS`, `SDD`), generar vista previa determinista, **Confirmar metodología**, revisar/ajustar el cronograma WBS/Gantt y confirmar planificación.
   - **Fase 3 — Entregables y ECS candidatos (`?paso=4`):** Revisar el directorio consolidado, abrir *Configurar entregables y ECS*, aplicar sugerencias MIMCP o asociar ECS candidatos/oficiales, guardar borrador y confirmar entregables.
   - **Fase 4 — Configuración Git (`?paso=github`):** Consultar diagnóstico (`MOCK` en Demo), explorar directorio simulado (`exodo-org`, 6 repositorios), abrir *Configuración y vinculación Git*, ajustar estrategia/ramas y guardar borrador (la acreditación operativa real queda reservada para modo `live` con `contents:write`).

---

## 7. Matriz de módulos y casos de uso (SRS / SAD / Código)

Referencias normativas: [SRS](docs/FD03-EPIS-Informe_SRS.md), [SAD Final](docs/SAD_FINAL.md), [Inventario Funcional](docs/INVENTARIO_FUNCIONAL_MVP.md) y rutas reales en [AppRouter.tsx](prototype/src/routes/AppRouter.tsx) y [app.module.ts](backend/src/app.module.ts).

| Módulo / Dominio | Casos de Uso | Estado real en el MVP | Evidencia en código y base de datos |
|---|---|---|---|
| **Salud y Diagnóstico** | Infraestructura | **Implementado** | `HealthModule` (`GET /api/v1/health`) conectado a PG 17 |
| **Identidad y Sesiones** | `CU-01` (auth) | **Implementado** | `AuthModule` (`/login`, Argon2id, `user_session`, cookie `HttpOnly`, 9 perfiles) |
| **Administración Global** | `CU-01` (CRUD) | **Implementado** | `UsersModule` (`/admin/users`, roles, `can_create_projects`, `user_invitation` local sin SMTP) |
| **Organizaciones** | `CU-31` | **Implementado** | `OrganizationsModule` (`organization`, `organization_member`, aislamiento `DA-06`) |
| **Proyectos e Inicialización** | `CU-02`, `CU-03`, `CU-34` | **Implementado** | `ProjectsModule`, `MethodologySetupView`, `ProjectCreateWizard` (`BORRADOR`, equipo, MIMCP, planificación, entregables) |
| **Integración GitHub** | `CU-33`, `CU-32` | **Parcial** | `GitHubModule`: diagnóstico, directorio y borrador Git implementados; vinculación `live` requiere `contents:write` + rama publicada |
| **Webhooks y Sync Git** | `CU-24`, `CU-25` | **Parcial (Backend)** | `GitHubWebhook` (HMAC, `claim_token`, `config_item_path_history`) implementado en backend/BD; pendiente UI y exposición pública |
| **Activación de Proyecto** | `CU-35` | **Pendiente** | Transición `BORRADOR -> ACTIVO` (`POST /projects/:id/activate`, `H02-C.3`) |
| **Registro de RFC** | `CU-04` | **Parcial** | `RfcsModule` (`GET/POST /rfcs`) operativo en BD/UI; condicionado por `DA-04` (proyecto `ACTIVO` + GitHub validado) |
| **Flujo RFC (Validación / Impacto / Doble Llave / CCB)** | `CU-04.1`, `CU-05`, `CU-06`, `CU-07`, `CU-30` | **Parcial (Prototipo)** | Vistas completas en `prototype/src/features/rfcs/` (`localStorage`/mock) + tablas/triggers en BD; faltan endpoints REST |
| **Órdenes de Cambio (ECN)** | `CU-08`, `CU-22` | **Pendiente** | Tabla `change_order` en BD; ruta `/ecns` en `ScreenPlaceholder` |
| **Catálogo y Versiones ECS** | `CU-09`, `CU-13`, `CU-26` | **Pendiente** | Tablas `config_item`, `ecs_version` y lectura básica; rutas `/ecs*` en `ScreenPlaceholder` |
| **Bibliotecas y Bloqueos SCM** | `CU-10..12`, `CU-14`, `CU-15` | **Pendiente** | Tabla `sync_lock` en BD; ruta `/scm/operations` en `ScreenPlaceholder` |
| **Calidad QA y UAT** | `CU-16..19`, `CU-29` | **Pendiente** | Tablas `qa_certification`, `uat_acceptance` en BD; rutas `/qa/*` y `/rfcs/:id/uat` en `ScreenPlaceholder` |
| **Líneas Base y Rollback** | `CU-20`, `CU-21` | **Pendiente** | Tablas `baseline`, `baseline_item` y triggers en BD; ruta `/baselines` en `ScreenPlaceholder` |
| **Mesa de Incidencias** | `CU-23..25` | **Pendiente** | Tabla `incident_ticket` en BD; rutas `/incidents*` en `ScreenPlaceholder` |
| **Auditoría y Reportes** | `CU-27`, `CU-28` | **Parcial** | Escritura inmutable SHA-256 real (`AuditService` -> `append_audit_log()`); lectura UI `/audit` y `/reports` en `ScreenPlaceholder` |

---

## 8. Alcance técnico: MIMCP, planificación, RACI, entregables, ECS y GitHub

- **Motor MIMCP:** Catálogo persistido e inmutable de **5 metodologías** (`CASCADA`, `SCRUM`, `SCRUMBAN`, `DEVSECOPS`, `SDD`) en `traceflow.methodology_template`, con generación determinista de cronogramas (fases secuenciales o concurrentes, sprints, hitos, WBS, hash SHA-256) y snapshots versionados append-only (`project_methodology_snapshot`).
- **Planificación:** Cronograma visual Gantt semanal/mensual, dependencias fin-a-inicio, validaciones de calendario, deshacer/restaurar y versiones confirmadas (`project_planning_revision`).
- **Equipo y RACI:** Selección de candidatos por organización, validación de perfiles efectivos (`PU-01..PU-07`), reglas SoD (bloqueo de `PU-08`, `PU-06+PU-07`, autoevaluación `PU-01`), invitaciones `PENDING` sin envío externo, cobertura RACI (`R/A/C/I`) y soporte con o sin metodología (`project_team_revision`).
- **Entregables y ECS:** Directorio consolidado de entregables obligatorios/opcionales, sugerencias de ECS candidatos MIMCP, detección de duplicidades de código/ruta y versiones inmutables (`project_deliverables_revision`).
- **Integración GitHub:** En **Demo**, opera `MockGitHubApiClient` (`exodo-org`, 6 repositorios de prueba, permisos simulados y bloqueo intencional de acreditación operativa real para evitar falsos positivos). En **Desarrollo**, la conexión `live` realiza consultas reales de solo lectura vía JWT RS256 sin fallback silencioso a mock.

---

## 9. Solución de problemas, checklist de pruebas y plantilla de incidencias

### Solución de problemas frecuentes
- **Puerto `5433` cerrado o PostgreSQL escuchando en `5432`:** Ajustar `port = 5433` y `listen_addresses = '127.0.0.1, ::1'` en el `postgresql.conf` de PostgreSQL 17 y reiniciar `postgresql-x64-17` como Administrador. No tocar `5432`.
- **Falta `pwsh`:** Instalar PowerShell 7+ (`winget install Microsoft.PowerShell`).
- **Política PowerShell bloquea scripts:** Ejecutar `Unblock-File scripts\ops\*.ps1`.
- **Puertos `3001` o `5173` ocupados:** Ejecutar `npm run mvp:detener` (o `pwsh -File scripts/ops/operar.ps1 -Accion Detener -Autorizado`).
- **Error `28P01` al autenticar `traceflow_app`:** Reejecutar `instalar-mvp.ps1` con `-SyncAppRolePassword` o verificar `DATABASE_URL` en `backend/.env`.
- **Contraseña DEMO desconocida en entorno de pruebas:** Revisar `docs/evidence/mvp-h01/DEMO_ACCOUNTS.local.md` o restablecer con `npx tsx src/scripts/provision-demo.ts --reset-passwords` sobre base descartable.

### Checklist de pruebas manuales (`QA`)
- [ ] `npm run mvp:diagnostico` reporta `PuertoObjetivoActivo: true`, `HealthOk: true` y `5432` intacto.
- [ ] `PU-08` (`admin@exodo.pe`) accede a `/admin/users`, crea usuario y gestiona `can_create_projects` de `PU-09`, con bloqueo en `/projects`.
- [ ] `PU-09` (`jefeproyecto@exodo.pe`) crea un proyecto en `BORRADOR`.
- [ ] Fase Equipo (`?paso=2`): selecciona candidatos históricos (`USR-001..USR-004`) y nuevos, configura roles/RACI, guarda borrador, recarga y confirma.
- [ ] Fase Metodología (`?paso=3`): previsualiza y confirma plantilla MIMCP, edita planificación y confirma.
- [ ] Fase Entregables (`?paso=4`): vincula ECS candidatos y confirma.
- [ ] Fase GitHub (`?paso=github`): verifica diagnóstico/directorio simulado y guarda borrador de ramas.

### Plantilla de reporte de incidencias
```markdown
## Incidencia QA-MVP-DEF-XXX
- **Fecha y Evaluador:** YYYY-MM-DD | <Nombre / Perfil usado>
- **Base / Commit:** `traceflow_demo` | `<git rev-parse --short HEAD>`
- **Ruta / Acción:** `<URL o endpoint afectado>`
- **Comportamiento observado:** `<Mensaje exacto de UI/API y código HTTP>`
- **Comportamiento esperado:** `<Según manual / regla RBAC-SoD>`
- **Pasos para reproducir:**
  1. ...
  2. ...
- **Evidencia:** `<Captura o log sin credenciales ni tokens>`
```
