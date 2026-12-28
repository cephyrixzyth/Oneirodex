"""Two runs through one game, each with its own saves."""
import io
from pathlib import Path
from uuid import uuid4

import pytest
from werkzeug.datastructures import FileStorage

from oneirodex.models import Game, Library, User
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import emulator_saves as saves
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


@pytest.fixture
def world(db_session, tmp_path, monkeypatch):
    monkeypatch.setattr(saves, '_saves_root', lambda: str(tmp_path))
    monkeypatch.setattr(saves, 'save_sync_enabled', lambda: True)
    lib = Library(name=f'PT_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES)
    db_session.add(lib)
    db_session.flush()
    people = {}
    for name in ('me', 'them'):
        uid = str(uuid4())
        row = User(name=f'{name}_{uid[:8]}', email=f'{uid[:8]}@example.com', role='user', user_id=uid, state=True)
        row.set_password('playthrough-password')
        db_session.add(row)
        people[name] = row
    game = Game(uuid=str(uuid4()), name='Alpha', library_uuid=lib.uuid)
    db_session.add(game)
    db_session.commit()
    client = JsonRoutesClient(build_harvest_member_routes, people)
    return client, people['me'], game


def _put(user, game, slot, payload):
    saves.store_save(user_id=user.id, game_uuid=game.uuid, slot_name=slot,
                     file_storage=FileStorage(stream=io.BytesIO(payload), filename='x.srm'))


def _now(user, game):
    return {row.slot_name: saves.read_save_bytes(row) for row in saves.list_saves(user.id, game.uuid)}


def _runs(answer):
    assert answer.status_code in (200, 201), answer.text
    return {row['name']: row for row in answer.json()['playthroughs']}


def test_each_run_keeps_its_own_place(world):
    client, user, game = world
    url = f'/api/games/{game.uuid}/playthroughs'
    _put(user, game, 'cloud-sram', b'main battery')
    _put(user, game, 'qs-boss', b'named save')
    runs = _runs(client.request('POST', url, json={'name': 'No deaths'}, as_user='me'))
    assert {name: row['active'] for name, row in runs.items()} == {'First playthrough': False, 'No deaths': True}
    _put(user, game, 'cloud-sram', b'no deaths battery')
    _put(user, game, 'auto', b'no deaths place')

    first = f"{url}/{runs['First playthrough']['id']}"
    _runs(client.request('PUT', first, json={'active': True}, as_user='me'))
    assert _now(user, game) == {'cloud-sram': b'main battery', 'qs-boss': b'named save'}

    second = f"{url}/{runs['No deaths']['id']}"
    _runs(client.request('PUT', second, json={'active': True}, as_user='me'))
    assert _now(user, game) == {'cloud-sram': b'no deaths battery', 'auto': b'no deaths place',
                                'qs-boss': b'named save'}


def test_parked_saves_stay_out_of_sight_and_out_of_the_slot_limit(world):
    client, user, game = world
    for number in range(8):
        _put(user, game, f'qs-{number}', b's')
    _put(user, game, 'cloud-sram', b'battery')
    _put(user, game, 'auto', b'place')
    _runs(client.request('POST', f'/api/games/{game.uuid}/playthroughs', json={'name': 'Two'}, as_user='me'))
    assert len(saves.all_saves(user.id, game.uuid)) == 12
    assert len(saves.list_saves(user.id, game.uuid)) == 10
    assert saves.latest_state_by_game(user.id, [game.uuid])[game.uuid]['slot_name'] == 'auto'


def test_refusals(world):
    client, user, game = world
    url = f'/api/games/{game.uuid}/playthroughs'
    _put(user, game, 'cloud-sram', b'battery')
    runs = _runs(client.request('POST', url, json={'name': 'Two'}, as_user='me'))
    first, second = (f"{url}/{runs[name]['id']}" for name in ('First playthrough', 'Two'))
    assert client.request('POST', url, json={'name': ' two '}, as_user='me').status_code == 409
    assert client.request('POST', url, json={'name': ''}, as_user='me').status_code == 400
    assert client.request('DELETE', second, as_user='me').status_code == 409
    assert client.request('PUT', first, json={'active': True}, as_user='them').status_code == 404
    _runs(client.request('PUT', first, json={'pinned': True, 'name': 'Slow run'}, as_user='me'))
    assert client.request('DELETE', first, as_user='me').status_code == 409
    client.request('PUT', first, json={'pinned': False}, as_user='me')
    assert list(_runs(client.request('DELETE', first, as_user='me'))) == ['Two']
    assert [row.slot_name for row in saves.all_saves(user.id, game.uuid)] == ['cloud-sram']


@pytest.mark.parametrize('trouble', ['quota', 'slots', 'missing file'])
def test_a_switch_that_cannot_finish_changes_nothing(world, monkeypatch, trouble):
    client, user, game = world
    url = f'/api/games/{game.uuid}/playthroughs'
    _put(user, game, 'cloud-sram', b'first battery')
    _put(user, game, 'auto', b'first place')
    runs = _runs(client.request('POST', url, json={'name': 'Two'}, as_user='me'))
    _put(user, game, 'cloud-sram', b'second battery')
    saves.delete_save(user.id, game.uuid, 'auto')
    if trouble == 'quota':
        def full(user_id, incoming, *, freed=0):
            if incoming > len(b'second battery'):  # one save still fits, both together do not
                raise saves.SaveQuotaExceeded('full')
        monkeypatch.setattr(saves, 'require_room', full)
    elif trouble == 'slots':
        for number in range(9):
            _put(user, game, f'qs-{number}', b's')
    else:
        parked = f"{saves.PARKED_PREFIX}{runs['First playthrough']['id']}-auto"
        row = next(row for row in saves.all_saves(user.id, game.uuid) if row.slot_name == parked)
        Path(row.storage_path).unlink()
    before = _now(user, game)
    answer = client.request('PUT', f"{url}/{runs['First playthrough']['id']}", json={'active': True}, as_user='me')
    assert answer.status_code in (409, 413), answer.text
    assert _now(user, game) == before
    assert _runs(client.request('GET', url, as_user='me'))['Two']['active'] is True
