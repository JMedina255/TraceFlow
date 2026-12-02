# Guía breve de creación e instalación segura de GitHub App (TraceFlow SCM)

Esta guía define la configuración mínima requerida por TraceFlow SCM (`INIT-H04` / `H02-C.1`) para autenticar una GitHub App real sin exponer secretos ni habilitar fallbacks simulados.

## 1. Creación de la GitHub App con permisos mínimos

En GitHub (`Settings > Developer settings > GitHub Apps > New GitHub App`, preferiblemente bajo la organización propietaria):

1. **Nombre y URL:** asigna un nombre único (ej. `traceflow-scm-exodo`) y tu URL institucional de inicio. El *App slug* aparecerá en la URL pública (`https://github.com/apps/<slug>`).
2. **Webhook:**
   - Marca **Active** solo cuando expongas el endpoint `/api/v1/github/webhook` (TLS).
   - Genera un secreto aleatorio criptográfico (mínimo 32 bytes hex) y asígnalo luego en `GITHUB_WEBHOOK_SECRET`.
3. **Permisos mínimos separados por capacidad (justificados en código):**
   - **Consulta, diagnóstico y catálogo en solo lectura (H02-C.1 / H02-C.2 lectura):**
     - **Metadata:** `Read-only` (autenticación `/app`, verificación de instalaciones y consulta `/installation/repositories` y `/repos/:owner/:repo`).
     - **Contents:** `Read-only` (`getBranch`, `getCommit` y análisis de commits en solo lectura).
   - **Vinculación formal, escritura SCM y activación (`linkExistingRepository`, `validateIntegrationAccess`, `github_completed`):**
     - **Contents:** `Read and write` (requerido por la guarda explícita `permissions.push === true` antes de marcar `github_completed = true`).
   - **Alcances opcionales / futuros (sin mutación implementada actualmente):**
     - **Pull requests / Issues:** el cliente actual no crea ni modifica PRs ni Issues en GitHub; habilitar `Pull requests: Read-only` solo si se suscriben webhooks de PR y reservar `write` para automatizaciones futuras autorizadas.
   - No otorgar permisos administrativos de organización ni borrado de repositorios.
4. **Eventos suscritos (*Subscribe to events*, solo si se habilitan webhooks):**
   - `Push`, `Installation` y `Installation repositories` (`Pull request` opcional en lectura).
5. **Privacidad de instalación (*Where can this GitHub App be installed?*):**
   - Seleccionar **Only on this account** para aislar organizaciones multitenant (`DA-06`).
6. **Clave privada:** en *Private keys*, genera un archivo `.pem` y guárdalo fuera del repositorio en una carpeta con ACL exclusiva del titular (nunca dentro del árbol Git).

## 2. Instalación en la organización y obtención de `installation_id`

1. Abre **Install App** y selecciona únicamente los repositorios autorizados (*Only select repositories*, principio de mínimo privilegio).
2. Al finalizar, anota el número entero final de la URL: `.../settings/installations/<INSTALLATION_ID>`.

## 3. Variables de entorno seguras (`backend/.env`)

Configura únicamente variables locales en `backend/.env` (archivo excluido por `.gitignore`):

```ini
GITHUB_CLIENT_MODE=live
ALLOW_MOCK_GITHUB=false
GITHUB_APP_ID=123456
GITHUB_APP_SLUG=traceflow-scm-exodo
GITHUB_APP_PRIVATE_KEY_PATH=C:\\ruta\\privada\\traceflow-app.private-key.pem
GITHUB_WEBHOOK_SECRET=<secreto_hmac_sha256_local>
```

> Nunca combines `GITHUB_CLIENT_MODE=live` con `ALLOW_MOCK_GITHUB=true`, ni almacenes claves `.pem` en PostgreSQL o en variables `VITE_*` del frontend.

## 4. Verificación en TraceFlow SCM

1. Consulta `GET /api/v1/projects/:id/github/diagnostics` o abre la tarjeta **Integración GitHub** en la ficha del proyecto / asistente (`?paso=github`).
2. Comprueba la transición progresiva de estados sin fallback silencioso:
   - `NOT_CONFIGURED` -> falta `GITHUB_APP_ID` o clave privada accesible.
   - `CONNECTION_ERROR` -> clave PEM inválida, JWT rechazado o sin conectividad hacia `api.github.com`.
   - `AUTHENTICATED` -> JWT RS256 válido contra `/app` en lectura mínima; pendiente registrar el `installation_id` de la organización propietaria (y ampliar a `contents:write` para vincular con `push`).
   - `INSUFFICIENT_PERMISSIONS` -> falta lectura mínima (`metadata:read`, `contents:read`), la identidad no coincide o un repositorio ya vinculado perdió permiso `push`.
   - `INSTALLATION_AVAILABLE` -> GitHub App e instalación verificadas (consulta en lectura disponible; vinculación, escritura, webhooks y activación integral se evalúan por separado en la matriz de capacidades).
