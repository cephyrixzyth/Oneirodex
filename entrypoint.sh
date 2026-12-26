#!/bin/bash
set -e

echo "🚀 Oneirodex container starting up..."

if [[ ! -f /app/oneirodex/static/dist/member-app/member-app.js ]]; then
    echo "⚠️  Warning: member-app.js not found — React member app may not load. Rebuild the Docker image to include the member-app build stage."
fi
if [[ ! -f /app/oneirodex/static/dist/member-app/member-app.css ]]; then
    echo "⚠️  Warning: member-app.css not found — member SPA chrome will render unstyled. Rebuild the Docker image."
fi
if [[ ! -f /app/oneirodex/static/dist/admin-app/admin-app.js ]]; then
    echo "⚠️  Warning: admin-app.js not found — React admin SPA may not load. Rebuild the Docker image."
fi
if [[ ! -f /app/oneirodex/static/dist/admin-app/admin-app.css ]]; then
    echo "⚠️  Warning: admin-app.css not found — admin SPA chrome will render unstyled. Rebuild the Docker image."
fi
if [[ ! -f /app/oneirodex/static/dist/admin-pilot/index.html ]]; then
    echo "❌ FastAPI admin page routes require the packaged admin-pilot/index.html bundle. Rebuild the Docker image."
    exit 1
fi
if [[ ! -f /app/oneirodex/static/library/themes/default/css/od-tokens.css ]]; then
    echo "⚠️  Warning: themes/default/css/od-tokens.css missing — run init or Admin → Reset Default Themes after boot."
fi

# Single-container mode: no DATABASE_URL given, so run PostgreSQL inside this
# container (docker/embedded-db.sh). The Compose stack sets DATABASE_URL and is
# unaffected.
EMBEDDED=false
# shellcheck source=docker/embedded-db.sh
source /app/docker/embedded-db.sh
# shellcheck source=docker/tls.sh
source /app/docker/tls.sh
if embedded_db_wanted; then
    EMBEDDED=true
    echo "📦 Single-container mode: using the embedded PostgreSQL (data in ${CONFIG_DIR})."
    # Order matters: start_embedded_db creates ${CONFIG_DIR}/secrets and resolves
    # the database user, which embedded_db_defaults needs to store SECRET_KEY.
    start_embedded_db || exit 1
    embedded_db_defaults
fi

# Is the database credential actually in use the known legacy default?
# $1 is POSTGRES_PASSWORD exactly as the operator supplied it (may be empty).
# An external database reached only through DATABASE_URL carries its own
# password, so this script's `postgres` fallback is not what connects and must
# not be mistaken for the operator's choice. A URL that is empty, points at
# loopback (it is rewritten to the Compose `db` service below) or has no
# password still falls back to `postgres`.
legacy_postgres_password_in_use() {
    local supplied="$1"
    if [[ -n "${supplied}" ]]; then
        [[ "${supplied}" == "postgres" ]]
        return
    fi
    if [[ -z "${DATABASE_URL}" \
        || "${DATABASE_URL}" == *"@localhost"* \
        || "${DATABASE_URL}" == *"@127.0.0.1"* \
        || "${DATABASE_URL}" == *"@::1"* ]]; then
        return 0
    fi
    if [[ ! "${DATABASE_URL}" =~ ://[^:/@]*:[^@]+@ ]]; then
        return 0
    fi
    [[ "${DATABASE_URL}" =~ ://[^:/@]*:postgres@ ]]
}

# Inside Docker Compose, Postgres is the sibling service named "db".
# Never wait on localhost/127.0.0.1 (common leftover from non-Docker .env files).
if [[ "${EMBEDDED}" == "false" && -f /.dockerenv ]]; then
    export DATABASE_HOST="${DATABASE_HOST:-db}"
    export DATABASE_PORT="${DATABASE_PORT:-5432}"
    export POSTGRES_USER="${POSTGRES_USER:-postgres}"
    SUPPLIED_POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-}"
    export POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-postgres}"
    export POSTGRES_DB="${POSTGRES_DB:-oneirodex}"

    # The env templates ship a placeholder, not a password. It is public (it is
    # in this repo), so starting a database with it is refused outright. The old
    # default `postgres` is allowed only when explicitly opted in for a legacy
    # stack; the database container separately verifies that its volume exists.
    if [[ "${POSTGRES_PASSWORD}" == CHANGE_ME* || "${DATABASE_URL}" == *":CHANGE_ME"* ]]; then
        echo "❌ POSTGRES_PASSWORD is still the template placeholder. Set a strong password in .env"
        echo "   (e.g. openssl rand -hex 24) before the first start; see docs/runbooks/docker-compose-deploy.md."
        exit 1
    fi
    if legacy_postgres_password_in_use "${SUPPLIED_POSTGRES_PASSWORD}"; then
        if [[ "${ONEIRODEX_ALLOW_LEGACY_POSTGRES_PASSWORD:-false}" != "true" ]]; then
            echo "❌ POSTGRES_PASSWORD is the legacy default 'postgres'. Set a unique password or explicitly enable legacy compatibility for an existing database volume."
            echo "   See docs/runbooks/docker-compose-deploy.md."
            exit 1
        fi
        echo "⚠️  Legacy PostgreSQL password compatibility is enabled. Rotate POSTGRES_PASSWORD, then disable ONEIRODEX_ALLOW_LEGACY_POSTGRES_PASSWORD."
    fi

    if [[ -z "${DATABASE_URL}" \
        || "${DATABASE_URL}" == *"@localhost"* \
        || "${DATABASE_URL}" == *"@127.0.0.1"* \
        || "${DATABASE_URL}" == *"@::1"* ]]; then
        export DATABASE_URL="postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB}"
        echo "ℹ️  DATABASE_URL forced to Compose service db (was empty/localhost)."
    fi
fi

DB_HOST=${DATABASE_HOST:-db}
DB_USER=${POSTGRES_USER:-postgres}
DB_PORT=${DATABASE_PORT:-5432}

# Prefer parsing host from DATABASE_URL when it is not localhost
if [[ -n "$DATABASE_URL" ]]; then
    PARSED_HOST=$(echo "$DATABASE_URL" | sed -n 's/.*@\([^:/]*\)[:/].*/\1/p')
    PARSED_PORT=$(echo "$DATABASE_URL" | sed -n 's/.*:\([0-9][0-9]*\)\/.*/\1/p')
    PARSED_USER=$(echo "$DATABASE_URL" | sed -n 's/.*:\/\/\([^:]*\):.*/\1/p')
    if [[ -n "$PARSED_HOST" && "$PARSED_HOST" != "localhost" && "$PARSED_HOST" != "127.0.0.1" ]]; then
        DB_HOST="$PARSED_HOST"
    fi
    if [[ -n "$PARSED_PORT" ]]; then
        DB_PORT="$PARSED_PORT"
    fi
    if [[ -n "$PARSED_USER" ]]; then
        DB_USER="$PARSED_USER"
    fi
fi

wait_for_postgres() {
    echo "🔄 Waiting for PostgreSQL at ${DB_HOST}:${DB_PORT}..."
    echo "   DATABASE_URL host hint: $(echo "${DATABASE_URL}" | sed -E 's#://[^:]+:[^@]+@#://***:***@#')"

    until DB_HOST="$DB_HOST" DB_USER="$DB_USER" DB_PORT="$DB_PORT" python3 -c "
import os
import sys
import psycopg2
from urllib.parse import unquote, urlparse

host = os.environ.get('DATABASE_HOST') or os.environ.get('DB_HOST') or 'db'
port = int(os.environ.get('DATABASE_PORT') or os.environ.get('DB_PORT') or 5432)
user = os.environ.get('POSTGRES_USER') or os.environ.get('DB_USER') or 'postgres'
password = os.environ.get('POSTGRES_PASSWORD', 'postgres')
database = os.environ.get('POSTGRES_DB', 'oneirodex')

url = os.environ.get('DATABASE_URL') or ''
if url:
    parsed = urlparse(url)
    if parsed.hostname and parsed.hostname not in ('localhost', '127.0.0.1', '::1'):
        host = parsed.hostname
        port = parsed.port or port
        user = unquote(parsed.username or '') or user
        password = unquote(parsed.password or '') or password
        database = unquote((parsed.path or '/oneirodex').lstrip('/')) or database
    else:
        # Force Compose service when URL still points at loopback
        host = 'db'

try:
    conn = psycopg2.connect(
        host=host,
        port=port,
        user=user,
        password=password,
        database=database,
        connect_timeout=5,
    )
    conn.close()
    print(f'✅ PostgreSQL connection successful ({host}:{port}/{database})')
except Exception as e:
    print(f'❌ Connection failed ({host}:{port}): {e}')
    sys.exit(1)
"; do
        echo "⏳ PostgreSQL not ready yet, waiting 5 seconds..."
        sleep 5
    done
    echo "✅ PostgreSQL is now available!"
}

if [[ "${EMBEDDED}" == "false" ]]; then
    wait_for_postgres

    echo "🎮 Starting Oneirodex Docker container..."
else
    echo "🎮 Starting Oneirodex Docker container..."
fi

# The database and startup checks are initialized above. Run all Python startup
# work and ASGI workers as the configured data owner, never as container root.
APP_UID="${PUID:-99}"
APP_GID="${PGID:-100}"
if [[ "${APP_UID}" == "0" ]]; then
    if [[ "${EMBEDDED}" == "true" ]]; then
        APP_UID="${EMBEDDED_UID}"
        APP_GID="${EMBEDDED_GID}"
    else
        echo "❌ PUID=0 is not supported for the app process; choose a non-root PUID/PGID."
        exit 1
    fi
fi
if [[ ! "${APP_UID}" =~ ^[0-9]+$ || ! "${APP_GID}" =~ ^[0-9]+$ \
    || "${APP_UID}" == "0" || "${APP_GID}" == "0" ]]; then
    echo "❌ PUID and PGID must be numeric and non-root."
    exit 1
fi

APP_LIBRARY_DIR="$(realpath -m "${ONEIRODEX_LIBRARY_DIR:-${UPLOAD_FOLDER:-/app/oneirodex/static/library}}")"
case "${APP_LIBRARY_DIR}" in
    /app/oneirodex/static/library|/config/library)
        ;;
    /|/app|/app/*|/config|/config/*|/storage|/storage/*|/bin|/boot|/dev|/dev/*|\
    /etc|/etc/*|/home|/home/*|/lib|/lib64|/media|/mnt|/mnt/*|/opt|/opt/*|\
    /proc|/proc/*|/root|/root/*|/run|/run/*|/sbin|/srv|/srv/*|/sys|/sys/*|\
    /tmp|/tmp/*|/usr|/usr/*|/var|/var/*)
        echo "❌ Refusing to prepare unsafe app library path: ${APP_LIBRARY_DIR}"
        exit 1
        ;;
esac
mkdir -p "${APP_LIBRARY_DIR}"
APP_LIBRARY_ID="$(stat -c '%d-%i' "${APP_LIBRARY_DIR}")"
OWNER_MARKER="${APP_LIBRARY_DIR}/.oneirodex-library-owner-${APP_UID}-${APP_GID}-${APP_LIBRARY_ID}-v1"
if [[ ! -f "${OWNER_MARKER}" ]]; then
    echo "🔐 Preparing app library ownership for ${APP_UID}:${APP_GID} (first start or user change)."
    chown -R "${APP_UID}:${APP_GID}" "${APP_LIBRARY_DIR}"
    mkdir -p "${CONFIG_DIR}"
    touch "${OWNER_MARKER}"
fi

# Backups are written by the app user, and /config itself may belong to root.
# The default folder is ours, so everything in it is handed over. A folder the
# operator chose is only created when missing.
if [[ -z "${ONEIRODEX_BACKUP_DIR:-}" ]]; then
    { mkdir -p "${CONFIG_DIR}/backups" && chown -R "${APP_UID}:${APP_GID}" "${CONFIG_DIR}/backups"; } \
        || echo "⚠️  Could not prepare ${CONFIG_DIR}/backups; backups may fail."
elif [[ ! -d "${ONEIRODEX_BACKUP_DIR}" ]]; then
    { mkdir -p "${ONEIRODEX_BACKUP_DIR}" && chown "${APP_UID}:${APP_GID}" "${ONEIRODEX_BACKUP_DIR}"; } \
        || echo "⚠️  Could not prepare ${ONEIRODEX_BACKUP_DIR}; backups may fail."
fi

prepare_tls "${APP_UID}" "${APP_GID}" || exit 1

APP_START_COMMAND=(/app/startweb-docker.sh "$@")
if [[ "${EMBEDDED}" == "false" ]]; then
    if [[ "$(id -u)" == "${APP_UID}" && "$(id -g)" == "${APP_GID}" ]]; then
        exec setpriv --no-new-privs --clear-groups "${APP_START_COMMAND[@]}"
    fi
    exec setpriv --no-new-privs --bounding-set=-all --inh-caps=-all --ambient-caps=-all \
        --reuid="${APP_UID}" --regid="${APP_GID}" --clear-groups \
        "${APP_START_COMMAND[@]}"
fi

# Embedded PostgreSQL stays supervised by the root entrypoint so SIGTERM stops
# the unprivileged app first and then the database cleanly.
echo "🎮 Starting Oneirodex Docker container..."
if [[ "$(id -u)" == "${APP_UID}" && "$(id -g)" == "${APP_GID}" ]]; then
    setpriv --no-new-privs --bounding-set=-all --inh-caps=-all --ambient-caps=-all \
        --clear-groups "${APP_START_COMMAND[@]}" &
else
    setpriv --no-new-privs --bounding-set=-all --inh-caps=-all --ambient-caps=-all \
        --reuid="${APP_UID}" --regid="${APP_GID}" --clear-groups \
        "${APP_START_COMMAND[@]}" &
fi
APP_PID=$!

shutdown() {
    kill -TERM "${APP_PID}" 2>/dev/null || true
    wait "${APP_PID}" 2>/dev/null || true
    stop_embedded_db
    exit 0
}
trap shutdown TERM INT

while kill -0 "${APP_PID}" 2>/dev/null; do
    if ! embedded_db_alive; then
        echo "❌ Embedded PostgreSQL stopped unexpectedly; exiting so the container restarts."
        kill -TERM "${APP_PID}" 2>/dev/null || true
        wait "${APP_PID}" 2>/dev/null || true
        exit 1
    fi
    sleep 5 &
    wait $! || true
done

# `set -e` is on: a bare `wait` returning the app's non-zero status would end the
# script here and skip stopping PostgreSQL, so capture the status explicitly.
APP_STATUS=0
wait "${APP_PID}" || APP_STATUS=$?
stop_embedded_db
exit "${APP_STATUS}"
