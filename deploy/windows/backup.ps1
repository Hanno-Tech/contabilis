# Backup diario (tarefa "Contabilis Backup"). Mantem os ultimos 30 dias.
param([int]$Dias = 30, [string]$CopiarPara)
. "$PSScriptRoot\comum.ps1"

$arquivo = Fazer-Backup 'diario'
if ($CopiarPara) { Copy-Item $arquivo $CopiarPara }
Get-ChildItem $PastaBackups -Filter 'diario-*.dump' |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$Dias) } | Remove-Item
Write-Host "Backup salvo em $arquivo"
