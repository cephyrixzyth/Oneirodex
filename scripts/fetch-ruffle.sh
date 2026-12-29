#!/usr/bin/env bash
# Fetch a Ruffle release, the player for Flash games in the browser, into
# oneirodex/static/vendor/ruffle/dist.
#
# Usage:
#   ./scripts/fetch-ruffle.sh --version 0.8.0 --sha256 <64-hex-digest>
#
# The digest is that of the npm package file and is checked before unpacking.
# Production images pin both during the Docker build. Ruffle is MIT or
# Apache-2.0 (https://github.com/ruffle-rs/ruffle).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd -P)"
DEST="$ROOT/oneirodex/static/vendor/ruffle/dist"
VERSION=""
EXPECTED_SHA256=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --version) VERSION="$2"; shift 2 ;;
    --sha256) EXPECTED_SHA256="$2"; shift 2 ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
if [[ ! "$VERSION" =~ ^[0-9][0-9A-Za-z.-]*$ || ! "$EXPECTED_SHA256" =~ ^[[:xdigit:]]{64}$ ]]; then
  echo "!! Give --version and a 64-character --sha256" >&2
  exit 2
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
URL="https://registry.npmjs.org/@ruffle-rs/ruffle/-/ruffle-${VERSION}.tgz"
echo "==> Downloading $URL"
curl -fsSL "$URL" -o "$TMP/ruffle.tgz"
printf '%s  %s\n' "$EXPECTED_SHA256" "$TMP/ruffle.tgz" | sha256sum --check --status || {
  echo "!! Ruffle archive SHA-256 mismatch" >&2
  exit 1
}
mkdir "$TMP/unpacked"
tar -xzf "$TMP/ruffle.tgz" -C "$TMP/unpacked"
if [[ ! -f "$TMP/unpacked/package/ruffle.js" ]]; then
  echo "!! No ruffle.js in the archive; layout changed upstream" >&2
  exit 1
fi
mkdir -p "$DEST"
rm -f -- "$DEST"/*
cp "$TMP/unpacked/package/"{ruffle.js,*.wasm,LICENSE_MIT,LICENSE_APACHE} "$DEST"/
echo "==> Ruffle $VERSION is in $DEST"
