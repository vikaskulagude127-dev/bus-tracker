# CampusRide - connect the live Vercel deployment to Firebase Firestore.
# Usage (from this folder):  .\setup-firebase.ps1 -KeyFile "C:\path\to\service-account.json"
# The key is read locally and sent only to Vercel (encrypted env var) and Firestore. Never commit it.
param([Parameter(Mandatory = $true)][string]$KeyFile)
$ErrorActionPreference = 'Continue'  # npx prints harmless warnings on stderr
Set-Location $PSScriptRoot
# Pipe to native tools as UTF-8 without BOM (Windows PowerShell 5.1 adds a BOM otherwise)
$OutputEncoding = New-Object System.Text.UTF8Encoding $false

if (-not (Test-Path $KeyFile)) { throw "Key file not found: $KeyFile" }
$keyJson = Get-Content $KeyFile -Raw | ConvertFrom-Json | ConvertTo-Json -Compress -Depth 10
Write-Host "Using Firebase project: $((Get-Content $KeyFile -Raw | ConvertFrom-Json).project_id)"

Write-Host "`n[1/3] Seeding demo fleet, routes and users into Firestore..."
$env:FIREBASE_SERVICE_ACCOUNT_JSON = $keyJson
$env:DATA_STORE_MODE = 'firebase'
$env:LOCAL_DB_PATH = Join-Path $env:TEMP 'campusride-seed-scratch.json'
node backend/src/scripts/seed.js
if ($LASTEXITCODE -ne 0) { throw "Seeding failed (is Cloud Firestore enabled in the Firebase console?)" }

Write-Host "`n[2/3] Saving Firebase settings to Vercel (production)..."
npx --yes vercel@48 env rm FIREBASE_SERVICE_ACCOUNT_JSON production --yes *> $null
npx --yes vercel@48 env rm DATA_STORE_MODE production --yes *> $null
$keyJson | npx --yes vercel@48 env add FIREBASE_SERVICE_ACCOUNT_JSON production
'firebase' | npx --yes vercel@48 env add DATA_STORE_MODE production

Write-Host "`n[3/3] Redeploying..."
npx --yes vercel@48 deploy --prod --yes
if ($LASTEXITCODE -ne 0) { throw "Deploy failed" }

Remove-Item Env:FIREBASE_SERVICE_ACCOUNT_JSON
Write-Host "`nDone. Check: https://campusride-bus-tracker.vercel.app/api/health  -> storeMode should be 'firebase'"
