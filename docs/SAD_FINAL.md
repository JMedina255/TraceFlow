# Documento de Arquitectura de Software Consolidado (SAD Final Candidato) — TraceFlow SCM

> **Proyecto:** TraceFlow SCM — Sistema de Gestión de Configuración de Software y Control de Cambios
> **Organización Cliente:** ÉXODO S.A.C. | **Equipo:** C-SharkTeam (Medina Quispe, Antayhua Mamani, Loyola Vilca Choque, Rivera Muñoz)
> **Documento:** `docs/SAD_FINAL.md`
> **Fuentes Consolidadas:** `FD04-EPIS-Informe_SAD_Analisis.md` (v1.2), `FD05-EPIS-Informe_SAD_Diseno.md` (v0.5), `ADR-001`..`ADR-010`, `DICCIONARIO_DATOS.md`, `ESTANDAR_PROGRAMACION.md`
> **Rama:** `docs/alineacion-srs-sad-2026-11-12` | **Línea Base Código:** `master @ 84c832f`
> **Estado:** Candidato a Aprobación del Responsable / CCB (DOC-02.6)
> **Fecha:** 25 de noviembre de 2026

---

## 1. Introducción
Este documento consolida en una única fuente arquitectónica coherente las vistas de **Análisis** (`FD04`) y **Diseño** (`FD05`) de **TraceFlow SCM**, reconciliadas con la implementación real vigente en NestJS 11, React 19 y PostgreSQL 17 (Supabase) y con el modelo objetivo normalizado al español (`REF-01`). Los entregables institucionales [`FD04-EPIS-Informe_SAD_Analisis.md`](FD04-EPIS-Informe_SAD_Analisis.md) y [`FD05-EPIS-Informe_SAD_Diseno.md`](FD05-EPIS-Informe_SAD_Diseno.md) se conservan intactos como baselines académicas/institucionales.

## 2. Objetivos Arquitectónicos
1. Garantizar trazabilidad integral de artefactos (`RF-16`, `RN-03`) desde la RFC hasta la Línea Base congelada.
2. Aplicar Segregación de Funciones (`SoD`) y Control de Acceso Basado en Roles (`RBAC`) en todas las capas (UI, API NestJS y motor PostgreSQL).
3. Evitar modificaciones concurrentes destructivas mediante bloqueo exclusivo de sincronización (`RN-06`).
4. Preservar evidencias inmutables de auditoría mediante encadenamiento criptográfico SHA-256 (`ADR-008`).
5. Mantener acoplamiento mínimo y modularidad estricta (`ADR-001`) permitiendo evolución incremental sin microservicios prematuros.

## 3. Alcance
Cubre los 9 módulos lógicos/físicos (`MOD-01` a `MOD-09`), los 31 casos de uso (`CU-01`..`CU-30` + `CU-04.1`), las 21 tablas del esquema `traceflow`, la SPA React (20 pantallas `SCREEN-01`..`SCREEN-20`) y el despliegue en contenedores / nube Supabase.

## 4. Restricciones
- **Seguridad obligatoria:** TLS estricto hacia PostgreSQL (`rejectUnauthorized: true`), Argon2id para credenciales, sesiones opacas `HttpOnly` (`ADR-006`) y mínimo privilegio para `traceflow_app` (`SEC-02`).
- **Sin fallback silencioso (`H-03`):** En modo `postgres`, ante falla de conectividad el backend detiene el arranque o rechaza peticiones explícitamente.
- **Preservación de contratos y datos:** La normalización terminológica al español (`REF-01`) debe preservar registros e integridad SHA-256 existentes.

## 5. Drivers Arquitectónicos
- **Funcionales:** 18 RF y 31 casos de uso del ciclo de vida completo de control de cambios (`FD03`).
- **Calidad (`RNF-01`..`RNF-09`):** Seguridad (`RNF-01`), disponibilidad/recuperación (`RNF-02`), integridad SHA-256 (`RNF-03`), usabilidad (`RNF-04`), mantenibilidad modular (`RNF-08`).
- **Reglas de Negocio (`RN-01`..`RN-09`):** Aprobación obligatoria, versionado único, trazabilidad, bibliotecas congeladas, Triple Restricción, bloqueo exclusivo, cierre diferenciado, rollback y doble validación QA+UAT.

## 6. Arquitectura Lógica
El sistema organiza el flujo propuesto (`TO-BE v2`) en paquetes cohesivos con separación estricta entre fronteras (UI/Controladores), control (Servicios/Guards) y entidades (Dominio/Repositorios).

### Flujo General de Gestión de Cambios (`DG-03`)
![Proceso TO-BE v2](assets/diagramas/render/generales/DG-03.svg)

### Paquetes Arquitecturales (`DG-04`) y Contexto de Análisis (`DG-SAD-A01`, `DG-SAD-A02`)
![Paquetes Arquitecturales](assets/diagramas/render/generales/DG-04.svg)
![Contexto Arquitectónico de Análisis](assets/diagramas/render/analisis/DG-SAD-A01.svg)
![Arquitectura Lógica Conceptual](assets/diagramas/render/analisis/DG-SAD-A02.svg)

## 7. Arquitectura Física (`DG-D01`)
Topología cliente-servidor de tres planos: navegador web ejecutando el bundle React SPA → Proxy inverso Nginx / API REST NestJS sobre Node.js 24 LTS → PostgreSQL 17 (Supabase) + adaptador `StoragePort`.

![Arquitectura Física de Software](assets/diagramas/render/diseno/DG-D01.svg)

## 8. Arquitectura de Despliegue (`DG-D06`)
- **Diseño objetivo contenerizado (`ADR-010`):** Contenedores separados para Nginx (SPA estática), réplicas NestJS, PostgreSQL y almacenamiento compatible S3/local.
- **Despliegue vigente en desarrollo/nube:** Frontend Vite (`http://localhost:5173`), Backend NestJS (`http://localhost:3001/api/v1`) y Base de Datos administrada Supabase PostgreSQL 17.12 (`xmyfqxlvveiawnxgydtz`, AWS `us-west-2`, accesible por conexión directa IPv6 o Session Pooler IPv4 `aws-1-us-west-2.pooler.supabase.com:5432`).

![Diagrama de Despliegue](assets/diagramas/render/diseno/DG-D06.svg)

## 9. Arquitectura de Componentes (`DG-D02`)
Monolito Modular (`ADR-001`, `ADR-003`) donde cada módulo encapsula Controlador, Servicio, Repositorio/Puerto y DTOs validados.

![Componentes del Monolito Modular](assets/diagramas/render/diseno/DG-D02.svg)

## 10. Módulos y Responsabilidades (`MOD-01` a `MOD-09`)

| Módulo | Responsabilidad principal | Casos de uso | Estado actual en código |
|---|---|---|---|
| **MOD-01** Autenticación, Usuarios y RBAC | Login Argon2id, sesiones opacas, roles `PU-01..07` | `CU-01` | **Operativo** (`AuthModule`, falta CRUD UI de usuarios) |
| **MOD-02** Gestión de Proyectos | Catálogo de proyectos, aislamiento multitenant, planificación metodológica, equipos y asistente progresivo | `CU-02`, `CU-03`, `CU-32`, `CU-34` | **Operativo lectura y planificación** (`ProjectsModule`, `ProjectPlanningService`, entidades `project_setup`, `project_team_role`, `project_methodology`, `project_phase`, `project_milestone`, `project_deliverable`; UI React en INIT-H05) |
| **MOD-03** Catálogo de ECS | Registro y clasificación de Elementos de Configuración | `CU-09` | Lectura parcial vía `Projects`/`Rfcs` + `ecsService` mock |
| **MOD-04** Control de Cambios (RFC/CCB/ECN) | Registro, admisión, subsanación, impacto, Doble Llave, CCB, ECN | `CU-04`, `04.1`, `05..08`, `30` | `CU-04` real (`RfcsModule`); `CU-05/04.1/06/30/07` simulados en UI |
| **MOD-05** Administración SCM Core | Check-Out, Check-In, `sync_lock`, `StoragePort`, Líneas Base, Rollback | `CU-10..14`, `20..22`, `26` | Tablas y triggers desplegados; lógica backend/UI pendiente |
| **MOD-06** Calidad, Pruebas y UAT | Pruebas integración, Certificación QA (`PU-07`), Aceptación UAT (`PU-01`) | `CU-15..19`, `29` | Tablas desplegadas; endpoints y vistas en placeholder |
| **MOD-07** Auditoría e Integridad | Bitácora SHA-256 append-only e inspección de cadena | `CU-27` | **Operativo base** (`AuditModule` + `append_audit_log()`); falta visor UI |
| **MOD-08** Incidencias y Soporte | Tickets de falla y derivación a RFC | `CU-23..25` | Tabla `incident_ticket` desplegada; endpoints/UI pendientes |
| **MOD-09** Reportería y Tableros | Dashboards adaptativos por rol e informes de estado | `CU-28` | `DashboardView.tsx` operativo; generador de reportes en placeholder |
| **MOD-10 (Nuevo)** Organizaciones y Membresías | Tenant raíz institucional, políticas corporativas y membresía (DA-02, DA-06) | `CU-31` | **Operativo Backend** (`OrganizationsModule`, certificado en H02/H03) |
| **MOD-11 (Nuevo)** Integración GitHub | Vinculación y validación de repositorios, Installation Access Tokens en memoria bajo demanda, índice uq_active_github_repo_id, webhooks HMAC-SHA256, buffer idempotente github_event, sincronización asíncrona de rutas ECS y detección out-of-band (DA-03, DA-04) | `CU-33` | **Operativo Backend y Certificado** (`GitHubModule`, `GitHubWebhookService`, `GitHubEventProcessorService`; certificado en INIT-H04A y INIT-H04B) |

## 11. Modelo de Dominio (`DG-12`)
*(Resolución `DOC-030` en DOC-03.1: `analisis/DG-12.svg` queda establecido como el único `DG-12` canónico; el diagrama histórico de clases se preserva reclasificado como [`DG-12-HIST`](assets/diagramas/render/generales/DG-12-HIST.svg)).*

![Modelo Conceptual del Dominio (DG-12 Canónico)](assets/diagramas/render/analisis/DG-12.svg)

## 12. Modelo de Datos (`DICCIONARIO_DATOS.md`)
Consta de **21 tablas base** en el esquema privado `traceflow` de la línea base histórica, ampliadas a **23 tablas en INIT-H02** (`organization`, `organization_member`), a **29 tablas en INIT-H03** (`project_setup`, `project_team_role`, `project_methodology`, `project_phase`, `project_milestone`, `project_deliverable`), a **31 tablas en INIT-H04A-R** (`github_integration`, `organization_github_installation`), y a **33 tablas físicas en INIT-H04B** (`github_event` con índice de entrega único `uq_github_event_delivery` y `config_item_path_history` con índice `idx_cip_history_config_item`), certificadas íntegramente sobre PostgreSQL 16 real con revocación de `DELETE` para `traceflow_app`.
- **Modelo Físico Vigente (`DG-ER-ACTUAL`):**
![Modelo ER Físico Vigente](assets/diagramas/render/diseno/DG-ER-ACTUAL.svg)
- **Modelo Objetivo en Español (`DG-ER-OBJETIVO`):** *(Propuesta para `REF-01.5`, aún NO desplegada en Supabase)*
![Modelo ER Objetivo en Español](assets/diagramas/render/diseno/DG-ER-OBJETIVO.svg)

## 13. Contratos de Comunicación (`/api/v1`) y Navegación UI
- **Protocolo (`ADR-009`):** RESTful JSON bajo prefijo global `/api/v1` con `ValidationPipe` estricto (`whitelist`, `forbidNonWhitelisted`).
- **Rutas operativas actuales:** `/api/v1/health`, `/api/v1/auth/{login,me,logout}`, `/api/v1/organizations{,/:id/members}`, `/api/v1/projects{,/:id}`, `/api/v1/projects/:id/{team-members,methodology,phases,milestones,deliverables,setup,setup/step-2,setup/step-3,setup/progress}`, `/api/v1/projects/:id/github{,/available-repos,/link,/validate,/unlink,/create-draft}`, `/api/v1/github/webhook` (Recepción global de eventos GitHub), `/api/v1/projects/:id/github/webhook` (Recepción de eventos vinculados a proyecto), `/api/v1/rfcs{,/:id}`.
- **Contratos diseñados para próximos hitos:** `/api/v1/rfcs/:id/{classify,rectification,impact-assessment,minor-approval,ccb-votes}`, `/api/v1/change-orders/*`, `/api/v1/scm/*` (ver `contracts.ts` y `ESTANDAR_PROGRAMACION.md` §6).
- **Navegación SPA (`DG-UWE-NAV-01`):**
![Modelo General de Navegación UWE](assets/diagramas/render/uwe/DG-UWE-NAV-01.svg)

## 14. Seguridad (`DG-D05`)
- **Transporte:** TLS 1.3 obligatorio hacia Supabase con CA `prod-ca-2021.crt` (`rejectUnauthorized: true`).
- **Credenciales:** Derivación Argon2id (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 4`).
- **Defensa perimetral:** CORS restringido a `CORS_ORIGIN`, cookie `HttpOnly` + cabecera `X-Requested-With`, consultas SQL 100% parametrizadas y `HttpExceptionFilter` sin fugas de stack o SQL.

![Flujo Técnico de Autenticación, RBAC y SoD](assets/diagramas/render/diseno/DG-D05.svg)

## 15. Identidades y Sesiones (`ADR-006`)
- Token aleatorio opaco de 256 bits entregado vía cookie `tf_session` (`HttpOnly`, `SameSite=Lax/Strict`), almacenado únicamente como hash SHA-256 en `traceflow.user_session`.
- Ventana de expiración por inactividad de **15 minutos** (`SESSION_TTL_MINUTES=15`) y revocación inmediata en `/auth/logout`.
- **Rol efectivo único por sesión:** Un usuario multi-rol (ej. `USR-001` con `PU-02` y `PU-01`) selecciona exactamente un rol efectivo al iniciar sesión.

## 16. RBAC y Segregación de Funciones (SoD)
- **Política Default-Deny:** Todo endpoint y ruta privada exige `AuthGuard` + `RolesGuard` / `RoleGuard`.
- **Invariantes SoD reforzadas en PostgreSQL (`SEC-04`, `SEC-05`):**
  1. `SoD-01`: El solicitante (`requested_by`) tiene prohibido evaluar impacto (`trg_enforce_impact_assessment_sod`), emitir doble llave (`trg_enforce_double_key_segregation`) o votar en CCB (`trg_enforce_ccb_vote_sod`) sobre su propia RFC.
  2. `CU-30 Doble Llave`: Dos autorizaciones únicas (`PU-02` Gestor + `PU-03` Arquitecto) ejecutadas por dos `authorizer_user_id` físicamente distintos.
  3. `SoD-05`: Voto CCB único e irrevocable por votante (`uq_ccb_vote_per_member` + `trg_ccb_vote_immutable`).
  4. Incompatibilidad Dev (`PU-06`) vs QA (`PU-07`) en certificación de calidad.

## 17. Aislamiento de Proyectos (Multitenancy)
- Toda consulta de proyectos o RFC filtra por `user_project_assignment` (`USR-004` aislado de `PRJ-003`).
- A nivel físico en PostgreSQL, la clave foránea compuesta `fk_rfc_target_ecs_same_project (target_ecs_id, project_id)` impide asociar un ECS de otro proyecto a una solicitud.

## 18. Máquinas de Estados (`DG-11` / `TB-07`)
La RFC transita por **14 estados oficiales**: `REGISTRADA`, `EN_SUBSANACION`, `CLASIFICADA`, `EN_ANALISIS_TECNICO`, `EN_EVALUACION`, `AUTORIZADA`, `ORDEN_EMITIDA`, `EN_IMPLEMENTACION`, `EN_PRUEBAS`, `EN_ACEPTACION` y 4 estados terminales (`DESESTIMADA`, `RECHAZADA`, `CANCELADA`, `IMPLEMENTADA`).

![Máquina de Estados de la RFC](assets/diagramas/render/generales/DG-11.svg)

## 19. Gestión de Configuración y Bibliotecas (`DG-D04`)
El puerto `StoragePort` (`ADR-005`) desacopla los metadatos relacionales del almacenamiento de artefactos en tres bibliotecas: **Trabajo (`TRABAJO`)**, **Soporte (`SOPORTE`)** y **Maestra (`MAESTRA`)**.

![Arquitectura de Storage y 3 Bibliotecas](assets/diagramas/render/diseno/DG-D04.svg)

## 20. Versionamiento, Bloqueos y Líneas Base (`DG-DSEQ-10`, `DG-DSEQ-20`)
- **Bloqueo exclusivo (`RN-06`):** Índice parcial `uq_active_sync_lock_per_ecs ON sync_lock(ecs_id) WHERE status = 'ACTIVE'` y trigger `trg_sync_lock_no_delete`.
- **Inmutabilidad (`RN-02`):** Triggers `trg_ecs_version_immutable`, `trg_baseline_frozen_guard` y `trg_baseline_item_frozen_guard`.

![Secuencia Check-Out y Bloqueo](assets/diagramas/render/diseno/DG-DSEQ-10.svg)
![Secuencia Línea Base Congelada](assets/diagramas/render/diseno/DG-DSEQ-20.svg)

## 21. Auditoría e Integridad (`ADR-008`)
- Función `SECURITY DEFINER` `append_audit_log()` serializada mediante `pg_advisory_xact_lock(74291)` calculando `curr_log_hash = SHA256(prev_log_hash + payload)`.
- Protegida por `REVOKE UPDATE, DELETE, TRUNCATE` y trigger `trg_audit_log_immutable`.

## 22. Manejo de Errores
- Backend: `HttpExceptionFilter` centralizado + excepciones explícitas NestJS (`400`, `401`, `403`, `404`, `409`).
- Frontend: `TraceFlowApiError` tipado y manejo de estados de error por vista sin degradar a datos mock.

## 23. Estrategia de Pruebas
1. **Unitarias / Memoria:** Backend Vitest con `DatabaseService('mock')` (`20/20`) y Frontend (`9` suites, `97/97` casos).
2. **Integración Física PostgreSQL (`DB-T01`..`DB-T14`):** Validación real de TLS, concurrencia de `sync_lock`, cadena SHA-256, SoD y mínimo privilegio.
3. **Flujo Vertical HTTP y E2E Playwright (`INT-T01`..`INT-T18`):** Certificación de navegación, cookies `HttpOnly`, creación y persistencia real sin mocks.

## 24. Disponibilidad y Recuperación (`ADR-010`)
Metas de diseño: respaldos diarios automatizados de PostgreSQL/storage (`RPO <= 24h`, `RTO <= 2h`) y protocolo de rollback controlado de ECS ante fallos en QA/UAT (`CU-21`, `DG-DSEQ-21`).

## 25. Decisiones Arquitectónicas (`ADR-001` a `ADR-011`)
Todas aprobadas el `2026-10-01` en [`docs/adr/`](adr/README.md) y `ADR-011` propuesto en `2026-11-25`:
`ADR-001` (Monolito Modular), `ADR-002` (React SPA), `ADR-003` (NestJS/Node 24), `ADR-004` (PostgreSQL), `ADR-005` (`StoragePort` + 3 Bibliotecas), `ADR-006` (Sesiones Opacas `HttpOnly`; Keycloak diferido), `ADR-007` (Bloqueo Exclusivo en BD), `ADR-008` (Auditoría Append-Only SHA-256), `ADR-009` (API REST JSON/OpenAPI), `ADR-010` (Docker & Continuidad), `ADR-011` (Inicialización, Gobernanza GitHub y Salvaguardas SCM).

## 26. Trazabilidad con Requerimientos
La trazabilidad bidireccional completa entre `RF-01`..`RF-18`, `RNF-01`..`RNF-09`, `RN-01`..`RN-09`, `CU-01`..`CU-30`/`CU-04.1`, módulos, tablas actuales/objetivo, endpoints y pruebas se mantiene en [`MATRIZ_TRAZABILIDAD.md`](MATRIZ_TRAZABILIDAD.md).

## 27. Preservación de Modelos Técnicos de Análisis y Diseño (Traslado desde SRS)
Para mantener [`FD03-EPIS-Informe_SRS.md`](FD03-EPIS-Informe_SRS.md) estrictamente enfocado en requisitos funcionales comprensibles para el cliente, todo el detalle de modelado técnico de análisis y diseño se preserva centralizado aquí y en sus entregables técnicos fuente:
- **31 Diagramas de Secuencia de Análisis (`DG-SEQ-01`..`DG-SEQ-30` y `DG-SEQ-04.1`):** Fuentes PlantUML en [`DIAGRAMS.md`](DIAGRAMS.md) y renders vectoriales/rasterizados en [`docs/assets/diagramas/render/analisis/`](assets/diagramas/MANIFEST.md#3-catálogo-detallado-modelos-de-análisis-y-casos-de-uso-72-diagramas).
- **31 Diagramas de Análisis de Objetos BCE (`DG-AO-01`..`DG-AO-30` y `DG-AO-04.1`):** Matriz BCE consolidada en [`FD04-EPIS-Informe_SAD_Analisis.md`](FD04-EPIS-Informe_SAD_Analisis.md#45-modelo-de-análisis-de-objetos-patrón-bce-para-los-31-casos-de-uso) y compendio gráfico en [`DIAGRAMS.md`](DIAGRAMS.md).
- **Secuencias Técnicas de Diseño (`DG-DSEQ-04, 08, 10, 12, 17, 20, 21, 29, 30`) y Vistas UWE:** Preservadas en [`FD05-EPIS-Informe_SAD_Diseno.md`](FD05-EPIS-Informe_SAD_Diseno.md) y [`MANIFEST.md`](assets/diagramas/MANIFEST.md).
- **Antecedente Histórico `DG-13` (DOC-025):** Declarado obsoleto para el análisis en [`FD04-EPIS-Informe_SAD_Analisis.md`](FD04-EPIS-Informe_SAD_Analisis.md#132-dictamen-formal-de-obsolescencia-de-dg-13-para-la-fase-de-análisis) por contener tecnologías prematuras; sustituido por `DG-SAD-A01`, `DG-SAD-A02` y `DG-12`.
- **Consolidación RBAC e Identidad (`docs/refactor/`):** Las matrices técnicas [`IDENTITY_AND_ROLES.md`](refactor/IDENTITY_AND_ROLES.md), [`RBAC_ACCESS_MATRIX.md`](refactor/RBAC_ACCESS_MATRIX.md) y [`ROLE_NAVIGATION_MATRIX.md`](refactor/ROLE_NAVIGATION_MATRIX.md) complementan las secciones §15–§17 del presente SAD mientras concluye su integración definitiva en el SAD.

## 28. Estado Vigente vs Arquitectura Objetivo y Normalización
- **Ya implementado en producción/desarrollo:** Infraestructura de 21 tablas y triggers en PostgreSQL 17.12, autenticación/sesiones opacas, `ProjectsModule` (lectura), `RfcsModule` (`CU-04`), `AuditModule` base, SPA React conectada en modo `api` para flujo `CU-01`/`CU-03`/`CU-04`.
- **Diseñado y simulado en prototipo (próximo hito `SCM-01`):** `CU-05`, `CU-04.1` y `CU-06` (seguidos por `CU-30` y `CU-07`).
- **Diseñado pendiente de implementación (`SCM-02+`):** `CU-08`..`CU-26`, `CU-28`, `CU-29`, adaptador `StoragePort` físico y UI de las 12 pantallas en placeholder.
- **Propuesta de normalización (`REF-01`):** La traducción al español de código, rutas y tablas (`DG-ER-OBJETIVO`) es una **arquitectura objetivo documental pendiente de aprobación** conforme a [`PLAN_REFACTORIZACION.md`](PLAN_REFACTORIZACION.md); **no ha sido desplegada aún en Supabase ni en código fuente**.

## 29. Inicialización de Proyectos, Gobernanza GitHub y Salvaguardas SCM (INIT-H01-R)
Diseño técnico formal consolidado en [`docs/PLAN_INICIALIZACION_PROYECTOS.md`](PLAN_INICIALIZACION_PROYECTOS.md) y [`docs/adr/ADR-011.md`](adr/ADR-011.md) (subsanación arquitectónica `INIT-H01-R`):
- **Gobernanza Multitenant e Integridad (`DA-01`, `DA-02`, `DA-06`):** Entidades `organization` y `organization_member`, membresía activa obligatoria para incorporación a proyectos (`RN-10`, `RN-11`) blindada mediante disparador PL/pgSQL `enforce_project_member_organization_integrity`. Se suprime el estado no admitido `INVITED`.
- **Modelo Canónico de Estados:** Máquina de 8 estados en español (`BORRADOR`, `EN_CONFIGURACION`, `PENDIENTE_VALIDACION`, `ACTIVO`, `SUSPENDIDO`, `CERRADO`, `ARCHIVADO`, `HISTORICO_PENDIENTE_GITHUB`) con matriz de transiciones permitidas y capa de normalización retroactiva para compatibilidad DTO.
- **Autoridad de CU-35.** El `PU-09` responsable valida, activa, suspende, reactiva y cierra con membresía activa. El `PU-05` asignado archiva desde `CERRADO`. `PU-02`, `PU-03`, `PU-04` y `PU-08` conservan sus competencias. HTTP 403 deniega autorización y 412 indica precondiciones incumplidas. Las transiciones comparten transacción con su evento SHA-256 (RN-15).
- **Asistente Híbrido 5 Pasos (`DA-05`, `RN-14`):** Entidad `project_setup` con `draft_payload JSONB` para autosave sin alterar restricciones relacionales (`DG-INIT-05`) y Panel de Configuración Posterior.
- **Integración GitHub Segura (`DA-03`, `DA-04`):** Soporte de vinculación y creación de repositorios (`DG-INIT-07`, `DG-INIT-08`), tokens de instalación generados bajo demanda en memoria vía JWT RS256 (sin almacenamiento en BD), webhooks HMAC-SHA256 con tiempo constante (`crypto.timingSafeEqual`) y tabla idempotente `github_event` (`X-GitHub-Delivery`).
- **Salvaguarda Operacional SCM (`DA-04`, `RN-12`, `RN-13`):** El guardián `ProjectActiveGuard` bloquea formalmente (HTTP 412) todo registro de RFC u operación en bibliotecas en proyectos que no cuenten con GitHub validado y estado `ACTIVO` (`DG-INIT-09`).
- **Regularización Estricta de Proyectos Históricos:** El Jefe de Proyecto responsable (`PU-09`) tramita la validación individual de `PRJ-001` a `PRJ-003` con un repositorio cliente dedicado. Se mantiene la prohibición de asociarlos a `TraceFlow.git` o alterar los datos en bloque.
- **Fundamento Operativo SCM en GitHub (`DG-INIT-11`):** Mapeo de ECS lógicos (`config_item`) a repositorios y rutas de archivos Git (`file_path`, `git_blob_sha`, `git_commit_sha`), correlación automática de commits/PRs por diff y trailers Git, puertas de calidad en Pull Requests mediante GitHub Checks API (`Policy Gate`), líneas base verificables con Git Tags inmutables, detección automática de cambios no autorizados *out-of-band* con apertura de incidencias, e historial inmutable de renombres/movimientos (`config_item_path_history`).
- **Mínimo Privilegio e Integridad Referencial:** Revocación del privilegio `DELETE` a `traceflow_app` (solo `SELECT, INSERT, UPDATE`), y uso de `ON DELETE RESTRICT` sobre entidades hijas para garantizar custodia e inmutabilidad probatoria.
- **Hoja de Ruta en 5 Hitos (`INIT-H02` a `INIT-H06`):** Desglose secuencial con 30 pruebas TDD mapeadas exhaustivamente.
- **Compendio Gráfico Canónico:** 11 modelos canónicos compilados `DG-INIT-01` a `DG-INIT-11` en [`docs/assets/diagramas/render/diseno/`](assets/diagramas/MANIFEST.md).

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
- **Cobertura Física y Certificación Consolidada:**
  1. **9 escenarios de aceptación certificados** (`TDD-H04B-C-01`..`09`) en `backend/test/github-webhooks.spec.ts` (32 pruebas unitarias totales en la suite).
  2. **20 pruebas físicas certificadas** en `backend/test/real-postgres-h04b-certification.spec.ts` sobre PostgreSQL 16 real, validando competencia de leases concurrentes (`CERT-H04B-C-18`), ciclo de vida de instalación `DELETED` (`CERT-H04B-C-19`), control de `sync_lock` (`CERT-H04B-C-20`) y reversión completa de migraciones 11, 10 y 9.
  3. **Cobertura Total Consolidada:** 177 pruebas unitarias backend, 77 pruebas físicas en PostgreSQL 16 real (18 H02, 20 H03, 19 H04A-R, 20 H04B-C), y 97 pruebas en prototipo frontend (**351 pruebas consolidadas en verde**), con 0 errores `tsc --noEmit`.

---

*SAD Final Consolidado de TraceFlow SCM — Etapa DOC-02.6 / INIT-H01-R / INIT-H02-R / INIT-H02-V / INIT-H02-VF / INIT-H02-Residuales / INIT-H03-R / INIT-H04A-R / INIT-H04B / INIT-H04B-R / INIT-H04B-C — C-SharkTeam / ÉXODO S.A.C.*
