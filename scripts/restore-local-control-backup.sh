#!/usr/bin/env bash
set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run the local database restore through WSL as root." >&2
  exit 1
fi

ARCHIVE="${1:-}"
MANIFEST="${2:-${ARCHIVE}.manifest.json}"
ERP_USER="${ERP_PHASE_WSL_USER:-$(getent passwd 1000 | cut -d: -f1)}"
ERP_HOME="$(getent passwd "$ERP_USER" | cut -d: -f6)"
ENV_FILE="$ERP_HOME/.config/era-phase/backend.env"

if [[ -z "$ARCHIVE" || ! -r "$ARCHIVE" || ! -r "$MANIFEST" || ! -r "$ENV_FILE" ]]; then
  echo "Usage: restore-local-control-backup.sh <custom-format.dump> [manifest.json]" >&2
  exit 1
fi

set -a
source "$ENV_FILE"
set +a
case "$DATABASE_URL" in
  postgresql://era_phase_app:*@127.0.0.1:5432/era_phase_control) ;;
  *)
    echo "Restore target must be the configured local ERA PHASE control database." >&2
    exit 1
    ;;
esac
PGPASSWORD="${DATABASE_URL#postgresql://era_phase_app:}"
PGPASSWORD="${PGPASSWORD%%@*}"
export PGPASSWORD PGHOST=127.0.0.1 PGPORT=5432 PGUSER=era_phase_app PGDATABASE=era_phase_control

expected_hash="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["sha256"])' "$MANIFEST")"
actual_hash="$(sha256sum "$ARCHIVE" | cut -d' ' -f1)"
if [[ "$expected_hash" != "$actual_hash" ]]; then
  echo "Backup checksum does not match its manifest; restore stopped." >&2
  exit 1
fi

table_count="$(psql -Atqc 'SELECT count(*) FROM pg_tables WHERE schemaname = current_schema()')"
if [[ "$table_count" != "0" ]]; then
  echo "The target database is not empty; restore stopped without changing it." >&2
  exit 1
fi

pg_restore --exit-on-error --single-transaction --no-owner --no-acl --dbname=era_phase_control "$ARCHIVE"

python3 - "$MANIFEST" <<'PY'
import json
import os
import re
import subprocess
import sys

with open(sys.argv[1], encoding="utf-8") as manifest_file:
    manifest = json.load(manifest_file)

total_rows = 0
for table, expected in manifest["tableCounts"].items():
    if not re.fullmatch(r"[A-Za-z0-9_]+", table):
        raise SystemExit(f"Unexpected table name in backup manifest: {table}")
    query = f'SELECT count(*) FROM public."{table}"'
    actual = int(subprocess.check_output(
        ["psql", "-Atqc", query],
        env=os.environ,
        text=True,
    ).strip())
    if actual != expected:
        raise SystemExit(f"Row count mismatch for {table}: expected {expected}, found {actual}")
    total_rows += actual

print(f"Verified {len(manifest['tableCounts'])} tables and {total_rows} rows in the local control database.")
PY
