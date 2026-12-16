# TraceFlow SCM — Hoja de ruta del MVP

**Corte S06-PLAN-01 · 2026-12-13.** Rama `feat/mvp-integral-traceflow`, base `58eea0f`, alineada con su referencia remota local. `master` diverge. Las sesiones indican el orden previsto y pueden ajustarse según la evidencia y las dependencias.

**Próximo hito.** Fase II (`ACT-01` a `ACT-10`), Fase III (`GCS-01` a `GCS-09`) y **`RFC-01` a `RFC-03` de Fase IV** quedan cerradas (`40/69 · 58.0%`). Sigue **`RFC-04` a `RFC-06`** (emisión ECN, implementación en biblioteca de trabajo, check-out/in GitHub y cierre QA/UAT). [HANDOFF §100](docs/evidence/mvp-h01/HANDOFF.md#100-session-08--eco-mvp-05--rfc-01-a-rfc-03-control-de-cambios-parte-1-2026-12-16).

## Cómo usar esta hoja de ruta

- **PENDIENTE** requiere ejecución o evidencia para el alcance indicado. **EN CURSO** tiene trabajo iniciado. **IMPLEMENTADO** cuenta con una entrega funcional o documental y puede requerir validación adicional. **CERTIFICADO** cumple el criterio de aceptación con evidencia suficiente para el entorno y modo indicados. **BLOQUEADO** depende de una condición o decisión aún sin resolver.
- La casilla indica que la tarea se cerró. Mantenerla abierta mientras falte trabajo, evidencia o autorización. Al cerrar un incremento, actualizar solo sus tareas, enlazar la evidencia y señalar el próximo hito. Consultar [CURRENT_STATE](CURRENT_STATE.md) para el estado técnico y [HANDOFF](docs/evidence/mvp-h01/HANDOFF.md) para el detalle de recuperación y certificación.
- El alcance del MVP queda congelado en el [SRS](docs/FD03-EPIS-Informe_SRS.md). Toda ampliación requiere autorización. TraceFlow gestiona la gobernanza y la trazabilidad SCM. GitHub ejecuta las operaciones Git. Para actuar sobre discrepancias de requisitos, registrar primero la decisión del responsable.

## Fase 0 — Recuperación del entorno (SESSION-06)

**Aceptación.** Acreditar la respuesta de la API en `3001`, la carga y navegación funcional de la SPA en `5173` y su operación en DEV con PostgreSQL `5433`. Confirmar el modo del entorno antes de interpretar la evidencia. El control de salud de SESSION-05 correspondió a Demo en `mock`.

- [x] Localizar repositorio. **IMPLEMENTADO**.
- [x] Diagnosticar estado Git. **IMPLEMENTADO**.
- [x] Identificar divergencia con master. **IMPLEMENTADO**.
- [x] Publicar cierre SESSION-05. **IMPLEMENTADO**. Ver [cierre y continuidad](docs/evidence/mvp-h01/HANDOFF.md#61-session-05--cierre-controlado-y-continuidad-2026-12-03).
- [x] Verificar herramientas, dependencias y custodia privada. **IMPLEMENTADO**.
- [x] Levantar entorno DEV. **IMPLEMENTADO**, según la base operativa autorizada de SESSION-06.
- [x] Verificar salud funcional de la aplicación. **CERTIFICADO** en S06-SALUD-R para alcance de solo lectura. Health, conexión efectiva a `traceflow_mvp_dev:5433`, SPA en modo `api` y navegación anónima verificados. [Evidencia manual y directa, HANDOFF §64](docs/evidence/mvp-h01/HANDOFF.md).

## Fase I — Integración GitHub (SESSION-06/07)

**Estado · CERRADA.** GIT-08 completó la certificación live en CERT y la recuperación de los recursos del ensayo. La App se conserva con el webhook desactivado tras las certificaciones históricas. [HANDOFF §87](docs/evidence/mvp-h01/HANDOFF.md#87-session-08--git-08-r-2026-12-16).

**Dependencias y aceptación.** Completar Fase 0 y contar con una GitHub App, instalación y repositorio de prueba autorizados. Para el vínculo formal se requiere `contents:write`, acceso efectivo y una rama publicada. Para cerrar la fase, acreditar el alcance de cada instalación, los permisos efectivos, la entrega y el procesamiento de webhooks reales, la sincronización y la recuperación del vínculo. Toda configuración remota requiere autorización.

- [x] GIT-01: Diagnosticar integración GitHub real. **CERTIFICADO** en solo lectura mediante el cliente existente en modo `live` sin fallback. App, instalación y sandbox identificados. La API permitió leer metadatos y consultar ramas, aunque reportó `pull=false` y `push=false` para el repositorio. Quedan bloqueados el vínculo, la escritura, el webhook y la activación. [HANDOFF §64](docs/evidence/mvp-h01/HANDOFF.md).
- [x] GIT-02: Certificar instalaciones organizacionales. **CERTIFICADO**. CERT aprobó alta `live`, idempotencia, RBAC y aislamiento. Tras verificar el respaldo privado, `USR-001` (`PU-09`, `OWNER`) acreditó `187993171` en `ORG-EXODO` en DEV. PostgreSQL confirmó una asociación `ACTIVE` y un solo evento de alta tras la repetición. La UI conservó la acreditación al recargar. [HANDOFF §68](docs/evidence/mvp-h01/HANDOFF.md).
- [x] GIT-03: Validar acceso a repositorios autorizados. **CERTIFICADO**. API y UI en `live` mostraron solo el sandbox para la instalación `187993171` (`selected`). Se verificaron los filtros y el rechazo 403 de la instalación suspendida. El aislamiento de membresía DA-06 se contrastó con las pruebas de H02-C.2.1. [HANDOFF §69](docs/evidence/mvp-h01/HANDOFF.md).
- [x] GIT-04: Consultar ramas, commits y colaboradores. **CERTIFICADO** en solo lectura. Ramas y último commit acreditados en §70. La consulta paginada de colaboradores pasó en API y Chromium, con RBAC, DA-06, SEC-04 y catálogo de instalación. La API y la UI coincidieron con GitHub en el sandbox real. [HANDOFF §73](docs/evidence/mvp-h01/HANDOFF.md#73-session-06-r--git-04-c-2026-12-14).
- [x] GIT-05: Validar permisos efectivos. **CERTIFICADO**. R3 acreditó la creación y eliminación de una referencia temporal del sandbox. GIT-05-C corrigió y certificó el criterio de TraceFlow en aislamiento. La escritura requiere permiso del token, evidencia vigente para la operación y referencia exactas y comprobación de reglas de rama. Los flags de GitHub se conservan como metadatos. [HANDOFF §§74–75](docs/evidence/mvp-h01/HANDOFF.md#74-session-06-r--git-05-r3-2026-12-14).
- [x] GIT-LINK: Certificar vinculación y revalidación live. **CERTIFICADO en CERT** para `traceflow-mvp` del sandbox autorizado. Se acreditaron el fast-forward, la revisión y el vínculo únicos, RBAC y DA-06, y la degradación y recuperación ante caducidad. El proyecto aislado quedó en `BORRADOR`. [HANDOFF §76](docs/evidence/mvp-h01/HANDOFF.md#76-session-06-r--git-link-rec-2026-12-14).
- [x] GIT-LINK-DEV: Vinculación manual en DEV. **CERTIFICADO**. `PRJ-H02A-OI44A` conserva un único vínculo live con el sandbox en `traceflow-mvp` y una única revisión confirmada v1. La revalidación por `PU-09` fue válida y el proyecto sigue en `BORRADOR`. [HANDOFF §78](docs/evidence/mvp-h01/HANDOFF.md#78-session-06-r--git-link-dev-final-2026-12-14).
- [x] GIT-06-PRE: Inspeccionar recepción y planificar exposición temporal. **COMPLETADO**. La GitHub App tenía el webhook desactivado, sin URL, secreto ni suscripciones. [HANDOFF §79](docs/evidence/mvp-h01/HANDOFF.md#79-session-07--git-06-pre).
- [x] GIT-06: Configurar y verificar webhooks reales. **CERRADO PARA DESARROLLO**. R4 acreditó entrega y reentrega live, consulta autenticada y restauración de la App. El titular aceptó la excepción SEC-04 por la ausencia de una prueba directa con el secreto operativo retirado. El receptor temporal quedó retirado. [HANDOFF §82](docs/evidence/mvp-h01/HANDOFF.md#82-session-07--git-07-2026-12-15).
- [x] GIT-07: Certificar eventos y sincronización. **CERRADO**. El push y el pull request se correlacionaron en live con RFC/ECN en CERT. El responsable aceptó la evidencia. Se restauró la App, se retiraron las dos ramas temporales y el commit compensatorio restableció el árbol anterior de `master` del sandbox con el historial intacto. [HANDOFF §85](docs/evidence/mvp-h01/HANDOFF.md#85-session-08--git-07-close-2026-12-16).
- [x] GIT-08: Validar desvinculación y recuperación. **CERTIFICADO en CERT live**. API, PostgreSQL y Chromium verificaron v1, desvinculación lógica, bloqueo de recuperación por revalidación, confirmación formal v2, historial inmutable `[v2, v1]`, idempotencia, RBAC y DA-06. Se retiraron la rama, la evidencia de escritura y el acceso efímero. [HANDOFF §87](docs/evidence/mvp-h01/HANDOFF.md#87-session-08--git-08-r-2026-12-16).

Evidencia de referencia en [H02-C.1-R a H02-C.2.3-R](CURRENT_STATE.md#h02-c1-r--conexión-real-github-en-solo-lectura-2026-12-01), [H02-C.2.4-QA](docs/evidence/mvp-h02/h02-c2.4) y [H02-C.3.2](docs/evidence/mvp-h02/h02-c3.2).

## Fase II — Activación SCM (SESSION-08 / H02-C.3.3)

**Estado · CERRADA (`2026-12-16`).** `ACT-01` a `ACT-10` completados y verificados en `traceflow_cert`. Próximo paso: Fase III (`GCS-01` a `GCS-05`). [HANDOFF §97](docs/evidence/mvp-h01/HANDOFF.md#97-session-08--eco-mvp-02--act-10-cierre-fase-ii-2026-12-16).

**Dependencias y aceptación.** Reutilizar equipo/RACI, metodología, planificación y entregables ya certificados en su alcance (H02-B1.5 y H02-B2.3 a H02-B5.3). Aplicar ACT-01 y acreditar vínculo, dependencias de ramas y webhook operativo antes de habilitar la transición. Cierre con `RF-23`, `RN-12`, `RN-13`, `RN-15` y `DG-INIT-09` trazados a pruebas físicas y E2E en `traceflow_cert`. La simulación, desvinculación o pérdida de elegibilidad deben impedir nuevas operaciones SCM. [SRS](docs/FD03-EPIS-Informe_SRS.md) · [SAD §29](docs/SAD_FINAL.md#29-inicialización-de-proyectos-gobernanza-github-y-salvaguardas-scm-init-h01-r).

- [x] ACT-01: Resolver discrepancia de roles CU-35. **APROBADO Y HOMOLOGADO**. `PU-09` responsable valida, activa, suspende, reactiva y cierra. `PU-05` asignado archiva desde `CERRADO`. HTTP 403 por autorización, 412 por precondiciones y auditoría de transición transaccional SHA-256. [HANDOFF §88](docs/evidence/mvp-h01/HANDOFF.md#88-session-08--act-01-2026-12-16).
- [x] ACT-02: Validar equipo y responsabilidades. **CERTIFICADO EN CERT**. La consulta de solo lectura verifica membresías, perfiles, responsabilidades, RACI y revisiones confirmadas vigentes. Casos positivos, denegaciones y preservación de sesiones, datos y auditoría acreditados. [HANDOFF §89](docs/evidence/mvp-h01/HANDOFF.md#89-session-08--act-02-2026-12-16).
- [x] ACT-03: Validar metodología, planificación y entregables. **CERTIFICADO EN CERT**. La consulta de solo lectura contrasta el snapshot y las revisiones confirmadas, las dependencias del cronograma, los entregables de compuerta y línea base, ECS y equipo/RACI vigente. Se acreditaron 403, 412 y preservación sin mutaciones. [HANDOFF §90](docs/evidence/mvp-h01/HANDOFF.md#90-session-08--act-03-2026-12-16).
- [x] ACT-04: Validar integración GitHub real. **CONTRATO CERTIFICADO EN CERT**. La consulta de solo lectura exige un vínculo `VALIDATED`, confirmación live, instalación y repositorio autorizados, revisión vigente y acreditación de la rama registrada. El HTTP 200 se verificó con transporte controlado. La consulta directa del sandbox confirmó que su acreditación sigue vencida. [HANDOFF §91](docs/evidence/mvp-h01/HANDOFF.md#91-session-08--act-04-2026-12-16).
- [x] ACT-05: Verificar permisos y dependencias de ramas. **CERTIFICADO EN CERT**. La consulta de solo lectura reutiliza ACT-04 y contrasta permisos efectivos (`metadata:read`, `contents:write`, `pull_requests:read`) en instalación y token, integridad de `contentHash`, grafo acíclico de ramas base, existencia remota de dependencias, reglas de rama y prefijos ECS vigentes. Pasaron 6 casos físicos en CERT, 78 pruebas unitarias, lint y build. [HANDOFF §92](docs/evidence/mvp-h01/HANDOFF.md#92-session-08--act-05-2026-12-16).
- [x] ACT-06: Validar webhook según RN-12. **CERTIFICADO EN CERT LIVE (ngrok)**. La ventana temporal HTTPS/TLS con `ngrok` (`3.39.15`, dominio gratuito, inspección deshabilitada y proxy restringido `3228` → receptor CERT `3208`) acreditó recepción HMAC-SHA256 live (`ping` `67a8077e`), `HTTP 200 OPERATIONAL_LIVE` idempotente contra GitHub real reutilizando las entregas históricas `GIT-07` y bloqueo `HTTP 412` tras desactivar el webhook. Se retiraron túnel, proxy, receptor, secreto efímero, sesiones y rol, conservando `ngrok` sin endpoint activo y la App desactivada. [HANDOFF §95](docs/evidence/mvp-h01/HANDOFF.md#95-session-08--act-06-live-ngrok-2026-12-16).
- [x] ACT-07: Implementar endpoint de activación. **IMPLEMENTADO Y VERIFICADO EN CERT (transporte controlado)**. `GET /api/v1/projects/:id/setup/activation-eligibility` y `POST /api/v1/projects/:id/activate` ([project-activation.service.ts](backend/src/modules/github/project-activation.service.ts), [github.controller.ts](backend/src/modules/github/github.controller.ts)) consolidan ACT-02..ACT-06 bajo `PU-09` responsable y `DA-06`, bloquean `412` sin precondiciones, transicionan a `ACTIVO`, mantienen idempotencia y emiten auditoría SHA-256 `EVT-PRJ-SCM-ACTIVATED`. [HANDOFF §96](docs/evidence/mvp-h01/HANDOFF.md#96-session-08--eco-mvp-01-act-07-a-act-09-2026-12-16).
- [x] ACT-08: Implementar interfaz de activación. **IMPLEMENTADO Y VERIFICADO EN CHROMIUM (CERT)**. [ProjectActivationPanel.tsx](prototype/src/features/projects/ProjectActivationPanel.tsx), `?paso=activar` en [MethodologySetupView.tsx](prototype/src/features/projects/MethodologySetupView.tsx), [ProjectDetailView.tsx](prototype/src/features/projects/ProjectDetailView.tsx) y [ProjectsDirectoryView.tsx](prototype/src/features/projects/ProjectsDirectoryView.tsx) muestran requisitos aprobados vs impedimentos con acciones correctivas, confirmación modal, estado `ACTIVO` y navegación SCM/RFC. [Evidencia visual](docs/evidence/mvp-h02/h02-c3.3).
- [x] ACT-09: Persistir DA-04 y habilitar RFC. **IMPLEMENTADO Y VERIFICADO EN CERT (transporte controlado)**. La activación persiste `DA-04` en `project_setup` (`wizard_completed`, `validation_completed`, `github_completed`, `draft_payload.da04`) y [RfcsService](backend/src/modules/rfcs/rfcs.service.ts) + [RfcCreateView](prototype/src/features/rfcs/RfcCreateView.tsx) habilitan `CU-04` con ECS reales únicamente con estado `ACTIVO`, vínculo `VALIDATED`, confirmación live e instalación `ACTIVE`, bloqueando tras desvinculación. [HANDOFF §96](docs/evidence/mvp-h01/HANDOFF.md#96-session-08--eco-mvp-01-act-07-a-act-09-2026-12-16).
- [x] ACT-10: Certificar RBAC, aislamiento, auditoría, idempotencia y transacciones. **CERRADO EN CERT**. Aprobadas brechas pendientes en `--act10-only` ([real-postgres-act10-phase2-closure.spec.ts](backend/test/real-postgres-act10-phase2-closure.spec.ts)): concurrencia de activación serializada (`FOR UPDATE`) con único evento `EVT-PRJ-SCM-ACTIVATED`, rollback transaccional íntegro ante fallo de auditoría sin mutar `project`/`project_setup`, degradación operativa ante expiración de evidencia `UPDATE_REF`, bloqueo `DA-06` por suspensión de membresía, metodología confirmada en `GET /projects` y cadena SHA-256 íntegra. Corregida además la columna `METODOLOGÍA` y ajuste horizontal de [ProjectsDirectoryView.tsx](prototype/src/features/projects/ProjectsDirectoryView.tsx) junto con el proxy restringido [webhook-proxy.cjs](scripts/ops/webhook-proxy.cjs). [HANDOFF §97](docs/evidence/mvp-h01/HANDOFF.md#97-session-08--eco-mvp-02--act-10-cierre-fase-ii-2026-12-16).

## Fase III — Gestión de configuración (SESSION-09/10)

**Estado · CERRADA (`2026-12-16`).** `GCS-01` a `GCS-09` implementados y certificados en `traceflow_cert`. Próximo paso: **Fase IV (`RFC-01` a `RFC-06`)**. [HANDOFF §99](docs/evidence/mvp-h01/HANDOFF.md#99-session-08--eco-mvp-04--gcs-06-a-gcs-09-cierre-fase-iii-2026-12-16).

**Dependencias y aceptación.** Reutilizar las referencias a ECS de entregables, la lectura básica y el historial de rutas. Con Fases I y II acreditadas, demostrar que inventario, versiones, líneas base y cambios se pueden rastrear desde el proyecto y la RFC hasta el repositorio, ruta y commit SHA autorizados. [SRS, CU-09/CU-20/CU-26](docs/FD03-EPIS-Informe_SRS.md) · [SAD §§19–21](docs/SAD_FINAL.md#19-gestión-de-configuración-y-bibliotecas-dg-d04).

- [x] GCS-01: Revisar inventario ECS. **IMPLEMENTADO Y CERTIFICADO EN CERT**. `GET /api/v1/projects/:id/ecs` ([EcsModule](backend/src/modules/ecs/ecs.module.ts)) y [ProjectEcsWorkspaceView.tsx](prototype/src/features/ecs/ProjectEcsWorkspaceView.tsx) exponen inventario real PostgreSQL (`config_item`), resumen por librerías (`TRABAJO`, `SOPORTE`, `MAESTRA`, bloqueados), búsqueda y filtros, con RBAC, SoD (`!PU-08`/`!PU-01`) y `DA-06`.
- [x] GCS-02: Vincular ECS con recursos y rutas GitHub. **IMPLEMENTADO Y CERTIFICADO EN CERT**. `POST /api/v1/projects/:id/ecs`, `PATCH /api/v1/projects/:id/ecs/:ecsId`, `GET /github-resources` y [EcsGitHubResourcePicker.tsx](prototype/src/features/ecs/EcsGitHubResourcePicker.tsx) permiten registrar y vincular archivos/carpetas/ramas GitHub bajo `DA-04` (`ACTIVO` + `VALIDATED`), registrando `MOVE` en `config_item_path_history` y eventos SHA-256 (`EVT-ECS-REGISTERED`, `EVT-ECS-GITHUB-LINKED`).
- [x] GCS-03: Identificar versiones mediante commit SHA. **IMPLEMENTADO Y CERTIFICADO EN CERT**. `GET /api/v1/projects/:id/ecs/:ecsId` y [EcsDetailPanel.tsx](prototype/src/features/ecs/EcsDetailPanel.tsx) diferencian versión registrada (`config_item.current_version`), versión autorizada (`ecs_version` `COMMITTED`) y último commit SHA remoto (solo lectura GitHub sin fallback silencioso), bloqueando edición directa de versión/librería (`403`) y ECS con `sync_lock` (`409`).
- [x] GCS-04: Consultar ramas relacionadas. **IMPLEMENTADO Y CERTIFICADO EN CERT**. Reutiliza `listBranches`, `getBranch` y `project_github_config_revision.config.proposedBranches` (`ecsPathPrefix`) con enlaces directos a GitHub.
- [x] GCS-05: Gestionar responsables y permisos internos. **IMPLEMENTADO Y CERTIFICADO EN CERT**. `GET /api/v1/projects/:id/ecs/governance` y la pestaña `Librerías y Permisos Internos SCM` gestionan `authorId` (`DA-06`, asignación de proyecto, `!PU-08`) y diferencian explícitamente permisos internos SCM (`PU-01..PU-09`) de permisos remotos GitHub.
- [x] GCS-06: Gestionar líneas base. **IMPLEMENTADO Y CERTIFICADO EN CERT (CU-20)**. `GET/POST /projects/:id/baselines` y `PATCH /baselines/:id/obsolete` ([ProjectBaselinesPanel.tsx](prototype/src/features/ecs/ProjectBaselinesPanel.tsx)) congelan versiones `COMMITTED` en `MAESTRA`/`SOPORTE` exclusivamente por `PU-05` con `DA-04`, bloquean duplicados/no autorizados (`409`/`412`) y validan triggers PostgreSQL de inmutabilidad (`trg_baseline_frozen_guard`, `trg_baseline_item_frozen_guard`).
- [x] GCS-07: Identificar cambios entre versiones. **IMPLEMENTADO Y CERTIFICADO EN CERT**. `GET /projects/:id/ecs/compare` ([VersionComparePanel.tsx](prototype/src/features/ecs/VersionComparePanel.tsx)) consume GitHub Compare API en solo lectura, diferencia `added`, `modified`, `removed` y `renamed` junto con `ecs_version` locales e impide la auto-autorización de versiones desde commits remotos.
- [x] GCS-08: Vincular ECS con RFC. **IMPLEMENTADO Y CERTIFICADO EN CERT**. `GET /projects/:id/ecs/traceability`, [TraceabilityMatrixPanel.tsx](prototype/src/features/ecs/TraceabilityMatrixPanel.tsx) y [RfcDetailView.tsx](prototype/src/features/rfcs/RfcDetailView.tsx) habilitan navegación bidireccional `ECS ↔ Línea Base ↔ RFC ↔ ECN` con aislamiento multitenant y `DA-06`.
- [x] GCS-09: Certificar historial y trazabilidad. **CERRADO EN CERT**. Aprobadas `4/4` pruebas unitarias [ecs-gcs0609.spec.ts](backend/test/ecs-gcs0609.spec.ts), `4/4` físicas `--gcs0609-only` en `traceflow_cert`, recorrido Chromium E2E (`5` capturas en [gcs-06-09](docs/evidence/mvp-h03/gcs-06-09)), cadena SHA-256 íntegra (`217` entradas) y preservación de `DEV`/`DEMO`. [HANDOFF §99](docs/evidence/mvp-h01/HANDOFF.md#99-session-08--eco-mvp-04--gcs-06-a-gcs-09-cierre-fase-iii-2026-12-16).

## Fase IV — Control de cambios (SESSION-11)

**Dependencias y aceptación.** Requiere `ACT-09` y el inventario y versiones de Fase III. Reutilizar `CU-04` y las vistas del flujo ya modeladas. Acreditar el expediente desde su radicación hasta su cierre, con decisiones, transiciones, doble llave, ECN cuando corresponda, evidencias GitHub y segregación de funciones conforme al SRS. [SRS, TB-07 y §5](docs/FD03-EPIS-Informe_SRS.md) · [SAD, MOD-04](docs/SAD_FINAL.md).

- [x] RFC-01: Validar registro de RFC. **IMPLEMENTADO Y CERTIFICADO EN CERT (`CU-04` + `CU-05` + `CU-04.1`)**. Conectado con ECS reales, `DA-04` vigente, admisión (`CLASIFICADA`), observación (`EN_SUBSANACION`), desestimación (`DESESTIMADA`), subsanación y desistimiento voluntario en PostgreSQL ([rfcs.service.ts](backend/src/modules/rfcs/rfcs.service.ts), [RfcDetailView.tsx](prototype/src/features/rfcs/RfcDetailView.tsx), [RfcEditView.tsx](prototype/src/features/rfcs/RfcEditView.tsx)), bloqueando transiciones fuera de orden (`409`).
- [x] RFC-02: Evaluación de impacto. **IMPLEMENTADO Y CERTIFICADO EN CERT (`CU-06`)**. `POST /api/v1/rfcs/:id/impact-assessment` persiste en `traceflow.impact_assessment` (`PU-03`, SoD-01 app + trigger `trg_enforce_impact_assessment_sod`), clasificación `CAMBIO_MENOR`/`CAMBIO_MAYOR`, triple restricción, ECS afectados y transición a `EN_EVALUACION` ([RfcImpactAnalysisView.tsx](prototype/src/features/rfcs/RfcImpactAnalysisView.tsx)).
- [x] RFC-03: Aprobación o rechazo. **IMPLEMENTADO Y CERTIFICADO EN CERT (`CU-30` + `CU-07`)**. Doble llave delegada en `change_authorization` (`PU-02` + `PU-03` físicamente distintos, `trg_enforce_double_key_segregation`, soporte `REESCALADO_CCB`) y sala CCB (`PU-04`, quórum mínimo, votos inmutables en `ccb_vote`, resolución en `ccb_resolution` sin `UPDATE` de privilegio mínimo) conectados en [RfcMinorApprovalView.tsx](prototype/src/features/rfcs/RfcMinorApprovalView.tsx) y [RfcCcbDeliberationView.tsx](prototype/src/features/rfcs/RfcCcbDeliberationView.tsx). [HANDOFF §100](docs/evidence/mvp-h01/HANDOFF.md#100-session-08--eco-mvp-05--rfc-01-a-rfc-03-control-de-cambios-parte-1-2026-12-16).
- [ ] RFC-04: Implementación autorizada. **PENDIENTE**.
- [ ] RFC-05: Vinculación de commits y evidencias. **PENDIENTE**.
- [ ] RFC-06: Verificación y cierre. **PENDIENTE**.
- [ ] RFC-07: Certificar transiciones, RBAC y segregación de funciones. **PENDIENTE**.

## Fase V — Pruebas y auditorías (SESSION-12/13)

**Dependencias y aceptación.** Requiere los flujos de Fases I–IV y la lista de casos obligatorios trazada al SRS. Reutilizar la certificación administrativa, MIMCP y GitHub, y el guion DEMO-01. Cerrar con evidencia por caso y perfil, pruebas negativas de aislamiento y SoD, actas PCA/FCA, regresión y recuperación ensayada con preservación de datos. [HANDOFF](docs/evidence/mvp-h01/HANDOFF.md) · [Guía del MVP](GUIA_MVP_TRACEFLOW.md).

- [ ] QA-01: Validar casos de uso obligatorios. **PENDIENTE**.
- [ ] QA-02: Pruebas manuales PU-01 a PU-09. **PENDIENTE**. SESSION-05 acreditó acceso de los nueve perfiles en Demo y recorridos focalizados `PU-08`/`PU-09`.
- [ ] QA-03: Integración, aislamiento y seguridad. **PENDIENTE** para alcance integral. Reutilizar las pruebas por módulo ya acreditadas.
- [ ] QA-04: Consistencia de interfaces. **PENDIENTE**.
- [ ] QA-05: Auditorías PCA y FCA. **PENDIENTE**.
- [ ] QA-06: Corrección de defectos. **PENDIENTE**, según la evidencia de esta fase.
- [ ] QA-07: Regresión automatizada. **PENDIENTE** para alcance integral.
- [ ] QA-08: Recuperación y preservación de datos. **PENDIENTE** para la versión candidata. Reutilizar los procedimientos ya ensayados.

## Fase VI — Informes de estado (SESSION-14)

**Dependencias y aceptación.** Requiere datos oficiales de Fases I–IV y controles de Fase V. Reutilizar el dashboard, el historial de eventos GitHub y la bitácora SHA-256. Para `CU-27`/`CU-28`, cotejar cada informe con los registros fuente para el mismo ámbito, estado y periodo, incluyendo exclusión de datos de otros proyectos u organizaciones. [SRS, RF-16 a RF-18](docs/FD03-EPIS-Informe_SRS.md) · [SAD, MOD-07/MOD-09](docs/SAD_FINAL.md).

- [ ] INF-01: Estado de proyectos. **PENDIENTE**.
- [ ] INF-02: Inventario y versiones de ECS. **PENDIENTE**.
- [ ] INF-03: Estado de RFC. **PENDIENTE**.
- [ ] INF-04: Líneas base. **PENDIENTE**.
- [ ] INF-05: Actividad GitHub. **PENDIENTE** como informe. Ya existe historial filtrado de eventos en H02-C.3.2.
- [ ] INF-06: Auditoría y trazabilidad. **PENDIENTE** como informe. Ya existe la bitácora inmutable encadenada.
- [ ] INF-07: Certificar coherencia de los datos reportados. **PENDIENTE**.

## Fase VII — Liberación final (SESSION-15)

**Dependencias y aceptación.** Requiere las fases previas y una versión candidata identificada por commit. Cerrar con pruebas y trazabilidad de esa versión, instalación reproducible, demostración, respaldos verificados y acta aprobada. La reconciliación de `master` y la publicación requieren autorización explícita.

- [ ] REL-01: Certificación integral. **PENDIENTE**.
- [ ] REL-02: Matriz de trazabilidad. **PENDIENTE** para la versión candidata. Reutilizar la [matriz vigente](docs/MATRIZ_TRAZABILIDAD.md).
- [ ] REL-03: Alineación SRS/SAD/código. **PENDIENTE**. Incorporar las decisiones documentales aprobadas y contrastar la versión candidata.
- [ ] REL-04: Manuales de instalación y usuario. **IMPLEMENTADO** el material base en PORT-01/02. Revisarlo para la versión candidata. [Instalación](README_INSTALACION_MVP.md) · [Uso](GUIA_MVP_TRACEFLOW.md).
- [ ] REL-05: Datos de demostración. **IMPLEMENTADO** el aprovisionamiento reproducible DEMO-01 para nueve perfiles. Falta verificar los datos de la versión candidata.
- [ ] REL-06: Distribución optimizada. **PENDIENTE** para la entrega final. Reutilizar el instalador reproducible certificado en entorno aislado (PORT-01).
- [ ] REL-07: Respaldos finales. **PENDIENTE**.
- [ ] REL-08: Reconciliación controlada de master. **BLOQUEADO** hasta revisar la divergencia y obtener autorización explícita.
- [ ] REL-09: Etiqueta v1.0.0-mvp. **PENDIENTE**, tras certificación y reconciliación autorizada.
- [ ] REL-10: Acta de aceptación y cierre. **PENDIENTE**.

## Discrepancias por resolver

- **`ACT-01` · Roles de `CU-35`.** La decisión aprobada sustituye la asignación histórica a `PU-02` y `PU-04` en el ciclo de vida del proyecto y preserva sus funciones SCM. [SRS](docs/FD03-EPIS-Informe_SRS.md) · [Matriz de perfiles](docs/MATRIZ_PERFILES_PERMISOS.md).
- **`ACT-09` / `REL-03` · Estado tras la creación.** El SRS homologado establece que CU-02 crea en `BORRADOR`. CU-35 habilita la operación solamente tras la activación formal bajo RN-12. [SRS](docs/FD03-EPIS-Informe_SRS.md) · [SAD](docs/SAD_FINAL.md).
- **`GIT-05` a `GIT-07` · Alcance de la evidencia GitHub.** GIT-05 acredita el criterio de autorización y las operaciones R3 sobre la referencia temporal indicada. GIT-06 acreditó la entrega live durante R4. El receptor temporal se retiró y la App volvió a su estado inactivo. La disponibilidad actual sigue siendo un requisito para `RN-12`. [HANDOFF §81](docs/evidence/mvp-h01/HANDOFF.md#81-session-07--git-06-r-2026-12-15).
