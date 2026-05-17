#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Cold Eye Screener — Linux / macOS setup and runner
# Equivalent to setup.ps1 for non-Windows users.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

PROJECT_ROOT="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
VENV_PATH="${PROJECT_ROOT}/.venv"
DATA_DIR="${PROJECT_ROOT}/data"
PYTHON="${PYTHON:-python3}"

# ─── Colours ────────────────────────────────────────────────────────────────
RED='\033[0;31m'
GREEN='\033[0;32m'
CYAN='\033[0;36m'
YELLOW='\033[1;33m'
NC='\033[0m'

banner() {
  echo ""
  echo -e "${RED}╔══════════════════════════════════════════════════════════════════╗${NC}"
  echo -e "${RED}║          冷眼五星级股票筛选器                                       ║${NC}"
  echo -e "${RED}║          Cold Eye Five-Star Stocks Screener                       ║${NC}"
  echo -e "${RED}║                                                                  ║${NC}"
  echo -e "${YELLOW}║          反向 + 成长 + 时间 = 财富                                  ║${NC}"
  echo -e "${YELLOW}║          Contrarian + Growth + Time = Wealth                     ║${NC}"
  echo -e "${RED}╚══════════════════════════════════════════════════════════════════╝${NC}"
  echo ""
}

step()    { echo -e "${CYAN}→ $1${NC}"; }
success() { echo -e "${GREEN}✓ $1${NC}"; }
err()     { echo -e "${RED}✗ $1${NC}" >&2; }

check_python() {
  if ! command -v "$PYTHON" >/dev/null 2>&1; then
    err "Python not found. Install Python 3.10+ first."
    exit 1
  fi
  local version
  version=$("$PYTHON" -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')")
  local major minor
  major=$(echo "$version" | cut -d. -f1)
  minor=$(echo "$version" | cut -d. -f2)
  if [ "$major" -lt 3 ] || { [ "$major" -eq 3 ] && [ "$minor" -lt 10 ]; }; then
    err "Python $version found — need 3.10+"
    exit 1
  fi
  success "Found Python $version"
}

cmd_setup() {
  banner
  step "Step 1/3 — Verifying Python installation"
  check_python

  step "Step 2/3 — Creating virtual environment"
  if [ -d "$VENV_PATH" ]; then
    echo "  .venv already exists — skipping"
  else
    "$PYTHON" -m venv "$VENV_PATH"
    success "Virtual environment created"
  fi

  step "Step 3/3 — Installing dependencies"
  "${VENV_PATH}/bin/pip" install --upgrade pip --quiet
  "${VENV_PATH}/bin/pip" install -e ".[dev]" --quiet
  success "Dependencies installed"

  echo ""
  success "Setup complete!"
  echo ""
  echo -e "${YELLOW}Next steps:${NC}"
  echo "  ./setup.sh run"
  echo "  ./setup.sh info 1295.KL"
  echo "  ./setup.sh test"
  echo ""
}

assert_venv() {
  if [ ! -f "${VENV_PATH}/bin/python" ]; then
    err ".venv not found — run './setup.sh setup' first"
    exit 1
  fi
}

cmd_run() {
  assert_venv
  banner
  step "Running screener (saving CSVs to ./data/)"
  mkdir -p "$DATA_DIR"
  "${VENV_PATH}/bin/python" -m coldeye.cli screen --output-dir "$DATA_DIR" "$@"
}

cmd_info() {
  assert_venv
  banner
  local ticker="${1:-1295.KL}"
  step "Fetching detailed scorecard for $ticker"
  shift || true
  "${VENV_PATH}/bin/python" -m coldeye.cli info "$ticker" "$@"
}

cmd_test() {
  assert_venv
  banner
  step "Running unit tests"
  "${VENV_PATH}/bin/python" -m pytest tests/ -v
}

cmd_clean() {
  banner
  step "Removing .venv and generated CSVs"
  rm -rf "$VENV_PATH"
  rm -f "${DATA_DIR}"/*.csv 2>/dev/null || true
  find "$PROJECT_ROOT" -type d \( -name '__pycache__' -o -name '*.egg-info' -o -name '.pytest_cache' -o -name '.ruff_cache' -o -name '.mypy_cache' \) -exec rm -rf {} + 2>/dev/null || true
  success "Cleanup complete"
}

cmd_docker() {
  banner
  step "Building Docker image (coldeye-screener:latest)"
  docker build -t coldeye-screener:latest .
  success "Image built"

  step "Running screener via Docker"
  mkdir -p "$DATA_DIR"
  docker run --rm \
    -v "${DATA_DIR}:/app/data" \
    coldeye-screener:latest \
    screen --output-dir /app/data "$@"
}

show_help() {
  banner
  cat <<EOF
${YELLOW}USAGE${NC}
  ./setup.sh <action> [options]

${YELLOW}ACTIONS${NC}
  setup     Create venv + install dependencies (run this first)
  run       Run the screener with default settings
  info      Show detail for one ticker, e.g. ./setup.sh info 1295.KL
  test      Run unit tests
  clean     Remove venv and generated CSVs
  docker    Build and run via Docker (no local Python needed)
  help      Show this message

${YELLOW}EXAMPLES${NC}
  ./setup.sh setup
  ./setup.sh run
  ./setup.sh run --min-stars 5
  ./setup.sh info 1295.KL
  ./setup.sh docker
EOF
  echo ""
}

ACTION="${1:-help}"
shift || true

case "$ACTION" in
  setup)  cmd_setup "$@" ;;
  run)    cmd_run "$@" ;;
  info)   cmd_info "$@" ;;
  test)   cmd_test "$@" ;;
  clean)  cmd_clean "$@" ;;
  docker) cmd_docker "$@" ;;
  help|*) show_help ;;
esac
