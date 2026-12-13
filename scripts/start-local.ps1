# Starts CINEFORGE AI on this PC with the right settings, then opens the browser.
#   Run:  npm run local      (or right-click this file → Run with PowerShell)
# Opens two windows (app + worker). Close them to stop. The database keeps running until `npm run db:local:stop`.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$port = if ($env:CINEFORGE_PORT) { $env:CINEFORGE_PORT } else { "3100" }

Write-Host "1/4 Starting the database..."
node scripts/local-postgres.mjs start

if (-not (Test-Path ".next\BUILD_ID")) {
  Write-Host "2/4 First run: building the app (a few minutes)..."
  npx --no-install next build
} else {
  Write-Host "2/4 App already built (run 'npm run build' after code changes)."
}

# Local PC only: files are kept in ./storage and emails go to the database outbox (not sent).
$envs = "`$env:ALLOW_LOCAL_STORAGE='1'; `$env:ALLOW_DEV_OUTBOX='1';"

Write-Host "3/4 Starting the app on http://localhost:$port and the worker..."
Start-Process powershell -ArgumentList "-NoExit", "-Command", "$envs Set-Location '$root'; `$host.UI.RawUI.WindowTitle='CINEFORGE app'; npx --no-install next start -p $port"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "$envs Set-Location '$root'; `$host.UI.RawUI.WindowTitle='CINEFORGE worker'; npm run worker"

Write-Host "4/4 Waiting for the app..."
for ($i = 0; $i -lt 60; $i++) {
  try { if ((Invoke-WebRequest -UseBasicParsing "http://localhost:$port/api/health" -TimeoutSec 3).StatusCode -eq 200) { break } } catch {}
  Start-Sleep 2
}
Start-Process "http://localhost:$port"
Write-Host "CINEFORGE is running at http://localhost:$port"
