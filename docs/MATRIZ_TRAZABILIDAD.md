# Matriz Integral de Trazabilidad — TraceFlow SCM

> **Proyecto:** TraceFlow SCM — Sistema de Gestión de Configuración de Software y Control de Cambios
> **Organización Cliente:** ÉXODO S.A.C. | **Equipo:** C-SharkTeam
> **Documento:** `docs/MATRIZ_TRAZABILIDAD.md` — **Versión:** `2.1` (`DOC-MVP-03`)
> **Rama:** `feat/mvp-integral-traceflow` | **Línea Base Código:** `fe87552` | **Referencia:** [`FD03-EPIS-Informe_SRS.md`](FD03-EPIS-Informe_SRS.md) (v2.1, `05e01ee`), [`SAD_FINAL.md`](SAD_FINAL.md) (v2.1), [`DICCIONARIO_DATOS.md`](DICCIONARIO_DATOS.md) (v2.1)
> **Estado:** Homologado con implementación MVP Fases 0–IV (`44/69 = 63.8%`; **Fase V de aceptación manual pendiente**)
> **Fecha de homologación:** 16 de diciembre de 2026

> [!NOTE]
> **Convención de estados reales (`DOC-MVP-03`):**
> Se distinguen explícitamente los estados `Implementado`, `Certificado técnicamente` (`traceflow_cert`), `Verificado operativamente` (`traceflow_mvp_dev` / `PRJ-INV-001`), `Pendiente de aceptación manual` (Fase V `QA-01..08`) y `Pendiente de implementación` (Fases VI+ / iteraciones futuras). Ninguna migración DDL ni certificación técnica sustituye la aceptación manual de Fase V (incluido **`CU-20`**).

---

## 1. Matriz de Trazabilidad Funcional (`RF` / `RNF` / `RN` → `CU` → Actor → Módulo → Componente → Endpoint → Datos → Evidencia → Estado)

| ID (`RF` / `RNF` / `RN`) | Caso(s) de Uso | Actor(es) Principal(es) | Módulo | Componente (Backend / UI) | Endpoint(s) | Datos / Tablas (Actual → Objetivo) | Evidencia Técnica | Estado Real |
|---|---|---|---|---|---|---|---|---|
| **RF-01** (`RN-10`, `RNF-01`) Gestión de Usuarios, Perfiles (`PU-01..09`) e Invitaciones | `CU-01` | `PU-08` (admin exclusivo `/admin/users`), `PU-01..09` | `MOD-01` | `AuthController`, `UsersController` / `LoginView`, `AdminUsersView` | `POST /api/v1/auth/{login,logout}`, `GET /auth/me`, `GET/POST/PATCH/PUT /api/v1/admin/{users,invitations}*` | `app_role`, `app_user`, `user_role_assignment`, `user_session`, `user_invitation` → `rol_aplicacion`, `usuario`, `asignacion_rol_usuario`, `sesion_usuario`, `invitacion_usuario` | `auth.spec.ts`, `users-admin.spec.ts`, `auth.spec.mjs`, `enterprise.rbac.spec.mjs` | **Implementado; Verificado operativamente (`DEV`); Pendiente de aceptación manual (Fase V)** *(envío SMTP/OAuth de invitaciones pendiente)* |
| **RF-02** (`DA-01`, `DA-02`, `RN-15`, `RNF-01`) Gestión de Proyectos y Ciclo de Vida | `CU-02`, `CU-03`, `CU-32`, `CU-35` | `PU-09` (`can_create_projects`), `PU-05` (archivo `CERRADO`), `PU-01..09` | `MOD-02` | `ProjectsController`, `ProjectsService` / `ProjectsDirectoryView`, `ProjectDetailView`, `ProjectCreateWizard` | `POST/GET /api/v1/projects`, `GET /api/v1/projects/:id`, `POST /api/v1/projects/:id/activate` | `project`, `user_project_assignment`, `project_setup` → `proyecto`, `asignacion_proyecto_usuario`, `configuracion_asistente` | `projects.spec.ts`, `projects-h02.spec.ts`, `real-postgres-act0709*`, `real-postgres-act10*` | **Implementado; Certificado técnicamente (`CERT`); Verificado operativamente (`DEV`); Pendiente de aceptación manual (Fase V)** *(archivo UI desde `CERRADO` pendiente)* |
| **RF-03** (`RN-02`, `RN-04`, `RN-13`, `RNF-03`) Identificación y Catálogo ECS | `CU-09`, `CU-13` | `PU-05`, `PU-09` (pre-ECN) | `MOD-03` | `EcsController`, `EcsService`, `EcsRepository` / `ProjectEcsWorkspaceView`, `EcsFormModal`, `EcsDetailPanel` | `GET/POST/PATCH /api/v1/projects/:id/ecs*` | `config_item`, `ecs_version`, `config_item_path_history` → `elemento_configuracion`, `version_ecs`, `historial_ruta_ecs` | `ecs-gcs0105.spec.ts`, `real-postgres-gcs0105*`, Chromium `gcs-01-05` | **Implementado; Certificado técnicamente (`CERT`); Pendiente de aceptación manual (Fase V)** |
| **RF-04** (`RN-01`, `RN-07`, `RN-11`, `RN-13`) Registro y Subsanación de RFC | `CU-04`, `CU-04.1`, `CU-05` | `PU-01`, `PU-02` | `MOD-04` | `RfcsController`, `RfcsService`, `RfcsRepository` / `RfcCreateView`, `RfcEditView`, `RfcListView`, `RfcDetailView` | `GET/POST /api/v1/rfcs`, `GET /rfcs/:id`, `POST /rfcs/:id/review`, `PATCH /rfcs/:id/resubmit` | `change_request`, `audit_log` → `solicitud_cambio`, `registro_auditoria` | `rfcs.spec.ts`, `rfcs-rfc0103.spec.ts`, `real-postgres-rfc0103*`, Chromium `rfc-01-03` | **Implementado; Certificado técnicamente (`CERT`); Pendiente de aceptación manual (Fase V)** *(adjuntos binarios, `AMB-04` y duplicados pendientes)* |
| **RF-05** (`RN-05`, `RN-07`, `RN-11`) Clasificación y Análisis de Impacto Técnico | `CU-05`, `CU-06`, `CU-30` | `PU-02`, `PU-03` | `MOD-04` | `RfcsController`, `RfcsService` / `RfcDetailView`, `RfcImpactAnalysisView`, `RfcMinorApprovalView` | `POST /api/v1/rfcs/:id/{review,impact-assessment,minor-authorization}` | `change_request`, `impact_assessment`, `change_authorization` → `solicitud_cambio`, `informe_impacto`, `autorizacion_cambio` | `rfcs-rfc0103.spec.ts`, `governance-negative.spec.ts`, `real-postgres-rfc0103*` | **Implementado; Certificado técnicamente (`CERT`); Pendiente de aceptación manual (Fase V)** |
| **RF-06** (`RN-01`, `SoD-05`) Evaluación y Aprobación Colegiada CCB | `CU-07` | `PU-04` (`CCB`) | `MOD-04` | `RfcsController`, `RfcsService` / `RfcCcbDeliberationView` | `POST /api/v1/rfcs/:id/ccb/{votes,resolve}` | `ccb_resolution`, `ccb_vote`, `change_request` → `resolucion_ccb`, `voto_ccb`, `solicitud_cambio` | `ccb.spec.mjs`, `rfcs-rfc0103.spec.ts`, `real-postgres-rfc0103*` | **Implementado; Certificado técnicamente (`CERT`); Pendiente de aceptación manual (Fase V)** |
| **RF-07** (`RN-01`, `RN-03`, `RN-13`) Emisión y Gestión de Órdenes (ECN/ECO) | `CU-08`, `CU-14`, `CU-30` | `PU-02`, `PU-04`, `PU-06` | `MOD-04`, `MOD-05` | `EcnsController`, `EcnsService`, `EcnsRepository` / `EcnsDirectoryView`, `EcnDetailView` | `GET/POST /api/v1/ecns`, `GET /ecns/{eligible-developers,:id,:id/github-evidence}` | `change_order`, `change_request` → `orden_cambio`, `solicitud_cambio` | `ecns-rfc0406.spec.ts`, `real-postgres-rfc0407*`, Chromium `rfc-04-07` | **Implementado; Certificado técnicamente (`CERT`); Pendiente de aceptación manual (Fase V)** |
| **RF-08** (`RN-04`, `RN-09`, `RN-13`) Gestión de Bibliotecas (`TRABAJO`/`SOPORTE`/`MAESTRA`) | `CU-10`, `CU-12` | `PU-05`, `PU-06`, `PU-07`, `PU-01` | `MOD-05` | `EcnsController`, `EcnsService`, `EcsService` / `EcnsDirectoryView`, `EcnDetailView` | `POST /api/v1/ecns/:id/{check-out,submit-implementation,check-in}` | `config_item`, `ecs_version`, `sync_lock` → `elemento_configuracion`, `version_ecs`, `bloqueo_sincronizacion` | `ecns-rfc0406.spec.ts`, `real-postgres-rfc0407*`, Chromium `rfc-04-07` | **Implementado; Certificado técnicamente (`CERT`); Pendiente de aceptación manual (Fase V)** *(almacén binario externo `StoragePort` diferido)* |
| **RF-09** (`RN-02`, `RN-06`) Control de Versiones y Bloqueo Exclusivo `sync_lock` | `CU-10`..`CU-14` | `PU-05`, `PU-06` | `MOD-05` | `EcnsService`, `EcsService` / `EcnDetailView`, `ProjectEcsWorkspaceView` | `POST /api/v1/ecns/:id/{check-out,check-in,rollback}`, `PATCH /projects/:id/ecs/:ecsId` | `sync_lock`, `ecs_version`, `config_item` → `bloqueo_sincronizacion`, `version_ecs`, `elemento_configuracion` | `real-postgres-rfc0407*`, `real-postgres-h04b*` (`uq_active_sync_lock_per_ecs`) | **Implementado; Certificado técnicamente (`CERT`); Pendiente de aceptación manual (Fase V)** |
| **RF-10** (`RN-09`, `SoD-02`) Pruebas, Certificación QA y Aceptación UAT | `CU-15`, `CU-16`, `CU-17`, `CU-18`, `CU-29` | `PU-07` (QA), `PU-01` autor (UAT), `PU-06` (locales) | `MOD-06` | `EcnsController`, `EcnsService` / `EcnDetailView` (`qa`/`uat`) | `POST /api/v1/ecns/:id/{qa,uat}` | `qa_certification`, `uat_acceptance`, `change_order` → `certificacion_qa`, `aceptacion_uat`, `orden_cambio` | `ecns-rfc0406.spec.ts`, `real-postgres-rfc0407*`, `enterprise.rbac.spec.mjs` | **Implementado y Certificado técnicamente (`CU-17/18/29`); Pendiente de aceptación manual (Fase V)** *(`CU-15/16` automatización local/integración pendiente)* |
| **RF-11** (`RN-08`, `RN-09`) Reporte de No Conformidad y Re-testeo | `CU-18`, `CU-19` | `PU-07`, `PU-06` | `MOD-06` | `EcnsController`, `EcnsService` / `EcnDetailView` (`qa`) | `POST /api/v1/ecns/:id/qa` (retorno `NO_CONFORME`) | `qa_certification`, `change_order`, `change_request` → `certificacion_qa`, `orden_cambio`, `solicitud_cambio` | `ecns-rfc0406.spec.ts`, `real-postgres-rfc0407*` | **Implementado; Certificado técnicamente (`CERT`); Pendiente de aceptación manual (Fase V)** |
| **RF-12** (`RN-06`, `RN-08`) Rollback y Cancelación de Órdenes | `CU-21`, `CU-22` | `PU-05`, `PU-01`, `PU-04` | `MOD-05` | `EcnsController`, `EcnsService` / `EcnsDirectoryView`, `EcnDetailView` | `POST /api/v1/ecns/:id/rollback` | `sync_lock`, `change_order`, `change_request`, `ecs_version` → `bloqueo_sincronizacion`, `orden_cambio`, `solicitud_cambio`, `version_ecs` | `ecns-rfc0406.spec.ts`, `real-postgres-rfc0407*` | **Implementado; Certificado técnicamente (`CERT`); Pendiente de aceptación manual (Fase V)** |
| **RF-13** (`RN-02`, `RN-04`, `RNF-03`) Gestión de Líneas Base Congeladas | `CU-20` | `PU-05` (custodia/creación/obsolescencia) | `MOD-05` | `BaselinesController`, `EcsService`, `EcsRepository` / `ProjectBaselinesPanel`, `ProjectEcsWorkspaceView` | `GET/POST /api/v1/projects/:id/baselines{,/:baselineId}`, `PATCH /baselines/:baselineId/obsolete` | `baseline`, `baseline_item`, `ecs_version` → `linea_base`, `elemento_linea_base`, `version_ecs` | `ecs-gcs0609.spec.ts`, `real-postgres-gcs0609*`, Chromium `gcs-06-09`, migración `202612160001` | **Implementado; Certificado técnicamente (`CERT`); Migración DEV aplicada (`202612160001`); Pendiente de aceptación manual (Fase V — NO validado manualmente aún)** |
| **RF-14** (`RN-07`, `RN-09`) Cierre Formal del Cambio y Estados Terminales | `CU-05`, `CU-07`, `CU-12`, `CU-22`, `CU-30` | `PU-02`, `PU-04`, `PU-05`, `PU-01` | `MOD-04`, `MOD-05` | `RfcsService`, `EcnsService` / `RfcDetailView`, `EcnDetailView` | `POST /rfcs/:id/{review,minor-authorization,ccb/resolve}`, `POST /ecns/:id/{check-in,rollback}` | `change_request`, `change_order`, `ecs_version` → `solicitud_cambio`, `orden_cambio`, `version_ecs` | `rfc.views.spec.mjs`, `real-postgres-rfc0103*`, `real-postgres-rfc0407*` | **Implementado; Certificado técnicamente (`CERT`); Pendiente de aceptación manual (Fase V)** *(notificaciones SMTP pendientes)* |
| **RF-15** (`RN-16`) Gestión de Incidencias y Derivación a RFC | `CU-23`, `CU-24`, `CU-25` | `PU-01`, `PU-02` | `MOD-08` | `ScreenPlaceholder` (`/incidents`, `/incidents/:incidentId`; sin módulo backend) | *(Pendiente: `/api/v1/incidents`)* | `incident_ticket`, `change_request` → `incidencia`, `solicitud_cambio` | DDL base `202611250001` | **Pendiente de implementación** *(tabla física creada sin flujos ni UI)* |
| **RF-16** (`RN-02`, `RN-03`) Trazabilidad Bidireccional y Comparación | `CU-13`, `CU-27`, `CU-33` | `PU-02..07`, `PU-09` | `MOD-03`, `MOD-05` | `EcsController`, `EcsService` / `VersionComparePanel`, `TraceabilityMatrixPanel` | `GET /api/v1/projects/:id/ecs/{compare,traceability}` | `config_item`, `ecs_version`, `baseline`, `change_request`, `change_order`, `github_event` | `ecs-gcs0609.spec.ts`, `real-postgres-gcs0609*`, Chromium `gcs-06-09` | **Implementado; Certificado técnicamente (`CERT`); Pendiente de aceptación manual (Fase V)** |
| **RF-17** (`RN-03`, `RNF-03`, `ADR-008`) Auditoría Inmutable Append-Only SHA-256 | `CU-26`, `CU-27` | `AuditModule`, `PU-04`, `PU-02`, `PU-05` | `MOD-07` | `AuditService`, `append_audit_log()` / `/audit` en `ScreenPlaceholder` | Uso interno transversal *(Pendiente visor UI `/api/v1/audit-logs`)* | `audit_log` → `registro_auditoria` | Verificación SHA-256 en todas las suites `real-postgres-*` (`403` entradas CERT) | **Implementado en Backend/BD y Certificado técnicamente (`CERT`); Pendiente visor UI (`/audit`) y aceptación manual (Fase V)** |
| **RF-18** Generación de Reportes y Tableros | `CU-28` | `PU-05`, `PU-02`, `PU-04`, Dirección | `MOD-09` | `DashboardView` (operativo); `/reports` en `ScreenPlaceholder` | `GET /api/v1/rfcs`, `GET /api/v1/projects` *(exportación pendiente)* | Consultas sobre `change_request`, `project` | `DashboardView` operativo | **Implementado parcialmente (`DashboardView`); Pendiente de implementación (`/reports` exportables en Fase VI)** |
| **RF-19** (`DA-02`, `DA-06`, `RN-10`, `RN-11`) Organizaciones y Membresías Multitenant | `CU-31`, `CU-01` | `Owner/Admin` Org, `PU-08` | `MOD-10` | `OrganizationsController`, `OrganizationsService`, `OrganizationsRepository` | `GET/POST /api/v1/organizations{,/:idOrSlug/members}`, `PATCH .../members/:userId/status` | `organization`, `organization_member` → `organizacion`, `miembro_organizacion` | `organizations.spec.ts`, `real-postgres-certification.spec.ts` | **Implementado; Certificado técnicamente (`CERT`); Pendiente de aceptación manual (Fase V)** |
| **RF-20** (`DA-01`, `DA-05`, `RN-14`, `RN-15`) Asistente Híbrido en 6 Etapas | `CU-32`, `CU-02`, `CU-03` | `PU-09` responsable | `MOD-02` | `ProjectsController`, `ProjectPlanningService` / `MethodologySetupView`, `ProjectWizardSteps`, `ProjectDetailView` | `GET/PUT/PATCH /api/v1/projects/:id/setup*` | `project`, `project_setup`, `project_*_revision` → `proyecto`, `configuracion_asistente`, `revision_*` | `real-postgres-h03*`, `real-postgres-act02..10*`, `teamRoleConfig.spec.mjs` | **Implementado; Certificado técnicamente (`CERT`); Verificado operativamente (`DEV`); Pendiente de aceptación manual (Fase V)** |
| **RF-21** (`DA-03`, `DA-04`, `RN-12`, `RN-14`, `RN-17`) Integración GitHub App Controlada | `CU-33` | `Owner/Admin` Org (App), `PU-09` (vínculo/ramas) | `MOD-11` | `GitHubController`, `GitHubService`, `HttpGitHubApiClient` / `ProjectGitHubConfig/Diagnostics/Directory/Events` | `GET/POST/PUT/PATCH /api/v1/projects/:id/github*`, `/organizations/:orgId/github-installations`, `POST /github/webhook` | `github_integration`, `organization_github_installation`, `github_event`, `project_github_config_revision` | `GIT-06..08` live, `ACT-06` `ngrok`, `github-integration/webhook-eligibility.spec.ts` | **Implementado; Certificado técnicamente (`CERT` + live Sandbox); Verificado operativamente (`DEV` `PRJ-INV-001`); Pendiente de aceptación manual (Fase V)** |
| **RF-22** (`DA-06`, `RN-11`) Equipo, Metodologías (`MIMCP`), WBS y Entregables RACI | `CU-34`, `CU-32` | `PU-09` responsable | `MOD-02` | `MethodologiesController`, `ProjectPlanningService`, `ProjectPlanGeneratorService` / `ProjectTeamConfigurator`, `ProjectDeliverablesConfigurator` | `GET /methodologies*`, `POST/GET/PUT /projects/:id/{team-members,methodology,phases,milestones,deliverables}*`, `PUT /setup/step-{2,3,4}` | `methodology_template`, `project_methodology*`, `project_team_role`, `project_phase/milestone/deliverable`, `project_*_revision` | `MIMCP 23/23` (`160/160` PG + `31/31` HTTP), `real-postgres-act02/03*`, `teamRoleConfig.spec.mjs` | **Implementado; Certificado técnicamente (`CERT`); Verificado operativamente (`DEV`); Pendiente de aceptación manual (Fase V)** |
| **RF-23** (`DA-04`, `RN-12`, `RN-13`, `RN-15`) 7 Compuertas y Activación SCM (`DA-04`) | `CU-35` | `PU-09` responsable | `MOD-11`, `MOD-02` | `ProjectActivationService`, `RfcsService`, `EcsService`, `EcnsService` / `ProjectActivationPanel` | `GET /api/v1/projects/:id/setup/activation-eligibility`, `POST /api/v1/projects/:id/activate` | `project`, `project_setup`, `github_integration`, `github_event`, `audit_log` | `project-activation-da04.spec.ts`, `real-postgres-act0709*`, `real-postgres-act10*`, `DEF-MVP-03` DEV | **Implementado; Certificado técnicamente (`CERT`); Verificado operativamente (`DEV` `PRJ-INV-001` 7/7 `ACTIVO`); Pendiente de aceptación manual (Fase V)** |
| **RF-24** (`RN-10`) Separación de Permisos Internos SCM vs Remotos GitHub | `CU-09`, `CU-33` | `PU-05`, `PU-09` | `MOD-03`, `MOD-11` | `EcsService`, `GitHubService` / `EcsGitHubResourcePicker`, `ProjectGitHubConfig` | `GET /projects/:id/ecs/github-resources`, `GET /projects/:id/github/repositories/:owner/:repo/collaborators` | `config_item`, `project_team_role`, `github_integration` | `ecs-gcs0105.spec.ts`, `real-postgres-gcs0105*`, `real-postgres-act05*` | **Implementado; Certificado técnicamente (`CERT`); Pendiente de aceptación manual (Fase V)** |
| **RF-25** (`RN-16`) Correlación GitHub, `OUT_OF_BAND` y `Policy Gate` | `CU-14`, `CU-33` | Sistema (`GitHubModule`), `PU-05`, `PU-06` | `MOD-11`, `MOD-05` | `GitHubEventProcessorService`, `EcnsService` / `EcnDetailView` (`github-evidence`), `ProjectGitHubEvents` | `POST /api/v1/github/webhook`, `GET /api/v1/ecns/:id/github-evidence`, `GET /projects/:id/github/events` | `github_event`, `config_item_path_history`, `change_request`, `change_order`, `audit_log` | `GIT-07` live, `github-webhooks.spec.ts`, `real-postgres-h04b*` | **Implementado parcialmente y Certificado técnicamente (`CORRELACIÓN` + auditoría `OUT_OF_BAND`); Pendiente de implementación (`Policy Gate` Checks API y auto-incidencia `MOD-08`)** |

---

## 2. Matriz de Trazabilidad No Funcional (`RNF-01`..`RNF-09`)

| RNF | Atributo / Norma | Regla / Decisión | Módulo(s) | Mecanismo en Backend / BD / UI | Prueba / Evidencia | Estado Real |
|---|---|---|---|---|---|---|
| **RNF-01** Seguridad, RBAC, `SoD` y Sesiones | `ADR-006`, `RN-10`, `RN-11` | `MOD-01`..`MOD-06`, `MOD-10`, `MOD-11` | Argon2id, cookie `HttpOnly` + `x-session-token`, Guards NestJS (`PU-01..PU-09`), `23` triggers SoD/org | `auth.spec.ts`, `users-admin.spec.ts`, `enterprise.rbac.spec.mjs`, `real-postgres-rfc*` | **Implementado; Certificado técnicamente (`CERT`); Pendiente de aceptación manual (Fase V)** |
| **RNF-02** Disponibilidad y Recuperación | `ADR-010`, `RN-08` | Infraestructura / `MOD-05` | PostgreSQL `17.12` local (`127.0.0.1:5433`), modo fail-closed sin fallback silencioso, diseño objetivo Docker (`RPO <= 24h`, `RTO <= 2h`) | `real-postgres-*` fail-closed + resiliencia `fetchGitHubRead` | **Implementado localmente en modo fail-closed; Modalidad de laboratorio / pre-producción (`99.9%` carga/DR) planificada y NO certificada empíricamente** |
| **RNF-03** Integridad Criptográfica SHA-256 | `ADR-008`, `RN-02`, `RN-03` | `MOD-05`, `MOD-07` | `append_audit_log()`, `ecs_version.sha256_checksum`, `content_hash` `MIMCP`, `trg_baseline*_frozen_guard` | Cadena SHA-256 verificada (`403` entradas CERT, `250+` DEV) | **Implementado; Certificado técnicamente (`CERT`); Pendiente visor `/audit` y aceptación manual (Fase V)** |
| **RNF-04** Usabilidad y Experiencia SPA | `ADR-002` | Transversal UI | React 19 + Vite 8 + Tailwind CSS 4 + 25 rutas operativas a `1280px` sin desborde | Playwright Chromium Fases II–IV (`h02`, `gcs`, `rfc`) + `navigation.spec.mjs` | **Implementado en 25 rutas; Certificado visualmente (`CERT` `1280px`); 4 rutas placeholder; Pendiente de aceptación manual (Fase V)** |
| **RNF-05** Rendimiento y Latencia API | `ADR-001`, `ADR-004` | Transversal | Pool `pg` parametrizado, reutilización intra-petición `withScmEligibilityContext`, timeout GitHub `8000 ms` + `1` reintento | Verificación DEV `PRJ-INV-001` (`DEF-MVP-03`) y suites HTTP | **Implementado y Verificado operativamente (`DEV`/`CERT`); Pruebas formales de carga de laboratorio pendientes** |
| **RNF-06** Portabilidad | `ADR-003`, `ADR-010` | Transversal | `.env` aislados por entorno (`DEV`/`CERT`/`DEMO`), PostgreSQL `17.12` local (`5433`), scripts `scripts/ops/operar.ps1` | Operación local Windows 11 + Node `v22.17.1` | **Implementado y Verificado operativamente (`DEV`/`CERT`); Contenedores Docker pendientes** |
| **RNF-07** Compatibilidad y Estándares API | `ADR-009` | Transversal | API REST JSON `/api/v1` con `ValidationPipe` estricto y `HttpExceptionFilter` | Suites `real-postgres-mimcp-http`, `act*`, `gcs*`, `rfc*` | **Implementado; Certificado técnicamente (`CERT`)** |
| **RNF-08** Mantenibilidad Modular | `ADR-001`, `ADR-003` | `MOD-01`..`MOD-11` | Monolito Modular NestJS (`11` módulos en `AppModule`), contratos `MIMCP` tipados | `tsc --noEmit`, `tsc -b`, `oxlint` (`0` errores) | **Implementado y Verificado (`0` errores build/lint)** |
| **RNF-09** Respaldo y Cumplimiento Normativo | Ley 29733 / D.L. 822 / `ADR-010` | `MOD-07`, Operaciones | Mínimo privilegio `traceflow_app`, bitácora inmutable, respaldos privados verificados por SHA-256 + `pg_restore` completo | `operar.ps1 -Accion Respaldo/Seguridad`, `202612160001` | **Implementado operativamente en respaldos locales; Pruebas DR/laboratorio pendientes** |

---

## 3. Matriz de aceptación MIMCP-01 a MIMCP-23 — B1.5-R4C

Numeración de trazabilidad introducida en R4A a partir del [diseño MIMCP, §§4–8](arquitectura/MIMCP_DISENO_TECNICO.md), vinculada a RF-20, RF-22, RNF-01 y RNF-03. Los resultados B1.1–B1.4 constan en [HANDOFF, §§23–26](evidence/mvp-h01/HANDOFF.md). **HTTP** identifica la [suite física HTTP](../backend/test/real-postgres-mimcp-http.e2e-spec.ts) (31/31 en R4B-C, 29 escenarios previos y 2 nuevos); **BD** es [persistencia B1.3](../backend/test/real-postgres-mimcp-persistence.spec.ts) (21/21 en R4A-R); **API** es [endpoints B1.4](../backend/test/real-postgres-mimcp-endpoints.spec.ts) (24/24 en R4A-R, llamadas a controlador). Un resultado histórico corresponde a la revisión registrada.

| ID | Criterio | Evidencia y estado |
|---|---|---|
| MIMCP-01 | Contrato declarativo tipado, completo y sin duplicados | **Demostrado en B1.1.** [Catálogo](../backend/test/methodology-catalog.spec.ts), 52/52. TypeScript volvió a pasar en R3. |
| MIMCP-02 | Cinco plantillas canónicas con IDs, categorías y versiones | **Demostrado.** B1.1, HTTP listado y detalle; BD siembra y coexistencia semántica. |
| MIMCP-03 | Roles metodológicos y RACI coherentes, sin elevar privilegios SCM | **Demostrado.** B1.1/B1.2 validan RACI. R4B-C asigna al equipo el perfil local PU-09 sugerido por PROJECT_MANAGER. Los roles activos y el permiso de alta de la cuenta permanecen iguales. El inicio de sesión como PU-09 y la configuración metodológica desde la sesión PU-01 son rechazados. |
| MIMCP-04 | Compatibilidad con SCRUM, CASCADA, KANBAN, HIBRIDA y UPT_ACADEMICA | **Demostrado en los casos focalizados.** Catálogo B1.1, H03 20/20 y 27/27. HTTP verifica el alias HIBRIDA con DevSecOps y 400 al combinar selectores contradictorios. |
| MIMCP-05 | Calendario UTC, casos límite y hash determinista | **Demostrado en B1.2.** [Generador](../backend/test/project-plan-generator.spec.ts), 28/28; HTTP confirma hash estable para DevSecOps. |
| MIMCP-06 | Generación de los cinco modelos de planificación | **Demostrado en B1.2.** Pruebas del generador y [cinco planes JSON](evidence/mvp-h02/h02-b1/). |
| MIMCP-07 | WBS, hitos, entregables y ECS propuestos | **Demostrado en B1.2.** Generador y planes JSON. Los artefactos son propuestas. |
| MIMCP-08 | Catálogo REST autenticado, filtros, ID, código, versión y 404 | **Demostrado en HTTP.** Incluye versión existente por ID y 404 ante versión explícita inexistente. |
| MIMCP-09 | Preview determinista, validación y cero escrituras | **Demostrado en HTTP.** Respuestas 201 reproducibles y recuentos de metodología, snapshots, auditoría y setup equivalentes antes/después. |
| MIMCP-10 | Publicación transaccional con snapshot, wizard y auditoría | **Demostrado en HTTP y API.** R4A-R provoca error al guardar fases después de aplicar el paso histórico y comprueba que no persiste el nuevo snapshot. La prueba concurrente verifica un evento de cada tipo. |
| MIMCP-11 | Repetición secuencial idéntica sin duplicar versiones | **Demostrado en HTTP.** wasIdempotent y una sola fila. |
| MIMCP-12 | Concurrencia serializada por proyecto | **Demostrado.** HTTP devuelve el mismo v1 para solicitudes idénticas y un registro por evento; BD cubre versiones consecutivas con solicitudes diferentes. |
| MIMCP-13 | Consulta activa, historial ordenado y detalle por versión | **Demostrado en HTTP.** Puntero vigente, v2/v1 y 404 de versión ausente. |
| MIMCP-14 | Sustitución válida solo por actor autorizado | **Demostrado en HTTP.** R3 acredita los rechazos y la sustitución Scrum → Cascada. R4A-R comprueba que ambos contratos rechazan roles sin autorización incluso con responsabilidad y administración institucional. |
| MIMCP-15 | Exclusividad PU-09 responsable en el esquema MIMCP | **Demostrado en HTTP.** PU-01, PU-02 y PU-08 reciben 403 en preview y ambos contratos de escritura aun estando designados. H03 conserva gestión PU-02 asignada en el esquema anterior. |
| MIMCP-16 | Separación entre autorización de alta y mantenimiento de un proyecto | **Demostrado en HTTP.** El PU-09 responsable requiere autorización vigente para inicializar. El permiso de alta no es requisito para mantener su metodología existente y tampoco concede acceso de escritura a proyectos ajenos. |
| MIMCP-17 | Membresía activa y aislamiento de organizaciones | **Demostrado.** R4B-C obtiene 403 DA-06 en preview interorganizacional y, tras suspender la membresía del responsable PU-09 con sesión válida, en preview, las tres lecturas, PUT y paso histórico. El snapshot no cambia y el preview vuelve a funcionar al reactivar la membresía. |
| MIMCP-18 | Contrato anterior sin atajos a RBAC ni al versionado | **Demostrado en HTTP y H03.** PUT y paso 3 comparten autorización y persistencia transaccional. El paso 3 mantiene la respuesta histórica y crea snapshot cuando MIMCP está instalado. |
| MIMCP-19 | Integridad entre proyecto, plantilla y snapshot vigente | **Demostrado en PostgreSQL.** 0003 añade FK compuestas, pareja de punteros y comprobación diferida de que un snapshot vigente esté enlazado. Se rechazan proyecto, plantilla, tipo y vigencia discordantes. |
| MIMCP-20 | Inmutabilidad estricta de plantillas y snapshots | **Demostrado en PostgreSQL.** 0003 compara las filas completas y admite solo el cambio operativo. HTTP rechaza modificar created_at al retirar vigencia y al mutar una plantilla. |
| MIMCP-21 | Preservación de gobernanza SCM | **Demostrado para publicación MIMCP en HTTP/API.** Proyecto BORRADOR y sin entregables físicos aprobados. |
| MIMCP-22 | Migraciones 0001–0003, reversión y reaplicación | **Demostrado en R4B-F.** Sobre fixture vacío en PostgreSQL 17, aplicación 0001→0003, reversión 0003→0001 y reaplicación 0001→0003. En una transacción aislada, 0001 rechazó el rollback con un snapshot presente y preservó la fila. |
| MIMCP-23 | Runners aislados y regresión final trazable | **Regresión física acreditada por el responsable.** 8/8 suites, 160/160 pruebas, HTTP 29/29, 29,58 s. R4B-F verificó permisos efectivos y cero roles efímeros residuales. En R4C el responsable aportó 299/299 backend no físicas, 9/9 suites frontend (97 escenarios), lint y build aprobados. |

### 3.1 Salvaguardas y condiciones de salida

| Entrada física | Resultado de revisión |
|---|---|
| test:real-postgres, integral y focalizado | Guarda única con destino explícito y verificación del servidor PostgreSQL 17. Cada corrida usa un rol aleatorio de mínimo privilegio. El helper aplica los permisos históricos a ese rol dentro de CERT. |
| Vitest directo y helper | Vitest excluye las suites físicas sin contexto de runner. El helper exige también bloqueo vigente y rol marcado antes de recrear la base. Sin FORCE ni terminación de sesiones. |
| Exclusividad y limpieza | Bloqueo consultivo en la sesión administradora. La limpieza comprueba nombre exacto, marca, atributos, membresías, conexiones y dependencias. En R4A-R se observaron cero roles residuales. Si el proceso se interrumpe abruptamente, usar --cleanup-role con el nombre exacto del rol administrado. |
| Entradas remotas y scripts históricos | test:supabase e integration/vertical-flow quedan deshabilitados. Los scripts de navegador o aprovisionamiento con otros destinos quedan fuera de la regresión B1.5. |

**Evidencia R4B-F.** El responsable informó la ejecución manual de npm.cmd run test:real-postgres. Se registró el resultado sin repetir las pruebas físicas. El ciclo DDL partió de MVP-H01 en traceflow_cert y comprobó el estado tras cada migración. El fixture previo contenía 5 plantillas y 2 snapshots sintéticos. El del ciclo terminó vacío de filas MIMCP, con 2 FK compuestas validadas, 2 triggers diferidos y el índice único parcial de snapshots vigentes. El rol efímero tuvo SELECT, INSERT y UPDATE, con DELETE y TRUNCATE denegados y sin privilegios globales. Se eliminó tras la verificación. Hay 0 roles residuales de CERT.

**Dictamen R4C.** Los 23 criterios MIMCP quedaron acreditados. MIMCP-03 verifica que el rol metodológico no escala el perfil de cuenta y MIMCP-17 verifica DA-06 con la sesión vigente. Se conservaron los resultados físicos 160/160, HTTP 31/31 y el ciclo DDL. La migración controlada a traceflow_mvp_dev se verificó por catálogo, datos, ACL y HTTP. El [detalle de cierre y recuperación](evidence/mvp-h01/HANDOFF.md#27-mvp-h02-b15--cierre-y-migración-controlada-a-desarrollo-2026-11-27) registra las diferencias de autenticación esperadas. **APTO PARA H02-B2.**

### 3.2 Comandos PowerShell para el cierre

**Referencia de regresión no física.** Los resultados de R4C ya están registrados. Si se requiere una nueva corrida por cambios posteriores, ejecutar en una nueva sesión de PowerShell y cerrarla al terminar. El destino inerte evita que dotenv incorpore la conexión de desarrollo.

~~~powershell
$repo = 'C:\Users\Admin\Desktop\Proyectos\TraceFlowSCM\TraceFlow'
function Invoke-CertNpm {
    & npm.cmd @args
    if ($LASTEXITCODE -ne 0) { throw "Falló npm $args (código $LASTEXITCODE)" }
}
$env:NODE_ENV = 'test'
$env:DATABASE_MODE = 'mock'
$env:RUN_REAL_POSTGRES_CERT = 'false'
$env:ALLOW_DESTRUCTIVE_DATABASE_RESET = 'false'
$env:ALLOW_REMOTE_TEST_DML = 'false'
$env:DATABASE_URL = 'postgresql://127.0.0.1:1/traceflow_disabled'
$env:TEST_DATABASE_URL = $env:DATABASE_URL

Set-Location -LiteralPath (Join-Path $repo 'backend')
Invoke-CertNpm run lint
Invoke-CertNpm run build
Invoke-CertNpm test '--' '--exclude' '**/real-postgres-*'

Set-Location -LiteralPath (Join-Path $repo 'prototype')
Invoke-CertNpm run lint
Invoke-CertNpm run build
Invoke-CertNpm test
~~~

**Ciclo DDL 0003 → 0002 → 0001 → 0001 → 0002 → 0003.**

Referencia para repetir la reversión y reaplicación si un cambio DDL invalida la evidencia. Partir del esquema B1 en traceflow_cert sin snapshots y con acceso exclusivo. La guarda aborta antes de revertir 0003 si encuentra snapshots o sesiones ajenas. psql solicita la credencial local. La reaplicación de 0001 concede sus permisos a un rol efímero sin LOGIN que se elimina al terminar.

~~~powershell
$repo = 'C:\Users\Admin\Desktop\Proyectos\TraceFlowSCM\TraceFlow'
$psql = 'C:\Program Files\PostgreSQL\17\bin\psql.exe'
$certArgs = @('-X', '-W', '-h', '127.0.0.1', '-p', '5433', '-U', 'postgres',
              '-d', 'traceflow_cert', '-v', 'ON_ERROR_STOP=1')
$m = Join-Path $repo 'supabase\migrations'
$ddlRole = 'traceflow_cert_run_' + [Guid]::NewGuid().ToString('N').Substring(0,24)
$createRole = "CREATE ROLE $ddlRole NOLOGIN NOINHERIT; COMMENT ON ROLE $ddlRole IS 'TraceFlow SCM CERT local traceflow_cert v1';"
$forwardOne = (Get-Content -Raw -LiteralPath (Join-Path $m '202611270001_mimcp_template_engine.sql')).Replace('TO traceflow_app;', "TO $ddlRole;")
$cleanup = "DROP OWNED BY $ddlRole RESTRICT; DROP ROLE $ddlRole;"
$guard = @'
DO $$ BEGIN
  IF current_database() <> 'traceflow_cert' OR inet_server_addr() <> inet '127.0.0.1'
     OR inet_server_port() <> 5433 OR current_setting('server_version_num')::int / 10000 <> 17
  THEN RAISE EXCEPTION 'Destino rechazado'; END IF;
  IF EXISTS (SELECT 1 FROM pg_stat_activity
             WHERE datname=current_database() AND pid<>pg_backend_pid())
  THEN RAISE EXCEPTION 'Certificación sin exclusividad'; END IF;
  IF EXISTS (SELECT 1 FROM pg_locks WHERE locktype='advisory' AND granted
             AND classid=23117 AND objid=5433 AND objsubid=2
             AND database=(SELECT oid FROM pg_database WHERE datname='postgres'))
  THEN RAISE EXCEPTION 'Runner CERT activo'; END IF;
  IF EXISTS (SELECT 1 FROM traceflow.project_methodology_snapshot)
  THEN RAISE EXCEPTION 'Se requiere un fixture B1 sin snapshots'; END IF;
END $$;
SET traceflow.allow_force_mimcp_rollback = 'false';
'@
$rolledBack = @'
DO $$ BEGIN
  IF to_regclass('traceflow.project_methodology_snapshot') IS NOT NULL
     OR to_regclass('traceflow.methodology_template') IS NOT NULL
     OR EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='traceflow'
                AND table_name='project_methodology' AND column_name IN ('current_snapshot_id','active_template_id'))
  THEN RAISE EXCEPTION 'Rollback 0001 incompleto'; END IF;
END $$;
'@
$rollbackTrigger = @'
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger
                 WHERE tgrelid=to_regclass('traceflow.methodology_template')
                 AND tgname='trg_prevent_template_divergence' AND tgenabled='O'
                 AND pg_get_triggerdef(oid) LIKE '%BEFORE UPDATE ON%')
  THEN RAISE EXCEPTION 'Rollback 0002 incompleto'; END IF;
END $$;
'@
$restored = @'
DO $$ BEGIN
  IF to_regclass('traceflow.project_methodology_snapshot') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_mimcp_current_snapshot')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger
                    WHERE tgrelid=to_regclass('traceflow.methodology_template')
                    AND tgname='trg_prevent_template_divergence' AND tgenabled='O'
                    AND pg_get_triggerdef(oid) LIKE '%DELETE%')
  THEN RAISE EXCEPTION 'Reaplicación B1 incompleta'; END IF;
END $$;
'@
& $psql @certArgs -c $guard -c $createRole`
  -f (Join-Path $m '202611270003_mimcp_reference_integrity_rollback.sql')`
  -f (Join-Path $m '202611270002_mimcp_template_content_immutability_rollback.sql') -c $rollbackTrigger`
  -f (Join-Path $m '202611270001_mimcp_template_engine_rollback.sql') -c $rolledBack`
  -c $forwardOne`
  -f (Join-Path $m '202611270002_mimcp_template_content_immutability.sql')`
  -f (Join-Path $m '202611270003_mimcp_reference_integrity.sql') -c $restored -c $cleanup
if ($LASTEXITCODE) {
  Write-Warning "Ciclo DDL incompleto. Revisar el último paso y recuperar el rol exacto $ddlRole si fue creado."
  throw 'Ciclo DDL incompleto'
}
~~~

R4B-F comprobó por separado el rechazo de 0001 con un snapshot usando un savepoint. La fila sobrevivió a la negativa y el fixture sintético se retiró al revertir su transacción.

**Recuperación de un rol tras una interrupción.** Confirmar el nombre de la corrida con el aviso de recuperación o consultando pg_roles y la marca de CERT. Desde backend, pasar el nombre exacto al runner. El comando verifica el rol antes de limpiarlo.

~~~powershell
$repo = 'C:\Users\Admin\Desktop\Proyectos\TraceFlowSCM\TraceFlow'
Set-Location -LiteralPath (Join-Path $repo 'backend')
$rolExacto = Read-Host 'Nombre exacto del rol CERT registrado'
npm.cmd run test:real-postgres -- "--cleanup-role=$rolExacto"
if ($LASTEXITCODE) { throw 'Recuperación CERT pendiente' }
~~~

**Continuidad posterior a la regresión.**

~~~powershell
$repo = 'C:\Users\Admin\Desktop\Proyectos\TraceFlowSCM\TraceFlow'
Set-Location -LiteralPath $repo
git status --short --branch
git rev-parse --short HEAD
git diff --exit-code d28b4e4 -- ':(glob)supabase/migrations/2026112[56]*.sql' ':(glob)supabase/migrations/20261127000[12]*.sql'
if ($LASTEXITCODE) { throw 'Revisar diferencias de migraciones respecto a la base R3' }

$continuidad = @'
BEGIN READ ONLY;
DO $$ BEGIN
  IF current_database() <> 'traceflow_cert' OR inet_server_addr() <> inet '127.0.0.1'
     OR inet_server_port() <> 5433 OR current_setting('server_version_num')::int / 10000 <> 17
  THEN RAISE EXCEPTION 'Destino rechazado'; END IF;
END $$;
SELECT count(*) AS plantillas FROM traceflow.methodology_template;
SELECT count(*) AS snapshots FROM traceflow.project_methodology_snapshot;
SELECT count(*) AS huerfanos
FROM traceflow.project_methodology_snapshot s
LEFT JOIN traceflow.project p ON p.id=s.project_id
LEFT JOIN traceflow.methodology_template t ON t.id=s.template_id
WHERE p.id IS NULL OR t.id IS NULL;
SELECT count(*) AS enlaces_incoherentes
FROM traceflow.project_methodology m
LEFT JOIN traceflow.project_methodology_snapshot s ON s.id=m.current_snapshot_id
LEFT JOIN traceflow.methodology_template t ON t.id=m.active_template_id
WHERE (m.current_snapshot_id IS NOT NULL OR m.active_template_id IS NOT NULL)
  AND (s.id IS NULL OR t.id IS NULL OR s.project_id IS DISTINCT FROM m.project_id
       OR s.template_id IS DISTINCT FROM t.id OR NOT s.is_current
       OR m.methodology_type IS DISTINCT FROM t.historical_mapping);
SELECT count(*) AS vigentes_sin_enlace
FROM traceflow.project_methodology_snapshot s
LEFT JOIN traceflow.project_methodology m ON m.project_id=s.project_id AND m.current_snapshot_id=s.id
WHERE s.is_current AND m.id IS NULL;
SELECT count(*) AS proyectos_con_vigentes_duplicados
FROM (SELECT project_id FROM traceflow.project_methodology_snapshot WHERE is_current
      GROUP BY project_id HAVING count(*)>1) d;
SELECT count(*) AS roles_efimeros_residuales
FROM pg_roles WHERE rolname ~ '^traceflow_cert_(run|http)_[0-9a-f]{24}$';
COMMIT;
'@
& 'C:\Program Files\PostgreSQL\17\bin\psql.exe' -X -W -h 127.0.0.1 -p 5433 -U postgres `
  -d traceflow_cert -v ON_ERROR_STOP=1 -c $continuidad
if ($LASTEXITCODE) { throw 'Falló consulta de continuidad' }
~~~

Los cinco contadores de anomalías deben ser cero. Confirmar que los totales del catálogo y snapshots corresponden al fixture de la regresión, guardar salida y código de retorno y detenerse ante cualquier diferencia.

---

## 4. Inventario de Diagramas Pendientes para `DOC-MVP-04`

Detalle completo en [`SAD_FINAL.md §40`](SAD_FINAL.md#40-inventario-de-diagramas-pendientes-de-actualización-para-doc-mvp-04):
- **A regenerar/actualizar conservando IDs:** `DG-05`, `DG-06` (`PU-08`/`PU-09`, `CU-01`, `CU-31..35`), `DG-INIT-02` y `DG-D02` (11 módulos NestJS), `DG-D01` y `DG-D06` (PostgreSQL 17.12 `:5433`, DEV/CERT/DEMO, `ngrok`/proxy `3228` y laboratorio planificado), `DG-ER-ACTUAL` y `DG-INIT-06` (40 tablas), `DG-INIT-05` y `DG-INIT-09` (6 etapas y 7 compuertas `DA-04`), `DG-INIT-07` y `DG-INIT-08` (Admin Org vs `PU-09` y estado borrador), `DG-INIT-10` y `DG-UWE-NAV-01..08` (25 rutas activas y 4 placeholders), `DG-INIT-11` (`OUT_OF_BAND` auditado vs `Checks API` y `MOD-08` pendientes).
- **A conservar intactos sin regeneración indiscriminada:** `DG-03` (eventual revisión terminológica menor), `DG-04`, `DG-07..11`, `DG-12`, `DG-SEQ-*`, `DG-AO-*`, `DG-DSEQ-*` y `DG-ACT-*`.

---

*Matriz Integral de Trazabilidad de TraceFlow SCM — Versión 2.1 (`DOC-MVP-03`) — C-SharkTeam / ÉXODO S.A.C.*
