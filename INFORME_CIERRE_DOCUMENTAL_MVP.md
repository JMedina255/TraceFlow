# Informe de Cierre Documental del MVP — TraceFlow SCM (`DOC-MVP-01..04`)

> **Proyecto:** TraceFlow SCM — Sistema de Gestión de Configuración de Software y Control de Cambios
> **Organización Cliente:** ÉXODO S.A.C. | **Equipo:** C-SharkTeam
> **Rama:** `feat/mvp-integral-traceflow`
> **Línea Base Funcional (Código):** `fe87552` (Fases 0–IV cerradas técnicamente; `44/69 = 63.8%` en [`ROADMAP_MVP.md`](ROADMAP_MVP.md); consolidación `DEF-MVP-03` y preparación DEV operativa)
> **Línea Base Documental Cerrada:** `DOC-MVP-01` → `DOC-MVP-02` (`05e01ee`) → `DOC-MVP-03` (`ea7caa3`) → `DOC-MVP-04` (`2026-12-16`)
> **Dictamen Documental:** **APTO CON OBSERVACIONES** *(documentación, matrices y catálogo gráfico homologados al 100% con la línea base `fe87552`; observaciones registradas únicamente por hallazgos reales vigentes en código/BD que no debían modificarse en esta fase documental y por las Fases V–VII pendientes de ejecución).*

---

## 1. Documentos y Versiones Finales

| Documento | Versión Final | Commit / Hito | Alcance Homologado |
|---|---:|---|---|
| [`DIAGNOSTICO_DOCUMENTAL_MVP.md`](DIAGNOSTICO_DOCUMENTAL_MVP.md) | 1.0 | `DOC-MVP-01` (`05e01ee`) | Auditoría base SRS/SAD/Matriz/Diagramas frente a `fe87552` |
| [`docs/FD03-EPIS-Informe_SRS.md`](docs/FD03-EPIS-Informe_SRS.md) | **2.1** | `DOC-MVP-02` (`05e01ee`) | `PU-01..PU-09`, `Owner/Admin`, `RF-01..RF-25`, `RNF-01..RNF-09`, `RN-01..RN-17`, `CU-01..CU-35` + `CU-04.1`, `TB-09/10/12/13/14`, estado en 4 niveles |
| [`docs/SAD_FINAL.md`](docs/SAD_FINAL.md) | **2.1** | `DOC-MVP-03` (`ea7caa3`) | 11 módulos NestJS, 25 rutas SPA + 4 placeholders, despliegue DEV/CERT/DEMO/Laboratorio planificado, resiliencia `DEF-MVP-03`, `§39` consolidación MVP, `§40` inventario diagramas |
| [`docs/DICCIONARIO_DATOS.md`](docs/DICCIONARIO_DATOS.md) | **2.1** | `DOC-MVP-03` (`ea7caa3`) | 40 tablas físicas (`202611250001`..`202612160001`), 23 triggers, diferenciación implementadas vs planificadas (`REF-01.5`) vs pendientes |
| [`docs/MATRIZ_TRAZABILIDAD.md`](docs/MATRIZ_TRAZABILIDAD.md) | **2.1** | `DOC-MVP-03` (`ea7caa3`) | Trazabilidad integral `RF/RNF/RN → CU → actor → módulo → componente → endpoint → datos → evidencia → estado` (`CU-20` no validado manualmente aún) |
| [`docs/DIAGRAMS.md`](docs/DIAGRAMS.md) y [`docs/assets/diagramas/MANIFEST.md`](docs/assets/diagramas/MANIFEST.md) | **2.1** | `DOC-MVP-04` (actual) | 134 fuentes `.puml` sincronizadas con 134 SVG + 134 PNG en UTF-8 estricto; enlaces embebidos para `DG-INIT-01..11` |
| [`INFORME_CIERRE_DOCUMENTAL_MVP.md`](INFORME_CIERRE_DOCUMENTAL_MVP.md) | **1.0** | `DOC-MVP-04` (actual) | Síntesis de homologación transversal, hallazgos independientes y limitaciones |
| [`CURRENT_STATE.md`](CURRENT_STATE.md) y [`docs/evidence/mvp-h01/HANDOFF.md`](docs/evidence/mvp-h01/HANDOFF.md) | Act. | `DOC-MVP-04` (actual) | Registro de cierre documental sin alterar avances de Fase V–VII |

*(Se conservaron intactos los entregables históricos institucionales [`docs/FD04-EPIS-Informe_SAD_Analisis.md`](docs/FD04-EPIS-Informe_SAD_Analisis.md) y [`docs/FD05-EPIS-Informe_SAD_Diseno.md`](docs/FD05-EPIS-Informe_SAD_Diseno.md) como líneas base originales de análisis y diseño, manteniendo en ambos su delimitación vigente.)*

---

## 2. Diagramas Modificados, Regenerados y Conservados (`134` totales)

### 2.1 Diagramas modificados en fuente `.puml`, sincronizados en `DIAGRAMS.md` y regenerados (`SVG` + `PNG`: `23`)

| Grupo Temático | Diagramas | Cambio Aplicado |
|---|---|---|
| **Casos de uso y perfiles (`PU-01..PU-09`)** | `DG-05`, `DG-06`, `DG-ACT-01`, `DG-ACT-02` | Incorporación de `PU-08` (Administrador del Sistema `/admin/users`), `PU-09` (Jefe de Proyecto `can_create_projects` / 6 etapas / activación `DA-04`) y `Owner/Admin` Org; reasignación de `CU-01` (`PU-08`), `CU-02/32..35` (`PU-09` + archivo `PU-05`). |
| **Arquitectura lógica y componentes NestJS** | `DG-04`, `DG-D02`, `DG-INIT-02` | Reflejo real de los **11 módulos NestJS** en `AppModule` (`Auth`, `Users`, `Organizations`, `Projects+MIMCP`, `GitHub+ProjectActivationService`, `Ecs+Baselines`, `Rfcs`, `Ecns`, `Audit`, `Database`, `Health`), retiro de `ProjectActiveGuard` genérico y distinción de `MOD-08`/`MOD-09` pendientes. |
| **Arquitectura física y despliegue** | `DG-D01`, `DG-D06`, `DG-INIT-01` | Topología React 19 / Vite 8 / NestJS 11 / Node `v22.17.1` / PostgreSQL `17.12 :5433`; separación explícita de **DEV** (`traceflow_mvp_dev`, proxy `3228` + `ngrok`), **CERT** (`traceflow_cert`), **DEMO** (`traceflow_demo`) y **Laboratorio `ADR-010`** planificado sin certificación empírica. |
| **Modelo Entidad–Relación (`40` tablas)** | `DG-ER-ACTUAL`, `DG-INIT-03`, `DG-INIT-06` | Ampliación de 21 → **40 tablas físicas vigentes**, incorporación de `user_invitation`, `methodology_template`, `project_methodology_snapshot`, `project_*_revision`, `organization_github_installation`, `config_item_path_history`, retiro de secretos cifrados inexistentes en `github_integration` y nota explícita sobre `wizard_step CHECK (1..5)`. |
| **Inicialización 6 etapas, `DA-04` y GitHub** | `DG-INIT-04`, `DG-INIT-05`, `DG-INIT-07`, `DG-INIT-08`, `DG-INIT-09`, `DG-INIT-11` | Flujo real en **6 etapas**, rol único automático confirmable, **7 compuertas `DA-04`**, `withScmEligibilityContext`, clasificación `TIMEOUT` vs `REMOTE_REJECTION`, separación `Owner/Admin` Org vs `PU-09`, `UPDATE_REF`, `RN-12`, carácter diferido de `create-draft` y distinción activo (`OUT_OF_BAND` auditado) vs pendiente (`Policy Gate` Checks API y `MOD-08`). Además se incrustaron los 10 SVG y bloques PlantUML faltantes de `DG-INIT-02..11` en `DIAGRAMS.md`. |
| **Navegación SPA y UWE** | `DG-INIT-10`, `DG-UWE-NAV-01`, `DG-UWE-NAV-03`, `DG-UWE-NAV-06` | Sincronización con `AppRouter.tsx` (**25 rutas operativas** + **4 `ScreenPlaceholder`**: `/incidents`, `/incidents/:incidentId`, `/audit`, `/reports`) y retiro de enlaces obsoletos de `PU-02` (`CU-02`) y `PU-05` (`CU-01`). |

### 2.2 Reparación de codificación UTF-8 en renders heredados (`29`) y diagramas conservados intactos (`82`)

- **Renders SVG/PNG recompilados desde fuente `.puml` intacta (`29`):** `DG-D04`, `DG-D05`, `DG-DSEQ-04/08/10/12/17/20/21/29/30`, `DG-UWE-NAV-02/04/05/07/08` y `DG-UWE-PRES-01..13` presentaban secuencias mojibake UTF-8 previas en SVG; se regeneraron desde sus `.puml` originales (sin modificar ninguna fuente PlantUML) dejando `0` errores de codificación en toda la suite.
- **Diagramas conservados sin cambio alguno (`82`):** `DG-01..03`, `DG-07..11`, `DG-12`, `DG-12-HIST`, `DG-13`, `DG-SAD-A01/A02`, `DG-ACT-03..06`, `DG-AO-01..30` (+`04.1`), `DG-SEQ-01..30` (+`04.1`), `DG-D03` y `DG-ER-OBJETIVO`.

---

## 3. Resultados de Validación de Enlaces, Diagramas e Identificadores

- **`docs/scripts/diagramas/validate_diagrams.py`:** `134` bloques maestros en `DIAGRAMS.md` == `134` archivos `.puml` en disco (`13` generales, `72` análisis, `28` diseño, `21` uwe); `0` errores de sintaxis/XML; `0` errores UTF-8 / mojibake.
- **`docs/scripts/diagramas/audit_diagram_integrity.py`:** `134/134` SVG conformes, `134/134` PNG conformes (`268/268` artefactos), `DG-SEQ-04.1`/`DG-AO-04.1` íntegros, `17/17` capturas históricas de prototipo verificadas, `0` enlaces rotos a `assets/`.
- **Cobertura normativa transversal (`SRS v2.1`, `SAD v2.1`, `DICCIONARIO v2.1`, `MATRIZ v2.1`):** `MISSING_IDS=0` para `RF-01..RF-25`, `RNF-01..RNF-09`, `RN-01..RN-17`, `CU-01..CU-35`, `CU-04.1`, `PU-01..PU-09` y `40/40` tablas físicas DDL.
- **Validación de enlaces relativos Markdown y formato diff:** `BROKEN_LINKS=0` y `git diff --check` sin anomalías de formato.

---

## 4. Inconsistencias Corregidas

1. Catálogo de perfiles ampliado uniformemente de `PU-01..07` a **`PU-01..09`** con separación de **`Owner/Admin` Org** frente a `PU-08` (admin global `/admin/users`) y `PU-09` (jefe de proyecto).
2. Asistente de inicialización alineado en texto, matrices y diagramas de *"5 pasos"* a **6 etapas** reales con activación controlada mediante **7 compuertas (`DA-04`)** y optimización `withScmEligibilityContext` + resiliencia `fetchGitHubRead` (`DEF-MVP-03`).
3. Inventario técnico homologado de `21`/`33` tablas y módulos simulados a **40 tablas físicas**, **23 triggers**, **11 módulos NestJS** y **25 rutas activas SPA + 4 placeholders** (`GIT-01..08`, `ACT-01..10`, `GCS-01..09`, `RFC-01..07` certificados técnicamente en `traceflow_cert`).
4. Retiro de referencias a `ProjectActiveGuard` inexistente por las guardas reales (`RfcsService.assertProjectDa04Active`, `EcsService.assertProjectActiveScm`, `EcnsService`).
5. Separación estricta entre entorno operativo **DEV (`127.0.0.1:5433`)**, **CERT (`traceflow_cert`)**, **DEMO (`traceflow_demo`)** y **modalidad de laboratorio `ADR-010` planificada (NO certificada)**.
6. Incorporación de representaciones SVG y fuentes PlantUML faltantes de `DG-INIT-02..11` dentro de `DIAGRAMS.md` y reparación UTF-8 de renders heredados.

---

## 5. Hallazgos Funcionales / Estructurales Pendientes (Registrados sin Mutar Código ni BD)

1. **`H-DOC-01` — Restricción persistida `wizard_step CHECK (1..5)` vs 6 etapas funcionales:**
   - **Evidencia observada:** La migración inmutable [`202611260002_init_h03_team_methodology_planning.sql`](supabase/migrations/202611260002_init_h03_team_methodology_planning.sql#L30) define `wizard_step INT NOT NULL DEFAULT 1 CHECK (wizard_step BETWEEN 1 AND 5)`. En [`project-planning.service.ts`](backend/src/modules/projects/project-planning.service.ts) y [`project-planning.repository.ts`](backend/src/modules/projects/project-planning.repository.ts), `wizard_step` progresa únicamente en valores `1..4` (capado en `3` en confirmación de equipo y `4` en confirmación metodológica/entregables). Las etapas 5 (`Integración GitHub`) y 6 (`Activación DA-04`) se acreditan mediante `github_integration`, `project_github_config_revision`, `project_setup.github_completed` y `project_setup.da04_confirmed` (`project.status = 'ACTIVO'`), proyectando 6 etapas en `ProjectWizardSteps.tsx`.
   - **Impacto:** Consistencia funcional operativa sin bloqueo actual, pero existe divergencia literal entre el rango `CHECK (1..5)` de columna heredada y el modelo de 6 etapas. Queda registrada para decisión/migración incremental futura si se decide ampliar el campo a `1..6`.
2. **`H-DOC-02` — Contrato `create-draft` en soporte borrador:** `POST /api/v1/projects/:id/github/create-draft` opera solo como persistencia de borrador; el flujo productivo vincula repositorios ya autorizados bajo GitHub App.
3. **`H-DOC-03` — Decisiones pendientes del SRS `§6.2`:** Longitudes uniformes y declaración expresa (`CU-04`), detección automática de RFC duplicadas, adjuntos binarios, unificación de categoría `EVOLUTIVO`, `historial_subsanacion_rfc` (`AMB-04`), y resolución institucional `DOC-033`/`DOC-034` ante `RNF-09`.

---

## 6. Limitaciones Reales del MVP (`fe87552`)

- **Fase V (`QA-01..08`) NO ejecutada:** La aceptación manual integral por los perfiles `PU-01..PU-09` en `traceflow_mvp_dev` (incluyendo **`CU-20` Líneas Base**, cuya migración `202612160001` fue aplicada en DEV y certificada en CERT pero **no ha sido validada manualmente en presentación/QA**), actas PCA/FCA y regresión candidata siguen **PENDIENTES**.
- **Fases VI y VII NO iniciadas:** Pendientes `MOD-08` (Incidencias `/incidents` y auto-creación ante `OUT_OF_BAND` `RN-16`), reportes exportables (`/reports`, `CU-28`), visor UI `/audit` (`CU-27`), `Policy Gate` GitHub Checks API (`RF-25`), archivo UI `CU-35` desde `CERRADO`, notificaciones SMTP reales, WebSockets y automatización integrada `CU-15`/`CU-16`.
- **Metas de laboratorio / disponibilidad (`RNF-02`, `RNF-09`, `ADR-010`):** Las cifras de `99.9%`, `RPO <= 24h`, `RTO <= 2h` y despliegue en contenedores representan metas de diseño aún **no certificadas en pruebas de laboratorio**.

---

## 7. Trazabilidad Documental ↔ Línea Base Funcional (`fe87552`)

- **Código fuente / migraciones base:** `fe87552` (`feat/mvp-integral-traceflow`, Fases 0–IV cerradas a nivel técnico = `44/69 = 63.8%` en `ROADMAP_MVP.md`).
- **Secuencia documental de homologación:**
  - `DOC-MVP-01` + `DOC-MVP-02`: `05e01ee` ([`DIAGNOSTICO_DOCUMENTAL_MVP.md`](DIAGNOSTICO_DOCUMENTAL_MVP.md) y [`FD03-EPIS-Informe_SRS.md`](docs/FD03-EPIS-Informe_SRS.md) v2.1).
  - `DOC-MVP-03`: `ea7caa3` ([`SAD_FINAL.md`](docs/SAD_FINAL.md) v2.1, [`DICCIONARIO_DATOS.md`](docs/DICCIONARIO_DATOS.md) v2.1, [`MATRIZ_TRAZABILIDAD.md`](docs/MATRIZ_TRAZABILIDAD.md) v2.1).
  - `DOC-MVP-04`: cierre gráfico (`23` fuentes PlantUML actualizadas, `134/134` renders SVG/PNG validados), [`INFORME_CIERRE_DOCUMENTAL_MVP.md`](INFORME_CIERRE_DOCUMENTAL_MVP.md) y actualización de [`CURRENT_STATE.md`](CURRENT_STATE.md) y [`HANDOFF.md`](docs/evidence/mvp-h01/HANDOFF.md).
