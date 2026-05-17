<#
.SYNOPSIS
    Cold Eye Screener — Windows PowerShell setup and runner.

.DESCRIPTION
    One-shot script to:
      1. Verify Python 3.10+ is installed
      2. Create a virtual environment
      3. Install dependencies
      4. Run the screener (or any sub-command)

.PARAMETER Action
    setup    Create venv + install dependencies (run this once)
    run      Run the screener with default settings
    info     Show detailed info for a single ticker (use -Ticker)
    test     Run unit tests
    clean    Remove venv and generated CSVs
    docker   Build and run via Docker (no Python required)

.PARAMETER Ticker
    Stock ticker for the `info` action (e.g. 1295.KL)

.EXAMPLE
    .\setup.ps1 setup
    .\setup.ps1 run
    .\setup.ps1 info -Ticker 1295.KL
    .\setup.ps1 docker

.NOTES
    Author : Cold Eye Screener Contributors
    Cold Eye Equation: 反向 + 成长 + 时间 = 财富
                       (Contrarian + Growth + Time = Wealth)
#>

[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [ValidateSet("setup", "run", "info", "test", "clean", "docker", "help")]
    [string]$Action = "help",

    [Parameter()]
    [string]$Ticker = "1295.KL",

    [Parameter()]
    [string[]]$ExtraArgs
)

# ─── Strict mode and pretty output ──────────────────────────────────────────
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$ProjectRoot = $PSScriptRoot
$VenvPath    = Join-Path $ProjectRoot ".venv"
$DataDir     = Join-Path $ProjectRoot "data"

# Detect Python executable inside the venv (works for Windows & WSL)
if ($IsWindows -or $env:OS -eq "Windows_NT") {
    $VenvPython = Join-Path $VenvPath "Scripts\python.exe"
    $VenvPip    = Join-Path $VenvPath "Scripts\pip.exe"
    $Activate   = Join-Path $VenvPath "Scripts\Activate.ps1"
} else {
    $VenvPython = Join-Path $VenvPath "bin/python"
    $VenvPip    = Join-Path $VenvPath "bin/pip"
    $Activate   = Join-Path $VenvPath "bin/Activate.ps1"
}

# ─── Pretty banner ──────────────────────────────────────────────────────────
function Write-Banner {
    Write-Host ""
    Write-Host "╔══════════════════════════════════════════════════════════════════╗" -ForegroundColor Red
    Write-Host "║          冷眼五星级股票筛选器                                       ║" -ForegroundColor Red
    Write-Host "║          Cold Eye Five-Star Stocks Screener                       ║" -ForegroundColor Red
    Write-Host "║                                                                  ║" -ForegroundColor Red
    Write-Host "║          反向 + 成长 + 时间 = 财富                                  ║" -ForegroundColor DarkYellow
    Write-Host "║          Contrarian + Growth + Time = Wealth                     ║" -ForegroundColor DarkYellow
    Write-Host "╚══════════════════════════════════════════════════════════════════╝" -ForegroundColor Red
    Write-Host ""
}

function Write-Step($msg) {
    Write-Host "→ $msg" -ForegroundColor Cyan
}

function Write-Success($msg) {
    Write-Host "✓ $msg" -ForegroundColor Green
}

function Write-Err($msg) {
    Write-Host "✗ $msg" -ForegroundColor Red
}

# ─── Helpers ────────────────────────────────────────────────────────────────
function Test-PythonInstalled {
    try {
        $version = & python --version 2>&1
        if ($version -match "Python (\d+)\.(\d+)") {
            $major = [int]$matches[1]
            $minor = [int]$matches[2]
            if ($major -ge 3 -and $minor -ge 10) {
                Write-Success "Found $version"
                return $true
            } else {
                Write-Err "Python $major.$minor detected — need 3.10+"
                return $false
            }
        }
    } catch {
        Write-Err "Python not found on PATH"
        return $false
    }
    return $false
}

function Invoke-Setup {
    Write-Banner
    Write-Step "Step 1/3 — Verifying Python installation"
    if (-not (Test-PythonInstalled)) {
        Write-Host ""
        Write-Host "Install Python 3.10+ from https://www.python.org/downloads/" -ForegroundColor Yellow
        Write-Host "Make sure to tick 'Add Python to PATH' during install." -ForegroundColor Yellow
        exit 1
    }

    Write-Step "Step 2/3 — Creating virtual environment in .venv"
    if (Test-Path $VenvPath) {
        Write-Host "  .venv already exists — skipping creation" -ForegroundColor DarkGray
    } else {
        & python -m venv $VenvPath
        Write-Success "Virtual environment created"
    }

    Write-Step "Step 3/3 — Installing dependencies"
    & $VenvPython -m pip install --upgrade pip --quiet
    & $VenvPython -m pip install -e ".[dev]" --quiet
    Write-Success "Dependencies installed"

    Write-Host ""
    Write-Success "Setup complete!"
    Write-Host ""
    Write-Host "Next steps:" -ForegroundColor Yellow
    Write-Host "  .\setup.ps1 run                      # screen the default universe" -ForegroundColor White
    Write-Host "  .\setup.ps1 info -Ticker 1295.KL     # detail view of Public Bank" -ForegroundColor White
    Write-Host "  .\setup.ps1 test                     # run unit tests" -ForegroundColor White
    Write-Host ""
}

function Assert-VenvReady {
    if (-not (Test-Path $VenvPython)) {
        Write-Err ".venv not found — run '.\setup.ps1 setup' first"
        exit 1
    }
}

function Invoke-Run {
    Assert-VenvReady
    Write-Banner
    Write-Step "Running screener (saving CSVs to .\data\)"
    if (-not (Test-Path $DataDir)) {
        New-Item -ItemType Directory -Path $DataDir | Out-Null
    }
    & $VenvPython -m coldeye.cli screen --output-dir $DataDir @ExtraArgs
}

function Invoke-Info {
    Assert-VenvReady
    Write-Banner
    Write-Step "Fetching detailed scorecard for $Ticker"
    & $VenvPython -m coldeye.cli info $Ticker @ExtraArgs
}

function Invoke-Test {
    Assert-VenvReady
    Write-Banner
    Write-Step "Running unit tests"
    & $VenvPython -m pytest tests/ -v
}

function Invoke-Clean {
    Write-Banner
    Write-Step "Removing .venv and generated CSVs"
    if (Test-Path $VenvPath) {
        Remove-Item -Recurse -Force $VenvPath
        Write-Success "Removed .venv"
    }
    if (Test-Path $DataDir) {
        Get-ChildItem -Path $DataDir -Filter "*.csv" -ErrorAction SilentlyContinue |
            Remove-Item -Force
        Write-Success "Cleared CSVs from data/"
    }
    Get-ChildItem -Path $ProjectRoot -Include __pycache__,*.egg-info,.pytest_cache,.ruff_cache,.mypy_cache -Recurse -Force -ErrorAction SilentlyContinue |
        Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
    Write-Success "Cleanup complete"
}

function Invoke-Docker {
    Write-Banner
    Write-Step "Building Docker image (coldeye-screener:latest)"
    docker build -t coldeye-screener:latest .

    if ($LASTEXITCODE -ne 0) {
        Write-Err "Docker build failed"
        exit 1
    }
    Write-Success "Image built"

    Write-Step "Running screener via Docker"
    if (-not (Test-Path $DataDir)) {
        New-Item -ItemType Directory -Path $DataDir | Out-Null
    }

    # Mount data dir so CSVs land on the host
    docker run --rm `
        -v "${DataDir}:/app/data" `
        coldeye-screener:latest `
        screen --output-dir /app/data @ExtraArgs
}

function Show-Help {
    Write-Banner
    Write-Host "USAGE" -ForegroundColor Yellow
    Write-Host "  .\setup.ps1 <action> [options]" -ForegroundColor White
    Write-Host ""
    Write-Host "ACTIONS" -ForegroundColor Yellow
    Write-Host "  setup     Create venv + install dependencies (run this first)" -ForegroundColor White
    Write-Host "  run       Run the screener with default settings" -ForegroundColor White
    Write-Host "  info      Show detail for a single ticker (-Ticker 1295.KL)" -ForegroundColor White
    Write-Host "  test      Run unit tests" -ForegroundColor White
    Write-Host "  clean     Remove venv and generated CSVs" -ForegroundColor White
    Write-Host "  docker    Build and run via Docker (no local Python needed)" -ForegroundColor White
    Write-Host "  help      Show this message" -ForegroundColor White
    Write-Host ""
    Write-Host "EXAMPLES" -ForegroundColor Yellow
    Write-Host "  .\setup.ps1 setup" -ForegroundColor DarkGray
    Write-Host "  .\setup.ps1 run" -ForegroundColor DarkGray
    Write-Host "  .\setup.ps1 run -ExtraArgs '--min-stars','5'" -ForegroundColor DarkGray
    Write-Host "  .\setup.ps1 info -Ticker 1295.KL" -ForegroundColor DarkGray
    Write-Host "  .\setup.ps1 docker" -ForegroundColor DarkGray
    Write-Host ""
}

# ─── Dispatch ───────────────────────────────────────────────────────────────
switch ($Action) {
    "setup"  { Invoke-Setup }
    "run"    { Invoke-Run }
    "info"   { Invoke-Info }
    "test"   { Invoke-Test }
    "clean"  { Invoke-Clean }
    "docker" { Invoke-Docker }
    "help"   { Show-Help }
    default  { Show-Help }
}
