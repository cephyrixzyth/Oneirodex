# Building installers without GitHub

> **Doc status:** Active

Produce Windows, macOS and Linux desktop installers on your own machine. The
CI workflow (`.github/workflows/desktop-build.yml`) is a convenience, not a
requirement.

```bash
./scripts/build-installers.sh                  # bundle for this host
./scripts/build-installers.sh --linux          # Linux bundles via Docker
./scripts/build-installers.sh --thin           # thin client
./scripts/build-installers.sh --linux --thin   # thin client, Linux bundles
```

Output lands in `dist-installers/` (gitignored). The script **fails loudly** if a
build produced no bundles rather than reporting success over an empty directory.

## What each host can build

| Host | Produces | Notes |
|---|---|---|
| Windows | `.exe` (NSIS) | Native. Needs Rust + Node 26. |
| Linux | `.deb`, `.AppImage` | Native, or from any host with `--linux`. |
| macOS | `.dmg`, `.app` | **Mac required** — see below. |

`.msi` and `.rpm` remain excluded while their native build and signing behavior is
validated. Plain `X.Y.Z` release versions are compatible with those formats, but does
not itself enable them. The release runs four OS/flavor builds on GitHub and attaches six assets: Windows NSIS,
Linux DEB and AppImage for both full and thin clients. The two macOS DMGs are added from a Mac, below.

Both flavors bundle under distinct product names (`Oneirodex` vs
`OneirodexThin`), so full and thin installers can share one output directory.

## macOS files for a release

GitHub does not build macOS for this project. On a Mac (your own or a rented one):

```bash
scripts/build-mac-release.sh v1.10.0            # build and check
scripts/build-mac-release.sh v1.10.0 --upload   # and attach to the GitHub release
```

It needs the Xcode Command Line Tools (`xcode-select --install`), Rust, Node 26 and, for
`--upload`, the GitHub CLI signed in with write access. It takes a fresh copy of the tag,
runs the desktop tests, builds the full and the thin client for Apple silicon and Intel,
and checks each disk image. Files already on the release are never replaced. The app's
download page sends Mac users to the release page, so a release without Mac files is fine.

Apple's license allows macOS only on Apple computers, also in a virtual machine. A Windows
PC or a Linux server cannot take this job.

## Why macOS needs a Mac

This is the one real constraint and it is not something CI hides from you.
Tauri's macOS bundler shells out to `hdiutil` for the disk image, `codesign`
for signing and the `.icns` toolchain for icons. All three are Apple-only and
none of them cross-compile. A hosted macOS runner is a rented Mac
too, not a cross-compile.

If you have no Mac, the options are a macOS runner, a rented build host, or
shipping Windows and Linux only.

The release script builds with `--target universal-apple-darwin` so one disk image serves
Apple silicon and Intel. Locally, a plain `./scripts/build-installers.sh` on a
Mac produces a `.dmg` for that Mac's own architecture; add
`-- --target universal-apple-darwin` to `npm run tauri:build` for a universal one
(requires `rustup target add x86_64-apple-darwin aarch64-apple-darwin`).

## Prerequisites

- **Rust** — <https://rustup.rs>
- **Node 26** (pinned in `.nvmrc`; every `package.json` sets `engines: ">=26 <27"`)
- **Windows**: MSVC build tools + WebView2 (present on Windows 11)
- **Linux/Docker**: the script installs `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`
  and friends inside the container, and pulls Node from NodeSource (Debian
  bookworm still ships Node 18). Those webkit headers are exactly why a Linux
  bundle cannot be produced natively on Windows.

## Signing

Bundles are **unsigned** by default, which matches the project's stance that the
companion is unsigned unless an operator supplies certificates — see
[desktop-code-signing.md](desktop-code-signing.md), where that stance is locked.

- Windows: SmartScreen warns on first run.
- macOS: Gatekeeper blocks until signed *and* notarised with an Apple
  Developer ID — signing alone is not enough on current macOS.

## Unraid

The server image is separate from the desktop companion. For the Unraid
template's icon field, point at the running server:

```
http://<unraid-ip>:5006/static/icons/oneirodex-256.png
```

`oneirodex-512.png` sits alongside it. Both ship inside the image under
`/app/oneirodex/static/icons/`.
