"""The /api/widget numbers for homelab dashboards, read with an API token."""
from uuid import uuid4

from oneirodex.models import Game, GameRequest, Library
from oneirodex.platform import LibraryPlatform
from oneirodex.utils.api_tokens import TOKEN_SCOPE_PRESETS, generate_api_token
from tests.test_routes_setup import admin_user  # noqa: F401 - fixture


def test_widget_answers_a_read_token(client, db_session, admin_user):  # noqa: F811
    lib = Library(name=f'W_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES)
    db_session.add(lib)
    db_session.commit()
    db_session.add_all([Game(uuid=str(uuid4()), name=f'G{i}', library_uuid=lib.uuid) for i in range(3)])
    db_session.add(GameRequest(user_id=admin_user.id, title='Please add', status='pending'))
    db_session.commit()
    assert TOKEN_SCOPE_PRESETS['widget']['scopes'] == ['read:library']
    _row, raw = generate_api_token(admin_user, 'homepage', ['read:library'])

    resp = client.get('/api/widget', headers={'Authorization': f'Bearer {raw}'})
    assert resp.status_code == 200, resp.data
    data = resp.get_json()
    assert data['games'] >= 3 and data['libraries'] >= 1 and data['systems'] >= 1
    assert data['pending_requests'] >= 1
    assert data['scan_running'] in (True, False)
    assert 'members' in data and 'household_hours_this_week' in data


def test_widget_needs_a_token(client):
    assert client.get('/api/widget').status_code in (302, 401, 403)
