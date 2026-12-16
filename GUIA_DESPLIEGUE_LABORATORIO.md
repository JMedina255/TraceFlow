# TraceFlow SCM — Guía de Despliegue Rápido en Laboratorio Windows (`OPS-MVP-LAB-01`)

> [!IMPORTANT]
> **Documento operativo para PCs del laboratorio (`Windows 11`).**
>
> Este procedimiento permite a cualquier integrante del equipo clonar la rama autorizada de TraceFlow SCM, incorporar archivos privados desde una ubicación externa al repositorio y ejecutar el sistema contra una base independiente **`traceflow_lab`** (o restaurar un avance sanitizado), sin compilar ejecutables ni alterar `traceflow_mvp_dev`, `traceflow_cert` ni `traceflow_demo`.
>
> **Regla de seguridad:** Nunca copie ni suba a Git archivos `.env`, `.env.cert`, `.env.local`, `.pem`, `.dump` ni `*.local.md`. Todas las rutas de custodia deben permanecer fuera del repositorio.

---

## 1. Checklist de Requisitos Previos (Versiones Compatibles)

Verificar antes de clonar en la computadora Windows del laboratorio:

| Requisito | Versión mínima / objetivo | Verificación rápida (`pwsh`) | Notas obligatorias |
|---|---|---|---|
| **Sistema Operativo** | Windows 10/11 64-bit | `winver` | Requiere permisos locales del usuario titular para ACL NTFS (`icacls`). |
| **PowerShell (`pwsh`)** | **7.4+** (probado en `7.6.11`) | `$PSVersionTable.PSVersion` | No usar Windows PowerShell 5.1 (`instalar-mvp.ps1` exige `#Requires -Version 7.4`). |
| **Git para Windows** | **2.40+** (probado en `2.51.0`) | `git --version` | Configurar acceso de lectura al repositorio. |
| **Node.js (LTS)** | **>= v20** / objetivo **v22.17.1** | `node -v` | Mantiene ABI compatible con `@node-rs/argon2` y `tsx`. |
| **npm** | **>= 10** / objetivo **10.9.2** | `npm -v` | Usar `npm ci` para respetar los `package-lock.json`. |
| **PostgreSQL 17** | **17.x** (probado en `17.12`) | `"$env:ProgramFiles\PostgreSQL\17\bin\psql.exe" --version` | **Puerto obligatorio: `127.0.0.1:5433`**. **Prohibido usar puerto `5432`.** |
| **Servicio PG 17** | `postgresql-x64-17` (`Running`) | `Get-Service postgresql-x64-17` | Si existe `postgresql-x64-16` en `5432`, no detenerlo ni apuntar TraceFlow a él. |
| **ngrok CLI** *(opcional)* | **3.39.x** *(solo PC autorizada)* | `ngrok version` | Requerido únicamente si esa PC recibirá webhooks reales de GitHub (`RN-12`). |

### Checklist previa en la PC del laboratorio

- [ ] PowerShell 7.4+ disponible (`pwsh`).
- [ ] Node.js v22.x (o >= v20) y npm 10.x instalados en `PATH`.
- [ ] PostgreSQL 17 instalado en `C:\Program Files\PostgreSQL\17\bin`, escuchando en `127.0.0.1:5433`, con contraseña conocida del superusuario local `postgres`.
- [ ] Repositorio clonado en una ruta local fuera de carpetas sincronizadas en la nube (por ejemplo `C:\Proyectos\TraceFlow`).
- [ ] Directorio externo de archivos privados disponible fuera del clon (por ejemplo `C:\TraceFlow-Privados` o USB seguro, luego copiado a `%LOCALAPPDATA%\TraceFlow\privado`).

---

## 2. Archivos Privados Necesarios y Destinos Exactos

> [!CAUTION]
> Ninguno de estos archivos debe versionarse ni compartirse por el repositorio Git. Si se transfieren desde otra computadora del laboratorio, mantenerlos siempre en un directorio externo (p. ej. `C:\TraceFlow-Privados`) antes de importarlos con `-PrivateSourceDir`.

| Archivo en paquete privado externo | Destino exacto tras importar | Obligatorio | Propósito / Contenido esperado (sin publicar secretos) |
|---|---|---|---|
| `backend.env` o `.env` | `<repo>\backend\.env` | Sí *(o autogenerado)* | `NODE_ENV=development`, `PORT=3001`, `DATABASE_MODE=postgres`, `DATABASE_URL=postgresql://traceflow_app:<PASS>@127.0.0.1:5433/traceflow_lab`, `GITHUB_CLIENT_MODE=mock\|live`, `TRACEFLOW_DEMO_CREDENTIALS_FILE`. |
| `backend.env.cert` o `.env.cert` | `<repo>\backend\.env.cert` | Sí *(o autogenerado)* | `TEST_DB_HOST=127.0.0.1`, `TEST_DB_PORT=5433`, `TEST_DB_ADMIN_USER=postgres`, `TEST_DB_ADMIN_PASSWORD=<PASS_POSTGRES_LOCAL>`, `TEST_DB_NAME=traceflow_cert`. |
| `frontend.env.local` o `.env.local` | `<repo>\prototype\.env.local` | Sí *(o autogenerado)* | `VITE_SERVICE_MODE=api` y `VITE_API_BASE_URL=http://localhost:3001/api/v1`. |
| `lab-credenciales.env` *(o `credenciales.env`)* | `%LOCALAPPDATA%\TraceFlow\privado\lab-credenciales.env` | Opcional | Contraseña común local de cuentas `PU-01..PU-09` de laboratorio (`DEMO_PU01_PASSWORD..DEMO_PU09_PASSWORD`). |
| `traceflow-app.pem` | `%LOCALAPPDATA%\TraceFlow\privado\traceflow-app.pem` | Solo con GitHub Live | Clave privada RSA de la GitHub App (requerida únicamente en una PC autorizada con `-GitHubLive`). |
| `traceflow_lab-<id>.dump` + SHA-256 | Carpeta externa (p. ej. `C:\TraceFlow-Privados\`) | Solo para restaurar avances | Volcado `pg_dump --format=custom` verificado para trasladar pruebas realizadas entre PCs. |

---

## 3. Procedimiento de Instalación desde Clon Limpio

### Paso 1: Clonar la rama autorizada

```powershell
mkdir C:\Proyectos -ErrorAction SilentlyContinue
Set-Location C:\Proyectos
git clone --branch feat/mvp-integral-traceflow https://github.com/JMedina255/TraceFlow.git TraceFlow
Set-Location C:\Proyectos\TraceFlow
```

*(Si ya existe un clon limpio previo, verificar rama `feat/mvp-integral-traceflow` y árbol limpio con `git status -sb`.)*

### Paso 2: Preparar la base de datos independiente `traceflow_lab`

El modo `-Modo Lab` utiliza la base **`traceflow_lab`** en `127.0.0.1:5433` y ejecuta automáticamente:
1. Validación de prerrequisitos locales (Git, Node, npm, PowerShell 7.4+, PostgreSQL 17 en `5433`, nunca `5432`).
2. Importación opcional desde un directorio privado externo (`-PrivateSourceDir`) aplicando ACL exclusiva del usuario Windows (`icacls`).
3. Validación estricta de `backend/.env`, `backend/.env.cert` y `prototype/.env.local`.
4. Instalación reproducible (`npm ci`) y compilación (`npm run build`) en `backend/` y `prototype/`.
5. Creación no destructiva de `traceflow_lab` y rol de mínimo privilegio `traceflow_app`.
6. Aplicación incremental de las **20 ejecuciones DDL/seed** (`202611250001`..`202612160001`, incluidos los privilegios de líneas base `CU-20` y los 23 triggers), siembra de las **5 plantillas MIMCP** y aprovisionamiento sanitizado de las **13 cuentas locales** (`USR-001..USR-004` y `USR-005..USR-013` para `PU-01..PU-09`).
7. Arranque de Backend (`http://127.0.0.1:3001/api/v1`) y Frontend (`http://localhost:5173`).

#### Opción A — Instalación limpia desde cero (sin paquete `.env` previo; GitHub simulado por defecto)

El script solicitará de forma segura (sin eco en pantalla) la contraseña de superusuario local `postgres` (`127.0.0.1:5433`) y la contraseña común que deseas asignar a las cuentas sanitizadas de laboratorio:

```powershell
pwsh -NoProfile -File scripts/ops/instalar-mvp.ps1 -Accion Instalar -Modo Lab
```

*(También disponible mediante `npm run mvp:instalar:lab`.)*

#### Opción B — Instalación incorporando archivos privados desde un directorio externo

Si el equipo te entregó una carpeta externa `C:\TraceFlow-Privados` (con `backend.env` o `.env`, `backend.env.cert` o `.env.cert`, `frontend.env.local` o `.env.local`, `lab-credenciales.env` y opcionalmente `*.pem`):

```powershell
pwsh -NoProfile -File scripts/ops/instalar-mvp.ps1 -Accion Instalar -Modo Lab -PrivateSourceDir "C:\TraceFlow-Privados"
```

> [!NOTE]
> - El script valida que `-PrivateSourceDir` esté **fuera del repositorio Git** y no sea un enlace simbólico.
> - Si `backend.env` traía rutas de otro usuario para `TRACEFLOW_DEMO_CREDENTIALS_FILE` o `GITHUB_APP_PRIVATE_KEY_PATH`, las reubica automáticamente al `%LOCALAPPDATA%\TraceFlow\privado` del usuario local cuando el archivo correspondiente exista allí.
> - Si en la PC compartida ya existe el rol `traceflow_app` con una contraseña distinta y el paquete externo no incluye `backend.env`, pasar el parámetro `-SyncAppRolePassword` únicamente cuando desees alinear la clave del rol local en esa PC nueva. **No usar `-SyncAppRolePassword` en una máquina donde DEV/DEMO dependan de otra contraseña en `traceflow_app`.**

#### Opción C — Instalación limpia restaurando un respaldo sanitizado de pruebas (`traceflow_lab.dump`)

Para continuar en otra computadora del laboratorio exactamente desde un respaldo `.dump` previo (requiere base `traceflow_lab` inexistente o vacía para evitar sobrescritura accidental):

```powershell
pwsh -NoProfile -File scripts/ops/instalar-mvp.ps1 `
  -Accion Instalar `
  -Modo Lab `
  -PrivateSourceDir "C:\TraceFlow-Privados" `
  -BackupDump "C:\TraceFlow-Privados\traceflow_lab-<id>.dump" `
  -BackupSha256 "<SHA256_64_HEX>"
```

### Paso 3: Verificación rápida tras instalar o clonar

```powershell
# Diagnóstico completo (requisitos, puertos, custodia privada, validación .env y bases en 5433)
pwsh -NoProfile -File scripts/ops/instalar-mvp.ps1 -Accion Diagnostico -Modo Lab

# Salud HTTP del backend y conexión a PostgreSQL
Invoke-RestMethod http://127.0.0.1:3001/api/v1/health
```

- Acceso web: **http://localhost:5173**
- Credenciales generadas en custodia privada: `%LOCALAPPDATA%\TraceFlow\privado\lab-credenciales.env` y `docs\evidence\mvp-h01\LAB_ACCOUNTS.local.md` (archivo excluido de Git por `*.local.md`).

---

## 4. Comandos Diarios de Inicio, Detención y Actualización

| Tarea | Comando exacto (`pwsh` desde la raíz del clon) | Notas |
|---|---|---|
| **Iniciar** (`traceflow_lab`, GitHub mock) | `pwsh -NoProfile -File scripts/ops/instalar-mvp.ps1 -Accion Iniciar -Modo Lab` | Equivalente a `npm run mvp:iniciar:lab`. Valida `.env` antes de arrancar. |
| **Detener** procesos iniciados | `pwsh -NoProfile -File scripts/ops/instalar-mvp.ps1 -Accion Detener` | Equivalente a `npm run mvp:detener`. Solo detiene los procesos registrados por el script. |
| **Actualizar** tras `git pull` en laboratorio | `pwsh -NoProfile -File scripts/ops/instalar-mvp.ps1 -Accion Actualizar -Modo Lab` | Reinstala `npm ci`, recompila y aplica únicamente migraciones pendientes sin sobrescribir datos. |
| **Diagnóstico** sin mutaciones | `pwsh -NoProfile -File scripts/ops/instalar-mvp.ps1 -Accion Diagnostico -Modo Lab` | Reporte JSON de versiones, puertos, custodia y validez `.env`. |
| **Estado** general Git/PG/Puertos | `npm run ops:estado` | Reutiliza `operar.ps1 -Accion Estado`. |
| **Escaneo de seguridad** pre-commit | `npm run ops:seguridad` | Inspecciona historial/índice Git y valores privados (requiere 0 hallazgos). |

*(Para operar con puertos alternos sin colisionar con otro entorno local en la misma máquina, añadir `-BackendPort 3101 -FrontendPort 5273` tanto en `Instalar`/`Iniciar` como en `Detener`.)*

---

## 5. Configuración Opcional de GitHub Live y `ngrok` (Solo PC Autorizada)

Por defecto, `-Modo Lab` opera con `GITHUB_CLIENT_MODE=mock` para evitar exposición de secretos y no interferir con la configuración DEV/webhook compartida. Solo una **computadora expresamente autorizada** debe activar GitHub Live:

1. **Colocar la clave privada `.pem` bajo custodia externa** (fuera del repositorio, idealmente en `%LOCALAPPDATA%\TraceFlow\privado\traceflow-app.pem`) e importarla con `-PrivateSourceDir` o referenciarla en `backend\.env`:
   - `GITHUB_CLIENT_MODE=live`
   - `ALLOW_MOCK_GITHUB=false`
   - `GITHUB_APP_ID=<APP_ID>`
   - `GITHUB_APP_SLUG=<APP_SLUG>`
   - `GITHUB_APP_PRIVATE_KEY_PATH=C:\Users\<USUARIO>\AppData\Local\TraceFlow\privado\traceflow-app.pem`
   - `GITHUB_WEBHOOK_SECRET=<SECRETO_EFIMERO_PRIVADO>`
2. **Arrancar servicios en modo live:**
   ```powershell
   pwsh -NoProfile -File scripts/ops/instalar-mvp.ps1 -Accion Iniciar -Modo Lab -GitHubLive
   ```
3. **Si se requiere recepción de webhooks reales (`RN-12`)**, usar exclusivamente el túnel con proxy restringido (`POST /api/v1/github/webhook` sin inspección de payloads y solo tras autorización explícita):
   ```powershell
   pwsh -NoProfile -File scripts/ops/dev-webhook-tunnel.ps1 -Accion Iniciar -Plan
   # Tras aprobación del responsable:
   pwsh -NoProfile -File scripts/ops/dev-webhook-tunnel.ps1 -Accion Iniciar -Autorizado
   # Al concluir la sesión de pruebas:
   pwsh -NoProfile -File scripts/ops/dev-webhook-tunnel.ps1 -Accion Detener -Autorizado
   ```
4. **No usar el webhook compartido de DEV** simultáneamente desde dos computadoras hacia la misma GitHub App (`ngrok` asignará el endpoint a un único túnel activo o requerirá configuración explícita del webhook en la App autorizada).

---

## 6. Respaldo y Traslado Seguro de Avances de Pruebas

Para exportar el avance registrado en `traceflow_lab` hacia otra computadora del laboratorio sin exponer datos ni comprometer la cadena `audit_log`:

1. **Generar respaldo verificado (sesión PostgreSQL en solo lectura + SHA-256 + prueba completa `pg_restore`):**
   ```powershell
   # Previsualizar destino
   pwsh -NoProfile -File scripts/ops/operar.ps1 -Accion Respaldo -BaseDatos traceflow_lab -Plan

   # Ejecutar respaldo autorizado (requiere backend/.env.cert y autorización)
   pwsh -NoProfile -File scripts/ops/operar.ps1 -Accion Respaldo -BaseDatos traceflow_lab -Autorizado
   ```
   La salida JSON entregará la ruta exacta del archivo `.dump` (almacenado fuera del repositorio en `..\.traceflow-ops-<hash>\` con ACL exclusiva), su tamaño en bytes y su huella **`sha256`**.

2. **Verificar integridad del archivo antes de trasladarlo:**
   ```powershell
   pwsh -NoProfile -File scripts/ops/operar.ps1 -Accion Respaldo `
     -Archivo "C:\ruta\absoluta\traceflow_lab-<id>.dump" `
     -Sha256 "<SHA256_64_HEX>"
   ```

3. **Trasladar a la otra PC del laboratorio:**
   - Copiar por canal privado externo (nunca por Git ni carpetas públicas) el `.dump`, su huella SHA-256 y los archivos `.env` / `lab-credenciales.env` necesarios hacia un directorio externo (p. ej. `C:\TraceFlow-Privados`) en la PC destino.
   - En la PC destino, ejecutar la **Opción C** de la §3 (`-Accion Instalar -Modo Lab -PrivateSourceDir ... -BackupDump ... -BackupSha256 ...`).

---

## 7. Informe de Validación de Instalación Aislada (`OPS-MVP-LAB-01`)

- **Dictamen:** **APTO** (verificado en clon limpio independiente sobre la rama `feat/mvp-integral-traceflow`, commit base `1d4e7f5`, sin depender de `node_modules` ni `.env` del directorio DEV original).
- **Aislamiento de ejecución:** Directorio temporal externo clonado con `git clone --branch feat/mvp-integral-traceflow --single-branch`, paquete privado externo montado vía `-PrivateSourceDir` y puertos aislados `3101` / `5273` (`BackendPort` / `FrontendPort`) mientras DEV permanecía operativo en `3001` / `5173`.
- **Resultados observados:**
  1. **Instalación limpia de dependencias y compilación:** `npm ci` (`backend`: `232` paquetes en `9s`; `prototype`: `52` paquetes en `13s`), `tsc -p tsconfig.build.json` (`0` errores) y `tsc -b && vite build` (`2010` módulos, `1.66s`).
  2. **Validación de configuración `.env` y ACL:** `-Accion Diagnostico -Modo Lab` reportó `ValidacionEnv.Valido = true` (`Errores = []`), confirmación de PostgreSQL `17.12` en `127.0.0.1:5433` y puerto `5432` aislado.
  3. **Base independiente `traceflow_lab` y migraciones:** Inicialización inicial en `Lab` aplicó `20/20` ejecuciones DDL/seed (`40` tablas, `23` triggers, privilegios mínimos de `202612160001_gcs_baseline_app_grants.sql` activos sobre `baseline`/`baseline_item`, `5` plantillas `MIMCP` activas y `13` cuentas locales sanitizadas `USR-001..USR-013`). Reejecución idempotente con `-Accion Actualizar` devolvió `migrationsApplied = 0`, `mimcpTemplates.skipped = 5` y `SKIPPED_EXISTING` en las 9 cuentas `PU-01..PU-09`.
  4. **Operación HTTP/SPA y persistencia:** `GET /api/v1/health` respondió `{"status":"ok","database":"connected","mode":"postgres"}`; `GET http://localhost:5273` respondió `HTTP 200`; autenticación real `POST /api/v1/auth/login` con `PU-09` (`jefeproyecto@exodo.pe`), lectura de `/auth/me`, `/projects` y `/methodologies` (`HTTP 200`) y cierre `/auth/logout` dejaron `11` registros encadenados en `traceflow_lab.audit_log`.
  5. **Respaldo verificado y detención:** `operar.ps1 -Accion Respaldo -BaseDatos traceflow_lab -Autorizado` generó un volcado custom de `248614` bytes verificado por SHA-256 (`39c188d69ea004560a2c9f384097c203837415ab4b8866f2239ded3cfc906f4e`) y `pg_restore` completo; `-Accion Detener` cerró los procesos aislados `3101`/`5273` y se retiraron los directorios temporales del clon.
  6. **Preservación de entornos existentes:** `traceflow_mvp_dev` (`20` usuarios / `7` proyectos / `494` auditorías), `traceflow_cert` (`225` / `109` / `403`), `traceflow_demo` (`13` / `4` / `35`) y el backend DEV en `3001` permanecieron intactos (`0` alteraciones).
