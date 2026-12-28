# Funcoes compartilhadas pelos scripts do servidor. Arquivos em ASCII puro:
# o Windows PowerShell 5.1 le UTF-8 sem BOM errado.

$ErrorActionPreference = 'Stop'

$Raiz         = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Backend      = Join-Path $Raiz 'backend'
$ArquivoEnv   = Join-Path $Backend '.env'
$PastaBackups = "$Raiz-backups"
$Tarefa       = 'Contabilis'

function Passo([string]$texto) { Write-Host "`n==> $texto" -ForegroundColor Cyan }

function Exigir-Admin {
    $p = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
    if (-not $p.IsInRole([Security.Principal.WindowsBuiltinRole]::Administrator)) {
        throw 'Abra o PowerShell como Administrador e rode de novo.'
    }
}

# Roda um programa externo e para o script se ele falhar.
function Exec([scriptblock]$comando) {
    & $comando
    if ($LASTEXITCODE -ne 0) { throw "Comando falhou (codigo $LASTEXITCODE): $comando" }
}

function Ler-Env([string]$nome) {
    $linha = Get-Content $ArquivoEnv | Where-Object { $_ -like "$nome=*" } | Select-Object -First 1
    if ($linha) { return $linha.Substring($nome.Length + 1) }
}

function Pg([string]$programa) {
    $achado = Get-ChildItem "$env:ProgramFiles\PostgreSQL\*\bin\$programa.exe" -ErrorAction SilentlyContinue |
        Sort-Object { [int]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
    if (-not $achado) { throw "$programa.exe nao encontrado. O PostgreSQL esta instalado?" }
    return $achado.FullName
}

function Parar-App {
    Stop-ScheduledTask -TaskName $Tarefa -ErrorAction SilentlyContinue
    # Encerrar a tarefa nao derruba os filhos: primeiro o laco do cmd, depois o node.
    Get-CimInstance Win32_Process -Filter "Name='cmd.exe'" |
        Where-Object { $_.CommandLine -like "*$PSScriptRoot\iniciar.cmd*" } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
        Where-Object { $_.CommandLine -like '*--import tsx src/server.ts*' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

function Iniciar-App {
    Start-ScheduledTask -TaskName $Tarefa
    $porta = Ler-Env 'PORT'
    foreach ($i in 1..30) {
        Start-Sleep -Seconds 2
        try {
            Invoke-RestMethod "http://127.0.0.1:$porta/api/health" -TimeoutSec 3 | Out-Null
            Write-Host "Aplicacao no ar na porta $porta." -ForegroundColor Green
            return
        } catch { }
    }
    throw "A aplicacao nao respondeu. Veja $Raiz\logs\servidor.log"
}

# Dump do banco local (usado pela tarefa diaria, pela atualizacao e pela migracao).
function Fazer-Backup([string]$rotulo) {
    $arquivo = Join-Path $PastaBackups ("{0}-{1:yyyyMMdd-HHmmss}.dump" -f $rotulo, (Get-Date))
    $url = Ler-Env 'DATABASE_URL'
    Exec { & (Pg 'pg_dump') --dbname=$url -Fc --no-owner --no-privileges --schema=public -f $arquivo }
    return $arquivo
}
