#!/usr/bin/env bash
# Start CubePilot (backend + frontend) with one command. Ctrl+C stops both.
# Optional: CUBEPILOT_API_PORT (default 8000), CUBEPILOT_WEB_PORT (default 5173), CUBEPILOT_NO_BROWSER=1
set -euo pipefail
cd "$(dirname "$0")"
API_PORT="${CUBEPILOT_API_PORT:-8000}"
WEB_PORT="${CUBEPILOT_WEB_PORT:-5173}"
export CUBEPILOT_API_PORT="$API_PORT" CUBEPILOT_WEB_PORT="$WEB_PORT"

need() { command -v "$1" >/dev/null || { echo "✗ '$1' not found. $2"; exit 1; }; }
need python3 "Install Python 3.12+ (Fedora: sudo dnf install python3)."
need npm "Install Node.js 20.19+ (e.g. via nvm or: sudo dnf install nodejs)."
python3 -c 'import sys; sys.exit(sys.version_info < (3, 12))' || { echo "✗ Python 3.12+ required (found $(python3 -V))."; exit 1; }

# Dependencies: install on first run, and again only when the lists change.
REQ_HASH=$(sha256sum backend/requirements.txt | cut -d' ' -f1)
if [ ! -x backend/.venv/bin/python ] || [ "$(cat backend/.venv/.cubepilot-deps 2>/dev/null)" != "$REQ_HASH" ]; then
  echo "• Installing Python packages (first run can take a minute)…"
  [ -x backend/.venv/bin/python ] || python3 -m venv backend/.venv
  backend/.venv/bin/python -m pip install -q -r backend/requirements.txt
  echo "$REQ_HASH" > backend/.venv/.cubepilot-deps
fi
LOCK_HASH=$(sha256sum frontend/package-lock.json | cut -d' ' -f1)
if [ "$(cat frontend/node_modules/.cubepilot-deps 2>/dev/null)" != "$LOCK_HASH" ]; then
  echo "• Installing frontend packages…"
  (cd frontend && npm ci --no-audit --no-fund --loglevel=error)
  echo "$LOCK_HASH" > frontend/node_modules/.cubepilot-deps
fi

for port in "$API_PORT" "$WEB_PORT"; do
  if ss -ltnH "sport = :$port" | grep -q .; then
    echo "✗ Port $port is already in use (is CubePilot already running?)."
    echo "  See what uses it: ss -ltnp 'sport = :$port'   or pick other ports: CUBEPILOT_API_PORT=8001 CUBEPILOT_WEB_PORT=5174 ./start.sh"
    exit 1
  fi
done

# Stop both servers on Ctrl+C, on error, or when either one exits.
trap 'trap - EXIT INT TERM; kill $(jobs -p) 2>/dev/null; wait 2>/dev/null; echo; echo "CubePilot stopped."' EXIT INT TERM
(cd backend && exec .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port "$API_PORT" --log-level warning) &
(cd frontend && exec node_modules/.bin/vite --port "$WEB_PORT" --strictPort --logLevel warn) &  # no npx: it can orphan vite on kill

URL="http://localhost:$WEB_PORT"
for _ in $(seq 1 60); do
  # Backend first (directly, so Vite never logs a proxy error), then the web server.
  if curl -sf "http://127.0.0.1:$API_PORT/api/health" >/dev/null && curl -sf "$URL" >/dev/null; then
    echo "✓ CubePilot is running: $URL   (Ctrl+C to stop)"
    # Detached, so it is not one of the server jobs that `wait -n` watches.
    if [ -z "${CUBEPILOT_NO_BROWSER:-}" ] && command -v xdg-open >/dev/null; then (setsid xdg-open "$URL" >/dev/null 2>&1 &); fi
    wait -n  # returns as soon as either server stops
    echo "✗ A server stopped unexpectedly (see messages above)."
    exit 1
  fi
  sleep 0.5
done
echo "✗ CubePilot did not start within 30 s (see messages above)."
exit 1
