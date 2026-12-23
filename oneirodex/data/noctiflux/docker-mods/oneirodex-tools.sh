# ----------------------------------------------------------------------------------------------------
# Name: Oneirodex tools
# Description: Installs chdman and 7z for the Oneirodex elements
# Author: Oneirodex
# Icon: fas fa-compact-disc
# ----------------------------------------------------------------------------------------------------

set -e
export DEBIAN_FRONTEND=noninteractive
ROOT=/app/common/oneirodex-tools/chdman
if [ "$1" = "--uninstall" ]; then
  rm -rf "$ROOT" "$ROOT.download" /usr/local/bin/chdman
  exit 0
fi

# Noctiflux' image is Debian bookworm, whose chdman is too old
# to write the DVD CHDs that PS2 and PSP discs need.
# The trixie build is unpacked into its own folder with its own libraries, so
# nothing of the image itself is replaced. /app/common keeps it for next time.
fetch() {
  work="$ROOT.download"  # kept until it succeeds, so a dropped download resumes
  mkdir -p "$work/lists/partial" "$work/cache/archives/partial"
  : > "$work/status"
  echo "deb [signed-by=/usr/share/keyrings/debian-archive-keyring.gpg] http://deb.debian.org/debian trixie main" > "$work/sources.list"
  set -- -o "Dir::Etc::SourceList=$work/sources.list" -o Dir::Etc::SourceParts=/dev/null \
    -o "Dir::State::Lists=$work/lists" -o "Dir::State::Status=$work/status" -o "Dir::Cache=$work/cache" \
    -o APT::Sandbox::User=root -o Acquire::Retries=5
  apt-get "$@" update
  apt-get "$@" -y --no-install-recommends --download-only install mame-tools
  rm -rf "$ROOT.new"
  mkdir -p "$ROOT.new"
  for package in "$work"/cache/archives/*.deb; do
    dpkg-deb -x "$package" "$ROOT.new"
  done
  rm -rf "$ROOT" "$work"
  mv "$ROOT.new" "$ROOT"
}
[ -x "$ROOT/usr/bin/chdman" ] || fetch

loader=$(find "$ROOT/usr/lib" "$ROOT/usr/lib64" -name 'ld-linux-*.so.*' 2>/dev/null | head -n 1)
libraries=$(find "$ROOT/usr/lib" -name '*.so*' -exec dirname {} + | sort -u | tr '\n' ':')
cat > /usr/local/bin/chdman <<EOF
#!/bin/sh
exec "$loader" --library-path "${libraries%:}" "$ROOT/usr/bin/chdman" "\$@"
EOF
chmod 755 /usr/local/bin/chdman

# 7z reads zip and 7z, including split sets (rar needs the non-free p7zip-rar).
if ! command -v 7z >/dev/null 2>&1; then
  apt-get update
  apt-get install -y --no-install-recommends p7zip-full
  rm -rf /var/lib/apt/lists/*
fi
chdman 2>&1 | head -n 1 || true
