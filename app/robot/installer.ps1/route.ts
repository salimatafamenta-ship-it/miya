/**
 * Installateur du Robot Miya pour Windows, lancé par l'opticien :
 *   powershell -ExecutionPolicy Bypass -Command "irm https://…/robot/installer.ps1 | iex"
 * Il n'installe rien en administrateur : tout va dans %LOCALAPPDATA%\Miya.
 */
const SCRIPT = String.raw`
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$site = "__SITE__"
$dir = Join-Path $env:LOCALAPPDATA "Miya"
$nodeVersion = "v22.12.0"
function Etape($t) { Write-Host ""; Write-Host "== $t" -ForegroundColor Cyan }

Write-Host "Installation du robot Miya" -ForegroundColor Green
New-Item -ItemType Directory -Force (Join-Path $dir "robot") | Out-Null

Etape "1/6 Google Chrome"
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "$([Environment]::GetEnvironmentVariable('ProgramFiles(x86)'))\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $chrome) { Write-Host "Google Chrome n'est pas installe. Installez-le (google.com/chrome) puis relancez." -ForegroundColor Red; return }
Write-Host "Chrome trouve."

Etape "2/6 Moteur du robot"
$node = Join-Path $dir "node\node.exe"
if (-not (Test-Path $node)) {
  $zip = Join-Path $env:TEMP "miya-node.zip"
  Invoke-WebRequest "https://nodejs.org/dist/$nodeVersion/node-$nodeVersion-win-x64.zip" -OutFile $zip
  Expand-Archive $zip -DestinationPath $dir -Force
  if (Test-Path (Join-Path $dir "node")) { Remove-Item -Recurse -Force (Join-Path $dir "node") }
  Rename-Item (Join-Path $dir "node-$nodeVersion-win-x64") "node"
  Remove-Item $zip
}
Write-Host "Pret."

Etape "3/6 Robot Miya"
$robot = Join-Path $dir "robot"
Invoke-WebRequest "$site/robot/robot.mjs" -OutFile (Join-Path $robot "robot.mjs")
'{"type":"module","private":true}' | Set-Content -Encoding ascii (Join-Path $robot "package.json")
$env:Path = (Join-Path $dir "node") + ";" + $env:Path
& (Join-Path $dir "node\npm.cmd") install --prefix $robot --no-audit --no-fund --loglevel=error playwright-core@1.65.1 | Out-Null
Write-Host "Robot installe."

Etape "4/6 Jumelage avec votre magasin"
$config = Join-Path $dir "config.json"
if (Test-Path $config) { Write-Host "Deja jumele (pour jumeler a nouveau, supprimez $config)." }
else {
  while ($true) {
    $code = Read-Host "Code affiche dans Miya (Robot du magasin)"
    try {
      $r = Invoke-RestMethod -Method Post -Uri "$site/api/robot/jumeler" -ContentType "application/json" -Body (@{ code = $code; nom = $env:COMPUTERNAME } | ConvertTo-Json)
      @{ jeton = $r.jeton; app = $site } | ConvertTo-Json | Set-Content -Encoding utf8 $config
      Write-Host "Jumele au magasin : $($r.magasin)" -ForegroundColor Green
      break
    } catch { Write-Host "Code refuse ou expire : affichez un nouveau code dans Miya et reessayez." -ForegroundColor Yellow }
  }
}

Etape "5/6 Compte Google du magasin"
$profil = Join-Path $dir "chrome-profil"
New-Item -ItemType Directory -Force $profil | Out-Null
Write-Host "Une fenetre Chrome s'ouvre : connectez le compte Google du MAGASIN,"
Write-Host "activez la synchronisation (mots de passe compris), attendez une minute, puis FERMEZ Chrome."
Start-Process $chrome -ArgumentList "--user-data-dir=""$profil""", "https://accounts.google.com/" -Wait
Write-Host "Compte Google enregistre dans le profil du robot."

Etape "6/6 Demarrage automatique"
$lanceur = Join-Path $dir "lancer-robot.cmd"
@"
@echo off
title Robot Miya
rem Met le robot a jour puis le lance (il redemarre tout seul en cas d'arret)
cd /d "%~dp0robot"
powershell -NoProfile -Command "try { Invoke-WebRequest '$site/robot/robot.mjs' -OutFile robot.mjs.new; Move-Item -Force robot.mjs.new robot.mjs } catch {}"
:boucle
"%~dp0node\node.exe" robot.mjs
timeout /t 10 /nobreak >nul
goto boucle
"@ | Set-Content -Encoding ascii $lanceur
$raccourci = Join-Path ([Environment]::GetFolderPath("Startup")) "Robot Miya.lnk"
$ws = New-Object -ComObject WScript.Shell
$lnk = $ws.CreateShortcut($raccourci)
$lnk.TargetPath = $lanceur
$lnk.WorkingDirectory = $dir
$lnk.WindowStyle = 7
$lnk.Save()
Start-Process $lanceur -WindowStyle Minimized
Write-Host ""
Write-Host "Termine ! Le robot Miya tourne (fenetre reduite dans la barre des taches)" -ForegroundColor Green
Write-Host "et redemarrera tout seul a chaque allumage du PC. Vous pouvez fermer cette fenetre."
`;

export async function GET(req: Request) {
  const site = (process.env.NEXT_PUBLIC_SITE_URL ?? new URL(req.url).origin).replace(/\/$/, "");
  return new Response(SCRIPT.replace(/__SITE__/g, site).replace(/\n/g, "\r\n"), {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}
