param(
  [Parameter(Mandatory=$true)][string]$Application,
  [Parameter(Mandatory=$true)][string]$Sortie
)
$ErrorActionPreference = 'Stop'
$executable = (Resolve-Path -LiteralPath $Application).Path
$dossier = [IO.Path]::GetFullPath($Sortie)
New-Item -ItemType Directory -Force $dossier | Out-Null
Remove-Item -LiteralPath (Join-Path $dossier 'erreur.txt') -Force -ErrorAction SilentlyContinue
$processus = Start-Process -FilePath $executable -ArgumentList @('--recette-capture', ('"' + $dossier + '"')) -PassThru
if (-not $processus.WaitForExit(60000)) {
  throw "La capture Windows n’a pas abouti. Vérifiez WebView2 et la disponibilité d’une session graphique."
}
if ($processus.ExitCode -ne 0) { throw "Échec de Miya Desktop ($($processus.ExitCode))." }
foreach ($scenario in @('01-premiere-utilisation','02-robot-disponible','03-robot-occupe-sombre')) {
  foreach ($nom in @("$scenario.png", "$scenario-coque.png")) {
    if (-not (Test-Path -LiteralPath (Join-Path $dossier $nom))) { throw "Capture manquante : $nom." }
  }
}
