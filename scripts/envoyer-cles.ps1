# Envoie les clés secrètes de .env.local vers Vercel (sans les afficher), puis redéploie le site.
# À lancer vous-même depuis le dossier du projet :  & .\scripts\envoyer-cles.ps1
$env:Path = "C:\Program Files\nodejs;" + $env:Path
$noms = @("SUPABASE_SECRET_KEY", "ANTHROPIC_API_KEY")
$tmp = [System.IO.Path]::GetTempFileName()
try {
  foreach ($ligne in Get-Content .env.local) {
    if ($ligne -match '^\s*([A-Z_]+)\s*=(.*)$' -and $noms -contains $matches[1]) {
      $nom = $matches[1]
      $valeur = $matches[2].Trim()
      if (-not $valeur) { Write-Host "$nom est vide : ignoree" -ForegroundColor Yellow; continue }
      # Fichier sans retour a la ligne (sinon Vercel refuse la valeur)
      [System.IO.File]::WriteAllText($tmp, $valeur)
      foreach ($cible in @("production", "preview", "development")) {
        cmd /c "npx --yes vercel env add $nom $cible --force < `"$tmp`"" *> $null
      }
      Write-Host "$nom envoyee a Vercel" -ForegroundColor Green
    }
  }
} finally {
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
}
Write-Host "Redeploiement du site..." -ForegroundColor Cyan
npx --yes vercel deploy --prod --yes
