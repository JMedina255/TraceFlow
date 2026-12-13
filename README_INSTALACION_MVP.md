# TraceFlow SCM — Guía de Instalación Reproducible del MVP (`PORT-01`)

Esta guía permite clonar, instalar, actualizar, diagnosticar y ejecutar **TraceFlow SCM** en cualquier estación **Windows 11** directamente desde GitHub, sin depender de paquetes externos de portabilidad.

---

## 1. Requisitos previos

1. **Git for Windows** (`git --version`)
2. **Node.js** `v20+` / `v22+` y **npm** `v10+` (`node -v`, `npm -v`)
3. **PowerShell 7.4+** (`pwsh -v`)
4. **PostgreSQL 17** activo localmente en `127.0.0.1:5433` (servicio `postgresql-x64-17`)
   > [!IMPORTANT]
   > TraceFlow SCM utiliza **exclusivamente el puerto `5433`** para PostgreSQL 17. Nunca conecte ni modifique un servidor existente en el puerto `5432` (por ejemplo PostgreSQL 16).

---

## 2. Separación de bases de datos

| Modalidad / Uso | Base de datos (`127.0.0.1:5433`) | GitHub por defecto | Uso recomendado |
|---|---|---|---|
| **Demo** *(predeterminado)* | `traceflow_demo` | `mock` (`ALLOW_MOCK_GITHUB=true`) | Evaluación manual integral (`PU-08`, `PU-09`, metodología, equipo, entregables, Git simulado) |
| **Desarrollo** | `traceflow_mvp_dev` | Configurable (`mock` o `live`) | Desarrollo continuo o recuperación desde respaldo privado `.dump` |
| **Certificación (CERT)** | `traceflow_cert` | `mock` | Exclusiva para suites físicas automatizadas (`operar.ps1 -Accion Certificar`) |

`instalar-mvp.ps1` **nunca sobrescribe** bases de datos existentes ni altera servicios compartidos.

---

## 3. Instalación rápida desde GitHub (Modo Demo)

```powershell
git clone https://github.com/JMedina255/TraceFlow.git
cd TraceFlow
git checkout feat/mvp-integral-traceflow

# 1. Verificar requisitos, puertos y estado previo
npm run mvp:diagnostico

# 2. Instalar dependencias, compilar, migrar, aprovisionar DEMO-01 y arrancar servicios
npm run mvp:instalar
```

Durante la primera ejecución se solicitará de forma oculta (sin eco en pantalla):
- La contraseña del superusuario local `postgres` (`127.0.0.1:5433`).
- Una contraseña común local (mín. 8 caracteres) para las 9 cuentas `DEMO-01`.

### URLs y custodia privada generada
- **Frontend SPA:** `http://localhost:5173`
- **Backend API:** `http://127.0.0.1:3001/api/v1` (`GET /api/v1/health`)
- **Archivos privados locales** (excluidos por `.gitignore` y protegidos con ACL exclusiva del titular):
  - `$env:LOCALAPPDATA\TraceFlow\privado\credenciales.env`
  - `docs/evidence/mvp-h01/DEMO_ACCOUNTS.local.md` *(correo, contraseña local, perfil `PU-01..PU-09` y alcance)*
  - `backend/.env`, `backend/.env.cert`, `prototype/.env.local`

---

## 4. Comandos cortos de operación diaria

| Acción | Comando corto (`npm`) | Comando directo (`pwsh`) |
|---|---|---|
| Diagnóstico de entorno | `npm run mvp:diagnostico` | `pwsh -File scripts/ops/instalar-mvp.ps1 -Accion Diagnostico` |
| Instalar (Demo) | `npm run mvp:instalar` | `pwsh -File scripts/ops/instalar-mvp.ps1 -Accion Instalar -Modo Demo` |
| Instalar (Desarrollo) | `npm run mvp:instalar:dev` | `pwsh -File scripts/ops/instalar-mvp.ps1 -Accion Instalar -Modo Desarrollo` |
| Actualizar dependencias y BD | `npm run mvp:actualizar` | `pwsh -File scripts/ops/instalar-mvp.ps1 -Accion Actualizar` |
| Iniciar servicios | `npm run mvp:iniciar` | `pwsh -File scripts/ops/instalar-mvp.ps1 -Accion Iniciar` |
| Detener servicios | `npm run mvp:detener` | `pwsh -File scripts/ops/instalar-mvp.ps1 -Accion Detener` |
| Escaneo de secretos (ECO-02) | `npm run ops:seguridad` | `pwsh -File scripts/ops/operar.ps1 -Accion Seguridad` |

### Alternar entre Demostración y Desarrollo
Ambos entornos comparten los puertos `3001` (API) y `5173` (SPA), manteniendo separadas las bases `traceflow_demo` y `traceflow_mvp_dev`:

```powershell
# 1. Detener servicios activos antes de cambiar de entorno
npm run mvp:detener
# (Si se iniciaron con ECO-02: pwsh -File scripts/ops/operar.ps1 -Accion Detener -Autorizado)

# 2A. Iniciar en modo Demostración (traceflow_demo + GitHub mock)
npm run mvp:iniciar

# 2B. Iniciar en modo Desarrollo (traceflow_mvp_dev + GitHub según backend/.env)
pwsh -File scripts/ops/instalar-mvp.ps1 -Accion Iniciar -Modo Desarrollo
# (O en modo solo lectura vía ECO-02: pwsh -File scripts/ops/operar.ps1 -Accion Iniciar -GitHubLive -Autorizado)

# 3. Verificar estado y puertos activos
npm run ops:estado
```

### Recuperación opcional en Modo Desarrollo con respaldo privado `.dump`
```powershell
pwsh -File scripts/ops/instalar-mvp.ps1 -Accion Instalar -Modo Desarrollo `
  -BackupDump "C:\RutaPrivada\traceflow_mvp_dev.dump" `
  -BackupSha256 "<SHA256_ESPERADO>"
```
*(La restauración desde `.dump` solo procede si la base destino es nueva o está vacía).*

### Restablecimiento explícito de contraseñas DEMO en base descartable de pruebas
Para unificar las contraseñas `DEMO-01` exclusivamente sobre una base local autorizada en `ALLOWED_DISPOSABLE_DATABASES` (ej. `traceflow_cert`, bloqueado para `traceflow_mvp_dev` y remotos):
```powershell
cd backend
npx tsx src/scripts/provision-demo.ts --reset-passwords
```

---

## 5. Solución de problemas frecuentes

1. **Puerto `5433` cerrado o PostgreSQL escuchando en `5432`:**
   - Verifique en `postgresql.conf` de PostgreSQL 17 que `port = 5433` y `listen_addresses = '127.0.0.1, ::1'`, y reinicie `postgresql-x64-17` como Administrador. No toque servicios en `5432`.
2. **Error `pwsh` no reconocido:**
   - Instale PowerShell 7+: `winget install Microsoft.PowerShell`.
3. **Política de ejecución PowerShell bloquea scripts descargados:**
   - Si los scripts provienen de un archivo comprimido externo, ejecute `Unblock-File scripts\ops\*.ps1`.
4. **Puertos `3001` o `5173` ocupados:**
   - Ejecute `npm run mvp:detener` (o `pwsh -File scripts/ops/operar.ps1 -Accion Detener -Autorizado` si se iniciaron con ECO-02).
5. **Error `28P01` al conectar como `traceflow_app`:**
   - Si `traceflow_app` ya existía con otra contraseña en esta instancia, pase `-SyncAppRolePassword` en `instalar-mvp.ps1` o alinee `DATABASE_URL` en `backend/.env`.
