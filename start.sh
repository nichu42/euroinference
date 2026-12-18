#!/usr/bin/env bash
# EuroInference local runner for Linux/macOS — mirror of start.ps1.
set -u
cd "$(dirname "$0")" || exit 1

SKIP_UPDATE=0
OPEN_BROWSER=1
PORT="${PORT:-8080}"

usage() {
  echo "Usage: ./start.sh [--skip-update] [--port N] [--no-browser]"
  echo "  --skip-update   serve the checked-in cache, no network refresh"
  echo "  --port N        port to serve on (default: \$PORT or 8080)"
  echo "  --no-browser    do not try to open a browser"
}

while [ $# -gt 0 ]; do
  case "$1" in
    --skip-update|-SkipUpdate) SKIP_UPDATE=1 ;;
    --no-browser) OPEN_BROWSER=0 ;;
    --port|-Port)
      shift
      [ $# -gt 0 ] || { echo "error: --port needs a value" >&2; exit 2; }
      PORT="$1"
      ;;
    -h|--help) usage; exit 0 ;;
    *) echo "error: unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

case "$PORT" in
  ''|*[!0-9]*) echo "error: port must be a number, got: $PORT" >&2; exit 2 ;;
esac

echo "========================================"
echo "       EuroInference Local Runner       "
echo "========================================"

# 1. Verify Node.js is installed
if ! command -v node >/dev/null 2>&1; then
  echo "error: Node.js was not found in your PATH. Please install Node.js (v18+) to run this project." >&2
  exit 1
fi
echo "Using Node.js: $(node -v)"

# 2. Update model data cache unless skipped
if [ "$SKIP_UPDATE" -eq 0 ]; then
  echo
  echo "[1/4] Fetching live exchange rates & provider data..."
  if node scripts/update_data.js; then
    echo "Data update completed successfully."
  else
    echo "warning: Data update encountered issues, but continuing with existing data.js..." >&2
  fi
else
  echo
  echo "[1/4] Skipping data update (--skip-update specified)."
fi

# 2b. Build md -> html docs
echo
echo "[2/4] Building docs (credits/methodology/privacy)..."
node scripts/build_credits.js || exit 1
node scripts/build_methodology.js || exit 1
node scripts/build_privacy.js || exit 1
echo "Docs built."

# 3. Prepare server & URL
URL="http://localhost:${PORT}/"
if [ "$OPEN_BROWSER" -eq 1 ]; then
  echo
  echo "[3/4] Opening default browser at $URL..."
  OPENER="${BROWSER:-}"
  if [ -z "$OPENER" ]; then
    if command -v xdg-open >/dev/null 2>&1; then
      OPENER="xdg-open"
    elif command -v open >/dev/null 2>&1; then
      OPENER="open"
    fi
  fi
  if [ -n "$OPENER" ] && { [ -n "${DISPLAY:-}" ] || [ -n "${WAYLAND_DISPLAY:-}" ] || [ "$(uname)" = "Darwin" ]; }; then
    "$OPENER" "$URL" >/dev/null 2>&1 || echo "warning: could not open a browser; visit $URL manually" >&2
  else
    echo "No browser opener available (headless?); visit $URL manually."
  fi
else
  echo
  echo "[3/4] Browser opening skipped (--no-browser)."
fi

# 4. Serve
echo
echo "[4/4] Starting local HTTP server on port ${PORT}..."
echo "Press Ctrl+C to stop the server."
echo
PORT="$PORT" exec node scripts/serve.js
