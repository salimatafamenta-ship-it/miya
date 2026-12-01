# Envoie les clés de .env.local au robot sur Railway (sans les afficher), puis le met en ligne.
# À lancer vous-même depuis le dossier du projet :
#   powershell -ExecutionPolicy Bypass -File .\scripts\lancer-robot.ps1
$env:Path = "C:\Program Files\nodejs;" + $env:Path
$noms = @("SUPABASE_SECRET_KEY", "ANTHROPIC_API_KEY", "ENCRYPTION_KEY", "CRON_SECRET")
$arguments = @()
foreach ($ligne in Get-Content .env.local) {
  if ($ligne -match '^\s*([A-Z_]+)\s*=(.*)$' -and $noms -contains $matches[1]) {
    $valeur = $matches[2].Trim()
    if ($valeur) { $arguments += "--set"; $arguments += "$($matches[1])=$valeur"; Write-Host "$($matches[1]) prete" -ForegroundColor Green }
    else { Write-Host "$($matches[1]) est vide !" -ForegroundColor Yellow }
  }
}
Write-Host "Envoi des cles au robot..." -ForegroundColor Cyan
& npx --yes @railway/cli variables --service robot --skip-deploys @arguments *> $null
Write-Host "Mise en ligne du robot (3 a 5 minutes)..." -ForegroundColor Cyan
& npx --yes @railway/cli up --service robot --detach
Write-Host "Termine. Suivi : https://railway.com/project/1eefe5da-5515-46f2-a476-2900fdde52ea" -ForegroundColor Green
