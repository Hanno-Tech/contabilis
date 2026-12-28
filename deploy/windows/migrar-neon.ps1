<#
Copia o banco do Neon para este servidor. SUBSTITUI o banco local (um backup
dele e feito antes). O Neon nao e alterado.

  powershell -ExecutionPolicy Bypass -File migrar-neon.ps1
  powershell -ExecutionPolicy Bypass -File migrar-neon.ps1 -Arquivo C:\...\backup.dump   (restaura um dump)
#>
param([string]$Arquivo)
. "$PSScriptRoot\comum.ps1"
Exigir-Admin

if (-not $Arquivo) {
    Write-Host 'No painel do Neon, copie a connection string DIRETA (host SEM "-pooler").'
    $segura = Read-Host 'Connection string' -AsSecureString
    $neon = (New-Object Net.NetworkCredential('', $segura)).Password.Trim().Trim("'").Trim('"')
    $Arquivo = Join-Path $PastaBackups ("neon-{0:yyyyMMdd-HHmmss}.dump" -f (Get-Date))
    Passo 'Gerando o dump do Neon'
    Exec { & (Pg 'pg_dump') --dbname=$neon -Fc --no-owner --no-privileges --schema=public -f $Arquivo }
}
if (-not (Test-Path $Arquivo)) { throw "Arquivo nao encontrado: $Arquivo" }
Exec { & (Pg 'pg_restore') --list $Arquivo | Out-Null }

Write-Warning 'O banco deste servidor sera APAGADO e substituido pelo dump.'
if ((Read-Host 'Digite SIM para continuar') -cne 'SIM') { Write-Host 'Cancelado.'; return }

$url = Ler-Env 'DATABASE_URL'
Parar-App
Passo 'Backup do banco atual'
Write-Host (Fazer-Backup 'antes-da-migracao')

Passo 'Restaurando'
Exec { & (Pg 'psql') --dbname=$url -v ON_ERROR_STOP=1 -q -c 'DROP SCHEMA IF EXISTS public CASCADE' }
Exec { & (Pg 'pg_restore') --dbname=$url --no-owner --no-privileges --exit-on-error $Arquivo }

Set-Location $Raiz
Passo 'Migrations pendentes'
Exec { npm run db:migrate }
Passo 'Conferindo a chave de criptografia'
npm run verifica:chave --workspace backend
$chaveOk = $LASTEXITCODE -eq 0

Passo 'Registros por tabela'
$contagem = "SELECT table_name, (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', table_name), false, true, '')))[1]::text AS registros FROM information_schema.tables WHERE table_schema='public' ORDER BY 1"
Exec { & (Pg 'psql') --dbname=$url -c $contagem }

Iniciar-App
if (-not $chaveOk) {
    throw 'Dados migrados, mas a CREDENTIALS_ENCRYPTION_KEY NAO e a mesma da producao. Corrija em backend\.env, rode "npm run verifica:chave --workspace backend" e reinicie a tarefa Contabilis.'
}
