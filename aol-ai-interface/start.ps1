$ErrorActionPreference = "Stop"

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$pythonExe = Join-Path $projectRoot ".venv\Scripts\python.exe"
$modelApi = "http://127.0.0.1:8000"
$modelProcess = $null

if (-not (Test-Path -LiteralPath $pythonExe)) {
  throw "Python environment not found at $pythonExe. Create the venv and install requirements first."
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw "Node.js is required to run the interface."
}

try {
  $modelReady = $false
  try {
    $health = Invoke-RestMethod -Uri "$modelApi/health" -TimeoutSec 2
    $modelReady = $health.status -eq "ok" -and $health.model_loaded
  } catch {
    # Start the model API below when it is not already responding.
  }

  if (-not $modelReady) {
    $modelProcess = Start-Process `
      -FilePath $pythonExe `
      -ArgumentList @("-m", "uvicorn", "peatfire.api:app", "--app-dir", "src", "--host", "127.0.0.1", "--port", "8000") `
      -WorkingDirectory $projectRoot `
      -WindowStyle Hidden `
      -PassThru

    for ($attempt = 0; $attempt -lt 60; $attempt++) {
      if ($modelProcess.HasExited) {
        throw "Model API exited during startup. Check the Python environment and artifacts."
      }
      try {
        $health = Invoke-RestMethod -Uri "$modelApi/health" -TimeoutSec 2
        if ($health.status -eq "ok" -and $health.model_loaded) {
          $modelReady = $true
          break
        }
      } catch {
        Start-Sleep -Seconds 1
      }
    }
  }

  if (-not $modelReady) {
    throw "Model API did not become ready at $modelApi within 60 seconds."
  }

  Write-Host "Model API ready at $modelApi"
  Write-Host "Starting frontend and proxy at http://127.0.0.1:3000 (Ctrl+C to stop)"
  Push-Location $PSScriptRoot
  try {
    node server.js
  } finally {
    Pop-Location
  }
} finally {
  if ($null -ne $modelProcess -and -not $modelProcess.HasExited) {
    Stop-Process -Id $modelProcess.Id -Force
  }
}
