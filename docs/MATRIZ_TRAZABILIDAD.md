# Matriz Integral de Trazabilidad — TraceFlow SCM

> **Proyecto:** TraceFlow SCM — Sistema de Gestión de Configuración de Software y Control de Cambios
> **Organización Cliente:** ÉXODO S.A.C. | **Equipo:** C-SharkTeam
> **Documento:** `docs/MATRIZ_TRAZABILIDAD.md`
> **Rama:** `docs/alineacion-srs-sad-2026-11-12` | **Línea Base Código:** `master @ 84c832f`
> **Estado:** Candidato a Aprobación (DOC-02.7)
> **Fecha:** 25 de noviembre de 2026

---

## 1. Matriz de Trazabilidad Funcional (RF-01..RF-18 / CU-01..CU-30 + CU-04.1)

| Requerimiento | Regla de negocio | Caso de uso | Módulo | Componente | Tabla actual | Tabla objetivo | Endpoint | Prueba | Estado |
|---|---|---|---|---|---|---|---|---|---|
| **RF-01** Gestión de Usuarios y Roles RBAC | `RN-01` | `CU-01` | `MOD-01` | `AuthController` / `LoginView` | `app_role`, `app_user`, `user_role_assignment`, `user_session` | `rol_aplicacion`, `usuario`, `asignacion_rol_usuario`, `sesion_usuario` | `/api/v1/auth/login`, `/me`, `/logout` | `auth.spec.ts`, `auth.spec.mjs`, `enterprise.rbac.spec.mjs`, `INT-T01..06`, `INT-T15` | **Parcial** (Login/Sesión real; CRUD UI usuarios pendiente) |
| **RF-02** Gestión de Proyectos | `RN-03`, `RN-04` | `CU-02`, `CU-03` | `MOD-02` | `ProjectsController` / `useProjectStore` | `project`, `user_project_assignment` | `proyecto`, `asignacion_proyecto_usuario` | `GET /api/v1/projects`, `/:id` | `projects.spec.ts`, `DB-T11`, `INT-T07..08` | **Parcial** (Lectura API real; creación/UI placeholder) |
| **RF-03** Identificación y Catálogo de ECS | `RN-02`, `RN-04` | `CU-09` | `MOD-03` | `ProjectsRepository` / `ecsService` | `config_item` | `elemento_configuracion` | `GET /api/v1/projects/:id` (lectura ECS) | `DB-T10`, `INT-T08` | **Parcial** (Lectura real en BD; CRUD UI placeholder) |
| **RF-04** Registro y Subsanación de RFC | `RN-01`, `RN-07` | `CU-04`, `CU-04.1` | `MOD-04` | `RfcsController` / `RfcCreateView`, `RfcEditView` | `change_request` | `solicitud_cambio` | `POST /api/v1/rfcs` *(Pend: `POST /rfcs/:id/rectification`)* | `rfcs.spec.ts`, `rfc.service.spec.mjs`, `rfc.validation.spec.mjs`, `INT-T09..12` | **`CU-04` Real** / **`CU-04.1` Simulado** |
| **RF-05** Clasificación y Análisis de Impacto | `RN-05`, `RN-07` | `CU-05`, `CU-06` | `MOD-04` | `RfcDetailView`, `RfcImpactAnalysisView`, `impactAnalysisService` | `change_request`, `impact_assessment` | `solicitud_cambio`, `informe_impacto` | *(Pendiente: `/rfcs/:id/classify`, `/impact-assessment`)* | `rfc.validation.spec.mjs`, `impactAnalysis.spec.mjs`, `governance-negative.spec.ts` | **Simulado en prototipo** (objetivo `SCM-01`) |
| **RF-06** Evaluación Colegiada CCB y Delegada | `RN-01`, `RN-05` | `CU-07`, `CU-30` | `MOD-04` | `RfcCcbDeliberationView`, `RfcMinorApprovalView`, `ccbService`, `minorApprovalService` | `change_authorization`, `ccb_resolution`, `ccb_vote` | `autorizacion_cambio`, `resolucion_ccb`, `voto_ccb` | *(Pendiente: `/rfcs/:id/minor-approval`, `/ccb-votes`)* | `minorApproval.spec.mjs`, `ccb.spec.mjs`, `DB-T07..09` | **Simulado en prototipo** (triggers físicos listos en BD) |
| **RF-07** Emisión y Gestión de Órdenes (ECN/ECO) | `RN-01`, `RN-03` | `CU-08` | `MOD-04` | `contracts.ts` / `ScreenPlaceholder` | `change_order` | `orden_cambio` | *(Pendiente: `/api/v1/change-orders`)* | — | **Pendiente** (Tabla desplegada; lógica pendiente) |
| **RF-08** Gestión de Bibliotecas (Trabajo/Soporte/Maestra) | `RN-04`, `RN-09` | `CU-10`, `CU-12` | `MOD-05` | `ScreenPlaceholder` / `StoragePort` | `config_item`, `ecs_version` | `elemento_configuracion`, `version_ecs` | *(Pendiente: `/api/v1/scm/check-out`, `/check-in`)* | — | **Pendiente** (Diseño `DG-D04` listo) |
| **RF-09** Control de Versiones y Bloqueo Exclusivo | `RN-02`, `RN-06` | `CU-10`, `CU-11`, `CU-12`, `CU-13`, `CU-14` | `MOD-05` | `contracts.ts` / `ScreenPlaceholder` | `sync_lock`, `ecs_version` | `bloqueo_sincronizacion`, `version_ecs` | *(Pendiente: `/api/v1/scm/locks`)* | `DB-T03`, `DB-T04` (concurrencia PG verificada) | **Pendiente** (Invariante física `DB-T03/04` certificada) |
| **RF-10** Pruebas, Certificación QA y UAT | `RN-09` | `CU-15`, `CU-16`, `CU-17`, `CU-29` | `MOD-06` | `ScreenPlaceholder` | `qa_certification`, `uat_acceptance` | `certificacion_qa`, `aceptacion_uat` | *(Pendiente: `/api/v1/qa-certifications`, `/uat-acceptances`)* | `enterprise.rbac.spec.mjs` (Test 10 SoD Dev/QA) | **Pendiente** (Tablas desplegadas) |
| **RF-11** Reporte de No Conformidad y Re-testeo | `RN-08`, `RN-09` | `CU-18`, `CU-19` | `MOD-06` | `ScreenPlaceholder` | `qa_certification`, `change_request` | `certificacion_qa`, `solicitud_cambio` | *(Pendiente: `/api/v1/qa-certifications/non-conformity`)* | — | **Pendiente** |
| **RF-12** Rollback y Cancelación de Orden | `RN-06`, `RN-08` | `CU-21`, `CU-22` | `MOD-05` | `ScreenPlaceholder` | `sync_lock`, `change_order`, `change_request` | `bloqueo_sincronizacion`, `orden_cambio`, `solicitud_cambio` | *(Pendiente: `/api/v1/scm/rollback`, `/change-orders/:id/cancel`)* | `DB-T04` | **Pendiente** |
| **RF-13** Gestión de Líneas Base Congeladas | `RN-02`, `RN-04` | `CU-20` | `MOD-05` | `ScreenPlaceholder` | `baseline`, `baseline_item` | `linea_base`, `elemento_linea_base` | *(Pendiente: `/api/v1/baselines`)* | Triggers `trg_baseline*_frozen_guard` | **Pendiente** (Inmutabilidad física lista) |
| **RF-14** Cierre Formal del Cambio (Estados Terminales) | `RN-07`, `RN-09` | `CU-05`, `CU-07`, `CU-20`, `CU-22`, `CU-29`, `CU-30` | `MOD-04`, `MOD-05` | `RfcDetailView` / `ScreenPlaceholder` | `change_request` | `solicitud_cambio` | `/api/v1/rfcs/*` | `rfc.views.spec.mjs` (14 estados TB-07) | **Parcial** (Estados en BD/UI; transiciones terminales simuladas/pend.) |
| **RF-15** Gestión de Incidencias y Derivación a RFC | `RN-03` | `CU-23`, `CU-24`, `CU-25` | `MOD-08` | `ScreenPlaceholder` | `incident_ticket`, `change_request` | `incidencia`, `solicitud_cambio` | *(Pendiente: `/api/v1/incidents`)* | — | **Pendiente** (Tabla desplegada) |
| **RF-16** Trazabilidad de Configuración y Checksum | `RN-02`, `RN-03` | `CU-13`, `CU-26` | `MOD-05`, `MOD-07` | `ScreenPlaceholder` | `ecs_version`, `change_request`, `change_order` | `version_ecs`, `solicitud_cambio`, `orden_cambio` | *(Pendiente: `/api/v1/scm/verify-checksum`)* | — | **Pendiente** |
| **RF-17** Auditoría Inmutable Append-Only SHA-256 | `RN-03` | `CU-27` | `MOD-07` | `AuditService` / `ScreenPlaceholder` | `audit_log` | `registro_auditoria` | *(Pendiente visor REST: `/api/v1/audit-logs`)* | `DB-T05`, `DB-T06`, `vertical-flow.e2e-spec.ts` | **Parcial** (Motor BD y servicio backend activos; falta UI) |
| **RF-18** Generación de Reportes y Tableros | `RN-03` | `CU-28` | `MOD-09` | `DashboardView` / `ScreenPlaceholder` | Vistas/Consultas sobre `change_request`, `project` | `solicitud_cambio`, `proyecto` | `GET /api/v1/rfcs`, `GET /api/v1/projects` | `INT-T05` | **Parcial** (Dashboard operativo; exportación pendiente) |
| **RF-19** Gestión de Organizaciones y Membresías | `RN-10`, `RN-11` (DA-02, DA-06) | `CU-31` | `MOD-10` | `OrganizationsModule` (implementado) | `organization`, `organization_member` | `organizacion`, `miembro_organizacion` | `GET/POST /api/v1/organizations`, `GET/POST/PATCH .../members` | `TDD-INIT-01..06`, `test/organizations.spec.ts`, `test/real-postgres-certification.spec.ts`, `test/destructive-safeguards.spec.ts` | **Implementado, Subsanado, Blindado y Certificado (INIT-H02 Residuales)** (PostgreSQL 16 real con 18/18 pruebas físicas, salvaguarda destructiva ALLOW_DESTRUCTIVE_DATABASE_RESET con introspección de socket loopback, autorización fail-closed en SCM por estado ACTIVE sin GitHub, rollback coherente con 4 fundadores y reversión limpia pre-H02) |
| **RF-20** Asistente Híbrido de Inicialización | `RN-11`, `RN-14` (DA-01, DA-05) | `CU-32` | `MOD-02` | `ProjectsModule` / `ProjectPlanningService` | `project`, `project_setup` | `proyecto`, `configuracion_asistente` | `GET /api/v1/projects/:id/setup`, `PUT .../setup/step-2`, `PUT .../setup/step-3`, `PATCH .../setup/progress` | `TDD-H03-19..22`, `TDD-H03-R02`, `test/projects-h03-planning.spec.ts`, `test/real-postgres-h03-certification.spec.ts` | **Implementado Backend y Certificado en PostgreSQL 16 Real (INIT-H03 / H03-R)** (Persistencia atómica de pasos 1, 2, 3, no regresión `GREATEST` y fusión `draft_payload` JSONB; UI React en INIT-H05) |
| **RF-21** Integración y Vinculación GitHub | `RN-12` (DA-03, DA-04) | `CU-33` | `MOD-11` | `GitHubModule` / `GitHubService` / `GitHubApiClient` | `github_integration`, `organization_github_installation` | `integracion_github`, `instalacion_github_organizacion` | `GET/POST /api/v1/projects/:id/github{,/available-repos,/link,/validate,/unlink,/create-draft}` | `TDD-H04A-01..14`, `TDD-H04A-R01..05`, `test/github-integration.spec.ts`, `test/real-postgres-h04a-certification.spec.ts` | **Implementado, Blindado y Certificado en PostgreSQL 16 Real (INIT-H04A / H04A-R)** (Entidades `github_integration` y `organization_github_installation`; índices de unicidad `uq_active_github_repo_id` y `uq_active_github_repo_name`; eliminación de mock implícito con fail-closed en producción; aislamiento estricto de instalaciones por organización 403; unicidad canónica por `github_repo_id` inmutable previniendo duplicados ante renombramientos; sincronización atómica transaccional de degradación con `project_setup.github_completed = false` y eventos `GITHUB_INTEGRATION_DEGRADED`/`VERIFIED`; validación de ramas Git reales con `getBranch`; salvaguardas de rollback abortando ante datos operativos en `202611260004` y `202611260003`; 33 pruebas unitarias TDD y 19 pruebas físicas en PostgreSQL real 100% aprobadas, 31 tablas físicas certificadas) |
| **RF-22** Metodología, Fases y Entregables | `RN-01` | `CU-34` | `MOD-02` | `ProjectPlanningService` | `project_methodology`, `project_phase`, `project_milestone`, `project_deliverable`, `project_team_role` | `metodologia_proyecto`, `fase_proyecto`, `hito_proyecto`, etc. | `POST/GET /api/v1/projects/:id/team-members`, `PATCH .../team-members/:roleAssignmentId/status`, `PUT/GET .../methodology`, `POST/GET .../phases`, `POST/GET .../milestones`, `POST/GET .../deliverables` | `TDD-H03-01..18`, `TDD-H03-R01`, `TDD-H03-R03`, `TDD-H03-R04`, `test/projects-h03-planning.spec.ts`, `test/real-postgres-h03-certification.spec.ts` | **Implementado, Subsanado y Certificado en PostgreSQL 16 Real (INIT-H03 / H03-R)** (Entidades `project_methodology`, `project_phase`, `project_milestone`, `project_deliverable`, `project_team_role`, `project_setup`; aislamiento estricto de roles 403, atomicidad total de lote con transacción relacional única, segregación de consulta por proyecto 403, disparadores relacionales físicos, mínimo privilegio `traceflow_app` sin DELETE, salvaguarda de rollback contra pérdida de datos; 26 pruebas TDD unitarias y 20 pruebas físicas reales 100% aprobadas) |
| **RF-23** Salvaguarda de Activación y Ciclo de Vida | `RN-12`, `RN-13`, `RN-15` (DA-04) | `CU-35`, `CU-02 (Ext)` | `MOD-02`, Transversal | `ProjectActiveGuard` / `ProjectLifecycleService` | `project`, `audit_log` | `proyecto`, `registro_auditoria` | `POST /api/v1/projects/:id/activate` | `TDD-INIT-05`, `18..25` | **Propuesto INIT-H01-R** (ADR-011 / INIT-H05, H06) |
| **RF-24** Identificación y Trazabilidad Git de ECS | `RN-16`, `RN-17` | `CU-13`, `CU-33 (Ext)` | `MOD-05`, `MOD-11` | `GitHubEventProcessorService` / `ConfigItemPathHistoryService` | `config_item`, `ecs_version`, `config_item_path_history` | `elemento_configuracion`, `version_ecs`, `historial_ruta_ecs` | `/api/v1/projects/:id/ecs` | `TDD-H04B-05-01..03`, `TDD-H04B-R02-01..02`, `TDD-H04B-R05-01..02`, `TDD-H04B-C-06`, `CERT-H04B-10..13`, `CERT-H04B-C-20` | **Implementado Backend y Certificado en PostgreSQL 16 Real (INIT-H04B / INIT-H04B-R / INIT-H04B-C)** (Entidad `traceflow.config_item_path_history`; verificación obligatoria de alcance de archivos modificados donde archivos ajenos no mutan `config_item.file_path` y se registran como `applied_to_ecs = false` y `status = 'REJECTED'`; detección transaccional de renombres `RENAME` con `previous_filename`, traslados `MOVE` y eliminaciones `DELETE`; índice `uq_cip_history_commit_ecs_change`; salvaguardas de rollback forenses; catálogo ampliado a 33 tablas físicas en PostgreSQL real) |
| **RF-25** Supervisión y Puertas de Gobernanza SCM | `RN-03`, `RN-05`, `RN-16` | `CU-23`, `CU-33 (Ext)` | `MOD-08`, `MOD-11` | `GitHubWebhookService` / `GitHubEventProcessorService` | `github_event`, `organization_github_installation`, `incident_ticket`, `change_request` | `evento_github`, `instalacion_github_organizacion`, `incidencia`, `solicitud_cambio` | `POST /api/v1/github/webhook`, `POST /api/v1/projects/:id/github/webhook` | `TDD-H04B-01..07`, `TDD-H04B-R01..R07`, `TDD-H04B-C-01..09` (32 tests), `CERT-H04B-01..20` (20 tests) | **Implementado Backend y Certificado en PostgreSQL 16 Real (INIT-H04B / INIT-H04B-R / INIT-H04B-C)** (Entidad `traceflow.github_event` con `claim_token UUID` en migración `202611260008`; prevención de split-brain ante leases expirados; trabajador continuo periódico con liberación graceful `OnModuleDestroy`; autorización multinivel por persistencia SCM comprobando RFC aprobada, ECN vigente, ECS correspondiente, `sync_lock` activo y autor con rol técnico activo en `project_team_role`; ciclo de vida de instalación con estado `DELETED` e invalidación a `UNLINKED`; 177 pruebas unitarias backend y 77 pruebas físicas PostgreSQL real 100% aprobadas) |

---

## 2. Matriz de Trazabilidad No Funcional (RNF-01..RNF-09)

| RNF | Atributo / Norma | Regla / Decisión | Módulo(s) | Mecanismo en Backend / BD | Prueba / Evidencia | Estado |
|---|---|---|---|---|---|---|
| **RNF-01** Seguridad, RBAC, SoD y Sesiones | `ADR-006`, `RN-01` | `MOD-01`, `MOD-04` | Argon2id, cookie `HttpOnly`, Guards NestJS, triggers SoD | `DB-T07..11`, `DB-T13`, `enterprise.rbac.spec.mjs`, `INT-T01..06`, `INT-T14..16` | **Implementado en módulos activos** |
| **RNF-02** Disponibilidad y Recuperación | `ADR-010`, `RN-08` | `MOD-05`, Infraestructura | Supabase managed PostgreSQL + diseño multi-stage Docker | `DB-T12`, `DB-T14` (sin fallback silencioso) | **Parcial** (BD nube activa; pipeline backup/Docker objetivo) |
| **RNF-03** Integridad Criptográfica SHA-256 | `ADR-008`, `RN-02` | `MOD-05`, `MOD-07` | `append_audit_log()` SHA-256 y `ecs_version.sha256_checksum` | `DB-T05`, `DB-T06`, `audit.service.ts` | **Parcial** (Auditoría activa; Check-In binario pendiente) |
| **RNF-04** Usabilidad y Experiencia SPA | `ADR-002` | `MOD-09`, UI transversal | React 19 + Tailwind CSS + navegación contextual por rol | `navigation.spec.mjs` (8/8), 17 capturas `1440x900` | **Implementado en 8 pantallas** |
| **RNF-05** Rendimiento y Latencia API | `ADR-001`, `ADR-004` | Transversal | Pool PostgreSQL (`max: 10`), índices en `(project_id, status)` | `/api/v1/health` (~169 ms), `DB-T01..12` | **Verificado en módulos activos** |
| **RNF-06** Portabilidad | `ADR-003`, `ADR-010` | Transversal | Variables `.env`, TLS CA relativo, Session Pooler IPv4 | Verificación `SCM-00` en Windows + Node 24 | **Verificado** |
| **RNF-07** Compatibilidad y Estándares API | `ADR-009` | Transversal | API REST JSON `/api/v1`, `ValidationPipe` estricto | `real-postgres-vertical-flow.spec.ts`, `INT-T01..18` | **Verificado en endpoints activos** |
| **RNF-08** Mantenibilidad Modular | `ADR-001`, `ADR-003` | `MOD-01`..`MOD-09` | Monolito Modular + `ESTANDAR_PROGRAMACION.md` | `oxlint` (`0` errores), `tsc --noEmit` | **Verificado** |
| **RNF-09** Cumplimiento Normativo y Legal | Ley 29733 / D.L. 822 / IEEE 828 | `MOD-07`, Transversal | Mínimo privilegio `traceflow_app`, TLS 1.3, bitácora inmutable | `202611250003_secure_app_role_least_privilege.sql` | **Implementado en capa de datos** |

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

*Matriz Integral de Trazabilidad de TraceFlow SCM — Etapa DOC-02.7 — C-SharkTeam / ÉXODO S.A.C.*
