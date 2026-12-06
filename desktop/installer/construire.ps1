param(
    [Parameter(Mandatory=$true)][string]$NodeExe,
    [Parameter(Mandatory=$true)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$NodeSha256,
    [Parameter(Mandatory=$true)][string]$InnoSetup,
    [Parameter(Mandatory=$true)][uri]$Origine,
    [string]$ClePubliquePublication = '',
    [ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version = '0.1.0'
)
$ErrorActionPreference = 'Stop'
if ($Origine.Scheme -ne 'https' -or $Origine.UserInfo -or $Origine.AbsolutePath -ne '/' -or $Origine.Query -or $Origine.Fragment) {
    throw 'Indiquez une origine Miya HTTPS sans chemin ni identifiants.'
}
if ((Get-FileHash -LiteralPath $NodeExe -Algorithm SHA256).Hash -ne $NodeSha256) {
    throw 'Le fichier node.exe ne correspond pas à la somme vérifiée.'
}
$racine = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$desktop = Join-Path $racine 'desktop'
$application = Join-Path $desktop 'dist\app'
Push-Location $racine
try {
    npm ci --no-audit --no-fund
    if ($LASTEXITCODE) { throw 'Installation des dépendances en échec.' }
    npm run build:robot
    if ($LASTEXITCODE) { throw 'Compilation du robot en échec.' }
    dotnet publish (Join-Path $desktop 'Miya.Desktop\Miya.Desktop.csproj') -c Release -r win-x64 --self-contained true -o $application "-p:MiyaOrigin=$($Origine.GetLeftPart([System.UriPartial]::Authority))" "-p:MiyaReleaseKey=$ClePubliquePublication" "-p:Version=$Version"
    if ($LASTEXITCODE) { throw 'Compilation de Miya Desktop en échec.' }
    $robot = Join-Path $application 'robot'
    $modules = Join-Path $robot 'node_modules'
    New-Item -ItemType Directory -Force $modules | Out-Null
    Copy-Item -LiteralPath $NodeExe -Destination (Join-Path $robot 'node.exe') -Force
    Copy-Item -LiteralPath (Join-Path $racine 'public\robot\robot.mjs') -Destination $robot -Force
    Copy-Item -LiteralPath (Join-Path $racine 'node_modules\playwright-core') -Destination $modules -Recurse -Force
    & $InnoSetup "/DMiyaVersion=$Version" (Join-Path $PSScriptRoot 'Miya.iss')
    if ($LASTEXITCODE) { throw 'La création du fichier de configuration Windows a échoué.' }
} finally {
    Pop-Location
}
