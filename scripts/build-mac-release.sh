#!/usr/bin/env bash
# Build the macOS installers for a release, on a Mac.
#
#   scripts/build-mac-release.sh v1.10.0            # build and check
#   scripts/build-mac-release.sh v1.10.0 --upload   # and attach to the GitHub release
#
# GitHub does not build macOS for this project. This makes the same two files it
# used to: full and thin, unsigned, one .dmg each for Apple silicon and Intel.
#
# It works in a fresh copy of the tag in a temporary folder, so your checkout is
# not touched. Needs: Xcode Command Line Tools, Rust, Node 26, and for --upload
# the GitHub CLI signed in. See docs/runbooks/local-installers.md.
set -euo pipefail

usage() { sed -n '2,12p' "$0"; }
die() { echo "error: $*" >&2; exit 1; }

TAG=""
UPLOAD=0
for arg in "$@"; do
  case "$arg" in
    --upload) UPLOAD=1 ;;
    -h|--help) usage; exit 0 ;;
    v[0-9]*) TAG="$arg" ;;
    *) usage >&2; die "unknown argument: $arg" ;;
  esac
done
[[ "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { usage >&2; die "give a release tag such as v1.10.0"; }
VERSION="${TAG#v}"
SLUG="${ONEIRODEX_REPO:-cephyrixzyth/oneirodex}"

[ "$(uname -s)" = "Darwin" ] || die "macOS installers can only be built on a Mac"
xcode-select -p >/dev/null 2>&1 || die "install the Xcode Command Line Tools: xcode-select --install"
command -v rustup >/dev/null || die "install Rust: https://rustup.rs"
command -v node >/dev/null || die "install Node 26: https://nodejs.org"
[ "$(node -p 'process.versions.node.split(".")[0]')" = "26" ] || die "Node 26 is needed, found $(node --version)"
if [ "$UPLOAD" = "1" ]; then
  command -v gh >/dev/null || die "install the GitHub CLI: https://cli.github.com"
  # Say so now rather than after a long build.
  gh release view "$TAG" --repo "$SLUG" --json tagName >/dev/null || die "no release $TAG on $SLUG, or gh is not signed in"
fi

OUT="$PWD/dist-installers"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/oneirodex-mac.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

echo "==> source: $SLUG $TAG"
git clone --quiet --depth 1 --branch "$TAG" "https://github.com/$SLUG.git" "$WORK/src"
cd "$WORK/src"
[ "$(tr -d '\r\n' < VERSION)" = "$VERSION" ] || die "VERSION in $TAG is not $VERSION"

rustup target add x86_64-apple-darwin aarch64-apple-darwin
npm ci --no-audit --no-fund

cd clients/desktop
echo "==> tests"
npm test
npm run build
(cd src-tauri && cargo test --lib --locked)

BUNDLES="src-tauri/target/universal-apple-darwin/release/bundle"
build() {
  local script="$1" name="$2" dmg app
  echo "==> $name"
  # Both flavors use the same folder.
  rm -rf "$BUNDLES"
  npm run "$script" -- --target universal-apple-darwin
  dmg="$BUNDLES/dmg/${name}_${VERSION}_universal.dmg"
  [ -f "$dmg" ] || die "$dmg was not made"
  hdiutil verify -quiet "$dmg"
  for app in "$BUNDLES"/macos/*.app/Contents/MacOS/*; do
    lipo "$app" -verify_arch x86_64 arm64 || die "$app does not run on both kinds of Mac"
  done
  mkdir -p "$OUT"
  cp "$dmg" "$OUT/"
}
build tauri:build Oneirodex
build tauri:build:thin OneirodexThin

FILES=("$OUT/Oneirodex_${VERSION}_universal.dmg" "$OUT/OneirodexThin_${VERSION}_universal.dmg")
(cd "$OUT" && shasum -a 256 "${FILES[@]##*/}")
if [ "$UPLOAD" = "1" ]; then
  # A file already on the release is never replaced.
  PRESENT="$(gh release view "$TAG" --repo "$SLUG" --json assets --jq '.assets[].name')"
  for file in "${FILES[@]}"; do
    if grep -qxF "${file##*/}" <<<"$PRESENT"; then
      echo "==> ${file##*/} is already on $TAG, left alone"
    else
      gh release upload "$TAG" "$file" --repo "$SLUG"
      echo "==> ${file##*/} attached to $TAG"
    fi
  done
else
  echo "==> in $OUT; add --upload to attach them to the release"
fi
