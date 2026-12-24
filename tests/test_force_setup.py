"""``--force-setup`` empties the database without Flask, on a scratch database."""
import os
import subprocess
import sys
from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import make_url

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture
def scratch_url(app):
    server = make_url(app.config['SQLALCHEMY_DATABASE_URI'])
    name = f'oneirodex_test_reset_{uuid4().hex[:8]}'
    admin = create_engine(server, isolation_level='AUTOCOMMIT')
    try:
        with admin.connect() as conn:
            conn.execute(text(f'CREATE DATABASE {name}'))
        yield server.set(database=name).render_as_string(hide_password=False)
        with admin.connect() as conn:
            conn.execute(text(f'DROP DATABASE {name} WITH (FORCE)'))
    finally:
        admin.dispose()


def _reset(url):
    # A production install has no Flask: make any import of it fail.
    code = (
        "import runpy, sys\n"
        "for name in ('flask', 'flask_sqlalchemy', 'flask_login', 'flask_wtf'):\n"
        "    sys.modules[name] = None\n"
        "runpy.run_module('oneirodex.utils.force_setup', run_name='__main__')\n"
    )
    return subprocess.run(
        [sys.executable, '-c', code], cwd=ROOT, capture_output=True, text=True, timeout=60,
        env={**os.environ, 'DATABASE_URL': url, 'SECRET_KEY': 'synthetic-reset-key'},
    )


def test_reset_leaves_an_empty_database_for_the_next_start(scratch_url):
    engine = create_engine(scratch_url)
    try:
        with engine.begin() as conn:
            conn.execute(text("CREATE TYPE mood AS ENUM ('a', 'b')"))
            conn.execute(text('CREATE TABLE alembic_version (version_num varchar(32))'))
            conn.execute(text('CREATE TABLE "Odd Name" (id serial PRIMARY KEY, m mood)'))
            conn.execute(text('CREATE TABLE child (id int REFERENCES "Odd Name"(id))'))
        run = _reset(scratch_url)
        assert run.returncode == 0, run.stderr
        assert '3 tables dropped' in run.stdout
        assert inspect(engine).get_table_names() == []
        with engine.connect() as conn:
            assert conn.execute(text("SELECT count(*) FROM pg_type WHERE typname = 'mood'")).scalar() == 0
    finally:
        engine.dispose()


def test_a_failed_reset_exits_with_an_error_and_hides_the_password():
    run = _reset('postgresql://nobody:hidden-canary@127.0.0.1:1/none')
    assert run.returncode == 1
    assert 'nothing was changed' in run.stderr
    assert 'hidden-canary' not in run.stdout + run.stderr
