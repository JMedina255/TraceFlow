# TraceFlow SCM — Reglas e Instrucciones Permanentes de Desarrollo (AGENTS.md)

Este documento condensa los estándares de ingeniería, seguridad, arquitectura y continuidad operativa para cualquier agente o desarrollador que opere sobre el repositorio de TraceFlow SCM.

---

## 1. Entorno de Ejecución Local

- **Sistema Operativo:** Windows 11 (64-bit).
- **Node.js:** `v22.17.1` | **npm:** `10.9.2`.
- **Motor de Base de Datos:** PostgreSQL `17.12` en `127.0.0.1:5433` (Servicio `postgresql-x64-17`).
- **Aislamiento de Puertos:**
  - Puerto `5433`: **Exclusivo de TraceFlow SCM** (PostgreSQL 17.12).
  - Puerto `5432`: Servidor independiente PostgreSQL 16.14. **PROHIBIDO tocar, alterar o conectar TraceFlow a 5432**.
- **Bases de Datos Locales:**
  - `traceflow_mvp_dev`: Base de datos persistente de desarrollo.
  - `traceflow_cert`: Base descartable y aislada para suites de prueba física (`ALLOWED_DISPOSABLE_DATABASES`).
- **Rol Aplicativo:** `traceflow_app` (`NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`).
- **Backend Core:** NestJS en puerto `3001` (`http://localhost:3001/api/v1`).
- **Frontend SPA:** React + Vite en puerto `5173` (`http://localhost:5173`, `VITE_SERVICE_MODE=api`).
- **Supabase:** Ninguna configuración activa debe apuntar a Supabase productivo ni hosts externos. Modo fail-closed estricto.

---

## 2. Seguridad, RBAC y Segregación de Funciones (SoD)

- **Catálogo de Roles Canónicos (`PU-01` a `PU-09`):**
  - `PU-01` (Solicitante): Exclusivo registro y subsanación de RFCs. No crea proyectos.
  - `PU-02` (Analista de Requerimientos / Gestor SCM): Validación, clasificación y doble llave.
  - `PU-03` (Arquitecto de Software): Informes técnicos de impacto y doble llave.
  - `PU-04` (Comité CCB): Deliberación colegiada y emisión de resoluciones ECN.
  - `PU-05` (Bibliotecario SCM): Custodia de bibliotecas, locks de sincronización y Check-In.
  - `PU-06` (Desarrollador): Implementación en biblioteca de trabajo.
  - `PU-07` (Responsable de Calidad QA): Pruebas de conformidad y certificación técnica.
  - `PU-08` (Administrador del Sistema): Exclusivo gestión administrativa global (`/admin/users`, organizaciones, invitaciones). Sin operaciones SCM ni proyectos.
  - `PU-09` (Jefe de Proyecto): Creación e inicialización metodológica de proyectos (requiere `can_create_projects = true`).
- **Regla de Oro SoD:** Ningún rol metodológico ni asignación de equipo puede debilitar o eludir los controles de seguridad criptográficos ni los permisos SCM canónicos (`PU-01..PU-09`).
- **Aislamiento Multitenant:** Verificación estricta de organización (`DA-02`, `DA-06`). Un usuario solo opera sobre proyectos de organizaciones donde mantiene membresía activa.
- **Auditoría Inmutable:** Registro continuo en `traceflow.audit_log` con encadenamiento criptográfico SHA-256 (`prev_log_hash`, `curr_log_hash`). Tabla protegida por trigger append-only (`trg_audit_log_immutable`). Prohibido UPDATE/DELETE sobre `audit_log`.

---

## 3. Estándares de Base de Datos y Migraciones

- **Inmutabilidad Histórica:** Las migraciones históricas `202611250001` a `202611260009` son inmutables. Nunca editarlas ni reiniciarlas.
- **Nuevas Migraciones:** Deben ser incrementales, idempotentes y contar con script de rollback probado.
- **Destino operativo:** `scripts/ops/` y el runner CERT exigen PostgreSQL 17 en `127.0.0.1:5433`. CERT trabaja en `traceflow_cert` y las pruebas no físicas se ejecutan en modo aislado.
- **Mínimo Privilegio:** `traceflow_app` nunca debe recibir permisos `SUPERUSER` ni `DROP DATABASE`.

---

## 4. Reglas de Desarrollo y Tipado

- **TypeScript Estricto:** `noUnusedLocals: true`, `noUnusedParameters: true`. Cero errores de compilación (`tsc --noEmit`, `tsc -b`).
- **Sin localStorage en Features Principales:** Toda la información operativa de proyectos, usuarios, RFCs y metodología proviene de PostgreSQL y la API NestJS.
- **Contratos Declarativos:** Todo catálogo o plantilla metodológica debe regirse por interfaces tipadas cerradas con validación determinista.

---

## 5. Pruebas y Certificación

- **Pruebas Unitarias Backend:** `npm test` en `backend/` (203+ pruebas aprobadas).
- **Pruebas Físicas PostgreSQL:** `npm run test:real-postgres` en `backend/` (86+ pruebas aprobadas sobre `traceflow_cert`).
- **Pruebas Frontend:** `npm test` en `prototype/` (9 suites aprobadas).
- **Pruebas E2E en Navegador:** Scripts Playwright en `scripts/` con Chromium headless, verificando visualmente y capturando screenshots en `docs/evidence/`.
- **Limpieza No Destructiva:** Limpiar solo datos sintéticos generados en la sesión de prueba; preservar cuentas `DEMO-01` (`USR-005..USR-013`) y fundadores (`USR-001..USR-004`).

---

## 6. Control de Versiones Git y Publicación

- **Política Local:** Desarrollar en rama asignada (e.g. `feat/mvp-integral-traceflow`). Realizar commits locales frecuentes y convencionales (`feat(...)`, `test(...)`, `chore(...)`).
- **Prohibición Estricta:** **PROHIBIDO hacer `git push` o `git merge` sin instrucción explícita del responsable**.
- **Archivos Privados Excluidos:** `.env`, `.env.cert`, `*.local.md`, volcados `.dump`, carpetas de portabilidad. Comprobar siempre `git status` antes de confirmar.

---

## 7. Protocolo de Cierre de Tareas

Al finalizar cada microincremento:
1. Ejecutar regresión técnica focalizada (`lint`, `build`, `test`).
2. Actualizar la sección correspondiente en `docs/evidence/mvp-h01/HANDOFF.md`.
3. Crear commit local con la convención indicada.
4. Emitir informe breve con dictamen técnico (**APTO / NO APTO**) y **detenerse inmediatamente**.

---

## 8. Protocolo de Eficiencia y Modos de Trabajo

### 8.1 Reglas de eficiencia

- **Inspección focalizada:** revisar primero los archivos, cambios y evidencias directamente vinculados al incremento activo.
- **Reutilización de código y pruebas:** extender utilidades, fixtures y suites existentes antes de crear variantes redundantes.
- **Pruebas según riesgo:** seleccionar verificaciones proporcionales al alcance, criticidad y superficie afectada.
- **Regresión integral únicamente cuando corresponda:** reservarla para cierres, certificaciones o cambios transversales de riesgo suficiente.
- **Sin subagentes innecesarios:** delegar solo cuando exista paralelismo real, alcance independiente o beneficio verificable.
- **Resultados compactos:** comunicar hallazgos, riesgos, evidencia y siguiente acción sin repetir auditorías previas.
- **Evitar reintentos improductivos:** ante un fallo repetido, detener la repetición, aislar la causa y cambiar de estrategia o solicitar la dependencia faltante.

### 8.2 Modos registrados

- **ECO — Recuperación eficiente:** inspección mínima y focalizada, preservación estricta del avance y documentación del punto de continuidad. No ejecuta regresiones amplias ni inicia funcionalidad sin autorización expresa.
- **STD — Desarrollo estándar:** implementación del alcance autorizado con verificaciones focalizadas según riesgo; amplía la regresión cuando el cambio afecta contratos o componentes compartidos.
- **CERT — Certificación formal:** ejecuta en entorno aislado las suites focalizadas y la regresión integral aplicable, conserva evidencia y emite dictamen. Nada se declara aprobado si no fue ejecutado y observado.

### 8.3 Operación local

- Utilizar [scripts/ops/operar.ps1](scripts/ops/operar.ps1) para estado, arranque, detención, validación, CERT, respaldo, resumen y seguridad. Los parámetros están en la [guía de comandos](scripts/ops/README.md).
- Ejecutar `Validar` para comprobaciones no físicas y `Certificar` para el runner PostgreSQL aislado. Usar `-Plan` para preparar arranques, detenciones, certificaciones y nuevos respaldos. Ejecutar con `-Autorizado` tras aprobación expresa del responsable.
- Ejecutar `Seguridad` antes de publicar. Revisar los hallazgos por identificador de objeto, con las credenciales y los respaldos bajo custodia local.
