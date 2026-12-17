# Documento de Arquitectura de Software Consolidado (SAD) — TraceFlow SCM

> **Proyecto:** TraceFlow SCM — Sistema de Gestión de Configuración de Software y Control de Cambios
> **Organización Cliente:** ÉXODO S.A.C. | **Equipo:** C-SharkTeam (Medina Quispe, Antayhua Mamani, Loyola Vilca Choque, Rivera Muñoz)
> **Documento:** `docs/SAD_FINAL.md` — **Versión:** `2.1` (`DOC-MVP-03`)
> **Fuentes Consolidadas:** [`FD03-EPIS-Informe_SRS.md`](FD03-EPIS-Informe_SRS.md) (v2.1, commit `05e01ee`), [`FD04-EPIS-Informe_SAD_Analisis.md`](FD04-EPIS-Informe_SAD_Analisis.md) (v1.2), [`FD05-EPIS-Informe_SAD_Diseno.md`](FD05-EPIS-Informe_SAD_Diseno.md) (v0.5), `ADR-001`..`ADR-011`, [`DICCIONARIO_DATOS.md`](DICCIONARIO_DATOS.md) (v2.1), [`MATRIZ_TRAZABILIDAD.md`](MATRIZ_TRAZABILIDAD.md) (v2.1)
> **Rama:** `feat/mvp-integral-traceflow` | **Línea Base Funcional (Código):** `fe87552` | **Línea Base Documental (SRS v2.1):** `05e01ee`
> **Estado:** Homologado con implementación MVP Fases 0–IV (`44/69 = 63.8%` en `ROADMAP_MVP.md`; **Fase V de aceptación manual pendiente**)
> **Fecha de homologación:** 16 de diciembre de 2026

---

## 1. Introducción
Este documento consolida en una única fuente arquitectónica coherente las vistas de **Análisis** (`FD04`), **Diseño** (`FD05`) y evolución **MVP (`INIT-H01`..`Fase IV` + `DEF-MVP-03`)** de **TraceFlow SCM**, reconciliadas con la implementación real vigente sobre **NestJS 11 (`Node v22.17.1`)**, **React 19 (`Vite 8`)** y **PostgreSQL 17.12**, preservando el modelo objetivo en español (`REF-01.5`) como referencia planificada. Los entregables institucionales [`FD04-EPIS-Informe_SAD_Analisis.md`](FD04-EPIS-Informe_SAD_Analisis.md) y [`FD05-EPIS-Informe_SAD_Diseno.md`](FD05-EPIS-Informe_SAD_Diseno.md) se conservan intactos como baselines académicas originales.

## 2. Objetivos Arquitectónicos
1. Garantizar trazabilidad integral de artefactos (`RF-16`, `RF-24`, `RF-25`, `RN-03`) desde la RFC y su correlación GitHub hasta la ECN, la versión en Maestra y la Línea Base congelada (`CU-20`).
2. Aplicar Segregación de Funciones (`SoD`), aislamiento multitenant (`DA-02`, `DA-06`) y RBAC estricto para nueve perfiles canónicos (`PU-01..PU-09`) más atribuciones organizacionales (`OWNER`/`ADMIN`) en UI, API NestJS y triggers PostgreSQL.
3. Impedir modificaciones concurrentes destructivas mediante bloqueo exclusivo de sincronización (`sync_lock`, `RN-06`) y resguardo transaccional de activación (`DA-04`, `RN-12`, `RN-13`).
4. Preservar evidencias inmutables de auditoría mediante encadenamiento criptográfico SHA-256 append-only (`ADR-008`, `audit_log`).
5. Mantener acoplamiento mínimo mediante un Monolito Modular (`ADR-001`, 11 módulos NestJS en `AppModule`) con resiliencia controlada ante consultas remotas GitHub (`DEF-MVP-03`).

## 3. Alcance
Cubre los **11 módulos NestJS implementados** (`AppModule` instrumentando los módulos lógicos `MOD-01`..`MOD-07`, `MOD-10` y `MOD-11`; con `MOD-08` Incidencias y `MOD-09` Reportes exportables pendientes de construcción completa), los **36 casos de uso** del SRS v2.1 (`CU-01`..`CU-35` + `CU-04.1`), las **40 tablas físicas** y **23 triggers** del esquema `traceflow`, la SPA React (`25` rutas operativas y `4` rutas en `ScreenPlaceholder`: `/incidents`, `/incidents/:incidentId`, `/audit` y `/reports`), los entornos locales aislados (`DEV`, `CERT`, `DEMO`) y el diseño objetivo en contenedores (`ADR-010`).

## 4. Restricciones
- **Seguridad obligatoria:** Argon2id (`@node-rs/argon2`) para credenciales, sesiones opacas `HttpOnly` + cabecera `X-Requested-With`/`x-session-token` (`ADR-006`), webhooks HMAC-SHA256 en tiempo constante y mínimo privilegio para `traceflow_app` (`SEC-02`, `NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`, sin `DELETE` en tablas operativas ni acceso a puerto `5432`).
- **Fail-closed y sin fallback silencioso (`H-03`, `H04A-R01`):** Ante indisponibilidad de PostgreSQL en modo operativo o ausencia de credenciales de GitHub App en modo `live`, el sistema rechaza explícitamente sin degradar a datos mock.
- **Preservación de historia y custodia privada:** Las migraciones históricas (`202611250001`..`202611260009`) son inmutables; secretos, archivos `.env*`, claves `.pem`, volcados `.dump` y credenciales permanecen excluidos del repositorio bajo custodia local.

## 5. Drivers Arquitectónicos
- **Funcionales (`FD03` v2.1):** `RF-01`..`RF-25` y `CU-01`..`CU-35` + `CU-04.1` (ciclo completo de inicialización híbrida `INIT-H01`, catálogo `ECS`, líneas base `CU-20`, control de cambios `RFC`/`ECN`/`CCB`/`QA`/`UAT` e integración GitHub).
- **Calidad (`RNF-01`..`RNF-09`):** Seguridad (`RNF-01`), disponibilidad y recuperación (`RNF-02`), integridad SHA-256 (`RNF-03`), usabilidad (`RNF-04`), mantenibilidad modular (`RNF-08`) y respaldo/cumplimiento normativo (`RNF-09`).
- **Reglas de Negocio (`RN-01`..`RN-17`):** Aprobación obligatoria, versionado único, trazabilidad, bibliotecas congeladas, análisis técnico, `sync_lock`, estados diferenciados, rollback, doble validación QA+UAT, aislamiento `PU-08`, prevención de autoaprobación, elegibilidad webhook `RN-12`, bloqueo operativo `RN-13` (`HTTP 412`), `UPDATE_REF` por referencia exacta (`RN-14`), secuencialidad `DA-04` (`RN-15`), trazabilidad `OUT_OF_BAND` (`RN-16`) y mínimo privilegio (`RN-17`).

## 6. Arquitectura Lógica
El sistema organiza el flujo propuesto (`TO-BE v2`) en paquetes cohesivos con separación estricta entre fronteras (UI/Controladores), control (Servicios/Guards) y entidades (Dominio/Repositorios).

### Flujo General de Gestión de Cambios (`DG-03`)
![Proceso TO-BE v2](assets/diagramas/render/generales/DG-03.svg)

### Paquetes Arquitecturales (`DG-04`) y Contexto de Análisis (`DG-SAD-A01`, `DG-SAD-A02`)
![Paquetes Arquitecturales](assets/diagramas/render/generales/DG-04.svg)
![Contexto Arquitectónico de Análisis](assets/diagramas/render/analisis/DG-SAD-A01.svg)
![Arquitectura Lógica Conceptual](assets/diagramas/render/analisis/DG-SAD-A02.svg)

## 7. Arquitectura Física (`DG-D01` — pendiente de actualización en `DOC-MVP-04`)
Topología cliente-servidor de cuatro planos integrados: navegador web ejecutando la SPA React 19 + Vite 8 (`prototype/`, Zustand 5, React Router 7, Tailwind CSS 4) → API REST JSON `/api/v1` en NestJS 11 (`backend/`, Node `v22.17.1`, `npm 10.9.2`, Express) → **PostgreSQL 17.12** local aislado (`127.0.0.1:5433`, rol aplicativo `traceflow_app`) + adaptador lógico `StoragePort` (`ADR-005`) y cliente HTTPS saliente/webhook entrante **GitHub App** (`HttpGitHubApiClient`). *(Nota: `DG-D01.svg` refiere Node 24/Supabase previos; actualizar en `DOC-MVP-04`).*

![Arquitectura Física de Software](assets/diagramas/render/diseno/DG-D01.svg)

## 8. Arquitectura de Despliegue (`DG-D06` — pendiente de actualización en `DOC-MVP-04`)

Para evitar confusiones entre entornos reales y metas de diseño, el despliegue se desagrega explícitamente en cinco modalidades:

| Modalidad / Entorno | Estado Actual | Topología y Controles Técnicos Reales |
|---|---|---|
| **1. Arquitectura lógica del producto (objetivo `ADR-010`)** | **Especificación arquitectónica** | Navegador Web → Proxy Inverso / TLS → SPA estática + API NestJS (`3001`, stateless con sesión en PostgreSQL) → PostgreSQL 17.12 (`traceflow`) + `StoragePort` + GitHub App HTTPS/HMAC. |
| **2. Entorno DEV local (`traceflow_mvp_dev`)** | **Operativo (uso actual MVP)** | PostgreSQL `17.12` local en `127.0.0.1:5433` (aislado del puerto `5432`) sobre base `traceflow_mvp_dev` (`202612160001_gcs_baseline_app_grants.sql` aplicada para `CU-20`). Backend NestJS en `http://localhost:3001/api/v1` (`-Modo Desarrollo -GitHubLive`) y Frontend Vite en `http://localhost:5173` (`VITE_SERVICE_MODE=api`). Para recepción live en desarrollo sin exponer el backend completo, [`dev-webhook-tunnel.ps1`](../scripts/ops/dev-webhook-tunnel.ps1) levanta túnel `ngrok` gratuito con inspección deshabilitada (`--inspect=false`) apuntando únicamente a [`webhook-proxy.cjs`](../scripts/ops/webhook-proxy.cjs) en `127.0.0.1:3228`, que reenvía en exclusiva `POST /api/v1/github/webhook` hacia `127.0.0.1:3001` (rechazando rutas/métodos ajenos con `404`/`405`). Secretos `.env` y clave `.pem` permanecen en custodia privada fuera de Git. |
| **3. Entorno CERT aislado (`traceflow_cert`)** | **Operativo (certificación técnica)** | Base descartable y aislada `traceflow_cert` en `127.0.0.1:5433`. Ejecuta suites físicas (`test:real-postgres` / `run-real-postgres.ts`) con rol efímero `traceflow_cert_run_*` de mínimo privilegio sin `SUPERUSER`, bloqueo consultivo de exclusividad, guarda `assertSafeTestDatabase()` contra hosts remotos y rechazo de reset destructivo sin `--full-reset --confirm-destructive-reset`. |
| **4. Entorno DEMO (`traceflow_demo`)** | **Preservado (aislado)** | Base independiente `traceflow_demo` en `127.0.0.1:5433` destinada a demostraciones funcionales y cuentas `DEMO-01`, mantenida intacta sin recibir migraciones no autorizadas ni interferencias desde DEV/CERT. |
| **5. Modalidad de laboratorio / pre-producción (`ADR-010`)** | **Planificada, todavía NO certificada** | Despliegue en contenedores Docker multi-stage y pruebas empíricas de laboratorio (carga, estrés, tolerancia a fallos y recuperación ante desastres `RNF-02` `99.9%`, `RPO <= 24h`, `RTO <= 2h`) registradas en [`FD05-EPIS-Informe_SAD_Diseno.md`](FD05-EPIS-Informe_SAD_Diseno.md) como compromisos de diseño pendientes para infraestructura pre-productiva. Ninguna cifra de laboratorio ha sido ejecutada todavía. |

*(Referencia heredada: la instancia gestionada externa configurada en fases previas de noviembre quedó desactivada operativamente en favor del entorno local `127.0.0.1:5433` con modo fail-closed según `AGENTS.md`).*

![Diagrama de Despliegue](assets/diagramas/render/diseno/DG-D06.svg)

## 9. Arquitectura de Componentes (`DG-D02` — pendiente de actualización en `DOC-MVP-04`)
Monolito Modular (`ADR-001`, `ADR-003`) compuesto por **11 módulos NestJS** registrados en [`AppModule`](../backend/src/app.module.ts), donde cada dominio encapsula Controlador, Servicio, Repositorio PostgreSQL parametrizado (`DatabaseService`) y DTOs con `ValidationPipe`. *(Nota: `DG-D02.svg` y `DG-INIT-02` requieren actualización en `DOC-MVP-04` para incorporar `UsersModule`, `EcsModule`, `EcnsModule` y `ProjectActivationService`).*

![Componentes del Monolito Modular](assets/diagramas/render/diseno/DG-D02.svg)

## 10. Módulos y Responsabilidades (`MOD-01` a `MOD-11`)

| Módulo Lógico | Implementación NestJS / SPA (`fe87552`) | Responsabilidad Principal | Casos de Uso | Estado Actual Real |
|---|---|---|---|---|
| **MOD-01** Autenticación, Usuarios y RBAC | `AuthModule`, `UsersModule` (`/admin`), `LoginView.tsx`, `AdminUsersView.tsx` | Login Argon2id, sesiones opacas `tf_session` + `x-session-token`, administración exclusiva `PU-08` de cuentas, `PU-01..PU-09`, `can_create_projects` e invitaciones (`user_invitation`) | `CU-01` | **Implementado y verificado** (`users-admin.spec.ts`; CRUD `/admin/users` operativo; pendiente QA manual Fase V y envío SMTP externo). |
| **MOD-02** Gestión de Proyectos y Metodologías (`MIMCP`) | `ProjectsModule` (`ProjectsController`, `ProjectPlanningService`, `MethodologiesController`, `ProjectPlanGeneratorService`), `ProjectsDirectoryView.tsx`, `ProjectDetailView.tsx`, `ProjectCreateWizard.tsx`, `MethodologySetupView.tsx`, `ProjectWizardSteps.tsx` | Catálogo/ficha multiproyecto, asistente híbrido persistente de **6 etapas**, motor tipado `MIMCP` (plantillas/snapshots/revisiones inmutables), equipo con `DA-06`, propuesta automática de perfil único, cronograma WBS y entregables/RACI | `CU-02`, `CU-03`, `CU-32`, `CU-34`, `CU-35` (parcial ciclo vida) | **Implementado y certificado técnicamente** (`ACT-01..ACT-10` en `traceflow_cert`); archivado UI desde `CERRADO` pendiente; aceptación manual en Fase V. |
| **MOD-03** Catálogo y Gobernanza ECS | `EcsModule` (`EcsController`, `EcsService`, `EcsRepository`), `ProjectEcsWorkspaceView.tsx`, `EcsDetailPanel.tsx`, `EcsGitHubResourcePicker.tsx` | Registro y edición autorizada (`PU-05`/`PU-09` pre-ECN) en `config_item`, librerías (`TRABAJO`, `SOPORTE`, `MAESTRA`), separación `RF-24`, bloqueo ante `sync_lock` o cambio directo de versión/librería | `CU-09`, `CU-13` | **Implementado y certificado técnicamente** (`GCS-01..05` en `traceflow_cert`); pendiente aceptación manual en Fase V. |
| **MOD-04** Control de Cambios (`RFC`/`CCB`/`ECN`) | `RfcsModule` (`RfcsController`, `RfcsService`, `RfcsRepository`), `EcnsModule` (emisión `POST /ecns`), vistas `RfcList/Create/Detail/Edit/ImpactAnalysis/MinorApproval/CcbDeliberationView.tsx`, `EcnsDirectoryView.tsx` | Registro (`CU-04`), admisión/observación/desestimación (`CU-05`), subsanación (`CU-04.1`), impacto técnico y clasificación (`CU-06`), Doble Llave y reescalamiento (`CU-30`), votación/resolución CCB con quórum (`CU-07`) y emisión de órdenes ECN (`CU-08`) | `CU-04`, `CU-04.1`, `CU-05`..`CU-08`, `CU-30` | **Implementado y certificado técnicamente** (`RFC-01..07` en `traceflow_cert`); adjuntos binarios y detector de duplicados RFC pendientes; aceptación manual pendiente en Fase V. |
| **MOD-05** Administración SCM Core y Líneas Base | `EcnsModule` (`check-out`, `submit-implementation`, `check-in`, `rollback`), `EcsModule` (`BaselinesController`, `compare`, `traceability`), `EcnDetailView.tsx`, `ProjectBaselinesPanel.tsx`, `VersionComparePanel.tsx`, `TraceabilityMatrixPanel.tsx` | `Check-Out` con `sync_lock` exclusivo (`CU-10/11`), implementación dev (`CU-14`), `Check-In` a `MAESTRA` y cierre (`CU-12`), rollback (`CU-21/22`), líneas base congeladas (`CU-20`), comparador GitHub solo lectura y matriz bidireccional `ECS↔RFC↔ECN↔LB` | `CU-10`..`CU-14`, `CU-20`..`CU-22`, `CU-26` (checksum/sha) | **Implementado y certificado técnicamente** (`GCS-06..09`, `RFC-04..07` en `traceflow_cert`); migración `202612160001` aplicada en DEV para `CU-20`; **pendiente aceptación manual Fase V** (incluyendo `CU-20`). |
| **MOD-06** Calidad, Pruebas y UAT | `EcnsModule` (`POST /ecns/:id/qa`, `POST /ecns/:id/uat`), `EcnDetailView.tsx` (modos `qa` y `uat`) | Certificación QA (`PU-07`), reporte de no conformidad con retorno a `EN_IMPLEMENTACION` y reevaluación (`CU-17/18/19`), aceptación UAT por `PU-01` titular (`CU-29`) | `CU-17`..`CU-19`, `CU-29` (`CU-15/16` manuales/locales) | **Implementado y certificado técnicamente** (`RFC-06/07` en `traceflow_cert`); automatización local/integración `CU-15/16` como actividad de equipo/futuro alcance; pendiente aceptación manual Fase V. |
| **MOD-07** Auditoría e Integridad | `AuditModule` (`AuditService`), función PL/pgSQL `append_audit_log()` | Registro inmutable append-only con hash SHA-256 encadenado e inspección de integridad (`REVOKE UPDATE, DELETE, TRUNCATE`) | `CU-26`, `CU-27` | **Operativo en backend/BD** en todos los módulos certificados; **visor UI `/audit` pendiente de implementación** (Fase VI). |
| **MOD-08** Incidencias y Soporte | Sin módulo backend dedicado; tabla `incident_ticket` desplegada y rutas `/incidents`, `/incidents/:incidentId` en `ScreenPlaceholder` | Registro/consulta de tickets de falla, derivación a RFC y futura apertura automática ante `OUT_OF_BAND` (`RN-16`) | `CU-23`..`CU-25` | **Pendiente de implementación** (solo tabla física desplegada y placeholder SPA). |
| **MOD-09** Reportería y Tableros | `DashboardView.tsx` operativo; ruta `/reports` en `ScreenPlaceholder` | Tableros contextuales por rol (`PU-01..PU-09`) y generación futura de reportes exportables | `CU-28` | **Parcial:** Dashboard operativo; **reportes exportables `/reports` pendientes de implementación** (Fase VI `INF-01..07`). |
| **MOD-10** Organizaciones y Membresías | `OrganizationsModule` (`OrganizationsController`, `OrganizationsService`, `OrganizationsRepository`) | Tenant raíz (`DA-02`), membresías activas (`DA-06`), aislamiento organizacional y gestión por `OWNER`/`ADMIN`/`PU-08` | `CU-31` | **Implementado y certificado técnicamente** (`ACT-01..ACT-10` en `traceflow_cert`); pendiente aceptación manual Fase V. |
| **MOD-11** Integración GitHub y Activación SCM (`DA-04`) | `GitHubModule` (`GitHubController`, `GitHubService`, `HttpGitHubApiClient`, `ProjectActivationService`, `GitHubWebhookController/Service`, `GitHubEventProcessorService`), `ProjectGitHubConfig/Diagnostics/Directory/Events.tsx`, `ProjectActivationPanel.tsx` | Instalaciones GitHub App (`OWNER/ADMIN`), vinculación (`VALIDATED`/`UNLINKED`), `UPDATE_REF` sobre rama exacta (`RN-14`), webhook HMAC-SHA256 (`RN-12`), trabajador concurrente con `claim_token`, correlación `GIT-07` y `OUT_OF_BAND`, evaluador de 7 compuertas + `DA-04` y resiliencia `fetchGitHubRead` | `CU-33`, `CU-35` (activación `DA-04`) | **Implementado y certificado live** (`GIT-01..08`, `ACT-06` ngrok, `ACT-07..10`) + verificado DEV `PRJ-INV-001`; `Policy Gate` GitHub Checks API (`RF-25`) **pendiente de implementación**. |

## 11. Modelo de Dominio (`DG-12`)
*(Resolución `DOC-030` en DOC-03.1: `analisis/DG-12.svg` queda establecido como el único `DG-12` canónico; el diagrama histórico de clases se preserva reclasificado como [`DG-12-HIST`](assets/diagramas/render/generales/DG-12-HIST.svg)).*

![Modelo Conceptual del Dominio (DG-12 Canónico)](assets/diagramas/render/analisis/DG-12.svg)

## 12. Modelo de Datos (`DICCIONARIO_DATOS.md` v2.1)
Consta de **40 tablas físicas implementadas y certificadas** en el esquema privado `traceflow` (derivadas de **18 migraciones forward** con sus scripts de rollback en `supabase/migrations/`), ampliadas progresivamente desde las 21 tablas iniciales (`202611250001`..`0003`) → 23 (`INIT-H02`: `organization`, `organization_member`) → 29 (`INIT-H03`: `project_setup`, `project_team_role`, `project_methodology`, `project_phase`, `project_milestone`, `project_deliverable`) → 31 (`INIT-H04A-R`: `github_integration`, `organization_github_installation`) → 33 (`INIT-H04B`: `github_event`, `config_item_path_history`) → **40 tablas vigentes** tras las migraciones posteriores: `user_invitation` (`202611260009`), `methodology_template` y `project_methodology_snapshot` (`202611270001`), `project_planning_revision` (`202612010001`), `project_team_revision` (`202612010002`), `project_deliverables_revision` (`202612010003`) y `project_github_config_revision` (`202612020001`). Complementariamente, la migración incremental [`202612160001_gcs_baseline_app_grants.sql`](../supabase/migrations/202612160001_gcs_baseline_app_grants.sql) habilita los privilegios mínimos de `traceflow_app` (`INSERT/UPDATE` sin `DELETE`) sobre `baseline` y (`INSERT` sin `UPDATE/DELETE`) sobre `baseline_item`, preservando intactos los triggers de congelación `CONGELADA`. *(Nota: `DG-ER-ACTUAL.svg` y `DG-INIT-06` requieren actualización en `DOC-MVP-04` para representar las 40 tablas).*
- **Modelo Físico Vigente (`DG-ER-ACTUAL` — pendiente actualización `DOC-MVP-04`):**
![Modelo ER Físico Vigente](assets/diagramas/render/diseno/DG-ER-ACTUAL.svg)
- **Modelo Objetivo en Español (`DG-ER-OBJETIVO`):** *(Arquitectura documental objetivo `REF-01.5`, planificada y aún NO desplegada en PostgreSQL)*
![Modelo ER Objetivo en Español](assets/diagramas/render/diseno/DG-ER-OBJETIVO.svg)

## 13. Contratos de Comunicación (`/api/v1`) y Navegación SPA
- **Protocolo (`ADR-009`):** RESTful JSON bajo prefijo global `/api/v1` con `ValidationPipe` estricto (`whitelist`, `forbidNonWhitelisted`) y `HttpExceptionFilter` preservando códigos estructurados `412`/`403` (`errorCode`, `remoteFailureKind`, `DA04_*`).
- **Endpoints reales implementados por controlador (`backend/src/modules/`):**
  - `HealthController` / `AuthController`: `GET /health`, `POST /auth/login`, `GET /auth/me`, `POST /auth/logout`.
  - `UsersController` (`PU-08` exclusivo): `GET/POST /admin/users`, `GET/PATCH /admin/users/:id`, `PATCH /admin/users/:id/{status,project-creation-auth}`, `PUT /admin/users/:id/roles`, `GET/POST /admin/invitations`, `PATCH /admin/invitations/:id/status`.
  - `OrganizationsController`: `POST/GET /organizations`, `GET /organizations/:idOrSlug{,/members}`, `POST /organizations/:idOrSlug/members`, `PATCH /organizations/:idOrSlug/members/:userId/status`.
  - `MethodologiesController` y `ProjectsController`: `GET /methodologies{,/:idOrCode}`, `POST/GET /projects`, `GET /projects/:id`, `POST/GET /projects/:id/{team-members,phases,milestones,deliverables}`, `PATCH /projects/:id/team-members/:roleAssignmentId/status`, `GET /projects/:id/{team-directory,deliverables-directory}`, `POST /projects/:id/methodology/preview`, `PUT/GET /projects/:id/methodology{,/history,/snapshots/:version}`, `GET /projects/:id/setup`, `GET /projects/:id/setup/{team-eligibility,methodology-eligibility}`, `PUT /projects/:id/setup/{step-2,step-3,step-4}`, `PATCH /projects/:id/setup/progress`.
  - `GitHubController` y `GitHubWebhookController`: `GET /projects/:id/setup/{github-eligibility,branches-eligibility,webhook-eligibility,activation-eligibility}`, `POST /projects/:id/activate`, `GET /projects/:id/github{,/diagnostics,/directory,/config-context,/available-repos,/installations,/events}`, `GET /projects/:id/github/repositories/:owner/:repo/{branches,capabilities,collaborators,last-commit}`, `PATCH /projects/:id/github/config/draft`, `PUT /projects/:id/github/config/confirm`, `POST /projects/:id/github/config/revalidate`, `POST /projects/:id/github/{link,validate,unlink,installations,create-draft}`, `GET/POST /organizations/:orgId/github-installations`, `POST /github/webhook`, `POST /projects/:id/github/webhook`.
  - `EcsController` y `BaselinesController`: `GET /projects/:id/ecs{,/github-resources,/governance,/compare,/traceability,/:ecsId}`, `POST/PATCH /projects/:id/ecs{,/:ecsId}`, `GET/POST /projects/:id/baselines{,/:baselineId}`, `PATCH /projects/:id/baselines/:baselineId/obsolete`.
  - `RfcsController`: `GET/POST /rfcs`, `GET /rfcs/:id`, `POST /rfcs/:id/{review,impact-assessment,minor-authorization,ccb/votes,ccb/resolve}`, `PATCH /rfcs/:id/resubmit`.
  - `EcnsController`: `GET /ecns{,/eligible-developers,/:id,/:id/github-evidence}`, `POST /ecns`, `POST /ecns/:id/{check-out,submit-implementation,qa,uat,check-in,rollback}`.
- **Contratos aún pendientes de backend dedicado:** `/api/v1/incidents/*` (`MOD-08`), visor `/api/v1/audit-logs` (`MOD-07`) y exportación `/api/v1/reports/*` (`MOD-09`, Fase VI).
- **Arquitectura Frontend SPA (`prototype/src/routes/AppRouter.tsx`):** 25 rutas operativas conectadas vía [`apiClient.ts`](../prototype/src/services/api/apiClient.ts) / [`apiAdapter.ts`](../prototype/src/services/api/apiAdapter.ts) / [`rfcWorkflowMapper.ts`](../prototype/src/services/api/rfcWorkflowMapper.ts) (`VITE_SERVICE_MODE=api`), protegidas por `ProtectedRoute` y `RoleGuard` (`ROUTE_PERMISSIONS` + políticas por perfil), con estado en Zustand (`useAuthStore`, `useProjectStore`, `useRfcStore`). Permanecen únicamente **4 rutas en `ScreenPlaceholder`**: `/incidents`, `/incidents/:incidentId`, `/audit` y `/reports`. *(Nota: `DG-UWE-NAV-01` requiere actualización en `DOC-MVP-04`).*
![Modelo General de Navegación UWE](assets/diagramas/render/uwe/DG-UWE-NAV-01.svg)

## 14. Seguridad (`DG-D05`)
- **Transporte y aislamiento:** PostgreSQL 17.12 local en `127.0.0.1:5433` bajo credenciales privadas en `.env` (modo fail-closed ante entorno externo o falta de dependencias) y TLS 1.3 para conexiones remotas/GitHub HTTPS.
- **Credenciales y firmas:** Derivación Argon2id (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 4`); JWT RS256 efímero en memoria para Installation Access Tokens de GitHub App; validación de webhooks HMAC-SHA256 en tiempo constante (`crypto.timingSafeEqual`) sobre `req.rawBody` Buffer binario (máximo 5 MB).
- **Defensa perimetral:** CORS restringido a `CORS_ORIGIN`, cookie `HttpOnly` + cabecera `X-Requested-With`/`x-session-token`, consultas SQL 100% parametrizadas y proxy DEV restringido (`127.0.0.1:3228`) exclusivamente al `POST /api/v1/github/webhook` con inspección `ngrok` deshabilitada.

![Flujo Técnico de Autenticación, RBAC y SoD](assets/diagramas/render/diseno/DG-D05.svg)

## 15. Identidades y Sesiones (`ADR-006`)
- Token aleatorio opaco de 256 bits entregado vía cookie `tf_session` (`HttpOnly`, `SameSite=Lax/Strict`) / cabecera `x-session-token`, almacenado únicamente como hash SHA-256 en `traceflow.user_session` junto con `active_project_id`.
- Ventana de expiración por inactividad de **15 minutos** (`SESSION_TTL_MINUTES=15`) y revocación inmediata en `/auth/logout` o ante cambios de credenciales/membresía.
- **Catálogo canónico `PU-01..PU-09` y rol efectivo único por sesión:** El catálogo `app_role` registra los 9 perfiles (`PU-01`..`PU-09`). Cada usuario selecciona un rol efectivo por sesión (`activeRoleId`). **Owner / Admin de organización** (`organization_member`) corresponde al plano organizacional multitenant (`installations`, membresías `DA-02`/`DA-06`), diferenciado de los perfiles SCM operativos y de `PU-09`.

## 16. RBAC, Atribuciones Organizacionales y Segregación de Funciones (`SoD`)
- **Política Default-Deny:** Todo endpoint y ruta privada exige `AuthGuard` + `RolesGuard` (`RoleGuard` en UI), con `@ReadOnlySession()` para evaluaciones de solo lectura autorizadas.
- **Invariantes RBAC/SoD reforzadas en NestJS y PostgreSQL (`SEC-04`, `SEC-05`, `RN-10`, `RN-11`):**
  1. **Aislamiento de `PU-08` (Administrador del Sistema):** Acceso exclusivo a `/api/v1/admin/*` (`/admin/users`, `can_create_projects`, `user_invitation`); bloqueado con `HTTP 403` en `ProjectsModule`, `EcsService`, `RfcsService`, `EcnsService` y `user_invitation` (`trg_enforce_invitation_security` prohíbe invitar `PU-08`).
  2. **Separación organizacional vs proyecto:** `OWNER`/`ADMIN` organizacional gestionan membresías e instalaciones GitHub App (`POST /github/installations`); **`PU-09` (Jefe de Proyecto)** requiere `can_create_projects = true` para `POST /projects` y es el actor responsable de configurar asistente (`6` etapas), vincular repositorio/ramas y ejecutar activación `DA-04` (`CU-35`), mientras **`PU-05`** conserva el archivo de proyectos desde `CERRADO`.
  3. **`SoD-01` (RFC):** El solicitante (`requested_by`) tiene prohibido admitir (`CU-05`), evaluar impacto (`trg_enforce_impact_assessment_sod`), autorizar Doble Llave (`trg_enforce_double_key_segregation`), votar en CCB (`trg_enforce_ccb_vote_sod`) o resolver CCB sobre su propia RFC.
  4. **`CU-30` Doble Llave:** Dos autorizaciones únicas (`PU-02` Gestor + `PU-03` Arquitecto) por dos `authorizer_user_id` físicamente distintos, con opción de reescalamiento a `CCB` (`REESCALADO_CCB`).
  5. **`SoD-05` e incompatibilidad Dev/QA (`SoD-02`):** Voto CCB único e irrevocable (`uq_ccb_vote_per_member` + `trg_ccb_vote_immutable`), quórum formal CCB, prohibición de certificar QA (`PU-07`) sobre implementaciones del mismo actor (`PU-06`) y restricción de UAT (`PU-01`) al autor solicitante.

## 17. Aislamiento de Proyectos y Membresías (`DA-02`, `DA-04`, `DA-06`)
- **`DA-02` y `DA-06` (Multitenant organizacional):** Toda consulta u operación verifica organización válida (`DA-02`), asignación al proyecto (`user_project_assignment`) y membresía organizacional activa en `organization_member` (`DA-06`). Disparadores `trg_check_user_project_assignment_org` y `trg_check_project_team_role_org` impiden asignar usuarios sin membresía orgánica activa. La clave foránea compuesta `fk_rfc_target_ecs_same_project (target_ecs_id, project_id)` impide cruzar ECS entre proyectos.
- **`DA-04` (Activación SCM controlada y guardas de escritura `RN-13`):** Ningún proyecto puede registrar/mutar `ECS`, `RFC`, `ECN` ni líneas base sin estado `ACTIVO`, registro persistido `DA-04` (`project_setup`), vínculo GitHub `VALIDATED`, instalación `ACTIVE` y confirmación live vigente. En código real esta regla se ejecuta mediante **`RfcsService.assertProjectDa04Active` (`HTTP 403` `DA04_*`)**, **`EcsService.assertProjectActiveScm` (`HTTP 412` `DA04_*`)** y **`EcnsService`** (sin una clase única llamada `ProjectActiveGuard`).

## 18. Máquinas de Estados (`DG-11` / `TB-07`)
La RFC transita por **14 estados oficiales**: `REGISTRADA`, `EN_SUBSANACION`, `CLASIFICADA`, `EN_ANALISIS_TECNICO`, `EN_EVALUACION`, `AUTORIZADA`, `ORDEN_EMITIDA`, `EN_IMPLEMENTACION`, `EN_PRUEBAS`, `EN_ACEPTACION` y 4 estados terminales (`DESESTIMADA`, `RECHAZADA`, `CANCELADA`, `IMPLEMENTADA`).

![Máquina de Estados de la RFC](assets/diagramas/render/generales/DG-11.svg)

## 19. Gestión de Configuración y Bibliotecas (`DG-D04`)
El modelo lógico de bibliotecas (`StoragePort`, `ADR-005`) y metadatos relacionales en PostgreSQL (`config_item`, `ecs_version`, `config_item_path_history`, `baseline`, `baseline_item`) controla las tres librerías canónicas: **Trabajo (`TRABAJO`)**, **Soporte (`SOPORTE`)** y **Maestra (`MAESTRA`)**, correlacionando evidencia GitHub en solo lectura sin auto-autorizar versiones desde commits remotos y protegiendo los metadatos frente a mutaciones directas fuera de RFC/ECN (`DIRECT_CONTROLLED_VERSION_CHANGE_FORBIDDEN`, `DIRECT_LIBRARY_PROMOTION_FORBIDDEN`). *(La capa de almacenamiento binario externo S3/local permanece desacoplada vía `StoragePort`.)*

![Arquitectura de Storage y 3 Bibliotecas](assets/diagramas/render/diseno/DG-D04.svg)

## 20. Versionamiento, Bloqueos y Líneas Base (`DG-DSEQ-10`, `DG-DSEQ-20`)
- **Bloqueo exclusivo (`RN-06`):** Índice parcial `uq_active_sync_lock_per_ecs ON sync_lock(ecs_id) WHERE status = 'ACTIVE'` y trigger `trg_sync_lock_no_delete`, gestionados por `EcnsService` (`check-out`, `check-in`, `rollback`).
- **Inmutabilidad (`RN-02`):** Triggers `trg_ecs_version_immutable`, `trg_baseline_frozen_guard` y `trg_baseline_item_frozen_guard`. En `traceflow_cert` y `traceflow_mvp_dev` rige la migración `202612160001_gcs_baseline_app_grants.sql` (`CU-20`, líneas base `CONGELADA` / transición controlada a `OBSOLETA`, **pendiente de aceptación manual en Fase V**).

![Secuencia Check-Out y Bloqueo](assets/diagramas/render/diseno/DG-DSEQ-10.svg)
![Secuencia Línea Base Congelada](assets/diagramas/render/diseno/DG-DSEQ-20.svg)

## 21. Auditoría e Integridad (`ADR-008`)
- Función `SECURITY DEFINER` `append_audit_log()` serializada mediante `pg_advisory_xact_lock(74291)` calculando `curr_log_hash = SHA256(prev_log_hash + payload)`.
- Protegida por `REVOKE UPDATE, DELETE, TRUNCATE` y trigger `trg_audit_log_immutable`.

## 22. Manejo de Errores, Resiliencia GitHub y Elegibilidad (`DEF-MVP-03`)
- **Backend:** `HttpExceptionFilter` centralizado + excepciones explícitas NestJS (`400`, `401`, `403`, `404`, `409`, `412`). Los errores `412` de elegibilidad y activación conservan `errorCode`, `remoteFailureKind` y acciones correctivas sin enmascarar bloqueos reales.
- **Resiliencia GitHub (`HttpGitHubApiClient.fetchGitHubRead`):** Timeout acotado de **8000 ms** (`AbortSignal.timeout(8000)`) con **1 reintento** (espera `250 ms`) ante timeouts, errores de red transitorios o respuestas `502..504`.
- **Diferenciación de fallos remotos y optimización intra-petición (`ProjectActivationService` / `ProjectPlanningService`):** `withScmEligibilityContext` reutiliza la lectura remota común dentro de una misma evaluación (sin cachés entre peticiones ni reutilización de acreditaciones `UPDATE_REF` vencidas). Clasifica explícitamente `TIMEOUT` / `TRANSIENT_REMOTE` (`PENDING`) frente a `REMOTE_REJECTION` (`BLOCKED`) o pérdida real de precondiciones (`HTTP 412`), y las guardas `RfcsService` / `EcsService` / `EcnsService` evitan falsos bloqueos por timeouts transitorios sin relajar `DA-04` ni `RN-12`.
- **Frontend:** `TraceFlowApiError` tipado (`apiClient.ts`), estados explícitos de carga/error/degradación y refresco reactivo de catálogo de ramas/vista previa sin recarga manual (`Ctrl+F5`).

## 23. Estrategia de Pruebas y Certificación Acumulada (`fe87552`)
1. **Pruebas Unitarias / Memoria (`backend/test/*.spec.ts` y `prototype/**/*.spec.mjs`):** Suites Vitest aisladas con bloqueo de host remoto y suites frontend con Node `--experimental-strip-types` cubriendo `auth`, `users-admin`, `organizations`, `projects`, `mimcp` (`52+28`), `github` (`eligibility`, `diagnostics`, `directory`, `capabilities`, `webhooks`), `project-activation-da04`, `ecs-gcs0105`, `ecs-gcs0609`, `rfcs-rfc0103`, `ecns-rfc0406`, `teamRoleConfig` y `cert-runner-safeguards`.
2. **Certificación Física Aislada en PostgreSQL 17 (`traceflow_cert`):** Suites `real-postgres-*` ejecutadas vía [`run-real-postgres.ts`](../backend/test/scripts/run-real-postgres.ts) con rol efímero `traceflow_cert_run_*`, guardas de no destrucción (`resetAllowed=false` en selectores focalizados `--act05-only`, `--act06-only`, `--act0709-only`, `--act10-only`, `--gcs0105-only`, `--gcs0609-only`, `--rfc0103-only`, `--rfc0407-only`) y verificación de cadena SHA-256 (`403` auditorías verificadas al cierre de Fase IV).
3. **Certificaciones Live GitHub Controladas y Recorridos Chromium E2E:** Certificación live de `GIT-06`, `GIT-07`, `GIT-08` y `ACT-06` (`ngrok` + proxy restringido `3228`) sobre `JMedina255/TraceFlow_SCM_Sandbox`, verificación DEV operativa sobre `PRJ-INV-001` (`JMedina255/Sistema_Gestion_Inventarios`), y recorridos Chromium headless a `1280px` para Fases II–IV.
4. **Pendientes de Verificación (no adelantados):** Ejecución manual integral de **Fase V (`QA-01..08`)** en DEV con `GUIA_PRUEBAS_MANUALES_MVP.md` y pruebas empíricas de laboratorio (`ADR-010`, carga/DR).

## 24. Disponibilidad y Recuperación (`ADR-010`)
Metas de diseño planificadas para modalidad pre-productiva/laboratorio (aún no certificadas empíricamente): respaldos diarios automatizados (`RPO <= 24h`, `RTO <= 2h`), protocolo operativo local de respaldos con verificación SHA-256 y `pg_restore` completo (`scripts/ops/operar.ps1 -Accion Respaldo`), y rollback controlado de ECS en Biblioteca de Trabajo (`CU-21`, `RN-08`).

## 25. Decisiones Arquitectónicas (`ADR-001` a `ADR-011`)
Conjunto `ADR-001`..`ADR-010` aprobado el `2026-10-01` en [`docs/adr/`](adr/README.md) y `ADR-011` consolidado para `INIT-H01-R` e implementación `ACT-01..10`:
`ADR-001` (Monolito Modular), `ADR-002` (React SPA), `ADR-003` (NestJS / Node), `ADR-004` (PostgreSQL), `ADR-005` (`StoragePort` + 3 Bibliotecas), `ADR-006` (Sesiones Opacas `HttpOnly`), `ADR-007` (Bloqueo Exclusivo en BD), `ADR-008` (Auditoría Append-Only SHA-256), `ADR-009` (API REST JSON), `ADR-010` (Contenedores & Continuidad), `ADR-011` (Inicialización, Gobernanza GitHub y Salvaguardas SCM).

## 26. Trazabilidad con Requerimientos
La trazabilidad integral (`RF/RNF/RN → CU → actor → módulo → componente → endpoint → datos → evidencia → estado`) cubriendo `RF-01`..`RF-25`, `RNF-01`..`RNF-09`, `RN-01`..`RN-17` y `CU-01`..`CU-35` + `CU-04.1` se mantiene homologada en [`MATRIZ_TRAZABILIDAD.md`](MATRIZ_TRAZABILIDAD.md) (v2.1).

## 27. Preservación de Modelos Técnicos de Análisis y Diseño (Traslado desde SRS)
Para mantener [`FD03-EPIS-Informe_SRS.md`](FD03-EPIS-Informe_SRS.md) enfocado en requisitos funcionales comprensibles para el cliente, todo el detalle de modelado técnico de análisis y diseño se preserva centralizado aquí y en sus entregables fuente:
- **31 Diagramas de Secuencia de Análisis (`DG-SEQ-01`..`DG-SEQ-30` y `DG-SEQ-04.1`):** Fuentes PlantUML en [`DIAGRAMS.md`](DIAGRAMS.md) y renders en [`MANIFEST.md`](assets/diagramas/MANIFEST.md#3-catálogo-detallado-modelos-de-análisis-y-casos-de-uso-72-diagramas).
- **31 Diagramas de Análisis de Objetos BCE (`DG-AO-01`..`DG-AO-30` y `DG-AO-04.1`):** Matriz BCE en [`FD04-EPIS-Informe_SAD_Analisis.md`](FD04-EPIS-Informe_SAD_Analisis.md#45-modelo-de-análisis-de-objetos-patrón-bce-para-los-31-casos-de-uso) y compendio en [`DIAGRAMS.md`](DIAGRAMS.md).
- **Secuencias Técnicas de Diseño (`DG-DSEQ-04, 08, 10, 12, 17, 20, 21, 29, 30`) y Vistas UWE:** En [`FD05-EPIS-Informe_SAD_Diseno.md`](FD05-EPIS-Informe_SAD_Diseno.md) y [`MANIFEST.md`](assets/diagramas/MANIFEST.md).
- **Antecedente Histórico `DG-13` (DOC-025):** Declarado obsoleto para el análisis en [`FD04-EPIS-Informe_SAD_Analisis.md`](FD04-EPIS-Informe_SAD_Analisis.md#132-dictamen-formal-de-obsolescencia-de-dg-13-para-la-fase-de-análisis); sustituido por `DG-SAD-A01`, `DG-SAD-A02` y `DG-12`.
- **Consolidación RBAC e Identidad (`docs/refactor/`):** Las matrices [`IDENTITY_AND_ROLES.md`](refactor/IDENTITY_AND_ROLES.md), [`RBAC_ACCESS_MATRIX.md`](refactor/RBAC_ACCESS_MATRIX.md) y [`ROLE_NAVIGATION_MATRIX.md`](refactor/ROLE_NAVIGATION_MATRIX.md) complementan las secciones `§15`–`§17`.

## 28. Estado Vigente vs Arquitectura Objetivo y Pendientes (`fe87552`)
- **Implementado y certificado técnicamente en `traceflow_cert` (Fases 0 a IV — `44/69 = 63.8%`):** Esquema de **40 tablas físicas**, **23 triggers**, 11 módulos NestJS (`AuthModule`, `UsersModule`, `OrganizationsModule`, `ProjectsModule` + `MIMCP`, `GitHubModule` + `ProjectActivationService`, `EcsModule`, `RfcsModule`, `EcnsModule`, `AuditModule`, `DatabaseModule`, `HealthModule`) y **25 rutas operativas SPA** (`GIT-01..08`, `ACT-01..10`, `GCS-01..09`, `RFC-01..07`).
- **Verificado operativamente en DEV (`traceflow_mvp_dev`):** Despliegue local en PostgreSQL 17.12 (`127.0.0.1:5433`), migración `202612160001` aplicada para `CU-20`, túnel `ngrok` restringido vía proxy `3228`, consolidación `DEF-MVP-03` y activación real de `PRJ-INV-001` (`JMedina255/Sistema_Gestion_Inventarios`) en `ACTIVO` con `DA-04` y `7/7` requisitos.
- **Pendiente de aceptación manual (`Fase V` `QA-01..08`):** Validación humana integral del flujo `PU-01..PU-09` en DEV (incluyendo **`CU-20`**, cuya migración aplicada en DEV y certificación técnica en CERT **no equivalen a aceptación manual**), actas PCA/FCA y regresión candidata.
- **Pendiente de implementación (`Fase VI+` y alcance futuro):** `MOD-08` Incidencias (`/incidents`, `CU-23..25` y auto-incidencia `OUT_OF_BAND` `RN-16`), `MOD-09` Reportes exportables (`/reports`, `CU-28`), visor UI `/audit` (`CU-27`), `Policy Gate` GitHub Checks API (`RF-25`), automatización `CU-15/16`, archivo UI `CU-35` desde `CERRADO`/`HISTORICO_PENDIENTE_GITHUB`, envío SMTP real, almacenamiento binario de adjuntos RFC, modalidad contenerizada/laboratorio (`ADR-010`) y normalización opcional al español `REF-01.5` (`DG-ER-OBJETIVO`).

## 29. Inicialización de Proyectos, Gobernanza GitHub y Salvaguardas SCM (`INIT-H01` Homologado)
*(Nota de homologación `DOC-MVP-03`: esta sección actualiza el diseño original `INIT-H01-R` respecto de lo finalmente implementado hasta `fe87552`, manteniendo los identificadores normativos).*
- **Gobernanza Multitenant e Integridad (`DA-01`, `DA-02`, `DA-06`):** Entidades `organization` y `organization_member`, membresía activa obligatoria (`RN-10`, `RN-11`) blindada por `trg_check_user_project_assignment_org` y `trg_check_project_team_role_org`, más tabla `user_invitation` (`trg_enforce_invitation_security` prohíbe invitar `PU-08`).
- **Modelo Canónico de Estados:** Máquina de 8 estados (`BORRADOR`, `EN_CONFIGURACION`, `PENDIENTE_VALIDACION`, `ACTIVO`, `SUSPENDIDO`, `CERRADO`, `ARCHIVADO`, `HISTORICO_PENDIENTE_GITHUB`).
- **Autoridad de `CU-35`:** `PU-09` responsable (con `can_create_projects` en alta y membresía `DA-06`) valida, activa (`DA-04`), suspende, reactiva y cierra; `PU-05` asignado conserva el archivo desde `CERRADO`. Transiciones y auditoría SHA-256 (`EVT-PRJ-SCM-ACTIVATED`) comparten transacción (`FOR UPDATE`, `HTTP 403`/`412`).
- **Asistente Híbrido de 6 Etapas (`DA-05`, `RN-14`, actualización sobre el diseño inicial de 5 pasos):** Persistencia combinada en `project_setup` y revisiones inmutables versionadas (`project_team_revision`, `project_methodology_snapshot`, `project_planning_revision`, `project_deliverables_revision`, `project_github_config_revision`) cubriendo 6 etapas navegables: (1) Identidad/Organización, (2) Equipo y roles con propuesta automática de único perfil elegible confirmable manualmente, (3) Metodología `MIMCP` y WBS, (4) Entregables y RACI, (5) Integración GitHub (`create-draft` permanece solo como soporte en borrador), y (6) Validación de **7 compuertas** y Activación `DA-04`.
- **Integración GitHub App Segura (`DA-03`, `DA-04`, `RN-12`):** Gestión orgánica de instalaciones (`OWNER`/`ADMIN` Org) separada de la vinculación del proyecto (`PU-09`), Installation Access Tokens en memoria vía JWT RS256, `UPDATE_REF` acreditado exclusivamente sobre la referencia exacta autorizada (`RN-14`), revinculación formal tras `UNLINKED` preservando historial `[v2, v1]`, webhooks HMAC-SHA256 con trabajador concurrente (`FOR UPDATE SKIP LOCKED`, `claim_token`), y evaluación `RN-12` exigiendo cliente live sin fallback, HTTPS/TLS (`push` + `pull_request`) y entregas reales `PROCESSED` (`AUTORIZADO`/`OUT_OF_BAND`/`PENDIENTE_DE_CORRELACION`, excluyendo `ping`, `NONE` o simulados).
- **Guardas reales de escritura SCM (`DA-04`, `RN-13`):** Ejecutadas directamente en **`RfcsService.assertProjectDa04Active` (`HTTP 403` `DA04_*`)**, **`EcsService.assertProjectActiveScm` (`HTTP 412` `DA04_*`)** y **`EcnsService`** verificando estado `ACTIVO`, registro `DA-04` confirmado, vínculo `VALIDATED`, instalación `ACTIVE` y confirmación live vigente.
- **Alcance activo vs diferido en GitHub (`RF-25` / `RN-16`):** Operativa la correlación `RFC`/`ECN`/`ECS`, lectura de commits/comparación (`GCS-06..09`) y registro/auditoría `GITHUB_OUT_OF_BAND_DETECTED` e historial inmutable `config_item_path_history`; **pendientes de implementación futura:** *Policy Gate* en PRs vía GitHub Checks API (`check-runs`), etiquetas/tags Git automáticos desde líneas base y apertura automática de `incident_ticket` (`MOD-08`).
- **Mínimo Privilegio:** `traceflow_app` sin `DELETE` en tablas operativas y sin privilegios globales.

## 30. Remediaciones de Persistencia, Aislamiento y Transaccionalidad (INIT-H02-R)
- **Transaccionalidad Atómica (`DatabaseService.transaction`):** Operaciones compuestas (creación de organización/miembro, creación de proyecto/asignación, actualización de estado de miembro) se ejecutan dentro de transacciones atómicas `BEGIN ... COMMIT / ROLLBACK` compartiendo un `PoolClient` para garantizar consistencia ACID.
- **Fail-Fast Sin Fallbacks Silenciosos:** En modo PostgreSQL, cualquier ausencia de tabla (error `42P01`) o fallo relacional produce una excepción HTTP controlada (`ServiceUnavailableException` 503 / `ForbiddenException` 403), eliminando sustituciones silenciosas por datos en memoria. Mocks restringidos a `DATABASE_MODE=mock`.
- **Mínimo Privilegio de Asignaciones (`H02-R01`):** Otorgamiento explícito de `SELECT, INSERT, UPDATE` sobre `traceflow.user_project_assignment` al rol `traceflow_app`, reteniendo la revocación total de `DELETE`.
- **Segregación Estricta SoD (`H02-R06`):** Validación en backend del rol activo `activeRoleId === 'PU-02'` para la inicialización institucional y de proyectos, bloqueando intentos de adopción pasiva desde `allowedRoleIds`. La suspensión de membresías revoca automáticamente el acceso operacional a los proyectos.
- **Estrategia Segura de Recuperación y Rollback (PITR):** Procedimiento de reversión condicional que aborta si existen datos dependientes post-migración, preservando la información y redirigiendo a copias de seguridad Point-In-Time-Recovery (PITR).
- **Certificación Aislada en PostgreSQL:** Batería de 10 escenarios ejecutados en motor PostgreSQL 14+ aislado (`pg-mem`) certificando transaccionalidad, disparadores de integridad `DA-06`, concurrencia y seguridad.

## 31. Certificación Real de PostgreSQL y Cierre de Persistencia (INIT-H02-V)
- **Certificación Física sobre PostgreSQL 16.14 Real:** Ejecución secuencial y limpia de la cadena completa de migraciones históricas (`202611250001`, `202611250002`, seeds, `202611250003` y `202611260001`) sobre una instancia relacional física en `127.0.0.1:5432`, verificando tablas, FKs, restricciones CHECK, triggers y permisos reales de `traceflow_app`.
- **Auditoría Física Real SHA-256:** Verificación de la función `append_audit_log` con encadenamiento de hash fidedigno utilizando la extensión `pgcrypto` bajo el esquema `extensions` (sin simulaciones ni mocks).
- **Aislamiento Obligatorio de Pruebas:** Implementación del guardián `assertSafeTestDatabase()` que detecta hosts remotos (`supabase.co`, `pooler.supabase.com`, `amazonaws.com`) y bloquea escrituras no autorizadas durante `npm test`. Exclusión automática de suites remotas en `vitest.config.ts`.
- **Eliminación de Condiciones de Carrera:** Serialización pesimista con bloqueo por fila (`SELECT id ... FOR UPDATE`) en `countActiveOwners` dentro de `DatabaseService.transaction()`, impidiendo la suspensión concurrente del último propietario institucional.
- **Revocación Efectiva de Acceso a Suspendidos:** Modificación de `RfcsService` para revocar consultas y creación de RFCs (HTTP 403 Forbidden) para usuarios suspendidos en la organización del proyecto.
- **Rollback Seguro sin CASCADE:** Eliminación de borrado en cascada en `202611260001_init_h02_organizations_and_projects_rollback.sql` y parametrización con marcas de tiempo dinámicas en UTC y LSN para restauración Point-In-Time-Recovery (PITR).
- **Cobertura de Certificación:** 15 pruebas físicas en `real-postgres-certification.spec.ts` (100% aprobadas), 77 pruebas backend (`npm test`) y 97 pruebas en prototipo frontend (189 pruebas en verde).

## 32. Cierre Final de Seguridad y Blindaje de Persistencia (INIT-H02-VF)
- **Protección contra Borrado Destructivo:** Establecimiento de lista blanca estricta de bases de datos descartables (`ALLOWED_DISPOSABLE_DATABASES`), prohibición de eliminación de bases no identificadas, remotas o de sistema, y formateo seguro mediante `quoteSqlIdentifier()` y `format(%I, %L)` en creación de roles.
- **Desacoplamiento Estricto de Permisos de Prueba:** La autorización de DML remoto (`ALLOW_REMOTE_TEST_DML`) no autoriza la eliminación destructiva de bases de datos (`DROP DATABASE`). Se exige la variable explícita `ALLOW_DESTRUCTIVE_DATABASE_RESET=true`.
- **Aislamiento No Destructivo de `npm test`:** Exclusión automática de las suites de recreación física de base de datos de la ejecución estándar de `npm test`. La certificación física se ejecuta exclusivamente vía comando explícito (`npm run test:real-postgres`).
- **Autorización SCM Obligatoria Fail-Closed:** Modificación de `RfcsService` para exigir validación obligatoria de membresía organizacional (error 503 ante falta de dependencia), rechazar proyectos sin organización (error 403), impedir que sesiones antiguas permitan el acceso a usuarios suspendidos, y preservar la lectura de expedientes históricos conforme a los estados del proyecto.
- **Salvaguarda Exhaustiva de Rollback:** Bloqueo de reversión en `202611260001_init_h02_organizations_and_projects_rollback.sql` ante cualquier adición o alteración de miembros en la organización semilla o cambios estructurales post-migración.
- **Cobertura Final Consolidada:** 15 pruebas físicas reales en `test:real-postgres`, 76 pruebas backend seguras en `npm test` (incluyendo 8 pruebas de salvaguardas destructivas y 10 pruebas SCM) y 97 pruebas en prototipo frontend (188 pruebas en verde).

## 33. Cierre de Observaciones Residuales de Persistencia, Rollback y Salvaguardas SCM (INIT-H02 Residuales)
- **Coherencia Total del Rollback con los Cuatro Fundadores Semilla:** Corrección del script `202611260001_init_h02_organizations_and_projects_rollback.sql` para validar íntegramente los 4 registros fundadores legítimos (`USR-001` como `OWNER ACTIVE`, `USR-002`..`USR-004` como `MEMBER ACTIVE`). Si no existen datos creados post-migración, la reversión elimina limpiamente las tablas `organization` y `organization_member`, elimina la columna `organization_id` de `project` y restaura el estado canónico `ACTIVE` de los proyectos históricos. Si se altera el rol o estado de cualquiera de los cuatro fundadores o se detectan nuevos miembros, el rollback aborta emitiendo `BLOQUEO DE SEGURIDAD`.
- **Salvaguarda de Gobernanza SCM Fail-Closed en Proyectos en Estado `ACTIVE`:** En `RfcsService.createRfc()`, un estado `ACTIVE` heredado o `ACTIVO` no autoriza la emisión de RFCs en modo PostgreSQL real hasta que la integración física con GitHub sea verificada en `INIT-H04` (DA-04, RN-12). Se rechaza con HTTP 403 Forbidden (`Operación rechazada (DA-04 / RN-12): El proyecto ... no dispone de una integración GitHub validada`).
- **Introspección de Socket PostgreSQL en Runtime y Desacoplamiento de Pruebas Externas:** En `real-db-helper.ts`, antes de ejecutar `DROP DATABASE`, se verifica en el motor PostgreSQL mediante `inet_server_addr()`, `current_database()` y `datistemplate` que la conexión sea estrictamente local (`127.0.0.1` / `::1`) y no una plantilla. En `run-supabase-tests.ts`, se eliminó la asignación automática de `ALLOW_REMOTE_TEST_DML=true`, requiriendo autorización previa y verificando que el host sea remoto vía `isRemoteDatabaseHost()`.
- **Cobertura de Certificación Física Ampliada:** 18 pruebas físicas en `real-postgres-certification.spec.ts` (100% aprobadas, incorporando `V-13`, `V-16`, `V-17` y `V-18`), 76 pruebas backend (`npm test`) y 97 pruebas en prototipo frontend (**191 pruebas consolidadas en verde**).

## 34. Implementación y Subsanación de Planificación de Proyectos (INIT-H03 / INIT-H03-R)
- **Entidades de Planificación Multiproyecto:** Creación de `project_setup`, `project_team_role`, `project_methodology`, `project_phase`, `project_milestone` y `project_deliverable` (**29 tablas físicas** en esquema `traceflow`).
- **Aislamiento Estricto y Transaccionalidad Atómica:** Aislamiento de mutación de roles por proyecto (HTTP 403), transaccionalidad atómica única por lote en `saveStep2Team`, y preservación acumulada sin regresión en `project_setup` (`GREATEST` y fusión `draft_payload` JSONB).
- **Cobertura Certificada:** 20 pruebas físicas en PostgreSQL 16 real para H03, 102 pruebas unitarias backend y 97 pruebas en prototipo frontend.

## 35. Integración Segura de Repositorios GitHub y Blindaje de Instalaciones (INIT-H04A / INIT-H04A-R)
- **Blindaje de Instalaciones de GitHub App (H04A-R02):** Creación de la entidad `traceflow.organization_github_installation` (catálogo físico de **31 tablas relacionales** en `traceflow`). Restricción estricta multiorganización: ningún proyecto puede operar sobre instalaciones ajenas a su organización (HTTP 403) y se valida la coincidencia de cuentas con GitHub API.
- **Eliminación de Modo Mock Implícito (H04A-R01):** Prohibición terminante de clientes simulados en modo operacional y producción; fail-closed en `createGitHubApiClient()` ante ausencia de credenciales de GitHub App.
- **Unicidad Canónica de Repositorios (H04A-R03):** Creación del índice `uq_active_github_repo_id` sobre `github_repo_id` (y auxiliar `uq_active_github_repo_name`), impidiendo duplicidad aun ante renombramiento de repositorios en GitHub.
- **Sincronización Transaccional de Estado y Degradación (H04A-R04):** `validateIntegrationAccess()` atómico en transacción: degradación de estado a `PERMISSION_DENIED`, conmutación de `project_setup.github_completed = false` y registro inmutable en auditoría SHA-256 (`GITHUB_INTEGRATION_DEGRADED`); recuperación a `true` mediante `GITHUB_INTEGRATION_VERIFIED`. Validación de ramas Git reales con `getBranch()`.
- **Salvaguardas de Rollback y Protección de Datos (H04A-R05):** Reversión en `202611260004` y `202611260003` bloqueada ante la existencia de datos operativos en las tablas de integración o instalación.
- **Cobertura Final Consolidada:** 19 pruebas físicas en `real-postgres-h04a-certification.spec.ts`, 20 pruebas en H03, 18 pruebas en H02 (**57/57 pruebas físicas en PostgreSQL 16 real**), **136 pruebas unitarias backend** y **97 pruebas en prototipo frontend** (**290 pruebas consolidadas en verde**).

## 36. Webhooks, Procesamiento Asíncrono y Sincronización Git (INIT-H04B)
- **Topología de Integración y Principio de Autoridad Dual:** GitHub funge como autoridad exclusiva sobre archivos versionados, repositorios, ramas y commits. TraceFlow funge como autoridad soberana de gobernanza SCM, catálogo de ECS, RFCs, aprobaciones CCB, auditoría inmutable y líneas base.
- **Recepción Segura y Validación Criptográfica:**
  1. Los endpoints `POST /api/v1/github/webhook` y `POST /api/v1/projects/:id/github/webhook` operan sin sesión humana (`AuthGuard` bypass) y capturan el cuerpo binario crudo mediante `{ rawBody: true }`.
  2. La autenticación perimetral valida la cabecera `X-Hub-Signature-256` utilizando HMAC-SHA256 con tiempo constante (`crypto.timingSafeEqual`). Secretos ausentes o inválidos en modo operativo/producción provocan rechazo inmediato (`401 Unauthorized` fail-closed).
  3. Desduplicación e idempotencia absoluta mediante la cabecera `X-GitHub-Delivery`: el índice único `uq_github_event_delivery` rechaza entregas duplicadas sin reprocesamiento (HTTP 202 Accepted).
- **Buffer Transaccional de Eventos y Desacoplamiento Asíncrono:**
  1. Todo webhook válido se persiste de inmediato en `traceflow.github_event` con estado `PENDING` y respuesta HTTP `202 Accepted` de latencia ultrabaja (< 50 ms), garantizando la continuidad ante ráfagas de GitHub.
  2. El procesador asíncrono `GitHubEventProcessorService` gestiona la máquina de estados del evento: `PENDING` -> `PROCESSING` -> `PROCESSED` (o `FAILED` con contador incremental hasta 3 intentos).
- **Inspección de Commits y Sincronización de Rutas ECS:**
  1. Ante eventos `push`, se inspecciona cada commit a través de `IGitHubApiClient.getCommit()`, extrayendo archivos agregados, modificados, eliminados y renombrados (`previous_filename`).
  2. Mapeo bidireccional contra el catálogo de Elementos de Configuración (`traceflow.config_item`): renombres y movimientos se reflejan en la base de datos y se archivan inmutablemente en `traceflow.config_item_path_history` (`RENAME`, `MOVE`, `DELETE`).
- **Detección de Cambios No Autorizados Fuera de Banda (Out-of-Band):**
  1. Si un commit altera archivos correspondientes a un ECS sin existir una orden de cambio (`change_order`) autorizada o un bloqueo activo (`sync_lock`), el procesador clasifica el evento como cambio fuera de banda.
  2. Emisión del evento de auditoría criptográfica `GITHUB_OUT_OF_BAND_DETECTED` registrando el commit SHA, autor Git, y rutas afectadas para su subsanación mediante apertura de incidencias. Los cambios legítimos se auditan como `GITHUB_GIT_SYNC_COMPLETED`.
- **Mínimo Privilegio de Base de Datos y Salvaguardas de Rollback:**
  1. Otorgamiento mínimo a `traceflow_app`: solo `SELECT, INSERT, UPDATE` sobre `github_event` y `config_item_path_history`. Privilegio `DELETE` revocado terminantemente.
  2. El script de reversión `202611260006_...rollback.sql` aborta con error fatal si existen eventos o historial de rutas registrados post-migración, protegiendo la custodia forense y orientando al uso de PITR.
- **Cobertura de Pruebas y Certificación:**
  1. **21 pruebas unitarias** en `github-webhooks.spec.ts` certificando firmas, idempotencia, procesamiento asíncrono, detección out-of-band y reintentos.
  2. **13 pruebas físicas** en `real-postgres-h04b-certification.spec.ts` sobre PostgreSQL 16 real.
  3. **Cobertura Total Consolidada:** 166 pruebas unitarias backend, 70 pruebas físicas en PostgreSQL 16 real, y 97 pruebas en prototipo frontend (**333 pruebas consolidadas en verde**).

## 37. Gobernanza, Idempotencia y Recuperación de Eventos Git (INIT-H04B-R)
- **Desacoplamiento Estricto entre Mensajes Git y Autorización SCM (H04B-R01):**
  1. Se eliminó la validación laxa por patrones de texto (`RFC-123`, `ECN-123`) en los mensajes de commit como mecanismo de autorización directa.
  2. La autorización formal exige verificar la existencia física de la solicitud en `traceflow.change_request`, comprobar que pertenezca al `project_id` del repositorio, validar que su estado sea formalmente aprobado (`AUTORIZADA`, `ORDEN_EMITIDA`, `EN_EJECUCION`, `EN_IMPLEMENTACION`), y confirmar la existencia de una orden de cambio activa en `traceflow.change_order` con segregación de funciones (SoD).
  3. Los commits sin expediente o no autorizados se clasifican como `PENDIENTE_DE_CORRELACION` u `OUT_OF_BAND`, impidiendo mutaciones canónicas en el inventario.
- **Preservación Canónica del Inventario ECS (H04B-R02):**
  1. Separación física y probatoria entre el estado canónico oficial (`traceflow.config_item`) y la evidencia observada en el árbol de Git (`traceflow.config_item_path_history`).
  2. Todo cambio de ruta no autorizado o fuera de banda se registra con `applied_to_ecs = false` y `status = 'PENDING' | 'REJECTED'`, manteniendo inmutable el atributo `file_path` oficial del ECS.
- **Autorización por Instalación y Repositorio (H04B-R03):**
  1. Resolución unívoca de la integración mediante `github_repo_id`, exigiendo estado operativo `VALIDATED`.
  2. Comparación estricta entre el `installation_id` del evento y el registrado en la integración del proyecto.
  3. Comprobación obligatoria de estado `ACTIVE` en `traceflow.organization_github_installation`. Cualquier discrepancia o suspensión marca el evento como `FAILED` con auditoría de seguridad y rechazo sin procesamiento SCM.
- **Trabajador Persistente Concurrente con Lease Transaccional (H04B-R04):**
  1. Reemplazo del procesador en memoria desacoplado por un trabajador transaccional persistente basado en `FOR UPDATE SKIP LOCKED`.
  2. Atributos de lease en `traceflow.github_event`: `locked_by VARCHAR(100)`, `locked_at TIMESTAMPTZ`, `lease_expires_at TIMESTAMPTZ`, e índice optimizado `idx_github_event_claimable`.
  3. Mecanismo de auto-recuperación de eventos abandonados con lease expirado (`lease_expires_at < NOW()`) y reanudación automática al iniciar el módulo NestJS (`OnModuleInit`).
- **Idempotencia Transicional de Rutas (H04B-R05):**
  1. Creación del índice único `uq_cip_history_commit_ecs_change` sobre `(config_item_id, git_commit_sha, change_type)`.
  2. Las entregas repetidas o reintentos se gestionan mediante `ON CONFLICT DO UPDATE`, asegurando convergencia y evitando colisiones de clave única o errores HTTP 500.
- **Seguridad Perimetral HTTP y Validación Binaria (H04B-R06):**
  1. Exigencia de `req.rawBody` Buffer nativo para el cómputo HMAC-SHA256, prohibiendo conversiones intermedias vía `JSON.stringify()`.
  2. Límite estricto de tamaño de payload de 5MB con excepción controlada `PayloadTooLargeException`.
  3. Validación de formato de `X-GitHub-Delivery` mediante regex `/^[a-zA-Z0-9_-]{1,128}$/`.
  4. Política fail-closed absoluta ante la ausencia de secretos en entornos no autorizados.
- **Gestión Integral de Revocaciones de GitHub (H04B-R07):**
  1. Procesamiento transaccional de eventos `installation` (`suspend`, `deleted`, `unsuspend`) e `installation_repositories` (`removed`, `added`).
  2. Ante suspensión o revocación, el estado de la integración conmuta a `PERMISSION_DENIED` y `project_setup.github_completed = false`, suspendiendo sincronizaciones activas sin destruir expedientes históricos ni configuraciones de proyecto.
- **Salvaguardas de Rollback y Cobertura Física Certificada:**
  1. Script `202611260007_init_h04b_r_webhooks_governance_and_worker_rollback.sql` con protección contra reversiones en presencia de eventos en procesamiento (`locked_by IS NOT NULL` o `status = 'PROCESSING'`), admitiendo forzado deliberado con `SET LOCAL traceflow.allow_force_h04_rollback = 'true'`.
  2. **17 pruebas físicas** en `real-postgres-h04b-certification.spec.ts` sobre PostgreSQL 16 real.
  3. **24 pruebas unitarias** en `github-webhooks.spec.ts` certificando todos los requisitos de gobernanza.
  4. **Cobertura Total Consolidada:** 169 pruebas unitarias backend, 74 pruebas físicas en PostgreSQL 16 real, y 97 pruebas en prototipo frontend (**340 pruebas consolidadas en verde**), con 0 errores de compilación `tsc --noEmit`.

## 38. Cierre Final de Aceptación de Gobernanza, Leases y Recuperación Continua (INIT-H04B-C)
- **Verificación Efectiva de Autorización SCM Multinivel:**
  1. Comprobación exhaustiva en persistencia PostgreSQL real de la solicitud de cambio (`traceflow.change_request`), verificando que se encuentre formalmente aprobada (`AUTORIZADA`, `ORDEN_EMITIDA`, `EN_EJECUCION`, `EN_IMPLEMENTACION`).
  2. Existencia de una orden de cambio vigente (`traceflow.change_order`) correspondiente a la misma RFC, con segregación de funciones (SoD) estricta.
  3. Comprobación de que el ECS asignado a la ECN pertenezca al mismo proyecto del repositorio Git.
  4. Exigencia de bloqueo activo `traceflow.sync_lock` coherente con la ECN y el ECS. Si el bloqueo está ausente, el evento permanece como `PENDIENTE_DE_CORRELACION`.
  5. Verificación de identidad del ejecutor Git: debe corresponder a un usuario activo en `traceflow.app_user` con rol técnico activo en `traceflow.project_team_role` (`DEVELOPER`, `LEAD_DEVELOPER` o `SCM_ADMIN`).
  6. Correspondencia estricta de alcance de archivos modificados (`files` / `previous_filename`): archivos ajenos al ECS objetivo de la ECN no mutan la ruta canónica en `traceflow.config_item`, registrándose en `traceflow.config_item_path_history` con `applied_to_ecs = false` y `status = 'REJECTED'`.
- **Recuperación Continua y Ciclo de Vida del Trabajador:**
  1. Temporizador continuo y periódico (`startPolling(5000)` / `stopPolling()`) acoplado al ciclo de vida NestJS (`OnModuleDestroy`), operando de forma autónoma sin depender de nuevos webhooks entrantes.
  2. Recuperación proactiva de eventos pendientes o con lease expirado tras reinicios del servicio en lotes acotados (`LIMIT $2`).
  3. Liberación ordenada y graceful de leases transaccionales (`releaseWorkerLeases()`) durante el apagado del módulo.
- **Propiedad del Lease Atómica y Prevención de Split-Brain con `claim_token`:**
  1. Migración DDL `202611260008_init_h04b_c_governance_and_leases.sql`: adición de la columna `claim_token UUID` a `traceflow.github_event`.
  2. Al adquirir un lote con `claimEvents()`, se genera un identificador unívoco efímero (`gen_random_uuid()`).
  3. Modificación atómica de `releaseEvent()` exigiendo coincidencia simultánea de `workerId` y `claim_token` (`WHERE id = $1 AND ($5::text IS NULL OR locked_by IS NULL OR locked_by = $5) AND ($6::uuid IS NULL OR claim_token IS NULL OR claim_token = $6)`).
  4. Si el lease expiró y el evento fue reclamado concurrentemente por otro trabajador, la liberación retorna `null`, se descartan mutaciones canónicas en el ECS y se previenen colisiones de split-brain.
- **Coherencia del Ciclo de Vida de Instalaciones de GitHub:**
  1. Actualización de la restricción `CHECK` sobre `traceflow.organization_github_installation` para admitir formalmente el estado `DELETED`.
  2. Procesamiento transaccional de eventos `installation.deleted`: actualización del registro de instalación a `DELETED` e invalidación sincronizada de las integraciones activas del proyecto a `UNLINKED` (`project_setup.github_completed = false`) sin eliminación física ni pérdida de historial.
- **Protección de Rollback y Seguridad HMAC Fail-Closed:**
  1. Scripts de reversión `202611260008` y `202611260007` blindados contra la eliminación de estructuras si existen registros con `claim_token` asignado, instalaciones en `DELETED`, eventos correlacionados o rutas aplicadas a ECS, requiriendo `SET LOCAL traceflow.allow_force_h04_rollback = 'true'` en pruebas.
  2. Validación estricta de secretos de webhooks en `getWebhookSecret()`: rechazo absoluto de `TEST_GITHUB_WEBHOOK_SECRET` en entornos de producción con excepción `InternalServerErrorException`.
- **Cobertura Física y Certificación Consolidada (`INIT-H04B-C`):**
  1. **9 escenarios de aceptación certificados** (`TDD-H04B-C-01`..`09`) en `backend/test/github-webhooks.spec.ts` (32 pruebas unitarias totales en la suite).
  2. **20 pruebas físicas certificadas** en `backend/test/real-postgres-h04b-certification.spec.ts` sobre PostgreSQL 16 real, validando competencia de leases concurrentes (`CERT-H04B-C-18`), ciclo de vida de instalación `DELETED` (`CERT-H04B-C-19`), control de `sync_lock` (`CERT-H04B-C-20`) y reversión completa de migraciones 11, 10 y 9.
  3. **Cobertura Consolidada al cierre de H04B-C:** 177 pruebas unitarias backend, 77 pruebas físicas en PostgreSQL 16 real (18 H02, 20 H03, 19 H04A-R, 20 H04B-C), y 97 pruebas en prototipo frontend (**351 pruebas consolidadas en verde**), con 0 errores `tsc --noEmit`.

## 39. Consolidación Arquitectónica MVP (`PU-08`/`PU-09`, `MIMCP`, Fases I–IV y `DEF-MVP-03`)
Tras el cierre de `INIT-H04B-C` (`§38`), la evolución arquitectónica hasta la línea base `fe87552` consolidó cuatro bloques sobre PostgreSQL `17.12` (`traceflow_cert` y `traceflow_mvp_dev`):
1. **Administración Global (`UsersModule`) y `MIMCP` Versionado (`202611260009`..`202612020001`):** Catálogo de 9 roles (`PU-01..PU-09`), cuentas/invitaciones exclusivas de `PU-08` (`/admin/users`), plantillas inmutables (`methodology_template`, `content_hash`) y revisiones inmutables versionadas para planificación, equipo, entregables y configuración Git (`trg_preserve_confirmed_*`).
2. **Certificación Live GitHub (`GIT-06..08`) y Activación SCM por 7 Compuertas (`ACT-01..10`):** Ciclo live completo sobre sandbox (`VALIDATED v1 → UNLINKED → OPERATIONAL_BLOCKED → v2 [v2, v1]`, `UPDATE_REF` por rama exacta), certificación live de webhook (`ACT-06` con `ngrok`) y transición transaccional `DA-04` (`ProjectActivationService`, `POST /projects/:id/activate`, `FOR UPDATE`, auditoría `EVT-PRJ-SCM-ACTIVATED`).
3. **Gestión de Configuración (`EcsModule` `GCS-01..09`) y Control de Cambios (`RfcsModule`/`EcnsModule` `RFC-01..07`):** Inventario `ECS` por librerías (`TRABAJO`/`SOPORTE`/`MAESTRA`), líneas base congeladas `CU-20` (`202612160001_gcs_baseline_app_grants.sql` aplicada en DEV y CERT, pendiente de aceptación manual en Fase V), comparador/trazabilidad solo lectura, admisión/subsanación/impacto/Doble Llave/CCB (`CU-04..07`, `CU-30`), órdenes ECN (`CU-08`), `check-out`/`sync_lock`, implementación, QA/no conformidad (`CU-17/18/19`), UAT (`CU-29`), `check-in` (`CU-12`) y rollback (`CU-21/22`).
4. **Resiliencia GitHub y Experiencia del Asistente (`DEF-MVP-03`):** Reintento controlado en `fetchGitHubRead` (`8000 ms`, `1` reintento), eliminación de llamadas redundantes intra-petición en `resolveScmGitHubEligibility`, distinción `TIMEOUT`/`REMOTE_REJECTION`/pérdida real de precondiciones, badges `RN-12`, propuesta automática de rol único sujeta a confirmación y refresco de ramas sin `Ctrl+F5`.

## 40. Inventario de Diagramas Pendientes de Actualización para `DOC-MVP-04`
Con el fin de preparar `DOC-MVP-04` sin regenerar indiscriminadamente diagramas ya válidos, se establece el inventario oficial de piezas afectadas en [`docs/DIAGRAMS.md`](DIAGRAMS.md) y `docs/assets/diagramas/`:

| Diagrama(s) | Tipo / Estado Actual | Brecha Frente a `fe87552` y SRS v2.1 | Acción Requerida en `DOC-MVP-04` |
|---|---|---|---|
| `DG-05`, `DG-06` | Casos de uso generales (`APROBADO` v1.x) | Modelan solo `PU-01..07`, asignan `CU-01` a `PU-05` y omiten `PU-08`, `PU-09`, `Owner/Admin` Org y `CU-31..35`. | Actualizar actores y relaciones de `CU-01`, `CU-02`, `CU-31..35` conservando IDs. |
| `DG-INIT-02`, `DG-D02` | Componentes (`CANDIDATO`/`BORRADOR`) | Omiten `UsersModule`, `EcsModule`, `EcnsModule` y `ProjectActivationService`; `DG-D02` refleja solo `MOD-01..09`. | Incorporar los 11 módulos NestJS implementados (`AppModule`) y servicios clave. |
| `DG-D01`, `DG-D06` | Arquitectura Física y Despliegue (`BORRADOR`) | Refieren Node 24 / despliegue nube Supabase sin reflejar PostgreSQL `17.12 :5433`, DEV/CERT/DEMO, proxy `3228` + `ngrok` ni laboratorio planificado. | Alinear con `§7` y `§8` diferenciando DEV/CERT/DEMO, objetivo Docker y laboratorio pendiente. |
| `DG-ER-ACTUAL`, `DG-INIT-06` | Modelo ER Físico / Conceptual | Documentan modelo previo (`21`/`33` tablas) omitiendo las `7` tablas posteriores (`user_invitation`..`project_github_config_revision` = `40` tablas). | Incorporar las 40 tablas reales, `baseline`/`baseline_item` (`202612160001`) y FKs/triggers vigentes. |
| `DG-INIT-05`, `DG-INIT-09` | Actividades e Activación SCM (`CANDIDATO`) | Describen asistente de **5 pasos** y `ProjectActiveGuard` genérico; omiten propuesta de rol único, 7 checks `DA-04`, `RN-12` no-`NONE` y clasificación transitoria. | Actualizar a **6 etapas**, 7 compuertas y guardas `RfcsService`/`EcsService`/`EcnsService`. |
| `DG-INIT-07`, `DG-INIT-08` | Secuencias GitHub (`CANDIDATO`) | `DG-INIT-07` no separa `Owner/Admin` Org (`installations`) vs `PU-09` (`link`/`branch`); `DG-INIT-08` (`create-draft`) está solo en estado borrador/diferido. | Diferenciar roles en `DG-INIT-07` y etiquetar alcance diferido de `DG-INIT-08`. |
| `DG-INIT-10`, `DG-UWE-NAV-01..08` | Navegación SPA TO-BE y UWE | Omiten rutas reales `/admin/users`, `/projects/:id/ecs`, `/baselines`, `/ecns/*`, `/qa/validation/:rfcId`, `/rfcs/:id/uat` y `PU-08`/`PU-09`. | Sincronizar con las 25 rutas operativas y 4 placeholders actuales de `AppRouter.tsx`. |
| `DG-INIT-11` | Arquitectura operativa GitHub-SCM | Presenta `Policy Gate` Checks API y auto-incidencia `OUT_OF_BAND` como flujo ya activo. | Diferenciar gráficamente lo implementado (`webhook` + correlación + auditoría `OUT_OF_BAND`) de lo pendiente (`Checks API` / `MOD-08`). |
| `DG-03`, `DG-04`, `DG-07..11`, `DG-12`, `DG-SEQ-*`, `DG-AO-*`, `DG-DSEQ-*`, `DG-ACT-*` | Resto del catálogo (`DIAGRAMS.md`) | Estructuralmente válidos como línea base TO-BE v2 (`TB-07` 14 estados, BCE, bibliotecas). | **Conservar sin regenerar**, salvo ajuste menor de etiqueta `PU-05`/`PU-09` si existiera en `DG-03` o `DG-ACT-01`. |

---

*SAD Consolidado de TraceFlow SCM — Versión 2.1 (`DOC-MVP-03`) — Base código `fe87552` / SRS `05e01ee` — C-SharkTeam / ÉXODO S.A.C.*
