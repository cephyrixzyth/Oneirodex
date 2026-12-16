"""The one-time setup code a fresh install asks for before creating the first admin."""
from sqlalchemy import select

from oneirodex.models import GlobalSettings, User
from oneirodex.utils import setup_code
from tests.test_routes_setup import safe_cleanup_users_and_related


def _step1(client, **extra):
    return client.post('/api/setup/step', json={
        'step': 1, 'username': 'firstadmin', 'email': 'first@example.com',
        'password': 'longenough123', 'confirm_password': 'longenough123', **extra,
    })


def _stored_code(db_session):
    row = db_session.execute(select(GlobalSettings).order_by(GlobalSettings.id).limit(1)).scalars().first()
    return (row.settings or {}).get('setup_code') if row else None


def test_setup_state_creates_and_prints_a_code(client, db_session, monkeypatch, capsys):
    monkeypatch.setenv('ONEIRODEX_SETUP_CODE_REQUIRED', 'true')
    monkeypatch.delenv('ONEIRODEX_SETUP_CODE', raising=False)
    safe_cleanup_users_and_related(db_session)

    body = client.get('/api/setup/state').get_json()

    assert body['setup_code_required'] is True
    code = _stored_code(db_session)
    assert code and len(code) == 10
    assert setup_code.display(code) in capsys.readouterr().out
    # Every later read returns the same code instead of a new one.
    client.get('/api/setup/state')
    assert _stored_code(db_session) == code


def test_wrong_or_missing_code_does_not_create_an_admin(client, db_session, monkeypatch):
    monkeypatch.setenv('ONEIRODEX_SETUP_CODE_REQUIRED', 'true')
    monkeypatch.setenv('ONEIRODEX_SETUP_CODE', 'ABCDE-FGHJK')
    safe_cleanup_users_and_related(db_session)

    for attempt in ({}, {'setup_code': 'WRONG-CODE1'}):
        response = _step1(client, **attempt)
        assert response.status_code == 403, response.get_json()
    assert db_session.execute(select(User)).first() is None


def test_right_code_creates_the_admin_and_is_forgotten(client, db_session, monkeypatch):
    monkeypatch.setenv('ONEIRODEX_SETUP_CODE_REQUIRED', 'true')
    monkeypatch.delenv('ONEIRODEX_SETUP_CODE', raising=False)
    safe_cleanup_users_and_related(db_session)
    code = setup_code.ensure_code()

    # Case and the dash do not matter.
    response = _step1(client, setup_code=setup_code.display(code).lower())

    assert response.status_code == 200, response.get_json()
    assert db_session.execute(select(User).filter_by(name='firstadmin')).scalars().first() is not None
    assert _stored_code(db_session) is None
    assert setup_code.ensure_code() is None


def test_turning_the_check_off_skips_it(client, db_session, monkeypatch):
    monkeypatch.setenv('ONEIRODEX_SETUP_CODE_REQUIRED', 'false')
    safe_cleanup_users_and_related(db_session)

    assert client.get('/api/setup/state').get_json()['setup_code_required'] is False
    assert _step1(client).status_code == 200
