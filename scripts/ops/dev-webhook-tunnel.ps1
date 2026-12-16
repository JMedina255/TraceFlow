#Requires -Version 7.4
[CmdletBinding(PositionalBinding = $false)]
param(
    [Parameter(Mandatory)]
    [ValidateSet('Estado', 'Iniciar', 'Detener')]
    [string]$Accion,
    [string]$Domain = 'stool-stubborn-backer.ngrok-free.dev',
    [ValidateRange(1024, 65535)]
    [int]$ProxyPort = 3228,
    [ValidateRange(1024, 65535)]
    [int]$BackendPort = 3001,
    [switch]$Plan,
    [switch]$Autorizado
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false

$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$proxyScript = Join-Path $PSScriptRoot 'webhook-proxy.cjs'
$tag = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData(
    [Text.Encoding]::UTF8.GetBytes($repo.ToUpperInvariant())
)).Substring(0, 12)
$privateDir = Join-Path (Split-Path -Parent $repo) ".traceflow-ops-$tag"
$stateFile = Join-Path $privateDir 'dev-webhook-tunnel.json'
$overlayFile = Join-Path $privateDir 'ngrok-dev-no-inspect.yml'
$owner = [Security.Principal.WindowsIdentity]::GetCurrent().User

function Resolve-NgrokPath {
    $cmd = Get-Command 'ngrok.exe' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd) { return $cmd.Source }
    $wingetLink = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links\ngrok.exe'
    if (Test-Path -LiteralPath $wingetLink) { return $wingetLink }
    throw 'No se encontró ngrok.exe en PATH ni en WinGet Links.'
}

function Test-Port([int]$Port) {
    $client = [Net.Sockets.TcpClient]::new([Net.Sockets.AddressFamily]::InterNetwork)
    try {
        $conn = $client.ConnectAsync([Net.IPAddress]::Loopback, $Port)
        return ($conn.Wait(400) -and $client.Connected)
    } catch {
        return $false
    } finally {
        $client.Dispose()
    }
}

function Assert-Private([string]$Path) {
    $item = Get-Item -LiteralPath $Path
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw "Ruta privada no puede ser symlink/reparse point: $Path"
    }
    $acl = Get-Acl -LiteralPath $item.FullName
    $rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
    if ($acl.GetOwner([Security.Principal.SecurityIdentifier]) -ne $owner -or !$rules.Count -or
        @($rules | Where-Object IdentityReference -ne $owner).Count) {
        throw "Acceso no exclusivo del titular en: $Path"
    }
}

function Ensure-PrivateDir {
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

function Read-TunnelState {
    if (!(Test-Path -LiteralPath $stateFile)) { return @() }
    Assert-Private $privateDir
    Assert-Private $stateFile
    return @(Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json)
}

function Save-TunnelState([object[]]$Records) {
    Ensure-PrivateDir
    $tmp = Join-Path $privateDir ('tunnel-' + [guid]::NewGuid().ToString('N') + '.tmp')
    [IO.File]::WriteAllText($tmp, (ConvertTo-Json -InputObject @($Records) -Compress))
    [IO.File]::Move($tmp, $stateFile, $true)
    $null = & icacls $stateFile /inheritance:r /grant:r "${env:USERDOMAIN}\${env:USERNAME}:F"
    if ($LASTEXITCODE -ne 0) { throw "No se pudo asegurar ACL privada en $stateFile" }
    Assert-Private $stateFile
}

function Get-AliveManaged($Record) {
    $p = Get-Process -Id $Record.Pid -ErrorAction SilentlyContinue
    if ($p -and [string]$p.StartTime.ToUniversalTime().Ticks -eq $Record.Inicio) {
        return $p
    }
    return $null
}

if ($Accion -eq 'Estado') {
    $ngrokExe = Resolve-NgrokPath
    $ngrokVer = (& $ngrokExe version) -join ' '
    $cfgPath = Join-Path $env:LOCALAPPDATA 'ngrok\ngrok.yml'
    if (Test-Path -LiteralPath $cfgPath) { Assert-Private $cfgPath }
    $managed = @(Read-TunnelState | Where-Object { Get-AliveManaged $_ })
    [pscustomobject]@{
        Domain       = $Domain
        NgrokPath    = $ngrokExe
        NgrokVersion = $ngrokVer
        NgrokCfgAcl  = if (Test-Path -LiteralPath $cfgPath) { 'PrivateOwnerOnly' } else { 'Missing' }
        ProxyPort    = $ProxyPort
        ProxyActive  = (Test-Port $ProxyPort)
        Inspect4040  = (Test-Port 4040)
        BackendPort  = $BackendPort
        BackendUp    = (Test-Port $BackendPort)
        ManagedCount = $managed.Count
    } | ConvertTo-Json -Compress
    exit 0
}

if ($Plan) {
    if ($Accion -eq 'Iniciar') {
        Write-Output "Plan Iniciar -> Proxy restringido 127.0.0.1:$ProxyPort -> 127.0.0.1:$BackendPort (solo POST /api/v1/github/webhook) + ngrok https://$Domain (--inspect=false, web_addr: false, inspect_db_size: -1). Requiere -Autorizado."
    } else {
        Write-Output "Plan Detener -> Detiene procesos gestionados de proxy webhook ($ProxyPort) y ngrok sin afectar DEV DB ni GitHub. Requiere -Autorizado."
    }
    exit 0
}

if (!$Autorizado) {
    throw "La acción $Accion requiere autorización expresa (-Autorizado) o -Plan para previsualización."
}

if ($Accion -eq 'Detener') {
    $records = @(Read-TunnelState)
    foreach ($r in $records) {
        $p = Get-AliveManaged $r
        if ($p) {
            $p.Kill()
            [void]$p.WaitForExit(5000)
        }
    }
    Save-TunnelState @()
    Write-Output 'Túnel ngrok y proxy webhook detenidos.'
    exit 0
}

# Accion Iniciar -Autorizado
if (!(Test-Port $BackendPort)) {
    throw "Backend DEV no escucha en 127.0.0.1:$BackendPort. Inicie el backend antes del túnel."
}
if ((Test-Port $ProxyPort) -or (Test-Port 4040)) {
    throw "Puerto $ProxyPort o 4040 ya está en uso. Ejecute Detener o revise procesos."
}

$ngrokExe = Resolve-NgrokPath
$userNgrokCfg = Join-Path $env:LOCALAPPDATA 'ngrok\ngrok.yml'
if (!(Test-Path -LiteralPath $userNgrokCfg)) {
    throw "No existe configuración ngrok en $userNgrokCfg."
}
Assert-Private $userNgrokCfg
Ensure-PrivateDir

$overlayYaml = @(
    'version: "2"',
    'web_addr: false',
    'inspect_db_size: -1',
    ''
) -join "`n"
[IO.File]::WriteAllText($overlayFile, $overlayYaml, [Text.UTF8Encoding]::new($false))
Assert-Private $overlayFile

$nodeExe = (Get-Command 'node.exe' -CommandType Application | Select-Object -First 1).Source
$started = @()
$records = @()
try {
    $proxyLog = Join-Path $privateDir ('dev-proxy-' + [guid]::NewGuid().ToString('N'))
    $proxyProc = Start-Process -FilePath $nodeExe -ArgumentList @($proxyScript) `
        -WorkingDirectory $repo `
        -Environment @{ WEBHOOK_PROXY_PORT = [string]$ProxyPort; BACKEND_TARGET_PORT = [string]$BackendPort } `
        -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput "$proxyLog.log" -RedirectStandardError "$proxyLog.err.log"
    $started += $proxyProc
    $records += @{ Nombre = 'WebhookProxy'; Pid = $proxyProc.Id; Inicio = [string]$proxyProc.StartTime.ToUniversalTime().Ticks }

    $deadline = [DateTime]::UtcNow.AddSeconds(8)
    while (!$proxyProc.HasExited -and !(Test-Port $ProxyPort) -and [DateTime]::UtcNow -lt $deadline) {
        Start-Sleep -Milliseconds 200
    }
    if ($proxyProc.HasExited -or !(Test-Port $ProxyPort)) {
        throw 'No inició el proxy webhook restringido.'
    }

    # Verificar que rutas ajenas y GET estén bloqueados antes de exponer ngrok
    $probeHealth = try { Invoke-WebRequest "http://127.0.0.1:$ProxyPort/api/v1/health" -NoProxy -UseBasicParsing; 200 } catch { $_.Exception.Response.StatusCode.value__ }
    $probeGetHook = try { Invoke-WebRequest "http://127.0.0.1:$ProxyPort/api/v1/github/webhook" -NoProxy -UseBasicParsing; 200 } catch { $_.Exception.Response.StatusCode.value__ }
    if ($probeHealth -ne 404 -or $probeGetHook -ne 405) {
        throw "Verificación de proxy fallida (health=$probeHealth, getHook=$probeGetHook)."
    }

    $ngLog = Join-Path $privateDir ('dev-ngrok-' + [guid]::NewGuid().ToString('N'))
    $ngArgs = @(
        'http', "http://127.0.0.1:$ProxyPort",
        "--url=https://$Domain",
        '--inspect=false',
        '--config', $userNgrokCfg,
        '--config', $overlayFile
    )
    $ngProc = Start-Process -FilePath $ngrokExe -ArgumentList $ngArgs `
        -WorkingDirectory $privateDir -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput "$ngLog.log" -RedirectStandardError "$ngLog.err.log"
    $started += $ngProc
    $records += @{ Nombre = 'NgrokTunnel'; Pid = $ngProc.Id; Inicio = [string]$ngProc.StartTime.ToUniversalTime().Ticks }
    Save-TunnelState $records

    Start-Sleep -Seconds 3
    if ($ngProc.HasExited) {
        throw "ngrok finalizó prematuramente. Revise $ngLog.err.log"
    }
    if (Test-Port 4040) {
        throw 'Puerto de inspección 4040 quedó activo contra la política de seguridad.'
    }

    [pscustomobject]@{
        Status     = 'RUNNING'
        WebhookUrl = "https://$Domain/api/v1/github/webhook"
        Proxy      = "127.0.0.1:$ProxyPort -> 127.0.0.1:$BackendPort"
        Inspect4040 = $false
        Overlay    = $overlayFile
    } | ConvertTo-Json -Compress
} catch {
    foreach ($p in $started) { if (!$p.HasExited) { $p.Kill() } }
    Save-TunnelState @()
    throw
}
