<#
Instala o Contabilis do zero em um servidor Windows. Pode ser baixado sozinho:
ele instala o Git e clona o repositorio. Rodar de novo e seguro (o banco e o
backend\.env existentes sao mantidos).

  powershell -ExecutionPolicy Bypass -File instalar.ps1 -RedesPermitidas "LocalSubnet,10.8.0.0/24"
#>
param(
    [string]$Pasta           = 'C:\contabilis',
    [string]$Repositorio     = 'https://github.com/Hanno-Tech/contabilis.git',
    [string]$Branch          = 'deploy/servidor-windows',
    [int]$Porta              = 80,
    [int]$PortaBanco         = 5432,
    # Quem pode acessar pelo firewall. Acrescente a faixa da VPN, separada por virgula.
    [string]$RedesPermitidas = 'LocalSubnet'
)
$ErrorActionPreference = 'Stop'

$admin = (New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { throw 'Abra o PowerShell como Administrador e rode de novo.' }

function Atualizar-Path {
    $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
}
function Senha-Aleatoria {
    $b = New-Object byte[] 24
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
    return -join ($b | ForEach-Object { '{0:x2}' -f $_ })
}
function Base64-Aleatorio {
    $b = New-Object byte[] 32
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
    return [Convert]::ToBase64String($b)
}

$ocupada = Get-NetTCPConnection -LocalPort $Porta -State Listen -ErrorAction SilentlyContinue
if ($ocupada -and -not (Get-ScheduledTask -TaskName 'Contabilis' -ErrorAction SilentlyContinue)) {
    throw "A porta $Porta ja esta em uso (IIS?). Libere-a ou rode com -Porta 8080."
}

Write-Host "`n==> Programas (Chocolatey, Git, Node.js, PostgreSQL 18)" -ForegroundColor Cyan
if (-not (Get-Command choco -ErrorAction SilentlyContinue)) {
    Set-ExecutionPolicy Bypass -Scope Process -Force
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor 3072
    Invoke-Expression ((New-Object Net.WebClient).DownloadString('https://community.chocolatey.org/install.ps1'))
    Atualizar-Path
}
if (-not (Get-Command git -ErrorAction SilentlyContinue))  { choco install git -y --no-progress }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { choco install nodejs-lts -y --no-progress }

$senhaSuper = $null
if (-not (Test-Path "$env:ProgramFiles\PostgreSQL\18\bin\psql.exe")) {
    $senhaSuper = Senha-Aleatoria
    # Grava a senha ANTES de instalar: se algo falhar depois, ela nao se perde.
    New-Item -ItemType Directory -Force "$Pasta-backups" | Out-Null
    icacls "$Pasta-backups" /inheritance:r /grant '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' /Q | Out-Null
    Set-Content "$Pasta-backups\senha-postgres.txt" $senhaSuper -Encoding ASCII
    choco install postgresql18 -y --no-progress --params "/Password:$senhaSuper /Port:$PortaBanco"
}
Atualizar-Path
foreach ($p in 'git','node','npm') {
    if (-not (Get-Command $p -ErrorAction SilentlyContinue)) { throw "$p nao foi instalado. Veja as mensagens acima." }
}
if (-not (Test-Path "$env:ProgramFiles\PostgreSQL\18\bin\psql.exe")) { throw 'O PostgreSQL 18 nao foi instalado.' }

Write-Host "`n==> Codigo ($Branch)" -ForegroundColor Cyan
if (-not (Test-Path "$Pasta\.git")) {
    git clone --branch $Branch $Repositorio $Pasta
    if ($LASTEXITCODE -ne 0) { throw 'git clone falhou.' }
}
. "$Pasta\deploy\windows\comum.ps1"
New-Item -ItemType Directory -Force $PastaBackups, "$Raiz\logs" | Out-Null

# Somente administradores leem os segredos e os backups; a aplicacao roda como
# LOCAL SERVICE (so leitura, escreve apenas em logs). SIDs funcionam em qualquer idioma.
Exec { icacls $Raiz /inheritance:r /grant '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' '*S-1-5-19:(OI)(CI)RX' /Q }
Exec { icacls "$Raiz\logs" /grant '*S-1-5-19:(OI)(CI)M' /Q }
Exec { icacls $PastaBackups /inheritance:r /grant '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' /Q }

if (-not (Test-Path $ArquivoEnv)) {
    Write-Host "`n==> Banco de dados e configuracao" -ForegroundColor Cyan
    if (-not $senhaSuper) {
        if (Test-Path "$PastaBackups\senha-postgres.txt") { $senhaSuper = Get-Content "$PastaBackups\senha-postgres.txt" }
        else { $senhaSuper = Read-Host 'Senha do usuario "postgres" deste servidor' }
    }

    Write-Host 'Cole a CREDENTIALS_ENCRYPTION_KEY usada em producao (a mesma do Vercel).'
    Write-Host 'Sem ela as senhas dos portais migradas ficam ILEGIVEIS.'
    $chave = (Read-Host 'Chave (Enter gera uma nova: so para instalacao SEM migrar dados)').Trim()
    if (-not $chave) { $chave = Base64-Aleatorio }
    if ([Convert]::FromBase64String($chave).Length -ne 32) { throw 'A chave precisa ter 32 bytes em base64.' }

    $senhaApp = Senha-Aleatoria
    $env:PGPASSWORD = $senhaSuper
    $psql = Pg 'psql'
    $base = @('-h','127.0.0.1','-p',$PortaBanco,'-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-Atq')
    $temUsuario = & $psql @base -c "SELECT 1 FROM pg_roles WHERE rolname='contabilis'"
    if ($LASTEXITCODE -ne 0) { throw 'Nao consegui conectar no PostgreSQL (porta ou senha).' }
    $verbo = if ($temUsuario) { 'ALTER' } else { 'CREATE' }
    Exec { & $psql @base -c "$verbo ROLE contabilis LOGIN PASSWORD '$senhaApp'" }
    if (-not (& $psql @base -c "SELECT 1 FROM pg_database WHERE datname='contabilis'")) {
        Exec { & $psql @base -c 'CREATE DATABASE contabilis OWNER contabilis' }
    }
    Remove-Item Env:PGPASSWORD

    @(
        'NODE_ENV=production'
        "PORT=$Porta"
        "DATABASE_URL=postgres://contabilis:$senhaApp@127.0.0.1:$PortaBanco/contabilis"
        'DB_POOL_MAX=10'
        'TRUST_PROXY=0'
        'STATIC_DIR=../frontend/dist'
        "JWT_SECRET=$(Base64-Aleatorio)"
        'JWT_EXPIRES_IN=8h'
        "CREDENTIALS_ENCRYPTION_KEY=$chave"
    ) | Set-Content $ArquivoEnv -Encoding ASCII
}

if (Test-Path $ArquivoEnv) { $Porta = [int](Ler-Env 'PORT') }

Write-Host "`n==> Dependencias, build e migrations" -ForegroundColor Cyan
Parar-App
Set-Location $Raiz
Exec { npm ci --include=dev }
Exec { npm run build }
Exec { npm run db:migrate }

Write-Host "`n==> Firewall e tarefas agendadas" -ForegroundColor Cyan
Remove-NetFirewallRule -DisplayName 'Contabilis' -ErrorAction SilentlyContinue
New-NetFirewallRule -DisplayName 'Contabilis' -Direction Inbound -Protocol TCP -LocalPort $Porta `
    -Action Allow -Profile Domain,Private -RemoteAddress $RedesPermitidas.Split(',') | Out-Null

$sempre = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
Register-ScheduledTask -TaskName 'Contabilis' -Force -Settings $sempre `
    -Action (New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c `"$Raiz\deploy\windows\iniciar.cmd`"") `
    -Trigger (New-ScheduledTaskTrigger -AtStartup) `
    -Principal (New-ScheduledTaskPrincipal -UserId 'S-1-5-19' -LogonType ServiceAccount) | Out-Null
Register-ScheduledTask -TaskName 'Contabilis Backup' -Force -Settings $sempre `
    -Action (New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$Raiz\deploy\windows\backup.ps1`"") `
    -Trigger (New-ScheduledTaskTrigger -Daily -At '19:00') `
    -Principal (New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount) | Out-Null

Iniciar-App

$publicas = Get-NetConnectionProfile | Where-Object { $_.NetworkCategory -eq 'Public' }
if ($publicas) {
    Write-Warning "A rede '$($publicas.Name -join ', ')' esta como PUBLICA: o firewall vai bloquear os outros PCs. Mude para Privada (ver DEPLOY-SERVIDOR.md)."
}
$ips = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notmatch '^(127|169\.254)\.' }).IPAddress
$sufixo = if ($Porta -ne 80) { ":$Porta" }
Write-Host "`nPronto. Acesse de outro computador:" -ForegroundColor Green
Write-Host "  http://$($env:COMPUTERNAME.ToLower())$sufixo"
$ips | ForEach-Object { Write-Host "  http://$_$sufixo" }
Write-Host "`nGuarde a CREDENTIALS_ENCRYPTION_KEY (em $ArquivoEnv) em um cofre de senhas."
Write-Host "Proximo passo: powershell -ExecutionPolicy Bypass -File $Raiz\deploy\windows\migrar-neon.ps1"
