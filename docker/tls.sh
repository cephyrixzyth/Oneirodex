#!/bin/bash
# Built-in HTTPS for the container (sourced by entrypoint.sh, runs as root).
#
# Off unless ONEIRODEX_HTTPS=true. When on, uvicorn serves TLS on the same port
# (5006 by default) and plain HTTP on that port stops answering.
#
#   ONEIRODEX_TLS_CERT_FILE / ONEIRODEX_TLS_KEY_FILE
#       Your own certificate chain and private key (PEM). Both or neither.
#   ONEIRODEX_TLS_HOSTNAMES
#       Without your own files, a self-signed certificate is created under
#       ${CONFIG_DIR}/tls and renewed before it expires. List the LAN IPs and
#       host names members type to reach the server, e.g. "192.168.1.10,tower.local".
#
# HTTPS forces both authentication cookies to Secure. With the generated
# self-signed certificate, HSTS stays off (unless HSTS_SECONDS is set) so a
# browser can still be told to proceed past the certificate warning.

_TLS_APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

_tls_truthy() {
    case "${1,,}" in
        1|true|yes|on) return 0 ;;
    esac
    return 1
}

tls_wanted() {
    _tls_truthy "${ONEIRODEX_HTTPS:-false}"
}

# $1 = uid, $2 = gid of the app process that must read the key.
prepare_tls() {
    local app_uid="$1" app_gid="$2"
    tls_wanted || return 0

    local cert="${ONEIRODEX_TLS_CERT_FILE:-}" key="${ONEIRODEX_TLS_KEY_FILE:-}"
    if [[ -n "${cert}" || -n "${key}" ]]; then
        if [[ -z "${cert}" || -z "${key}" ]]; then
            echo "❌ HTTPS: set both ONEIRODEX_TLS_CERT_FILE and ONEIRODEX_TLS_KEY_FILE, or neither for a self-signed certificate."
            return 1
        fi
        if [[ ! -f "${cert}" || ! -f "${key}" ]]; then
            echo "❌ HTTPS: certificate or key not found (${cert}, ${key}). Check the mount."
            return 1
        fi
        local readable=false
        if [[ "$(id -u)" == "0" ]]; then
            setpriv --reuid="${app_uid}" --regid="${app_gid}" --clear-groups \
                test -r "${key}" 2>/dev/null && readable=true
        else
            [[ -r "${key}" ]] && readable=true
        fi
        if [[ "${readable}" != "true" ]]; then
            echo "❌ HTTPS: ${key} is not readable by ${app_uid}:${app_gid}."
            return 1
        fi
        echo "🔒 HTTPS on with your certificate ${cert}."
    else
        local dir="${CONFIG_DIR:-/config}/tls" out
        cert="${dir}/cert.pem"
        key="${dir}/key.pem"
        if ! out="$(python3 "${_TLS_APP_DIR}/scripts/tls_self_signed.py" \
                --cert "${cert}" --key "${key}" --names "${ONEIRODEX_TLS_HOSTNAMES:-}" 2>&1)"; then
            echo "❌ HTTPS: ${out}"
            return 1
        fi
        chown "${app_uid}:${app_gid}" "${dir}" "${cert}" "${key}"
        chmod 0700 "${dir}"
        echo "🔒 HTTPS on with a self-signed certificate (${out%% *}) for: ${out#* }"
        echo "   Browsers will warn until you trust ${cert} on each device, or mount your own certificate."
        export HSTS_SECONDS="${HSTS_SECONDS:-0}"
    fi

    export ONEIRODEX_TLS_CERT_FILE="${cert}"
    export ONEIRODEX_TLS_KEY_FILE="${key}"
    # Every request now arrives over TLS, so Secure cookies always come back.
    export SESSION_COOKIE_SECURE=true
    export REMEMBER_COOKIE_SECURE=true
}
