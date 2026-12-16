#Requires -Version 7.4
[CmdletBinding(PositionalBinding = $false)]
param(
    [ValidateSet('Instalar', 'Actualizar', 'Iniciar', 'Detener', 'Diagnostico')]
    [string]$Accion = 'Instalar',
    [ValidateSet('Demo', 'Desarrollo', 'Lab')]
    [string]$Modo = 'Demo',
    [string]$PgHost = '127.0.0.1',
    [int]$PgPort = 5433,
    [string]$PgBinDir = 'C:\Program Files\PostgreSQL\17\bin',
    [string]$DatabaseName = '',
    [string]$CertDatabaseName = 'traceflow_cert',
    [int]$BackendPort = 3001,
    [int]$FrontendPort = 5173,
    [string]$PrivateCustodyDir = "$env:LOCALAPPDATA\TraceFlow\privado",
    [string]$PrivateSourceDir = '',
    [string]$BackendEnvPath = '',
    [string]$EnvCertPath = '',
    [string]$FrontendEnvPath = '',
    [string]$DemoAccountsDocPath = '',
    [string]$BackupDump = '',
    [string]$BackupSha256 = '',
    [switch]$SkipNpmCi,
    [switch]$SkipBuild,
    [switch]$SkipStart,
    [switch]$ForceOverwriteConfigs,
    [switch]$ResetDemoPasswords,
    [switch]$SyncAppRolePassword,
    [switch]$GitHubLive
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false

$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$backendDir = Join-Path $repo 'backend'
$frontendDir = Join-Path $repo 'prototype'
$ownerSid = [Security.Principal.WindowsIdentity]::GetCurrent().User
$ownerName = [Security.Principal.WindowsIdentity]::GetCurrent().Name

if (-not $DatabaseName) {
    $DatabaseName = switch ($Modo) {
        'Demo' { 'traceflow_demo' }
        'Lab'  { 'traceflow_lab' }
        default { 'traceflow_mvp_dev' }
    }
}
if (-not $BackendEnvPath) { $BackendEnvPath = Join-Path $backendDir '.env' }
if (-not $EnvCertPath) { $EnvCertPath = Join-Path $backendDir '.env.cert' }
if (-not $FrontendEnvPath) { $FrontendEnvPath = Join-Path $frontendDir '.env.local' }
if (-not $DemoAccountsDocPath) {
    $docFile = if ($Modo -eq 'Lab') { 'LAB_ACCOUNTS.local.md' } else { 'DEMO_ACCOUNTS.local.md' }
    $DemoAccountsDocPath = Join-Path $repo "docs\evidence\mvp-h01\$docFile"
}
$custodyCredFileName = if ($Modo -eq 'Lab') { 'lab-credenciales.env' } else { 'credenciales.env' }

$tag = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData(
    [Text.Encoding]::UTF8.GetBytes($repo.ToUpperInvariant())
)).Substring(0, 12)
$opsDir = Join-Path (Split-Path -Parent $repo) ".traceflow-ops-$tag"
$stateFile = Join-Path $opsDir ("mvp-servicios-$BackendPort-$FrontendPort.json")

if ($PgPort -eq 5432 -or $PgPort -le 0) {
    throw "Puerto PostgreSQL no autorizado ($PgPort). TraceFlow exige PostgreSQL 17 aislado en puerto 5433 (prohibido usar 5432)."
}

function Set-PrivateOwnerAcl([string]$TargetPath, [switch]$Directory) {
    if ($Directory) {
        icacls $TargetPath /inheritance:r /grant:r "${ownerName}:(OI)(CI)(F)" | Out-Null
    } else {
        icacls $TargetPath /inheritance:r /grant:r "${ownerName}:(F)" | Out-Null
    }
    if ($LASTEXITCODE -ne 0) {
        throw "No se pudo aplicar ACL privada en '$TargetPath'."
    }
}

function Assert-Private([string]$Path) {
    $item = Get-Item -LiteralPath $Path
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw "Se requiere una ruta privada directa sin enlaces simbólicos: $Path"
    }
    $acl = Get-Acl -LiteralPath $item.FullName
    $rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
    if ($acl.GetOwner([Security.Principal.SecurityIdentifier]) -ne $ownerSid -or !$rules.Count -or
        @($rules | Where-Object IdentityReference -ne $ownerSid).Count) {
        throw "ACL inválida (se requiere acceso exclusivo del titular): $Path"
    }
}

function Initialize-PrivateDir([string]$DirPath) {
    if (!(Test-Path -LiteralPath $DirPath)) {
        [void](New-Item -ItemType Directory -Path $DirPath -Force)
    }
    Set-PrivateOwnerAcl -TargetPath $DirPath -Directory
    Assert-Private $DirPath
}

function Test-Port([int]$Port) {
    foreach ($addr in @([Net.IPAddress]::Loopback, [Net.IPAddress]::IPv6Loopback)) {
        $client = [Net.Sockets.TcpClient]::new($addr.AddressFamily)
        try {
            $conn = $client.ConnectAsync($addr, $Port)
            if ($conn.Wait(300) -and $client.Connected) { return $true }
        } catch {
        } finally {
            $client.Dispose()
        }
    }
    return $false
}

function Read-DotEnvMap([string]$FilePath) {
    $map = @{}
    if (!(Test-Path -LiteralPath $FilePath)) { return $map }
    foreach ($line in (Get-Content -LiteralPath $FilePath -Encoding UTF8)) {
        $trim = $line.Trim()
        if (!$trim -or $trim.StartsWith('#')) { continue }
        $idx = $trim.IndexOf('=')
        if ($idx -gt 0) {
            $map[$trim.Substring(0, $idx).Trim()] = $trim.Substring($idx + 1).Trim()
        }
    }
    return $map
}

function Read-SecretValue([string]$EnvVarName, [string]$PromptText, [switch]$AllowGenerate) {
    $fromEnv = [Environment]::GetEnvironmentVariable($EnvVarName)
    if (![string]::IsNullOrWhiteSpace($fromEnv)) { return $fromEnv }
    if ([Environment]::UserInteractive -and ![Console]::IsInputRedirected) {
        $sec = Read-Host -Prompt $PromptText -AsSecureString
        $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
        try {
            $plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
            if (![string]::IsNullOrWhiteSpace($plain)) { return $plain }
        } finally {
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
        }
    }
    if ($AllowGenerate) {
        $bytes = [byte[]]::new(18)
        [Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
        return [Convert]::ToBase64String($bytes) -replace '[/+=]', 'A'
    }
    throw "Falta '$EnvVarName' para ejecución no interactiva."
}

function New-CleanAppPassword {
    $bytes = [byte[]]::new(18)
    [Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
    return ([Convert]::ToBase64String($bytes) -replace '[^a-zA-Z0-9]', 'X')
}

function Get-RepoRootUrlSafePath([string]$FilePath) {
    $full = [IO.Path]::GetFullPath($FilePath)
    if ($full.StartsWith($repo, [StringComparison]::OrdinalIgnoreCase)) {
        return $full.Substring($repo.Length).TrimStart('\', '/')
    }
    return $null
}

function Assert-GitIgnoredIfInsideRepo([string]$FilePath) {
    $rel = Get-RepoRootUrlSafePath $FilePath
    if (!$rel) { return }
    Push-Location -LiteralPath $repo
    try {
        & git.exe check-ignore -q -- $rel
        if ($LASTEXITCODE -ne 0) {
            throw "El archivo privado '$rel' dentro del repositorio no está cubierto por .gitignore."
        }
    } finally {
        Pop-Location
    }
}

function Get-ToolVersion([string]$Cmd, [string[]]$ToolArgs) {
    $found = Get-Command $Cmd -ErrorAction SilentlyContinue | Select-Object -First 1
    if (!$found) { return $null }
    $out = & $found.Source @ToolArgs 2>$null
    return ($out | Select-Object -First 1)
}

function Invoke-Diagnostics {
    $psqlExe = Join-Path $PgBinDir 'psql.exe'
    $pgService17 = Get-Service -Name 'postgresql-x64-17' -ErrorAction SilentlyContinue
    $pgService16 = Get-Service -Name 'postgresql-x64-16' -ErrorAction SilentlyContinue
    $gitBranch = (& git.exe -C $repo rev-parse --abbrev-ref HEAD 2>$null)
    $gitHead = (& git.exe -C $repo rev-parse --short HEAD 2>$null)
    $healthOk = $false
    try {
        $h = Invoke-RestMethod "http://127.0.0.1:$BackendPort/api/v1/health" -NoProxy -TimeoutSec 2
        $healthOk = ($h.status -eq 'ok' -and $h.database -eq 'connected')
    } catch { }

    $nodeVer = Get-ToolVersion 'node.exe' @('-v')
    $npmVer = Get-ToolVersion 'npm.cmd' @('-v')
    $gitVer = Get-ToolVersion 'git.exe' @('--version')
    $psqlVer = if (Test-Path -LiteralPath $psqlExe) { (& $psqlExe --version) } else { $null }

    $dbs = @()
    $certMap = Read-DotEnvMap $EnvCertPath
    $adminPass = $certMap['TEST_DB_ADMIN_PASSWORD']
    if (!$adminPass) { $adminPass = [Environment]::GetEnvironmentVariable('TRACEFLOW_PG_ADMIN_PASSWORD') }
    if ($adminPass -and (Test-Path -LiteralPath $psqlExe) -and (Test-Port $PgPort)) {
        $prevPwd = $env:PGPASSWORD
        $prevSsl = $env:PGSSLMODE
        $prevTo = $env:PGCONNECT_TIMEOUT
        $env:PGPASSWORD = $adminPass
        $env:PGSSLMODE = 'disable'
        $env:PGCONNECT_TIMEOUT = '3'
        try {
            $rawDbs = & $psqlExe -X -w -h $PgHost -p $PgPort -U postgres -d postgres -Atc "SELECT datname FROM pg_database WHERE datistemplate = false ORDER BY datname;" 2>$null
            if ($LASTEXITCODE -eq 0) { $dbs = @($rawDbs | Where-Object { $_ }) }
        } finally {
            $env:PGPASSWORD = $prevPwd
            $env:PGSSLMODE = $prevSsl
            $env:PGCONNECT_TIMEOUT = $prevTo
        }
    }

    $envReport = Test-EnvConfigsValid
    $report = [ordered]@{
        Modo = $Modo
        BaseDatosObjetivo = $DatabaseName
        Rama = $gitBranch
        Head = $gitHead
        Requisitos = [ordered]@{
            Git = $gitVer
            Node = $nodeVer
            Npm = $npmVer
            PowerShell = $PSVersionTable.PSVersion.ToString()
            PostgreSQL17Cli = $psqlVer
        }
        Servicios = [ordered]@{
            ServicioPG17 = if ($pgService17) { [string]$pgService17.Status } else { 'No detectado' }
            ServicioPG16 = if ($pgService16) { [string]$pgService16.Status } else { 'No detectado' }
            PuertoObjetivo = $PgPort
            PuertoObjetivoActivo = (Test-Port $PgPort)
            Puerto5432CompartidoActivo = (Test-Port 5432)
            BackendActivo = (Test-Port $BackendPort)
            FrontendActivo = (Test-Port $FrontendPort)
            HealthOk = $healthOk
        }
        CustodiaPrivada = [ordered]@{
            DirectorioCustodia = (Test-Path -LiteralPath $PrivateCustodyDir)
            BackendEnv = (Test-Path -LiteralPath $BackendEnvPath)
            BackendEnvCert = (Test-Path -LiteralPath $EnvCertPath)
            FrontendEnvLocal = (Test-Path -LiteralPath $FrontendEnvPath)
            DemoAccountsLocal = (Test-Path -LiteralPath $DemoAccountsDocPath)
            DependenciasBackend = (Test-Path -LiteralPath (Join-Path $backendDir 'node_modules'))
            DependenciasFrontend = (Test-Path -LiteralPath (Join-Path $frontendDir 'node_modules'))
            ValidacionEnv = $envReport
        }
        BasesDeDatosEnPuertoObjetivo = $dbs
    }
    $report | ConvertTo-Json -Depth 5
}

function Assert-Prerequisites {
    $psqlExe = Join-Path $PgBinDir 'psql.exe'
    if (!(Get-Command 'git.exe' -ErrorAction SilentlyContinue)) { throw 'Git no está instalado en PATH.' }
    $nodeVer = (Get-ToolVersion 'node.exe' @('-v'))
    if (!$nodeVer) { throw 'Node.js no está instalado en PATH.' }
    $major = [int](($nodeVer -replace '^v', '').Split('.')[0])
    if ($major -lt 20) { throw "Se requiere Node.js >= v20 (detectado: $nodeVer)." }
    if (!(Get-Command 'npm.cmd' -ErrorAction SilentlyContinue)) { throw 'npm no está disponible en PATH.' }
    if (!(Test-Path -LiteralPath $psqlExe)) {
        throw "No se encontró PostgreSQL 17 en '$PgBinDir'. Instálelo en el puerto 5433 antes de continuar."
    }
    $svc17 = Get-Service -Name 'postgresql-x64-17' -ErrorAction SilentlyContinue
    if ($svc17 -and $svc17.Status -ne 'Running') {
        throw "El servicio 'postgresql-x64-17' no está en ejecución ($($svc17.Status)). Inícielo sin alterar postgresql-x64-16."
    }
    if (!(Test-Port $PgPort)) {
        $msg = "El puerto PostgreSQL 17 ($PgHost`:$PgPort) está cerrado."
        if (Test-Port 5432) {
            $msg += " Se detectó actividad en 5432; verifique que PostgreSQL 17 escuche en $PgPort sin alterar instancias en 5432."
        }
        throw $msg
    }
}

function Invoke-BuildAndDependencies {
    if (!$SkipNpmCi) {
        Write-Host '=== Instalando dependencias (npm ci) ==='
        Push-Location -LiteralPath $backendDir
        try {
            & npm.cmd ci
            if ($LASTEXITCODE -ne 0) { throw 'Falló npm ci en backend.' }
        } finally { Pop-Location }

        Push-Location -LiteralPath $frontendDir
        try {
            & npm.cmd ci
            if ($LASTEXITCODE -ne 0) { throw 'Falló npm ci en prototype.' }
        } finally { Pop-Location }
    }
    if (!$SkipBuild) {
        Write-Host '=== Compilando backend y frontend ==='
        Push-Location -LiteralPath $backendDir
        try {
            & npm.cmd run build
            if ($LASTEXITCODE -ne 0) { throw 'Falló npm run build en backend.' }
        } finally { Pop-Location }

        Push-Location -LiteralPath $frontendDir
        try {
            & npm.cmd run build
            if ($LASTEXITCODE -ne 0) { throw 'Falló npm run build en prototype.' }
        } finally { Pop-Location }
    }
}

function Write-PrivateFile([string]$Path, [string]$Content) {
    $parent = Split-Path -Parent $Path
    if ($parent -and !(Test-Path -LiteralPath $parent)) {
        [void](New-Item -ItemType Directory -Path $parent -Force)
    }
    [IO.File]::WriteAllText($Path, $Content, [Text.UTF8Encoding]::new($false))
    Set-PrivateOwnerAcl -TargetPath $Path
    Assert-Private $Path
    Assert-GitIgnoredIfInsideRepo $Path
}

function Copy-PrivateFileWithAcl([string]$SourcePath, [string]$DestPath) {
    $bytes = [IO.File]::ReadAllBytes($SourcePath)
    $parent = Split-Path -Parent $DestPath
    if ($parent -and !(Test-Path -LiteralPath $parent)) {
        [void](New-Item -ItemType Directory -Path $parent -Force)
    }
    [IO.File]::WriteAllBytes($DestPath, $bytes)
    Set-PrivateOwnerAcl -TargetPath $DestPath
    Assert-Private $DestPath
    Assert-GitIgnoredIfInsideRepo $DestPath
}

function Import-ExternalPrivateConfigs {
    if ([string]::IsNullOrWhiteSpace($PrivateSourceDir)) { return }
    $srcItem = Get-Item -LiteralPath $PrivateSourceDir -ErrorAction Stop
    if (!$srcItem.PSIsContainer -or ($srcItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "PrivateSourceDir debe ser un directorio físico sin enlaces simbólicos: $PrivateSourceDir"
    }
    if (Get-RepoRootUrlSafePath $srcItem.FullName) {
        throw 'PrivateSourceDir debe ubicarse fuera del repositorio Git.'
    }
    Initialize-PrivateDir $PrivateCustodyDir

    foreach ($pemFile in @(Get-ChildItem -LiteralPath $srcItem.FullName -Filter '*.pem' -File -ErrorAction SilentlyContinue)) {
        $destPem = Join-Path $PrivateCustodyDir $pemFile.Name
        if ($ForceOverwriteConfigs -or !(Test-Path -LiteralPath $destPem)) {
            Copy-PrivateFileWithAcl $pemFile.FullName $destPem
        }
    }
    foreach ($credName in @('credenciales.env', 'lab-credenciales.env', 'dev-credenciales.env')) {
        $srcCred = Join-Path $srcItem.FullName $credName
        $destCred = Join-Path $PrivateCustodyDir $credName
        if ((Test-Path -LiteralPath $srcCred) -and ($ForceOverwriteConfigs -or !(Test-Path -LiteralPath $destCred))) {
            Copy-PrivateFileWithAcl $srcCred $destCred
        }
    }

    $envMapping = @(
        @{ Candidates = @('backend.env', '.env'); Dest = $BackendEnvPath },
        @{ Candidates = @('backend.env.cert', '.env.cert'); Dest = $EnvCertPath },
        @{ Candidates = @('frontend.env.local', '.env.local'); Dest = $FrontendEnvPath }
    )
    foreach ($item in $envMapping) {
        $src = $null
        foreach ($cand in $item.Candidates) {
            $p = Join-Path $srcItem.FullName $cand
            if (Test-Path -LiteralPath $p) { $src = $p; break }
        }
        if ($src -and ($ForceOverwriteConfigs -or !(Test-Path -LiteralPath $item.Dest))) {
            $raw = Get-Content -LiteralPath $src -Raw -Encoding UTF8
            if ($item.Dest -eq $BackendEnvPath) {
                $lines = @()
                foreach ($line in ($raw -split "`r?`n")) {
                    if ($line -match '^(GITHUB_APP_PRIVATE_KEY_PATH|TRACEFLOW_DEMO_CREDENTIALS_FILE)=(.+)$') {
                        $k = $Matches[1]; $v = $Matches[2].Trim()
                        if ($v -and !(Test-Path -LiteralPath $v)) {
                            $localCand = Join-Path $PrivateCustodyDir ([IO.Path]::GetFileName($v))
                            if (Test-Path -LiteralPath $localCand) { $line = "$k=$localCand" }
                        }
                    }
                    $lines += $line
                }
                $raw = ($lines -join "`n").TrimEnd("`n") + "`n"
            }
            Write-PrivateFile $item.Dest $raw
        }
    }
}

function Test-EnvConfigsValid {
    $errors = [System.Collections.Generic.List[string]]::new()
    if (!(Test-Path -LiteralPath $BackendEnvPath)) {
        $errors.Add('Falta backend/.env')
    } else {
        $bMap = Read-DotEnvMap $BackendEnvPath
        if ($bMap['DATABASE_MODE'] -ne 'postgres') { $errors.Add('DATABASE_MODE debe ser postgres en backend/.env') }
        $dbUrl = $bMap['DATABASE_URL']
        if (!$dbUrl) {
            $errors.Add('Falta DATABASE_URL en backend/.env')
        } else {
            try {
                $uri = [Uri]$dbUrl
                $dbUser = if ($uri.UserInfo) { $uri.UserInfo.Split(':', 2)[0] } else { '' }
                if ($uri.Scheme -notin 'postgres', 'postgresql') { $errors.Add('DATABASE_URL debe usar esquema postgresql://') }
                if ($uri.Host -notin '127.0.0.1', 'localhost', '::1') { $errors.Add('DATABASE_URL debe apuntar únicamente a host local loopback') }
                if ($uri.Port -eq 5432 -or $uri.Port -ne $PgPort) { $errors.Add("DATABASE_URL debe usar puerto PostgreSQL 17 ($PgPort, prohibido 5432)") }
                if ($dbUser -ne 'traceflow_app') { $errors.Add('DATABASE_URL debe usar el rol aplicativo traceflow_app') }
            } catch {
                $errors.Add('DATABASE_URL no tiene formato URI válido')
            }
        }
        if ($bMap['ALLOW_REMOTE_TEST_DML'] -and $bMap['ALLOW_REMOTE_TEST_DML'] -ne 'false') { $errors.Add('ALLOW_REMOTE_TEST_DML debe ser false') }
        if ($bMap['ALLOW_DESTRUCTIVE_DATABASE_RESET'] -and $bMap['ALLOW_DESTRUCTIVE_DATABASE_RESET'] -ne 'false') { $errors.Add('ALLOW_DESTRUCTIVE_DATABASE_RESET debe ser false') }
        if ($GitHubLive -or $bMap['GITHUB_CLIENT_MODE'] -eq 'live') {
            if ($bMap['ALLOW_MOCK_GITHUB'] -ne 'false') { $errors.Add('Modo GitHub live requiere ALLOW_MOCK_GITHUB=false') }
            if (!$bMap['GITHUB_APP_ID']) { $errors.Add('Falta GITHUB_APP_ID en modo GitHub live') }
            $pem = $bMap['GITHUB_APP_PRIVATE_KEY_PATH']
            if (!$bMap['GITHUB_APP_PRIVATE_KEY'] -and (!$pem -or !(Test-Path -LiteralPath $pem))) {
                $errors.Add('Falta clave privada .pem (o GITHUB_APP_PRIVATE_KEY) en modo GitHub live')
            }
        }
    }

    if (!(Test-Path -LiteralPath $EnvCertPath)) {
        $errors.Add('Falta backend/.env.cert')
    } else {
        $cMap = Read-DotEnvMap $EnvCertPath
        if ($cMap['TEST_DB_HOST'] -notin '127.0.0.1', 'localhost', '::1') { $errors.Add('TEST_DB_HOST debe ser loopback local') }
        if ($cMap['TEST_DB_PORT'] -ne [string]$PgPort -or $cMap['TEST_DB_PORT'] -eq '5432') { $errors.Add("TEST_DB_PORT debe ser $PgPort") }
        if ($cMap['TEST_DB_ADMIN_USER'] -ne 'postgres' -or !$cMap['TEST_DB_ADMIN_PASSWORD']) { $errors.Add('Falta configuración administrativa postgres en backend/.env.cert') }
    }

    if (!(Test-Path -LiteralPath $FrontendEnvPath)) {
        $errors.Add('Falta prototype/.env.local')
    } else {
        $fMap = Read-DotEnvMap $FrontendEnvPath
        if ($fMap['VITE_SERVICE_MODE'] -ne 'api') { $errors.Add('VITE_SERVICE_MODE debe ser api en prototype/.env.local') }
        if (!$fMap['VITE_API_BASE_URL']) { $errors.Add('Falta VITE_API_BASE_URL en prototype/.env.local') }
    }

    return [ordered]@{
        Valido = ($errors.Count -eq 0)
        Errores = @($errors)
    }
}

function Assert-EnvConfigsValid {
    $res = Test-EnvConfigsValid
    if (!$res.Valido) {
        throw ("Validación de configuración .env falló: " + ($res.Errores -join '; '))
    }
    Assert-Private $BackendEnvPath
    Assert-Private $EnvCertPath
    Assert-Private $FrontendEnvPath
    Assert-GitIgnoredIfInsideRepo $BackendEnvPath
    Assert-GitIgnoredIfInsideRepo $EnvCertPath
    Assert-GitIgnoredIfInsideRepo $FrontendEnvPath
}

function Initialize-ConfigsAndSecrets {
    Initialize-PrivateDir $PrivateCustodyDir
    Import-ExternalPrivateConfigs

    $credPath = Join-Path $PrivateCustodyDir $custodyCredFileName
    $pemPath = Join-Path $PrivateCustodyDir 'traceflow-app.pem'
    $existingBackendEnv = Read-DotEnvMap $BackendEnvPath
    $existingCertEnv = Read-DotEnvMap $EnvCertPath
    $existingCreds = Read-DotEnvMap $credPath

    $adminPass = $existingCertEnv['TEST_DB_ADMIN_PASSWORD']
    if (!$adminPass) {
        $adminPass = Read-SecretValue 'TRACEFLOW_PG_ADMIN_PASSWORD' "Contraseña del superusuario postgres ($PgHost`:$PgPort)"
    }

    $appPass = $null
    if ($existingBackendEnv['DATABASE_URL']) {
        try {
            $parsedApp = [Uri]$existingBackendEnv['DATABASE_URL']
            if ($parsedApp.UserInfo -and $parsedApp.UserInfo.Contains(':')) {
                $appPass = [Uri]::UnescapeDataString($parsedApp.UserInfo.Split(':', 2)[1])
            }
        } catch { }
    }
    if (!$appPass) {
        $fromEnvApp = [Environment]::GetEnvironmentVariable('TRACEFLOW_APP_PASSWORD')
        $appPass = if (![string]::IsNullOrWhiteSpace($fromEnvApp)) { $fromEnvApp } else { New-CleanAppPassword }
    }

    $demoPass = $existingCreds['DEMO_PU09_PASSWORD']
    if ([Environment]::GetEnvironmentVariable('DEMO_PROVISION_PASSWORD')) {
        $demoPass = [Environment]::GetEnvironmentVariable('DEMO_PROVISION_PASSWORD')
    }
    if (!$demoPass -and !($BackupDump -and $Accion -in 'Instalar', 'Actualizar')) {
        $demoPass = Read-SecretValue 'DEMO_PROVISION_PASSWORD' "Defina contraseña común local para cuentas $Modo (mín. 8 caracteres)"
    }
    if ($demoPass -and $demoPass.Length -lt 8) {
        throw 'La contraseña común local debe tener al menos 8 caracteres.'
    }

    $encAppPass = [Uri]::EscapeDataString($appPass)
    $targetDbUrl = "postgresql://traceflow_app:${encAppPass}@${PgHost}:${PgPort}/${DatabaseName}"

    if ($demoPass -and ($ForceOverwriteConfigs -or !(Test-Path -LiteralPath $credPath))) {
        $credLines = @("DATABASE_URL=$targetDbUrl")
        for ($i = 1; $i -le 9; $i++) { $credLines += "DEMO_PU0${i}_PASSWORD=$demoPass" }
        Write-PrivateFile $credPath (($credLines -join "`n") + "`n")
    } elseif (Test-Path -LiteralPath $credPath) {
        Set-PrivateOwnerAcl -TargetPath $credPath
    }

    if ($demoPass -and ($ForceOverwriteConfigs -or !(Test-Path -LiteralPath $DemoAccountsDocPath))) {
        $rows = @(
            @('PU-01', 'usuario@exodo.pe', 'Solicitante de cambios (registro y subsanación de RFCs)'),
            @('PU-02', 'analistarequerimientos@exodo.pe', 'Analista de Requerimientos / Gestor SCM'),
            @('PU-03', 'arquitecto@exodo.pe', 'Arquitecto de Software (impacto técnico y doble llave)'),
            @('PU-04', 'ccb@exodo.pe', 'Miembro del Comité CCB (resoluciones ECN)'),
            @('PU-05', 'bibliotecario@exodo.pe', 'Bibliotecario SCM (custodia de bibliotecas y Check-In)'),
            @('PU-06', 'desarrollador@exodo.pe', 'Desarrollador (implementación en trabajo)'),
            @('PU-07', 'qa@exodo.pe', 'Responsable de Calidad QA'),
            @('PU-08', 'admin@exodo.pe', 'Administrador del Sistema (`/admin/users`, organizaciones e invitaciones)'),
            @('PU-09', 'jefeproyecto@exodo.pe', 'Jefe de Proyecto (`can_create_projects = true`, metodología, equipo y Git)')
        )
        $docLines = @(
            "# TraceFlow SCM — Cuentas de Demostración Locales ($Modo)",
            "",
            "> [!CAUTION]",
            ('> Archivo privado local excluido de Git (`*.local.md`). Válido exclusivamente para evaluación local sobre `{0}:{1}/{2}`.' -f $PgHost, $PgPort, $DatabaseName),
            "",
            "| Perfil | Correo institucional | Contraseña local | Responsabilidad / Alcance |",
            "|---|---|---|---|"
        )
        foreach ($r in $rows) {
            $docLines += ('| `{0}` | `{1}` | `{2}` | {3} |' -f $r[0], $r[1], $demoPass, $r[2])
        }
        $docLines += ""
        Write-PrivateFile $DemoAccountsDocPath ($docLines -join "`n")
    } elseif (Test-Path -LiteralPath $DemoAccountsDocPath) {
        Set-PrivateOwnerAcl -TargetPath $DemoAccountsDocPath
        Assert-GitIgnoredIfInsideRepo $DemoAccountsDocPath
    }

    if ($ForceOverwriteConfigs -or !(Test-Path -LiteralPath $BackendEnvPath)) {
        $ghMode = if ($GitHubLive) { 'live' } elseif ($Modo -eq 'Demo' -and !$GitHubLive) { 'mock' } else { ($existingBackendEnv['GITHUB_CLIENT_MODE'] ?? 'mock') }
        $allowMock = if ($ghMode -eq 'mock') { 'true' } else { 'false' }
        $ghId = $existingBackendEnv['GITHUB_APP_ID'] ?? ''
        $ghSlug = $existingBackendEnv['GITHUB_APP_SLUG'] ?? ''
        $ghPem = if (Test-Path -LiteralPath $pemPath) { $pemPath } else { ($existingBackendEnv['GITHUB_APP_PRIVATE_KEY_PATH'] ?? '') }
        $backendEnvLines = @(
            "NODE_ENV=development",
            "PORT=$BackendPort",
            "CORS_ORIGIN=http://localhost:$FrontendPort,http://127.0.0.1:$FrontendPort",
            "DATABASE_MODE=postgres",
            "DATABASE_URL=$targetDbUrl",
            "DATABASE_SSL=false",
            "DATABASE_SSL_REJECT_UNAUTHORIZED=true",
            "SESSION_COOKIE_SECURE=false",
            "SESSION_COOKIE_SAME_SITE=lax",
            "SESSION_TTL_MINUTES=60",
            "GITHUB_CLIENT_MODE=$ghMode",
            "ALLOW_MOCK_GITHUB=$allowMock",
            "GITHUB_APP_ID=$ghId",
            "GITHUB_APP_SLUG=$ghSlug",
            "GITHUB_APP_PRIVATE_KEY_PATH=$ghPem",
            "TRACEFLOW_DEMO_CREDENTIALS_FILE=$credPath",
            "ALLOW_REMOTE_TEST_DML=false",
            "ALLOW_DESTRUCTIVE_DATABASE_RESET=false",
            ""
        )
        Write-PrivateFile $BackendEnvPath ($backendEnvLines -join "`n")
    } else {
        Set-PrivateOwnerAcl -TargetPath $BackendEnvPath
        Assert-GitIgnoredIfInsideRepo $BackendEnvPath
    }

    if ($ForceOverwriteConfigs -or !(Test-Path -LiteralPath $EnvCertPath)) {
        $certLines = @(
            "TEST_DB_HOST=$PgHost",
            "TEST_DB_PORT=$PgPort",
            "TEST_DB_ADMIN_USER=postgres",
            "TEST_DB_ADMIN_PASSWORD=$adminPass",
            "TEST_DB_NAME=$CertDatabaseName",
            "TEST_DATABASE_URL=postgresql://${PgHost}:${PgPort}/${CertDatabaseName}",
            "ALLOW_REMOTE_TEST_DML=false",
            ""
        )
        Write-PrivateFile $EnvCertPath ($certLines -join "`n")
    } else {
        Set-PrivateOwnerAcl -TargetPath $EnvCertPath
        Assert-GitIgnoredIfInsideRepo $EnvCertPath
    }

    if ($ForceOverwriteConfigs -or !(Test-Path -LiteralPath $FrontendEnvPath)) {
        $feLines = @(
            "VITE_SERVICE_MODE=api",
            "VITE_API_BASE_URL=http://localhost:$BackendPort/api/v1",
            ""
        )
        Write-PrivateFile $FrontendEnvPath ($feLines -join "`n")
    } else {
        Set-PrivateOwnerAcl -TargetPath $FrontendEnvPath
        Assert-GitIgnoredIfInsideRepo $FrontendEnvPath
    }

    return @{
        AdminPass = $adminPass
        AppPass = $appPass
        DemoPass = $demoPass
    }
}

function Read-ManagedServices {
    if (!(Test-Path -LiteralPath $stateFile)) { return @() }
    Assert-Private $opsDir
    Assert-Private $stateFile
    $raw = Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json
    return @($raw)
}

function Save-ManagedServices([object[]]$Services) {
    Initialize-PrivateDir $opsDir
    $tmp = Join-Path $opsDir ("mvp-estado-" + [guid]::NewGuid().ToString('N') + '.json')
    [IO.File]::WriteAllText($tmp, (ConvertTo-Json -InputObject @($Services) -Compress))
    [IO.File]::Move($tmp, $stateFile, $true)
    Set-PrivateOwnerAcl -TargetPath $stateFile
}

function Stop-MvpServices {
    $records = @(Read-ManagedServices)
    if (!$records.Count) {
        Write-Output "No hay procesos registrados por instalar-mvp en puertos $BackendPort/$FrontendPort."
        return
    }
    foreach ($rec in $records) {
        $proc = Get-Process -Id $rec.Pid -ErrorAction SilentlyContinue
        if ($proc -and $proc.ProcessName -eq 'node' -and [string]$proc.StartTime.ToUniversalTime().Ticks -eq $rec.Inicio) {
            $proc.Kill()
            if (!$proc.WaitForExit(5000)) { throw "No se pudo detener $($rec.Nombre) (PID $($rec.Pid))." }
        }
    }
    Save-ManagedServices @()
    Write-Output "Servicios MVP detenidos (puertos $BackendPort y $FrontendPort)."
}

function Start-MvpServices([hashtable]$Secrets) {
    $active = @(Read-ManagedServices | Where-Object {
        $p = Get-Process -Id $_.Pid -ErrorAction SilentlyContinue
        $p -and $p.ProcessName -eq 'node' -and [string]$p.StartTime.ToUniversalTime().Ticks -eq $_.Inicio
    })
    if ($active.Count -eq 2 -and (Test-Port $BackendPort) -and (Test-Port $FrontendPort)) {
        Write-Output "Servicios ya activos en http://localhost:$FrontendPort y http://127.0.0.1:$BackendPort/api/v1."
        return
    }
    if ($active.Count -or (Test-Port $BackendPort) -or (Test-Port $FrontendPort)) {
        throw "Puertos $BackendPort o $FrontendPort ocupados. Ejecute -Accion Detener o revise -Accion Diagnostico."
    }

    Assert-Private $BackendEnvPath
    Assert-Private $FrontendEnvPath
    Initialize-PrivateDir $opsDir

    $envMap = Read-DotEnvMap $BackendEnvPath
    $feMap = Read-DotEnvMap $FrontendEnvPath
    $encAppPass = [Uri]::EscapeDataString($Secrets.AppPass)
    $dbUrl = "postgresql://traceflow_app:${encAppPass}@${PgHost}:${PgPort}/${DatabaseName}"

    $ghMode = if ($GitHubLive) { 'live' } elseif ($Modo -eq 'Demo') { 'mock' } else { ($envMap['GITHUB_CLIENT_MODE'] ?? 'mock') }
    $allowMock = if ($ghMode -eq 'mock') { 'true' } else { 'false' }
    if ($ghMode -eq 'live') {
        $pem = $envMap['GITHUB_APP_PRIVATE_KEY_PATH']
        if (!$envMap['GITHUB_APP_ID'] -or (!$envMap['GITHUB_APP_PRIVATE_KEY'] -and (!$pem -or !(Test-Path -LiteralPath $pem)))) {
            throw 'Faltan credenciales de GitHub App para modo live.'
        }
        if ($pem) { Assert-Private $pem }
    }

    $nodeExe = (Get-Command 'node.exe' -CommandType Application | Select-Object -First 1).Source
    $backendEnv = @{}
    foreach ($k in $envMap.Keys) { $backendEnv[$k] = $envMap[$k] }
    $backendEnv['NODE_ENV'] = 'development'
    $backendEnv['DATABASE_MODE'] = 'postgres'
    $backendEnv['DATABASE_URL'] = $dbUrl
    $backendEnv['PGSSLMODE'] = 'disable'
    $backendEnv['PORT'] = [string]$BackendPort
    $backendEnv['TRACEFLOW_BIND_LOOPBACK'] = 'true'
    $backendEnv['CORS_ORIGIN'] = "http://localhost:$FrontendPort,http://127.0.0.1:$FrontendPort"
    $backendEnv['GITHUB_CLIENT_MODE'] = $ghMode
    $backendEnv['ALLOW_MOCK_GITHUB'] = $allowMock
    $backendEnv['ALLOW_REMOTE_TEST_DML'] = 'false'
    $backendEnv['ALLOW_DESTRUCTIVE_DATABASE_RESET'] = 'false'

    $frontendEnv = @{}
    foreach ($k in $feMap.Keys) { $frontendEnv[$k] = $feMap[$k] }
    $frontendEnv['VITE_SERVICE_MODE'] = 'api'
    $frontendEnv['VITE_API_BASE_URL'] = "http://localhost:$BackendPort/api/v1"

    $launches = @(
        @{ Nombre = 'Backend'; Port = $BackendPort; Dir = $backendDir; Args = @('dist/main.js'); Env = $backendEnv },
        @{ Nombre = 'Frontend'; Port = $FrontendPort; Dir = $frontendDir; Args = @('node_modules/vite/bin/vite.js', '--host', 'localhost', '--port', [string]$FrontendPort, '--strictPort'); Env = $frontendEnv }
    )

    $started = @()
    $records = @()
    try {
        foreach ($launch in $launches) {
            $logPrefix = Join-Path $opsDir ("mvp-$($launch.Nombre)-" + [guid]::NewGuid().ToString('N'))
            $proc = Start-Process -FilePath $nodeExe -ArgumentList $launch.Args -WorkingDirectory $launch.Dir `
                -Environment $launch.Env -WindowStyle Hidden -PassThru `
                -RedirectStandardOutput "$logPrefix.log" -RedirectStandardError "$logPrefix.err.log"
            $started += $proc
            $records += @{ Nombre = $launch.Nombre; Pid = $proc.Id; Inicio = [string]$proc.StartTime.ToUniversalTime().Ticks }
            Save-ManagedServices $records
            $deadline = [DateTime]::UtcNow.AddSeconds(20)
            while (!$proc.HasExited -and !(Test-Port $launch.Port) -and [DateTime]::UtcNow -lt $deadline) {
                Start-Sleep -Milliseconds 250
            }
            if ($proc.HasExited -or !(Test-Port $launch.Port)) {
                throw "Falló el arranque de $($launch.Nombre) en puerto $($launch.Port)."
            }
        }
        $health = Invoke-RestMethod "http://127.0.0.1:$BackendPort/api/v1/health" -NoProxy -TimeoutSec 5
        $feResp = Invoke-WebRequest "http://localhost:$FrontendPort" -NoProxy -UseBasicParsing -TimeoutSec 5
        if ($health.status -ne 'ok' -or $health.database -ne 'connected' -or $feResp.StatusCode -ne 200) {
            throw 'Verificación post-arranque no confirmó health/frontend operativos.'
        }
        Write-Output "MVP operativo ($Modo / $DatabaseName / GitHub=$ghMode): Frontend http://localhost:$FrontendPort | API http://127.0.0.1:$BackendPort/api/v1"
    } catch {
        foreach ($p in $started) { if (!$p.HasExited) { $p.Kill() } }
        Save-ManagedServices @()
        throw
    }
}

switch ($Accion) {
    'Diagnostico' {
        Invoke-Diagnostics
    }
    'Detener' {
        Stop-MvpServices
    }
    'Iniciar' {
        Assert-Prerequisites
        $secrets = Initialize-ConfigsAndSecrets
        Assert-EnvConfigsValid
        Start-MvpServices $secrets
    }
    { $_ -in 'Instalar', 'Actualizar' } {
        Assert-Prerequisites
        $secrets = Initialize-ConfigsAndSecrets
        Assert-EnvConfigsValid
        Invoke-BuildAndDependencies

        Write-Host "=== Preparando base PostgreSQL 17 ($PgHost`:$PgPort/$DatabaseName, modo $Modo) ==="
        $initEnv = @{
            TRACEFLOW_PG_ADMIN_PASSWORD = $secrets.AdminPass
            TRACEFLOW_APP_PASSWORD = $secrets.AppPass
            DEMO_PROVISION_PASSWORD = $secrets.DemoPass
            TRACEFLOW_SYNC_APP_ROLE_PASSWORD = $(if ($SyncAppRolePassword) { 'true' } else { 'false' })
        }
        $cliArgs = @(
            '--import', 'tsx', 'src/scripts/init-local-mvp-db.ts',
            '--mode', $Modo,
            '--action', $Accion,
            '--pg-host', $PgHost,
            '--pg-port', [string]$PgPort,
            '--pg-bin-dir', $PgBinDir,
            '--database', $DatabaseName,
            '--cert-database', $CertDatabaseName
        )
        if ($BackupDump) { $cliArgs += @('--backup-dump', $BackupDump) }
        if ($BackupSha256) { $cliArgs += @('--backup-sha256', $BackupSha256) }
        if ($ResetDemoPasswords) { $cliArgs += '--reset-demo-passwords' }

        $prevEnv = @{}
        Push-Location -LiteralPath $backendDir
        try {
            foreach ($k in $initEnv.Keys) {
                $prevEnv[$k] = [Environment]::GetEnvironmentVariable($k)
                [Environment]::SetEnvironmentVariable($k, $initEnv[$k])
            }
            $nodeExe = (Get-Command 'node.exe' -CommandType Application | Select-Object -First 1).Source
            & $nodeExe @cliArgs
            if ($LASTEXITCODE -ne 0) { throw "Falló init-local-mvp-db.ts (código $LASTEXITCODE)." }
        } finally {
            foreach ($k in $prevEnv.Keys) {
                [Environment]::SetEnvironmentVariable($k, $prevEnv[$k])
            }
            Pop-Location
        }

        if (!$SkipStart) {
            Start-MvpServices $secrets
        }
    }
}
