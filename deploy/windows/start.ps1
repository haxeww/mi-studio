# Runs MI Studio on a Windows host and restarts it if it exits.
# Meant to be started at logon by a scheduled task (see README, "Self-hosting on Windows").
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location $root
New-Item -ItemType Directory -Force (Join-Path $root 'data') | Out-Null
$log = Join-Path $root 'data\server.log'

while ($true) {
  Add-Content -Path $log -Value "--- start $(Get-Date -Format s)"
  cmd /c "node --env-file-if-exists=.env server/index.ts >> `"$log`" 2>&1"
  Start-Sleep -Seconds 5
}
