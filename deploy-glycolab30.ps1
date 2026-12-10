# ==============================================================================
# GlycoLab 30 — Script PowerShell 5.1 :
# 1. Cree/Verifie les 5 champs custom Wellness sur Intervals.icu (sans underscore)
# 2. Optionnel : initialise & pousse le dossier vers GitHub Pages
# ==============================================================================
$ErrorActionPreference = "Stop"

Write-Host "`n=== GLYCOLAB 30 — SETUP INTERVALS.ICU & GITHUB PAGES ===" -ForegroundColor Cyan

# --- ETAPE 1 : CHAMPS PERSONNALISES INTERVALS.ICU ---
$setupIcu = Read-Host "Creer/Verifier les 5 champs Wellness sur Intervals.icu maintenant ? (O/n)"
if ($setupIcu -ne "n" -and $setupIcu -ne "N") {
    $AthleteId = Read-Host "Athlete ID Intervals.icu (Entree pour '0' ou ex: i763697)"
    if ([string]::IsNullOrWhiteSpace($AthleteId)) { $AthleteId = "0" }
    $AthleteId = $AthleteId.Trim()

    $ApiKey = Read-Host "Cle API Intervals.icu (Settings -> Developer Settings)"
    $ApiKey = $ApiKey.Trim()

    if (-not [string]::IsNullOrWhiteSpace($ApiKey)) {
        $pair = "API_KEY:$ApiKey"
        $base64Auth = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes($pair))
        $headers = @{
            "Authorization" = "Basic $base64Auth"
            "Content-Type"  = "application/json"
            "Accept"        = "application/json"
        }
        $baseUrl = "https://intervals.icu/api/v1/athlete/$AthleteId"

        Write-Host "`n1. Lecture des custom-items existants sur $baseUrl..." -ForegroundColor Cyan
        $existing = Invoke-RestMethod -Uri "$baseUrl/custom-item" -Method Get -Headers $headers

        $existingCodes = @{}
        $templateContent = $null
        foreach ($item in $existing) {
            $code = $null
            if ($item.content -and $item.content.code) { $code = $item.content.code }
            elseif ($item.code) { $code = $item.code }
            if ($code) { $existingCodes[$code] = $true }
            if ($item.type -eq "INPUT_FIELD" -and $item.content -and $item.content.type -eq "NUMERIC" -and -not $templateContent) {
                $templateContent = $item.content
            }
        }

        $desiredFields = @(
            @{ code = "CGMNuit";        name = "CGM Nuit (GNB 02-05h)";  description = "Glycemie Nocturne Basale filtree 02h-05h (mg/dL)"; units = "mg/dL" },
            @{ code = "CGMCV";          name = "CGM Variabilite CV%";    description = "Coefficient de variation glycemique 24h (%)";      units = "%" },
            @{ code = "ScoreGI";        name = "Score Digestion GI";     description = "Inconfort digestif max du jour (0 a 5)";           units = "/5" },
            @{ code = "GlucidesVeloGH"; name = "Glucides Velo (g/h)";    description = "Debit glucidique moyen sur le velo (g/h)";         units = "g/h" },
            @{ code = "GlucidesJour";   name = "Glucides Total Jour";    description = "Total glucides consommes sur + hors velo (g)";     units = "g" }
        )

        foreach ($f in $desiredFields) {
            if ($existingCodes.ContainsKey($f.code)) {
                Write-Host "[OK] Champ '$($f.code)' deja present." -ForegroundColor DarkGray
                continue
            }
            $contentObj = @{
                code        = $f.code
                name        = $f.name
                description = $f.description
                units       = $f.units
                type        = "NUMERIC"
            }
            $payload = @{
                type        = "INPUT_FIELD"
                name        = $f.name
                description = $f.description
                content     = $contentObj
            } | ConvertTo-Json -Depth 6

            try {
                $null = Invoke-RestMethod -Uri "$baseUrl/custom-item" -Method Post -Headers $headers -Body $payload
                Write-Host "[CREE] $($f.code) ($($f.name) [$($f.units)])" -ForegroundColor Green
            } catch {
                Write-Host "[ERREUR] $($f.code) : $($_.Exception.Message)" -ForegroundColor Red
            }
        }
    }
}

# --- ETAPE 2 : DEPLOIEMENT GIT / GITHUB PAGES ---
$doGit = Read-Host "`nInitialiser et pousser ce dossier vers GitHub Pages ? (o/N)"
if ($doGit -eq "o" -or $doGit -eq "O") {
    $repoUrl = Read-Host "URL HTTPS de votre nouveau depot GitHub (ex: https://github.com/utilisateur/glycolab30-pwa.git)"
    if (-not [string]::IsNullOrWhiteSpace($repoUrl)) {
        if (-not (Test-Path ".git")) {
            git init
            git branch -M main
        }
        git add .
        git commit -m "feat(glycolab30): initial PWA release dual-device + evo engine + APIs"
        $hasOrigin = git remote | Select-String -Pattern "^origin$"
        if (-not $hasOrigin) {
            git remote add origin $repoUrl.Trim()
        }
        git push -u origin main
        Write-Host "`nPush termine ! Activez GitHub Pages dans Settings -> Pages -> Branch: main / (root)." -ForegroundColor Green
        Write-Host "Ouvrez ensuite l'URL sur Chrome Pixel 7 -> 'Ajouter a l'ecran d'accueil'." -ForegroundColor Cyan
    }
}
