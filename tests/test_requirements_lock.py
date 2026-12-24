"""requirements.lock must stay in step with requirements.txt."""

import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

_spec = importlib.util.spec_from_file_location(
    'check_requirements_lock', ROOT / 'scripts' / 'check_requirements_lock.py'
)
check = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(check)


def test_lock_matches_requirements():
    problems = check.find_drift(
        (ROOT / 'requirements.txt').read_text(encoding='utf-8'),
        (ROOT / 'requirements.lock').read_text(encoding='utf-8'),
    )
    assert problems == []


def test_reports_stale_and_missing_pins():
    requirements = 'fastapi==0.168.1\nuvicorn[standard]==0.58.0\nWTForms_SQLAlchemy==0.4.2\npsnawp==3.1.0\n'
    lock = (
        'fastapi==0.165.0 \\\n    --hash=sha256:abc\n'
        'uvicorn[standard]==0.58.0 \\\n    --hash=sha256:def\n'
        'wtforms-sqlalchemy==0.4.2 \\\n    --hash=sha256:123\n'
    )
    assert check.find_drift(requirements, lock) == [
        'fastapi: requirements.txt pins 0.168.1, requirements.lock pins 0.165.0',
        'psnawp==3.1.0 is missing from requirements.lock',
    ]


def test_ignores_comments_and_unpinned_lines():
    assert check.parse_pins('# fastapi==1.0\n-r requirements.txt\n\nrequests==2.34.2  # note\n') == {
        'requests': '2.34.2'
    }
