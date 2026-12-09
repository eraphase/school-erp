#!/usr/bin/env bash
set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run this setup through the Windows launcher or as WSL root." >&2
  exit 1
fi

ERP_USER="${ERP_PHASE_WSL_USER:-$(getent passwd 1000 | cut -d: -f1)}"
if [[ -z "$ERP_USER" || "$ERP_USER" == "root" ]]; then
  echo "Could not identify the normal Ubuntu WSL user." >&2
  exit 1
fi
ERP_HOME="$(getent passwd "$ERP_USER" | cut -d: -f6)"
ENV_DIR="$ERP_HOME/.config/era-phase"
ENV_FILE="$ENV_DIR/backend.env"

service postgresql start >/dev/null
command -v psql >/dev/null
command -v pg_dump >/dev/null
command -v pg_restore >/dev/null
command -v openssl >/dev/null

if [[ ! -f "$ENV_FILE" ]]; then
  if runuser -u postgres -- psql -Atqc "SELECT 1 FROM pg_database WHERE datname = 'era_phase_control'" | grep -q 1; then
    echo "era_phase_control already exists but its private config does not. Setup stopped to avoid changing unknown data." >&2
    exit 1
  fi

  install -d -m 700 -o "$ERP_USER" -g "$(id -gn "$ERP_USER")" "$ENV_DIR"
  APP_PASSWORD="$(openssl rand -hex 32)"
  SESSION_SECRET="$(openssl rand -hex 48)"
  ERA_SETUP_KEY="$(openssl rand -hex 32)"
  cat >"$ENV_FILE" <<EOF
NODE_ENV=development
HOST=127.0.0.1
PORT=5002
DATABASE_URL=postgresql://era_phase_app:${APP_PASSWORD}@127.0.0.1:5432/era_phase_control
PG_DUMP_PATH=/usr/bin/pg_dump
PG_RESTORE_PATH=/usr/bin/pg_restore
JWT_SECRET=${SESSION_SECRET}
SESSION_SECRET=${SESSION_SECRET}
ERA_ADMIN_SETUP_KEY=${ERA_SETUP_KEY}
CLIENT_ORIGIN=http://127.0.0.1:5183
ERA_SCHOOL_ORIGIN=http://127.0.0.1:5183
ERA_ADMIN_ORIGIN=http://127.0.0.1:5184
VITE_DEV_API_TARGET=http://127.0.0.1:5002
VITE_ERP_LOGIN_URL=http://127.0.0.1:5183/login
SOURCE_DATABASE_URL=
DATABASE_URL_UNPOOLED=
CLOUDINARY_URL=
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
GMAIL_SMTP_USER=
GMAIL_SMTP_APP_PASSWORD=
GEMINI_API_KEY=
GROQ_API_KEY=
HUGGINGFACE_API_TOKEN=
HF_TOKEN=
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
ERA_ADMIN_RAZORPAY_KEY_ID=
ERA_ADMIN_RAZORPAY_KEY_SECRET=
EOF
  chown "$ERP_USER:$(id -gn "$ERP_USER")" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
else
  chmod 600 "$ENV_FILE"
fi

sed -i \
  -e '/^PG_PROVISIONER_DATABASE_URL=/d' \
  -e '/^PG_TENANT_POOL_MAX=/d' \
  -e '/^TENANT_DATABASE_ENCRYPTION_KEY=/d' \
  "$ENV_FILE"
DATABASE_URL="$(sed -n 's/^DATABASE_URL=//p' "$ENV_FILE" | tail -n 1)"
APP_PASSWORD="$(printf '%s' "$DATABASE_URL" | sed -n 's#^postgresql://era_phase_app:\([0-9a-f]\{64\}\)@.*#\1#p')"
if [[ -z "$APP_PASSWORD" ]]; then
  echo "The private environment file is missing valid local database credentials." >&2
  exit 1
fi

if ! runuser -u postgres -- psql -Atqc "SELECT 1 FROM pg_roles WHERE rolname = 'era_phase_app'" | grep -q 1; then
  runuser -u postgres -- psql -v ON_ERROR_STOP=1 -v app_password="$APP_PASSWORD" >/dev/null <<'SQL'
CREATE ROLE era_phase_app LOGIN PASSWORD :'app_password';
SQL
else
  runuser -u postgres -- psql -v ON_ERROR_STOP=1 -v app_password="$APP_PASSWORD" >/dev/null <<'SQL'
ALTER ROLE era_phase_app LOGIN PASSWORD :'app_password';
SQL
fi

if ! runuser -u postgres -- psql -Atqc "SELECT 1 FROM pg_database WHERE datname = 'era_phase_control'" | grep -q 1; then
  runuser -u postgres -- createdb --owner=era_phase_app era_phase_control
fi
runuser -u postgres -- psql -v ON_ERROR_STOP=1 -d postgres \
  -c 'REVOKE ALL ON DATABASE era_phase_control FROM PUBLIC' \
  -c 'GRANT CONNECT ON DATABASE era_phase_control TO era_phase_app' >/dev/null

if runuser -u postgres -- psql -Atqc "SELECT 1 FROM pg_roles WHERE rolname = 'era_phase_provisioner'" | grep -q 1; then
  TENANT_DATABASE_COUNT="$(runuser -u postgres -- psql -Atqc "SELECT count(*) FROM pg_database WHERE datname LIKE 'era_school_%'")"
  if [[ "$TENANT_DATABASE_COUNT" == "0" ]]; then
    runuser -u postgres -- psql -v ON_ERROR_STOP=1 -d postgres \
      -c 'REVOKE CONNECT ON DATABASE era_phase_control FROM era_phase_provisioner' \
      -c 'DROP ROLE era_phase_provisioner' >/dev/null
  else
    runuser -u postgres -- psql -v ON_ERROR_STOP=1 -d postgres \
      -c 'ALTER ROLE era_phase_provisioner NOLOGIN' >/dev/null
    echo "Old school databases remain; the unused provisioner role was disabled but not removed." >&2
  fi
fi

if ! pg_isready -h 127.0.0.1 -p 5432 >/dev/null; then
  echo "PostgreSQL did not become ready on localhost:5432." >&2
  exit 1
fi

echo "Ubuntu PostgreSQL and the private ERA PHASE environment are ready."
