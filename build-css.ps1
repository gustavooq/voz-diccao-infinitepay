# Gera o CSS final minificado (css/style.css) para a página de vendas.
# Reaproveita o executável do Tailwind já presente em ..\app-diccao\tools\tailwindcss.exe
# ou baixa automaticamente se não encontrar.

Set-Location $PSScriptRoot
$sharedCli = Join-Path $PSScriptRoot "..\app-diccao\tools\tailwindcss.exe"
$localCli  = Join-Path $PSScriptRoot "tools\tailwindcss.exe"

if (Test-Path $sharedCli) {
  $cli = $sharedCli
} elseif (Test-Path $localCli) {
  $cli = $localCli
} else {
  New-Item -ItemType Directory -Force (Join-Path $PSScriptRoot "tools") | Out-Null
  Write-Host "Baixando Tailwind CLI..."
  $ProgressPreference = 'SilentlyContinue'
  Invoke-WebRequest -Uri "https://github.com/tailwindlabs/tailwindcss/releases/download/v3.4.17/tailwindcss-windows-x64.exe" -OutFile $localCli
  $cli = $localCli
}

New-Item -ItemType Directory -Force (Join-Path $PSScriptRoot "css") | Out-Null
& $cli -c tailwind.config.js -i css/input.css -o css/style.css --minify
Write-Host "CSS compilado com sucesso em css/style.css"
