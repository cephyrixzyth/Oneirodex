"""Per-device play readiness beyond the browser."""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest

from oneirodex.models import ClientDevice, Game, Library, User
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


@pytest.fixture
def setup(db_session, tmp_path):
    lib = Library(name=f'RouteLib_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add(lib)
    db_session.flush()
    rom = tmp_path / 'game.zip'
    rom.write_bytes(b'x')
    present = Game(uuid=str(uuid4()), name='Present', library_uuid=lib.uuid,
                   full_disk_path=str(rom))
    gone = Game(uuid=str(uuid4()), name='Gone', library_uuid=lib.uuid,
                full_disk_path=str(tmp_path / 'missing.zip'))
    db_session.add_all([present, gone])
    uid = str(uuid4())
    me = User(name=f'route_{uid[:8]}', email=f'route_{uid[:8]}@example.com', role='user',
              user_id=uid, state=True)
    me.set_password('route-test-password')
    db_session.add(me)
    db_session.commit()
    return JsonRoutesClient(build_harvest_member_routes, {'me': me}), me, present, gone


def _routes(client, game):
    res = client.request('GET', f'/api/games/{game.uuid}/play_routes', as_user='me')
    assert res.status_code == 200, res.text
    return {route['device']: route for route in res.json()['routes']}


def test_routes_explain_files_companions_and_remote(db_session, setup, monkeypatch):
    client, me, present, gone = setup
    monkeypatch.setattr('oneirodex.utils.remote_play.member_remote_play_status',
                        lambda **_: {'enabled': False})
    routes = _routes(client, present)
    assert routes['download']['available'] is True
    assert routes['companion']['reason'] == 'no_companion'
    assert routes['remote']['reason'] == 'remote_disabled'

    db_session.add(ClientDevice(user_id=me.id, device_id='pc-1', device_kind='companion',
                                command_eligible=True, device_name='Den PC',
                                last_seen_at=datetime.now(timezone.utc) - timedelta(days=2)))
    db_session.commit()
    assert _routes(client, present)['companion']['reason'] == 'companion_offline'

    device = db_session.query(ClientDevice).filter_by(user_id=me.id).one()
    device.last_seen_at = datetime.now(timezone.utc)
    db_session.commit()
    monkeypatch.setattr('oneirodex.utils.remote_play.member_remote_play_status',
                        lambda **_: {'enabled': True, 'configured': True, 'host_label': 'Den'})
    routes = _routes(client, present)
    assert routes['companion']['available'] is True
    assert routes['companion']['device_names'] == ['Den PC']
    assert routes['remote'] == {**routes['remote'], 'available': True, 'host': 'Den'}

    missing = _routes(client, gone)
    assert missing['download']['reason'] == 'files_missing'
    assert missing['companion']['reason'] == 'files_missing'
