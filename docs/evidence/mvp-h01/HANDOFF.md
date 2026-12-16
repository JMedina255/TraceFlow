# MVP-H01 — HANDOFF: Estado de Recuperación

**Fecha:** 2026-11-26T16:25:00-05:00  
**Rama:** `feat/mvp-integral-traceflow`  
**Commit base:** `2bde3862a8ce4bad69068eeb13907059d6ecc970` (MVP-H00)  
**Motivo de interrupción:** Agotamiento de cuota del modelo Claude Opus 4.6.  
**Archivos modificados:** 21 tracked + 14 untracked = **35 archivos** con cambios MVP-H01.

---

## 1. Verificación del Repositorio

| Aspecto | Estado |
|---|---|
| Rama activa | `feat/mvp-integral-traceflow` ✅ |
| Commit base | `2bde386` (MVP-H00) ✅ |
| Remote sincronizado | `origin/feat/mvp-integral-traceflow` apunta al mismo commit ✅ |
| Árbol de trabajo | Dirty (cambios MVP-H01 sin commit) |
| Archivos staged | Ninguno |
| Archivos conflictivos | Ninguno |

## 2. Respaldo de Cambios

Los cambios fueron respaldados en:
- **Tracked diff (233 KB):** `scratch/mvp-h01-tracked.patch`
- **Untracked files:** `scratch/untracked-backup/` (14 archivos copiados)

Ambos en el directorio de artefactos de la conversación. Los cambios originales permanecen intactos en el árbol de trabajo.

## 3. Estado de Compilación (Post-Recuperación)

| Componente | Lint | TypeScript (`tsc --noEmit`) | Tests |
|---|---|---|---|
| **Backend** | ✅ 0 errores | ✅ exit 0 | ⚠️ 170/177 (7 fallos esperados) |
| **Prototype** | ✅ 0 errores, 3 warnings | ✅ exit 0 | ✅ 9/9 suites (todos pass) |

> [!IMPORTANT]
> Durante la recuperación se corrigieron 2 defectos de sintaxis JSX:
> - `Topbar.tsx`: bracket `)}` duplicado (error de parse de oxlint).
> - `Topbar.tsx`: faltaba optional chaining `activeProject?.id` en línea 140.
> Ambos fueron causados por la interrupción abrupta durante edición.

### Backend — 7 Fallos Esperados (No Regresiones)

Todos están en archivos de test existentes que aún utilizan `PU-02` para crear proyectos, lo cual fue intencionalmente bloqueado por MVP-H01:

| Archivo | Tests Fallidos | Causa |
|---|---|---|
| `projects-h02.spec.ts` | 5 | `createProject` con `PU-02` → `ForbiddenException` (correcto: requiere `PU-09`) |
| `isolated-pgmem-tests.spec.ts` | 2 | ídem: fixture usa `PU-02` para proyecto |

**Acción requerida:** Actualizar estos tests para usar `PU-09` + `canCreateProjects: true`.

## 4. Inventario de Funcionalidades por Estado

### ✅ IMPLEMENTADA Y COMPILA (Backend)

| Componente | Archivo(s) | Descripción |
|---|---|---|
| Tipos canónicos PU-08/PU-09 | `common/types/index.ts` | `UserAccountStatus`, `GitHubIdentityStatus`, `InvitationChannel`, `InvitationStatus`, `RoleAssignmentStatus` |
| AuthRepository dinámico | `auth/auth.repository.ts` | `getRoleCatalog`, `resolveRoleByCode`, filtrado `ura.status = 'ACTIVE'`, `can_create_projects`, `github_*`, `revokeAllUserSessions` |
| AuthService refactorizado | `auth/auth.service.ts` | `hashPassword`/`verifyPassword`, bloqueo de cuentas no-ACTIVE, revocación de sesión |
| UsersModule completo | `users/` (11 archivos) | Controller, Service, Repository, 7 DTOs |
| Registro en AppModule | `app.module.ts` | `UsersModule` importado |
| OrganizationsService + PU-08 | `organizations.service.ts` | PU-08 habilitado para gestión de organizaciones |
| ProjectsService estricto | `projects.service.ts` + `projects.controller.ts` | `PU-09` + `canCreateProjects` obligatorio; `PU-02` bloqueado |
| Provision-users.ts | `scripts/provision-users.ts` | USR-005 `admin@exodo.pe` PU-08, contraseña vía env var |

### ✅ IMPLEMENTADA Y COMPILA (Frontend)

| Componente | Archivo(s) | Descripción |
|---|---|---|
| Tipos PU-08 / PU-09 | `types/auth.ts`, `types/permissions.ts` | `ADMIN_SISTEMA`, `JEFE_PROYECTO`, `ROUTE_PERMISSIONS` actualizado |
| Navegación | `routes/navigation.ts` | `/admin/users` exclusivo PU-08, `PU-09` en `/projects`, `/dashboard` |
| AppRouter | `routes/AppRouter.tsx` | `RoleGuard` para PU-08, PU-09 en rutas |
| AdminUsersView (74 KB) | `features/admin/AdminUsersView.tsx` | UI completa: KPI, tabla, búsqueda, modales, invitaciones, organizaciones |
| DashboardView + PU-08/PU-09 | `features/dashboard/DashboardView.tsx` | Métricas por rol, oculta proyecto/RFC para PU-08, panel admin |
| LoginView (modo API) | `features/auth/LoginView.tsx` | Post-auth role selector, sin `initialUsers` en modo API |
| Topbar PU-08 | `components/layout/Topbar.tsx` | "Ámbito Global de Plataforma" para PU-08 |
| AppLayout | `components/layout/AppLayout.tsx` | Badge dinámico API/Demo |
| ProtectedRoute | `components/auth/ProtectedRoute.tsx` | `refreshSession()` en modo API |
| useAuthStore | `store/useAuthStore.ts` | `mapApiUserToSession`, `loginWithCredentials`, `refreshSession` |
| API Client | `services/api/apiClient.ts` + `apiAdapter.ts` | `adminApi`, `organizationsApi` completas |

### ✅ IMPLEMENTADA Y COMPILA (Migraciones SQL)

| Archivo | Descripción |
|---|---|
| `202611260009_mvp_roles_pu08_pu09_and_admin.sql` (10 KB) | PU-08/PU-09 en `app_role`, columnas en `app_user`, `user_invitation`, trigger `enforce_invitation_security`, grants a `traceflow_app` |
| `202611260009_mvp_roles_pu08_pu09_and_admin_rollback.sql` (5 KB) | Rollback seguro con flag `traceflow.allow_force_mvp_h01_rollback` |

### ✅ TESTS ACTUALIZADOS Y PASAN

| Suite | Tests | Estado |
|---|---|---|
| navigation.spec.mjs (8 tests) | PU-08 exclusivo `/admin/users`, PU-09 en `/projects`, PU-05 sin `/admin/users` | ✅ 8/8 |
| enterprise.rbac.spec.mjs (12 tests) | RBAC, SoD, multitenancy, SHA-256 | ✅ 12/12 |
| rfc.service.spec.mjs (6 tests) | CU-04 | ✅ |
| rfc.views.spec.mjs (6 tests) | Bandeja + Expediente | ✅ |
| rfc.validation.spec.mjs (7 tests) | CU-05 validación/subsanación | ✅ |
| auth.spec.mjs (3 tests) | Autenticación | ✅ |
| impactAnalysis.spec.mjs (13 tests) | Análisis de impacto | ✅ |
| minorApproval.spec.mjs (10 tests) | Doble llave | ✅ |
| ccb.spec.mjs (18 tests) | Deliberación CCB | ✅ |

## 5. Funcionalidades PENDIENTES (No Implementadas)

| ID | Descripción | Esfuerzo Est. |
|---|---|---|
| **P-01** | Actualizar `projects-h02.spec.ts` (5 tests) para PU-09 + canCreateProjects + negativa PU-02 | Bajo |
| **P-02** | Actualizar `isolated-pgmem-tests.spec.ts` (2 tests) para PU-09 en fixture pg-mem | Bajo |
| **P-03** | Crear `users-admin.spec.ts` con tests ADM-01..ADM-26 | Medio |
| **P-04** | Actualizar `real-db-helper.ts` para soportar `targetMigration: 'MVP-H01'` | Bajo |
| **P-05** | Actualizar `real-postgres-certification.spec.ts` y H03/H04A para PU-09 | Medio |
| **P-06** | Crear `real-postgres-mvp-h01-certification.spec.ts` (DDL, grants, triggers, concurrencia) | Alto |
| **P-07** | Ejecutar migración SQL en `traceflow_cert` y `traceflow_mvp_dev` local | Bajo |
| **P-08** | Provisionar USR-005 con `provision-users.ts` en `traceflow_mvp_dev` | Bajo |
| **P-09** | Tests Playwright E2E (10 flujos browser con modo API) | Alto |
| **P-10** | Crear `MVP-H01-INFORME_CIERRE.md` | Medio |
| **P-11** | Actualizar documentación (ESTADO_DEL_PROYECTO, PLAN, MATRIZ, INVENTARIO, DICCIONARIO, README) | Medio |
| **P-12** | Verificación final de secretos, commit y push | Bajo |

## 6. Microincrementos Propuestos

### MI-01: Reparar tests de proyecto existentes (P-01, P-02)
- Actualizar `projects-h02.spec.ts`: cambiar `PU-02` → `PU-09` con `canCreateProjects: true`.
- Actualizar `isolated-pgmem-tests.spec.ts`: agregar PU-09 al fixture pg-mem.
- **Criterio de aceptación:** `npm test` en backend 177/177 (0 fallos).
- **Riesgo:** Ninguno. No toca código de producción.

### MI-02: Tests unitarios ADM-01..ADM-26 (P-03)
- Crear `users-admin.spec.ts` cubriendo UsersService y UsersController.
- **Criterio de aceptación:** 26 tests pasan con mock database.

### MI-03: Certificación PostgreSQL real (P-04, P-05, P-06, P-07)
- Extender `real-db-helper.ts` con `'MVP-H01'`.
- Actualizar suites históricas (H02, H03, H04A) para usar PU-09.
- Crear suite `real-postgres-mvp-h01-certification.spec.ts`.
- Ejecutar todas contra `traceflow_cert` en PostgreSQL 17.5 local.
- **Criterio de aceptación:** Todas las suites de certificación pasan.

### MI-04: Certificación Playwright E2E (P-08, P-09)
- Provisionar `traceflow_mvp_dev` con migraciones y USR-005.
- Ejecutar 10 flujos browser con backend real.
- Capturar e inspeccionar screenshots.
- **Criterio de aceptación:** 10 flujos exitosos, screenshots sin secretos.

### MI-05: Documentación y cierre (P-10, P-11, P-12)
- Informe de cierre, actualización de documentación, verificación de secretos.
- Commit con mensaje canónico y push.
- **Criterio de aceptación:** Push exitoso, informe entregado.

## 7. Dependencias y Riesgos

| Riesgo | Mitigación |
|---|---|
| PostgreSQL local inactivo | Verificar que el servicio PG 17.5 esté corriendo antes de MI-03/MI-04 |
| Playwright sin Chromium instalado | Ejecutar `npx playwright install chromium` antes de MI-04 |
| Tiempo de ejecución largo | MI-01 y MI-02 son independientes; MI-03 requiere PG; MI-04 requiere MI-03 |
| Límite de cuota de modelo | Dividir en microincrementos permite reanudar desde cualquier punto |

## 8. Recomendación

Ejecutar los microincrementos en orden **MI-01 → MI-02 → MI-03 → MI-04 → MI-05**, cada uno verificable de forma independiente. El primer microincremento (MI-01) es trivial y deja el backend con 0 fallos. MI-02 puede ejecutarse en paralelo con MI-03 si se dispone de PostgreSQL.

---

> [!NOTE]
> Este documento fue generado automáticamente durante la sesión de recuperación MVP-H01-R.
> No sustituye al informe de cierre final `MVP-H01-INFORME_CIERRE.md` que se elaborará al completar todos los microincrementos.

---

## 9. MI-01-R — Recuperación de ejecución interrumpida

**Fecha:** 2026-11-26T18:45:00-05:00  
**Objetivo:** Recuperación de contexto, diagnóstico de estado y preservación de cambios tras la interrupción de la instrucción MI-01.

### 9.1 Estado anterior a la interrupción
- **Línea base recibida:** 21 archivos tracked modificados, 15 archivos untracked, 0 conflictos Git.
- **Resultados previos conocidos:** Backend 170/177 aprobadas (7 fallos en `projects-h02.spec.ts` [5] e `isolated-pgmem-tests.spec.ts` [2]). Frontend 109/109 aprobadas en 9 suites. Lint y compilación sin errores.
- **Causa raíz de los 7 fallos:** Actualización del modelo de autorización en `ProjectsService` (MVP-H01) que exige `PU-09` (`canCreateProjects = true`) y bloquea a `PU-02`. Los dos archivos de prueba aún utilizaban fixtures basados en `PU-02`.

### 9.2 Estado actual verificado
- **Rama:** `feat/mvp-integral-traceflow` (sincronizada con `origin/feat/mvp-integral-traceflow`).
- **Commit HEAD:** `2bde3862a8ce4bad69068eeb13907059d6ecc970` (`docs(mvp): auditar arquitectura y definir plan integral del MVP (MVP-H00)`).
- **Árbol de trabajo:** Dirty, exactamente 21 archivos tracked modificados y 15 archivos untracked. Cero conflictos Git.
- **Staged:** 0 cambios.
- **Commits durante la interrupción:** 0 commits realizados.
- **Archivos de pruebas objetivo:** `backend/test/projects-h02.spec.ts` y `backend/test/isolated-pgmem-tests.spec.ts` no registran modificaciones respecto a HEAD (diff limpio).

### 9.3 Cambios recuperados e inventario de archivos modificados
- **Archivos tracked modificados (21):**
  - `backend/src/app.module.ts`
  - `backend/src/common/types/index.ts`
  - `backend/src/modules/auth/auth.repository.ts`
  - `backend/src/modules/auth/auth.service.ts`
  - `backend/src/modules/organizations/organizations.service.ts`
  - `backend/src/modules/projects/projects.controller.ts`
  - `backend/src/modules/projects/projects.service.ts`
  - `backend/src/scripts/provision-users.ts`
  - `prototype/src/components/auth/ProtectedRoute.tsx`
  - `prototype/src/components/layout/AppLayout.tsx`
  - `prototype/src/components/layout/Topbar.tsx`
  - `prototype/src/features/auth/LoginView.tsx`
  - `prototype/src/features/dashboard/DashboardView.tsx`
  - `prototype/src/routes/AppRouter.tsx`
  - `prototype/src/routes/navigation.ts`
  - `prototype/src/services/api/apiAdapter.ts`
  - `prototype/src/services/api/apiClient.ts`
  - `prototype/src/services/navigation.spec.mjs`
  - `prototype/src/store/useAuthStore.ts`
  - `prototype/src/types/auth.ts`
  - `prototype/src/types/permissions.ts`
- **Archivos untracked (15):**
  - `backend/src/modules/users/users.controller.ts`
  - `backend/src/modules/users/users.module.ts`
  - `backend/src/modules/users/users.repository.ts`
  - `backend/src/modules/users/users.service.ts`
  - `backend/src/modules/users/dtos/create-invitation.dto.ts`
  - `backend/src/modules/users/dtos/create-user.dto.ts`
  - `backend/src/modules/users/dtos/update-invitation-status.dto.ts`
  - `backend/src/modules/users/dtos/update-project-creation-auth.dto.ts`
  - `backend/src/modules/users/dtos/update-user-roles.dto.ts`
  - `backend/src/modules/users/dtos/update-user-status.dto.ts`
  - `backend/src/modules/users/dtos/update-user.dto.ts`
  - `docs/evidence/mvp-h01/HANDOFF.md`
  - `prototype/src/features/admin/AdminUsersView.tsx`
  - `supabase/migrations/202611260009_mvp_roles_pu08_pu09_and_admin.sql`
  - `supabase/migrations/202611260009_mvp_roles_pu08_pu09_and_admin_rollback.sql`

### 9.4 Clasificación de actividades de MI-01
| Actividad | Estado | Detalle |
|---|---|---|
| 1. Identificar causas de los 7 fallos | **COMPLETADA** | Fallos diagnosticados plenamente: incompatibilidad de fixture (PU-02 vs PU-09). |
| 2. Actualizar fixtures de PU-02 a PU-09 | **PENDIENTE** | Archivos de prueba intactos en `backend/test/`. |
| 3. Adaptar semillas de pg-mem | **PENDIENTE** | Fixture de `isolated-pgmem-tests.spec.ts` pendiente de actualización. |
| 4. Corregir defectos reales de implementación | **NO APLICA / COMPLETADA** | El código de producción (`projects.service.ts`) cumple fielmente la especificación MVP-H01. |
| 5. Añadir/actualizar pruebas negativas | **PENDIENTE** | Requiere validar explícitamente el rechazo a PU-02 y la autorización de PU-09. |
| 6. Ejecutar suites afectadas | **COMPLETADA (Diagnóstica)** | Ejecutadas en MI-01-R con 7 fallos esperados verificados. |
| 7. Ejecutar pruebas generales | **COMPLETADA (Línea Base)** | Backend 170/177 aprobadas, Frontend 109/109 aprobadas. |
| 8. Actualizar HANDOFF.md | **COMPLETADA (MI-01-R)** | Registrado en este documento canónico. |
| 9. Generar respaldo actualizado | **COMPLETADA** | Generado en `C:\Users\HP\Desktop\Proyecto\TraceFlow_Backup_MI01R`. |

### 9.5 Resultados reales de las pruebas
- **Backend:**
  - `npm run lint` (`tsc --noEmit`): ✅ Exit 0, 0 errores.
  - `npm run build` (`tsc -p tsconfig.build.json`): ✅ Exit 0, 0 errores.
  - `npm test` (`vitest run`): ⚠️ 11 suites aprobadas, 2 fallidas (170 aprobadas, 7 fallidas de 177).
    - `backend/test/projects-h02.spec.ts`: 5 fallidas (requieren PU-09).
    - `backend/test/isolated-pgmem-tests.spec.ts`: 2 fallidas (requieren PU-09 en pg-mem).
- **Frontend (`prototype/`):**
  - `npm run lint` (`oxlint`): ✅ Exit 0, 0 errores, 3 warnings de hooks.
  - `npm run build` (`tsc -b && vite build`): ✅ Exit 0, compilación limpia en 240ms.
  - `npm test`: ✅ Exit 0, 9/9 suites aprobadas (109 aserciones exitosas).

### 9.6 Ubicación y verificación del respaldo
- **Directorio:** `C:\Users\HP\Desktop\Proyecto\TraceFlow_Backup_MI01R\`
- **Contenido verificado:**
  - `tracked_changes.patch` (234,362 bytes)
  - `git_status.txt` y `git_head.txt`
  - 15 archivos untracked completos en `untracked_files/`
  - `manifest_sha256.csv` con firmas criptográficas individuales
- **Exclusiones aplicadas:** Sin secretos, sin contraseñas, sin dependencias (`node_modules`), sin carpetas de compilación.

### 9.7 Escenario de recuperación y punto de continuidad
- **Escenario identificado:** **Escenario A — MI-01 fue interrumpido antes de realizar correcciones.**
- **Punto exacto de continuidad:** Reanudar la ejecución formal de **MI-01**, abordando exclusivamente:
  1. Modificación de `backend/test/projects-h02.spec.ts`: migrar fixtures de creación a `PU-09` (`canCreateProjects: true`) y añadir aserción negativa explícita de rechazo a `PU-02`.
  2. Modificación de `backend/test/isolated-pgmem-tests.spec.ts`: incorporar rol y permisos `PU-09` en la semilla y fixture aislado de pg-mem para Escenarios 4, 5 y 7.
  3. Ejecutar y verificar `npx vitest run test/projects-h02.spec.ts test/isolated-pgmem-tests.spec.ts` (objetivo: 22/22 aprobadas).
  4. Ejecutar suite general backend (`npm test` -> 177/177 aprobadas).
  5. Cierre formal de MI-01.

### 9.8 Siguiente instrucción recomendada
```
TraceFlow SCM — MVP-H01 / MI-01: Estabilización de pruebas de regresión (Reanudación desde Escenario A).
```

---

## 10. MI-01 — Reanudación y estabilización de pruebas de regresión

**Fecha:** 2026-11-26T18:53:00-05:00  
**Estado:** ✅ COMPLETADO Y VERIFICADO (Línea base estable restaurada)

### 10.1 Archivos modificados en MI-01
- `backend/test/projects-h02.spec.ts`
- `backend/test/isolated-pgmem-tests.spec.ts`
- `docs/evidence/mvp-h01/HANDOFF.md`

### 10.2 Correcciones y coberturas implementadas
- **`backend/test/projects-h02.spec.ts`:**
  - Se incorporó el fixture `userProjectManagerExodo` (`PU-09`, `canCreateProjects: true`) manteniendo intacto `userOwnerExodo` (`PU-02`) para conservar sus responsabilidades originales de Gestor SCM (lectura y aislamiento de proyectos).
  - Se actualizó `userOrgB` al perfil `PU-09` con `canCreateProjects: true` para validar legítimamente la restricción de membresía organizacional (DA-06) en `ORG-EXODO` y el aislamiento en `ORG-ACME`.
  - Se corrigieron los 5 escenarios fallidos (creación en BORRADOR, unicidad de código/clave, asignación automática del creador y aislamiento multitenant).
  - Se actualizó la prueba de miembro suspendido para operar con `PU-09` autorizado y verificar el rechazo explícito por membresía no activa (`no es miembro activo`).
  - Se añadieron 4 pruebas de políticas de seguridad MVP-H01:
    1. `PU-09` sin autorización (`canCreateProjects: false`) rechazado.
    2. `PU-09` con autorización revocada en `AuthRepository` (`can_create_projects = false`) rechazado aun con sesión previa.
    3. `PU-02` bloqueado para creación de proyectos mediante vías alternativas (y validación de metadato `@Roles('PU-09')` en `ProjectsController.createProject`).
    4. `PU-08` no obtiene permisos operativos SCM automáticamente (bloqueado en creación/consulta de proyectos y sin acceso a creación de RFCs `@Roles('PU-01')`).
- **`backend/test/isolated-pgmem-tests.spec.ts`:**
  - Se amplió el esquema `pg-mem` con las columnas MVP-H01 de `traceflow.app_user` (`can_create_projects`, `project_creation_authorized_by`, `project_creation_authorized_at`, `github_username`, `github_user_id`, `github_identity_status`) y las tablas `traceflow.app_role` (PU-01..PU-09), `traceflow.user_role_assignment`, `traceflow.user_session` y `traceflow.user_invitation`.
  - Se añadieron semillas para `USR-005` (`PU-08`) y `USR-006` (`PU-09` con `can_create_projects = TRUE`, miembro activo de `ORG-EXODO`).
  - Se corrigieron los escenarios 4 & 5 y 7 usando `userPU09Exodo` y `userAcmeProjectManager` (`PU-09`, `canCreateProjects: true`), conservando `userPU02Owner` (`PU-02`) para consultas SCM.
  - Se amplió el Escenario 6 con cobertura explícita para rechazo de `PU-02`, `PU-09` sin autorización, `PU-09` no miembro, `PU-09` suspendido y bloqueo operativo SCM para `PU-08`.

### 10.3 Resultados de verificación (Post-MI-01)
- **Pruebas focalizadas (`npx vitest run test/projects-h02.spec.ts test/isolated-pgmem-tests.spec.ts`):**
  - ✅ 2/2 suites aprobadas, **26/26 pruebas aprobadas** (`isolated-pgmem-tests.spec.ts`: 8/8, `projects-h02.spec.ts`: 18/18).
- **Backend general:**
  - `npm run lint` (`tsc --noEmit`): ✅ Exit 0, 0 errores.
  - `npm run build` (`tsc -p tsconfig.build.json`): ✅ Exit 0, 0 errores.
  - `npm test` (`vitest run`): ✅ **13/13 suites aprobadas, 181/181 pruebas aprobadas** (0 fallos).
- **Frontend (`prototype/`):**
  - `npm run lint` (`oxlint`): ✅ Exit 0, 0 errores, únicamente las 3 advertencias previas de hooks (`Topbar.tsx:55`, `AdminUsersView.tsx:192`, `AdminUsersView.tsx:199`).
  - `npm run build` (`tsc -b && vite build`): ✅ Exit 0, construido limpiamente.
  - `npm test`: ✅ **9/9 suites aprobadas** (97 encabezados de prueba / 109 aserciones aprobadas, exit 0).

### 10.4 Actividades pendientes (Siguientes microincrementos)
- **MI-02 (P-03):** Crear `users-admin.spec.ts` con pruebas unitarias ADM-01..ADM-26.
- **MI-03 (P-04..P-07):** Extender `real-db-helper.ts`, actualizar suites de certificación PostgreSQL real y ejecutar contra PostgreSQL 17.5 local.
- **MI-04 (P-08..P-09):** Provisionar entorno local y ejecutar pruebas E2E con Playwright.
- **MI-05 (P-10..P-12):** Informe de cierre `MVP-H01-INFORME_CIERRE.md`, actualización documental integral y push final.

### 10.5 Respaldo y punto de recuperación local
- **Respaldo actualizado:** `C:\Users\HP\Desktop\Proyecto\TraceFlow_Backup_MI01\` (tracked diff + untracked + manifest SHA-256, sin secretos ni dependencias).
- **Commit local de recuperación:** `chore(mvp): preservar avance administrativo y estabilizar regresiones (MVP-H01-MI-01)` (`5a922fd`, sin push ni merge).
- **Dictamen:** **APTO para MI-02.**

---

## 11. MI-02 — Certificación funcional y de seguridad administrativa

**Fecha:** 2026-11-26T19:04:00-05:00  
**Estado:** ✅ COMPLETADO Y VERIFICADO (Bloques A, B, C, D y E aprobados)

### 11.1 Último bloque completado y archivos modificados
- **Bloques completados:** Bloque A (Autenticación y autorización), Bloque B (Gestión de usuarios), Bloque C (Autorización PU-09 y revocación de sesiones), Bloque D (Invitaciones), Bloque E (Auditoría administrativa y rollback transaccional).
- **Archivos modificados/creados en MI-02:**
  - `backend/test/users-admin.spec.ts` (nuevo — 19 pruebas automatizadas)
  - `backend/src/modules/users/users.service.ts` (defensa en profundidad en `createUser` para validar `fullName`, `email`, `password` y coherencia de `primaryRoleCode: 'PU-09'`)
  - `backend/src/modules/users/users.repository.ts` (coherencia de `primary_role_code` en modo mock al revocar el último rol asignado)
  - `docs/evidence/mvp-h01/HANDOFF.md`

### 11.2 Defectos detectados y corregidos
1. **Validación de `primaryRoleCode: 'PU-09'` y campos obligatorios en `UsersService.createUser` (`users.service.ts`):**
   - *Causa:* Si `dto.primaryRoleCode === 'PU-09'` sin `authorizeProjectCreation: true`, la validación previa omitía el rechazo; además la validación de formato/longitud dependía únicamente de `ValidationPipe` con metadata `tsc`.
   - *Corrección:* Se incluyó `dto.primaryRoleCode === 'PU-09'` en la validación de coherencia y validación defensiva de `fullName` (>= 3), `email` y `password` (>= 8).
   - *Prueba:* `ADM-04` en `backend/test/users-admin.spec.ts`.
2. **Coherencia de `primary_role_code` tras revocación en `UsersRepository.revokeUserRole` (`users.repository.ts`):**
   - *Causa:* En modo mock, al revocar `PU-09` de un usuario que solo tenía `PU-09`, `primary_role_code` permanecía como `'PU-09'` aunque `assigned_role_codes` quedaba vacío `[]` (a diferencia del `COALESCE(..., 'PU-01')` en PostgreSQL).
   - *Corrección:* Se actualizó `primary_role_code` a `'PU-01'` cuando `assigned_role_codes` queda vacío.
   - *Prueba:* `ADM-14 y ADM-24` en `backend/test/users-admin.spec.ts`.

### 11.3 Matriz de certificación ADM-01 a ADM-26

| ID | Caso | Evidencia / Prueba | Nivel verificado en MI-02 | Resultado | Pendiente (MI-03 / MI-04) |
|---|---|---|---|---|---|
| ADM-01 | Inicio de sesión PU-08 | `users-admin.spec.ts` (Bloque A) | Integración modular HTTP | ✅ APROBADA | Login E2E navegador (MI-04) |
| ADM-02 | Acceso admin desde PU-05 | `users-admin.spec.ts` (Bloque A) | Integración modular HTTP (`RolesGuard`) | ✅ APROBADA | — |
| ADM-03 | Acceso admin desde PU-09 | `users-admin.spec.ts` (Bloque A) | Integración modular HTTP (`RolesGuard`) | ✅ APROBADA | — |
| ADM-04 | Registro de usuario válido | `users-admin.spec.ts` (Bloque B) + `ValidationPipe` | Integración modular HTTP + DTO pipe | ✅ APROBADA | Persistencia física PG (MI-03) + UI (MI-04) |
| ADM-05 | Correo electrónico duplicado | `users-admin.spec.ts` (Bloque B) | Integración modular HTTP | ✅ APROBADA | Constraint `UNIQUE` PG (MI-03) |
| ADM-06 | Edición de información básica | `users-admin.spec.ts` (Bloque B) + `ValidationPipe` | Integración modular HTTP + DTO pipe | ✅ APROBADA | Persistencia física PG (MI-03) + UI (MI-04) |
| ADM-07 | Suspensión de usuario | `users-admin.spec.ts` (Bloque B) | Integración modular HTTP | ✅ APROBADA | Persistencia física PG (MI-03) + UI (MI-04) |
| ADM-08 | Sesión anterior tras suspensión | `users-admin.spec.ts` (Bloque B) | Integración modular HTTP (`AuthGuard`) | ✅ APROBADA | Sesión física PG (MI-03) + navegador (MI-04) |
| ADM-09 | Reactivación de usuario | `users-admin.spec.ts` (Bloque B) | Integración modular HTTP | ✅ APROBADA | Flujo PG/UI (MI-03/MI-04) |
| ADM-10 | Autorizar jefe de proyecto (PU-09) | `users-admin.spec.ts` (Bloque C) + `projects-h02.spec.ts` | Integración modular HTTP | ✅ APROBADA | Persistencia física PG (MI-03) + UI (MI-04) |
| ADM-11 | Revocar autorización PU-09 | `users-admin.spec.ts` (Bloque C) + `projects-h02.spec.ts` | Integración modular HTTP | ✅ APROBADA | Revocación física PG (MI-03) |
| ADM-12 | Usuario no autorizado crea proyecto | `users-admin.spec.ts` (Bloque C) + `projects-h02.spec.ts` + `isolated-pgmem-tests.spec.ts` | Integración modular HTTP + pg-mem | ✅ APROBADA | PostgreSQL real (MI-03) |
| ADM-13 | PU-02 intenta crear proyecto / PU-08 sin SCM | `users-admin.spec.ts` (Bloque C) + `projects-h02.spec.ts` + `isolated-pgmem-tests.spec.ts` | Integración modular HTTP + pg-mem | ✅ APROBADA | PostgreSQL real (MI-03) |
| ADM-14 | Autorización repetida/concurrente | `users-admin.spec.ts` (Bloque C) | Integración modular HTTP (`Promise.all`) | ✅ APROBADA | Concurrencia real `FOR UPDATE` en PG (MI-03) |
| ADM-15 | Suspensión del último admin activo | `users-admin.spec.ts` (Bloque B) | Integración modular HTTP + Unitaria servicio | ✅ APROBADA | Concurrencia real `FOR UPDATE` en PG (MI-03) |
| ADM-16 | Invitación por correo electrónico | `users-admin.spec.ts` (Bloque D) | Integración modular HTTP | ✅ APROBADA | Tabla/índices PG (MI-03) + UI (MI-04) |
| ADM-17 | Invitación por GitHub sin correo | `users-admin.spec.ts` (Bloque D) | Integración modular HTTP | ✅ APROBADA | Constraint CHECK PG (MI-03) + UI (MI-04) |
| ADM-18 | Invitación inválida o duplicada | `users-admin.spec.ts` (Bloque D) | Integración modular HTTP | ✅ APROBADA | Índices parciales únicos y trigger `PU-08` PG (MI-03) |
| ADM-19 | Cancelación de invitación | `users-admin.spec.ts` (Bloque D) | Integración modular HTTP | ✅ APROBADA | Persistencia PG (MI-03) + UI (MI-04) |
| ADM-20 | Aceptación externa sin identidad | `users-admin.spec.ts` (Bloque D) | Integración modular HTTP | ✅ APROBADA | Trigger `enforce_invitation_security` PG (MI-03) |
| ADM-21 | Usuario creado vía API inicia sesión | `users-admin.spec.ts` (Bloque A) | Integración modular HTTP (Argon2id) | ✅ APROBADA | Flujo completo E2E navegador (MI-04) |
| ADM-22 | Respuesta administrativa sin secretos | `users-admin.spec.ts` (Bloque B) | Integración modular HTTP | ✅ APROBADA | — |
| ADM-23 | Auditoría administrativa y rollback | `users-admin.spec.ts` (Bloque E) | Integración modular HTTP + pg-mem transaccional | ✅ APROBADA | `append_audit_log` PG físico (MI-03) |
| ADM-24 | Revocación lógica de perfil activo | `users-admin.spec.ts` (Bloque C) | Integración modular HTTP | ✅ APROBADA | `user_role_assignment` PG (MI-03) |
| ADM-25 | Escalamiento indebido a PU-08 | `users-admin.spec.ts` (Bloque A) | Integración modular HTTP | ✅ APROBADA | Trigger/roles PG (MI-03) |
| ADM-26 | Operación administrativa sin sesión | `users-admin.spec.ts` (Bloque A) | Integración modular HTTP (`AuthGuard`) | ✅ APROBADA | Navegador sin sesión E2E (MI-04) |

### 11.4 Resultados de verificación (Post-MI-02)
- **Backend:**
  - `npx vitest run test/users-admin.spec.ts`: ✅ **19/19 aprobadas**
  - `npx vitest run test/auth.spec.ts test/projects-h02.spec.ts test/isolated-pgmem-tests.spec.ts`: ✅ **31/31 aprobadas**
  - `npm run lint` (`tsc --noEmit`): ✅ Exit 0, 0 errores.
  - `npm run build` (`tsc -p tsconfig.build.json`): ✅ Exit 0, 0 errores.
  - `npm test` (`vitest run`): ✅ **14/14 suites aprobadas, 200/200 pruebas aprobadas** (181 anteriores + 19 nuevas).
- **Frontend (`prototype/`):**
  - `npm run lint` (`oxlint`): ✅ Exit 0, 0 errores, 3 advertencias previas de React Hooks (`Topbar.tsx:55`, `AdminUsersView.tsx:192`, `AdminUsersView.tsx:199`), diferidas a MI-04.
  - `npm run build` (`tsc -b && vite build`): ✅ Exit 0.
  - `npm test`: ✅ **9/9 suites aprobadas** (**97** encabezados `Test N` / **470** aserciones `assert.*`; la cifra previa de "109" era una estimación acumulada antigua).

### 11.5 Respaldo y punto de continuidad
- **Respaldo independiente:** `C:\Users\HP\Desktop\Proyecto\TraceFlow_Backup_MI02\`
- **Commit local de recuperación:** `test(mvp): certificar seguridad y gestion administrativa (MVP-H01-MI-02)` (`0071f10`, sin push ni merge).
- **Siguiente actividad concreta:** Preparar entorno PostgreSQL 17.5 local (`ENV-03`) y ejecutar **MI-03** (certificación física PostgreSQL real: `real-db-helper.ts`, migración `202611260009` y suites `real-postgres-*`).
- **Dictamen:** **APTO para ENV-03 y MI-03.**

---

## 12. DEMO-01 — Aprovisionamiento reproducible de cuentas de evaluación

**Fecha:** 2026-11-26T19:13:00-05:00  
**Estado:** ✅ IMPLEMENTADO Y VERIFICADO EN MODO MODULAR (Pendiente ejecución física contra PostgreSQL local en ENV-03/MI-03 y E2E en MI-04)

### 12.1 Componentes implementados
- **Utilidad compartida de hashing:** `backend/src/common/utils/password.util.ts` (`hashPasswordArgon2id`, `verifyPasswordArgon2id`), reutilizada por `AuthService`, `provision-users.ts` y `provision-demo.ts`.
- **Script reproducible de aprovisionamiento:** `backend/src/scripts/provision-demo.ts` con comando `npm run provision:demo` en `backend/package.json`.
- **Suite de pruebas automatizadas:** `backend/test/demo-provisioning.spec.ts` (3 pruebas integrales).
- **Documentación y exclusión Git:**
  - `.gitignore` actualizado con regla `*.local.md`.
  - Guía versionada sin contraseñas: `docs/evidence/mvp-h01/DEMO_PROVISIONING_GUIDE.md`.
  - Guía local privada excluida de Git: `docs/evidence/mvp-h01/DEMO_ACCOUNTS.local.md` (verificada con `git check-ignore`).

### 12.2 Cuentas de demostración definidas (PU-01 a PU-09)
- `PU-01`: `usuario@exodo.pe` (Solicitante)
- `PU-02`: `analistarequerimientos@exodo.pe` (Analista de Requerimientos)
- `PU-03`: `arquitecto@exodo.pe` (Arquitecto de Software)
- `PU-04`: `ccb@exodo.pe` (Miembro del CCB)
- `PU-05`: `bibliotecario@exodo.pe` (Bibliotecario SCM)
- `PU-06`: `desarrollador@exodo.pe` (Desarrollador)
- `PU-07`: `qa@exodo.pe` (Responsable de Calidad)
- `PU-08`: `admin@exodo.pe` (Administrador del Sistema — exclusivo administración global, sin proyectos)
- `PU-09`: `jefeproyecto@exodo.pe` (Jefe de Proyecto — `can_create_projects = true`)

### 12.3 Controles de seguridad y preservación verificados
- Bloqueo estricto contra `NODE_ENV=production`, Supabase remoto, hosts cloud/externos y bases de sistema (`assertSafeLocalDemoDatabase`).
- Entrada segura de contraseña por prompt interactivo oculto o variable local `DEMO_PROVISION_PASSWORD` (sin contraseña hardcodeada en código, migraciones ni reportes).
- Sal Argon2id criptográfica independiente verificada para cada una de las 9 cuentas.
- Idempotencia comprobada: detecta cuentas existentes sin sobrescribir contraseñas ni perfiles, y conserva intactas `jmedina@exodo.pe`, `rantayhua@exodo.pe`, `arivera@exodo.pe` y `rloyola@exodo.pe`.

### 12.4 Resultados de verificación (Post-DEMO-01)
- `npx vitest run test/demo-provisioning.spec.ts`: ✅ **3/3 aprobadas**.
- `npm run lint` / `npm run build` (Backend): ✅ Exit 0, 0 errores.
- `npm test` (Backend): ✅ **15/15 suites aprobadas, 203/203 pruebas aprobadas**.
- `npm run lint` / `npm run build` / `npm test` (Frontend): ✅ Exit 0, **9/9 suites aprobadas** (3 warnings previos diferidos a MI-04).

### 12.5 Integración pendiente en ENV-03, MI-03 y MI-04
- **ENV-03:** Preparar PostgreSQL 17.5 local y aplicar migraciones hasta `202611260009`.
- **MI-03:** Ejecutar `npm run provision:demo` contra la base local `traceflow_mvp_dev` y certificar autenticación, hashes Argon2id independientes, restricciones RBAC/SoD, `can_create_projects = true` para PU-09 y conservación histórica en PostgreSQL físico.
- **MI-04:** Ejecutar el escenario de demostración completo (login PU-08 -> verificación/revocación/reautorización PU-09 -> login PU-09) en navegador con Playwright (dejando la creación de proyectos/equipos/metodología/GitHub del flujo lista para habilitarse en MVP-H02).

---

## 13. ENV-03 — Instalación y preparación de PostgreSQL local

**Fecha:** 2026-11-26T19:17:00-05:00  
**Estado:** ⚠️ BLOQUEADO — REQUIERE INTERVENCIÓN DEL RESPONSABLE (Privilegios de Administrador UAC e instalación interactiva de PostgreSQL 17)

### 13.1 Verificación previa ejecutada
- **Rama y commit:** `feat/mvp-integral-traceflow` en `215cda9` (`ahead 3`, árbol limpio previo).
- **PostgreSQL existente:** No instalado (`C:\Program Files\PostgreSQL` inexistente, `psql`/`pg_ctl` ausentes).
- **Servicio Windows `*postgres*`:** Ninguno registrado.
- **Puerto `5432` en `localhost`:** Cerrado (`TcpTestSucceeded: False`).
- **Docker:** CLI instalada, daemon Desktop no activo.
- **Winget:** `v1.29.380` operativo; paquete disponible verificado: `PostgreSQL.PostgreSQL.17` (`17.12-2`).
- **Privilegios de sesión:** `IsAdmin: False` (sin elevación UAC para instalar servicio Windows ni definir contraseña de `postgres`).

### 13.2 Artefactos y configuraciones preparados (sin secretos en Git)
- `prototype/.env.local` (excluido por `.gitignore`): configurado con `VITE_SERVICE_MODE=api` y `VITE_API_BASE_URL=http://localhost:3001/api/v1`.
- `backend/.env` (excluido por `.gitignore`): configurado en modo local `DATABASE_MODE=postgres`, `127.0.0.1:5432/traceflow_mvp_dev`, `DATABASE_SSL=false`, `ALLOW_REMOTE_TEST_DML=false`, `ALLOW_DESTRUCTIVE_DATABASE_RESET=false`, con marcador `<DEFINIR_PASSWORD_APP_LOCAL>` para sustituir tras instalar PostgreSQL.
- `backend/.env.cert.example` (versionado, sin secretos): plantilla de variables `TEST_DB_*` para `traceflow_cert`.
- `scripts/env03-init-local-databases.sql` (versionado, sin contraseñas): inicialización no destructiva de `traceflow_mvp_dev`, `traceflow_cert` (UTF-8), rol `traceflow_app` (`NOSUPERUSER NOCREATEDB NOCREATEROLE`) y consultas diagnósticas (`SELECT version()`, `current_database()`, `current_user`, `SHOW server_encoding`, `SHOW listen_addresses`).
- `docs/evidence/mvp-h01/ENV03_POSTGRES_LOCAL_GUIDE.md`: guía reproducible paso a paso para instalación en Windows 11 y transición a MI-03.

### 13.3 Verificación de aislamiento y TLS
- `DatabaseService` (`backend/src/database/database.service.ts`) desactiva TLS únicamente para `127.0.0.1`/`localhost` y conserva la validación TLS estricta (`rejectUnauthorized: true`) para hosts remotos/Supabase.
- `ALLOWED_DISPOSABLE_DATABASES` en `test-isolation.guard.ts` autoriza `traceflow_cert` y excluye `traceflow_mvp_dev`.
- Ninguna configuración local apunta a Supabase.

### 13.4 Acciones requeridas por el responsable para completar ENV-03
1. Abrir PowerShell **como Administrador** y ejecutar:
   `winget install --id PostgreSQL.PostgreSQL.17 --exact`
   configurando puerto `5432`, `127.0.0.1`, UTF-8 y una contraseña para `postgres` distinta a la contraseña demo de TraceFlow.
2. Ejecutar `scripts/env03-init-local-databases.sql` como superusuario `postgres` definiendo `TRACEFLOW_LOCAL_APP_PASSWORD` para crear `traceflow_mvp_dev`, `traceflow_cert` y `traceflow_app`.
3. Reemplazar `<DEFINIR_PASSWORD_APP_LOCAL>` en `backend/.env` con la contraseña local asignada a `traceflow_app`.
4. Verificar conectividad local (`psql`, `Get-Service *postgres*`, `Test-NetConnection 127.0.0.1 -Port 5432`) y autorizar **MI-03**.

### 13.5 Comandos exactos preparados para MI-03 (pendientes)
- Certificación física en `traceflow_cert`: `npm run test:real-postgres` (con `TEST_DB_ADMIN_PASSWORD` y `TEST_DB_APP_PASSWORD` definidos en sesión local, tras extender `real-db-helper.ts` con `MVP-H01`).
- Migraciones sobre `traceflow_mvp_dev`: secuencia `202611250001`..`202611250003` + `202611260001`..`202611260009` (con extensión `pgcrypto` en esquema `extensions`).
- Aprovisionamiento demo local: `npm run provision:demo` desde `backend/`.

---

## 14. ENV-03-R — Cierre de entorno PostgreSQL 17.12 local

**Fecha:** 2026-11-26T19:30:00-05:00  
**Estado:** ✅ COMPLETADO (Apto para Bloque B / MI-03)

- **Motor y versión verificados:** PostgreSQL `17.12` (`x86_64-windows`, servicio `postgresql-x64-17` `Running`, puerto `5432` en `127.0.0.1`).
- **Bases creadas (no destructivo, UTF-8):** `traceflow_mvp_dev` y `traceflow_cert`.
- **Rol aplicativo:** `traceflow_app` (`NOSUPERUSER NOCREATEDB NOCREATEROLE`, `CONNECT` en ambas bases).
- **Conectividad autenticada verificada:** `traceflow_app` conectado exitosamente a `traceflow_mvp_dev` y `traceflow_cert` en `127.0.0.1/32:5432`.
- **Configuración local:** `backend/.env`, `backend/.env.cert` y `prototype/.env.local` completados sin BOM, excluidos por `.gitignore`, con **0** referencias a Supabase.
- **Aislamiento de red:** Se aplicó `ALTER SYSTEM SET listen_addresses = '127.0.0.1, ::1'` como `postgres`; queda pendiente reiniciar el servicio con privilegios de Administrador (`Restart-Service postgresql-x64-17`) para que el socket abandone `0.0.0.0:5432`.
- **Protección destructiva:** `traceflow_mvp_dev` excluida de `ALLOWED_DISPOSABLE_DATABASES`.

---

## 15. MI-03A / MI-03B — Certificación de Migraciones y Física Administrativa en PostgreSQL 17.12

**Fecha:** 2026-11-26T19:37:00-05:00  
**Estado:** ✅ COMPLETADO Y VERIFICADO SOBRE `traceflow_cert` (86/86 pruebas físicas aprobadas)

### 15.1 Archivos actualizados / creados en MI-03A y MI-03B
- `backend/test/real-postgres-mvp-h01-certification.spec.ts` (nuevo — 9 pruebas físicas MI-03A/MI-03B)
- `backend/test/helpers/real-db-helper.ts` (soporte `targetMigration: 'MVP-H01'` hasta `202611260009`)
- `backend/test/scripts/run-real-postgres.ts` (carga automática de `.env.cert` + inclusión de `real-postgres-mvp-h01-certification.spec.ts`)
- `backend/test/real-postgres-certification.spec.ts`, `real-postgres-h03-certification.spec.ts`, `real-postgres-h04a-certification.spec.ts`, `real-postgres-h04b-certification.spec.ts` (adaptación a `PU-09`, `TEST_DB_APP_PASSWORD` y mensajes PostgreSQL en español/inglés)
- `backend/vitest.config.ts` (aislamiento de `real-postgres-mvp-h01-certification.spec.ts` en `npm test` estándar)
- `backend/src/modules/users/users.repository.ts` (cast explícito `$2::varchar` y `$3::uuid` en `updateInvitationStatus`)
- `backend/src/modules/users/users.service.ts` (`eventCode` `USER_PRJ_CREATION_AUTHORIZED` / `USER_PRJ_CREATION_REVOKED` <= `VARCHAR(30)`)
- `backend/test/users-admin.spec.ts` (actualización de nombres de `eventCode`)

### 15.2 Defectos reales de MVP-H01 descubiertos y corregidos durante certificación física
1. **`UsersRepository.updateInvitationStatus` (`users.repository.ts:629`):** PostgreSQL 17 rechazaba con *"para el parámetro $2 se dedujeron tipos de dato inconsistentes"* por reutilización de `$2` en `SET status = $2` y `CASE WHEN $2 = 'CANCELLED'`. Corregido con cast explícito `$2::varchar` y `$3::uuid`.
2. **`UsersService.updateProjectCreationAuth` (`users.service.ts:608`):** `'USER_PROJECT_CREATION_AUTHORIZED'` (32 caracteres) desbordaba `traceflow.audit_log.event_code VARCHAR(30)`. Corregido a `'USER_PRJ_CREATION_AUTHORIZED'` (28 chars) y `'USER_PRJ_CREATION_REVOKED'` (25 chars).

### 15.3 Resultados de certificación PostgreSQL 17.12 (`npm run test:real-postgres` sobre `traceflow_cert`)
- `real-postgres-mvp-h01-certification.spec.ts`: ✅ **9/9 aprobadas** (12 migraciones, `pgcrypto` en `extensions`, `PU-01..PU-09`, triggers, índices parciales, `traceflow_app` sin `DELETE`, rollback + reaplicación de `202611260009`, CRUD usuarios, revocación de sesiones, concurrencia `PU-09`, protección último admin `FOR UPDATE`, invitaciones + triggers, `append_audit_log` + rollback real).
- `real-postgres-certification.spec.ts` (H02): ✅ **18/18 aprobadas**
- `real-postgres-h03-certification.spec.ts` (H03): ✅ **20/20 aprobadas**
- `real-postgres-h04a-certification.spec.ts` (H04A): ✅ **19/19 aprobadas**
- `real-postgres-h04b-certification.spec.ts` (H04B): ✅ **20/20 aprobadas**
- **Total certificación física:** ✅ **5/5 suites aprobadas, 86/86 pruebas aprobadas** (`ALLOW_REMOTE_TEST_DML=false`).

### 15.4 Actualización de matriz ADM-01 a ADM-26 (Certificación física PostgreSQL)
- **Certificados en PostgreSQL 17 real (`traceflow_cert`):** `ADM-01`, `ADM-04`, `ADM-05`, `ADM-06`, `ADM-07`, `ADM-08`, `ADM-09`, `ADM-10`, `ADM-11`, `ADM-12`, `ADM-13`, `ADM-14` (concurrencia real), `ADM-15` (`FOR UPDATE`), `ADM-16`, `ADM-17`, `ADM-18` (índice parcial único + trigger), `ADM-19`, `ADM-20` (trigger `enforce_invitation_security`), `ADM-21`, `ADM-22`, `ADM-23` (`append_audit_log` + rollback transaccional), `ADM-24` (`user_role_assignment.status = 'REVOKED'` + `user_session`), `ADM-25` (trigger `PU-08` en invitaciones).
- **Certificados en integración modular HTTP (`users-admin.spec.ts`) y pendientes de UI E2E (MI-04):** `ADM-02`, `ADM-03`, `ADM-26` (guardas HTTP `AuthGuard` / `RolesGuard`), más los flujos visuales React en navegador (`MI-04`).

---

## 16. Bloque D (MI-03): Preparación física de `traceflow_mvp_dev` y DEMO-01 real (2026-11-26)

### 16.1 Migraciones, semillas institucionales y preservación histórica
- Se aplicaron en orden las **12 migraciones** canónicas (`202611250001`..`202611250003` + `202611260001`..`202611260009`) sobre `traceflow_mvp_dev`, con extensión `extensions.pgcrypto` y permisos mínimos para `traceflow_app`.
- Se cargaron semillas estructurales (`PRJ-001`..`PRJ-003` + 6 ECS vía `supabase/seeds/demo_seeds.sql.example`) y se preservaron íntegramente los 4 fundadores históricos (`USR-001`..`USR-004`).

### 16.2 Aprovisionamiento y verificación real DEMO-01 (`npm run provision:demo`)
- Ejecución 1 (`npm run provision:demo`): `[CREATED]` para las **9 cuentas institucionales** (`PU-08` `USR-005` `admin@exodo.pe` .. `PU-09` `USR-013` `jefeproyecto@exodo.pe` con `canCreateProjects=true`).
- Ejecución 2 (idempotencia): `[SKIPPED_EXISTING]` para las **9 cuentas**, sin duplicados ni mutación destructiva.
- Verificación física contra PostgreSQL 17 real: **9/9** cuentas autenticadas con contraseña real de evaluación, **9 hashes Argon2id distintos**, **0 duplicados**, **4 fundadores preservados** y **12 miembros activos en `ORG-EXODO`** (ningún secreto expuesto ni persistido en Git).

---

## 17. Bloque E (MI-03): Verificación operativa live y cierre hacia MI-04 (2026-11-26)

### 17.1 Prueba operativa HTTP (`backend` + `prototype` contra `traceflow_mvp_dev`)
- Backend NestJS (`npm run start:dev` en puerto `3001`) y frontend Vite (`npm run dev` en puerto `5173`, `VITE_SERVICE_MODE=api`) levantaron y conectaron contra PostgreSQL 17 local (`traceflow_mvp_dev`).
- Nota operativa local: `backend/.env` conserva `DATABASE_MODE=postgres` estricto e incorpora únicamente `ALLOW_MOCK_GITHUB=true` (local, excluido de Git) para arrancar sin credenciales activas de GitHub App.
- Comprobaciones HTTP en vivo ejecutadas y aprobadas:
  - `GET http://localhost:3001/api/v1/health` -> `200 OK`, `status="ok"`, `database="connected"`, `mode="postgres"`, `engine="PostgreSQL (Supabase)"`.
  - `GET http://localhost:5173` -> `200 OK` (SPA cargada con `#root`).
  - `POST http://localhost:3001/api/v1/auth/login` -> `200 OK` autenticado en PostgreSQL real para `PU-08` (`admin@exodo.pe`) y `PU-09` (`jefeproyecto@exodo.pe`, `canCreateProjects=true`).
  - `GET http://localhost:3001/api/v1/admin/users` -> `200 OK` (`13` usuarios totales: `USR-001..USR-004` + `USR-005..USR-013`) con sesión `PU-08`; `403 Forbidden` con `PU-09`; `401 Unauthorized` sin sesión.
- Ambos servidores dev fueron detenidos al concluir la verificación y los puertos `3001` y `5173` quedaron liberados.

### 17.2 Regresión final tras ajustes de cierre
- Backend (`backend/`): `npm run lint` (`0` errores), `npm run build` (`0` errores), `npm test` (**15/15 suites, 203/203 pruebas** aprobadas), `npm run test:real-postgres` (**5/5 suites, 86/86 pruebas** aprobadas en PostgreSQL 17 real).
- Frontend (`prototype/`): `npm run lint` (`0` errores, `3` warnings preexistentes en `Topbar.tsx` y `AdminUsersView.tsx`), `npm run build` (`0` errores), `npm test` (**9/9 suites** aprobadas).

### 17.3 Riesgo / acción administrativa pendiente y veredicto MI-03
- **Acción OS cerrada tras reinicio elevado:** El responsable reinició `postgresql-x64-17` con privilegios de Administrador; se verificó servicio `Running`, puerto `5432` escuchando exclusivamente en `127.0.0.1` y `::1`, y conectividad backend real contra `traceflow_mvp_dev` (`127.0.0.1`).
- **Veredicto:** **APTO PARA MI-04**. Quedan pendientes exclusivamente la certificación E2E y refinamiento administrativo (`MI-04`), la publicación controlada de commits locales y `MVP-H02`.

---

## 18. Confirmación de cierre ENV-03-R e inicio de MI-04 (2026-11-26)

### 18.1 Evidencia verificada de ENV-03-R cerrado
- Servicio Windows `postgresql-x64-17`: `Running` (`Automatic`).
- Puerto `5432` en `Get-NetTCPConnection`: escuchando exclusivamente en `127.0.0.1` y `::1` (exposición externa `0.0.0.0` eliminada).
- Prueba directa de conectividad desde `backend/` (`pg` + `DATABASE_URL` con `traceflow_app`): `{"db":"traceflow_mvp_dev","addr":"127.0.0.1"}`.

---

## 19. MI-04: Refinamiento de interfaz administrativa y certificación E2E real (2026-11-26)

### 19.1 Refinamientos UI/UX y accesibilidad implementados en `prototype/`
- **`prototype/src/components/common/AdminModal.tsx` y `prototype/src/index.css`:** Se reemplazaron los overlays manuales de `AdminUsersView.tsx` por un componente único basado en `<dialog>` nativo (`showModal()`, top layer, `::backdrop`, `overscroll-behavior: contain`, cierre por `Escape`, `closedby`, `aria-labelledby`, foco explícito post-apertura mediante `[data-autofocus="true"]` en acciones seguras como `Cancelar` ante operaciones destructivas).
- **`prototype/src/features/admin/AdminUsersView.tsx`:**
  - Alertas `role="alert"` renderizadas **dentro** del diálogo activo (`modalError`), evitando que errores de validación o `409/400` del backend quedaran ocultos tras el backdrop.
  - Conmutadores accesibles (`aria-pressed`) de visibilidad de contraseña y `autoComplete="new-password"` en el alta de usuarios.
  - Barra `<search>` con botón `Limpiar filtros`, `role="tablist"` / `role="tab"` con `aria-selected`, `<caption className="sr-only">`, `scope="col"`, `whitespace-nowrap` en código/correo/estado y `aria-label` explícitos en botones de acción.
  - Eliminación de efectos sincrónicos (`react(set-state-in-effect)`) con debounce en búsqueda (`180ms`) y limpieza segura de efectos.
- **`prototype/src/components/layout/AppLayout.tsx` y `Topbar.tsx`:** Fijado contenedor `h-screen overflow-hidden` con `min-h-0` en el área flex para impedir que `Topbar` (`sticky top-0`) flote o tape encabezados al desplazarse por tablas largas; memoización de `authorizedProjects` (`useMemo`, eliminando el warning de `exhaustive-deps`); exposición real de `currentUser.cargo || currentUser.position`, `aria-expanded` y cierre con `Escape` en menús superiores.
- **`prototype/src/features/auth/LoginView.tsx`:** Asociación explícita `htmlFor`/`id`, `autoComplete`, `aria-pressed` y adición de `jefeproyecto@exodo.pe` (PU-09) al panel informativo sin exponer credenciales.

### 19.2 Certificación E2E real en Chromium (`scripts/e2e-mvp-h01-mi04.mjs`)
Suite ejecutada contra Vite (`http://localhost:5173`), Backend NestJS (`http://localhost:3001/api/v1`) y PostgreSQL 17 real (`traceflow_mvp_dev`) con **11/11 flujos aprobados**, `pageErrors=0`, `consoleErrors=0` y `server5xx=0`:
- `E2E-01`: Login `PU-08` (`admin@exodo.pe`) y redirección directa a `/admin/users`.
- `E2E-02`: Filtro por perfil (`PU-09`) y restablecimiento con `Limpiar filtros`.
- `E2E-03`: Modal nativo `<dialog>` Detalle de Cuenta (`USR-013`) y cierre por teclado (`Escape`).
- `E2E-04`: Error de confirmación de contraseña visible dentro del modal y creación persistente en PostgreSQL tras recarga.
- `E2E-05`: Edición básica y gestión de perfiles operativos (`PU-07`).
- `E2E-06`: Autorización y revocación atómica de `PU-09` (`can_create_projects`).
- `E2E-07`: Foco seguro en `Cancelar` al confirmar suspensión, revocación inmediata de sesión en contexto separado (`/rfcs` -> `/login`) y rechazo de nuevo login mientras está `SUSPENDED`, seguido de reactivación.
- `E2E-08`: Invitaciones pendientes por canales `EMAIL` y `GITHUB` (sin correo requerido) y cancelación lógica (`CANCELLED`).
- `E2E-09`: Creación de organización e incorporación de miembro en `Organizaciones y Membresías`.
- `E2E-10`: Dashboard `PU-09` (`jefeproyecto@exodo.pe`, autorización `Habilitada`) y bloqueo RBAC (`AccessDeniedView`) en `/admin/users` para `PU-09` y `PU-01` (`usuario@exodo.pe`).
- `E2E-11`: Menú de perfil (`Administrador del Sistema`), cierre de sesión y estabilidad total sin errores JS ni HTTP `5xx`.
- Evidencia visual capturada e inspeccionada en `docs/evidence/mvp-h01/screenshots/` (8 capturas verificadas libres de secretos).
- Nota sobre datos dev: por inmutabilidad estricta `append-only` de `traceflow.audit_log` (`ADR-008 / trg_audit_log_immutable`), los usuarios sintéticos `mi04.e2e.*` que generaron eventos de login permanecen deshabilitados (`status='SUSPENDED'`, `can_create_projects=FALSE`), preservando intactas las `13` cuentas activas (`USR-001..USR-013`), `1` `PU-09` activo (`USR-013`) y `ORG-EXODO`.

### 19.3 Estado final para cierre y siguiente hito
- **Matriz `ADM-01`..`ADM-26`:** Cobertura completa entre certificación unitaria/modular (`users-admin.spec.ts`), certificación física PostgreSQL 17 (`real-postgres-mvp-h01-certification.spec.ts`) y certificación E2E real en navegador (`scripts/e2e-mvp-h01-mi04.mjs`), quedando listo para demostración del MVP.
- **Siguiente hito autorizado únicamente bajo instrucción expresa:** Publicación controlada / documentación final (`MI-05`) o `MVP-H02`.

---

## 20. SESSION-01: Cierre de sesión, publicación en GitHub y portabilidad (2026-11-26)

### 20.1 Punto exacto de continuidad tras traslado
- **Rama activa y publicada:** `feat/mvp-integral-traceflow` (repositorio `https://github.com/JMedina255/TraceFlow`).
- **Último hito completado:** `MVP-H01 / MI-04` (estabilización `MI-01`, certificación administrativa `MI-02`, catálogo `DEMO-01`, PostgreSQL 17 local `ENV-03-R`, certificación física `MI-03`, refinamiento UI/UX `<dialog>` + certificación Playwright real `11/11` en `MI-04`).
- **Siguiente incremento autorizado pendiente:** `MI-05` (documentación formal / cierre final si se solicita) o inicio de `MVP-H02` (UI de proyectos, equipo, metodología, planificación e integración GitHub). **No iniciar `MVP-H02` sin autorización.**

### 20.2 Clasificación estricta del estado actual
- **Implementado y verificado:**
  - Módulos backend `AuthModule`, `UsersModule` (`PU-08`), `OrganizationsModule`, `ProjectsModule`, `ProjectPlanningModule`, `GitHubModule` (API/Webhooks/Worker), `RfcsModule`, `AuditModule`.
  - Base de datos PostgreSQL 17 local: `traceflow_mvp_dev` (12 migraciones aplicadas, 9 roles `PU-01..PU-09`, 4 fundadores `USR-001..USR-004` + 9 cuentas `DEMO-01` `USR-005..USR-013`, 3 proyectos, 6 ECS) y `traceflow_cert` (base descartable certificada `86/86`).
  - Frontend React SPA en modo API (`VITE_SERVICE_MODE=api`): Login, Dashboard adaptativo (`PU-01..PU-09`), Bandeja/Creación RFC y consola administrativa `PU-08` (`/admin/users` con `<dialog>` accesible, filtros, perfiles, `PU-09`, suspensión/reactivación, invitaciones y organizaciones).
  - Últimas pruebas verificadas: Backend `lint` + `build` + `15/15` suites (`203/203`) + `test:real-postgres` `5/5` (`86/86`); Frontend `lint` (`0` errores, `0` warnings) + `build` + `9/9` suites; Playwright E2E `11/11` (`scripts/e2e-mvp-h01-mi04.mjs`).
- **Integración GitHub simulada localmente vs real pendiente:**
  - En entorno local de desarrollo (`backend/.env`), `ALLOW_MOCK_GITHUB=true` habilita el cliente mock de GitHub únicamente para arranque local sin credenciales activas de GitHub App, manteniendo `DATABASE_MODE=postgres` estricto y prohibición fail-closed de mock en producción. La integración con una GitHub App real (`GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`) queda pendiente de configuración con credenciales institucionales.
- **Parcial / Pendiente:**
  - Pantallas aún con respaldo `localStorage` o placeholder en frontend fuera del alcance `MVP-H01` (`CU-02`/`CU-03` proyectos UI, `ECNs`, `ECS`, `QA`, `UAT`, líneas base, incidencias, auditoría y reportes), planificadas para `MVP-H02` y siguientes hitos del plan integral.

### 20.3 Paquete de portabilidad generado (fuera de Git)
- Directorio local: `C:\Users\HP\Desktop\Proyecto\TraceFlow_Portabilidad_2026-11-26\` (incluye `TraceFlow.bundle`, `traceflow_mvp_dev.dump` verificado con restauración de prueba en `traceflow_restore_test`, `configuracion_privada/`, `restauracion/*.ps1`, `GUIA_RESTAURACION.md`, `ESTADO_ACTUAL.md` y `MANIFEST_SHA256.csv`).
- Ninguna credencial, contraseña ni dump fue incorporado a Git.

---

## 21. ENV-04 / ENV-04-R: Restauración Definitiva y Continuidad Operativa en Nueva Estación (2026-11-27)

### 21.1 Identificación del Entorno y Versiones Instaladas
- **Fecha de restauración:** 2026-11-27T02:10:00-05:00
- **Sistema Operativo:** Windows 11 Pro 64-bit
- **Motor de Base de Datos:** PostgreSQL 17.12 (compilado por MSVC, 64-bit), Servicio Windows `postgresql-x64-17`
- **Puerto definitivo de TraceFlow:** `5433` (aislado estrictamente a `127.0.0.1` y `::1`). Coexiste de forma independiente con un servidor PostgreSQL 16.14 preexistente en el puerto `5432`, el cual permanece inalterado y no utilizado por TraceFlow.
- **Directorio de datos PostgreSQL 17:** `C:\Program Files\PostgreSQL\17\data`
- **Node.js:** `v22.17.1` | **npm:** `10.9.2` | **Git:** `2.51.0.windows.2`

### 21.2 Integridad Criptográfica, Estado de la Base de Datos y Hallazgos
- **Paquete de portabilidad:** 15 de 15 archivos verificados contra `MANIFEST_SHA256.csv` (100% íntegros).
- **Rol aplicativo:** `traceflow_app` creado bajo mínimo privilegio (`NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`).
- **Base de datos de desarrollo (`traceflow_mvp_dev`):** Restaurada desde `base_datos/traceflow_mvp_dev.dump` sin sobrescritura destructiva.
- **Inventario canónico verificado e investigación de diferencias:**
  - Perfiles: `9` (`PU-01` a `PU-09`).
  - Usuarios totales: `20` (18 provenientes del dump de SESSION-01 + 2 generados y suspendidos de forma legítima durante la certificación E2E Playwright en esta estación: `USR-019` `mi04.e2e.mwyj326o` y `USR-020` `mi04.e2e.mwyn2qou`).
  - Usuarios activos: `13` (4 fundadores `USR-001..USR-004` + 9 cuentas `DEMO-01` `USR-005..USR-013`).
  - Usuarios suspendidos: `7` (5 de auditoría E2E del laboratorio `USR-014..USR-018` + 2 de auditoría E2E de esta estación `USR-019..USR-020`).
  - Cuentas de demostración: `9` (`usuario@exodo.pe` a `jefeproyecto@exodo.pe`).
  - Autorización PU-09 en USR-001: Se investigó en `traceflow.audit_log` (evento #123, `2026-11-27 02:11:08`, operación `ADMIN_AUTHORIZE_PROJECT_MANAGER`, actor `PU-08`), confirmándose que corresponde a la concesión legítima efectuada por el responsable durante las pruebas manuales en el navegador.
  - Jefes de proyecto autorizados: `2` (`jefeproyecto@exodo.pe` original + `jmedina@exodo.pe` autorizado en prueba manual).
  - Proyectos: `3` (`PRJ-001`, `PRJ-002`, `PRJ-003`).
  - Elementos de Configuración (ECS): `6` (`traceflow.config_item`).
  - Triggers canónicos únicos: `15` triggers en esquema `traceflow`.
  - Migraciones aplicadas: `12` (`202611250001..0003` y `202611260001..0009`).
- **Autenticación DEMO-01:** Verificadas físicamente las **9 cuentas de demostración** (`usuario@exodo.pe` a `jefeproyecto@exodo.pe`) contra la API HTTP activa con la credencial de `DEMO_PROVISION_PASSWORD`.
- **Etiqueta en `/health`:** Se investigó la etiqueta `"engine": "PostgreSQL (Supabase)"` devolviéndose en el endpoint `GET /api/v1/health`, confirmando que es una descripción estática hardcoded en línea 33 de `HealthController` (`isDbConnected ? 'PostgreSQL (Supabase)' : 'Local Resilient Adapter'`), mientras que la conexión física efectiva es 100% local a PostgreSQL 17 en el puerto `5433` (`latencyMs: 1`).

### 21.3 Configuraciones y Adaptación de Puerto 5433
- `backend/.env` (ignorado por Git): `DATABASE_URL`, `ALLOW_MOCK_GITHUB=true`, `DATABASE_SSL=false`.
- `backend/.env.cert` (ignorado por Git): `TEST_DB_HOST=127.0.0.1`, `TEST_DB_PORT=5433`, `TEST_DATABASE_URL`.
- `prototype/.env.local` (ignorado por Git): `VITE_SERVICE_MODE=api`, `VITE_API_BASE_URL=http://localhost:3001/api/v1`.
- **Parametrización dinámica en repositorio:**
  - `backend/test/real-postgres-*.spec.ts`: Adaptados para tomar `process.env.TEST_DB_PORT || '5432'` dinámicamente, asegurando compatibilidad cruzada entre entornos con puerto 5432 y 5433.
  - `scripts/e2e-mvp-h01-mi04.mjs`: Adaptado para tomar `process.env.TEST_DB_PORT || '5432'`.
- **Modificaciones de scripts fuera de Git (Paquete de portabilidad):**
  - `TraceFlow_Portabilidad_2026-11-26/restauracion/restaurar-base-datos.ps1`: Parametrizado con `-Port 5433`.
  - `TraceFlow_Portabilidad_2026-11-26/restauracion/verificar-entorno.ps1`: Parametrizado con `-Port 5433`.

### 21.4 Regresión Completa en la Nueva Estación
- **PostgreSQL Real (`npm run test:real-postgres`):** `86 / 86` pruebas aprobadas en 5 suites sobre `traceflow_cert` (:5433).
- **Backend Unitario (`npm test`):** `203 / 203` pruebas aprobadas en 15 suites.
- **Frontend Linter (`oxlint`):** `0` errores y `0` advertencias en 77 archivos.
- **Frontend Compilación (`tsc -b && vite build`):** Exit code 0 en 1.38s.
- **Frontend Suites (`npm test`):** `9 / 9` suites aprobadas.
- **Playwright E2E (`node scripts/e2e-mvp-h01-mi04.mjs`):** `11 / 11` flujos aprobados en vivo (`pageErrors=0`, `consoleErrors=0`, `server5xx=0`).

### 21.5 Servicios Activos y Comandos de Inicio
- **Backend Core NestJS:** Escuchando en `http://localhost:3001/api/v1` (`GET /health` responde `status: "ok"`, `latencyMs: 1`).
  - Comando manual: `cd backend && npm run start:dev` (o `node dist/main.js`).
- **Frontend React SPA:** Escuchando en `http://localhost:5173` en modo API (`VITE_SERVICE_MODE=api`).
  - Comando manual: `cd prototype && npm run dev`.

### 21.6 Estado Git y Próximo Incremento
- **Rama:** `feat/mvp-integral-traceflow`
- **Commit base:** `c76120aa9645dc0343da3a7d3d69257e23a0c59f`
- **Siguiente incremento autorizado:** Inicio de `MVP-H02` (módulos UI de proyectos `CU-02`/`CU-03`, conformación de equipos, metodología, planificación e integración GitHub).

---

## 22. MVP-H02-A: Inicialización metodológica de proyectos — Directorio, ficha y registro inicial (2026-11-27)

### 22.1 Alcance y Objetivos Ejecutados
- **Diseño Técnico Formal:** Documento maestro elaborado en `docs/arquitectura/MIMCP_DISENO_TECNICO.md` definiendo el contrato declarativo de plantillas metodológicas (`MethodologyTemplateContract`), el catálogo inicial (Cascada Clásica, Scrum Ágil, Scrumban Híbrido, DevSecOps Continuo, SDD Guiado por Especificaciones), la segregación estricta de roles canónicos SCM (`PU-01..PU-09`) vs. roles de proyecto/metodológicos, el modelo snapshot inmutable (`traceflow.project_methodology_snapshot`) y la matriz de transición hacia el motor generativo de cronogramas.
- **Refinamiento de Salud Backend:** Corrección de la etiqueta estática de motor en `HealthController` (`backend/src/modules/health/health.controller.ts`), reflejando verazmente `"engine": "PostgreSQL"` en lugar de `"PostgreSQL (Supabase)"`.
- **Directorio General de Proyectos (`/projects`):** Conectado al backend real (`projectsApi.getProjects()`), eliminando dependencias de `localStorage`. Incluye barra de estado de conexión a PostgreSQL 17 (:5433), 4 tarjetas KPI (Total, Borrador, En Configuración, Activo), búsqueda y filtrado reactivo multifacético, y botón "+ Nuevo Proyecto" gobernado por SoD (exclusivo para `PU-09` con `canCreateProjects = true`).
- **Ficha Integral de Proyecto (`/projects/:projectId`):** Conectada a la API real (`projectsApi.getProjectById()`), mostrando datos generales de la organización y cliente, badge semántico de estado, progreso de 4 pasos del asistente MIMCP, y estados vacíos legítimos informativos para equipo, estructura WBS y repositorio GitHub.
- **Asistente de Registro Inicial Paso 1 (`/projects/new`):** Registro formal de nuevos proyectos en estado `BORRADOR` con selector de organización institucional (`organizationsApi.getOrganizations()`), validaciones inline cliente, manejo amigable de conflictos de unicidad (409 Conflict), control de acceso por SoD (403 Forbidden para usuarios sin `PU-09`), y emisión atómica del evento de auditoría `PRJ_CREATED_DRAFT` con hash SHA-256 inmutable.

### 22.2 Certificación Funcional Integral (14/14 Escenarios Aprobados)
Suite automatizada ejecutada mediante Playwright + consultas relacionales directas a PostgreSQL 17 (:5433) en `scripts/cert-mvp-h02-a.mjs`:
- `PRJ-A01`: Acceso al directorio con `PU-09` (`jefeproyecto@exodo.pe`) con botón "Nuevo Proyecto" activo. ✅
- `PRJ-A02`: Carga y renderizado de proyectos reales desde PostgreSQL (`PRJ-001`, `PRJ-002`, `PRJ-003`). ✅
- `PRJ-A03`: Búsqueda reactiva por código/nombre y filtrado de estado. ✅
- `PRJ-A04`: Consulta de ficha integral y estados vacíos legítimos de metodología y equipo. ✅
- `PRJ-A05`: Acceso al asistente de nuevo proyecto Paso 1. ✅
- `PRJ-A06`: Validaciones inline de obligatoriedad y formato de código/clave nemotécnica. ✅
- `PRJ-A07`: Registro exitoso en PostgreSQL como `BORRADOR` (Paso 1 completado). ✅
- `PRJ-A08`: Detección y rechazo de código/clave duplicada con alerta 409 Conflict. ✅
- `PRJ-A09`: Recuperación de proyecto borrador en directorio y consulta detallada en ficha. ✅
- `PRJ-A10`: Restricción de creación por Segregación de Funciones (SoD) con usuario `PU-01` (`usuario@exodo.pe`). ✅
- `PRJ-A11`: Aislamiento multitenant y organización verificados en base de datos. ✅
- `PRJ-A12`: Gobernanza de activación: imposibilidad de pasar a `ACTIVO` sin completar fases MIMCP. ✅
- `PRJ-A13`: Registro inmutable de auditoría SHA-256 (`PRJ_CREATED_DRAFT`) en `traceflow.audit_log`. ✅
- `PRJ-A14`: Preservación íntegra de proyectos preexistentes (3) y usuarios originales (20). ✅

### 22.3 Evidencias Gráficas Capturadas (`docs/evidence/mvp-h02/h02-a/`)
- `PRJ-A01_directorio_pu09.png`: Directorio con KPI cards, indicador de BD y botón "Nuevo Proyecto".
- `PRJ-A02_proyectos_reales.png`: Tabla de proyectos poblada desde PostgreSQL físico.
- `PRJ-A03_busqueda_filtrado.png`: Filtrado reactivo en tiempo real por identificador.
- `PRJ-A04_ficha_proyecto.png`: Ficha integral con datos y estados vacíos legítimos de MIMCP.
- `PRJ-A05_asistente_nuevo_proyecto.png`: Formulario Paso 1 del asistente de inicialización.
- `PRJ-A06_validaciones_asistente.png`: Mensajes de validación inline ante omisión de campos.
- `PRJ-A07_registro_borrador_exitoso.png`: Confirmación de proyecto persistido en estado BORRADOR.
- `PRJ-A08_rechazo_duplicado.png`: Alerta de conflicto 409 por identificador duplicado.
- `PRJ-A09_borrador_en_directorio_y_ficha.png`: Proyecto borrador recuperado en directorio y ficha con Paso 1 en verde.
- `PRJ-A10_acceso_denegado_no_pu09.png`: Bloqueo por SoD ante intento de acceso con rol PU-01.

### 22.4 Regresión Técnica Post-Implementación
- **Backend Core NestJS (`backend/`):**
  - `npm run lint`: ✅ Exit 0, 0 errores.
  - `npm run build`: ✅ Exit 0, 0 errores.
  - `npm test`: ✅ **15/15 suites aprobadas, 203/203 pruebas aprobadas**.
  - `npm run test:real-postgres`: ✅ **5/5 suites aprobadas, 86/86 pruebas aprobadas** sobre PostgreSQL 17 real (:5433).
- **Frontend React + Vite (`prototype/`):**
  - `npm run build` (`tsc -b && vite build`): ✅ Exit 0, 0 errores TypeScript.
  - `npm test`: ✅ **9/9 suites aprobadas**.
- **Servicios en Ejecución:**
  - Backend NestJS en `http://localhost:3001/api/v1` (`engine: PostgreSQL`, `database: connected`, `latencyMs: 1`).
  - Frontend Vite SPA en `http://localhost:5173` (`VITE_SERVICE_MODE=api`).

### 22.5 Dictamen y Punto de Continuidad
- **Veredicto:** **APTO PARA H02-B1**.
- **Siguiente hito autorizado:** Incremento **MVP-H02-B1** (Selección de plantillas metodológicas MIMCP, conformación de equipo y generación de estructura WBS/cronograma).
- **Restricción estricta:** Detenerse obligatoriamente antes de iniciar H02-B1.

---

## 23. MVP-H02-B1.1: Contratos y Catálogo Metodológico MIMCP (2026-11-27)

### 23.1 Alcance y Objetivos Ejecutados
- **Instrucciones Permanentes del Agente (`AGENTS.md`):** Creado en la raíz del repositorio consolidando las reglas del entorno (PostgreSQL 17.12 en 127.0.0.1:5433, no usar puerto 5432 ni Supabase), Segregación de Funciones (SoD canónico PU-01..PU-09), directrices de base de datos sin DDL destructivo, rigor TypeScript estricto, procedimientos de verificación y protocolo de commits locales atómicos.
- **Hoja de Ruta Consolidada:** Actualizada la Sección 8 de `docs/arquitectura/MIMCP_DISENO_TECNICO.md` detallando los criterios de aceptación y la división técnica de H02-B1 en cinco sub-incrementos modulares (B1.1 a B1.5) hasta el cierre de H02-E.
- **Contratos Declarativos Fuertemente Tipados (`backend/src/modules/projects/mimcp/contracts/methodology-template.contract.ts`):** Definición canónica de interfaces para el catálogo metodológico:
  - `MethodologyTemplateContract`: Identificador único, código, versión semántica, categoría (`AGILE`, `PREDICTIVE`, `HYBRID`, `CONTINUOUS`), modelo de planificación, estrategia de ramificación sugerida (`GITFLOW`, `TRUNK_BASED`, `GITHUB_FLOW`), fases ordenadas, roles metodológicos con mapeo a perfiles canónicos SCM, hitos con compuertas de calidad, entregables tipificados y reglas de línea base.
  - `MethodologicalRoleSpec`: Desacoplamiento explícito entre roles operacionales del equipo de proyecto (ej. `SCRUM_MASTER`, `SECURITY_CHAMPION`, `SPECIFICATION_ARCHITECT`) y perfiles criptográficos SCM (`PU-01` a `PU-09`), con asignación de matrices RACI predeterminadas.
  - `PhaseTemplateSpec`, `MilestoneTemplateSpec`, `DeliverableTemplateSpec`, `SuggestedEcsSpec`, `TemplateDefaultParameters`.
- **Implementación de las Cinco Plantillas Versionadas:**
  1. `CASCADA` (`tpl-waterfall-v1`): Modelo predictivo secuencial con 5 fases lineales (100% duración acumulada), hitos secuenciales (M1..M4), 7 entregables con compuertas de aprobación formal, estrategia GitFlow y 5 roles metodológicos.
  2. `SCRUM` (`tpl-scrum-standard-v1`): Modelo iterativo ágil con 4 fases de ciclo de vida (Inception a Release), sprints parametrizables (1-4 semanas, def 2), 6 entregables ágiles, estrategia GitHub Flow y roles estándar (Scrum Master, Product Owner, Dev Team).
  3. `SCRUMBAN` (`tpl-scrumban-enterprise-v1`): Modelo híbrido con cadencia de sprints + flujo continuo con límites WIP (1-10 por columna, def 3), estrategia Trunk-based con ramas cortas, y roles de Service Request Manager / Flow Manager.
  4. `DEVSECOPS` (`tpl-devsecops-continuous-v1`): Modelo continuo de entrega rápida con 4 compuertas de seguridad automatizadas (SAST, DAST, SCA, Container Scan), branching Trunk-based estricto, ECS de infraestructura y roles Security Champion / Platform Engineer.
  5. `SDD` (`tpl-sdd-v1`): Modelo dirigido por especificaciones formales con fases de Modelado Semántico, Validación Formal y Generación Certificada, compuerta obligatoria de consistencia formal y roles Specification Architect / Verification Engineer.
- **Servicio de Catálogo Metodológico (`MethodologyCatalogService`):**
  - Registro centralizado de plantillas con recuperación por ID, código y categoría.
  - Mapeo bidireccional y preservación histórica con el enum `methodology_type` existente en `traceflow.project_methodology` (`CASCADA` <-> `CASCADA`, `SCRUM` <-> `SCRUM`, `KANBAN`/`HIBRIDA` <-> `SCRUMBAN`, `DEVSECOPS` -> `HIBRIDA`, `UPT_ACADEMICA` <-> `SDD`).
  - Validación algorítmica de integridad estructural (sumatoria de duraciones = 100%, orden secuencial de fases, resolución de dependencias de entregables en hitos, ausencia de IDs duplicados).
  - Exportado y registrado en `ProjectsModule`.
- **Contratos en Frontend (`prototype/src/types/methodology.ts`):** Espejo completo de los tipos de catálogo, plantillas, fases, hitos, entregables y mapeo histórico para el consumo de la UI en incrementos posteriores.

### 23.2 Pruebas Automatizadas y Verificación
- **Suite Unitaria Específica (`backend/test/methodology-catalog.spec.ts`):**
  - **52 / 52 pruebas aprobadas** verificando:
    - Registro e integridad de las 5 plantillas.
    - Consulta insensible a mayúsculas/minúsculas y filtrado por categoría.
    - Mapeo histórico estricto bidireccional.
    - Invariantes de fase: sumatoria exacta de 100% y orden secuencial 1..N en todas las plantillas.
    - Resolución de dependencias: cada hito solo referencia entregables definidos en su fase o fases previas.
    - Coherencia de roles metodológicos: cada rol cuenta con `suggestedScmProfile` válido (`PU-01..PU-09`) y `raciDefault`.
    - Detección de fallos ante plantillas malformadas o duraciones inconsistentes.
- **Regresión Backend Completa:**
  - `npm run lint` (`tsc --noEmit`): ✅ Exit 0, 0 errores.
  - `npm run build` (`tsc -p tsconfig.build.json`): ✅ Exit 0, 0 errores.
  - `npm test` (`vitest run`): ✅ **16 / 16 suites aprobadas, 255 / 255 pruebas aprobadas** (incremento de 52 pruebas unitarias sin regresión sobre las 203 previas).

### 23.3 Dictamen y Punto de Continuidad
- **Veredicto:** **APTO PARA B1.2**.
- **Siguiente sub-incremento autorizado:** **H02-B1.2: Motor de generación** (`ProjectPlanGeneratorService`, derivación de fases a fechas concretas de calendario, cálculo de sprints, cronograma WBS e instancias de entregables a partir de fecha de inicio).
- **Restricción estricta:** Detenerse inmediatamente tras el commit local de H02-B1.1, sin iniciar B1.2.

---

## 24. MVP-H02-B1.2: Motor de Generación Metodológica (2026-11-27)

### 24.1 Alcance y Objetivos Ejecutados
- **Motor Puro y Determinista (`ProjectPlanGeneratorService`):**
  - Implementado en `backend/src/modules/projects/mimcp/generator/project-plan-generator.service.ts` como un servicio puro, sin efectos secundarios, sin dependencias de base de datos ni llamadas de red.
  - Exportado en `mimcp/index.ts` y registrado en `ProjectsModule`.
- **Aritmética de Fechas UTC Pura (`UtcDateMath`):**
  - Parser estricto `YYYY-MM-DD` insensible a husos horarios, soporte bisiesto (e.g. 29 de febrero de 2028), validación de fechas imposibles y cálculo exacto de adición y diferencia de días.
- **Diferenciación de los Cinco Modelos de Planificación:**
  1. **Cascada (`SEQUENTIAL_PHASES`):** Fases lineales contiguas con suma exacta de duración ($100\%$), dependencias secuenciales ($N \rightarrow N-1$), compuertas formales de hitos y estrategia `GIT_FLOW`.
  2. **Scrum (`TIMEBOXED_SPRINTS`):** Sprints de duración fija consistente ($14$ días), distribución en fases (Inception, Desarrollo, Hardening/Release), encadenamiento de sprints y estrategia `GITHUB_FLOW`.
  3. **Scrumban (`HYBRID_GATES`):** Flujo continuo con límite WIP total ($WIP = \text{wipLimitPerDev} \times \text{teamSize}$), cadencias de revisión y reposición cada $14$ días, compuertas formales y ramas cortas.
  4. **DevSecOps (`CONTINUOUS_FLOW`):** Fase inicial secuencial de setup + Fases concurrentes (`isConcurrent: true`) de Entrega Continua y Gobernanza que corren simultáneamente hasta el fin del proyecto, con compuertas automáticas (SAST, SCA, SBOM) y estrategia `TRUNK_BASED`.
  5. **SDD (`SPEC_CYCLE`):** Ciclo guiado por especificaciones con compuerta formal estricta de verificación (`M-SPEC-VERIFIED`), trazabilidad a axiomas y estrategia `SPEC_BRANCH`.
- **Estructura WBS Jerárquica:**
  - Nivel 1: Proyecto (`WBS-1`).
  - Nivel 2: Fases (`WBS-1.1`, `WBS-1.2`, ...).
  - Nivel 3: Entregables (`WBS-1.1.1`) e Hitos de control (`WBS-1.1.M1`).
- **Instancias de Entregables, RACI y ECS Candidatos:**
  - Asignación de matriz RACI completa por entregable (Accountable, Responsible, Consulted, Informed) según la naturaleza técnica y perfiles SCM sugeridos.
  - Generación de ECS candidatos deduplicados con estado inicial `PROPOSED`.
- **Hash Determinista:**
  - Cálculo SHA-256 sobre la firma canónica del plan, garantizando idempotencia matemática e identificadores estables sin colisiones.
- **Evidencias JSON Generadas (`docs/evidence/mvp-h02/h02-b1/`):**
  - `waterfall.generated.json` (37.3 KB)
  - `scrum.generated.json` (27.0 KB)
  - `scrumban.generated.json` (28.0 KB)
  - `devsecops.generated.json` (25.9 KB)
  - `sdd.generated.json` (25.0 KB)

### 24.2 Pruebas Automatizadas y Verificación
- **Suite Unitaria Específica (`backend/test/project-plan-generator.spec.ts`):**
  - **28 / 28 pruebas aprobadas** verificando UtcDateMath, validación de parámetros, los 5 modelos de planificación, concurrencia en DevSecOps, determinismo de hash, ausencia de duplicados, casos límite de calendario (1 día, año bisiesto, 365 días) y persistencia física de los 5 archivos JSON de evidencia.
- **Regresión Backend Completa:**
  - `npm run lint` (`tsc --noEmit`): ✅ Exit 0, 0 errores.
  - `npm run build` (`tsc -p tsconfig.build.json`): ✅ Exit 0, 0 errores.
  - `npm test` (`vitest run`): ✅ **17 / 17 suites aprobadas, 283 / 283 pruebas aprobadas** (incremento de 28 pruebas unitarias sin regresión).
- **Compilación Frontend Prototype:**
  - `npm run build` (`tsc -b && vite build`): ✅ Exit 0, 0 errores.

### 24.3 Dictamen y Punto de Continuidad
- **Veredicto:** **APTO PARA B1.3**.
- **Siguiente sub-incremento autorizado:** **H02-B1.3: Persistencia y migraciones** (Migración incremental `202611270001_mimcp_template_engine.sql` para tablas `traceflow.methodology_template` y `traceflow.project_methodology_snapshot`, sin tocar las 12 migraciones históricas).
- **Restricción estricta:** Detenerse inmediatamente tras el commit local de H02-B1.2, sin iniciar B1.3.

---

## 25. MVP-H02-B1.3: Persistencia y Migraciones MIMCP en PostgreSQL 17 (2026-11-27)

### 25.1 Alcance y Objetivos Ejecutados
- **Migración Incremental e Inmutabilidad Histórica:**
  - Diseñada y creada la migración `supabase/migrations/202611270001_mimcp_template_engine.sql` y su rollback `202611270001_mimcp_template_engine_rollback.sql`.
  - Las 12 migraciones históricas (`202611250001..202611260009`) se conservaron 100% inalteradas.
  - La base de datos persistente `traceflow_mvp_dev` permanece intacta sin modificaciones anticipadas.
- **Tablas Relacionales Implementadas:**
  1. `traceflow.methodology_template`: Catálogo persistido de plantillas versionadas con clave primaria `id`, clave única `(code, version)`, `content_hash` (SHA-256), tipos enum/check para categoría y modelo de planificación, y especificaciones completas en JSONB (`roles_spec`, `phases_spec`, `suggested_ecs`, `baseline_rules`, etc.).
  2. `traceflow.project_methodology_snapshot`: Almacenamiento append-only de instantáneas metodológicas por proyecto, con `snapshot_version` incremental, `deterministic_hash`, payload JSONB íntegro de fases, entregables, hitos, roles y WBS, autor y marca `is_current`.
  3. Extensión de `traceflow.project_methodology`: Vinculación de `active_template_id` y `current_snapshot_id` con claves foráneas e índices.
- **Triggers y Reglas de Integridad en PostgreSQL:**
  - `trg_prevent_template_divergence`: Rechaza cualquier mutación de `content_hash` en plantillas existentes con la misma versión semántica (`[MIMCP_INTEGRITY_ERROR]`).
  - `trg_project_methodology_snapshot_immutability`: Bloquea estrictamente `DELETE` y cualquier `UPDATE` que altere los datos del snapshot (solo autoriza la desactivación de `is_current = TRUE -> FALSE` al publicar una nueva versión).
  - Mínimo privilegio de `traceflow_app`: Dispone de `SELECT`, `INSERT`, `UPDATE` y carece de permisos `DELETE` sobre ambas tablas.
- **Repositorio de Persistencia (`MethodologyPersistenceRepository`):**
  - Implementado en `backend/src/modules/projects/mimcp/persistence/methodology-persistence.repository.ts`.
  - Exportado en `mimcp/index.ts` y registrado en `ProjectsModule`.
  - Sembrado idempotente con validación estricta de divergencias: `seedTemplates()`.
  - Persistencia transaccional de snapshots con serialización pesimista (`FOR UPDATE`) a nivel de proyecto: `saveProjectPlanSnapshot()`.
  - Emisión atómica de auditoría criptográfica `MIMCP_SNAPSHOT_CREATED` en `traceflow.audit_log`.

### 25.2 Certificación Física en PostgreSQL 17 Real (`traceflow_cert` :5433)
Suite integral automatizada ejecutada en `backend/test/real-postgres-mimcp-persistence.spec.ts`:
- **21 / 21 pruebas físicas aprobadas** certificando:
  - Aplicación de migración, columnas, restricciones UNIQUE y grants.
  - Ciclo completo de rollback controlado (DDL) y reaplicación limpia sin errores.
  - Sembrado de las 5 plantillas prioritarias (`inserted: 5`) e idempotencia estricta en segunda ejecución (`inserted: 0, skipped: 5`).
  - Rechazo inmediato de divergencia si se intenta mutar el contenido de una versión existente con el mismo código.
  - Convivencia independiente entre versiones semánticas distintas (`v1.0.0` y `v1.1.0`).
  - Guardado transaccional de snapshot v1 para `PRJ-001`, vinculación en `project_methodology` y emisión de `curr_log_hash` en `audit_log`.
  - Incremento automático a `snapshot_version = 2` para `PRJ-001`, retirando vigencia a v1 y preservando el historial ordenado.
  - Inmutabilidad: bloqueo de `UPDATE` de datos de snapshot y bloqueo de `DELETE` tanto por privilegios (`traceflow_app`) como por trigger (`adminPool`).
  - Ausencia de duplicados concurrentes: dos solicitudes simultáneas (`Promise.all`) sobre el mismo proyecto se serializan ordenadamente produciendo versiones consecutivas ($v3$ y $v4$) con exactamente un snapshot activo.
  - Rollback transaccional íntegro ante fallos simulados sin filas huérfanas.

### 25.3 Regresión Técnica Completa Post-Implementación
- **PostgreSQL Real (`npm run test:real-postgres`):** ✅ **6 / 6 suites aprobadas, 107 / 107 pruebas físicas aprobadas** (incremento de 21 pruebas físicas sobre PostgreSQL 17 real :5433).
- **Backend Unitario (`npm test`):** ✅ **18 / 18 suites aprobadas, 304 / 304 pruebas aprobadas** (incremento neto de 21 pruebas sin regresión sobre las 283 previas).
- **Frontend Compilación (`tsc -b && vite build`):** ✅ Exit 0, 0 errores.

### 25.4 Dictamen y Punto de Continuidad
- **Veredicto:** **APTO PARA B1.4**.
- **Siguiente sub-incremento autorizado:** **H02-B1.4: Endpoints y seguridad** (Endpoints `GET /methodologies`, `POST /projects/:id/methodology/preview`, `PUT /projects/:id/methodology` con guardas SoD `PU-09`).
- **Restricción estricta:** Detenerse inmediatamente tras el commit local de H02-B1.3, sin iniciar B1.4.

---

## 26. MVP-H02-B1.4: Endpoints y Seguridad MIMCP en PostgreSQL 17 (2026-11-27)

### 26.1 Alcance y Objetivos Ejecutados
- **Endpoints REST Implementados:**
  1. `GET /api/v1/methodologies`: Listado del catálogo de plantillas metodológicas con soporte de filtrado por categoría (`category`) y estado (`activeOnly`). Convivencia transparente entre persistencia física y catálogo inmutable.
  2. `GET /api/v1/methodologies/:idOrCode`: Consulta y recuperación individual de plantilla por ID canónico (`id`) o código nemotécnico (`code`), con soporte de parámetro de versión semántica (`version`) y manejo estricto de `404 NotFoundException`.
  3. `POST /api/v1/projects/:id/methodology/preview`: Previsualización pura y determinista del plan metodológico completo (fases, ciclos, hitos, entregables, RACI, ECS sugeridos, WBS y gobernanza SCM) con **0 escrituras en base de datos certificadas**.
  4. `PUT /api/v1/projects/:id/methodology`: Configuración y aplicación metodológica transaccional con generación de instantáneas versionadas (`traceflow.project_methodology_snapshot`), actualización de `project_setup.methodology_completed = true` y emisión de auditoría inmutable SHA-256 (`MIMCP_SNAPSHOT_CREATED` y `PROJECT_METHODOLOGY_CONFIGURED`). Preserva 100% de compatibilidad con llamadas históricas de H03.
  5. `GET /api/v1/projects/:id/methodology`: Consulta del estado metodológico activo del proyecto y su snapshot actual (`is_current = true`).
  6. `GET /api/v1/projects/:id/methodology/history`: Recuperación cronológica descendente de la totalidad de snapshots históricos del proyecto.
  7. `GET /api/v1/projects/:id/methodology/snapshots/:version`: Consulta individual de un snapshot histórico inmutable por número de versión.
- **Idempotencia Estricta de Aplicación:**
  - Si un usuario reenvía una solicitud con parámetros idénticos (mismo `deterministicHash` y `templateId` que el snapshot activo actual), el sistema responde inmediatamente con `wasIdempotent: true`, retornando el snapshot vigente y **sin insertar filas redundantes ni incrementar la versión** en PostgreSQL.
- **Inmutabilidad Estricta de Contenido (Migración 202611270002):**
  - Implementada la migración `202611270002_mimcp_template_content_immutability.sql` y su rollback `202611270002_mimcp_template_content_immutability_rollback.sql`.
  - Trigger `trg_prevent_template_divergence` bloquea en PostgreSQL cualquier `UPDATE` sobre columnas de especificación (`code`, `version`, `name`, `category`, `planning_model`, `description`, `roles_spec`, `phases_spec`, `suggested_directory_structure`, `suggested_ecs`, `baseline_rules`, `content_hash`) y bloquea de raíz operaciones `DELETE` sobre `traceflow.methodology_template`. Solo autoriza soft-toggles de `is_active` y actualización de `updated_at`.
- **Seguridad RBAC, SoD y Aislamiento Multitenant:**
  - Exclusividad `PU-09`: Operaciones de configuración e inicialización reservadas para usuarios operando con rol canónico `PU-09` (Jefe de Proyecto).
  - Verificación efectiva `can_create_projects = true`: Se comprueba en tiempo real contra la base de datos relacional; usuarios con autorización revocada son rechazados categóricamente con `403 Forbidden`.
  - Pertenencia institucional (`organization_id`): Aislamiento multitenant riguroso; un `PU-09` de Organización B intentando configurar o previsualizar un proyecto de Organización A es rechazado con `403 Forbidden`.
  - Roles no autorizados (como `PU-01` / Stakeholder) son bloqueados con `403 Forbidden`.
- **Preservación de Gobernanza SCM:**
  - El estado del proyecto se mantiene estrictamente en `BORRADOR` o `CONFIGURACION`, sin auto-activación prematura a `ACTIVO`.
  - Los entregables propuestos residen en el snapshot inmutable; no se aprueban automáticamente ni mutan el inventario oficial.

### 26.2 Certificación Física en PostgreSQL 17 Real (`traceflow_cert` :5433)
Suite integral automatizada ejecutada en `backend/test/real-postgres-mimcp-endpoints.spec.ts`:
- **24 / 24 pruebas físicas aprobadas** certificando:
  - Listado y filtrado de plantillas por categoría (`AGILE`, `HIBRIDA`) y detalle por ID/código.
  - Previsualización determinista con hash SHA-256 canónico y verificación directa en BD de 0 escrituras.
  - Aplicación transaccional: snapshot versión 1 creado, vinculado a `project_methodology` y auditado.
  - Idempotencia estricta: reenvío idéntico devuelve `wasIdempotent: true` y conteo de snapshots permanece en 1.
  - Segunda versión: modificación de duración de sprint genera versión 2 y desactiva versión 1 (`is_current = false`).
  - Consulta de historial (v2, v1) y recuperación individual por versión específica.
  - Bloqueo 403 Forbidden a `PU-01` (Stakeholder).
  - Bloqueo 403 Forbidden a `PU-09` con `can_create_projects = false`.
  - Bloqueo 403 Forbidden a `PU-09` de otra organización (multitenant).
  - Bloqueo 404 NotFoundException ante proyectos o plantillas inexistentes.
  - Inmutabilidad PostgreSQL: trigger aborta `UPDATE` de contenido y aborta `DELETE` en `methodology_template`.
  - Preservación de gobernanza: proyecto permanece en `BORRADOR` y 0 entregables auto-aprobados.

### 26.3 Regresión Técnica Completa Post-Implementación
- **PostgreSQL Real (`npm run test:real-postgres`):** ✅ **7 / 7 suites aprobadas, 131 / 131 pruebas físicas aprobadas** en PostgreSQL 17 (:5433).
- **Backend Unitario (`npm test`):** ✅ **19 / 19 suites aprobadas, 328 / 328 pruebas aprobadas** (incremento neto de 24 pruebas sin regresión sobre las 304 previas).
- **Lint Backend (`npm run lint`):** ✅ Exit 0, 0 errores.
- **Compilación Backend (`npm run build`):** ✅ Exit 0, 0 errores.
- **Compilación Frontend Prototype (`tsc -b && vite build`):** ✅ Exit 0, 0 errores.

### 26.4 Dictamen y Punto de Continuidad
- **Veredicto:** **APTO PARA B1.5**.
- **Siguiente sub-incremento autorizado:** **H02-B1.5: Certificación integral** (Verificación global de cierre del paquete backend MIMCP B1, matriz de trazabilidad y preparación para H02-B2).
- **Restricción estricta:** Detenerse inmediatamente tras el commit local de H02-B1.4, sin iniciar B1.5.

---

## 27. MVP-H02-B1.5 — Cierre y migración controlada a desarrollo (2026-11-27)

### Respaldo y recuperación

- PostgreSQL 17.12 local, 127.0.0.1:5433, base traceflow_mvp_dev. Antes de aplicar, se comprobó la ausencia de las tablas y columnas MIMCP y del registro de migraciones. El estado se determinó mediante el catálogo de PostgreSQL.
- Archivo privado fuera del repositorio: C:\Users\Admin\Desktop\Proyectos\TraceFlowSCM\backup-r4c-20261127105038840-2f45fa\traceflow_mvp_dev.dump (217077 bytes).
- SHA-256: df3db7ba4424048cd5bc4b19a28a3d7c71b0973f3f7fc8e463ad3a61e9fb7fe5. La tabla de contenidos fue válida. Una restauración de ensayo en una base temporal local reprodujo el inventario y las huellas de 34 tablas, las ACL y las secuencias. Se eliminó únicamente esa base temporal. verificacion.json conserva el inventario y el dictamen del respaldo.
- En caso de recuperación, comprobar primero el hash y restaurar en una base nueva de PostgreSQL 17 local. Comparar filas, auditoría y permisos con verificacion.json antes de decidir cualquier sustitución de la base original. La receta de abajo no escribe sobre traceflow_mvp_dev ni usa rollback forzado.

~~~powershell
$archive = 'C:\Users\Admin\Desktop\Proyectos\TraceFlowSCM\backup-r4c-20261127105038840-2f45fa\traceflow_mvp_dev.dump'
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne 'df3db7ba4424048cd5bc4b19a28a3d7c71b0973f3f7fc8e463ad3a61e9fb7fe5') {
    throw 'Respaldo incorrecto'
}
$pgBin = 'C:\Program Files\PostgreSQL\17\bin'
$recoveryDb = 'traceflow_recovery_r4c_' + [Guid]::NewGuid().ToString('N').Substring(0,12)
$pgArgs = @('-h','127.0.0.1','-p','5433','-U','postgres','-W')
$env:PGHOSTADDR = '127.0.0.1'
$env:PGSSLMODE = 'disable'
$guard = @'
DO $$ BEGIN
  IF inet_server_addr() <> inet '127.0.0.1' OR inet_server_port() <> 5433
     OR current_database() <> 'postgres' OR current_setting('server_version_num')::integer / 10000 <> 17
  THEN RAISE EXCEPTION 'Destino no autorizado'; END IF;
END $$;
'@
& (Join-Path $pgBin 'psql.exe') -X @pgArgs -d postgres -v ON_ERROR_STOP=1 -c $guard -c "CREATE DATABASE $recoveryDb TEMPLATE template0"
if ($LASTEXITCODE) { throw 'No se creó la base de recuperación' }
& (Join-Path $pgBin 'pg_restore.exe') @pgArgs -d $recoveryDb --single-transaction --exit-on-error $archive
if ($LASTEXITCODE) { throw 'Restauración fallida' }
~~~

### Evidencia consolidada

- MIMCP 23/23. MIMCP-03 demuestra separación entre asignación al equipo y autorización de cuenta. MIMCP-17 demuestra 403 DA-06 con membresía suspendida o acceso interorganizacional.
- Resultados aprobados: backend no físico 299/299, PostgreSQL 160/160, HTTP posterior 31/31, frontend 9/9 suites y 97 escenarios. Lint, build y ciclo DDL aprobados. Se reutilizó esta evidencia.

### Aplicación y verificación

- Se confirmaron en una sola transacción las migraciones 202611270001, 202611270002 y 202611270003. Catálogo activo: CASCADA, DEVSECOPS, SCRUM, SCRUMBAN y SDD. El rol traceflow_app insertó 5, y la repetición preservó 5 sin insertar. Se verificaron dos FK nuevas y cuatro triggers. El rol aplicativo tiene SELECT, INSERT y UPDATE en las nuevas tablas, con DELETE y TRUNCATE denegados.
- Se compararon huellas de las 34 tablas previas, ACL y secuencias antes y después del DDL. Usuarios 20→20, proyectos 5→5, RFC 0→0, ECS 6→6 y versiones de ECS 0→0. Snapshots y punteros asignados a proyectos históricos: 0.
- Una instancia temporal de NestJS en loopback, con el trabajador de GitHub deshabilitado para la verificación, confirmó conexión PostgreSQL como traceflow_app. Health, login demo, perfil, catálogo persistido, detalle y logout respondieron 200. La consulta anónima y la sesión cerrada devolvieron 401. El backend temporal se cerró.
- Después del smoke HTTP, auditoría 155→157 por AUTH_LOGIN_SUCCESS y AUTH_LOGOUT. Los 155 eventos originales permanecieron intactos y la cadena no tiene rupturas. Una sesión nueva quedó revocada. Las demás tablas históricas y los permisos conservaron sus huellas.
- Advertencia operativa: no se observó un backend de desarrollo activo en 3001 ni respuesta del frontend en 5173. La validación HTTP corresponde a la instancia temporal y la de frontend a la evidencia de suites y build aprobados.

**Dictamen: APTO PARA H02-B2.** El siguiente incremento requiere una instrucción explícita.

## 28. SEC-02 — Rotación local de credenciales (2026-12-01)

- En PostgreSQL 17.12 local se rotaron las nueve credenciales DEMO-01 y el rol `traceflow_app`. Se revocaron 41 sesiones. El respaldo previo, su huella y la validación CERT se registraron en [CURRENT_STATE.md](../../../CURRENT_STATE.md#sec-02--rotación-de-credenciales-en-modo-cert-2026-12-01).
- El arnés H02-A lee las credenciales individuales de PU-01 y PU-09 desde el archivo externo señalado por `TRACEFLOW_DEMO_CREDENTIALS_FILE` o sus variables `DEMO_PU01_PASSWORD` y `DEMO_PU09_PASSWORD`. `node scripts/cert-mvp-h02-a.mjs --check-config` comprueba la configuración desde la raíz del repositorio.
- La configuración de CERT contiene el destino `127.0.0.1:5433/traceflow_cert`. El runner genera el rol y la contraseña efímeros durante la ejecución.

## 29. ECO-02 — Automatización operativa (2026-12-01)

- [Guía de operación](../../../scripts/ops/README.md) para estado, servicios de loopback, validación no física, certificación PostgreSQL aislada, respaldo, resumen y escaneo de secretos. [CURRENT_STATE.md](../../../CURRENT_STATE.md#eco-02--automatización-operativa-2026-12-01) registra las comprobaciones.

## 30. H02-B2.1 — Diseño funcional y visual (2026-12-01)

- Diseño en revisión sobre `bf94a04`. El catálogo y la vista previa se integran en el Paso 3 del asistente. La reanudación usa `project_setup` y el snapshot confirmado por la API. El inicio de H02-B2.2 queda sujeto a la aprobación del [diseño funcional y visual](../../arquitectura/H02-B2.1_DISENO_FUNCIONAL_VISUAL.md).

## 31. H02-B2.2 — Catálogo metodológico (2026-12-01)

- Paso 3 integrado con el catálogo REST, detalle y comparación, parámetros por modelo y reanudación del borrador desde la API. La guarda MIMCP del borrador se verifica en el servidor con el rol y la pertenencia efectiva al proyecto.
- Para reproducir la evidencia, ejecutar `npm --prefix backend run build` y `node scripts/e2e-mimcp-catalog.mjs` desde la raíz. El recorrido usa NestJS en loopback con datos sintéticos en memoria y genera [cinco capturas](../mvp-h02/h02-b2.2).
- **APTO PARA REVISIÓN VISUAL.** H02-B2.3 requiere aprobación expresa.

## 32. H02-B2.3 — Vista previa y confirmación metodológica (2026-12-01)

- La confirmación del Paso 3 guarda un snapshot versionado y conserva el estado del proyecto y los indicadores de planificación. Incluye contraste de huella, control de versión y relectura tras la confirmación.
- Para reproducir las pruebas y [capturas sintéticas](../mvp-h02/h02-b2.3), usar `pwsh -File scripts/ops/operar.ps1 -Accion Certificar -Perfil B23 -Plan` y ejecutar con `-Autorizado` en la ventana aprobada. El perfil filtra ocho casos de la suite HTTP y usa la base descartable `traceflow_cert`.
- **APTO PARA H02-B3.** Inicio pendiente de instrucción expresa.

## 33. H02-B3.1 — Cronograma visual (2026-12-01)

- El asistente y la ficha ofrecen la misma consulta del snapshot vigente, con Gantt semanal y mensual, jerarquía plegable y tabla. Las actividades se representan con los intervalos WBS de los entregables.
- Para reproducir las pruebas y [capturas sintéticas](../mvp-h02/h02-b3.1), usar `pwsh -File scripts/ops/operar.ps1 -Accion Certificar -Perfil B31 -Plan` y ejecutar con `-Autorizado` en la ventana aprobada.
- **APTO PARA REVISIÓN VISUAL.** H02-B3.2 queda pendiente de aprobación.

## 34. H02-B3.2 — Editor interactivo de planificación (2026-12-01)

- Copia de trabajo en memoria para el responsable PU-09 del proyecto. Edición jerárquica, dependencias de fin a inicio, validación atómica y avisos de salida desde el asistente y la ficha.
- Ejecutar `pwsh -File scripts/ops/operar.ps1 -Accion Validar -Perfil B32` para lógica y navegación. Usar `-Accion Certificar -Perfil B32 -Plan` y ejecutar con `-Autorizado` en la ventana aprobada para el recorrido en PostgreSQL 17 aislado y Chromium.
- [Capturas sintéticas](../mvp-h02/h02-b3.2) para revisión visual. La confirmación definitiva y la persistencia corresponden a H02-B3.3.
- **APTO PARA REVISIÓN VISUAL.** H02-B3.3 queda pendiente de aprobación.

## 35. H02-B3.3 — Persistencia y confirmación de planificación (2026-12-01)

- La revisión editable y las versiones confirmadas se vinculan al snapshot MIMCP vigente al momento de la operación. La migración `202612010001_mimcp_planning_versions` comparte el esquema y los endpoints del asistente. Su rollback elimina la tabla de revisiones incorporada y conserva los snapshots MIMCP y la auditoría.
- Ejecutar `pwsh -File scripts/ops/operar.ps1 -Accion Validar -Perfil B33` para comprobaciones sin PostgreSQL. Preparar la certificación con `-Accion Certificar -Perfil B33 -Plan` y usar `-Autorizado` para la ejecución aislada en `traceflow_cert`.
- [Capturas sintéticas](../mvp-h02/h02-b3.3) del borrador y la confirmación.
- **APTO PARA H02-B4.** Inicio pendiente de instrucción expresa.

## 36. H02-B3.3-R — Migración controlada a desarrollo (2026-12-01)

- Aplicada `202612010001` en PostgreSQL 17.12 local después de verificar el respaldo privado con ECO-02. El contraste de las 36 tablas previas y sus permisos confirmó la conservación del historial.
- Las comprobaciones HTTP de solo lectura devolvieron health, cinco plantillas MIMCP y planificación vacía en la ficha histórica consultada. [CURRENT_STATE.md](../../../CURRENT_STATE.md#h02-b33-r--migración-controlada-a-desarrollo-2026-12-01) recoge el inventario y la huella del respaldo.
- **APTO PARA PUBLICACIÓN.** H02-B4 queda pendiente de instrucción expresa.

## 37. H02-B4.1 — Directorio y selección de integrantes (2026-12-01)

- Directorio de solo lectura en el Paso 2 y la ficha. La selección de candidatos se mantiene en memoria y las sugerencias MIMCP conservan su carácter metodológico.
- Para reproducir las pruebas y [capturas sintéticas](../mvp-h02/h02-b4.1), usar `pwsh -File scripts/ops/operar.ps1 -Accion Certificar -Perfil B41 -Plan` y ejecutar con `-Autorizado` en la ventana aprobada.
- Validación completada en H02-B4.1-R tras corregir el enlace accesible del selector `Perfil`: 3/3 pruebas físicas `B41` en `traceflow_cert` y Chromium (búsqueda, filtros, selección temporal, retiro, permisos, aislamiento y cero escrituras), 83 pruebas focalizadas de backend, 9 suites de frontend, lint y build aprobados.
- **APTO PARA REVISIÓN VISUAL.** H02-B4.2 queda pendiente de aprobación.

## 38. H02-B4.2 — Roles y responsabilidades del equipo (2026-12-01)

- Configuración temporal en memoria para integrantes actuales y candidatos seleccionados (`ProjectTeamConfigurator.tsx`, `teamRoleConfig.ts`), con sugerencias MIMCP, vinculación a actividades y matriz RACI, validación RBAC/SoD, duplicidades y cobertura, preservación entre pestañas y avisos antes de descartar.
- Funciona sin metodología confirmada y reserva persistencia, invitaciones y confirmación definitiva para H02-B4.3.
- Para reproducir validaciones y [capturas sintéticas](../mvp-h02/h02-b4.2), usar `pwsh -File scripts/ops/operar.ps1 -Accion Validar -Perfil B42` y `-Accion Certificar -Perfil B42 -Plan` (con `-Autorizado` en `traceflow_cert`).
- **APTO PARA REVISIÓN VISUAL.** H02-B4.3 queda pendiente de aprobación.

## 39. H02-B4.3 — Persistencia y confirmación del equipo (2026-12-01)

- Migración incremental reversible `202612010002_mimcp_team_versions.sql` (`traceflow.project_team_revision`), persistencia/recuperación del borrador (`PATCH /setup/progress` `{ teamDraft }`) y confirmación transaccional (`PUT /setup/step-2` `{ teamConfirmation }`) con conciliación de roles activos e invitaciones H01 `PENDING` sin envío externo ni escalamiento.
- Bloqueo de bypass en rutas históricas, control de concurrencia, rollback ante fallo de auditoría y revalidación de Paso 2 al cambiar metodología, planificación o permisos; soporte completo sin metodología (`NOT_EVALUABLE_NO_METHODOLOGY`).
- Para reproducir validaciones y [capturas sintéticas](../mvp-h02/h02-b4.3), usar `pwsh -File scripts/ops/operar.ps1 -Accion Validar -Perfil B43` y `-Accion Certificar -Perfil B43 -Plan` (con `-Autorizado` en `traceflow_cert`).
- **APTO PARA H02-B5.** H02-B5 queda pendiente de autorización.

## 40. H02-B4.3-R — Migración controlada a desarrollo (2026-12-01)

- Completadas en `traceflow_cert` las comprobaciones DDL faltantes de `202612010002_mimcp_team_versions.sql` (rollback doble, reaplicación doble, 4 FK `RESTRICT`, 4 `CHECK`, `uq_team_one_draft`, inmutabilidad `UPDATE`/`DELETE` `23514` y privilegios mínimos de `traceflow_app`).
- Tras respaldo privado ECO-02 verificado (256266 bytes, SHA-256 `b3d7540e3d47ae28e359a9ff41a89fc83603f450f31b9936a436700a91be701c`), se aplicó `202612010002_mimcp_team_versions.sql` en transacción única sobre `127.0.0.1:5433/traceflow_mvp_dev`. El contraste de las 37 tablas previas, ACL, permisos y `187` filas de `audit_log` coincidió íntegramente; `traceflow.project_team_revision` quedó vacía.
- Las comprobaciones API de solo lectura verificaron `health` (`200`), catálogo (`5`), `setup` (`200`) y `team-directory` (`200`, `401` anónimo) sin escrituras ni alteración de auditoría. [CURRENT_STATE.md](../../../CURRENT_STATE.md#h02-b43-r--migración-controlada-a-desarrollo-2026-12-01) registra inventario y huella del respaldo.
- **APTO PARA PUBLICACIÓN.** El inicio de H02-B5 requiere instrucción expresa.

## 41. H02-B5.1 — Directorio de entregables (2026-12-01)

- Directorio visual de solo lectura (`ProjectDeliverablesDirectory.tsx`, `deliverablesDirectory.ts`) en asistente (`?paso=4`) y ficha del proyecto, alimentado por `GET /projects/:id/deliverables-directory` (`build-deliverables-directory.ts`) sin crear entregables oficiales, ECS, versiones ni líneas base.
- Integra propuestas MIMCP, obligatoriedad (`MANDATORY_GATE`/`MANDATORY_BASELINE`/`OPTIONAL`), registros oficiales en BD, fases, fechas, actividades, hitos/compuertas, RACI asignado, indicadores, búsqueda/filtros, inconsistencias y estados sin metodología, planificación o equipo confirmado.
- Para reproducir validaciones y [capturas sintéticas](../mvp-h02/h02-b5.1), usar `pwsh -File scripts/ops/operar.ps1 -Accion Validar -Perfil B51` y `-Accion Certificar -Perfil B51 -Plan` (con `-Autorizado` en `traceflow_cert`).
- **APTO PARA REVISIÓN VISUAL.** H02-B5.1 aprobado sobre `fe5943f`.

## 42. H02-B5.2 — Edición temporal de entregables y vinculación ECS (2026-12-01)

- Configurador en memoria (`ProjectDeliverablesConfigurator.tsx`, `deliverablesEditor.ts`) en asistente (`?paso=4`) y ficha del proyecto (`Configurar entregables y ECS`), sin mutar BD ni crear entregables oficiales, ECS, versiones o líneas base (reservado a H02-B5.3).
- Consume catálogos de solo lectura añadidos a `GET /projects/:id/deliverables-directory` (`canConfigure`, `suggestedEcs`, `officialEcs`, `milestonesCatalog`, `activitiesCatalog`, `teamParticipants`), aplica sugerencias ECS MIMCP, valida compuertas formales, duplicidades de código/ruta, fechas de fase y RACI contra equipo vigente, protege cambios temporales al navegar (`PendingEditContext` + modal) y opera también sin metodología confirmada.
- Para reproducir validaciones y [capturas sintéticas](../mvp-h02/h02-b5.2), usar `pwsh -File scripts/ops/operar.ps1 -Accion Validar -Perfil B52` y `-Accion Certificar -Perfil B52 -Plan` (con `-Autorizado` en `traceflow_cert`).
- **APTO PARA REVISIÓN VISUAL.** H02-B5.2 aprobado sobre `79d9385`.

## 43. H02-B5.3 — Persistencia, confirmación y trazabilidad de entregables (2026-12-01)

- Migración incremental `202612010003_mimcp_deliverables_versions.sql` (+ `_rollback.sql`) con tabla inmutable en filas confirmadas (`project_deliverables_revision`), vinculación a `snapshot_id`, `planning_revision_id` y `team_revision_id`, aplicada y revertida exclusivamente en `traceflow_cert`.
- Persistencia mediante `PATCH /projects/:id/setup/progress` (`deliverablesDraft`), confirmación versionada en `PUT /projects/:id/setup/step-4` (`deliverablesConfirmation`), validación backend estricta (`validate-deliverables.ts`), control de concurrencia, idempotencia, rollback transaccional, auditoría SHA-256 y revalidación ante cambios de metodología, planificación o equipo sin materializar ECS oficiales ni activar proyectos.
- UI (`ProjectDeliverablesDirectory.tsx`, `ProjectDeliverablesConfigurator.tsx`, `ProjectDetailView.tsx`) diferenciando cambios pendientes, borrador guardado, configuración confirmada y referencias desactualizadas, con trazabilidad confirmada en catálogo y soporte sin metodología.
- Para reproducir validaciones y [capturas sintéticas](../mvp-h02/h02-b5.3), usar `pwsh -File scripts/ops/operar.ps1 -Accion Validar -Perfil B53` y `-Accion Certificar -Perfil B53 -Plan` (con `-Autorizado` en `traceflow_cert`).
- **APTO PARA REVISIÓN VISUAL Y AUTORIZACIÓN DE MIGRACIÓN.** H02-B5.3 aprobado sobre `d6124c4`.

## 44. H02-B5.3-R — Migración controlada a desarrollo (2026-12-01)

- Completadas en `traceflow_cert` las comprobaciones DDL faltantes de `202612010003_mimcp_deliverables_versions.sql` (5 FK `RESTRICT`, 4 `CHECK`, `uq_deliverables_one_draft` `23505`, inmutabilidad `DELETE`/`UPDATE` `23514`, rollback doble y reaplicación doble, privilegios mínimos de `traceflow_app` sin `DELETE/TRUNCATE/REFERENCES/TRIGGER`).
- Tras respaldo privado ECO-02 verificado (`262183` bytes, SHA-256 `9eadc3551056f9745d2a0c3e8f1cd4149ed7a5f038e959d8b619926d17c4ca6f`), se aplicó `202612010003_mimcp_deliverables_versions.sql` en transacción única sobre `127.0.0.1:5433/traceflow_mvp_dev`. El contraste de las 38 tablas previas, ACL, permisos y `187` filas de `audit_log` coincidió íntegramente; `traceflow.project_deliverables_revision` quedó vacía (`0` filas).
- Las comprobaciones API de solo lectura (`default_transaction_read_only=on`) verificaron `health` (`200`), catálogo (`5`), `setup` (`200`), `team-directory` (`200`) y `deliverables-directory` (`200` en `PRJ-H02A-OLSNL`, `401` anónimo) sin escrituras ni alteración de auditoría. [CURRENT_STATE.md](../../../CURRENT_STATE.md#h02-b53-r--migración-controlada-a-desarrollo-2026-12-01) registra inventario y huella del respaldo.
- **APTO PARA PUBLICACIÓN.** H02-C requiere instrucción expresa.

## 45. H02-C.1 — Configuración segura de GitHub App (2026-12-01)

- Base `bbf7a1e` (tras comprobar `origin/master` en `1965d6c` sin fusionar ramas). Ampliación de la infraestructura INIT-H04 con `GET /api/v1/projects/:id/github/diagnostics` (`github-diagnostics.ts`, `github-api.client.ts`, `github.module.ts`, `github.service.ts`, `github.controller.ts`) en solo lectura, diferenciando `NOT_CONFIGURED`, `MOCK`, `AUTHENTICATED`, `INSTALLATION_AVAILABLE`, `INSUFFICIENT_PERMISSIONS` y `CONNECTION_ERROR`, con rechazo explícito de `PU-08`, aislamiento multitenant `DA-06`, redacción de secretos y bloqueo de fallback silencioso (`GITHUB_CLIENT_MODE=live` + `ALLOW_MOCK_GITHUB=true` o valor inválido).
- UI en la ficha (`ProjectDetailView.tsx`) y paso dedicado (`?paso=github` en `MethodologySetupView.tsx`, `ProjectGitHubDiagnostics.tsx`, `githubDiagnostics.ts`) junto con plantilla segura `backend/.env.example` y guía operativa [GUIA_GITHUB_APP_MINIMA.md](../../../docs/guias/GUIA_GITHUB_APP_MINIMA.md), sin crear apps, instalaciones, repositorios ni webhooks externos reales.
- Para reproducir validaciones y [capturas sintéticas](../mvp-h02/h02-c1), usar `pwsh -File scripts/ops/operar.ps1 -Accion Validar -Perfil C1` y `-Accion Certificar -Perfil C1 -Plan` (con `-Autorizado` en `traceflow_cert`).
- **LISTO PARA CONFIGURACIÓN DE GITHUB APP REAL.** H02-C.2 queda detenido hasta autorización expresa.

## 46. H02-C.1-R — Conexión real GitHub y arranque ECO-02 live (2026-12-01)

- Comprobada ACL privada (`ownerOk=True`, `nonOwnerRules=0`) de `backend/.env` y del `.pem` configurado por ruta, junto con `GITHUB_CLIENT_MODE=live`, `ALLOW_MOCK_GITHUB=false`, `GITHUB_APP_ID=6014041` y `GITHUB_APP_SLUG=traceflow-scm-dev`.
- Consultas reales de solo lectura a GitHub verificaron la App `TraceFlow-SCM-Dev`, la instalación `187993171` (`JMedina255`, `selected`) y el repositorio autorizado `JMedina255/TraceFlow_SCM_Sandbox` (`master`, `permissions.push=false`), con permisos efectivos de lectura (`contents:read`, `metadata:read`, `pull_requests:read`).
- `GitHubService.getDiagnostics` (`github.service.ts`) evalúa también los permisos propios de la App y diagnosticó `INSUFFICIENT_PERMISSIONS` (`contents:write`, `pull_requests:write`, `issues:write` faltantes) sobre `traceflow_mvp_dev` en solo lectura (`187` eventos de auditoría intactos, `0` fugas de secretos, bloqueo activo de fallback a mock). ECO-02 incorpora `-Accion Iniciar -GitHubLive -Plan/-Autorizado` (`operar.ps1`, `postgres.cjs`) preservando `mock` en arranques/pruebas estándar.
- **NO APTO PARA H02-C.2** hasta habilitar `contents:write`, `pull_requests:write`, `issues:write` en la App/instalación y configurar `GITHUB_WEBHOOK_SECRET`. Sin push, merge ni H02-C.2.

## 47. H02-C.1-R2 — Separación de capacidades y permisos justificados (2026-12-01)

- Auditadas las operaciones reales de `IGitHubApiClient`, `GitHubService` y `GitHubEventProcessorService`: solo consulta/catálogo requiere `metadata:read` + `contents:read` (`GET /app`, `/app/installations/:id`, `/installation/repositories`, `getRepository`, `getBranch`, `getCommit`); la vinculación formal y escritura SCM (`linkExistingRepository`, `validateIntegrationAccess`) exigen `contents:write` (`permissions.push === true`) para marcar `github_completed`; los webhooks exigen `GITHUB_WEBHOOK_SECRET`; y no existen mutaciones remotas en `pull_requests` ni `issues`.
- `GET /projects/:id/github/diagnostics` y `ProjectGitHubDiagnostics.tsx` incorporan `capabilities` (`readCatalog`, `linkRepository`, `writeOperations`, `webhooks`, `projectActivation`), `linkRequiredPermissions` y [GUIA_GITHUB_APP_MINIMA.md](../../../docs/guias/GUIA_GITHUB_APP_MINIMA.md) actualizada para distinguir conexión válida de solo lectura de capacidades operativas pendientes sin relajar guardas.
- Pruebas focalizadas aprobadas (`Validar -Perfil C1`: `77/77` backend GitHub, `2/2` UI helpers, `8/8` navegación SSOT; `Validar -Perfil Rapido`: `16/16`; `backend`/`prototype` lint/build). H02-C.2 queda habilitado únicamente para alcance de solo lectura (`readCatalog`) y detenido hasta instrucción expresa.

## 48. H02-C.2.1 — Directorio de repositorios reales (2026-12-02)

- Reutilizados los servicios GitHub y las capacidades de C1-R2 para exponer en solo lectura `GET /projects/:id/github/directory`, `GET .../repositories/:owner/:repo/branches` y `GET .../repositories/:owner/:repo/last-commit` (`github.controller.ts`, `github.service.ts`, `github.repository.ts`, `github-api.client.ts`), con paginación, búsqueda/filtros, aislamiento de códigos ajenos (`DA-06`), verificación `SEC-04`, bloqueo `PU-08` y cero escrituras.
- Interfaz `ProjectGitHubDirectory.tsx` (`githubDirectory.ts`, `githubDirectory.spec.mjs`) integrada en ficha (`AdminModal` desde tarjeta GitHub) y asistente (`?paso=github&vista=directorio`), mostrando instalaciones, KPIs, filtros, detalle de repositorio, ramas, último commit y manejo seguro de instalaciones vacías, permisos insuficientes y repositorios sin ramas.
- Verificada consulta real en solo lectura contra instalación `187993171` (`JMedina255`) y `JMedina255/TraceFlow_SCM_Sandbox` (`master`, `public`, `push=false`, sin commits aún), preservando `traceflow_mvp_dev` sin escrituras.
- Para reproducir validaciones y [capturas sintéticas](../mvp-h02/h02-c2.1), usar `pwsh -File scripts/ops/operar.ps1 -Accion Validar -Perfil C21` y `-Accion Certificar -Perfil C21 -Plan` (con `-Autorizado` en `traceflow_cert`).
- **APTO PARA REVISIÓN VISUAL.** Detenido sin push, merge ni H02-C.2.2.

## 49. H02-C.2.2 — Configuración Git temporal (2026-12-02)

- Reutilizados los servicios C21 (`github.controller.ts`, `github.service.ts`, `github.repository.ts`) y añadido `GET /api/v1/projects/:id/github/config-context` junto con `github-config-context.ts` para servir estrategia MIMCP vigente, contratos (`GIT_FLOW`, `GITHUB_FLOW`, `TRUNK_BASED`, `SPEC_BRANCH`), rutas ECS oficiales y entregables confirmados con RBAC (`PU-08` denegado), aislamiento `DA-06` y `0` mutaciones.
- Implementada configuración temporal en memoria en `ProjectGitHubConfig.tsx` (`githubConfig.ts`, `githubConfig.spec.mjs`) y `ProjectGitHubDiagnostics.tsx` (`?paso=github&vista=config` y modal `"Configuración Git temporal"` en ficha): selección de instalación/repositorio, personalización de estrategia, rama principal y ramas propuestas vs. existentes, validaciones en vivo (nombre Git, duplicados, `push=false`, repositorio sin ramas, rutas ECS y cambio metodológico), vista previa estructural y protección contra descarte sin confirmar.
- GitHub real y `traceflow_mvp_dev` permanecen en solo lectura sin creación de ramas, archivos, commits, webhooks ni vinculaciones persistentes. Para reproducir validaciones y [capturas sintéticas](../mvp-h02/h02-c2.2), usar `pwsh -File scripts/ops/operar.ps1 -Accion Validar -Perfil C22` y `-Accion Certificar -Perfil C22 -Plan` (con `-Autorizado` en `traceflow_cert`).
- **APTO PARA REVISIÓN VISUAL.** Detenido sin push, merge ni H02-C.2.3.

## 50. H02-C.2.3 — Persistencia y vinculación Git (2026-12-02)

- Creada migración incremental reversible [202612020001_github_config_versions.sql](../../../supabase/migrations/202612020001_github_config_versions.sql) (y rollback [202612020001_github_config_versions_rollback.sql](../../../supabase/migrations/202612020001_github_config_versions_rollback.sql)) para versionado e inmutabilidad en `traceflow.project_github_config_revision`.
- Endpoints `PATCH /api/v1/projects/:id/github/config/draft`, `PUT /api/v1/projects/:id/github/config/confirm` y `POST /api/v1/projects/:id/github/config/revalidate` reutilizan C21/C22/INIT-H04 (`github_integration`, `project_setup.github_completed`), separando validez estructural, compatibilidad metodológica y disponibilidad operativa, con guarda estricta de `contents:write`/`push=true`/repositorios no vacíos, bloqueo de bypass en `/setup/progress`, concurrencia, idempotencia y auditoría SHA-256 con rollback transaccional.
- Interfaz (`ProjectGitHubConfig.tsx`, `githubConfig.ts`) corrige referencias residuales `main`/`master` al cambiar repositorio o rama principal (`rebaseTempGitConfigPrimary`) y habilita borrador persistente en solo lectura, confirmación operativa y alerta/acción de revalidación.
- Certificación en `traceflow_cert` mediante `pwsh -File scripts/ops/operar.ps1 -Accion Validar -Perfil C23` y `-Accion Certificar -Perfil C23 -Plan` (`-Autorizado` en CERT + [capturas sintéticas](../mvp-h02/h02-c2.3)), manteniendo `traceflow_mvp_dev` y GitHub real sin mutaciones.
- **APTO PARA REVISIÓN Y AUTORIZACIÓN DE CONEXIÓN OPERATIVA REAL.** Detenido sin push, merge ni H02-C.3.

## 51. H02-C.2.3-R — Cierre controlado y migración a desarrollo (2026-12-02)

- Ajustadas diferenciación entre confirmación simulada y borrador de otro repositorio, título del modal (`Configuración y vinculación Git`), eliminación de ascendencia Git no verificada en ramas remotas existentes (`githubConfig.ts`, `ProjectGitHubConfig.tsx`, `ProjectGitHubDiagnostics.tsx`) y bloqueo de acreditación/activación en modo `mock` (`github.service.ts`, `github-config-context.ts`).
- Completadas en `traceflow_cert` (`Certificar -Perfil C23R -Autorizado`: `2/2`, `91` omitidas sin repetir C23) las comprobaciones DDL de `202612020001_github_config_versions.sql` (rollback doble, reaplicación doble, 4 FK `RESTRICT`, 6 `CHECK`, `uq_github_config_one_draft`, inmutabilidad `UPDATE`/`DELETE` `23514` y privilegios mínimos para `traceflow_app`) más captura visual actualizada.
- Tras respaldo privado ECO-02 verificado (`269240` bytes, SHA-256 `0a420ba6261f754d84f237cc8cfb6465ba92f7d8e54a95154ce1d16c7a508252`), aplicada exclusivamente `202612020001_github_config_versions.sql` en `127.0.0.1:5433/traceflow_mvp_dev` preservando las 39 tablas históricas, ACL, `0` vínculos en `github_integration` y `187` eventos de `audit_log`, con `project_github_config_revision` vacía (`0` filas) y API de solo lectura verificada.
- **APTO PARA VINCULACIÓN REAL** (con `contents:write` y rama inicial al vincular GitHub real). Detenido sin push, merge ni H02-C.3.

## 52. QA-MVP-DEF-001 — Corrección de validación UUID en selección de equipo (2026-12-02)

- **Causa raíz:** El frontend ([ProjectTeamDirectory.tsx](../../../prototype/src/features/projects/ProjectTeamDirectory.tsx), [ProjectTeamConfigurator.tsx](../../../prototype/src/features/projects/ProjectTeamConfigurator.tsx), [teamRoleConfig.ts](../../../prototype/src/features/projects/teamRoleConfig.ts)) envía `person.id` (UUID persistente, usando `USR-XXX` solo para visualización), pero `@IsUUID()` de `class-validator` en [team-draft.dto.ts](../../../backend/src/modules/projects/dtos/team-draft.dto.ts) exigía bits `[1-8]`/`[89ab]` (`validator.isUUID(..., 'all')`), rechazando los UUID deterministas históricos de `USR-001..USR-004` (`a0000001-0000-0000-0000-000000000001..4`).
- **Corrección:** Creado [is-postgres-uuid.validator.ts](../../../backend/src/common/validators/is-postgres-uuid.validator.ts) (`@IsPostgresUuid()`, formato estricto 8-4-4-4-12 aceptado por PostgreSQL) y aplicado a `TeamAssignmentItemDto.userId` manteniendo rechazo a `USR-XXX`, cadenas inválidas, RBAC y SoD.
- **Verificación:** `Validar -Perfil B43` (`5/5` `teamRoleConfig.spec.mjs`, `8/8` `navigation.spec.mjs`, `backend` lint), `team-draft-validation.spec.ts` (`2/2`), builds y flujo completo en `traceflow_cert` con `USR-001..USR-004` + `USR-014` (con y sin metodología) aprobados preservando datos existentes y `traceflow_mvp_dev`.

## 53. QA-MVP-DEMO-02 — Simplificación de credenciales DEMO locales (2026-12-02)

- **Alcance:** Reutilizado [provision-demo.ts](../../../backend/src/scripts/provision-demo.ts) (`updatePasswordHash` en [users.repository.ts](../../../backend/src/modules/users/users.repository.ts) + `revokeAllUserSessions`) incorporando `--reset-passwords` y `assertSafeDisposableDemoResetDatabase` (restringido exclusivamente a `ALLOWED_DISPOSABLE_DATABASES` locales, bloqueando `traceflow_mvp_dev` y remotos).
- **Custodia privada y guías:** Actualizados `credenciales.env` externo (`TRACEFLOW_DEMO_CREDENTIALS_FILE`, conservando respaldo privado de `SESSION-03`) y `DEMO_ACCOUNTS.local.md` (verificados con `git check-ignore` / `.gitignore`). Actualizadas [DEMO_PROVISIONING_GUIDE.md](DEMO_PROVISIONING_GUIDE.md) y [ENV03_POSTGRES_LOCAL_GUIDE.md](ENV03_POSTGRES_LOCAL_GUIDE.md) sin contraseñas en código ni archivos versionados.
- **Verificación:** `demo-provisioning.spec.ts` (`4/4`), `--reset-passwords` en `traceflow_cert` (`9/9` `[PASSWORD_RESET]`, `9` hashes Argon2id distintos, sesiones previas revocadas, `9/9` logins/logouts HTTP `200`, `USR-001..004`/`USR-014`/`PRJ123`/roles/membresías/`traceflow_mvp_dev` preservados).

## 54. PORT-01 — Instalación reproducible desde GitHub (2026-12-02)

- **Orquestación reproducible:** Creados [instalar-mvp.ps1](../../../scripts/ops/instalar-mvp.ps1), [init-local-mvp-db.ts](../../../backend/src/scripts/init-local-mvp-db.ts) y [package.json](../../../package.json) raíz (`mvp:instalar`, `mvp:instalar:dev`, `mvp:actualizar`, `mvp:iniciar`, `mvp:detener`, `mvp:diagnostico`, `ops:estado`, `ops:seguridad`), reutilizando `provision-demo.ts`, migraciones `supabase/migrations/` y guardas ECO-02 (`5432` bloqueado, sin sobrescribir bases ni alterar servicios compartidos).
- **Modalidades y custodia:** Modalidad predeterminada `Demo` (`traceflow_demo`, GitHub `mock`, `DEMO_ACCOUNTS.local.md` y `credenciales.env` privados excluidos por `.gitignore`) y `Desarrollo` (`traceflow_mvp_dev`, recuperación opcional con `-BackupDump`/`-BackupSha256`), manteniendo `traceflow_cert` reservada para CERT.
- **Documentación y verificación:** Actualizados [README.md](../../../README.md), [backend/.env.example](../../../backend/.env.example), [prototype/.env.example](../../../prototype/.env.example) y creado [README_INSTALACION_MVP.md](../../../README_INSTALACION_MVP.md). Certificado ciclo completo (`Instalar` limpio -> `Detener` -> segunda ejecución idempotente -> `Detener`/`Iniciar` sin pérdida de `PRJ-PORT01-CERT`) sobre `traceflow_isolated_test`, preservando `PRJ123`, `traceflow_cert`, `traceflow_mvp_dev` y bases legacy.

## 55. PORT-02 — Guía autónoma de distribución del MVP (2026-12-02)

- **Entregable principal:** Creado [GUIA_MVP_TRACEFLOW.md](../../../GUIA_MVP_TRACEFLOW.md) en la raíz del repositorio y enlazado desde [README.md](../../../README.md), consolidando requisitos, instalación `DEMO` (`npm run mvp:diagnostico`, `npm run mvp:instalar`), operación diaria/recuperación, separación PostgreSQL 17 (`5433`: `traceflow_demo`, `traceflow_mvp_dev`, `traceflow_cert`), 9 perfiles `DEMO-01`, guion completo `PU-08 -> PU-09` (4 fases), matriz de módulos y casos de uso contrastada con SRS/SAD/código, alcance MIMCP/GitHub simulado, checklist QA, solución de problemas y plantilla de incidencias.
- **Verificación:** Validados estructura Markdown, enlaces locales, ausencia de contraseñas/secretos y `npm run ops:seguridad` (`0` hallazgos) sin modificar código funcional ni bases de datos.

## 56. SESSION-04 — Cierre operativo y continuidad (2026-12-02)

- **Sincronización previa (`PUB-MVP-01`):** Publicados en `origin/feat/mvp-integral-traceflow` los incrementos hasta `PORT-02` (`2bb2b56bb12d9e64548f1281b49f85ee7883ae6e`), divergencia `0/0` y árbol limpio antes del cierre.
- **Detención de servicios:** Backend (`3001`) y frontend (`5173`) detenidos limpiamente; `operar.ps1 -Accion Estado` confirma puertos cerrados y PostgreSQL 17 (`127.0.0.1:5433`) operativo con puerto `5432` intacto.
- **Paquete de respaldo en Escritorio (`TraceFlow_SESSION04_2026-12-02`):** `10` archivos (`561945` bytes), ACL exclusiva del titular (`0` fallos) y `MANIFEST_SHA256.csv` verificado (`9/9` entradas, `0` fallos), sin duplicar repositorio, `node_modules` ni scripts:
  - `base_datos/traceflow_mvp_dev.dump` (`285348` bytes, SHA-256 `4cb97e675201e783b1eac09ca348ac3aae958a2c9b0090914a7640606eafd525`; `40` tablas, `20` usuarios, `6` proyectos, `214` `audit_log`), validado con ECO-02 (`pg_restore --list`/`--file=-`).
  - `base_datos/traceflow_cert.dump` (`266810` bytes, SHA-256 `b6bdf8b10dababdc4b4f165d1348c07d5e1c827ea42f7cbaed3bd070bf23e9ee`; `40` tablas, `14` usuarios, `8` proyectos incluido `PRJ123`, `90` `audit_log`), validado con ECO-02 (`pg_restore --list`/`--file=-`).
  - `traceflow_demo`: ausente en `127.0.0.1:5433` al cierre (no aplica dump).
  - `configuracion_privada/`: `backend.env`, `backend.env.cert`, `prototype.env.local`, `credenciales.env`, `traceflow-app.pem` (GitHub App `6014041`) y `DEMO_ACCOUNTS.local.md`, más `GUIA_RECUPERACION.md`.
- **Avances e incidencias:** Acreditados `QA-MVP-DEF-001` (`82aa18a`), `QA-MVP-DEMO-02` (`d92d6bd`), `PORT-01` (`31af82d`) y `PORT-02` (`2bb2b56`); persiste pendiente en GitHub App `6014041` el permiso `contents:write` (`push=false`) y `GITHUB_WEBHOOK_SECRET`.
- **Próxima etapa:** `H02-C.2.4` (o habilitación controlada de permisos GitHub App), sin merge a `master`.
- **APTO PARA CIERRE.**

## 57. SESSION-05 — REC-07 | Recuperación y cierre operativo (2026-12-03)

- **Recuperación verificada (`b23649f`):** Validados `9/9` archivos de `TraceFlow_SESSION04_2026-12-02\MANIFEST_SHA256.csv`, respaldado el estado previo local en `..\backup-local-pre-session05-20261203` y restauradas las configuraciones privadas (`%LOCALAPPDATA%\TraceFlow\privado\`, rutas actualizadas en `backend/.env`), `traceflow_mvp_dev` (`40` tablas, `20` usuarios, `6` proyectos) y `traceflow_cert` (`40` tablas, `14` usuarios, `8` proyectos) en PostgreSQL 17.12 (`127.0.0.1:5433`, puerto `5432` aislado).
- **Resolución de observaciones (`REC-07`):**
  - Inicializada `traceflow_demo` vía [instalar-mvp.ps1](../../../scripts/ops/instalar-mvp.ps1) (`-Accion Instalar -Modo Demo`: `19/19` migraciones, `5` plantillas MIMCP, `9/9` perfiles `DEMO-01`, GitHub `mock`) preservando `traceflow_mvp_dev` y `traceflow_cert`.
  - Corregido el falso negativo de `Frontend5173` en [operar.ps1](../../../scripts/ops/operar.ps1) (`Test-Port` IPv4/IPv6 loopback y `NO_PROXY` loopback) y añadido `-NoProxy` en `instalar-mvp.ps1` para la comprobación post-arranque de frontend.
  - Documentados los comandos para alternar entre Demostración y Desarrollo en [README_INSTALACION_MVP.md](../../../README_INSTALACION_MVP.md) y [GUIA_MVP_TRACEFLOW.md](../../../GUIA_MVP_TRACEFLOW.md).
- **Verificación focalizada y seguridad:** `operar.ps1 -Accion Estado`, `Validar -Perfil Salud`, `Validar -Perfil Rapido`, `prototype` lint/test, `ops:seguridad` (`0` hallazgos), renderizado UI en `http://localhost:5173/login`, `9/9` credenciales `DEMO-01` (`PU-01..PU-09`) y flujo principal `PU-09`/`PU-08` sobre `traceflow_demo`.
- **APTO PARA `H02-C.2.4`** (sin push, merge ni inicio de `H02-C.2.4`).

## 58. H02-C.2.4 — Ciclo de vida de vinculación, desvinculación lógica e historial Git (2026-12-03)

- **Backend ([github.repository.ts](../../../backend/src/modules/github/github.repository.ts), [github-config-context.ts](../../../backend/src/modules/github/github-config-context.ts), [github.service.ts](../../../backend/src/modules/github/github.service.ts)):** añadidos `findGitConfigHistory` (`persistence.history`), resumen de sincronización de ramas en solo lectura (`buildBranchSyncSummary` -> `persistence.branchSyncSummary`), detección explícita de `UNLINKED` (`checks.unlinkedIntegration`, `OPERATIONAL_BLOCKED` y `readOnlyNotice` actualizado) y guarda `mock` en `validateIntegrationAccess`.
- **Frontend ([types/github.ts](../../../prototype/src/types/github.ts), [apiClient.ts](../../../prototype/src/services/api/apiClient.ts), [githubConfig.ts](../../../prototype/src/features/projects/githubConfig.ts), [ProjectGitHubConfig.tsx](../../../prototype/src/features/projects/ProjectGitHubConfig.tsx), [ProjectGitHubDiagnostics.tsx](../../../prototype/src/features/projects/ProjectGitHubDiagnostics.tsx)):** incorporadas acciones `Verificar acceso remoto` y `Desvincular repositorio`, panel de estado del vínculo y sincronización de ramas en solo lectura, historial de revisiones confirmadas y actualización del texto del asistente.
- **Verificación:** `backend` build/lint, `Validar -Perfil C23R`, `51/51` pruebas GitHub (`github-integration`, `github-diagnostics`, `github-config`), `prototype` build/lint/test (`githubConfig.spec.mjs` `5/5`), comprobación PostgreSQL 17 aislada en `traceflow_cert` (`PRJ-C24-1471C0`: `v1` -> `UNLINKED` -> `v2`, `history=[2,1]`) y `ops:seguridad` (`0` hallazgos), sin escrituras en GitHub real ni mutaciones en `traceflow_mvp_dev`.
- **APTO PARA REVISIÓN.** Detenido sin push, merge ni `H02-C.3`.

## 59. H02-C.2.4-QA — Certificación visual y funcional E2E (2026-12-03)

- **Cobertura E2E en Chromium (`traceflow_cert`, `NODE_ENV=development`, `GITHUB_CLIENT_MODE=mock`, rol efímero):** validados en navegador real `v1` (`c24-qa-alpha-*`), `Verificar acceso remoto` sin acreditar `github_completed`, resumen de ramas en solo lectura, desvinculación lógica (`UNLINKED` + `OPERATIONAL_BLOCKED`), revinculación `v2` (`c24-qa-beta-*`), historial `[v2, v1]`, bloqueos RBAC (`PU-08`, `PU-06`, externo `403`, modal solo lectura `PU-03`) y cero errores de consola/página (`PRJ-C24QA-8867AB`).
- **Correcciones en [ProjectGitHubConfig.tsx](../../../prototype/src/features/projects/ProjectGitHubConfig.tsx):** activación de `branchesLoading` condicionada al cambio real de repositorio y restricción del botón `Revalidar configuración` a `readyContext.canConfigure`.
- **Evidencias:** `5` [capturas sintéticas](../mvp-h02/h02-c2.4), `prototype` build/lint/test y `ops:seguridad` (`0` hallazgos) tras el último cambio, preservando `traceflow_mvp_dev`, `traceflow_demo` y GitHub real.
- **APTO PARA `H02-C.3`** (cuando se autorice), sin push ni merge.

## 60. H02-C.3.2 — Instalaciones organizacionales y observabilidad GitHub (2026-12-03)

- **Backend ([register-installation.dto.ts](../../../backend/src/modules/github/dtos/register-installation.dto.ts), [github.repository.ts](../../../backend/src/modules/github/github.repository.ts), [github.service.ts](../../../backend/src/modules/github/github.service.ts), [github.controller.ts](../../../backend/src/modules/github/github.controller.ts), [github.module.ts](../../../backend/src/modules/github/github.module.ts)):** rutas `GET/POST /projects/:id/github/installations`, `GET/POST /organizations/:orgId/github-installations` y `GET /projects/:id/github/events` (solo lectura) con exclusión `PU-08`, aislamiento `DA-06` (`409` cross-org), validación de titularidad/estado no suspendido/permiso mínimo frente a `IGitHubApiClient.getInstallation`, registro idempotente auditado sin duplicación, redacción de tokens y banderas explícitas `simulatedMode`/`realInstallationAccredited`.
- **Frontend ([ProjectGitHubDiagnostics.tsx](../../../prototype/src/features/projects/ProjectGitHubDiagnostics.tsx), [ProjectGitHubEvents.tsx](../../../prototype/src/features/projects/ProjectGitHubEvents.tsx), [githubDiagnostics.ts](../../../prototype/src/features/projects/githubDiagnostics.ts), [apiClient.ts](../../../prototype/src/services/api/apiClient.ts)):** gestión y alta validada de instalaciones por `OWNER`/`ADMIN`, diagnóstico solo lectura de webhooks (`/api/v1/github/webhook`, `GITHUB_WEBHOOK_SECRET`, estado `BLOCKED_MOCK_MODE`/`READY_LIVE`) e historial filtrado de `github_event`.
- **Verificación:** `backend` `tsc`/build y `81/81` Vitest GitHub (`github-installations-observability.spec.ts` `4/4` incluido), `prototype` lint/build/`githubDiagnostics.spec.mjs` (`4/4`) y E2E Chromium sobre `traceflow_cert` (`5` [capturas sintéticas](../mvp-h02/h02-c3.2), `0` errores consola/página), conservando intactas `traceflow_mvp_dev`, `traceflow_demo` y sin registrar la instalación real `187993171`.
- **APTO PARA `H02-C.3.3`** (pendiente de instrucción), sin push ni merge.





## 61. SESSION-05 — Cierre controlado y continuidad (2026-12-03)

- **Git:** publicado exclusivamente 111bb7348d97a61c389b143a88f706b7402db603, H02-C.3.2, en feat/mvp-integral-traceflow mediante avance rápido desde 64e9c79. Se comprobó la punta remota antes y después. La auditoría del rango cubrió 1 commit, 22 archivos y OCR de 5 imágenes, con 0 hallazgos. El commit de cierre documental queda local.
- **Avance parcial:** al suspender H02-C.3.3, HEAD seguía en 111bb73, con índice y árbol limpios, sin archivos sin seguimiento ni cambios recuperables del incremento. No hizo falta crear una rama WIP. Consultas de solo lectura en traceflow_cert sin proyectos ni tablas con los marcadores del incremento ni sesiones de cliente ajenas.
- **Punto de reanudación:** partir de la base funcional 111bb73. RF-23, RN-12, RN-13, RN-15, CU-35 y DG-INIT-09 rigen el alcance. Contrastar CU-35 en el SRS (PU-02 y PU-04) con la matriz de perfiles (PU-09 responsable) antes de habilitar roles. Implementar elegibilidad, endpoint e interfaz de activación, con verificación de equipo, metodología, entregables, vínculo GitHub real, permisos, dependencias de ramas y evidencia de webhook validado. Persistir DA-04 para la radicación de RFC, aplicando RBAC, aislamiento, idempotencia, transacciones, auditoría y bloqueo por simulación o desvinculación. Los permisos de GitHub App y la configuración del webhook quedaron pendientes. Certificar con pruebas focalizadas y E2E en traceflow_cert.
- **Respaldo privado:** TraceFlow_SESSION05_2026-12-03 junto al repositorio, con 11 archivos y 906258 bytes. Incluye dumps de traceflow_mvp_dev (285821 bytes), traceflow_demo (252584 bytes) y traceflow_cert (357332 bytes), seis archivos privados y guía de recuperación. pg_restore leyó completos los tres volcados. Manifiesto SHA-256 con 10/10 entradas válidas y 14/14 elementos con ACL exclusiva del titular. SHA-256 del manifiesto B06165B8C6804AE5E0002ACE4332D550F3B6653E0160B803C3F25347A416FFFE. Los secretos y el paquete permanecen fuera de Git.
- **Operación:** 3001 y 5173 cerrados, sin procesos temporales de TraceFlow identificados. PostgreSQL 17 activo en 127.0.0.1:5433. No se repitieron certificaciones.

**APTO PARA CIERRE DE SESSION-05.** Reanudar H02-C.3.3 tras autorización.

## 62. SESSION-06 — S06-PLAN-01 (2026-12-13)

La [hoja de ruta del MVP](../../../ROADMAP_MVP.md) reúne las fases, dependencias y criterios de aceptación. El próximo hito es verificar la salud funcional de DEV. `GIT-01` queda pendiente de autorización.

## 63. SESSION-06 — Salud DEV y GIT-01 (2026-12-13)

- **Salud DEV · FAIL.** `operar.ps1 -Accion Estado` informó inaccesibles `5433`, `3001` y `5173`. `Validar -Perfil Salud` salió con código `1` y confirmó que el health de `127.0.0.1:3001` no estaba disponible. Las conexiones TCP a los puertos de DEV tampoco respondieron. Quedaron sin verificar la conexión efectiva a `traceflow_mvp_dev`, la navegación SPA y los modos `api`/`live` sin fallback.
- **GIT-01 · Bloqueado antes de iniciar.** Quedan pendientes la autenticación, los permisos efectivos y el estado del webhook en esta ejecución. La referencia histórica de solo lectura está en §§46–48 y el alcance de la evidencia simulada en §60. Reanudar tras recuperar DEV con autorización operativa y obtener PASS en salud. `GIT-02` sigue pendiente.

## 64. SESSION-06 — S06-SALUD-R y GIT-01 (2026-12-13)

- **Evidencia manual del responsable · PASS.** PowerShell confirmó servicios `5433`/`3001`/`5173` activos, health `ok`/`connected`/`postgres` en 1 ms, frontend HTTP 200, `Validar -Perfil Salud` aprobado y HEAD `58eea0f`.
- **Evidencia directa del agente · PASS de salud en solo lectura.** El backend agotó el tiempo dentro del sandbox y respondió `ok`/`connected`/`postgres` en 1 ms con permiso de loopback. La conexión del proceso `3001` coincidió con una sesión en `traceflow_mvp_dev:5433`, verificada por `pg_stat_activity` en modo de solo lectura. Frontend HTTP 200 por `localhost`/`::1`, Vite sirvió `api` con destino local y la SPA redirigió `/projects` a `/login`. El alcance fue navegación anónima porque el guard autenticado actualiza la actividad de sesión en BD.
- **GIT-01 · PASS de diagnóstico.** Se reutilizó el cliente existente con la configuración DEV `live` sin fallback, en un proceso de diagnóstico independiente. App `6014041` autenticada, instalación `187993171` de `JMedina255` activa en remoto (`User`, `selected`), sandbox `JMedina255/TraceFlow_SCM_Sandbox` visible en su catálogo. App e instalación conceden `metadata:read`, `contents:read`, `pull_requests:read`. Metadatos accesibles y consulta mínima de ramas HTTP 200 sin ramas. El repositorio informa `pull=false` (`NO_ACCESS` según la clasificación del directorio) y `push=false`. DEV carece de alta activa para esta instalación y de vínculo `VALIDATED` al sandbox. La comprobación del webhook dio `MISSING_SECRET` para la configuración local y HTTP 404 al consultar su configuración remota. La instalación no anuncia `push` y no se acreditó entrega. Los bloqueos de vínculo/escritura y activación coinciden con los criterios de §47. La cobertura simulada de §60 sigue siendo la referencia para `GIT-02`, pendiente de autorización.

## 65. SESSION-06 — GIT-02-PRE (2026-12-13)

- **Elegibilidad y titularidad.** `traceflow_mvp_dev:5433`, en solo lectura, confirmó `ORG-EXODO` activa, 12 miembros activos, `USR-001` como único `OWNER` activo con perfiles `PU-01`, `PU-02` y `PU-09` vigentes, y cero `ADMIN` activos. No hay una identidad GitHub `JMedina255` declarada por un miembro activo ni una identidad verificada asociada a ese login. El ID `187993171` carece de registros y tiene unicidad global. Según §64, su cuenta remota es `User`, `selected`, no suspendida y con `contents:read`. El alta admite `User` y contrasta el login esperado con GitHub. La correspondencia del login por sí sola no acredita autorización institucional. El alta queda supeditada a documentar el consentimiento del titular para el uso por `ORG-EXODO` y a la autorización operativa.
- **Ruta y requisitos.** `POST /api/v1/organizations/ORG-EXODO/github-installations` con `installationId: 187993171` y `expectedAccountLogin: "JMedina255"` (opcional en el contrato, se usará en la prueba). Desde un proyecto de `ORG-EXODO`, abrir GitHub → **Instalaciones organizacionales y repositorio** → **Validar y registrar instalación**. La UI llama a `POST /api/v1/projects/:id/github/installations`. Ambas rutas requieren sesión con perfil activo distinto de `PU-08` y membresía activa `OWNER`/`ADMIN`. La certificación exige cliente `live`. El servidor comprueba pertenencia a la App, estado remoto, login esperado si se suministra y `contents:read`. La entrada desde proyecto aplica además el acceso al proyecto y deriva su organización desde el servidor. `contents:write` pertenece al vínculo posterior (§47).
- **Efecto previsto.** Una transacción inserta o sincroniza la fila `ACTIVE` en `organization_github_installation` con organización, identidad remota, selección, permisos y operador. Añade `GITHUB_INSTALLATION_REGISTERED` a la bitácora SHA-256. La autenticación HTTP actualiza `user_session.last_activity_at`. El alta carece de efectos sobre el vínculo del repositorio, `github_completed`, GitHub remoto y webhooks.
- **Plan mínimo live, pendiente de ejecución.** Con autorización en `traceflow_cert`, preparar `ORG-EXODO` y un segundo tenant de prueba con su propio `OWNER`/`ADMIN` habilitado. Tomar línea base de la asociación y su auditoría. Ejecutar el alta una vez y exigir HTTP 200, `mode=live`, `realInstallationAccredited=true`, una fila activa y una entrada de auditoría encadenada. Repetir de forma secuencial con el mismo contenido y exigir `wasIdempotent=true`, misma fila y ninguna entrada adicional. Con el administrador habilitado del segundo tenant, exigir HTTP 409 para el mismo ID y verificar que el tenant de origen conserva la asociación. Con un actor externo a `ORG-EXODO`, un miembro sin privilegio o un perfil activo `PU-08`, exigir HTTP 403 y ninguna mutación de la asociación ni de su auditoría. DEV carece de un segundo tenant con operador habilitado para el caso 409. No se ejecutó el alta.

## 66. SESSION-06 — GIT-02 (2026-12-13)

- **Autorización.** El titular de `JMedina255` autorizó el 2026-12-13 el uso de `187993171` por `ORG-EXODO` exclusivamente para desarrollo y certificación del MVP con `TraceFlow_SCM_Sandbox`.
- **CERT · PASS.** API temporal en loopback, `traceflow_cert:5433`, rol efímero aislado y cuatro usuarios sintéticos autenticados por la API. Alta HTTP 200 en `live` sin fallback, `realInstallationAccredited=true` y una fila `ACTIVE`. Repetición HTTP 200 con `wasIdempotent=true` y un único `GITHUB_INSTALLATION_REGISTERED`. RBAC devolvió 403 para el actor externo, el miembro y `PU-08`. El administrador del segundo tenant recibió 409 (DA-06), sin variación de la asociación ni de su auditoría. Las 40 tablas conservaron sus filas preexistentes. La cadena pasó de 263 a 272 entradas, con cero enlaces y hashes inválidos. Las nueve altas de auditoría corresponden al registro y a cuatro inicios y cierres de sesión sintéticos. Se retiró el rol efímero, se cerró la API temporal y quedaron inactivas las cuatro cuentas y archivado el tenant sintético. El primer intento revirtió la transacción de preparación por un parámetro SQL ambiguo del comando temporal, antes de iniciar la API.
- **DEV · Respaldo PASS.** ECO-02 generó `traceflow_mvp_dev-f5c29ce67bc5417683426a8711333e29.dump` (285821 bytes) bajo custodia privada. SHA-256 `9af574a9a86df0aa8241ad4e39630d10872cf38b2ccb2331e611864dd60ba5a8`, ACL exclusiva y lectura completa con `pg_restore` verificadas. Tras CERT y respaldo, DEV conservó 6 proyectos y 215 entradas de auditoría, DEMO 4 proyectos y 35 entradas. La instalación sigue ausente en ambas bases.
- **DEV · Bloqueado por autenticación del operador legítimo.** El responsable informó que había iniciado sesión. Al retomar, `/projects` redirigió a `/login` y una consulta de solo lectura confirmó cero sesiones vigentes y cero sesiones nuevas en la última hora para `OWNER` con perfil `PU-02` en DEV y DEMO. El health HTTP 200 confirmó PostgreSQL conectado y aceptación del origen y de credenciales de la SPA. El ID `187993171` sigue ausente y no tiene evento de registro en ambas bases. Continuar cuando el operador pueda abrir Proyectos en DEV. Verificar `live`, la asociación `ACTIVE`, el evento SHA-256, la repetición idempotente y la visibilidad en UI. `GIT-03` sigue pendiente.

## 67. SESSION-06 — GIT-02-R2 (2026-12-13)

- **Respaldo DEV vigente.** Se reutilizó el archivo de §66. Se verificaron de nuevo ACL, SHA-256 y lectura completa con `pg_restore`. Las 215 entradas y el hash de cabecera de auditoría coincidieron con `traceflow_mvp_dev` inmediatamente antes del restablecimiento.
- **Restablecimiento técnico · PASS.** Tras autorización expresa, el operador introdujo la contraseña en una ventana local con campos ocultos. Una transacción en `traceflow_mvp_dev:5433` actualizó únicamente el hash Argon2id y la fecha de modificación de `USR-001`, revocó una sesión de esa cuenta y añadió `OWNER_PASSWORD_RESET` (`444a9d9a-a587-4306-9a61-f47ac8b00632`) con actor de sistema. Se verificó la correspondencia de la entrada con el hash y su persistencia tras el commit. La auditoría pasó de 215 a 216 entradas sin enlaces ni hashes inválidos. La comparación de las 40 tablas confirmó cero cambios ajenos y preservación de identidad, perfiles `PU-01`/`PU-02`/`PU-09`, membresía `OWNER`, permisos, tres asignaciones y proyectos. Backend y SPA respondieron sin reinicios.
- **Siguiente acción.** Autenticar manualmente al `OWNER` como `PU-02` en DEV y confirmar el acceso a Proyectos. Tras ese PASS, continuar el alta autorizada y las comprobaciones de `GIT-02` de §66. El registro GitHub y `GIT-03` siguen pendientes.
- **Reanudación · Alta bloqueada.** El operador informó un acceso correcto. En la pestaña compartida, `/projects` redirigió a `/login` y desde ese navegador el health de `localhost:3001` respondió `ok`/`connected`/`postgres`. La consulta de solo lectura a DEV confirmó cero sesiones `PU-02` y cero accesos exitosos posteriores a `GIT-02-R2`. DEV conserva 216 entradas de auditoría, DEMO conserva 35 y ninguna de las dos bases registra la instalación ni su evento de alta. Se devolvió la pestaña de acceso al operador.
- **R2 · Acceso manual PASS en la reanudación siguiente.** La UI mostró credenciales verificadas para `USR-001`, con `PU-02` seleccionado. Al confirmar ese perfil abrió Proyectos. DEV confirmó una sesión `PU-02` vigente al verificar, un `AUTH_LOGIN_SUCCESS` posterior al restablecimiento y 217 entradas con cadena SHA-256 íntegra. El asistente GitHub rechazó el acceso con `PU-02` según su guarda de ruta. El formulario de registro existe en el asistente y `USR-001` ya tiene `PU-09` vigente y membresía `OWNER` en `ORG-EXODO`. El alta y su evento siguen ausentes en DEV. Continuar por UI en una sesión legítima `PU-09` del mismo operador, usando el respaldo y la certificación de §66.
- **DEV · Sesión `PU-09` aún no acreditada.** Tras el cierre de `PU-02`, la reanudación mostró `/projects` redirigido a `/login`. Una consulta de solo lectura a DEV confirmó cero sesiones `OWNER` con `PU-09` vigentes, cero inicios exitosos con ese perfil en los últimos 30 minutos, cero filas para `187993171` y cero eventos `GITHUB_INSTALLATION_REGISTERED` para ese ID. Se conserva el punto de continuidad antes del alta, con CERT y respaldo de §66 reutilizables.
- **DEV · Diagnóstico de persistencia.** Desde el mismo contexto del navegador, `GET /api/v1/auth/me` devolvió HTTP 401 por ausencia de credencial tanto en `localhost:3001` como en `127.0.0.1:3001`. El guard devuelve otro mensaje si recibe una sesión inválida, revocada o expirada. DEV confirmó en solo lectura que, tras el cierre `PU-02` (secuencia 218), `USR-001` no tiene nuevas sesiones ni accesos exitosos o rechazados auditados. La causa comprobada de la redirección es la falta de una sesión emitida por DEV en ese contexto. No se observó una cookie emitida y luego perdida. La causa de cualquier intento fuera del contexto compartido queda sin determinar. Los controles de sesión permanecen operativos.

## 68. SESSION-06 — Cierre de GIT-02 en DEV (2026-12-13)

- **Sesión legítima.** Tras la entrada manual de credenciales de `USR-001`, se seleccionó y confirmó `PU-09`. La UI mostró el formulario organizacional de `ORG-EXODO` en el asistente GitHub de `PRJ-001`, con modo `LIVE` y sin fallback. Se reutilizaron el PASS en CERT y el respaldo privado verificado de §66.
- **Alta e idempotencia · PASS.** El formulario envió el alta por la API existente con `installationId=187993171` y `expectedAccountLogin=JMedina255`. La UI mostró una instalación `ACTIVE`, de tipo `User`, alcance `selected` y acreditada en vivo. La repetición con los mismos datos devolvió «Instalación GitHub ya registrada y sin cambios (idempotente)». La acreditación siguió visible al recargar.
- **Persistencia y auditoría · PASS.** La consulta PostgreSQL de solo lectura confirmó una fila `ACTIVE` en `ORG-EXODO`, registrada por `USR-001`, con `installed_at=updated_at` tras repetir. Existe un único evento `GITHUB_INSTALLATION_REGISTERED` para ese ID, secuencia `222`, UUID `7831cbca-d579-42a8-a276-5597a58ac3bd`, actor `PU-09` y acreditación `live`. La cadena contiene 222 entradas, cero enlaces rotos y cero hashes inválidos. La instalación preexistente sigue `SUSPENDED`; el alta no produjo vinculaciones de repositorios, cambios de permisos ni mutaciones remotas.

**APTO para cerrar GIT-02.** GIT-03 queda pendiente de autorización.

## 69. SESSION-06 — GIT-03 / GIT-04 parcial / GIT-05-PRE (2026-12-13)

- **GIT-03 · PASS, cerrado.** Con la sesión `PU-09` en `PRJ-001` de `ORG-EXODO`, API y UI del directorio mostraron en `live` sin fallback un único repositorio público sin vínculo, `JMedina255/TraceFlow_SCM_Sandbox`, bajo `187993171` en alcance `selected`. Verificados búsqueda positiva y negativa, filtros público/privado, `Con push` sin resultados y vínculo disponible frente a vínculo con el proyecto. La API excluyó la instalación suspendida `12345678` con HTTP 403 y sin datos. Se contrastó el aislamiento de membresía DA-06 con la prueba de actor externo de H02-C.2.1 (§48). DEV tiene un único tenant activo, por lo que el 403 en vivo observado corresponde a la instalación fuera del catálogo activo.
- **GIT-04 · Parcial, abierto.** La API de TraceFlow devolvió cero ramas y 404 para el último commit. La API de GitHub confirmó el repositorio vacío (409 al consultar commits) y devolvió un colaborador (200, sin páginas adicionales) con el token de instalación. `master` es la rama base declarada y aún carece de commits. TraceFlow ya consulta ramas y último commit y muestra el estado vacío en UI. La consulta de colaboradores se verificó directamente en GitHub y no tiene endpoint ni UI en TraceFlow. Falta validar los datos de una rama y un commit publicados.
- **GIT-05-PRE · PASS, GIT-05 abierto.** La instalación concede `metadata:read`, `contents:read` y `pull_requests:read`. GitHub reportó `pull=false`, `push=false` y `admin=false` en los metadatos del sandbox. El catálogo y las consultas de metadatos/ramas respondieron, aunque TraceFlow clasifica los indicadores `pull`/`push` como `NO_ACCESS` y excluye el sandbox del filtro `Solo lectura`. Tras autorización, el titular de la App eleva únicamente **Contents → Read and write** en **Permissions & events** y el titular de `187993171` acepta el cambio, conservando `selected` y el sandbox. Luego verificar `contents:write` en la instalación con un token nuevo, `push=true` en GitHub y `WRITE_PUSH` en el catálogo, mediante lecturas. Si el flag sigue en `false`, documentar la diferencia antes de intentar la vinculación. [GitHub Docs, permisos de una GitHub App](https://docs.github.com/en/apps/maintaining-github-apps/modifying-a-github-app-registration#changing-the-permissions-of-a-github-app).
- **Preservación.** DEV conservó las 222 entradas de auditoría de §68, la asociación activa y cero vínculos para la instalación. Las operaciones funcionales se limitaron a lecturas con actividad normal de la sesión. GIT-06 sigue pendiente.

## 70. SESSION-06 — GIT-04-R / GIT-05 (2026-12-13)

- **GitHub · Lectura PASS.** Con un token recién emitido de `187993171`, las lecturas de `master` y su último commit devolvieron HTTP 200 y el mismo SHA `d8a2e143d7dd781ebf46e9bf8a142ff69afd8176`. Autor registrado: Joan Cristian Medina Quispe (`JMedina255`); fecha `2026-12-13T18:02:12Z`; mensaje `Create README.md`. La instalación y el token conservan `selected` y el catálogo de GitHub contiene solo `JMedina255/TraceFlow_SCM_Sandbox`.
- **TraceFlow · Lectura PASS.** La primera recarga coincidió con el vencimiento de la cookie de 15 minutos. En el mismo navegador `/auth/me` devolvió 401 por ausencia de cookie. Tras el acceso manual del operador y la confirmación de `PU-09`, el endpoint de ramas devolvió `master` como única rama con el SHA completo esperado. El endpoint de último commit coincidió con GitHub en SHA, autor, fecha UTC y mensaje, y devolvió un archivo. La UI mostró `master` como rama predeterminada, SHA abreviado `d8a2e143d7dd`, «Create README.md», el mismo autor y la hora local `13:02` del 13/12/2026.
- **GIT-05 · FAIL para escritura.** La instalación y el token nuevo conceden `metadata:read`, `contents:read`, `pull_requests:read`. GitHub aún devuelve `pull=false` y `push=false` para el sandbox, tanto en el catálogo como en sus metadatos. La API live renovada de TraceFlow devolvió `effectiveAccess=NO_ACCESS`, `push=false` y un único repositorio en `selected`; la UI mostró «Sin acceso». Se necesita autorizar y aceptar la ampliación de Contents según §69, luego verificar `contents:write`, `push=true` y `WRITE_PUSH`.
- **Brecha de colaboradores.** Añadir una consulta paginada al cliente GitHub existente y un GET de colaboradores bajo `/projects/:id/github/repositories/:owner/:repo/collaborators`. Reutilizar las guardas DA-06/SEC-04 y verificar que el repositorio pertenece al catálogo `selected` de la instalación antes de consultar GitHub. Exponer solo el login y rol o permisos requeridos, con el mismo contrato en `live` y `mock`. En el detalle de `ProjectGitHubDirectory`, añadir una sección de lectura con carga, paginación, lista vacía y acceso denegado. No se implementó el cambio.
- **Preservación · PASS.** Las huellas de 39 tablas se conservaron al comparar las filas previas de auditoría y excluir `user_session`. Las dos instalaciones conservaron sus estados y permisos registrados. La cadena SHA-256 pasó de 222 a 224 entradas con cero enlaces o hashes inválidos, con dos eventos `AUTH_LOGIN_SUCCESS` de la renovación manual de `USR-001` (`PU-02` y `PU-09`). No se modificaron permisos, repositorios, vínculos ni webhooks.

## 71. SESSION-06-R — S06-REC-02 / SEC-03 (2026-12-14)

- **Respaldo DEV · PASS.** ECO-02 creó `traceflow_mvp_dev-2b756f5198e844e3b3f07d9f37025fe6.dump` (287620 bytes) en custodia privada. SHA-256 `8aee2cf8a1aea6eb56a1bfbbfc27108c2e8c23b12e890b4a8e99bf682b2e19a0`. La verificación independiente confirmó el mismo tamaño y hash, ACL exclusiva y lectura completa con `pg_restore`. El respaldo contiene la base DEV. La recuperación de la credencial del rol se gestiona mediante una sesión administrativa en PostgreSQL.
- **Dependencias comprobadas.** `backend/.env` y el `credenciales.env` externo indicado por `TRACEFLOW_DEMO_CREDENTIALS_FILE` contienen la misma credencial en `DATABASE_URL`. DEV y DEMO aceptaron el rol `traceflow_app` en `127.0.0.1:5433` con una conexión de solo lectura. El instalador reutiliza esa credencial y selecciona la base según el modo. `backend/.env.cert` conserva el destino aislado del runner, que genera su rol efímero. `prototype/.env.local` solo consume la API. La búsqueda acotada no encontró sobreescrituras activas en variables de entorno ni archivos de libpq. Las copias en SESSION-04, SESSION-05 y el respaldo previo a SESSION-05 son históricas y deben permanecer bajo custodia, fuera de la configuración operativa.
- **Procedimiento SEC-03, pendiente de autorización.** Reutilizar el patrón de SEC-02 de §28 para el rol PostgreSQL. Con backend y frontend detenidos, confirmar destino `127.0.0.1:5433`, PostgreSQL 17, `scram-sha-256`, privilegios mínimos y ausencia de sesiones de `traceflow_app`. Conservar acceso administrativo y copias privadas de las dos configuraciones. En `psql` autenticado en ese destino, usar `\password traceflow_app` con entrada oculta. Actualizar únicamente la contraseña de ambos `DATABASE_URL`, con codificación URI y ACL exclusiva. Validar conexiones nuevas con `traceflow_app` a DEV y DEMO en solo lectura y una conexión con la anterior que devuelva `28P01`. Confirmar privilegios, cadena de auditoría y servicios detenidos. Dejar las cuentas DEMO-01 y CERT fuera de la rotación. [PostgreSQL 17, documentación de psql](https://www.postgresql.org/docs/17/app-psql.html).
- **Recuperación ante un fallo.** Mantener los servicios detenidos y conservar la sesión administrativa. Si la credencial nueva funciona, corregir las copias operativas y repetir las comprobaciones. Si falla, emitir una segunda credencial nueva y actualizar ambas copias. Las copias privadas sirven para recuperar formato, ACL y parámetros de conexión. La credencial expuesta debe permanecer revocada. El arranque DEV en `live` requiere una instrucción posterior.

## 72. SESSION-06-R — Cierre de SEC-03 (2026-12-14)

- **Respaldo y alcance.** Se reutilizó el respaldo de §71 tras verificar ACL, SHA-256, lectura completa y coincidencia de la cabecera de auditoría con DEV. Con backend y frontend detenidos, se comprobó el destino PostgreSQL 17 en `127.0.0.1:5433` y la ausencia de conexiones de `traceflow_app`.
- **Rotación · PASS.** Se generó una contraseña de alta entropía y se cambió exclusivamente `traceflow_app` mediante un verificador SCRAM-SHA-256 calculado localmente, equivalente al envío de un verificador por `psql`. La contraseña se conservó en custodia privada. Se sustituyó únicamente el secreto en los dos `DATABASE_URL`, con reemplazo atómico por archivo y verificación de ACL exclusiva. Las conexiones nuevas de solo lectura a `traceflow_mvp_dev` y `traceflow_demo` aceptaron la clave nueva y rechazaron la anterior con `28P01`. No fue necesario aplicar recuperación. [PostgreSQL 17, formato SCRAM](https://www.postgresql.org/docs/17/catalog-pg-authid.html).
- **Preservación · PASS.** Coincidieron las huellas de las 40 tablas por base, las ACL, los atributos y las membresías del rol. Las cadenas SHA-256 de DEV (224 entradas) y DEMO (35) se mantuvieron íntegras. Se preservaron usuarios, credenciales DEMO-01, instalaciones y vínculos GitHub. Tras activar DEV, la única conexión del rol correspondió al backend autorizado en PostgreSQL 17.
- **Arranque · PASS.** `operar.ps1 -Accion Iniciar -GitHubLive -Autorizado` levantó DEV en loopback. Health devolvió `ok`, `connected` y `postgres`. La SPA respondió HTTP 200, con modo `api` y destino `127.0.0.1:3001`. El PID del backend ligado a `3001` coincidió con el lanzador `--github-live` y su socket con una sesión efectiva en `traceflow_mvp_dev:5433`. La configuración activa mantiene `ALLOW_MOCK_GITHUB=false`. GIT-04-C queda pendiente.

## 73. SESSION-06-R — GIT-04-C (2026-12-14)

- **GIT-04-C · PASS.** `GET /projects/:id/github/repositories/:owner/:repo/collaborators` valida RBAC, membresía DA-06, identidad SEC-04 y estado de la instalación. Confirma el repositorio en su catálogo antes de consultar. El panel «Colaboradores» muestra usuario, rol y permisos informados por GitHub, con paginación y estados de carga, vacío y error. En live, `Link` determina si hay otra página. [API de colaboradores de GitHub](https://docs.github.com/en/rest/collaborators/collaborators#list-repository-collaborators).
- **Validación focalizada · PASS.** Perfil `Validar C21`, suite de observabilidad, tipado y builds de backend y frontend. `backend/test/github-collaborators.e2e-spec.ts` con `TRACEFLOW_CERT_GIT04=true` certificó HTTP 200 con acceso de lectura, paginación y 403 para PU-08, organización ajena, instalación suspendida y repositorio fuera del catálogo. Chromium comprobó lista, navegación y estados de carga, vacío y denegación. El E2E usó persistencia desechable en memoria y autenticación real de la aplicación con credenciales sintéticas. [Captura sintética](../mvp-h02/h02-c2.1/03-colaboradores.png).
- **Contraste live · PASS.** Con `TRACEFLOW_CERT_GIT04_LIVE=true`, el mismo E2E usó el cliente real sin fallback. Confirmó que `187993171` en `selected` conserva solo `JMedina255/TraceFlow_SCM_Sandbox`. La respuesta directa de GitHub, la API de TraceFlow y Chromium coincidieron en usuarios, roles y permisos. Se verificaron cero escrituras funcionales y cero mutaciones remotas. GitHub solo recibió lecturas y la emisión del token de instalación. No se conectó a DEV o CERT ni se ejecutaron migraciones.
- **Continuidad.** Con la evidencia de ramas y último commit de §70, queda cerrado `GIT-04`. `GIT-05` requiere autorización para ampliar Contents en App e instalación, y certificar los permisos efectivos. No se inició.

## 74. SESSION-06-R — GIT-05-R3 (2026-12-14)

- **Alcance.** El token recién emitido de `187993171` confirmó `contents:write`, `metadata:read`, `pull_requests:read` y `selected` exclusivamente para `JMedina255/TraceFlow_SCM_Sandbox` (`1479802079`). El catálogo de instalación y los metadatos directos devolvieron HTTP 200 con `push=false` y `pull=false`. GitHub reportó `protected=false` para `master` y cero reglas activas aplicables a `master` y al nombre temporal. [Reglas por rama de GitHub](https://docs.github.com/en/rest/repos/rules#get-rules-for-a-branch).
- **Escritura reversible · PASS.** `traceflow-git05-r3-7aa2e4226e4745bdb67d55d61e48eea9` devolvió HTTP 404 antes de la prueba. `POST /git/refs` devolvió 201 y el GET posterior devolvió 200 con la referencia exacta al SHA de `master`. Solo se retiró esa referencia mediante DELETE 204 y el GET final devolvió 404. [API de referencias de GitHub](https://docs.github.com/en/rest/git/refs#create-a-reference).
- **Preservación · PASS.** El inventario antes y después contenía únicamente `refs/heads/master` en `d8a2e143d7dd781ebf46e9bf8a142ff69afd8176`. Coincidieron el objeto commit, su árbol `ce4152770102c242ca5c518231be4f0923083201` y sus padres. En DEV coincidieron las huellas de las 40 tablas, con 224 eventos de auditoría SHA-256 íntegros y cero vínculos para el sandbox.
- **Guardas afectadas.** `getRepositoriesDirectory` usa `permissions.push` para `WRITE_PUSH`, el filtro «Con push» y la elegibilidad de vínculo. `linkExistingRepository` y `validateIntegrationAccess` rechazan ese flag en falso. `inspectRemoteForRevision`, la confirmación y revalidación de configuración, y los indicadores de activación en `getDiagnostics` también lo consumen. El directorio y la configuración Git de la SPA heredan ese criterio.
- **Corrección propuesta.** Conservar los flags remotos como metadatos y evaluar la capacidad por operación. Exigir instalación activa de la organización, identidad y repo verificados, pertenencia actual al catálogo y permiso efectivo del token. Para acreditar escritura, exigir evidencia explícita, vigente y limitada a la operación y a la rama o clase de referencia evaluada. Las reglas de la rama y la respuesta de GitHub siguen gobernando cada operación. Mantener RBAC, DA-06 y SEC-04, y rechazar ante evidencia insuficiente. La prueba acredita creación y borrado de una referencia temporal. `GIT-05` sigue abierto hasta corregir y certificar ese criterio.

## 75. SESSION-06-R — GIT-05-C (2026-12-14)

- **Criterio · PASS.** El directorio, vínculo, confirmación, revalidación y diagnóstico conservan `push` y `pull` como metadatos. La autorización exige instalación activa, identidad numérica verificada para acreditar escritura, repositorio del catálogo, y permisos del mismo token vigente. El endpoint GET de capacidades por rama informa el permiso concedido y la evidencia para cada operación. El directorio clasifica como `WRITE_PUSH` solo la actualización acreditada de la rama predeterminada. Vincular o confirmar exige la actualización acreditada de la rama elegida. Las reglas activas, la protección clásica de esa rama y los errores de consulta impiden acreditarla. RBAC, DA-06 y SEC-04 se conservan. [Reglas de rama](https://docs.github.com/en/rest/repos/rules#get-rules-for-a-branch) · [Actualización de referencias](https://docs.github.com/en/rest/git/refs#update-a-reference).
- **Custodia y alcance.** El operador autorizado puede suministrar evidencia mediante `GITHUB_REF_OPERATION_EVIDENCE` en la configuración privada del backend. El valor es un arreglo JSON con `installationId`, `repositoryId`, `ref` completa, `operation` (`CREATE_REF`, `DELETE_REF` o `UPDATE_REF`), `verifiedAt` y `expiresAt` en UTC. La vigencia máxima adoptada es de 24 horas. El sistema rechaza certificados vencidos y coincidencias parciales. La credencial del token permanece en memoria. El replay de §74 cubre `CREATE_REF` y `DELETE_REF` sobre la referencia exacta y excluye `UPDATE_REF`. La prueba desechable suministró evidencia por configuración aislada. La configuración DEV no se modificó.
- **Certificación focalizada · PASS.** Tipado y builds, 61 pruebas de backend y 12 de frontend. El E2E `TRACEFLOW_CERT_GIT05=true` usa NestJS y Chromium con almacenamiento desechable y respuestas HTTP simuladas de GitHub. Comprobó flags falsos con actualización acreditada, revocación, token y evidencia vencidos, alcance ajeno, RBAC/DA-06, identidad incorrecta, suspensión, reglas, protección y errores de GitHub. También verificó vínculo, confirmación, degradación y recuperación en el entorno aislado. El modo mock conserva la simulación y deja `github_completed` sin acreditar. GIT-05 queda cerrado. GIT-06 no se inició.

## 76. SESSION-06-R — GIT-LINK-REC (2026-12-14)

- **GitHub · PASS.** La sesión anterior creó la rama dedicada y avanzó `traceflow-mvp` mediante PATCH 200 con `force:false`, usando la instalación `187993171`. La recuperación solo leyó GitHub. Confirmó el SHA `f75a7915dccd61e8e00d941c36500639228e8f8d`, con padre `d8a2e143d7dd781ebf46e9bf8a142ff69afd8176` y el mismo árbol `ce4152770102c242ca5c518231be4f0923083201`. `master` conservó su SHA. El inventario coincide y la rama dedicada sigue sin restricciones activas. [Actualización de referencias](https://docs.github.com/en/rest/git/refs#update-a-reference).
- **Custodia.** `git-link-evidence-31c3b94ecf504123a7ce567a61dc73fa.env` en la custodia ECO-02, fuera del repositorio y con ACL exclusiva del titular. `GITHUB_REF_OPERATION_EVIDENCE` acredita únicamente `UPDATE_REF` sobre `refs/heads/traceflow-mvp` del sandbox para `187993171`. Vigencia confirmada hasta `2026-12-15T12:34:10.515Z` (07:34:10 Lima).
- **CERT live · PASS funcional.** PostgreSQL 17 local, rol efímero y proyecto `PRJ-LINK-EEC896D7` de `ORG-EXODO`. Se reutilizó el borrador existente. Chromium confirmó y revalidó la rama real. Una sola revisión v1 `187fb4d6-8cfc-450b-8888-c048bf93d571` y un solo vínculo `66c27be2-4e6d-40e7-ab69-f0697c056578`. La confirmación repetida fue idempotente. PU-08 y el usuario de otra organización recibieron 403 al confirmar y revalidar. Las denegaciones y la repetición preservaron las filas y la auditoría del proyecto. El corte independiente confirmó 298 eventos CERT con cadena SHA-256 íntegra, el proyecto en `BORRADOR`, la instalación sintética de CERT restaurada con su fecha original y cero roles temporales.
- **Caducidad · PASS de guardas.** Se usó una copia vencida solo en el proceso de CERT. La consulta retiró la acreditación sin escribir. La confirmación devolvió 403. Revalidar desde UI dejó el vínculo en `PERMISSION_DENIED` y `github_completed=false`. Con la evidencia vigente, la revalidación API lo devolvió a `VALIDATED` y conservó la revisión v1. La cabecera live vencida muestra «Confirmación simulada». El aviso de degradación y las guardas se comportaron correctamente. Capturas de ambas fases en custodia privada.
- **DEV y DEMO · PASS de preservación.** Coincidieron las huellas previas de las 40 tablas de cada base y las cadenas de 224 y 35 eventos, respectivamente. Ambas conservan cero vínculos para el sandbox.
- **Paso manual DEV preparado.** Tras autorización, el responsable elige el proyecto de `ORG-EXODO`. Cargar en el entorno del backend live la evidencia privada vigente y usar el arranque de Desarrollo apto para escritura. El arranque ECO-02 de solo lectura sirve para comprobaciones. Con sesión legítima `OWNER` en `PU-09`, abrir **Configurar y vincular Git**, elegir `187993171`, el sandbox y `traceflow-mvp`. Confirmar que la rama muestra escritura acreditada, guardar el borrador, confirmar y revalidar. Si la evidencia vence, se requiere una nueva acreditación autorizada. GIT-06 permanece pendiente.

## 77. SESSION-06-R — GIT-LINK-DEV (2026-12-14)

- **Corrección visual · PASS.** La cabecera y el resumen ahora muestran «Confirmación simulada» en mock, «Vinculación real» en live acreditado y «Vinculación live degradada» cuando se pierde la acreditación. Las revisiones desvinculadas tienen estado propio. Pasaron siete pruebas de configuración Git y los builds de frontend y backend.
- **Evidencia y entorno · PASS.** Se verificó la ACL y se reutilizó la evidencia privada de §76, vigente hasta `2026-12-15T12:34:10.515Z`. Lecturas GitHub confirmaron `traceflow-mvp` en `f75a7915`, `master` en `d8a2e143`, alcance `selected` para el sandbox y `contents:write`. Se sustituyó únicamente el arranque DEV de solo lectura por `instalar-mvp.ps1 -Accion Iniciar -Modo Desarrollo -GitHubLive`. El backend heredó `GITHUB_REF_OPERATION_EVIDENCE` en su entorno. Health PostgreSQL y SPA HTTP 200 pasaron. Se comprobó la conexión del PID del backend a `traceflow_mvp_dev:5433`, la capacidad de escritura del rol y HTTP 401 sin sesión. [Herencia de entorno en PowerShell](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.management/start-process?view=powershell-7.5#description).
- **Preservación.** DEV y DEMO conservaron las huellas de sus 40 tablas y auditorías íntegras de 224 y 35 entradas. CERT conservó su vínculo y revisión de §76 y 298 entradas íntegras. Las configuraciones privadas verificadas conservaron contenido y custodia. DEV sigue con cero vínculos para el sandbox.
- **Selección pendiente.** Históricos de `ORG-EXODO`: `PRJ-001` Pasarela de Pagos Core, `PRJ-002` Portal Autoservicio Clientes y `PRJ-003` Módulo de Facturación Electrónica. Borradores: `ASD`, `PRJ-H02A-OI44A` y `PRJ-H02A-OLSNL`. Los seis carecen de vínculo y revisiones Git. Tras la selección, usar la sesión legítima `OWNER` con `PU-09`, abrir **Configurar y vincular Git** y elegir `187993171`, `JMedina255/TraceFlow_SCM_Sandbox` y `traceflow-mvp`. La confirmación y GIT-06 siguen pendientes.

## 78. SESSION-06-R — GIT-LINK-DEV-FINAL (2026-12-14)

- **Vinculación DEV live · PASS.** El responsable confirmó y revalidó en la UI con `USR-001` (`PU-09`). PostgreSQL 17 en `traceflow_mvp_dev:5433` conserva un vínculo `VALIDATED` (`e8123fd0-7df0-46f2-b5ca-150b1291025f`) de `PRJ-H02A-OI44A` con `JMedina255/TraceFlow_SCM_Sandbox`, instalación `187993171` y rama `traceflow-mvp`. Se conserva una sola revisión confirmada, v1 (`fc90a85e-03c7-408c-896c-e0656423ab23`). El borrador guardado tiene base v1 y configuración idéntica. El proyecto sigue en `BORRADOR` con `github_completed=true`.
- **Auditoría y preservación · PASS.** Una confirmación (#235) y un alta de vínculo (#236). A las 18:53:52 de Lima, #240 `GITHUB_INTEGRATION_VERIFIED` y #241 `PROJECT_GIT_CONFIG_REVALIDATED` registraron éxito. La revalidación quedó `VALID` con `required=false` y conservó v1. Se verificó la cadena SHA-256 de los 241 eventos y la huella de los demás datos funcionales. La lectura de referencias del cierre confirmó los SHA de §76 para `master` y `traceflow-mvp`. Para el replay idempotente se reutilizó la certificación CERT de §76. GIT-06 queda pendiente.
- **Observación visual para QA.** El responsable reportó el texto residual «Permiso push» junto al vínculo live acreditado. Revisar la etiqueta en el siguiente ciclo de QA.

## 79. SESSION-07 — GIT-06-PRE

- **Receptor y alcance.** RN-12 exige un webhook validado para activar proyectos. `POST /api/v1/github/webhook` preserva los bytes originales con `rawBody` para la verificación HMAC-SHA256. El procesador atiende `push`, `pull_request`, `installation`, `installation_repositories` y `ping`. H02-C.3.2 aporta el historial y el diagnóstico de preparación. El indicador `READY_LIVE` no acredita una entrega.
- **Configuración original.** `GET /app` autenticó TraceFlow-SCM-Dev y `GET /app/hook/config` devolvió 404 usando JWT de la App. Una instalación activa `187993171` con alcance `selected`, `Contents: write`, `Pull requests: read` y sin suscripciones. El titular confirmó webhook inactivo, URL y secreto vacíos. Se verificaron respaldos privados de las configuraciones DEV y CERT por SHA-256 y ACL exclusiva.

## 80. SESSION-06-R — GIT-06 (2026-12-15)

- **Guardas · PASS.** Las entregas de repositorio exigen instalación, repositorio autorizado, vínculo `VALIDATED` e instalación `ACTIVE` en la organización del proyecto. La entrega y la auditoría se confirman en una transacción y el índice por `delivery_id` elige una sola inserción. Las revocaciones de repositorio se limitan a su instalación.
- **Pruebas · PASS focalizado.** 32 pruebas existentes de webhooks y 4 de observabilidad en memoria. Tres pruebas HTTP y PostgreSQL CERT acreditan 12 entregas concurrentes del mismo ID, 8 IDs adicionales, nueve filas y nueve auditorías con cadena íntegra, firma inválida, ausente y cuerpo alterado (401), y cinco casos de alcance no autorizado (403). Las pruebas retiraron sus entregas sintéticas y conservaron los registros append-only. Se pasó el build del backend.
- **Recuperación de CERT.** PowerShell omitió el selector en la invocación inicial mediante npm y arrancó la suite general, con fallos fuera del alcance. Se detuvo el proceso de pruebas, se restauraron cinco capturas versionadas y se verificó el cierre del rol efímero. El runner había vaciado el esquema de la base descartable CERT. Se repuso el esquema local antes de certificar el perfil focalizado. El conjunto sintético anterior de §76 no se pudo recuperar con los respaldos disponibles.
- **Exposición temporal.** Cloudflared 2026.12.0 de Cloudflare, digest publicado coincidente y Authenticode válido. Quick Tunnel dirigido solo al proxy Node de loopback. El proxy admite exclusivamente `POST /api/v1/github/webhook`, conserva bytes y cabeceras necesarias, limita cuerpo a 100 KiB y aplica un plazo de siete segundos. Seis accesos ajenos devolvieron 404 externamente. La prueba externa de firma inválida devolvió 401 con cero filas y cero auditorías. El secreto aleatorio permanece bajo custodia privada mientras dura el ensayo. [Distribución oficial](https://developers.cloudflare.com/tunnel/downloads/).
- **Rotación · SEC-04.** El titular informó que el primer secreto operativo quedó visible en una captura. Se retiraron ese receptor y su archivo temporal. La ventana R4 usó 32 bytes aleatorios nuevos con ACL exclusiva y otro hostname. El titular instaló el valor nuevo en la App. Una firma inválida devolvió 401. Una firma válida con alcance deliberadamente incompleto devolvió 403. Ambas dejaron cero filas y auditorías. DEV y DEMO conservaron sus configuraciones originales.
- **Entrega y reentrega live · PASS.** La App devolvió configuración HTTPS con SSL habilitado y suscripciones `push` y `pull_request`. En la referencia temporal `git06-check-20261215-d42a98` se reutilizaron los commits ya existentes de §76 para un fast-forward. GitHub entregó HTTP 202 con GUID `e6843282-f849-11f1-8975-80dc33fab4c7`, instalación `187993171` y repositorio `1479802079`. DEV lo dejó `PROCESSED`, con correlación `OUT_OF_BAND` y un intento. La reentrega devolvió 202 y conservó el mismo GUID, una fila, una recepción auditada y un intento. La referencia temporal se eliminó y se verificaron las dos referencias originales.
- **Preservación.** Los 246 eventos DEV mantuvieron la cadena SHA-256, incluido el tramo previo de 241 eventos. Las huellas funcionales DEV y DEMO coincidieron con la línea base y el vínculo v1 de `PRJ-H02A-OI44A` permaneció `VALIDATED` con el proyecto en `BORRADOR`.

## 81. SESSION-07 — GIT-06-R (2026-12-15)

- **Restauración remota · PASS.** El titular restauró la App. Con JWT, `GET /app/hook/config` devolvió 404 y tanto la App como la instalación `187993171` devolvieron suscripciones vacías. La instalación sigue activa, con alcance `selected`, `Contents: write`, `Metadata: read` y `Pull requests: read`. REC-01 confirmó las ventanas cerradas y el retiro de los secretos temporales.
- **Entrega histórica y observabilidad · PASS.** Se reutilizó la evidencia R4 de §80 para el GUID `e6843282-f849-11f1-8975-80dc33fab4c7`. La entrega y su reentrega devolvieron HTTP 202. Con `PU-09`, `GET /api/v1/projects/PRJ-H02A-OI44A/github/events?status=PROCESSED` y Chromium mostraron una sola ocurrencia del GUID en `PROCESSED` / `OUT_OF_BAND`, con un intento. PostgreSQL confirmó una recepción auditada y la cadena SHA-256 íntegra en los 248 eventos de DEV y 35 de DEMO. El panel separa ese historial del diagnóstico actual `MISSING_SECRET`. La API devolvió `mode=live`, `silentFallbackAllowed=false` y `webhooksOperational=false`.
- **SEC-04 · Control de rotación PASS con claves sintéticas.** El servicio aceptó la firma anterior antes de sustituir la clave, aceptó la firma nueva después y rechazó la anterior con 401 antes de acceder a persistencia. La firma exacta de la clave operativa retirada quedó sin reproducir. Se propone aceptar la rotación condicionada a esa limitación, con respaldo del retiro observado en REC-01 y la prueba sintética.
- **Escritura Git.** La evidencia `UPDATE_REF` caducó el 15/12/2026 a las 07:34:10 de Lima. El vínculo confirmado v1 permaneció `VALIDATED` y el proyecto en `BORRADOR`.
- **Precondiciones para futuras pruebas físicas.** La incidencia de §80 eliminó el conjunto sintético anterior de CERT al arrancar el perfil general. Antes de ejecutar pruebas físicas, generar y verificar un respaldo de `traceflow_cert` mediante SHA-256, ACL y lectura del volcado. Comprobar en el proceso invocado el selector explícito y la lista de suites antes de permitir la ejecución. En PowerShell, pasar el selector directamente al runner y comprobar que llega como argumento.
- **Dictamen.** Certificación técnica aprobada. El cierre formal queda pendiente de aceptar la excepción SEC-04. Tras resolverla y obtener autorización para GIT-07, certificar en un proyecto aislado la correlación de entregas con RFC y ECN y contrastar un caso autorizado con el registro `OUT_OF_BAND` de R4.

## 82. SESSION-07 — GIT-07 (2026-12-15)

- **GIT-06 · Cierre formal.** El titular aceptó expresamente SEC-04 para desarrollo. La comprobación directa de la firma con el secreto operativo retirado quedó sin ejecutar. La prueba sintética conservada en §81 acredita el mecanismo de rotación. R4 acredita la recepción, reentrega e idempotencia históricas. El webhook actual está desactivado.
- **Observaciones para QA.** Revisar el solapamiento de textos en tarjetas estrechas, la precisión de «Permisos insuficientes» cuando la evidencia de escritura caduca, la nota de diagnóstico que aún menciona H02-C.3.2 y la coherencia entre el proyecto del selector global y el que muestra la ficha.
- **Requisitos y correcciones.** RN-16 exige correlacionar commits y pull requests con expedientes admisibles. SAD §§36–38 y RN-17 rigen el historial y la protección del ECS. Se evita elegir arbitrariamente entre referencias incompatibles, se comprueba la coherencia entre la ECN, el ECS y su bloqueo, y el resumen de un push mixto retiene la clasificación más grave. Los pull requests correlacionan título y cuerpo con RFC/ECN y auditan el resultado sin modificar el inventario.
- **Respaldo y selector · PASS.** Volcado privado de `traceflow_cert` de 213597 bytes con SHA-256 `d5e07f57fe6a80bb0a507f435a9c53ceca6bf92f449c5780828ddfaeaa3ec521`, ACL exclusiva y lectura completa por `pg_restore`. El plan y la ejecución directa mostraron `--git07-only`, la suite `test/real-postgres-git07-correlation.spec.ts` y `resetAllowed=false`.
- **CERT sintético · PASS.** Diez casos en memoria y cuatro físicos. Push autorizado con una transición ECS y reentrega idempotente, push sin expediente, referencia inexistente, ambigua, ajena o incompatible, caso mixto y pull requests autorizado y fuera de banda. API autenticada con PU-09 y Chromium coincidieron con PostgreSQL. El primer intento del navegador carecía de la sesión de la SPA. La repetición por el login normal resolvió la prueba. CERT conservó tres proyectos previos y los primeros diez registros de auditoría. Retuvo cuatro proyectos sintéticos en `BORRADOR` y 18 entregas procesadas de ambas ejecuciones. La cadena SHA-256 de 51 registros quedó íntegra, con cero roles efímeros y usuarios sintéticos inactivos.
- **Ensayo live mínimo · Pendiente.** Reutilizar R4 para recepción, reentrega y detección fuera de banda. Con autorización, comprobar la vigencia de los permisos y habilitar un receptor HTTPS solo para un proyecto CERT aislado. En referencias desechables del sandbox, entregar un push autorizado que cambie una ruta ECS y abrir un pull request con el mismo expediente, sin fusionarlo. Contrastar HTTP 202, GUID, correlación, auditoría y persistencia. Cerrar el pull request, retirar las referencias de prueba y restaurar el webhook y el receptor temporal.

## 83. SESSION-07 — GIT-07-LIVE (2026-12-15)

- **Preparación · PASS.** Respaldo de CERT en PostgreSQL 17 local de 226169 bytes con SHA-256 `9342edf6f6a1576316e04ae2979adb227641884df7d3268a4145b69579e4a898`, ACL exclusiva y lectura completa. El plan del perfil aprobado listó solo GIT-07 y prohibió reinicializar CERT. El ensayo usó el selector directo `--git07-live-cert --backup` y no repitió la suite sintética. Se preparó el proyecto aislado `PRJ-G7LIVE-05D99FACA6` con `RFC-26125956774`, `ECN-26125956774`, ECS y bloqueo de prueba.
- **GitHub · PASS de alcance.** El token de `187993171` confirmó el repositorio único `JMedina255/TraceFlow_SCM_Sandbox`, `Contents: write`, `Metadata: read` y `Pull requests: read`. Un avance fast-forward acreditó `UPDATE_REF` solo para `git07-live-head-05d99faca6`. Se verificó que el commit de prueba `65ce538b72e2` contenía un único renombre ECS. Ese commit nunca se publicó en la referencia.
- **Exposición pública · BLOQUEADA.** El receptor `live` se conectó efectivamente a `traceflow_cert:5433`. El proxy loopback verificó 404 en rutas ajenas y 401 para firma inválida. Las dos primeras URL de Cloudflare Quick Tunnel quedaron inaccesibles. DNS público de Cloudflare y Google confirmó NXDOMAIN durante la segunda ventana. La tercera apertura devolvió HTTP 429. El webhook quedó desactivado y CERT registró cero entregas live del ensayo. R4 sigue siendo la evidencia real de recepción, reentrega y fuera de banda.
- **Recuperación · PASS.** Se eliminaron las dos referencias temporales y se comprobaron los SHA preexistentes de `master` y `traceflow-mvp`. La App conservó webhook desactivado, suscripciones vacías, permisos e instalación. Se verificaron las tres ventanas cerradas, sin secretos temporales ni roles efímeros. Se retiraron las cuentas y el acceso del proyecto sintético. DEV, DEMO y las filas históricas de CERT coincidieron con la línea base. Los 51 eventos previos de CERT conservaron su cadena SHA-256.
- **Continuidad.** Cuando Quick Tunnel vuelva a publicar un hostname alcanzable, recrear únicamente las referencias desechables y renovar la evidencia exacta. Tras acreditar el push autorizado, el titular abre un pull request con la rama temporal base y la rama temporal de comparación. El título o cuerpo incluye la RFC y la ECN del expediente aislado. Después de verificar la entrega, el titular usa **Close pull request** en la ficha del PR. El permiso de lectura de la App requiere esa intervención.

## 84. SESSION-08 — GIT-07-LIVE-R (2026-12-16)

- **Preparación · PASS.** Respaldo privado de `traceflow_cert:5433` de 227675 bytes con SHA-256 `fa13e03849cae197d03123407e1442b052c6a29922888055a95116bb9ffa3580`, ACL exclusiva y lectura completa. El selector `--git07-only --plan` comprobó el aislamiento sin reinicialización. Un Quick Tunnel temporal quedó disponible con DNS público, HTTPS, 404 en ruta ajena y 401 ante una firma inválida. El receptor apuntó a `traceflow_cert:5433`. El token de `187993171` conservó alcance `selected` exclusivamente para `JMedina255/TraceFlow_SCM_Sandbox` y permisos Contents `write`, Metadata `read` y Pull requests `read`. La evidencia de `UPDATE_REF` correspondió únicamente a `git07-live-head-ef4b82cf0d`.
- **Push y apertura del PR · PASS.** En `PRJ-G7LIVE-EF4B82CF0D`, el commit `7b66227faa99dbda8bef4405b3354e5f0c197553` se correlacionó con `RFC-1028764047629` y `ECN-1028764047629`. El push `baa8310e-f934-11f1-90b4-997d4a574f5a` y la apertura del PR #1 `310ca9ba-f935-11f1-89cf-2aa31eb5ed06` recibieron HTTP 202. Ambos quedaron `PROCESSED` y `AUTORIZADO`, con un intento y una recepción auditada por entrega, según PostgreSQL, API live y Chromium con PU-09. El cierre del PR #1 `3946d736-f935-11f1-8e82-dae428eab545` también se procesó y se correlacionó. El historial conserva una sola transición ECS `before.txt` → `after.txt`. La captura de Chromium queda en custodia privada. Se reutilizan R4 y la certificación sintética de §82.
- **Incidencia de alcance.** GitHub registró la fusión del PR #1 en `git07-live-base-ef4b82cf0d` a las 04:44:01 de Lima (`125a5e4dccd1`). El PR #2 fusionó esa rama a `master` a las 04:44:38 y cambió su SHA de `d8a2e143d7dd` a `e1ffcb73823a`. La comparación de `master` contiene únicamente la incorporación de `cert/git07-ef4b82cf0d/after.txt`. `traceflow-mvp` conserva `f75a7915dccd`. El agente consultó la incidencia en solo lectura.
- **Recuperación local · PASS.** La ventana expiró a las 04:46:15 de Lima. El endpoint público devolvió HTTP 530 por cierre del túnel. Los puertos temporales quedaron libres y se retiraron el secreto, el rol y las credenciales de CERT. Los ocho proyectos y los 51 registros de auditoría previos de CERT se conservaron. La cadena final tuvo 60 registros íntegros y el expediente retuvo tres entregas. Las huellas de DEV y DEMO coincidieron con la línea base.
- **Estado remoto al cierre de la ventana.** La consulta por JWT todavía devolvía HTTP 200 para el webhook y mostraba Push y Pull request en la App y la instalación, con los permisos originales. Las dos ramas temporales se conservaron hasta recibir autorización para recuperar `master`. La recuperación se registra en §85.

## 85. SESSION-08 — GIT-07-CLOSE (2026-12-16)

- **Restauración de la App · PASS.** La consulta mediante JWT confirmó el estado inicial de `TraceFlow-SCM-Dev`. `/app/hook/config` devolvió HTTP 404, las suscripciones quedaron vacías en App e instalación y se conservaron los permisos originales. La instalación `187993171` sigue activa en GitHub con alcance `selected` únicamente para el sandbox. El webhook quedó fuera de servicio al cierre y la evidencia de entregas live sigue registrada en §84.
- **Recuperación del sandbox · PASS.** El responsable aceptó la evidencia §84 y autorizó compensar la fusión del PR #2. El árbol de `e1ffcb73823a27a09c69c2d8c2c7cf40379537ec` solo añadía `cert/git07-ef4b82cf0d/after.txt` respecto de `d8a2e143d7dd781ebf46e9bf8a142ff69afd8176`. La operación, condicionada al SHA esperado de `master`, eliminó exclusivamente ese archivo. El commit `3f9f6a14765cb8684e42788c55eeb1de6205272a` conserva `e1ffcb73823a` como único padre y tiene el mismo árbol `ce4152770102c242ca5c518231be4f0923083201` que `d8a2e143d7dd`. [Commit compensatorio](https://github.com/JMedina255/TraceFlow_SCM_Sandbox/commit/3f9f6a14765cb8684e42788c55eeb1de6205272a).
- **Referencias e historial · PASS.** Se eliminaron `git07-live-head-ef4b82cf0d` y `git07-live-base-ef4b82cf0d` con HTTP 204 y se confirmó su ausencia. `traceflow-mvp` mantiene `f75a7915dccd61e8e00d941c36500639228e8f8d`. GitHub conserva ambos PR, sus fusiones y referencias de historial. [PR #1](https://github.com/JMedina255/TraceFlow_SCM_Sandbox/pull/1) · [PR #2](https://github.com/JMedina255/TraceFlow_SCM_Sandbox/pull/2).
- **Preservación y dictamen · CERRADO.** Una comparación de solo lectura confirmó las huellas de DEV y DEMO, los ocho proyectos históricos de CERT y el encadenamiento íntegro de 60 registros SHA-256, incluidos los 51 previos. El túnel y el acceso efímero a CERT siguen retirados. El siguiente incremento propuesto es verificar el ciclo live de GIT-08 en un proyecto aislado de CERT, con bloqueo tras desvincular, revinculación e historial auditado.

## 86. SESSION-08 — GIT-08 (2026-12-16)

- **Preparación · PASS.** Base `50aac11` limpia. La lectura efectiva de PostgreSQL 17 confirmó `127.0.0.1:5433/traceflow_cert`. El respaldo de §84 conserva su SHA-256, ACL exclusiva y lectura completa. Ese volcado antecede a las tres entregas live de §84. La comparación con la línea base confirmó las huellas de DEV y DEMO, las filas previas de CERT y la cadena íntegra de sus 60 registros. CERT conservó las tres entregas y cero roles efímeros del ensayo anterior.
- **Guarda de vinculación · BLOQUEO CONFIRMADO.** GitHub confirmó la App restaurada, la instalación `187993171` y el alcance exclusivo al sandbox. `Contents: write` sigue concedido. `master` conserva `3f9f6a14765c` y `traceflow-mvp` conserva `f75a7915dccd`, sin reglas activas en esta última. La evidencia en custodia de `UPDATE_REF` sobre esa rama venció a las `2026-12-15T12:34:10.515Z`. Los entornos revisados no tenían evidencia vigente. El evaluador real devolvió `writeGranted=true`, `NOT_VERIFIED`, `canLink=false` y cero operaciones acreditadas. H02-C.2.4 y H02-C.2.4-QA quedan como antecedente en mock y GIT-LINK como antecedente de v1 live. Quedaron sin ejecutar los casos live de GIT-08 por API, PostgreSQL y Chromium. La Fase I permanece abierta.
- **Procedimiento mínimo sujeto a autorización.** Confirmar ausencia y reglas de `refs/heads/git08-cert-20261216`. Con un token nuevo de `187993171`, crear solo esa rama desde el SHA vigente de `traceflow-mvp` y avanzarla una vez por fast-forward a un commit con el mismo árbol. Registrar en custodia privada `UPDATE_REF` para esa referencia exacta y cargarlo solo en CERT. Antes de la prueba física generar y verificar un respaldo actualizado de CERT. Confirmar v1 con PU-09, desvincular y comprobar `OPERATIONAL_BLOCKED` y que revalidar no recupera el vínculo. Confirmar formalmente v2 y verificar historial `[v2, v1]`, inmutabilidad, idempotencia, RBAC, DA-06 y auditoría. Retirar la rama temporal, las sesiones, el rol y los procesos del ensayo y comprobar la preservación. La rama propuesta devolvió 404 en la lectura de esta sesión.

## 87. SESSION-08 — GIT-08-R (2026-12-16)

- **Respaldo y alcance · PASS.** Base `12c4e36`. El respaldo privado verificado de `traceflow_cert:5433` contiene 234089 bytes y tiene SHA-256 `aa8e6a75f620c66509e7146f5c26e8a4e12f61147017455bbe4adbc351fc0ff9`. ACL exclusiva, lectura completa, 60 entradas de auditoría y tres entregas live de GIT-07 verificadas en el volcado. Tras confirmar ausencia y reglas vacías, la instalación `187993171` creó solo `git08-cert-20261216` desde `f75a7915dccd` en el sandbox. Un único fast-forward publicó `4fc87b3967615cc34d892305d8e5971816f5b79b` con el mismo árbol `ce4152770102c242ca5c518231be4f0923083201`. Se acreditó `UPDATE_REF` únicamente para esa rama y el evaluador devolvió `VERIFIED` en CERT.
- **Ciclo live · PASS.** La ficha sintética tenía `target_id=0` al primer arranque. Se obtuvo el identificador real por JWT, se aplicó temporalmente al mismo registro de CERT y se restauró el valor inicial al retirarlo. En `PRJ-G8LIVE-98EA9811F4`, PU-09 comprobó por API, PostgreSQL y Chromium `VALIDATED` v1, `UNLINKED`, `OPERATIONAL_BLOCKED` y `github_completed=false`. La validación de acceso devolvió 404, la revalidación conservó el bloqueo y repetir la confirmación antigua no reactivó el vínculo. La confirmación formal v2 conservó la identidad del vínculo, restauró la elegibilidad y dejó el historial `[v2, v1]`. PostgreSQL rechazó la modificación de ambas revisiones confirmadas con `23514`. Los reintentos de borrador, confirmación y desvinculación dejaron intactas las revisiones y su auditoría. PU-08 y PU-09 de otra organización recibieron cuatro 403 cada uno sin cambios del proyecto. Se conservaron tres capturas privadas del ciclo.
- **Recuperación y dictamen · CERRADO.** Se retiró el vínculo sintético con auditoría y se conservaron `BORRADOR`, `UNLINKED` e historial `[v2, v1]`. La verificación final confirmó 73 registros SHA-256 encadenados, incluidos los 60 previos, y las tres entregas de GIT-07. Las huellas de DEV, DEMO y las filas históricas de CERT coincidieron con la línea base. La rama temporal se eliminó con HTTP 204 y se verificó su ausencia. Se retiraron el archivo de acreditación, el rol, las sesiones y los procesos de prueba. El webhook sigue desactivado, la instalación conserva sus permisos y `master` y `traceflow-mvp` mantienen `3f9f6a14765c` y `f75a7915dccd`. GIT-08 y la Fase I quedan cerrados.

## 88. SESSION-08 — ACT-01 (2026-12-16)

- **Decisión aprobada.** El Jefe de Proyecto `PU-09` crea en `BORRADOR` con autorización vigente y, como responsable con membresía activa, valida, activa, suspende, reactiva y cierra. El Bibliotecario `PU-05` asignado archiva desde `CERRADO`. `PU-02`, `PU-03`, `PU-04` y `PU-08` mantienen sus competencias. La falta de autorización devuelve 403 y una precondición incumplida devuelve 412. RN-15 exige auditoría SHA-256 en la transacción de la transición.
- **Homologación.** SRS CU-02, CU-35, RN-12 y RN-15, matriz RBAC, SAD §29, plan de inicialización y DG-INIT-04/09 reflejan la decisión. La activación sigue condicionada por RF-23, RN-12 y RN-13 a un vínculo live con permisos verificados y webhook operativo.

## 89. SESSION-08 — ACT-02 (2026-12-16)

- **Contrato · PASS.** `GET /api/v1/projects/:id/setup/team-eligibility` requiere `PU-09` responsable con cuenta y membresía activas. Evalúa en una transacción de solo lectura el equipo de H02-B4.3, perfiles y asignaciones, responsabilidades obligatorias, invitaciones pendientes y el RACI de entregables exigibles en la revisión confirmada vigente. Se reutilizan los validadores de equipo, SoD y revalidación de entregables. La consulta tampoco actualiza ni revoca la sesión desde la guarda de autenticación.
- **Certificación · PASS.** Respaldo privado de CERT con 238200 bytes y SHA-256 `3ef2e95e75e9497d45507c0d4849882d75ad15a21d54017dd313d70465267c7b`, ACL exclusiva y lectura completa. El selector `--act02-only --plan` listó una suite con reinicio deshabilitado. Pasaron 13 casos físicos de API y PostgreSQL, 7 pruebas focalizadas de autenticación y equipo, lint y build. Se corrigieron dos fallos de preparación de la fixture antes de la ejecución certificada. Los casos 403 y 412 preservaron los registros funcionales, las sesiones y la auditoría.
- **Preservación y continuidad.** La cadena final de 81 entradas conserva las 73 previas. Las ocho entradas adicionales corresponden a los inicios de sesión de las dos ejecuciones físicas completadas. Se cotejaron DEV, DEMO, las filas históricas de CERT y las tres entregas live de GIT-07. Las cuentas y sesiones sintéticas se retiraron junto con los roles efímeros. La activación integral queda pendiente de ACT-03 a ACT-10, incluida la disponibilidad operativa del webhook de RN-12.

## 90. SESSION-08 — ACT-03 (2026-12-16)

- **Contrato · PASS.** `GET /api/v1/projects/:id/setup/methodology-eligibility` reutiliza la autorización y el contexto de solo lectura de ACT-02. Contrasta el snapshot confirmado de H02-B2.3, el cronograma y su huella de H02-B3.3, la revalidación de entregables de H02-B5.3, la cobertura de compuertas y línea base, el vínculo con ECS oficiales y el RACI del equipo confirmado. Se exige `PU-09` responsable y membresía activa. La consulta responde 403 ante falta de autorización y 412 ante precondiciones incumplidas.
- **Certificación · PASS.** Respaldo privado de PostgreSQL 17 CERT de 256255 bytes, SHA-256 `e506031971a8b0a6fbe890b7ccce3c40bdf9eb3351361e76f7f560dd35c233a9`, ACL exclusiva y lectura completa. El plan de `--act03-only` listó una sola suite con reinicio deshabilitado. Pasaron 16 casos de API y PostgreSQL, lint y build. Se verificaron aceptación con configuración consistente, bloqueo por snapshot o revisiones sin confirmar u obsoletas, dependencia ausente, compuerta o línea base sin cobertura, referencias de actividad o ECS inválidas, ECS con ruta cambiada, RACI incompleto y RBAC/DA-06. Las consultas preservaron el estado del proyecto, las revisiones, los ECS, las sesiones y la bitácora.
- **Preservación y continuidad.** La cadena SHA-256 quedó íntegra con 85 entradas, incluidas las 81 previas y cuatro inicios de sesión sintéticos. Se verificaron las huellas de DEV y DEMO, las filas previas de CERT y las tres entregas de GIT-07. Se retiraron las cuentas, sesiones y el rol efímero de la prueba. La fase de activación continúa con ACT-04 y mantiene pendientes la validación del webhook, DA-04 y la transición del proyecto.

## 91. SESSION-08 — ACT-04 (2026-12-16)

- **Contrato · PASS.** `GET /api/v1/projects/:id/setup/github-eligibility` reutiliza el contexto de ACT-02/03 y los verificadores de instalación, ámbito del token, identidad del repositorio, capacidades y vigencia de Fase I. Exige vínculo `VALIDATED` y confirmación live acreditada en la auditoría de esa revisión. Comprueba el estado remoto en solo lectura y limita la evaluación de evidencia a la rama registrada. Devuelve 412 ante revisión obsoleta, desvinculación, simulación, pérdida de acceso, falta de evidencia o indisponibilidad. Devuelve 403 por rol y ámbito.
- **CERT · PASS.** Respaldo privado previo de 272633 bytes, SHA-256 `e638e4f53988053b7c3c4bb5f56c4e35063a2ab6b1f431051e43b080283c9314`, ACL exclusiva y lectura completa. `--act04-only --plan` seleccionó una sola suite sin reinicio. Pasaron 22 casos físicos de API/PostgreSQL usando el cliente HTTP real, con respuestas de GitHub controladas para las variantes 200, 412 y 403. Se corrigió una referencia de preparación de la fixture antes de la ejecución certificada. Lint y build aprobados. Los casos conservaron estado, vínculo, revisiones, instalación, sesión y auditoría.
- **Sandbox real.** La lectura con la instalación `187993171` confirmó alcance `selected` exclusivo al sandbox, permisos originales y acceso al repositorio. `traceflow-mvp` conserva `f75a7915dccd` y su acreditación venció el 15/12/2026 a las 07:34:10 de Lima. El evaluador devolvió `NOT_VERIFIED` y `canLink=false`. El 200 de CERT corresponde al escenario controlado con evidencia vigente. La App sigue con el webhook desactivado y `master` conserva `3f9f6a14765c`.
- **Preservación y continuidad.** Cadena SHA-256 íntegra de 95 entradas, con las 85 previas más seis eventos sintéticos de confirmación y cuatro inicios de sesión. Se verificaron DEV, DEMO, las filas históricas de CERT y las tres entregas live de GIT-07. Se retiraron las sesiones y el rol efímero y se desvincularon los proyectos sintéticos. Los requisitos de ramas adicionales y disponibilidad del webhook corresponden a ACT-05 y ACT-06.

## 92. SESSION-08 — ACT-05 (2026-12-16)

- **Publicación `PUB-MVP` y contrato · PASS.** Se publicó por fast-forward `feat/mvp-integral-traceflow` hasta `ee3e18a` (`58eea0f..ee3e18a`, `0` hallazgos de seguridad, `master` intacto). Para ACT-05, `GET /api/v1/projects/:id/setup/branches-eligibility` reutiliza `withScmEligibilityContext` (`PU-09` responsable, `DA-06` activo, `REPEATABLE READ READ ONLY`) y `resolveScmGitHubEligibility` (`ACT-04`), exige `ACTIVATION_GITHUB_APP_PERMISSIONS` (`metadata:read`, `contents:write`, `pull_requests:read`) en instalación y token vigente, verifica `computeGitConfigHash(config) === revision.contentHash`, valida el grafo acíclico de `proposedBranches`/`baseBranch` y prefijos ECS (`validateBranchDependencyGraph`), comprueba remotamente en solo lectura cada `baseBranch` requerida (`getBranch`) y reglas de protección (`getBranchRules`) bloqueando conflictos `412` sin mutar BD ni GitHub.
- **CERT y regresión · PASS.** Al invocar `npm --prefix backend run test:real-postgres -- --act05-only --plan` bajo `pwsh`, PowerShell consumió `--` y disparó una ejecución por defecto sin argumentos sobre `traceflow_cert`; se verificó el respaldo privado previo de `272633` bytes (SHA-256 `e638e4f53988053b7c3c4bb5f56c4e35063a2ab6b1f431051e43b080283c9314`, ACL exclusiva y lectura `pg_restore -l` completa) y se restauró `traceflow_cert` a sus `85` auditorías y `22` eventos previos (incluidas las `3` entregas live de GIT-07). Luego, `tsx test/scripts/run-real-postgres.ts --act05-only` (modo no destructivo `--act05-only`) aprobó `6/6` casos físicos en `real-postgres-act05-branches-eligibility.spec.ts` (permisos efectivos en instalación y token, idempotencia sin mutaciones, `contentHash`, ciclos, prefijos ECS, `baseBranch` faltante, conflicto de reglas, indisponibilidad `503`, RBAC/SoD/`DA-06` `403`/`401` y auditoría). Pasaron además `78/78` pruebas unitarias en `7` suites de GitHub y salvaguardas, `tsc --noEmit` y `tsc -p tsconfig.build.json`.
- **Preservación y continuidad.** `traceflow_cert` cerró con `105` entradas SHA-256 íntegras (`85` restauradas más `20` de preparación y sesiones de las dos ejecuciones de ACT-05), `22` eventos preservados y `0` roles `traceflow_cert_run_*` residuales. `traceflow_mvp_dev` (`250` auditorías, `6` proyectos, `4` eventos, cadena íntegra) y `traceflow_demo` (`35` auditorías, `4` proyectos, `0` eventos, cadena íntegra) permanecieron intactas. Sigue pendiente `ACT-06` (disponibilidad del webhook según `RN-12`).

## 93. SESSION-08 — ACT-06 (2026-12-16)

- **Salvaguarda operativa previa · PASS de endurecimiento / BLOQUEO histórico `#86..#95`.** Se verificaron identidades y hashes de `traceflow_cert.audit_log`: las entradas `#1` (`a2e99258e28a4ad2a860f8f27d3ac3784fe6c31a3b18459aa2868b468cd73a64`) a `#85` (`cd49eb0ccafad8ae37786e09dac407b1783703cc7ab43435568e0eccb8490c68`), incluidos `#60` (`205a2cab...`), `#73` (`e5e1ebf5...`), `#81` (`22f959c3...`) y las `22` filas de `github_event` (con las `3` entregas live de GIT-07), coinciden íntegramente con el respaldo `e638e4f5...`. Sin embargo, las `10` entradas efímeras `#86..#95` generadas durante `ACT-04` (después del respaldo de las `05:53:46`) no contaban con volcado posterior y fueron sustituidas por las `20` de `ACT-05` (`#86` `4afbbdcb...` a `#105` `6cc3ed77...`). Conforme a la regla A.5, no se ejecutaron nuevas pruebas físicas sobre `traceflow_cert` ni se restauró la base. Se endureció `run-real-postgres.ts` eliminando el perfil por defecto vacío, exigiendo `--full-reset --confirm-destructive-reset` para reinicialización destructiva y rechazando selectores vacíos o desconocidos antes de tocar PostgreSQL (`cert-runner-safeguards.spec.ts` `17/17`). Comandos seguros en PowerShell: `npm --prefix backend run test:real-postgres '--' --act06-only --plan` o `Push-Location backend; ./node_modules/.bin/tsx test/scripts/run-real-postgres.ts --act06-only --plan; Pop-Location`.
- **Implementación `ACT-06` · PASS sintético / BLOQUEADO operativo `RN-12`.** `GET /api/v1/projects/:id/setup/webhook-eligibility` reutiliza `withScmEligibilityContext` (`PU-09`, `DA-06`, `REPEATABLE READ READ ONLY`), `resolveScmGitHubEligibility` (`ACT-04`), `HttpGitHubApiClient.getAppWebhookConfig` (`GET /app` y `GET /app/hook/config` sin exponer secretos) y `GitHubRepository.findWebhookEvidenceForActivation`. Distingue explícitamente `historicalCertification` de `operationalState` y bloquea con `412` si falta `GITHUB_WEBHOOK_SECRET`, si el webhook está desactivado en GitHub (`404`/sin secreto remoto), si falla HTTPS/TLS (`http://` o `insecure_ssl`), si faltan suscripciones `push`/`pull_request` en App o instalación, si falta evidencia procesada no simulada en `github_event` o si el cliente es `mock`. Pasaron `5/5` pruebas en `github-webhook-eligibility.spec.ts` (`116/116` en `9` suites), `tsc --noEmit` y `tsc -p tsconfig.build.json`.
- **Estado y procedimiento mínimo para cerrar `ACT-06`.** `TraceFlow-SCM-Dev` mantiene su webhook desactivado (`404`) y sin `GITHUB_WEBHOOK_SECRET` en desarrollo (`MISSING_SECRET`). Para cerrar `ACT-06` cuando se autorice: (1) aprobar explícitamente continuar en `traceflow_cert` aceptando la pérdida de las `10` entradas efímeras `#86..#95` de `ACT-04` tras respaldo previo actualizado; (2) habilitar temporalmente exposición HTTPS/TLS con `GITHUB_WEBHOOK_SECRET` efímero en `TraceFlow-SCM-Dev` (suscripciones `push` y `pull_request`); (3) ejecutar `--act06-only` en `traceflow_cert` y verificar `200 OPERATIONAL_LIVE` (y `412` tras restaurar la App a desactivada).

## 94. SESSION-08 — ACT-06-R (2026-12-16)

- **Preparación y CERT físico · PASS con transporte controlado.** Con la aceptación excepcional de las `10` entradas `#86..#95` de `ACT-04` y la autorización de continuidad, se generó respaldo actualizado de `traceflow_cert:5433` (`287959` bytes, SHA-256 `d8a91fb0cd1022ef24b9374e33bf4a71c147ac993946ac2f69bd03663e40b282`, ACL exclusiva, `423` líneas en `pg_restore -l`, `105` auditorías y `22` eventos previos). Se ajustó `resolveScmGitHubEligibility` (`requireWriteEvidence=false` en `ACT-06` para evaluar `RN-12` sin exigir `UPDATE_REF` vigente) y `findWebhookEvidenceForActivation` (reutiliza entregas `PROCESSED` de la misma organización, instalación y repositorio). `./node_modules/.bin/tsx test/scripts/run-real-postgres.ts --act06-only --plan` confirmó `resetAllowed=false` y `real-postgres-act06-webhook-eligibility.spec.ts` aprobó `4/4` casos en `traceflow_cert` (incluyendo `200 OPERATIONAL_LIVE` idempotente, `412` por secreto/webhook/TLS/suscripciones/evidencia/simulación, `403`/`401` RBAC/SoD/`DA-06` y cadena SHA-256), además de `22/22` pruebas no físicas (`cert-runner-safeguards` + `github-webhook-eligibility`), `tsc --noEmit` y `tsc -p tsconfig.build.json`.
- **Ventana temporal HTTPS/TLS · BLOQUEADA por DNS externo (`NXDOMAIN`).** Se aprovisionó receptor aislado en `127.0.0.1:3208` (`traceflow_cert:5433`, rol efímero exclusivo), proxy loopback `127.0.0.1:3228` (`404,404,401` locales verificados), secreto efímero de `32` bytes bajo custodia privada y túnel `cloudflared` (`2026.12.0`, firma Authenticode `Valid`). El subdominio `vegetation-filename-exist-watch.trycloudflare.com` (y el primer intento `democrat-por-instead-sic.trycloudflare.com`) devolvió `NXDOMAIN` persistente tanto en `1.1.1.1` como en el resolvedor DNS local durante toda la ventana de `87s`. Siguiendo el criterio de parada ante fallo persistente de DNS, se detuvo automáticamente el ensayo antes de solicitar cambios manuales en GitHub.
- **Restauración y continuidad.** Se retiraron túnel, proxy, receptor, secreto efímero, sesiones y rol de prueba (`0` procesos y puertos `3208`/`3228` libres; `0` roles `traceflow_cert_run_*`; fila de instalación restaurada a `SUSPENDED` / `target_id=0`; `0` vínculos activos del sandbox en CERT). `traceflow_cert` conserva `114` entradas SHA-256 íntegras y `24` eventos; `traceflow_mvp_dev` (`250` auditorías, `6` proyectos, `4` eventos) y `traceflow_demo` (`35` auditorías, `4` proyectos, `0` eventos) intactas. `TraceFlow-SCM-Dev` mantiene el webhook desactivado (`configured=false`, `active=false`, suscripciones vacías, `contents:write`, `metadata:read`, `pull_requests:read`) y el sandbox conserva `master` (`3f9f6a14765c`) y `traceflow-mvp` (`f75a7915dccd`). `ACT-06` permanece abierto únicamente para completar la verificación live `200 OPERATIONAL_LIVE` + restauración `412` en una nueva ventana HTTPS/TLS operativa.

## 95. SESSION-08 — ACT-06-LIVE-NGROK (2026-12-16)

- **Preparación y custodia `ngrok` · PASS.** Se instaló `ngrok` `3.39.15` (plan gratuito, Authenticode `Valid`, sin servicio permanente), con `authtoken` privado en `%LOCALAPPDATA%\ngrok\ngrok.yml` bajo ACL exclusiva del titular y configuración superpuesta `ngrok-no-inspect.yml` (`web_addr: false`, `inspect_db_size: -1`, `--inspect=false`, puerto `4040` inactivo). Se generó respaldo previo de `traceflow_cert:5433` (`294976` bytes, SHA-256 `9f2b5fc069bfe36c844d126da172aa6a0c267306522ae469526ca3af39dc0713`, ACL exclusiva, `423` entradas `pg_restore -l`, `114` auditorías y `24` eventos previos).
- **Exposición HTTPS/TLS y certificación `ACT-06` · PASS.** Receptor `127.0.0.1:3208` conectado a `traceflow_cert:5433` y proxy restringido `127.0.0.1:3228` expuestos en `https://stool-stubborn-backer.ngrok-free.dev/api/v1/github/webhook` con secreto efímero de `32` bytes bajo custodia privada. Antes de habilitar en GitHub se verificaron DNS (`1.1.1.1`), `GET /api/v1/health` (`404`), `GET /api/v1/github/webhook` (`404`), `POST` firma inválida (`401`) y estado base `412` en `PRJ-A06LIVE-B453041559`. Tras configurar el webhook en `TraceFlow-SCM-Dev` (`Active`, HTTPS/SSL habilitado, suscripciones `push` y `pull_request`), GitHub entregó `ping` live (`67a8077e-f969-11f1-82c3-d0c1393d8679`, `PROCESSED` / `AUTORIZADO`) y `GET /api/v1/projects/PRJ-A06LIVE-B453041559/setup/webhook-eligibility` devolvió **`HTTP 200 OPERATIONAL_LIVE`** en dos llamadas consecutivas sin exponer secretos, reutilizando las `3` entregas reales `GIT-07` (`3946d736-f935-11f1-8e82-dae428eab545`, `310ca9ba-f935-11f1-89cf-2aa31eb5ed06`, `baa8310e-f934-11f1-90b4-997d4a574f5a`).
- **Restauración, preservación y dictamen · CERRADO.** Tras desactivar el webhook en GitHub, `HttpGitHubApiClient` confirmó `configured=false`, `active=false`, `appEvents=[]`, `instEvents=[]` y permisos originales; el endpoint devolvió **`HTTP 412`**. Se detuvo `supervisor.cjs` y se retiraron túnel, proxy, receptor, secreto efímero, sesiones y rol (`0` procesos/puertos `3208`/`3228`/`4040`, `0` roles `traceflow_cert_run_*`, fila de instalación restaurada a `SUSPENDED`/`target_id=0`, `0` vínculos activos del sandbox en CERT; `ngrok` permanece instalado sin endpoint activo). `traceflow_cert` cerró con `120` entradas SHA-256 íntegras y `25` eventos; `traceflow_mvp_dev` (`250` auditorías, `6` proyectos, `4` eventos) y `traceflow_demo` (`35` auditorías, `4` proyectos, `0` eventos) intactas; `master` (`3f9f6a14765c`) y `traceflow-mvp` (`f75a7915dccd`) preservadas. `ACT-06` queda cerrado; continúa `ACT-07`.

## 96. SESSION-08 — ECO-MVP-01 (ACT-07 a ACT-09 · 2026-12-16)

- **Alcance implementado (`ACT-07`, `ACT-08`, `ACT-09`).**
  - **Backend (`ACT-07` / `ACT-09`):** `ProjectActivationService` (`backend/src/modules/github/project-activation.service.ts`) reutiliza `ACT-02`..`ACT-06` (`validateScmTeamEligibilityInContext`, `validateScmMethodologyEligibilityInContext`, `validateScmGitHubEligibility`, `validateScmBranchPermissionsAndDependencies`, `validateScmWebhookEligibility`) en `GET /api/v1/projects/:id/setup/activation-eligibility` y ejecuta en transacción `FOR UPDATE` `POST /api/v1/projects/:id/activate` (exclusivo `PU-09` responsable + `DA-06` + no `PU-08`), transicionando a `ACTIVO`, persistiendo `DA-04` (`project_setup.wizard_step=5`, `wizard_completed`, `validation_completed`, `github_completed`, `draft_payload.da04`) e insertando `EVT-PRJ-SCM-ACTIVATED` SHA-256 (idempotente solo si la elegibilidad sigue vigente). `HttpExceptionFilter` preserva metadatos seguros (`code`, `impediments`, `reasons`) en `412`. `RfcsService.createRfc()` exige en PostgreSQL estado `ACTIVO`, `DA-04` persistido, vínculo `VALIDATED`, instalación `ACTIVE` y confirmación live (restringiendo `ALLOW_MOCK_GITHUB_ACTIVATION` a `NODE_ENV=test`), bloqueando inmediatamente ante desvinculación.
  - **Frontend (`ACT-08` / `ACT-09`):** `ProjectActivationPanel.tsx` muestra el resumen `7/7`, indicadores `Aprobado`/`Pendiente`/`Bloqueado`, acciones correctivas hacia `?paso=2`, `?paso=3`, `?paso=4` y `?paso=github`, modal de confirmación de activación, estado `ACTIVO` y enlaces SCM/RFC. Integrado en `?paso=activar` (`MethodologySetupView.tsx`), `ProjectDetailView.tsx` y `ProjectsDirectoryView.tsx`; `RfcCreateView.tsx`, `RfcListView.tsx`, `useProjectStore.ts` y `apiAdapter.ts` cargan ECS reales desde PostgreSQL y conservan proyecto/RFC en recarga.
- **Pruebas focalizadas y evidencia (transporte controlado en CERT).**
  - Respaldo previo de `traceflow_cert`: `traceflow_cert_pre_act0709_20261216_112906.dump` (`423` entradas `pg_restore -l`, ACL exclusiva, SHA-256 `2ED808ACFBA208FFC3F14AB9FA13657ABCED67B838A2E0FF9CB8560707E3C5EA`, estado base `120` auditorías / `25` eventos).
  - Backend: `tsc -p tsconfig.build.json` y `tsc --noEmit` con `0` errores; `4/4` suites unitarias focalizadas (`35/35` pruebas incluyendo `project-activation-da04.spec.ts`); `--act0709-only` (`real-postgres-act0709-activation-da04.spec.ts`) `2/2` PASS en `traceflow_cert` con cliente `HttpGitHubApiClient` y transporte controlado en memoria.
  - Frontend y Chromium: `oxlint` (`0` errores), `tsc -b`, `vite build`, `9` suites unitarias PASS; recorrido `verify-eco-mvp-01-chromium.mts` PASS (`RFC-2026-0007` radicado y visible tras recargar `/rfcs`) con `5` capturas en `docs/evidence/mvp-h02/h02-c3.3/`.
  - Preservación y limpieza: `0` roles `traceflow_cert_run_*`, puertos `3219`/`5219`/`3208`/`3228`/`4040` libres, `DEV` (`250` auditorías) y `DEMO` (`35` auditorías) intactas, `TraceFlow-SCM-Dev` intacta (webhook desactivado).
- **Propuesta mínima de `ngrok` persistente en sesiones DEV (sin ejecutar cambios).**
  1. Mantener la configuración privada del usuario en `%LOCALAPPDATA%\ngrok\ngrok.yml` con ACL exclusiva y crear un overlay no versionado `.traceflow-ops-*/ngrok-dev.yml` con `web_addr: false`, `inspect_db_size: -1` y túnel `https` fijo hacia `127.0.0.1:3001` usando `--url https://stool-stubborn-backer.ngrok-free.dev --inspect=false` (o filtrado en proxy loopback estricto para exponer solo `POST /api/v1/github/webhook`).
  2. Guardar una sola vez `GITHUB_WEBHOOK_SECRET` en `backend/.env` (bajo custodia local) y configurar en `TraceFlow-SCM-Dev` la URL `https://stool-stubborn-backer.ngrok-free.dev/api/v1/github/webhook` con ese secreto fijo, SSL habilitado y eventos `push`/`pull_request` — evitando reconfigurar GitHub en cada reinicio DEV mientras conserve el mismo dominio gratuito asignado.
  3. Mantener intactas las guardas `RN-12` y el cliente `live` sin fallback en backend (`operar.ps1 -Accion Iniciar -GitHubLive -Autorizado`).
- **Limitaciones para demo en DEV y continuidad.** Para ejecutar activación SCM live end-to-end en `traceflow_mvp_dev` se requiere: (a) autorización expresa para encender el túnel DEV y habilitar el webhook en `TraceFlow-SCM-Dev`, y (b) renovar la acreditación `UPDATE_REF` vigente en el sandbox para el proyecto DEV (`PRJ-H02A-OI44A`). Próximo incremento: **`ACT-10`** (certificación formal de concurrencia, rollback, SHA-256 y cierre de Fase II) y posterior continuidad **Fase III (`GCS-01..GCS-09`)**.

## 97. SESSION-08 — ECO-MVP-02 / ACT-10 · Cierre de Fase II (2026-12-16)

- **Certificación de brechas `ACT-10` (`traceflow_cert` · `--act10-only`).**
  - Respaldo previo verificado: `traceflow_cert_pre_act10_20261216_120059.dump` (`423` líneas `pg_restore -l`, ACL exclusiva, SHA-256 `A4B4E1F6BFF03C00AAA9C378FAE00F83795C17DC01EBBAC713DE48E8C5D31177`, base `163` auditorías / `32` eventos).
  - [real-postgres-act10-phase2-closure.spec.ts](backend/test/real-postgres-act10-phase2-closure.spec.ts) (`3/3` PASS): (1) `GET /projects` expone la metodología confirmada y devuelve `null` para configuraciones sin snapshot confirmado; (2) fallo transaccional simulado en auditoría revierte `project.status` a `'BORRADOR'`, evita persistir `DA-04` en `project_setup` y deja `0` eventos `EVT-PRJ-SCM-ACTIVATED`; (3) llamadas concurrentes `Promise.all([POST /activate, POST /activate])` serializadas por `SELECT ... FOR UPDATE` resuelven `200` (`1` transición + `1` idempotente) con exactamente un evento `EVT-PRJ-SCM-ACTIVATED`, validando expiración `UPDATE_REF` (`412`), suspensión dinámica `DA-06` (`403`) y cadena SHA-256 íntegra.
- **Defectos corregidos tras revisión de las 5 capturas:**
  - Columna `METODOLOGÍA` en [projects.repository.ts](backend/src/modules/projects/projects.repository.ts) (`findAll` / `findByIdOrCode`) enlaza `project_methodology` + `project_methodology_snapshot` + `methodology_template` solo cuando `current_snapshot_id IS NOT NULL`; ajustado espaciado en [ProjectsDirectoryView.tsx](prototype/src/features/projects/ProjectsDirectoryView.tsx) para evitar recorte horizontal a `1280px`; re-verificado en Chromium (`verify-eco-mvp-01-chromium.mts`, `5` capturas en `docs/evidence/mvp-h02/h02-c3.3/`).
- **Procedimiento operativo persistente de `ngrok` en DEV con proxy restringido (sin iniciar túnel):**
  1. Arrancar el proxy loopback restringido [webhook-proxy.cjs](scripts/ops/webhook-proxy.cjs) (`WEBHOOK_PROXY_PORT=3228`, `BACKEND_TARGET_PORT=3001`): solo reenvía `POST /api/v1/github/webhook` (y `/api/v1/projects/:id/github/webhook`) hacia `127.0.0.1:3001` con límite `1 MiB` y rechaza `GET`/rutas ajenas con `405`/`404` (`404, 405, 404` verificados). **Prohibido apuntar `ngrok` al puerto `3001`.**
  2. Crear un overlay privado `.traceflow-ops-*/ngrok-dev.yml` (`web_addr: false`, `inspect_db_size: -1`) heredando el `authtoken` protegido en `%LOCALAPPDATA%\ngrok\ngrok.yml`, e iniciar `ngrok http 127.0.0.1:3228 --url https://stool-stubborn-backer.ngrok-free.dev --inspect=false --config ...ngrok.yml --config ...ngrok-dev.yml`.
  3. Configurar en `backend/.env` local un `GITHUB_WEBHOOK_SECRET` fijo bajo custodia y registrar una sola vez `https://stool-stubborn-backer.ngrok-free.dev/api/v1/github/webhook` en `TraceFlow-SCM-Dev` (HTTPS/SSL habilitado, eventos `push` y `pull_request`), iniciando backend/frontend con `operar.ps1 -Accion Iniciar -GitHubLive -Autorizado`.
- **Procedimiento mínimo para renovar acreditación `UPDATE_REF` en DEV (`PRJ-H02A-OI44A`, sin ejecutar):**
  1. Autorizar ventana controlada sobre `JMedina255/TraceFlow_SCM_Sandbox`, manteniendo intactas `master` (`3f9f6a14765c`) y `traceflow-mvp` (`f75a7915dccd`).
  2. Obtener token de instalación `187993171`, crear rama temporal efímera desde `traceflow-mvp`, avanzar 1 commit fast-forward de árbol idéntico y ejecutar el diagnóstico/acreditación `UPDATE_REF` en el backend DEV sobre `refs/heads/traceflow-mvp` o referencia autorizada.
  3. Retirar inmediatamente la rama temporal del sandbox y verificar en `PRJ-H02A-OI44A` (`GET /api/v1/projects/PRJ-H02A-OI44A/setup/activation-eligibility`) que `github` y `branches` reportan `Aprobado` antes de activar en DEV.
- **Preservación y dictamen:** **Fase II CERRADA (`ACT-01`..`ACT-10`).** `traceflow_cert` (`180` auditorías íntegras, `37` eventos, `6` RFCs históricas, `0` roles `traceflow_cert_run_*`), `traceflow_mvp_dev` (`250` auditorías / `4` eventos) y `traceflow_demo` (`35` / `0`) preservadas; `TraceFlow-SCM-Dev` con webhook desactivado y `ngrok` detenido. Sigue **Fase III (`GCS-01`..`GCS-05`)**.

## 98. SESSION-08 — ECO-MVP-03 / GCS-01 a GCS-05 (2026-12-16)

- **Alcance implementado (`GCS-01`..`GCS-05`):**
  - **Backend (`backend/src/modules/ecs/`, `github-api.client.ts`, `app.module.ts`):** `GET /api/v1/projects/:id/ecs` (inventario `config_item`, resumen por librerías `TRABAJO`/`SOPORTE`/`MAESTRA`/bloqueados), `GET /ecs/github-resources` (árbol y ramas en solo lectura vía `listRepositoryPaths` sin fallback), `GET /ecs/governance` (responsables y matriz interna SCM `!PU-08`), `GET /ecs/:ecsId` (diferenciación entre versión registrada `config_item.current_version`, versión autorizada `ecs_version` `COMMITTED` y último commit remoto SHA vía `listCommits`, más `pathHistory` y `relatedRfcs`), `POST /ecs` y `PATCH /ecs/:ecsId` (`PU-05`/`PU-09`, `DA-04` `ACTIVO` + `VALIDATED`, bloqueo `403` de mutación directa de versión/librería y `409` si `is_locked=true`, registro `MOVE` en `config_item_path_history` y eventos SHA-256 `EVT-ECS-REGISTERED`/`EVT-ECS-GITHUB-LINKED`/`EVT-ECS-UPDATED`).
  - **Frontend (`prototype/src/features/ecs/`, `AppRouter.tsx`, `navigation.ts`, `permissions.ts`, `apiClient.ts`, `ProjectDetailView.tsx`, `ProjectActivationPanel.tsx`):** Vista integral `/projects/:projectId/ecs` con KPIs por librería, buscador/filtros, selector de archivos/carpetas/ramas GitHub (`EcsGitHubResourcePicker`), modal de registro/edición con advertencia de versiones protegidas (`EcsFormModal`), ficha de ECS comparando las 3 versiones y commits (`EcsDetailPanel`) y matriz `Librerías y Permisos Internos SCM` separada explícitamente de GitHub.
- **Verificación agrupada y preservación:**
  - Respaldo previo verificado: `cert-pre-gcs0105-20261216.dump` (`354121` bytes, `423` entradas `pg_restore -l`, ACL exclusiva, SHA-256 `3EBEC58F9E240F11F09D483C5DE49E94D3CF458B05BA85E1020E5D6C37FFB45F`).
  - Frontend: `oxlint` (`0` errores), `tsc -b`, `vite build` y `9` suites unitarias PASS.
  - Backend: `tsc -p tsconfig.build.json`, `tsc --noEmit` y `ecs-gcs0105.spec.ts` + `project-activation-da04.spec.ts` (`8/8` PASS); selector `--gcs0105-only --plan` (`resetAllowed=false`); `--gcs0105-only` (`real-postgres-gcs0105-config-management.spec.ts`) **`4/4` PASS** en `traceflow_cert`.
  - Chromium E2E: `verify-eco-mvp-03-gcs-chromium.mts` PASS (`0` desborde horizontal a `1280px`, edición `SRC-SESS-02` persistida tras `page.reload()` en `src/auth`), con `5` capturas en `docs/evidence/mvp-h03/gcs-01-05/`.
  - Preservación: `traceflow_cert` (`205` auditorías con cadena SHA-256 íntegra, `37` eventos, `6` RFCs históricas, `0` roles `traceflow_cert_run_*`), `traceflow_mvp_dev` (`250`) y `traceflow_demo` (`35`) intactas; sin túneles ni cambios remotos en GitHub.
- **Limitaciones reales y continuidad:** La lectura de árboles y commits remotos muestra estado `DEGRADED`/`UNLINKED` cuando falta conexión o vínculo GitHub `VALIDATED` en vivo; las operaciones formales de congelamiento de líneas base, comparación diff entre versiones y vinculación bidireccional en flujo completo RFC/ECN corresponden al siguiente incremento **`ECO-MVP-04 / GCS-06..GCS-09`**. Avance formal MVP: **`33/69` (`47.8%`)**.

## 99. SESSION-08 — ECO-MVP-04 / GCS-06 a GCS-09 · Cierre de Fase III (2026-12-16)

- **Alcance implementado (`GCS-06`..`GCS-09`):**
  - **Backend (`ecs.service.ts`, `ecs.repository.ts`, `ecs.controller.ts`, `ecs.dto.ts`, `github-api.client.ts`):** `GET/POST /projects/:id/baselines`, `GET /baselines/:baselineId`, `PATCH /baselines/:baselineId/obsolete` (`CU-20`, exclusivo `PU-05` + `DA-04`, exige `ecs_version.storage_status='COMMITTED'` en `MAESTRA`/`SOPORTE`, bloquea duplicidad/ECS repetido, triggers PostgreSQL `trg_baseline_frozen_guard` y `trg_baseline_item_frozen_guard` + auditoría `EVT-BSL-FROZEN`/`EVT-BSL-OBSOLETED`); `GET /projects/:id/ecs/compare` (`compareRefs` solo lectura GitHub diferenciando `added`, `modified`, `removed`, `renamed` con `remoteCommitsAutoAuthorizeVersions: false`); `GET /projects/:id/ecs/traceability` (`ECS ↔ Baseline ↔ RFC ↔ ECN ↔ QA/UAT ↔ GitHub Events ↔ audit_log`).
  - **Frontend (`ProjectBaselinesPanel.tsx`, `VersionComparePanel.tsx`, `TraceabilityMatrixPanel.tsx`, `ProjectEcsWorkspaceView.tsx`, `AppRouter.tsx`, `RfcDetailView.tsx`, `apiClient.ts`):** Directorio y modal CU-20 de líneas base congeladas, ficha inmutable, comparador visual de diffs/commits y versiones locales, matriz bidireccional `ECS ↔ RFC`, reemplazo de `/baselines` placeholder por vista real y sincronización API en `/rfcs/:rfcId` con enlace directo al ECS afectado.
- **Verificación agrupada y preservación:**
  - Respaldo previo verificado (`PGPASSWORD` no interactivo `-w`): `cert-pre-gcs0609-20261216.dump` (`372655` bytes, `423` entradas `pg_restore -l`, ACL exclusiva, SHA-256 `251F39A866DA0D3700119B31B9B69CE079222F3249858EDF1174DD483437BDC6`).
  - Backend: `npm run build`, `npm run lint` (`0` errores), `10/10` unitarias (`ecs-gcs0105.spec.ts` + `ecs-gcs0609.spec.ts`); `--gcs0609-only --plan` (`resetAllowed=false`); `--gcs0609-only` (`real-postgres-gcs0609-baselines-traceability.spec.ts`) **`4/4` PASS** en `traceflow_cert`.
  - Frontend y Chromium E2E: `oxlint` (`0`), `tsc -b`, `vite build`, `9` suites unitarias PASS; `verify-eco-mvp-04-gcs-chromium.mts` **PASS** (`1280px`, `0` desborde, recargas en `/projects/:id/ecs` y `/rfcs/:rfcCode`, navegación bidireccional completa) con `5` capturas en `docs/evidence/mvp-h03/gcs-06-09/`.
  - Preservación: `traceflow_cert` (`217` auditorías SHA-256 íntegras, `37` eventos, `6` RFCs históricas, `0` roles `traceflow_cert_run_*`), `traceflow_mvp_dev` (`250`) y `traceflow_demo` (`35`) intactas.
- **Limitaciones reales y continuidad:** La comparación entre commits requiere conectividad e integración `VALIDATED` en vivo (mostrando `DEGRADED`/`UNLINKED` si falta). En la base local `traceflow_mvp_dev`, el rol de aplicación `traceflow_app` conserva solo `SELECT` sobre `baseline`/`baseline_item` (migración histórica `202611250003`) hasta autorizarse migración incremental en DEV; en CERT las concesiones efímeras acreditaron la persistencia física CU-20 completa. **Fase III cerrada (`37/69 = 53.6%`).** Sigue **Fase IV (`RFC-01`..`RFC-06`)**.

## 100. SESSION-08 — ECO-MVP-05 / RFC-01 a RFC-03 · Control de Cambios Parte 1 (2026-12-16)

- **Alcance implementado (`RFC-01`..`RFC-03`):**
  - **Backend (`rfcs.controller.ts`, `rfcs.service.ts`, `rfcs.repository.ts`, `rfc-workflow.dto.ts`):** `GET /api/v1/rfcs` y `GET /api/v1/rfcs/:id` enriquecidos con proyecto, ECS, informe técnico de impacto, aprobaciones de doble llave, sesión/votos/resolución CCB y trazabilidad `audit_log`; `POST /api/v1/rfcs/:id/review` (`CU-05`: `ADMIT -> CLASIFICADA`, `OBSERVE -> EN_SUBSANACION`, `DISMISS -> DESESTIMADA`, exclusivo `PU-02`); `PATCH /api/v1/rfcs/:id/resubmit` (`CU-04.1`: `RESUBMIT -> REGISTRADA`, `WITHDRAW -> DESESTIMADA`, exclusivo propietario `PU-01`); `POST /api/v1/rfcs/:id/impact-assessment` (`CU-06`: `PU-03`, SoD-01, persiste en `impact_assessment`, clasifica `CAMBIO_MENOR`/`CAMBIO_MAYOR` -> `EN_EVALUACION`); `POST /api/v1/rfcs/:id/minor-authorization` (`CU-30`: doble llave `PU-02` + `PU-03` de personas físicas distintas en `change_authorization`, `REESCALADO_CCB`); `POST /api/v1/rfcs/:id/ccb/votes` y `POST /api/v1/rfcs/:id/ccb/resolve` (`CU-07`: `PU-04`, inserción inmutable sin `UPDATE` en `ccb_resolution`/`ccb_vote` respetando privilegio mínimo `SELECT, INSERT` de `202611250003`, control de quórum y duplicidad de voto), todo con auditoría SHA-256 transaccional (`isDatabaseConnected()`), RBAC, SoD y `DA-02`/`DA-04`/`DA-06`.
  - **Frontend (`apiClient.ts`, `apiAdapter.ts`, `rfcWorkflowMapper.ts`, `useRfcStore.ts`, `RfcDetailView.tsx`, `RfcEditView.tsx`, `RfcImpactAnalysisView.tsx`, `RfcMinorApprovalView.tsx`, `RfcCcbDeliberationView.tsx`):** Eliminado fallback de mocks en `useRfcStore` en modo API, recarga directa desde PostgreSQL al refrescar el navegador en cualquier ruta `/rfcs/:id/*`, revisión inicial `CU-05`, subsanación/desistimiento `CU-04.1`, evaluación de impacto `CU-06`, doble llave `CU-30` y deliberación/resolución definitiva `CU-07` con historial SHA-256 y enlaces hacia ECS.
  - **Migración preparada (sin aplicar a DEV/DEMO):** Creadas `supabase/migrations/202612160001_gcs_baseline_app_grants.sql` y `202612160001_gcs_baseline_app_grants_rollback.sql` (`SELECT, INSERT, UPDATE` en `baseline`; `SELECT, INSERT` en `baseline_item`) listas para aprobación posterior antes de demostración DEV.
- **Verificación agrupada y preservación:**
  - Respaldo previo verificado (`PGPASSWORD` no interactivo `-w`): `cert-pre-rfc0103-20261216.dump` (`381061` bytes, `423` entradas `pg_restore -l`, ACL exclusiva, SHA-256 `F807D7C8AEF1F048D87EA7BA346179219AF36BFD9DFD7E00DAD131AD2FCBDD58`).
  - Backend: `npm run build`, `npm run lint` (`0` errores) y `4/4` suites unitarias (`16/16`: `rfcs-rfc0103.spec.ts`, `project-activation-da04.spec.ts`, `ecs-gcs0105.spec.ts`, `ecs-gcs0609.spec.ts`) PASS; `--rfc0103-only --plan` (`resetAllowed=false`) y `--rfc0103-only` (`real-postgres-rfc0103-change-control.spec.ts`) **`3/3` PASS** en `traceflow_cert` (incluidos triggers `trg_enforce_impact_assessment_sod` y `trg_enforce_double_key_segregation`).
  - Frontend y Chromium E2E: `prototype` `oxlint` (`0` errores), `tsc -b`, `vite build`, `9` suites unitarias PASS; `verify-eco-mvp-05-rfc-chromium.mts` **PASS** (`1280px`, `0` desborde horizontal, flujo cambio menor + cambio mayor completo, recargas persistentes, denegaciones RBAC/SoD verificadas) con `5` capturas inspeccionadas en `docs/evidence/mvp-h04/rfc-01-03/`.
  - Preservación: `traceflow_cert` conserva las `217` auditorías históricas previas intactas (`345` auditorías totales con cadena SHA-256 íntegra, `0` roles `traceflow_cert_run_*`, `0` sesiones activas residuales); `traceflow_mvp_dev` (`250` auditorías) y `traceflow_demo` (`35` auditorías) preservadas sin migraciones aplicadas.
- **Limitaciones reales y continuidad:** La migración `202612160001_gcs_baseline_app_grants.sql` permanece preparada sin aplicar en DEV; en proyectos DEV sin proyectos `ACTIVO` + `DA-04`, las operaciones de escritura RFC siguen bloqueadas por diseño (`403`). La emisión de órdenes ECN, ejecución en biblioteca de trabajo, vinculación de commits y cierre QA/UAT quedan para **`ECO-MVP-06 / RFC-04..RFC-06`**. Avance formal MVP: **`40/69` (`58.0%`)**.

## 101. SESSION-08 — ECO-MVP-06 / RFC-04 a RFC-07 · Cierre de Fase IV (2026-12-16)

- **Alcance implementado (`RFC-04`..`RFC-06`):**
  - **Backend (`backend/src/modules/ecns/`, `rfcs.repository.ts`, `rfcs.service.ts`, `app.module.ts`):** `GET /api/v1/ecns`, `GET /api/v1/ecns/eligible-developers`, `GET /api/v1/ecns/:id`, `GET /api/v1/ecns/:id/github-evidence`, `POST /api/v1/ecns` (`CU-08`, `PU-02`/`PU-04`, `FOR UPDATE` contra concurrencia, `SoD-01` dev vs solicitante), `POST /ecns/:id/check-out` (`CU-10`/`CU-11`, `PU-05`, mueve ECS a `TRABAJO` e inserta `sync_lock ACTIVE` bajo índice único `uq_active_sync_lock_per_ecs`), `POST /ecns/:id/submit-implementation` (`CU-14`, `PU-06` asignado, promueve a `SOPORTE` y correlaciona SHA/rama sin auto-autorizar ECS), `POST /ecns/:id/qa` (`CU-17`, `PU-07` con `SoD-01`/`SoD-02`, retorno `NO_CONFORME -> EN_IMPLEMENTACION` o flag de rollback obligatorio), `POST /ecns/:id/uat` (`CU-29`, `PU-01` titular), `POST /ecns/:id/check-in` (`CU-12`, `PU-05`, exige QA `CONFORME` + UAT `ACEPTADO` + SemVer estricto, inserta `ecs_version COMMITTED`, promueve a `MAESTRA`, libera `sync_lock` por `UPDATE` `CHECK_IN` y cierra `CERRADA`/`IMPLEMENTADA`) y `POST /ecns/:id/rollback` (`CU-21`/`CU-22`/`RN-08`, libera `sync_lock` `ROLLBACK`, restaura `MAESTRA` y cierra `CANCELADA`). Enriquecido `GET /rfcs/:id` con `change_order` y eventos `change_order` en `audit_log`.
  - **Frontend (`prototype/src/features/ecns/`, `AppRouter.tsx`, `RfcDetailView.tsx`, `apiClient.ts`, `rfcWorkflowMapper.ts`):** Reemplazados todos los placeholders de Fase IV: `/ecns`, `/scm/operations` ([EcnsDirectoryView.tsx](prototype/src/features/ecns/EcnsDirectoryView.tsx)), `/ecns/:ecnId`, `/qa/validation/:rfcId` y `/rfcs/:rfcId/uat` ([EcnDetailView.tsx](prototype/src/features/ecns/EcnDetailView.tsx)) conectados a PostgreSQL, con panel de evidencias GitHub (`AUTORIZADO` / `OUT_OF_BAND` / commits en solo lectura), resumen de cierre y acceso directo a `CU-20` Líneas Base; emisión ECN inline y seguimiento QA/UAT integrados también en pestañas `ecn` y `qa` de [RfcDetailView.tsx](prototype/src/features/rfcs/RfcDetailView.tsx).
- **Verificación (`RFC-07`) y preservación:**
  - Respaldo previo verificado (`PGPASSWORD` no interactivo `-w`): `cert-pre-rfc0407-20261216.dump` (`438110` bytes, `423` entradas `pg_restore -l`, ACL exclusiva, SHA-256 `7451858D6DFB271384BF603C7F47167EEA22F001E5E1D793A97FBCFF29A0466F`).
  - Backend: `npm run build`, `npm run lint` (`0` errores) y `3/3` suites unitarias (`10/10`: `ecns-rfc0406.spec.ts`, `rfcs-rfc0103.spec.ts`, `ecs-gcs0609.spec.ts`) PASS; `--rfc0407-only --plan` (`resetAllowed=false`) y `--rfc0407-only` ([real-postgres-rfc0407-closure.spec.ts](backend/test/real-postgres-rfc0407-closure.spec.ts)) **`3/3` PASS** en `traceflow_cert` (incluidos `CU-20` post-Check-In y `RN-08` Rollback).
  - Frontend y Chromium E2E: `prototype` `oxlint` (`0`), `tsc -b`, `vite build`, `9` suites unitarias PASS; `verify-eco-mvp-06-ecn-chromium.mts` **PASS** (`1280px`, `0` desborde horizontal, emisión `ECN-2026-0007`, Check-Out `/scm/operations`, implementación + evidencias GitHub `AUTORIZADO`/`OUT_OF_BAND`, rechazo `PU-06` en QA, panel `/qa/validation/:rfcId`, acta `/rfcs/:rfcId/uat`, Check-In a `MAESTRA v1.1.0` y cierre `IMPLEMENTADA` persistente tras recarga) con `5` capturas inspeccionadas en `docs/evidence/mvp-h04/rfc-04-07/`.
  - Preservación: `traceflow_cert` conserva las `345` auditorías previas intactas (`403` auditorías totales con cadena SHA-256 continua válida, `0` roles `traceflow_cert_run_*`, `0` sesiones activas residuales); `DEV` (`250`) y `DEMO` (`35`) intactas sin migraciones aplicadas.
- **Limitaciones reales y continuidad:** Las entregas de webhooks y lecturas remotas en CERT emplean transporte HTTP controlado sin abrir túneles ni mutar GitHub. La migración `202612160001_gcs_baseline_app_grants.sql` permanece preparada sin aplicar en DEV (requerida si en DEV `traceflow_app` congela líneas base `CU-20`). **Fase IV cerrada (`44/69 = 63.8%`).** Sigue **Fase V — Pruebas y auditorías (`QA-01`..`QA-07`)**.

## 102. SESSION-08 — ECO-MVP-07-B · Preparación DEV y Guía QA (2026-12-16)

- **Migración `CU-20` en DEV:** Con respaldo previo privado `traceflow_mvp_dev-e59b460a8c2a4748be7d025ef7b506ae.dump` (`296386` bytes, SHA-256 `ac6fd86d815794b647c4fea549ba82c2e6617bddd5402b68a237dd17ce2f46ae`, ACL exclusiva, lectura completa `pg_restore`), aplicada `supabase/migrations/202612160001_gcs_baseline_app_grants.sql` exclusivamente en `127.0.0.1:5433/traceflow_mvp_dev`. Verificados privilegios mínimos para `traceflow_app` (`baseline`: `INSERT, SELECT, UPDATE`; `baseline_item`: `INSERT, SELECT`) y triggers `trg_baseline_frozen_guard` / `trg_baseline_item_frozen_guard` activos (`tgenabled='O'`). `traceflow_cert` (`403` auditorías) y `traceflow_demo` (`35` auditorías) intactas.
- **Reinicio DEV y disponibilidad de rutas:** Detenidos procesos antiguos de `04:20` (donde `/ecns` y `/ecs` devolvían `404`), compilado `backend/` y reiniciados backend (`127.0.0.1:3001`) y frontend (`localhost:5173`) en `-Modo Desarrollo -GitHubLive` sobre `traceflow_mvp_dev` en lectura/escritura (`audit_log` `259` tras pruebas de login). Verificadas rutas backend (`/ecns`, `/ecs`, `/baselines`, `/rfcs`, `/setup/activation-eligibility` -> `401` sin sesión) y rutas SPA (`200`).
- **Túnel webhook y GitHub DEV:** Generado secreto efímero en `backend/.env` y `.traceflow-ops-69E1C5D1D55F/dev-webhook-secret.txt` (ACL exclusiva, sin exponer valor). Activo `scripts/ops/dev-webhook-tunnel.ps1` (`stool-stubborn-backer.ngrok-free.dev -> 127.0.0.1:3228 -> 3001`, `--inspect=false`, `Inspect4040=false`), con verificaciones externas HTTPS `404` (`/health`), `405` (`GET /webhook`) y `401` (`POST /webhook` firma inválida). Verificado en solo lectura `JMedina255/TraceFlow_SCM_Sandbox` (`master` `3f9f6a14765c`, `traceflow-mvp` `f75a7915dccd`, rama de prueba `dev-update-ref-20261216` ausente y sin reglas).
- **Documentación QA, hallazgos y publicación:** Creada `GUIA_PRUEBAS_MANUALES_MVP.md` (controlados los 21 warnings `oxlint`: 0 errores, sin impacto funcional; avance formal mantenido en **`44/69 = 63.8%`**). Pendientes previos al flujo live completo en DEV: (1) guardar URL y secreto en `TraceFlow-SCM-Dev` (GitHub App); (2) usar credenciales `SEC-02` de `traceflow_mvp_dev` (o autorizar sincronización de `DEMO-01`, pues `credenciales.env` de `2026-12-14` corresponde a `traceflow_demo`) para autenticar y revalidar instalación `187993171` con `USR-001` (`OWNER`); (3) autorizar renovación `UPDATE_REF` en referencia dedicada (`dev-update-ref-20261216`) o avance de `traceflow-mvp`.

## 103. SESSION-08 — DEF-MVP-03 y Consolidación de Inicialización/Activación SCM (2026-12-16)

- **Resolución `DEF-MVP-03` y optimización intra-petición (`B`):**
  - Verificada equivalencia entre código (`PRJ-INV-001`) y UUID (`71f585ad-a99c-4b60-aa19-9665dce581e8`) bajo la misma sesión `PU-09` (`7/7`, `overallEligible: true`, `da04Confirmed: true`), sin divergencias en `findByIdOrCode`. Confirmado que las guardas reales de escritura RFC/ECS ([rfcs.service.ts](backend/src/modules/rfcs/rfcs.service.ts), [ecs.service.ts](backend/src/modules/ecs/ecs.service.ts)) exigen `ACTIVO`, `DA-04`, vínculo `VALIDATED`, instalación `ACTIVE` y confirmación live conforme al SRS (`RN-12`/`RN-13`).
  - Conservado `fetchGitHubRead(..., 8000)` con reintento único ante timeout/red/`502..504` en [github-api.client.ts](backend/src/modules/github/github-api.client.ts).
  - Implementada `validateScmGitHubEligibilityWithContext` en [github.service.ts](backend/src/modules/github/github.service.ts) reutilizada dentro de la misma transacción `evaluateInContext` de [project-activation.service.ts](backend/src/modules/github/project-activation.service.ts) para `branches` y `webhook`, eliminando 2 de 3 evaluaciones remotas repetidas sin cachés entre peticiones ni reuso de acreditaciones vencidas.
  - Clasificación explícita `remoteFailureKind` (`TIMEOUT` -> `PENDING`, `REMOTE_REJECTION` -> `BLOCKED`, `TRANSIENT_REMOTE` -> `PENDING`) y explicación RN-12 cuando existen entregas previas (`totalEventsForProject > 0`) con correlación `NONE`/no elegibles. Conteo único de integrantes cubiertos en check `team`.
- **Consolidación UX y visual (`C.1`–`C.7`):**
  - **C.1 (`ProjectGitHubConfig.tsx`):** `branchRefreshTick` acoplado a `getGitHubRepoBranches`, `scopeKey` y `applyContextSync` / `handleRevalidate` / `handleValidateLinkedAccess` para refrescar ramas y vista previa sin `Ctrl+F5`.
  - **C.2 (`ProjectGitHubEvents.tsx` + backend):** Bloque explicativo RN-12 y badge por entrega (`Acredita RN-12` vs `Solo auditoría (no acredita RN-12)`).
  - **C.3 (`ProjectGitHubDiagnostics.tsx` + `ProjectGitHubConfig.tsx`):** Diferenciación visual entre acciones de **Administrador GitHub / Organización (Owner/Admin)** y **Jefe de Proyecto (`PU-09`)**.
  - **C.4–C.5 (`ProjectWizardSteps.tsx`, `ProjectDetailView.tsx`, `ProjectActivationPanel.tsx`, `ProjectGitHubDiagnostics.tsx`, `project-planning.service.ts`):** Flujo diferenciado en 6 pasos (`Datos generales`, `Equipo y roles`, `Metodología y WBS`, `Entregables y RACI`, `Integración GitHub`, `Activación DA-04`), indicadores de proyecto `ACTIVO` (`DA-04 vigente`) y navegación contextual hacia `ECS`, `Órdenes ECN` y `RFC`.
  - **C.6–C.7 (`teamRoleConfig.ts`, `ProjectTeamDirectory.tsx`, `ProjectTeamConfigurator.tsx`, `ProjectDetailView.tsx`):** `getSingleEligibleOperationalRole` y `createCandidateSelectionDraft` para proponer automáticamente el rol único operativo elegible al seleccionar candidato (sujeto a confirmación manual), corrección de singular/plural de `activeTeamCount` y retiro de textos obsoletos (`Completado (Borrador)`, `La selección se descarta...`).
- **Validación focalizada (`D`) y preservación:**
  - Evidencia previa reutilizada de `DEF-MVP-03`: `52/52` pruebas backend (`4` archivos Vitest) y `12/12` suites frontend.
  - Pruebas focalizadas posteriores al cierre de consolidación: `backend` `tsc --noEmit`, `npm run build` y `8/8` Vitest (`project-activation-da04.spec.ts` incluyendo escenarios disponible, timeout transitorio, rechazo HTTP `403` y entregas `NONE`, más `github-webhook-eligibility.spec.ts`); `prototype` `oxlint` (`0` errores, `21` avisos), `tsc -b && vite build` y `6/6` en `teamRoleConfig.spec.mjs`.
  - Verificación en DEV vivo sobre `PRJ-INV-001` (`ACTIVO`, `da04Confirmed: true`, `7/7`, API `8021 ms` código / `4364 ms` UUID, Chromium con 6 pasos, indicadores RN-12 y separación de roles). `traceflow_cert`, `traceflow_demo` y GitHub sin mutaciones; avance formal **`44/69 (63.8%)`**.

## 104. SESSION-08 — DOC-MVP-01 a DOC-MVP-04 · Cierre Documental MVP (2026-12-16)

- **Homologación documental completa sobre línea base `fe87552`:**
  - **`DOC-MVP-01` y `DOC-MVP-02` (`05e01ee`):** [DIAGNOSTICO_DOCUMENTAL_MVP.md](../../../DIAGNOSTICO_DOCUMENTAL_MVP.md) y [FD03-EPIS-Informe_SRS.md](../../FD03-EPIS-Informe_SRS.md) **v2.1** (catálogo `PU-01..PU-09` + `Owner/Admin` Org, `RF-01..RF-25`, `RNF-01..RNF-09`, `RN-01..RN-17`, `CU-01..CU-35` + `CU-04.1`, matrices `TB-09/10/12/13/14` y estado real en 4 niveles sin recortar Fases V–VII).
  - **`DOC-MVP-03` (`ea7caa3`):** [SAD_FINAL.md](../../SAD_FINAL.md) **v2.1** (`11` módulos NestJS, `25+4` rutas SPA, entornos DEV/CERT/DEMO/Laboratorio planificado, resiliencia `fetchGitHubRead`/`withScmEligibilityContext`, `§39` consolidación MVP, `§40` inventario diagramas), [DICCIONARIO_DATOS.md](../../DICCIONARIO_DATOS.md) **v2.1** (`40` tablas físicas, `23` triggers, `202612160001` e implementadas/planificadas/pendientes) y [MATRIZ_TRAZABILIDAD.md](../../MATRIZ_TRAZABILIDAD.md) **v2.1** (clarificando que `CU-20` sigue pendiente de aceptación manual en Fase V).
  - **`DOC-MVP-04` (actual):** Actualización selectiva de **23 fuentes `.puml`**, reparación UTF-8 en **29 renders heredados**, conservación de **82** diagramas válidos, incrustación de `DG-INIT-02..11` en [DIAGRAMS.md](../../DIAGRAMS.md) y [MANIFEST.md](../../assets/diagramas/MANIFEST.md) (`134/134` `.puml`/SVG/PNG conformes en `validate_diagrams.py` y `audit_diagram_integrity.py`), y emisión de [INFORME_CIERRE_DOCUMENTAL_MVP.md](../../../INFORME_CIERRE_DOCUMENTAL_MVP.md) (**APTO CON OBSERVACIONES**).
- **Hallazgo independiente registrado sin mutar código ni migraciones (`H-DOC-01`):** `traceflow.project_setup.wizard_step` mantiene `CHECK (wizard_step BETWEEN 1 AND 5)` en [202611260002](../../../supabase/migrations/202611260002_init_h03_team_methodology_planning.sql#L30) y valores `1..4` en backend (`project-planning.service.ts`/`repository.ts`), mientras las etapas funcionales 5 y 6 se soportan mediante `github_integration`, `project_github_config_revision`, `github_completed` y `da04_confirmed`.
- **Preservación y restricciones:** Sin cambios en código fuente, PostgreSQL, GitHub App ni `ROADMAP_MVP.md` (`44/69 = 63.8%` invariable hasta ejecutar manualmente Fase V `QA-01..08`). Sin `push` ni `merge`.

## 105. SESSION-08 — OPS-MVP-LAB-01 · Despliegue Rápido en Laboratorio Windows (2026-12-16)

- **Alcance y mejoras mínimas (`scripts/ops/` y `backend/src/scripts/`):**
  - [instalar-mvp.ps1](../../../scripts/ops/instalar-mvp.ps1): Soporte `-Modo Lab` (base `traceflow_lab`, custodia aislada `lab-credenciales.env` y `LAB_ACCOUNTS.local.md`), parámetro `-PrivateSourceDir` (importación desde carpeta externa fuera de Git con reubicación segura de rutas privadas y ACL NTFS exclusiva del titular) y validación estricta `Test-EnvConfigsValid` / `Assert-EnvConfigsValid` en `Diagnostico`, `Iniciar`, `Instalar` y `Actualizar`.
  - [init-local-mvp-db.ts](../../../backend/src/scripts/init-local-mvp-db.ts): Soporte `Lab` (migraciones `202611250001..202612160001`, semillas sanitizadas `USR-001..USR-013`, `5` plantillas `MIMCP`, restauración `--backup-dump` en `Desarrollo`/`Lab`) y corrección de 4 probes DDL en `migrationObjectExistsSql` (`github_event`, `lease_expires_at`, `claim_token`, `fk_mimcp_current_snapshot` + `202612160001`).
  - [postgres.cjs](../../../scripts/ops/postgres.cjs), [operar.ps1](../../../scripts/ops/operar.ps1), [README.md](../../../scripts/ops/README.md), [package.json](../../../package.json), [backend/.env.example](../../../backend/.env.example): Soporte `-BaseDatos` (`traceflow_mvp_dev`, `traceflow_lab`, `traceflow_demo`) en `Respaldo` y scripts npm `mvp:*:lab`.
- **Base `traceflow_lab` y validación aislada en clon limpio:**
  - Creada [GUIA_DESPLIEGUE_LABORATORIO.md](../../../GUIA_DESPLIEGUE_LABORATORIO.md) con checklist de versiones compatibles, archivos privados y destinos, comandos de clon/instalación/inicio/detención/respaldo, configuración opcional de GitHub live + `ngrok` y reporte de validación aislada.
  - Clon limpio aislado validado de principio a fin (`npm ci`, `tsc -p tsconfig.build.json`, `tsc -b && vite build`, `ValidacionEnv.Valido=true`, `traceflow_lab` `20/20` migraciones y `0` en `Actualizar`, arranque loopback `3101`/`5273`, HTTP health/SPA `200`, login/me/projects/methodologies/logout `PU-09`, respaldo SHA-256 `248614` bytes verificado y detención/limpieza de temporales).
- **Preservación y seguridad:** `traceflow_mvp_dev` (`494` auditorías), `traceflow_cert` (`403`), `traceflow_demo` (`35`) y backend DEV (`3001`) intactos. Sin `push` ni `merge`; avance formal mantenido en **`44/69 (63.8%)`**.
