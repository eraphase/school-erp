#!/usr/bin/env bash
set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run this launcher through start-local-erp.bat." >&2
  exit 1
fi

SOURCE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ERP_USER="${ERP_PHASE_WSL_USER:-$(getent passwd 1000 | cut -d: -f1)}"
if [[ -z "$ERP_USER" || "$ERP_USER" == "root" ]]; then
  echo "Could not identify the normal Ubuntu WSL user." >&2
  exit 1
fi
ERP_HOME="$(getent passwd "$ERP_USER" | cut -d: -f6)"
ENV_FILE="$ERP_HOME/.config/era-phase/backend.env"
RUNTIME_DIR="$ERP_HOME/.local/share/era-phase/runtime"
RUNTIME_MARKER="$RUNTIME_DIR/.era-phase-managed-runtime"

if [[ ! -f "$ENV_FILE" ]]; then
  ERP_PHASE_WSL_USER="$ERP_USER" bash "$SOURCE_DIR/scripts/setup-local-ubuntu.sh"
fi

service postgresql start >/dev/null
for attempt in $(seq 1 30); do
  if pg_isready -h 127.0.0.1 -p 5432 >/dev/null; then
    break
  fi
  sleep 1
done
if ! pg_isready -h 127.0.0.1 -p 5432 >/dev/null; then
  echo "PostgreSQL did not become ready on localhost:5432." >&2
  exit 1
fi

if [[ -e "$RUNTIME_DIR" ]]; then
  if [[ ! -f "$RUNTIME_MARKER" ]] || [[ "$(cat "$RUNTIME_MARKER")" != "ERA_PHASE_WSL_RUNTIME_V1" ]]; then
    echo "The WSL runtime directory exists but is not managed by this launcher; refusing to overwrite it." >&2
    exit 1
  fi
else
  install -d -m 700 -o "$ERP_USER" -g "$(id -gn "$ERP_USER")" "$RUNTIME_DIR"
  printf '%s\n' "ERA_PHASE_WSL_RUNTIME_V1" >"$RUNTIME_MARKER"
  chown "$ERP_USER:$(id -gn "$ERP_USER")" "$RUNTIME_MARKER"
fi

rsync -a --delete --chown="$ERP_USER:$(id -gn "$ERP_USER")" \
  --exclude='.git/' \
  --exclude='.vscode/' \
  --exclude='.agents/' \
  --exclude='.claude/' \
  --exclude='.env*' \
  --exclude='node_modules/' \
  --exclude='frontend-mobile/' \
  --exclude='desktop/' \
  --exclude='.expo/' \
  --exclude='dist/' \
  --exclude='dist-ssr/' \
  --exclude='coverage/' \
  --exclude='release/' \
  --exclude='.era-phase-managed-runtime' \
  "$SOURCE_DIR/" "$RUNTIME_DIR/"

for port in 5002 5183 5184; do
  if ss -H -ltn "sport = :$port" | grep -q .; then
    echo "Local ERP port $port is already in use; close that service or change the configured port." >&2
    exit 1
  fi
done

if ! runuser -u "$ERP_USER" -- test -x "$RUNTIME_DIR/node_modules/.bin/concurrently" ||
   ! runuser -u "$ERP_USER" -- test -x "$RUNTIME_DIR/era-admin/node_modules/.bin/vite"; then
  echo "Installing the Linux dependencies for this WSL checkout..."
  runuser -u "$ERP_USER" -- env RUNTIME_DIR="$RUNTIME_DIR" bash -lc \
    'cd "$RUNTIME_DIR" && npm install --no-package-lock --no-audit --no-fund && npm --prefix era-admin install --no-package-lock --no-audit --no-fund'
fi

runuser -u "$ERP_USER" -- env RUNTIME_DIR="$RUNTIME_DIR" ENV_FILE="$ENV_FILE" bash -lc \
  'set -a; source "$ENV_FILE"; set +a; export ERP_PHASE_ENV_FILE="$ENV_FILE"; DB_PASSWORD="${DATABASE_URL#postgresql://era_phase_app:}"; DB_PASSWORD="${DB_PASSWORD%%@*}"; export PGPASSWORD="$DB_PASSWORD" PGHOST=127.0.0.1 PGPORT=5432 PGUSER=era_phase_app PGDATABASE=era_phase_control; table_count=$(psql -Atqc "SELECT count(*) FROM pg_tables WHERE schemaname = current_schema()"); if [[ "$table_count" == "0" ]]; then npm --prefix "$RUNTIME_DIR/backend" run db:initialize-postgres; fi'

echo "Starting the local ERP. School portal: http://127.0.0.1:5183 | Era-Admin: http://127.0.0.1:5184"
exec runuser -u "$ERP_USER" -- env RUNTIME_DIR="$RUNTIME_DIR" ENV_FILE="$ENV_FILE" bash -lc \
  'set -a; source "$ENV_FILE"; set +a; export ERP_PHASE_ENV_FILE="$ENV_FILE"; cd "$RUNTIME_DIR"; exec npm run dev:local'
