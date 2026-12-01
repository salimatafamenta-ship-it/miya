# Lance le robot sur le PC du magasin, dans Google Chrome (profil « Optique Agents »).
# Laissez cette fenêtre ouverte : le robot prend les missions dès qu'elles arrivent,
# et vous le voyez travailler dans Chrome comme sur la plateforme.
#   powershell -ExecutionPolicy Bypass -File .\scripts\robot-magasin.ps1
$env:Path = "C:\Program Files\nodejs;" + $env:Path
$env:ROBOT_MODE = "local"
$env:CHROME_PROFIL = Join-Path $HOME "OptiqueAgents\chrome-profil"
Write-Host "Robot du magasin demarre. Fermez cette fenetre pour l'arreter." -ForegroundColor Green
npx tsx --env-file=.env.local worker/robot.ts
