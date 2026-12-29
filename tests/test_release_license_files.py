from pathlib import Path
import subprocess

from scripts.check_release_license_files import (
    PINNED_LICENSE_SHA256,
    REQUIRED_FILES,
    check_release_license_files,
)


ROOT = Path(__file__).resolve().parents[1]


def test_pinned_licenses_have_lf_checkout_attributes():
    attributes = subprocess.check_output(
        ["git", "check-attr", "eol", "--", *PINNED_LICENSE_SHA256],
        cwd=ROOT,
        text=True,
    ).splitlines()
    assert attributes == [f"{path}: eol: lf" for path in PINNED_LICENSE_SHA256]


def test_release_license_inventory_passes_for_checkout():
    assert check_release_license_files(ROOT) == []


def test_release_license_inventory_fails_if_emulatorjs_license_is_missing(tmp_path):
    # Copy the small inventory inputs, then prove this required artifact gates.
    for relative in (
        "LICENSE",
        "oneirodex/setup/fonts/OFL.txt",
        "oneirodex/setup/fonts/OFL-Inter.txt",
        "oneirodex/static/vendor/THIRD-PARTY-NOTICES.md",
        "oneirodex/static/vendor/webretro/LICENSE",
        "oneirodex/static/vendor/nostalgist/LICENSE",
        "oneirodex/static/vendor/ruffle/LICENSE_MIT",
    ):
        destination = tmp_path / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes((ROOT / relative).read_bytes())

    problems = check_release_license_files(tmp_path)
    assert problems == [
        "required licence file missing or empty: oneirodex/static/vendor/emulatorjs/LICENSE"
    ]


def test_release_license_inventory_fails_if_pinned_license_changes(tmp_path):
    for relative in REQUIRED_FILES:
        destination = tmp_path / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes((ROOT / relative).read_bytes())
    (tmp_path / "oneirodex/static/vendor/emulatorjs/LICENSE").write_text(
        "substituted licence", encoding="utf-8"
    )

    assert "pinned licence digest mismatch: oneirodex/static/vendor/emulatorjs/LICENSE" in (
        check_release_license_files(tmp_path)
    )
