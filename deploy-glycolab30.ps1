#Requires -Version 5.1
param(
    [string]$ApiKey = ""
)

$ErrorActionPreference = "Stop"

function Invoke-IntervalsApi {
    param(
        [Parameter(Mandatory)][ValidateSet('GET','POST','PUT','DELETE')][string]$Method,
        [Parameter(Mandatory)][string]$Endpoint,
        [Parameter(Mandatory)][string]$Key,
        [object]$Body = $null,
        [int]$MaxRetries = 3
    )
    $uri = "https://intervals.icu/api/v1/$($Endpoint.TrimStart('/'))"
    $auth = "Basic $([Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("API_KEY:$Key")))"
    $headers = @{
        'Authorization' = $auth
        'Accept'        = 'application/json'
        'User-Agent'    = 'GlycoLab30PowerShellClient/1.2'
    }
    $params = @{ Method = $Method; Uri = $uri; Headers = $headers }
    if ($null -ne $Body) {
        $json = $Body | ConvertTo-Json -Depth 10 -Compress
        $params['Body'] = [System.Text.Encoding]::UTF8.GetBytes($json)
        $params['ContentType'] = 'application/json; charset=utf-8'
    }
    for ($attempt = 1; $attempt -le $MaxRetries; $attempt++) {
        try { return Invoke-RestMethod @params }
        catch {
            $status = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { $null }
            if ($status -eq 429 -and $attempt -lt $MaxRetries) {
                Start-Sleep -Seconds 5
                continue
            }
            throw
        }
    }
}

function Test-IntervalsKey {
    param([string]$CandidateKey)
    if ([string]::IsNullOrWhiteSpace($CandidateKey)) { return $null }
    $clean = $CandidateKey.Trim(' ', "`t", "`r", "`n", '"', "'")
    if ([string]::IsNullOrWhiteSpace($clean)) { return $null }
    try {
        $ath = Invoke-IntervalsApi -Method 'GET' -Endpoint 'athlete/0' -Key $clean
        return @{ Key = $clean; Athlete = $ath }
    } catch {
        return $null
    }
}

Write-Host "`n=== GLYCOLAB 30 — CREATION DES 5 CHAMPS WELLNESS INTERVALS.ICU ===" -ForegroundColor Cyan

$authOk = $null

# 1. Priorite au parametre -ApiKey si fourni
if (-not [string]::IsNullOrWhiteSpace($ApiKey)) {
    $authOk = Test-IntervalsKey -CandidateKey $ApiKey
    if (-not $authOk) { throw "La cle passee en parametre -ApiKey a ete rejetee (401)." }
}

# 2. Sinon test silencieux de $env:INTERVALS_API_KEY (sans planter si obsolete)
if (-not $authOk -and -not [string]::IsNullOrWhiteSpace($env:INTERVALS_API_KEY)) {
    $authOk = Test-IntervalsKey -CandidateKey $env:INTERVALS_API_KEY
    if (-not $authOk) {
        Write-Host "[INFO] `$env:INTERVALS_API_KEY presente sur ce PC mais rejetee (401). Saisie manuelle requise." -ForegroundColor Yellow
    }
}

# 3. Saisie manuelle garantie si besoin
if (-not $authOk) {
    $manual = Read-Host "Colle ta Cle API Intervals.icu actuelle (Settings -> Developer Settings)"
    $authOk = Test-IntervalsKey -CandidateKey $manual
    if (-not $authOk) {
        throw "Authentification refusee (401). Verifie la cle dans Intervals.icu -> Settings -> Developer Settings."
    }
}

$ValidKey = $authOk.Key
$Ath = $authOk.Athlete
Write-Host "[OK] Connecte au compte : $($Ath.name) (ID: $($Ath.id))" -ForegroundColor Green

# 4. Lecture idempotente des custom-items existants via athlete/0
Write-Host "`n1. Lecture des champs existants (GET /athlete/0/custom-item)..." -ForegroundColor Cyan
$existing = @(Invoke-IntervalsApi -Method 'GET' -Endpoint 'athlete/0/custom-item' -Key $ValidKey)

$existingCodes = @{}
foreach ($item in $existing) {
    if ($item.type -eq 'INPUT_FIELD' -and $item.content -and $item.content.code) {
        $existingCodes[$item.content.code] = $item.id
    }
}
Write-Host "   $($existingCodes.Count) champ(s) Wellness personnalise(s) deja present(s)." -ForegroundColor DarkGray

$desiredFields = @(
    @{ code = 'CGMNuit';        name = 'CGM Nuit (GNB 02-05h)';  description = 'Glycemie Nocturne Basale filtree 02h-05h (mg/dL)'; aggregate = 'AVERAGE'; units = 'mg/dL'; min = 40; max = 220;  icon = 'mdi-weather-night';    color = '#141413' },
    @{ code = 'CGMCV';          name = 'CGM Variabilite CV%';    description = 'Coefficient de variation glycemique 24h (%)';      aggregate = 'AVERAGE'; units = '%';     min = 0;  max = 60;   icon = 'mdi-chart-bell-curve'; color = '#1D54B8' },
    @{ code = 'ScoreGI';        name = 'Score Digestion GI';     description = 'Inconfort digestif maximal du jour (0 a 5)';       aggregate = 'MAX';     units = '/5';    min = 0;  max = 5;    icon = 'mdi-stomach';          color = '#E04624' },
    @{ code = 'GlucidesVeloGH'; name = 'Glucides Velo (g/h)';    description = 'Debit glucidique moyen sur le velo (g/h)';         aggregate = 'AVERAGE'; units = 'g/h';   min = 0;  max = 160;  icon = 'mdi-bike';             color = '#1B7A4E' },
    @{ code = 'GlucidesJour';   name = 'Glucides Total Jour';    description = 'Total glucides consommes sur + hors velo (g)';     aggregate = 'SUM';     units = 'g';     min = 0;  max = 1500; icon = 'mdi-food-apple';       color = '#C9820B' }
)

Write-Host "`n2. Creation des champs manquants..." -ForegroundColor Cyan
foreach ($f in $desiredFields) {
    if ($existingCodes.ContainsKey($f.code)) {
        Write-Host "  [DEJA OK] $($f.code) (id=$($existingCodes[$f.code]))" -ForegroundColor DarkGray
        continue
    }

    $payload = [ordered]@{
        type        = 'INPUT_FIELD'
        visibility  = 'PRIVATE'
        name        = $f.name
        description = $f.description
        image       = $null
        content     = [ordered]@{
            code      = $f.code
            type      = 'numeric'
            aggregate = $f.aggregate
            units     = $f.units
            min       = $f.min
            max       = $f.max
            icon      = $f.icon
            color     = $f.color
            gauge     = $false
            prefix    = ''
            suffix    = ''
            convert   = ''
            link      = ''
            script    = $null
            example   = ''
        }
    }

    try {
        $created = Invoke-IntervalsApi -Method 'POST' -Endpoint 'athlete/0/custom-item' -Key $ValidKey -Body $payload
        Write-Host "  [CREE] $($f.code) -> id=$($created.id) ($($f.name) [$($f.units)])" -ForegroundColor Green
    } catch {
        $detail = if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $_.ErrorDetails.Message } else { $_.Exception.Message }
        Write-Host "  [ERREUR] $($f.code) : $detail" -ForegroundColor Red
    }
}

# 5. Relecture finale de controle
Write-Host "`n3. Verification finale..." -ForegroundColor Cyan
$after = @(Invoke-IntervalsApi -Method 'GET' -Endpoint 'athlete/0/custom-item' -Key $ValidKey)
$afterCodes = @{}
foreach ($item in $after) {
    if ($item.type -eq 'INPUT_FIELD' -and $item.content -and $item.content.code) {
        $afterCodes[$item.content.code] = $item.id
    }
}

$okCount = 0
foreach ($f in $desiredFields) {
    if ($afterCodes.ContainsKey($f.code)) {
        $okCount++
        Write-Host "  [VALIDE] $($f.code) (id=$($afterCodes[$f.code]))" -ForegroundColor Green
    } else {
        Write-Host "  [ABSENT] $($f.code)" -ForegroundColor Red
    }
}

Write-Host "`nResultat : $okCount/5 champs GlycoLab actifs sur $($Ath.name) ($($Ath.id))." -ForegroundColor Cyan
if ($okCount -eq 5) {
    Write-Host "Pour les afficher sur le calendrier : Intervals.icu -> Calendar -> Options -> Wellness." -ForegroundColor DarkGray
}
