"""Built-in HTTPS: self-signed certificate lifecycle and the container wiring."""
import datetime as dt
import ipaddress
import os
from pathlib import Path
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET

import pytest
from cryptography import x509

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import tls_self_signed as tls  # noqa: E402

BASH = shutil.which('bash') if os.name != 'nt' else None
needs_bash = pytest.mark.skipif(not BASH, reason='Bash required')


def _sans(cert_path):
    cert = x509.load_pem_x509_certificate(cert_path.read_bytes())
    san = cert.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
    return cert, set(san.get_values_for_type(x509.DNSName)), {
        str(ip) for ip in san.get_values_for_type(x509.IPAddress)}


def test_requested_names_trims_pastes_and_keeps_defaults():
    names = tls.requested_names(' 192.168.1.10:5006, https://Tower.local/ ; [fd00::5]:5006 ', host='abc123')
    assert names == sorted({'localhost', '127.0.0.1', '::1', 'abc123',
                            '192.168.1.10', 'tower.local', 'fd00::5'})


def test_creates_keeps_and_reissues_when_names_change(tmp_path):
    cert, key = tmp_path / 'tls' / 'cert.pem', tmp_path / 'tls' / 'key.pem'
    names = tls.requested_names('192.168.1.10,tower.local', host='box')
    assert tls.ensure(cert, key, names) == 'created'
    assert (key.stat().st_mode & 0o777) == 0o600
    parsed, dns, ips = _sans(cert)
    assert {'tower.local', 'box', 'localhost'} <= dns
    assert {'192.168.1.10', '127.0.0.1'} <= ips
    assert parsed.extensions.get_extension_for_class(x509.BasicConstraints).value.ca is False
    days = (parsed.not_valid_after_utc - parsed.not_valid_before_utc).days
    assert days <= 398

    first = cert.read_bytes()
    assert tls.ensure(cert, key, names) == 'kept'
    assert cert.read_bytes() == first

    more = tls.requested_names('192.168.1.10,tower.local,10.0.0.2', host='box')
    assert tls.ensure(cert, key, more) == 'renewed'
    assert '10.0.0.2' in _sans(cert)[2]


def test_renews_before_expiry(tmp_path):
    cert, key = tmp_path / 'cert.pem', tmp_path / 'key.pem'
    names = tls.requested_names('', host='box')
    long_ago = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=tls.VALID_DAYS - 10)
    assert tls.ensure(cert, key, names, now=long_ago) == 'created'
    assert tls.ensure(cert, key, names) == 'renewed'


def test_never_replaces_a_certificate_it_did_not_make(tmp_path):
    cert, key = tmp_path / 'cert.pem', tmp_path / 'key.pem'
    cert.write_text('operator cert')
    key.write_text('operator key')
    with pytest.raises(tls.RefusedError):
        tls.ensure(cert, key, tls.requested_names('', host='box'))
    assert cert.read_text() == 'operator cert'
    assert tls.main(['--cert', str(cert), '--key', str(key)]) == 2


def _prepare(tmp_path, **env):
    script = f'source "{ROOT / "docker" / "tls.sh"}"; prepare_tls "$(id -u)" "$(id -g)" || exit 7; ' \
             'echo "CERT=$ONEIRODEX_TLS_CERT_FILE KEY=$ONEIRODEX_TLS_KEY_FILE ' \
             'SECURE=$SESSION_COOKIE_SECURE/$REMEMBER_COOKIE_SECURE HSTS=${HSTS_SECONDS-unset}"'
    base = {k: v for k, v in os.environ.items()
            if not k.startswith(('ONEIRODEX_TLS', 'HSTS', 'SESSION_COOKIE', 'REMEMBER_COOKIE'))}
    base.update({'CONFIG_DIR': str(tmp_path), 'PYTHON': sys.executable, **env})
    base['PATH'] = f'{Path(sys.executable).parent}{os.pathsep}{base.get("PATH", "")}'
    return subprocess.run([BASH, '-c', script], env=base, capture_output=True, text=True, timeout=60)


@needs_bash
def test_prepare_tls_is_inert_when_off(tmp_path):
    result = _prepare(tmp_path, ONEIRODEX_HTTPS='false', SESSION_COOKIE_SECURE='false')
    assert result.returncode == 0, result.stderr
    assert 'CERT= KEY=' in result.stdout and 'SECURE=false/' in result.stdout
    assert not (tmp_path / 'tls').exists()


@needs_bash
def test_prepare_tls_self_signed_forces_secure_cookies_and_drops_hsts(tmp_path):
    result = _prepare(tmp_path, ONEIRODEX_HTTPS='true', SESSION_COOKIE_SECURE='false',
                      REMEMBER_COOKIE_SECURE='false', ONEIRODEX_TLS_HOSTNAMES='192.168.1.10')
    assert result.returncode == 0, result.stdout + result.stderr
    assert f'CERT={tmp_path}/tls/cert.pem KEY={tmp_path}/tls/key.pem' in result.stdout
    assert 'SECURE=true/true HSTS=0' in result.stdout
    assert '192.168.1.10' in _sans(tmp_path / 'tls' / 'cert.pem')[2]


@needs_bash
def test_prepare_tls_uses_operator_files_and_keeps_hsts(tmp_path):
    cert, key = tmp_path / 'own' / 'c.pem', tmp_path / 'own' / 'k.pem'
    tls.ensure(cert, key, ['example.test'])
    result = _prepare(tmp_path, ONEIRODEX_HTTPS='yes', ONEIRODEX_TLS_CERT_FILE=str(cert),
                      ONEIRODEX_TLS_KEY_FILE=str(key))
    assert result.returncode == 0, result.stdout + result.stderr
    assert f'CERT={cert} KEY={key}' in result.stdout
    assert 'HSTS=unset' in result.stdout
    assert not (tmp_path / 'tls').exists()


@needs_bash
@pytest.mark.parametrize('env', [
    {'ONEIRODEX_TLS_CERT_FILE': '/nope/cert.pem'},
    {'ONEIRODEX_TLS_CERT_FILE': '/nope/cert.pem', 'ONEIRODEX_TLS_KEY_FILE': '/nope/key.pem'},
])
def test_prepare_tls_refuses_half_or_missing_operator_files(tmp_path, env):
    result = _prepare(tmp_path, ONEIRODEX_HTTPS='true', **env)
    assert result.returncode == 7
    assert 'HTTPS' in result.stdout


def _startweb(tmp_path, **env):
    for name, content in {
        'python3': '#!/bin/bash\nexit 0\n',
        'uvicorn': '#!/bin/bash\necho "$@" > "$MARKER"\n',
    }.items():
        path = tmp_path / name
        path.write_text(content, encoding='utf-8', newline='\n')
        path.chmod(0o755)
    full = {**{k: v for k, v in os.environ.items() if not k.startswith('ONEIRODEX_')},
            'MARKER': str(tmp_path / 'marker'), **env}
    full['PATH'] = f'{tmp_path}{os.pathsep}{full.get("PATH", "")}'
    result = subprocess.run([BASH, str(ROOT / 'startweb-docker.sh')], env=full,
                            capture_output=True, text=True, timeout=15)
    marker = tmp_path / 'marker'
    return result, marker.read_text() if marker.exists() else ''


@needs_bash
def test_startweb_serves_plain_http_by_default(tmp_path):
    result, args = _startweb(tmp_path)
    assert result.returncode == 0, result.stderr
    assert '--port 5006' in args and '--ssl' not in args


@needs_bash
def test_startweb_passes_the_prepared_certificate_to_uvicorn(tmp_path):
    result, args = _startweb(tmp_path, ONEIRODEX_HTTPS='true',
                             ONEIRODEX_TLS_CERT_FILE='/config/tls/cert.pem',
                             ONEIRODEX_TLS_KEY_FILE='/config/tls/key.pem')
    assert result.returncode == 0, result.stderr
    assert args.strip().endswith('--ssl-certfile /config/tls/cert.pem --ssl-keyfile /config/tls/key.pem')


@needs_bash
def test_startweb_refuses_https_without_a_prepared_certificate(tmp_path):
    result, args = _startweb(tmp_path, ONEIRODEX_HTTPS='true')
    assert result.returncode == 1
    assert args == ''


def test_entrypoint_prepares_tls_before_dropping_privileges():
    entrypoint = (ROOT / 'entrypoint.sh').read_text(encoding='utf-8')
    assert 'source /app/docker/tls.sh' in entrypoint
    assert entrypoint.index('prepare_tls "${APP_UID}" "${APP_GID}"') < entrypoint.index('APP_START_COMMAND=')


def test_unraid_template_offers_builtin_https():
    root = ET.parse(ROOT / 'unraid' / 'oneirodex.xml').getroot()
    targets = {c.get('Target') for c in root.iter('Config')}
    assert {'ONEIRODEX_HTTPS', 'ONEIRODEX_TLS_HOSTNAMES',
            'ONEIRODEX_TLS_CERT_FILE', 'ONEIRODEX_TLS_KEY_FILE'} <= targets


def test_compose_healthchecks_accept_https():
    for name in ('docker-compose.yml', 'docker-compose.single.yml'):
        text = (ROOT / name).read_text(encoding='utf-8')
        assert 'curl -fsk https://localhost:5006/awake' in text, name
