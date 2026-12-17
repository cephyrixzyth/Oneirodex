# ----------------------------------------------------------------------------------------------------
# Name: Oneirodex tools
# Description: Installs chdman and 7z for the Oneirodex elements
# Author: Oneirodex
# Icon: fas fa-compact-disc
# ----------------------------------------------------------------------------------------------------

# chdman (mame-tools) makes and checks CHD files; 7z reads zip and 7z,
# including split sets (rar needs the non-free p7zip-rar). dolphin-tool is not packaged for Debian; place a
# dolphin-tool build in /app/common/bin to use the RVZ element.
set -e
export DEBIAN_FRONTEND=noninteractive
if ! command -v chdman >/dev/null 2>&1 || ! command -v 7z >/dev/null 2>&1; then
  apt-get update
  apt-get install -y --no-install-recommends mame-tools p7zip-full
  rm -rf /var/lib/apt/lists/*
fi
mkdir -p /app/common/bin
if [ -x /app/common/bin/dolphin-tool ] && [ ! -e /usr/local/bin/dolphin-tool ]; then
  ln -s /app/common/bin/dolphin-tool /usr/local/bin/dolphin-tool
fi
chdman 2>&1 | head -n 1 || true
