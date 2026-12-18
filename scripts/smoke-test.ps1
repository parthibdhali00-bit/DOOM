$ErrorActionPreference = "Stop"
$base = "http://localhost:5000"
$ml = "http://127.0.0.1:8001"

Write-Host "Checking Express + PostgreSQL health..."
Invoke-RestMethod "$base/api/health" | ConvertTo-Json -Depth 5

Write-Host "Checking model metadata..."
Invoke-RestMethod "$base/api/model-info" | ConvertTo-Json -Depth 5

Write-Host "Checking aggregate statistics..."
Invoke-RestMethod "$base/api/stats" | ConvertTo-Json -Depth 5

Write-Host "Checking pending review queue..."
Invoke-RestMethod "$base/api/review?limit=5" | ConvertTo-Json -Depth 5

Write-Host "Checking history endpoint..."
Invoke-RestMethod "$base/api/history?limit=5" | ConvertTo-Json -Depth 5

try {
    Write-Host "Checking optional FastAPI health..."
    Invoke-RestMethod "$ml/health" | ConvertTo-Json -Depth 5
    Invoke-RestMethod "$ml/model-info" | ConvertTo-Json -Depth 5
} catch {
    Write-Warning "Optional ML service is not running. The main Gemini verification workflow does not require it."
}

Write-Host "Smoke checks completed. Gemini/Fact Check APIs and file extraction need separate live test submissions."
