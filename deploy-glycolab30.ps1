#Requires -Version 5.1
$ErrorActionPreference = "Stop"

function Invoke-IntervalsApi {
    param(
        [Parameter(Mandatory)][ValidateSet('GET','POST','PUT','DELETE')][string]$Method,
        [Parameter(Mandatory)][string]$Endpoint,
        [Parameter(Mandatory)][string]$ApiKey,
        [object]$Body = $null,
        [int]$MaxRetries = 3
    )
    $uri = "https://intervals.icu/api/v1/$($Endpoint.TrimStart('/'))"
    $auth = "Basic $([Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("API_KEY:$ApiKey")))"
    $headers = @{
        'Authorization' = $auth
        'Accept'        = 'application/json'
        'User-Agent'    = 'GlycoLab30PowerShellClient/1.1'
    }
    $params = @{ Method = $Method; Uri = $uri; Headers = $headers }
    if ($null -ne $Body) {
        $json = $Body | ConvertTo-Json -Depth 10 -Compress
        $params['Body'] = [Text.Encoding]::UTF8.GetBytes($json)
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

Write-Host "`n=== GLYCOLAB 30 — CREATION DES 5 CHAMPS WELLNESS INTERVALS.ICU ===" -ForegroundColor Cyan

$AthleteId = Read-Host "Athlete ID Intervals.icu (Entree pour '0' ou ex: i763697)"
if ([string]::IsNullOrWhiteSpace($AthleteId)) { $AthleteId = "0" }
$AthleteId = $AthleteId.Trim()

$ApiKey = $env:INTERVALS_API_KEY
if ([string]::IsNullOrWhiteSpace($ApiKey)) {
    $ApiKey = (Read-Host "Cle API Intervals.icu (Settings -> Developer Settings)").Trim()
} else {
    Write-Host "[INFO] Cle API lue depuis `$env:INTERVALS_API_KEY." -ForegroundColor DarkGray
}
if ([string]::IsNullOrWhiteSpace($ApiKey)) { throw "Cle API vide." }

Write-Host "`n1. Lecture des custom-items existants sur athlete/$AthleteId..." -ForegroundColor Cyan
$existing = Invoke-IntervalsApi -Method 'GET' -Endpoint "athlete/$AthleteId/custom-item" -ApiKey $ApiKey

$existingCodes = @{}
foreach ($item in $existing) {
    if ($item.type -eq 'INPUT_FIELD' -and $item.content -and $item.content.code) {
        $existingCodes[$item.content.code] = $item.id
    }
}

$desiredFields = @(
    @{ code = 'CGMNuit';        name = 'CGM Nuit (GNB 02-05h)';  description = 'Glycemie Nocturne Basale filtree 02h-05h (mg/dL)'; aggregate = 'AVERAGE'; units = 'mg/dL'; min = 40; max = 220;  icon = 'mdi-weather-night';    color = '#141413' },
    @{ code = 'CGMCV';          name = 'CGM Variabilite CV%';    description = 'Coefficient de variation glycemique 24h (%)';      aggregate = 'AVERAGE'; units = '%';     min = 0;  max = 60;   icon = 'mdi-chart-bell-curve'; color = '#1D54B8' },
    @{ code = 'ScoreGI';        name = 'Score Digestion GI';     description = 'Inconfort digestif maximal du jour (0 a 5)';       aggregate = 'MAX';     units = '/5';    min = 0;  max = 5;    icon = 'mdi-stomach';          color = '#E04624' },
    @{ code = 'GlucidesVeloGH'; name = 'Glucides Velo (g/h)';    description = 'Debit glucidique moyen sur le velo (g/h)';         aggregate = 'AVERAGE'; units = 'g/h';   min = 0;  max = 160;  icon = 'mdi-bike';             color = '#1B7A4E' },
    @{ code = 'GlucidesJour';   name = 'Glucides Total Jour';    description = 'Total glucides consommes sur + hors velo (g)';     aggregate = 'SUM';     units = 'g';     min = 0;  max = 1500; icon = 'mdi-food-apple';       color = '#C9820B' }
)

foreach ($f in $desiredFields) {
    if ($existingCodes.ContainsKey($f.code)) {
        Write-Host "[OK] $($f.code) deja present (id=$($existingCodes[$f.code]))." -ForegroundColor DarkGray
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
        $created = Invoke-IntervalsApi -Method 'POST' -Endpoint "athlete/$AthleteId/custom-item" -ApiKey $ApiKey -Body $payload
        Write-Host "[CREE] $($f.code) -> id=$($created.id) ($($f.name) [$($f.units)])" -ForegroundColor Green
    } catch {
        $detail = if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $_.ErrorDetails.Message } else { $_.Exception.Message }
        Write-Host "[ERREUR] $($f.code) : $detail" -ForegroundColor Red
    }
}

Write-Host "`nTermine ! Pour les afficher sur le calendrier : Intervals.icu -> Calendar -> Options -> Wellness." -ForegroundColor Cyan
