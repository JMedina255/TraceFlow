#Requires -Version 7.4
[CmdletBinding(PositionalBinding = $false)]
param(
    [Parameter(Mandatory)]
    [ValidateSet('Estado','Iniciar','Detener','Validar','Certificar','Respaldo','Resumen','Seguridad')]
    [string]$Accion,
    [ValidateSet('Salud','Destino','Rapido','Pruebas','Http','Mimcp','H03','B23','B31','B32','B33','B41','B42','B43','B51','B52','B53','C1','C21','C22','C23','C23R','Integral')]
    [string]$Perfil,
    [string]$Archivo,
    [ValidateSet('traceflow_mvp_dev','traceflow_lab','traceflow_demo')]
    [string]$BaseDatos = 'traceflow_mvp_dev',
    [ValidatePattern('^[a-fA-F0-9]{64}$')]
    [string]$Sha256,
    [ValidatePattern('^[a-fA-F0-9]{7,64}$')]
    [string]$Base,
    [switch]$Plan,
    [switch]$Autorizado,
    [switch]$GitHubLive
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false

$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$backend = Join-Path $repo 'backend'
$frontend = Join-Path $repo 'prototype'
$postgresHelper = Join-Path $PSScriptRoot 'postgres.cjs'
$tag = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData(
    [Text.Encoding]::UTF8.GetBytes($repo.ToUpperInvariant())
)).Substring(0, 12)
$privateDir = Join-Path (Split-Path -Parent $repo) ".traceflow-ops-$tag"
$stateFile = Join-Path $privateDir 'servicios.json'
$owner = [Security.Principal.WindowsIdentity]::GetCurrent().User
$script:failureCode = 1

function Get-Tool([string]$Name) {
    (Get-Command $Name -CommandType Application | Select-Object -First 1).Source
}

function Invoke-Tool([string]$Name, [string]$Directory, [string[]]$Arguments, [hashtable]$Environment = @{}) {
    $command = Get-Tool $Name
    if ($Name -eq 'git.exe') {
        $Environment = @{ GIT_NO_LAZY_FETCH = '1'; GIT_TERMINAL_PROMPT = '0'; GIT_OPTIONAL_LOCKS = '0' }
    }
    $previous = @{}
    Push-Location -LiteralPath $Directory
    try {
        foreach ($key in $Environment.Keys) {
            $previous[$key] = [Environment]::GetEnvironmentVariable($key)
            [Environment]::SetEnvironmentVariable($key, $Environment[$key])
        }
        & $command @Arguments
        if ($LASTEXITCODE -ne 0) {
            $script:failureCode = $LASTEXITCODE
            throw "Falló $Name (código $LASTEXITCODE)."
        }
    } finally {
        foreach ($key in $previous.Keys) {
            [Environment]::SetEnvironmentVariable($key, $previous[$key])
        }
        Pop-Location
    }
}

function Get-LoopbackNoProxyValue {
    $required = @('localhost', '127.0.0.1', '::1')
    $existing = @($env:NO_PROXY, $env:no_proxy) -join ',' -split ',' |
        ForEach-Object { $_.Trim() } |
        Where-Object { $_ }
    $merged = [System.Collections.Generic.List[string]]::new()
    foreach ($entry in @($existing + $required)) {
        if ($merged -notcontains $entry) { $merged.Add($entry) }
    }
    return ($merged -join ',')
}

function Get-LocalEnvironment {
    $noProxy = Get-LoopbackNoProxyValue
    $environment = @{ NODE_OPTIONS = $null; NODE_PATH = $null; GITHUB_CLIENT_MODE = 'mock'; NO_PROXY = $noProxy }
    foreach ($item in (Get-ChildItem Env: | Where-Object Name -Match '^(?:PG|TEST_DB_|SUPABASE_)|^(?:TEST_DATABASE_URL|DATABASE_URL|TRACEFLOW_CERT_LOCK_PID)$')) {
        $environment[$item.Name] = $null
    }
    $environment
}

function Test-Port([int]$Port) {
    foreach ($address in @([Net.IPAddress]::Loopback, [Net.IPAddress]::IPv6Loopback)) {
        $client = [Net.Sockets.TcpClient]::new($address.AddressFamily)
        try {
            $connection = $client.ConnectAsync($address, $Port)
            if ($connection.Wait(400) -and $client.Connected) { return $true }
        } catch {
        } finally {
            $client.Dispose()
        }
    }
    return $false
}

function Show-State {
    Invoke-Tool 'git.exe' $repo @('status','--short','--branch')
    $service = Get-Service -Name 'postgresql-x64-17' -ErrorAction SilentlyContinue
    [pscustomobject]@{
        ServicioPG17 = if ($service) { [string]$service.Status } else { 'Sin acceso o no registrado' }
        PostgreSQL5433 = Test-Port 5433
        Backend3001 = Test-Port 3001
        Frontend5173 = Test-Port 5173
    } | ConvertTo-Json -Compress
}

function Assert-Private([string]$Path) {
    $item = Get-Item -LiteralPath $Path
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'Se requiere una ruta privada directa, sin enlaces.'
    }
    $acl = Get-Acl -LiteralPath $item.FullName
    $rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
    if ($acl.GetOwner([Security.Principal.SecurityIdentifier]) -ne $owner -or !$rules.Count -or
        @($rules | Where-Object IdentityReference -ne $owner).Count) {
        throw 'Se requiere acceso exclusivo del titular a la configuración o al respaldo.'
    }
}

function Get-LocalArchive([string]$Path) {
    if ($Path -notmatch '^[a-z]:[/\\]') { throw 'Indique una ruta absoluta en un disco local.' }
    $fullPath = [IO.Path]::GetFullPath($Path)
    $root = [IO.Path]::GetPathRoot($fullPath)
    if ([IO.DriveInfo]::new($root).DriveType -notin 'Fixed','Removable') {
        throw 'El respaldo debe estar en un disco local.'
    }
    $current = $root
    foreach ($segment in ($fullPath.Substring($root.Length) -split '\\')) {
        $current = Join-Path $current $segment
        $item = Get-Item -LiteralPath $current
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw 'Indique una ruta directa al respaldo.'
        }
    }
    if ($item.PSIsContainer) { throw 'Indique el archivo del respaldo.' }
    $item
}

function Initialize-PrivateDirectory {
    if (!(Test-Path -LiteralPath $privateDir)) {
        [void](New-Item -ItemType Directory -Path $privateDir)
        $acl = [Security.AccessControl.DirectorySecurity]::new()
        $acl.SetOwner($owner)
        $acl.SetAccessRuleProtection($true, $false)
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
            $owner, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'
        ))
        Set-Acl -LiteralPath $privateDir -AclObject $acl
    }
    Assert-Private $privateDir
}

function Read-ManagedServices {
    if (Test-Path -LiteralPath $stateFile) {
        Assert-Private $privateDir
        Assert-Private $stateFile
        $records = Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json
        foreach ($record in $records) {
            if ($record.Nombre -notin 'Backend','Frontend' -or $record.Pid -le 0 -or !$record.Inicio) {
                throw 'El registro de procesos operativos no es válido.'
            }
            $record
        }
    }
}

function Set-ManagedServices([object[]]$Services) {
    $temporary = Join-Path $privateDir ('estado-' + [guid]::NewGuid().ToString('N') + '.json')
    [IO.File]::WriteAllText($temporary, (ConvertTo-Json -InputObject @($Services) -Compress))
    [IO.File]::Move($temporary, $stateFile, $true)
}

function Get-ManagedProcess($Record) {
    $process = Get-Process -Id $Record.Pid -ErrorAction SilentlyContinue
    if ($process -and $process.ProcessName -eq 'node' -and
        [string]$process.StartTime.ToUniversalTime().Ticks -eq $Record.Inicio) {
        $process
    }
}

function Stop-ManagedServices {
    $records = @(Read-ManagedServices)
    if (!$records.Count) {
        Write-Output 'No hay procesos registrados por ECO-02.'
        return
    }
    foreach ($record in $records) {
        $process = Get-ManagedProcess $record
        if ($process) {
            $process.Kill()
            if (!$process.WaitForExit(5000)) { throw "El proceso $($record.Nombre) sigue activo." }
        }
    }
    Set-ManagedServices @()
    Write-Output 'Procesos operativos detenidos.'
}

function Start-ManagedServices {
    $active = @(Read-ManagedServices | Where-Object { Get-ManagedProcess $_ })
    if ($active.Count -eq 2 -and (Test-Port 3001) -and (Test-Port 5173)) {
        Test-Health
        return
    }
    if ($active.Count -or (Test-Port 3001) -or (Test-Port 5173)) {
        throw 'Los puertos están ocupados o existe un arranque parcial. Compruebe Estado.'
    }
    Assert-Private (Join-Path $backend '.env')
    if ($GitHubLive) {
        $envPairs = @{}
        foreach ($line in (Get-Content -LiteralPath (Join-Path $backend '.env') | Where-Object { $_ -and !$_.Trim().StartsWith('#') })) {
            $idx = $line.IndexOf('=')
            if ($idx -gt 0) { $envPairs[$line.Substring(0, $idx).Trim()] = $line.Substring($idx + 1).Trim() }
        }
        if ($envPairs['GITHUB_CLIENT_MODE'] -ne 'live' -or $envPairs['ALLOW_MOCK_GITHUB'] -ne 'false') {
            throw 'El arranque live requiere GITHUB_CLIENT_MODE=live y ALLOW_MOCK_GITHUB=false en backend/.env.'
        }
        if (!$envPairs['GITHUB_APP_ID']) {
            throw 'Falta GITHUB_APP_ID en backend/.env para iniciar en modo GitHub live.'
        }
        if ($envPairs['GITHUB_APP_PRIVATE_KEY_PATH']) {
            Assert-Private $envPairs['GITHUB_APP_PRIVATE_KEY_PATH']
        } elseif (!$envPairs['GITHUB_APP_PRIVATE_KEY']) {
            throw 'Falta GITHUB_APP_PRIVATE_KEY_PATH o GITHUB_APP_PRIVATE_KEY en backend/.env.'
        }
    }
    Initialize-PrivateDirectory
    $node = Get-Tool 'node.exe'
    $backendArgs = if ($GitHubLive) {
        @('--import','tsx',('"' + $postgresHelper + '"'),'dev','--authorized','--github-live')
    } else {
        @('--import','tsx',('"' + $postgresHelper + '"'),'dev','--authorized')
    }
    $launches = @(
        @{ Nombre = 'Backend'; Port = 3001; Directory = $backend; Args = $backendArgs }
        @{ Nombre = 'Frontend'; Port = 5173; Directory = $frontend; Args = @('node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5173','--strictPort') }
    )
    $started = @()
    $services = @()
    try {
        foreach ($launch in $launches) {
            $log = Join-Path $privateDir ($launch.Nombre + '-' + [guid]::NewGuid().ToString('N'))
            $environment = Get-LocalEnvironment
            $environment.NODE_ENV = 'development'
            if ($GitHubLive) {
                $environment.GITHUB_CLIENT_MODE = 'live'
                $environment.ALLOW_MOCK_GITHUB = 'false'
            }
            $environment.VITE_SERVICE_MODE = 'api'
            $environment.VITE_API_BASE_URL = 'http://127.0.0.1:3001/api/v1'
            $launchOptions = @{
                FilePath = $node; ArgumentList = $launch.Args; WorkingDirectory = $launch.Directory
                Environment = $environment; WindowStyle = 'Hidden'; PassThru = $true
                RedirectStandardOutput = "$log.log"; RedirectStandardError = "$log.err.log"
            }
            $process = Start-Process @launchOptions
            $started += $process
            $record = @{ Nombre = $launch.Nombre; Pid = $process.Id; Inicio = [string]$process.StartTime.ToUniversalTime().Ticks }
            $services += $record
            Set-ManagedServices $services
            $deadline = [DateTime]::UtcNow.AddSeconds(12)
            while (!$process.HasExited -and !(Test-Port $launch.Port) -and [DateTime]::UtcNow -lt $deadline) {
                Start-Sleep -Milliseconds 200
            }
            if ($process.HasExited -or !(Test-Port $launch.Port)) {
                throw "No inició $($launch.Nombre). Consulte el registro privado correspondiente."
            }
        }
        Test-Health
    } catch {
        foreach ($process in $started) {
            if (!$process.HasExited) { $process.Kill() }
        }
        throw
    }
}

function Test-Health {
    try {
        $health = Invoke-RestMethod 'http://127.0.0.1:3001/api/v1/health' -NoProxy -MaximumRedirection 0 -TimeoutSec 5
    } catch {
        throw 'Health local no está disponible en 127.0.0.1:3001.'
    }
    if ($health.status -ne 'ok' -or $health.database -ne 'connected' -or $health.mode -ne 'postgres') {
        throw 'Health no confirmó una conexión PostgreSQL.'
    }
    Write-Output 'Health local correcto. PostgreSQL conectado.'
}

function Invoke-Validation {
    switch ($Perfil) {
        'Salud' { Test-Health }
        'Destino' {
            Assert-Private (Join-Path $backend '.env')
            Invoke-Tool 'node.exe' $backend @($postgresHelper,'check-dev') (Get-LocalEnvironment)
        }
        default {
            $environment = Get-LocalEnvironment
            $environment.NODE_ENV = 'test'
            $environment.DATABASE_MODE = 'mock'
            $environment.DATABASE_URL = ''
            $environment.TEST_DATABASE_URL = ''
            $environment.RUN_REAL_POSTGRES_CERT = 'false'
            $environment.ALLOW_REMOTE_TEST_DML = 'false'
            $environment.ALLOW_DESTRUCTIVE_DATABASE_RESET = 'false'
            $environment.GITHUB_CLIENT_MODE = ''
            $environment.ALLOW_MOCK_GITHUB = ''
            Invoke-Tool 'npm.cmd' $backend @('run','lint') $environment
            if ($Perfil -eq 'Pruebas') {
                Invoke-Tool 'npm.cmd' $backend @('test') $environment
                Invoke-Tool 'npm.cmd' $frontend @('test') $environment
            } elseif ($Perfil -in 'B32','B33') {
                Invoke-Tool 'node.exe' $frontend @('--experimental-strip-types','--loader','./scripts/ts-resolver.mjs','--test','src/features/projects/methodologyWorkingPlan.spec.mjs') $environment
                Invoke-Tool 'node.exe' $frontend @('--experimental-strip-types','--loader','./scripts/ts-resolver.mjs','src/services/navigation.spec.mjs') $environment
            } elseif ($Perfil -in 'B42','B43') {
                Invoke-Tool 'node.exe' $frontend @('--experimental-strip-types','--loader','./scripts/ts-resolver.mjs','--test','src/features/projects/teamRoleConfig.spec.mjs') $environment
                Invoke-Tool 'node.exe' $frontend @('--experimental-strip-types','--loader','./scripts/ts-resolver.mjs','--test','src/services/navigation.spec.mjs') $environment
            } elseif ($Perfil -eq 'B51') {
                Invoke-Tool 'node.exe' $backend @('node_modules/vitest/vitest.mjs','run','test/deliverables-directory.spec.ts') $environment
                Invoke-Tool 'node.exe' $frontend @('--experimental-strip-types','--loader','./scripts/ts-resolver.mjs','--test','src/features/projects/deliverablesDirectory.spec.mjs') $environment
                Invoke-Tool 'node.exe' $frontend @('--experimental-strip-types','--loader','./scripts/ts-resolver.mjs','--test','src/services/navigation.spec.mjs') $environment
            } elseif ($Perfil -in 'B52','B53') {
                Invoke-Tool 'node.exe' $backend @('node_modules/vitest/vitest.mjs','run','test/deliverables-directory.spec.ts','test/deliverables-validation.spec.ts') $environment
                Invoke-Tool 'node.exe' $frontend @('--experimental-strip-types','--loader','./scripts/ts-resolver.mjs','--test','src/features/projects/deliverablesEditor.spec.mjs') $environment
                Invoke-Tool 'node.exe' $frontend @('--experimental-strip-types','--loader','./scripts/ts-resolver.mjs','--test','src/features/projects/deliverablesDirectory.spec.mjs') $environment
                Invoke-Tool 'node.exe' $frontend @('--experimental-strip-types','--loader','./scripts/ts-resolver.mjs','--test','src/services/navigation.spec.mjs') $environment
            } elseif ($Perfil -eq 'C1') {
                Invoke-Tool 'node.exe' $backend @('node_modules/vitest/vitest.mjs','run','test/github-diagnostics.spec.ts','test/github-integration.spec.ts','test/github-webhooks.spec.ts') $environment
                Invoke-Tool 'node.exe' $frontend @('--experimental-strip-types','--loader','./scripts/ts-resolver.mjs','--test','src/features/projects/githubDiagnostics.spec.mjs') $environment
                Invoke-Tool 'node.exe' $frontend @('--experimental-strip-types','--loader','./scripts/ts-resolver.mjs','--test','src/services/navigation.spec.mjs') $environment
            } elseif ($Perfil -eq 'C21') {
                Invoke-Tool 'node.exe' $backend @('node_modules/vitest/vitest.mjs','run','test/github-directory.spec.ts','test/github-diagnostics.spec.ts') $environment
                Invoke-Tool 'node.exe' $frontend @('--experimental-strip-types','--loader','./scripts/ts-resolver.mjs','--test','src/features/projects/githubDirectory.spec.mjs') $environment
                Invoke-Tool 'node.exe' $frontend @('--experimental-strip-types','--loader','./scripts/ts-resolver.mjs','--test','src/features/projects/githubDiagnostics.spec.mjs') $environment
                Invoke-Tool 'node.exe' $frontend @('--experimental-strip-types','--loader','./scripts/ts-resolver.mjs','--test','src/services/navigation.spec.mjs') $environment
            } elseif ($Perfil -eq 'C22') {
                Invoke-Tool 'node.exe' $backend @('node_modules/vitest/vitest.mjs','run','test/github-config.spec.ts') $environment
                Invoke-Tool 'node.exe' $frontend @('--experimental-strip-types','--loader','./scripts/ts-resolver.mjs','--test','src/features/projects/githubConfig.spec.mjs') $environment
                Invoke-Tool 'node.exe' $frontend @('--experimental-strip-types','--loader','./scripts/ts-resolver.mjs','--test','src/services/navigation.spec.mjs') $environment
            } elseif ($Perfil -in 'C23','C23R') {
                Invoke-Tool 'node.exe' $backend @('node_modules/vitest/vitest.mjs','run','test/github-config.spec.ts','test/cert-runner-safeguards.spec.ts') $environment
                Invoke-Tool 'node.exe' $frontend @('--experimental-strip-types','--loader','./scripts/ts-resolver.mjs','--test','src/features/projects/githubConfig.spec.mjs') $environment
                Invoke-Tool 'node.exe' $frontend @('--experimental-strip-types','--loader','./scripts/ts-resolver.mjs','--test','src/services/navigation.spec.mjs') $environment
            } else {
                Invoke-Tool 'node.exe' $backend @('node_modules/vitest/vitest.mjs','run','test/cert-runner-safeguards.spec.ts') $environment
            }
        }
    }
}

try {
    $profiles = @{ Validar = @('Salud','Destino','Rapido','Pruebas','B32','B33','B42','B43','B51','B52','B53','C1','C21','C22','C23','C23R'); Certificar = @('Http','Mimcp','H03','B23','B31','B32','B33','B41','B42','B43','B51','B52','B53','C1','C21','C22','C23','C23R','Integral') }
    if ((!$profiles.ContainsKey($Accion) -and $Perfil) -or
        ($profiles.ContainsKey($Accion) -and $Perfil -notin $profiles[$Accion])) {
        throw 'Indique un perfil permitido para la acción. Consulte scripts/ops/README.md.'
    }
    if (($Archivo -or $Sha256) -and ($Accion -ne 'Respaldo' -or !$Archivo -or !$Sha256)) {
        throw 'Para verificar un respaldo indique juntos -Archivo y -Sha256.'
    }
    if ($Base -and $Accion -ne 'Seguridad') { throw '-Base se admite en Seguridad.' }
    if ($PSBoundParameters.ContainsKey('BaseDatos') -and $Accion -ne 'Respaldo') { throw '-BaseDatos se admite únicamente con Respaldo.' }
    if ($GitHubLive -and $Accion -ne 'Iniciar') { throw '-GitHubLive se admite únicamente con Iniciar.' }
    $sensitive = $Accion -in 'Iniciar','Detener','Certificar' -or ($Accion -eq 'Respaldo' -and !$Archivo)
    $runnerArgs = @('--import','tsx','test/scripts/run-real-postgres.ts')
    if ($Accion -eq 'Certificar') {
        $certModes = @{ Http = '--http-only'; Mimcp = '--mimcp'; H03 = '--h03-only'; B23 = '--b23-only'; B31 = '--b31-only'; B32 = '--b32-only'; B33 = '--b33-only'; B41 = '--b41-only'; B42 = '--b42-only'; B43 = '--b43-only'; B51 = '--b51-only'; B52 = '--b52-only'; B53 = '--b53-only'; C1 = '--c1-only'; C21 = '--c21-only'; C22 = '--c22-only'; C23 = '--c23-only'; C23R = '--c23r-only'; Integral = '' }
        if ($certModes[$Perfil]) { $runnerArgs += $certModes[$Perfil] }
    }
    if (($Plan -or $Autorizado) -and !$sensitive) {
        throw 'La acción seleccionada no usa -Plan ni -Autorizado.'
    }
    if ($Plan) {
        $target = switch ($Accion) {
            'Iniciar' {
                if ($GitHubLive) { 'backend 3001 y frontend 5173 en loopback, con PostgreSQL 17 de solo lectura y GitHub App en modo live' }
                else { 'backend 3001 y frontend 5173 en loopback, con PostgreSQL 17 de solo lectura (GitHub simulado)' }
            }
            'Detener' { 'procesos registrados por ECO-02' }
            'Certificar' { "$Perfil en 127.0.0.1:5433/traceflow_cert (node $($runnerArgs -join ' '))" }
            'Respaldo' { "copia de $BaseDatos en un directorio privado externo" }
        }
        Write-Output "Plan $Accion -> $target. Para ejecutar se requiere autorización y -Autorizado."
        exit 0
    }
    if ($sensitive -and !$Autorizado) { throw 'La acción requiere autorización expresa del responsable y -Autorizado.' }

    switch ($Accion) {
        'Estado' { Show-State }
        'Resumen' {
            Show-State
            Invoke-Tool 'git.exe' $repo @('rev-parse','--short','HEAD')
            Invoke-Tool 'git.exe' $repo @('log','--format=%h','@{upstream}..HEAD')
        }
        { $_ -in 'Iniciar','Detener' } {
            $mutex = [Threading.Mutex]::new($false, 'Local\TraceFlowSCM.Ops.Servicios')
            $locked = $false
            try {
                try { $locked = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $locked = $true }
                if (!$locked) { throw 'Ya hay una operación local de servicios en curso.' }
                if ($Accion -eq 'Iniciar') { Start-ManagedServices } else { Stop-ManagedServices }
            } finally {
                if ($locked) { $mutex.ReleaseMutex() }
                $mutex.Dispose()
            }
        }
        'Validar' { Invoke-Validation }
        'Certificar' {
            Assert-Private (Join-Path $backend '.env.cert')
            Invoke-Tool 'node.exe' $backend $runnerArgs (Get-LocalEnvironment)
        }
        'Respaldo' {
            if ($Archivo) {
                $item = Get-LocalArchive $Archivo
                Assert-Private $item.FullName
                Invoke-Tool 'node.exe' $backend @($postgresHelper,'verify',$item.FullName,$Sha256) (Get-LocalEnvironment)
            } else {
                Assert-Private (Join-Path $backend '.env.cert')
                Initialize-PrivateDirectory
                $dump = Join-Path $privateDir ("$BaseDatos-" + [guid]::NewGuid().ToString('N') + '.dump')
                Invoke-Tool 'node.exe' $backend @($postgresHelper,'backup','--authorized',$dump,'--database',$BaseDatos) (Get-LocalEnvironment)
                Assert-Private $dump
            }
        }
        'Seguridad' {
            $scanArgs = @((Join-Path $PSScriptRoot 'scan-secrets.cjs'))
            if ($Base) { $scanArgs += $Base }
            Invoke-Tool 'node.exe' $repo $scanArgs (Get-LocalEnvironment)
        }
    }
    exit 0
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit $script:failureCode
}
