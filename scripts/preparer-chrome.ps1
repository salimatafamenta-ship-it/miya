# Ouvre Google Chrome avec le profil dédié du robot (« Optique Agents »).
# À faire UNE fois : connectez-vous à votre compte Google dans cette fenêtre et activez la
# synchronisation des mots de passe. Le robot retrouvera ensuite tous vos identifiants enregistrés.
#   powershell -ExecutionPolicy Bypass -File .\scripts\preparer-chrome.ps1
$profil = Join-Path $HOME "OptiqueAgents\chrome-profil"
New-Item -ItemType Directory -Force $profil | Out-Null
$chrome = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $chrome) { Write-Host "Google Chrome n'est pas installe sur ce PC." -ForegroundColor Red; exit 1 }
Write-Host "Connectez-vous a votre compte Google, activez la synchronisation (mots de passe compris), puis fermez Chrome." -ForegroundColor Cyan
& $chrome --user-data-dir="$profil" "https://accounts.google.com/"
