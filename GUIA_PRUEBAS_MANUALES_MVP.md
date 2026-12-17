# TraceFlow SCM — Guía de Pruebas Manuales y Presentación del MVP (Entorno DEV)

> [!IMPORTANT]
> **Documento operativo de QA Manual (Fases 0 a IV implementadas · 44/69 · 63.8%).**
>
> Esta guía **no contiene contraseñas, tokens, claves PEM ni secretos**. Las credenciales de acceso locales permanecen bajo custodia privada en `%LOCALAPPDATA%\TraceFlow\privado\credenciales.env` (exclusivo del titular Windows).
>
> Este documento prepara la ejecución de **Fase V (`QA-01`..`QA-07`)**; ninguna tarea QA se considera cerrada hasta ejecutar este recorrido y registrar sus resultados.

---

## 1. Prerrequisitos y Arranque Correcto en DEV (`traceflow_mvp_dev`)

### 1.1 Verificación previa del entorno

1. Verificar estado de PostgreSQL 17 (`127.0.0.1:5433`, nunca `5432`), backend (`3001`) y frontend (`5173`):
   ```powershell
   npm run ops:estado
   ```
2. Confirmar que el API responde conectado a PostgreSQL y con los módulos de Fase III/IV activos (debe responder `401 Unauthorized` al consultar `/api/v1/ecns` sin sesión; si devuelve `404`, el proceso backend en ejecución es antiguo y requiere reinicio):
   ```powershell
   Invoke-RestMethod http://127.0.0.1:3001/api/v1/health
   try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:3001/api/v1/ecns } catch { $_.Exception.Response.StatusCode.value__ }
   ```
3. Confirmar que la aplicación apunta exclusivamente a `traceflow_mvp_dev` en modo API:
   - Frontend (`prototype/.env.local`): `VITE_SERVICE_MODE=api` y `VITE_API_BASE_URL=http://localhost:3001/api/v1`.
   - Backend (`backend/.env`): `DATABASE_MODE=postgres`, `DATABASE_URL` hacia `127.0.0.1:5433/traceflow_mvp_dev` con rol `traceflow_app`, `GITHUB_CLIENT_MODE=live`, `ALLOW_MOCK_GITHUB=false`.

### 1.2 Reinicio o inicio controlado en modo DEV (lectura/escritura)

> [!WARNING]
> **No confundir comandos de arranque:**
> - `npm run mvp:iniciar` usa por defecto `-Modo Demo` (`traceflow_demo`), **no** `traceflow_mvp_dev`.
> - `operar.ps1 -Accion Iniciar` fuerza PostgreSQL en **solo lectura** (`default_transaction_read_only=on`), bloqueando escrituras de prueba manual.
> - Para pruebas manuales completas en **DEV (`traceflow_mvp_dev`)** con GitHub `live` y escritura permitida, utilice **`instalar-mvp.ps1` con `-Modo Desarrollo -GitHubLive`** previa compilación de `backend/`.

```powershell
# 1. Compilar backend si hubo cambios recientes
npm --prefix backend run build

# 2. Detener procesos anteriores y levantar DEV + Frontend en modo API + GitHub Live
npm run mvp:detener
pwsh -NoProfile -File scripts/ops/instalar-mvp.ps1 -Accion Iniciar -Modo Desarrollo -GitHubLive
```

Acceso navegador: **http://localhost:5173** (API en `http://localhost:3001/api/v1`).

### 1.3 Operación controlada de Webhook GitHub (`ngrok` + proxy restringido)

Si la demostración en vivo requiere `RN-12` (`OPERATIONAL_LIVE` en `POST /api/v1/github/webhook`), utilice únicamente el script reproducible de túnel restringido (previa autorización expresa):

```powershell
# Diagnóstico / previsualización sin abrir túnel
pwsh -NoProfile -File scripts/ops/dev-webhook-tunnel.ps1 -Accion Estado
pwsh -NoProfile -File scripts/ops/dev-webhook-tunnel.ps1 -Accion Iniciar -Plan

# Inicio autorizado (requiere backend 3001 activo y GITHUB_WEBHOOK_SECRET configurado en backend/.env)
pwsh -NoProfile -File scripts/ops/dev-webhook-tunnel.ps1 -Accion Iniciar -Autorizado

# Detención al finalizar la sesión
pwsh -NoProfile -File scripts/ops/dev-webhook-tunnel.ps1 -Accion Detener -Autorizado
```

Este mecanismo expone exclusivamente `https://stool-stubborn-backer.ngrok-free.dev/api/v1/github/webhook` (`POST` ≤ 1 MiB vía `127.0.0.1:3228 -> 127.0.0.1:3001`), bloquea `GET`/rutas ajenas (`405`/`404`) y desactiva la inspección de payloads (`--inspect=false`, `web_addr: false`, `inspect_db_size: -1`).

### 1.4 Requisitos previos y estado real en `DEV`

1. **Servicios DEV activos:** Backend (`127.0.0.1:3001`) y Frontend (`localhost:5173`) iniciados en `-Modo Desarrollo -GitHubLive` (§1.2) apuntando exclusivamente a `traceflow_mvp_dev` en lectura/escritura.
2. **Privilegios de Líneas Base `CU-20` (`baseline` / `baseline_item`):** En `traceflow_mvp_dev`, la migración `202612160001_gcs_baseline_app_grants.sql` ya fue aplicada (`INSERT, SELECT, UPDATE` sin `DELETE` en `baseline`, e `INSERT, SELECT` sin `UPDATE`/`DELETE` en `baseline_item`) manteniendo activos `trg_baseline_frozen_guard` y `trg_baseline_item_frozen_guard`.
3. **Credenciales DEV definitivas:** Las `13` cuentas activas (`USR-001..USR-004` fundadores y `USR-005..USR-013` evaluación) están habilitadas con hash Argon2id definitivo almacenado exclusivamente en custodia privada (`%LOCALAPPDATA%\TraceFlow\privado\dev-credenciales.env`, variable `DEV_SHARED_PASSWORD`).
4. **Estado GitHub DEV:** Instalación `187993171` revalidada con `contents: write`; rama dedicada `dev-update-ref-20261216` acreditada (`UPDATE_REF`) y confirmada en la revisión `v2` de `PRJ-H02A-OI44A` (preservando intacta `v1` y las ramas permanentes). Para activar `RN-12` (`OPERATIONAL_LIVE`) únicamente falta guardar la URL de ngrok y el secreto privado en Settings de `TraceFlow-SCM-Dev` en GitHub.

---

## 2. Perfiles, Cuentas de Prueba y Segregación de Funciones (SoD)

Organización activa de prueba: **`ORG-EXODO`** (`ÉXODO S.A.C.`).

Las contraseñas locales nunca se publican ni versionan. En **`DEV` (`traceflow_mvp_dev`)** se consultan exclusivamente en `%LOCALAPPDATA%\TraceFlow\privado\dev-credenciales.env` (`DEV_SHARED_PASSWORD`); en `DEMO` permanecen aisladas en `%LOCALAPPDATA%\TraceFlow\privado\credenciales.env`.

### Cuentas de evaluación canónicas (`PU-01..PU-09`)

| Perfil | Código Interno | Correo de Acceso | Rol Funcional en el MVP | Responsabilidad Principal | Restricciones SoD / Alcance | Estado |
|---|---|---|---|---|---|---|
| **PU-01** | `USR-006` | `usuario@exodo.pe` | Solicitante | Registrar RFC, subsanar observaciones, desistir, aprobar/rechazar UAT (`CU-29`). | No evalúa impacto, no vota CCB, no aprueba QA, no crea proyectos. | `ACTIVE` |
| **PU-02** | `USR-007` | `analistarequerimientos@exodo.pe` | Analista / Gestor SCM | Admitir/observar/desestimar RFC (`CU-05`), 1ra firma Doble Llave (`CU-30`), emitir ECN (`CU-08`). | No crea proyectos (`!PU-09`). Doble Llave exige persona física distinta a `PU-03`. | `ACTIVE` |
| **PU-03** | `USR-008` | `arquitecto@exodo.pe` | Arquitecto de Software | Análisis Técnico de Impacto (`CU-06`), clasificación Menor/Mayor, 2da firma Doble Llave (`CU-30`). | `SoD-01`: no evalúa RFC donde sea propietario o desarrollador. | `ACTIVE` |
| **PU-04** | `USR-009` | `ccb@exodo.pe` | Comité CCB | Deliberación colegiada, votación y resolución de RFC `CAMBIO_MAYOR` (`CU-07`), emitir ECN (`CU-08`). | Voto único inmutable por sesión CCB; no ejecuta Check-In/QA. | `ACTIVE` |
| **PU-05** | `USR-010` | `bibliotecario@exodo.pe` | Bibliotecario SCM | Gestión ECS (`/projects/:id/ecs`), Check-Out (`TRABAJO` + `sync_lock`), Check-In (`MAESTRA`), Rollback (`RN-08`), Líneas Base (`CU-20`). | Único custodio de promociones a `MAESTRA` y congelamiento `CONGELADA`. | `ACTIVE` |
| **PU-06** | `USR-011` | `desarrollador@exodo.pe` | Desarrollador | Implementar cambio autorizado en `TRABAJO`, registrar commit SHA / rama y enviar a QA (`CU-14`). | Solo sobre ECN asignada; no se auto-certifica en QA ni hace Check-In. | `ACTIVE` |
| **PU-07** | `USR-012` | `qa@exodo.pe` | Responsable de Calidad (QA) | Certificación técnica (`CU-17`): aprobar `CONFORME` o retornar `NO_CONFORME` / rollback. | `SoD-02`: no puede certificar ECN si implementó o creó la RFC. | `ACTIVE` |
| **PU-08** | `USR-005` | `admin@exodo.pe` | Administrador del Sistema | Gestión global `/admin/users`, organizaciones, invitaciones y autorización `can_create_projects`. | Sin acceso operativo a proyectos SCM, ECS, RFC ni ECN (`403`). | `ACTIVE` |
| **PU-09** | `USR-013` | `jefeproyecto@exodo.pe` | Jefe de Proyecto (`can_create_projects=true`) | Crear proyectos (`BORRADOR`), configurar equipo/metodología/entregables/GitHub y ejecutar Activación SCM (`ACTIVO`). | Requiere membresía activa `ORG-EXODO` y responsabilidad sobre el proyecto. | `ACTIVE` |

### Cuentas fundadoras e históricas en `ORG-EXODO`

| Código Interno | Nombre | Correo | Perfiles | Membresía / Alcance | Estado |
|---|---|---|---|---|---|
| `USR-001` | Joan Cristian Medina Quispe | `jmedina@exodo.pe` | `PU-02 (P)`, `PU-01`, `PU-09` (`can_create_projects=true`) | `ORG-EXODO:OWNER` · 3 proyectos asignados | `ACTIVE` |
| `USR-002` | Renzo Antonio Antayhua Mamani | `rantayhua@exodo.pe` | `PU-03 (P)`, `PU-06` | `ORG-EXODO:MEMBER` · 3 proyectos asignados | `ACTIVE` |
| `USR-003` | Augusto Joaquin Rivera Muñoz | `arivera@exodo.pe` | `PU-05 (P)`, `PU-07` | `ORG-EXODO:MEMBER` · 3 proyectos asignados | `ACTIVE` |
| `USR-004` | Renzo Fernando Loyola Vilca Choque | `rloyola@exodo.pe` | `PU-04 (P)` | `ORG-EXODO:MEMBER` · 2 proyectos asignados | `ACTIVE` |
| `USR-014..USR-020` | Cuentas sintéticas E2E `MI04` | `mi04.e2e.*@exodo.pe` | Históricas sin acceso operativo | Conservadas suspendidas para integridad referencial | `SUSPENDED` |

> [!NOTE]
> En `traceflow_mvp_dev`, el proyecto piloto **`PRJ-INV-001`** (`Sistema de Gestión de Inventarios`) ya se encuentra **`ACTIVO`** con acreditación **`DA-04`**, integración live `JMedina255/Sistema_Gestion_Inventarios` (`v7`, `OPERATIONAL_LIVE`) y equipo `USR-001`, `USR-006..USR-012` asignado. Para nuevos proyectos creados en DEV, **`PU-09`** (`USR-013` o `USR-001`) debe asignar a `USR-006..USR-012` en el Paso 2 antes de activar.

---

## 3. Catálogo de Rutas Funcionales Implementadas

| Módulo | Ruta SPA | Perfiles Permitidos | Estado Actual |
|---|---|---|---|
| **Acceso** | `/login` | Público | Operativa (Modo API, selector multirol post-login) |
| **Tablero** | `/dashboard` | Todos (`PU-01..PU-09`) | Operativa (adaptativa según perfil activo) |
| **Administración** | `/admin/users` | Exclusivo `PU-08` | Operativa (usuarios, roles, `can_create_projects`, orgs, invitaciones) |
| **Proyectos** | `/projects`, `/projects/new`, `/projects/:projectId` | `PU-02..PU-05, PU-08*, PU-09` (`/new` exclusivo `PU-09`) | Operativa |
| **Configuración y Activación** | `/projects/:projectId/setup`, `?paso=2`, `?paso=4`, `?paso=github`, `?paso=activar` | `PU-09` responsable | Operativa |
| **Gestión ECS y Líneas Base** | `/projects/:projectId/ecs`, `/ecs`, `/baselines` | `PU-02, PU-03, PU-04, PU-05, PU-06, PU-07, PU-09` (`/baselines` exclusivo `PU-05`) | Operativa (`202612160001` aplicada en DEV con inmutabilidad `CU-20` activa) |
| **Bandeja y Expediente RFC** | `/rfcs`, `/rfcs/new`, `/rfcs/:rfcId`, `/rfcs/:rfcId/edit` | Contextual (`PU-01` para `/new` y `/edit`) | Operativa |
| **Evaluación y Autorización RFC** | `/rfcs/:rfcId/impact-analysis`, `/rfcs/:rfcId/minor-approval`, `/rfcs/:rfcId/ccb-deliberation` | `PU-03` impacto; `PU-02`/`PU-03` doble llave; `PU-04` CCB | Operativa |
| **Órdenes ECN y Operación SCM** | `/ecns`, `/scm/operations`, `/ecns/:ecnId` | `PU-02, PU-04, PU-05, PU-06, PU-07` (`/scm/operations` `PU-05`) | Operativa |
| **QA y UAT de Cierre** | `/qa/validation/:rfcId`, `/rfcs/:rfcId/uat` | `PU-07` QA; `PU-01` UAT | Operativa |
| **Fases Futuras (No implementadas aún)** | `/incidents`, `/incidents/:incidentId`, `/audit`, `/reports` | `PU-01/PU-02` incidencias; `PU-02/PU-04/PU-05` auditoría/reportes | Placeholder (`ScreenPlaceholder` reservado para Fase VI+) |

---

## 4. Guion de Pruebas Manuales y Flujos de Presentación

### Flujo de Presentación 1 — Creación, Configuración y Activación del Proyecto (`PU-09`)

1. **Login (`PU-09`):** Ingresar en `/login` con `jefeproyecto@exodo.pe` (`USR-013`, contraseña en `dev-credenciales.env`).
   - *Resultado esperado:* Redirección a `/dashboard`, selector de proyecto disponible y acceso a `Nuevo Proyecto`.
2. **Registro inicial (`/projects/new`) o reanudación piloto (`/projects/PRJ-H02A-OI44A/setup`):** Crear proyecto (ej. `PRJ-QA-DEMO`, organización `ÉXODO S.A.C.`) o abrir el piloto `PRJ-H02A-OI44A` (que ya cuenta con integración GitHub `v2` aprobada sobre `dev-update-ref-20261216`).
   - *Resultado esperado:* Proyecto en estado `BORRADOR` y asistente abierto en `/projects/:projectId/setup`.
3. **Paso 2 — Equipo y RACI (`?paso=2`):** Asignar a `USR-006` (`PU-01`), `USR-007` (`PU-02`), `USR-008` (`PU-03`), `USR-009` (`PU-04`), `USR-010` (`PU-05`), `USR-011` (`PU-06`), `USR-012` (`PU-07`). Cuando un candidato tenga un único perfil operativo elegible, el asistente propone automáticamente ese rol en el borrador temporal (sujeto a confirmación manual mediante **Guardar borrador** / **Confirmar equipo**).
   - *Resultado esperado:* Asignaciones activas persistidas y revisión de equipo confirmada.
4. **Paso 3 — Metodología y Planificación (`/setup`):** Elegir plantilla activa (`CASCADA` o `SCRUM`), previsualizar WBS/Gantt y confirmar snapshot (**Confirmar Plan Metodológico**).
   - *Resultado esperado:* Snapshot metodológico inmutable generado y persistente al recargar.
5. **Paso 4 — Entregables y RACI (`?paso=4`):** Definir entregables obligatorios de compuerta/línea base y ECS candidatos con prefijos válidos; confirmar revisión de entregables.
   - *Resultado esperado:* Entregables y ECS candidatos en estado confirmado (diferenciados visualmente de GitHub y Activación Final).
6. **Paso 5 — Integración GitHub (`?paso=github`):** Diferencia acciones de **Administrador GitHub / Organización (Owner/Admin)** (instalar app, permisos, webhook y registro de instalación `187993171`) y de **Jefe de Proyecto (`PU-09`)** (catálogo, ramas y confirmación operativa). Al pulsar **Revalidar configuración**, el catálogo de ramas y la vista previa se refrescan sin depender de `Ctrl+F5`. En `Eventos y Webhooks`, las entregas muestran explícitamente si acreditan **`RN-12`** (`PROCESSED` real `push`/`pull_request` con correlación distinta de `NONE`) o son **`Solo auditoría`**.
   - *Resultado esperado:* Vínculo `VALIDATED` con `UPDATE_REF` vigente; una rama sin acreditación o una entrega `ping`/`NONE` no acreditan indebidamente `RN-12`.
7. **Paso 6 — Activación Formal SCM (`?paso=activar`):** Verificar matriz de 7 requisitos (`equipo`, `metodología`, `planificación`, `entregables`, `GitHub`, `ramas`, `webhook RN-12`) y pulsar **Activar Proyecto SCM**. Ante un timeout transitorio en consulta remota GitHub tras activar, la vista informa disponibilidad temporal remota sin confundirla con pérdida de `DA-04`; ante rechazo remoto (`401/403/404`) o pérdida real de precondición marca bloqueo operativo.
   - *Resultado esperado:* Transición a `ACTIVO`, persistencia de `DA-04`, indicadores y navegación contextual directa hacia **`ECS`**, **`Órdenes ECN`** y **`RFC`**.

---

### Flujo de Presentación 2 — Gestión de Configuración, Líneas Base y Trazabilidad (`PU-05` / `PU-09`)

1. **Inventario ECS (`/projects/:projectId/ecs`):** Ingresar con `bibliotecario@exodo.pe` (`USR-010`).
   - *Resultado esperado:* Inventario real desde PostgreSQL agrupado por librería (`TRABAJO`, `SOPORTE`, `MAESTRA`, `Bloqueados`) y matriz de permisos internos SCM separada explícitamente de los permisos GitHub.
2. **Registro y Vinculación a Recurso GitHub (`CU-09`):** Crear un nuevo ECS (ej. `ECS-API-AUTH`) o editar metadatos y usar `EcsGitHubResourcePicker` para asociar ruta y rama del repositorio vinculado.
   - *Resultado esperado:* Persistencia tras `F5`, historial `MOVE` en ficha del ECS, comparación visible entre `Versión Registrada`, `Versión Autorizada` y `Último Commit Remoto` (solo lectura), y bloqueo `403` ante edición directa de versión o librería sin RFC.
3. **Comparador de Versiones (pestaña `Comparar`):** Comparar ramas o commits del repositorio vinculado pulsando **Comparar**.
   - *Resultado esperado:* Diferenciación `added`, `modified`, `removed`, `renamed` sin auto-autorizar versiones ECS.
4. **Líneas Base Congeladas (`/baselines` o pestaña `Líneas Base`, `CU-20`):** Crear línea base seleccionando al menos un ECS con versión `COMMITTED` en `MAESTRA`/`SOPORTE`.
   - *Resultado esperado:* Creación y congelamiento `CONGELADA` de la línea base (privilegios `202612160001` activos en DEV), inmutabilidad protegida por triggers PostgreSQL y rechazo ante ECS sin versión formal autorizada.
5. **Trazabilidad Bidireccional (pestaña `Trazabilidad`):** Inspeccionar la relación completa `ECS ↔ Línea Base ↔ RFC ↔ ECN ↔ GitHub ↔ Auditoría SHA-256` y navegar desde el ECS hacia la RFC/ECN (y viceversa).
   - *Resultado esperado:* Enlaces bidireccionales consistentes con recarga persistente y aislamiento `DA-06`.

---

### Flujo de Presentación 3 — Control de Cambios Integral RFC / ECN (`PU-01..PU-07`)

#### 3A. RFC de Cambio Menor y Doble Llave (`PU-01`, `PU-02`, `PU-03`)

1. **Radicación (`PU-01`, `/rfcs/new`):** Ingresar con `usuario@exodo.pe` (`USR-006`), seleccionar proyecto `ACTIVO` y un ECS real, completar título, justificación y prioridad **Media/Baja**, y enviar.
   - *Resultado esperado:* Creación de RFC en estado `REGISTRADA` con redirección a `/rfcs/:rfcId`.
2. **Observación y Subsanación (`PU-02` → `PU-01`):** Con `analistarequerimientos@exodo.pe` (`USR-007`), usar **Observar** (`EN_SUBSANACION`). Ingresar luego con `PU-01` en `/rfcs/:rfcId/edit`, corregir descripción y **Reenviar** (`RESUBMIT`).
   - *Resultado esperado:* Transiciones `REGISTRADA -> EN_SUBSANACION -> REGISTRADA` persistentes tras recargar.
3. **Admisión (`PU-02`):** Admitir la RFC (`CLASIFICADA`).
   - *Resultado esperado:* RFC lista para análisis técnico; bloqueo de botones de aprobación temprana.
4. **Análisis Técnico de Impacto (`PU-03`, `/rfcs/:rfcId/impact-analysis`):** Ingresar con `arquitecto@exodo.pe` (`USR-008`), seleccionar ECS afectados, esfuerzo, riesgo y clasificación **`CAMBIO_MENOR`**, y guardar informe.
   - *Resultado esperado:* Registro en `impact_assessment` y estado `EN_EVALUACION`.
5. **Doble Llave (`PU-02` + `PU-03`, `/rfcs/:rfcId/minor-approval`):**
   - Firma 1: `USR-007` (`PU-02`) registra aprobación parcial (`AUTORIZACION_MENOR`).
   - Firma 2: `USR-008` (`PU-03`) registra segunda firma.
   - *(Prueba negativa SoD):* Verificar con `USR-001` o usuario único que no pueda firmar dos veces (bloqueado por trigger `trg_enforce_double_key_segregation`).
   - *Resultado esperado:* Transición automática de la RFC a `AUTORIZADA`.

#### 3B. RFC de Cambio Mayor y Sala CCB (`PU-01`..`PU-04`)

1. **Radicación y Admisión:** Repetir radicación (`PU-01`) y admisión (`PU-02`) para una segunda RFC de prioridad **Alta/Crítica**.
2. **Análisis de Impacto Mayor (`PU-03`):** En `/rfcs/:rfcId/impact-analysis`, clasificar como **`CAMBIO_MAYOR`** e indicar justificación técnica y análisis de impacto.
   - *Resultado esperado:* Estado `EN_EVALUACION`; ruta `/minor-approval` no aplica, redirige/habilita sala CCB.
3. **Deliberación y Resolución CCB (`PU-04`, `/rfcs/:rfcId/ccb-deliberation`):** Ingresar con `ccb@exodo.pe` (`USR-009`) (y opcionalmente `USR-004` `rloyola@exodo.pe` para votación múltiple). Emitir voto `APROBAR` con comentario técnico y pulsar **Emitir Resolución CCB** (`APROBADA`).
   - *Resultado esperado:* Voto y resolución inmutables registrados en `ccb_vote` / `ccb_resolution`, RFC en estado `AUTORIZADA` y habilitada para emisión de ECN. (Intentar votar dos veces con la misma cuenta devuelve error `409`).

#### 3C. Emisión ECN, Implementación, GitHub, QA, UAT, Check-In y Rollback (`PU-02/04/05/06/07/01`)

1. **Emisión ECN (`PU-02` o `PU-04`, `/rfcs/:rfcId` pestaña `ECN` o `/ecns`):** Seleccionar al desarrollador elegible (`USR-011`, `desarrollador@exodo.pe`) y emitir orden ECN (`CU-08`).
   - *Resultado esperado:* Creación de `ECN-2026-XXXX` en estado `EMITIDA`; botón duplicado bloqueado (`409`).
2. **Check-Out Formal (`PU-05`, `/scm/operations` o `/ecns/:ecnId`):** Ingresar con `bibliotecario@exodo.pe` (`USR-010`) y ejecutar **Check-Out (`TRABAJO`)** con especificación de rama de trabajo (ej. `feat/ecn-demo`).
   - *Resultado esperado:* ECS pasa a librería `TRABAJO`, se activa bloqueo exclusivo `sync_lock ACTIVE` (`is_locked = true` visible en inventario ECS) y ECN pasa a `EN_IMPLEMENTACION`.
3. **Implementación y Evidencias GitHub (`PU-06`, `/ecns/:ecnId`):** Ingresar con `desarrollador@exodo.pe` (`USR-011`). Revisar panel **Evidencias GitHub** (eventos `AUTORIZADO`, `OUT_OF_BAND` y commits remotos en solo lectura; confirmar que un commit sin ECN/Check-In no promueve versión), registrar rama/SHA de implementación, resumen y enviar a QA (**Enviar a QA**).
   - *Resultado esperado:* ECS promovido a librería `SOPORTE` y ECN en estado `EN_VERIFICACION`.
4. **Prueba Negativa QA (`SoD` / Rechazo `PU-07`):**
   - Verificar que `PU-06` (`USR-011`) **no** tiene botón ni permiso para aprobar QA (`403` si intenta por API).
   - Ingresar con `qa@exodo.pe` (`USR-012`) en `/qa/validation/:rfcId`, registrar dictamen **`NO_CONFORME`** (sin rollback).
   - *Resultado esperado:* ECN retorna a `EN_IMPLEMENTACION` y `PU-06` puede reenviar corrección (`EN_VERIFICACION`).
5. **Certificación QA Positiva (`PU-07`, `/qa/validation/:rfcId`):** Con `USR-012`, registrar dictamen **`CONFORME`** con observaciones y evidencias de pruebas.
   - *Resultado esperado:* Certificación QA aprobada y habilitación del panel UAT para el propietario.
6. **Aceptación UAT (`PU-01`, `/rfcs/:rfcId/uat`):** Ingresar con `usuario@exodo.pe` (`USR-006`), revisar conformidad funcional y emitir **`ACEPTADO`**.
   - *Resultado esperado:* Acta UAT guardada (`ACEPTADO`); se habilita el Check-In final para `PU-05`.
7. **Check-In Formal y Cierre (`PU-05`, `/ecns/:ecnId`):** Ingresar con `bibliotecario@exodo.pe` (`USR-010`), introducir nueva versión SemVer válida (ej. `1.1.0`; validar primero rechazo ante formato inválido `v1`), aprobar **Check-In a MAESTRA**.
   - *Resultado esperado:* Nuevo registro `COMMITTED` en `ecs_version`, ECS promovido a `MAESTRA`, `sync_lock` liberado (`is_locked = false`), ECN en `CERRADA`, RFC en `IMPLEMENTADA`, enlace directo a `/baselines` (`CU-20`) operativo y trazabilidad completa en matriz ECS ↔ RFC ↔ ECN.
8. **Prueba Adicional Rollback (`PU-05`, `RN-08`):** Con una ECN adicional cuyo dictamen QA marque retorno/rollback o antes de Check-In, ejecutar **Rollback** en `/ecns/:ecnId`.
   - *Resultado esperado:* Liberación de `sync_lock` (`RELEASE_REASON = ROLLBACK`), restauración a `MAESTRA` anterior sin nueva versión y ECN `CANCELADA`.

---

## 5. Control de Avisos Frontend (`oxlint` — 21 warnings)

Durante el análisis estático de `prototype/` (`npx oxlint`) se obtuvieron **0 errores** y **21 avisos** (todos no bloqueantes en compilación Vite y E2E Playwright a `1280px`). Únicos avisos con posible visibilidad durante pruebas manuales:

- **Parpadeo breve de estado `loading` al abrir o cambiar de pestaña** (`19` avisos `react(set-state-in-effect)` en `ProjectDetailView`, `ProjectsDirectoryView`, `ProjectActivationPanel`, `ProjectGitHubDiagnostics`, `ProjectGitHubEvents`, `ProjectEcsWorkspaceView`, `ProjectBaselinesPanel`, `EcsGitHubResourcePicker`, `VersionComparePanel`, `TraceabilityMatrixPanel`, `RfcCreateView`, `RfcDetailView`, `RfcEditView`, `RfcImpactAnalysisView`, `RfcMinorApprovalView`, `RfcCcbDeliberationView`, `EcnsDirectoryView`, `EcnDetailView`): React Compiler omite optimizar esos componentes por llamar `setLoading`/carga inicial en `useEffect`. Sin impacto funcional ni pérdida de datos.
- **Comparador de versiones (`VersionComparePanel.tsx`):** `1` aviso `react-hooks(exhaustive-deps)` intencional (`useEffect` solo recarga automáticamente al cambiar `projectId`); para comparar otra pareja de ramas/commits dentro del mismo proyecto el evaluador debe pulsar el botón **Comparar**.
- El aviso restante (`preserve-manual-memoization` en `ProjectBaselinesPanel.tsx`) no afecta la interfaz ni las operaciones.

---

## 6. Plantilla Breve para Registro de Defectos (`QA-06`)

```markdown
### DEF-MVP-XX — [Título breve del defecto]
- **Fecha / Entorno:** 2026-12-XX | DEV (`traceflow_mvp_dev` · commit `3f65a79`)
- **Módulo / Ruta:** [ej. `/ecns/:ecnId` | `Proyecto / RFC / ECN`]
- **Perfil utilizado:** [PU-0X (`USR-0XX`)]
- **Severidad:** [Crítica / Alta / Media / Baja]
- **Pasos para reproducir:**
  1. ...
  2. ...
- **Resultado obtenido:** ...
- **Resultado esperado:** ...
- **Evidencia (captura / respuesta HTTP / audit_log):** ...
- **Estado:** [Abierto / En corrección / Verificado]
```
