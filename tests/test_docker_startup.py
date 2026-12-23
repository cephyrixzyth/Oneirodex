"""Run the actual startup shell with inert Python/server executables."""
import os
from pathlib import Path
import shutil
import subprocess
import sys

import pytest

ROOT = Path(__file__).resolve().parents[1]
BASH = 'C:/Program Files/Git/bin/bash.exe' if os.name == 'nt' else shutil.which('bash')


def run_startup(tmp_path, status=0, force=False, signal=False):
    if not BASH or not Path(BASH).exists():
        pytest.skip('Bash required')
    for name, content in {
        'python3': '#!/bin/bash\nexit "$INIT_STATUS"\n',
        'uvicorn': '''#!/bin/bash
echo "serving:$ONEIRODEX_MIGRATIONS_COMPLETE:$ONEIRODEX_INITIALIZATION_COMPLETE" > "$MARKER"
if [ "$SIGNAL_TEST" = 1 ]; then
  trap 'echo terminated >> "$MARKER"; exit 0' TERM
  while true; do sleep 0.05; done
fi
''',
    }.items():
        path = tmp_path / name
        path.write_text(content, encoding='utf-8', newline='\n')
        path.chmod(0o755)
    env = {**os.environ, 'INIT_STATUS': str(status), 'MARKER': str(tmp_path / 'marker'),
           'SIGNAL_TEST': '1' if signal else '0'}
    prefix = 'export PATH="$(cygpath -u "$1"):$PATH";' if os.name == 'nt' else 'export PATH="$1:$PATH";'
    command = prefix + 'exec bash "$2" "$3"'
    if signal:
        command = prefix + '''
bash "$2" & child=$!
for i in {1..100}; do [ -f "$MARKER" ] && break; sleep 0.05; done
kill -TERM "$child"
wait "$child"
'''
    result = subprocess.run([BASH, '-c', command, 'startup-test', str(tmp_path),
                             str(ROOT / 'startweb-docker.sh'), '--force-setup' if force else ''],
                            env=env, capture_output=True, text=True, timeout=15)
    marker = tmp_path / 'marker'
    return result, marker.read_text() if marker.exists() else ''


@pytest.mark.parametrize('force', [False, True])
def test_failed_initialization_never_starts_server(tmp_path, force):
    result, marker = run_startup(tmp_path, status=23, force=force)
    assert result.returncode == 23, result.stderr
    assert marker == ''


def test_success_sets_flags_before_serving(tmp_path):
    result, marker = run_startup(tmp_path)
    assert result.returncode == 0, result.stderr
    assert marker.strip() == 'serving:true:true'


def test_sigterm_reaches_server(tmp_path):
    result, marker = run_startup(tmp_path, signal=True)
    assert result.returncode == 0, result.stderr
    assert 'terminated' in marker


def test_entrypoint_executes_startup():
    entrypoint = (ROOT / 'entrypoint.sh').read_text(encoding='utf-8')

    assert 'APP_START_COMMAND=(/app/startweb-docker.sh "$@")' in entrypoint
    assert 'exec setpriv --no-new-privs --bounding-set=-all' in entrypoint


def test_entrypoint_migrates_library_ownership_and_rejects_root_app_identity():
    entrypoint = (ROOT / 'entrypoint.sh').read_text(encoding='utf-8')

    assert 'chown -R "${APP_UID}:${APP_GID}" "${APP_LIBRARY_DIR}"' in entrypoint
    assert 'PUID=0 is not supported for the app process' in entrypoint
    assert '--reuid="${APP_UID}" --regid="${APP_GID}" --clear-groups' in entrypoint
    assert '/app/oneirodex/static/library|/config/library)' in entrypoint
    assert '/app|/app/*|/config|/config/*|/storage|/storage/*' in entrypoint
    assert 'APP_LIBRARY_ID="$(stat -c \'%d-%i\' "${APP_LIBRARY_DIR}")"' in entrypoint
    assert 'OWNER_MARKER="${APP_LIBRARY_DIR}/.oneirodex-library-owner-${APP_UID}-${APP_GID}-${APP_LIBRARY_ID}-v1"' in entrypoint


def test_entrypoint_passes_database_settings_as_environment_not_python_source():
    entrypoint = (ROOT / 'entrypoint.sh').read_text(encoding='utf-8')

    assert 'DB_HOST="$DB_HOST" DB_USER="$DB_USER" DB_PORT="$DB_PORT" python3 -c' in entrypoint
    assert "os.environ.get('DATABASE_HOST', '${DB_HOST}')" not in entrypoint
    assert "os.environ.get('DATABASE_PORT', '${DB_PORT}')" not in entrypoint
    assert "os.environ.get('POSTGRES_USER', '${DB_USER}')" not in entrypoint


STRONG = 's3cretstrongvalue'
LEGACY_GUARD_CASES = [
    # (POSTGRES_PASSWORD as supplied, DATABASE_URL, legacy default in use?)
    (STRONG, f'postgresql://postgres:{STRONG}@db:5432/oneirodex', False),
    ('postgres', 'postgresql://postgres:postgres@db:5432/oneirodex', True),
    # An explicit legacy password is refused whatever the URL says.
    ('postgres', f'postgresql://od:{STRONG}@pg.lan:5432/oneirodex', True),
    # Nothing supplied: the script's own `postgres` fallback is what connects.
    ('', '', True),
    ('', f'postgresql://od:{STRONG}@localhost:5432/oneirodex', True),
    ('', f'postgresql://od:{STRONG}@127.0.0.1:5432/oneirodex', True),
    ('', 'postgresql://od@pg.lan:5432/oneirodex', True),
    ('', 'postgresql://od:postgres@pg.lan:5432/oneirodex', True),
    # An external database reached only through DATABASE_URL uses the URL's
    # password; the fallback must not be mistaken for the operator's choice.
    ('', f'postgresql://od:{STRONG}@pg.lan:5432/oneirodex', False),
    ('', 'postgresql://od:postgres-but-longer@pg.lan:5432/oneirodex', False),
]


@pytest.mark.parametrize('supplied, url, expected', LEGACY_GUARD_CASES)
def test_legacy_password_guard_judges_the_credential_in_use(supplied, url, expected):
    if not BASH or not Path(BASH).exists():
        pytest.skip('Bash required')
    entrypoint = (ROOT / 'entrypoint.sh').read_text(encoding='utf-8')
    start = entrypoint.index('legacy_postgres_password_in_use() {')
    function = entrypoint[start:entrypoint.index('\n}\n', start) + 3]
    script = function + '''
DATABASE_URL="$2"
if legacy_postgres_password_in_use "$1"; then echo legacy; else echo unique; fi
'''
    env = {**os.environ, 'MSYS_NO_PATHCONV': '1', 'MSYS2_ARG_CONV_EXCL': '*'}
    env.pop('DATABASE_URL', None)
    result = subprocess.run([BASH, '-c', script, 'guard-test', supplied, url],
                            env=env, capture_output=True, text=True, timeout=15)
    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == ('legacy' if expected else 'unique')


def test_entrypoint_guard_uses_the_supplied_password_not_its_own_fallback():
    entrypoint = (ROOT / 'entrypoint.sh').read_text(encoding='utf-8')

    recorded = entrypoint.index('SUPPLIED_POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-}"')
    fallback = entrypoint.index('export POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-postgres}"')
    assert recorded < fallback
    assert 'if legacy_postgres_password_in_use "${SUPPLIED_POSTGRES_PASSWORD}"; then' in entrypoint
    assert 'if [[ "${POSTGRES_PASSWORD}" == "postgres" ]]; then' not in entrypoint


def test_docker_build_inputs_are_digest_pinned_and_emit_image_evidence():
    dockerfile = (ROOT / 'Dockerfile').read_text(encoding='utf-8')
    workflow = (ROOT / '.github' / 'workflows' / 'docker-publish.yml').read_text(encoding='utf-8')

    assert 'node:26-alpine@sha256:' in dockerfile
    assert 'python:3.12-slim@sha256:' in dockerfile
    assert 'snapshot.debian.org/archive/debian/${DEBIAN_SNAPSHOT}' in dockerfile
    assert '--require-hashes -r requirements.lock' in dockerfile
    assert 'sbom: true' in workflow
    assert 'provenance: mode=max' in workflow
    assert 'steps.image.outputs.digest' in workflow
    assert 'scripts/check_release_license_files.py' in workflow


@pytest.mark.parametrize('url, expected', [
    ('postgresql://od%40home:p%40ss%2Fword@pg.lan:6432/games', ['pg.lan', '6432', 'od@home', 'p@ss/word', 'games']),
    ('postgresql://od:plain@pg.lan/games', ['pg.lan', '5432', 'od', 'plain', 'games']),
])
def test_entrypoint_connects_with_the_decoded_url_credentials(tmp_path, url, expected):
    entrypoint = (ROOT / 'entrypoint.sh').read_text(encoding='utf-8')
    start = entrypoint.index('python3 -c "', entrypoint.index('wait_for_postgres() {')) + len('python3 -c "')
    probe = entrypoint[start:entrypoint.index('\n"; do', start)]
    (tmp_path / 'psycopg2.py').write_text(
        'class _Conn:\n    def close(self): pass\n'
        'def connect(host, port, user, password, database, connect_timeout):\n'
        "    print('ARGS', '|'.join(map(str, (host, port, user, password, database))))\n"
        '    return _Conn()\n', encoding='utf-8')
    env = {key: value for key, value in os.environ.items()
           if key not in ('DATABASE_HOST', 'DATABASE_PORT', 'DB_HOST', 'DB_PORT', 'POSTGRES_USER', 'POSTGRES_PASSWORD')}
    env.update(DATABASE_URL=url, PYTHONPATH=str(tmp_path), PYTHONIOENCODING='utf-8')
    run = subprocess.run([sys.executable, '-c', probe], env=env, capture_output=True, text=True,
                         encoding='utf-8', timeout=15)
    assert run.returncode == 0, run.stderr
    assert run.stdout.splitlines()[0] == 'ARGS ' + '|'.join(expected)
