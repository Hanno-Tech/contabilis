# Puxa a versao nova do Git, faz backup, recompila, migra e reinicia.
. "$PSScriptRoot\comum.ps1"
Exigir-Admin
Set-Location $Raiz

Passo 'Backup'
Write-Host (Fazer-Backup 'antes-de-atualizar')
Passo 'Codigo novo'
Exec { git pull --ff-only }
Parar-App
try {
    Passo 'Dependencias, build e migrations'
    Exec { npm ci --include=dev }
    Exec { npm run build }
    Exec { npm run db:migrate }
} finally {
    Iniciar-App
}
