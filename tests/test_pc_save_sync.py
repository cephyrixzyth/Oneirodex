"""Cross-device PC save sync (INSP-1)."""

import io
import zipfile
from uuid import uuid4

import pytest

from oneirodex.models import Game, Library, User
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import pc_save_sync as sync
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


def _zip(files: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as archive:
        for name, data in files.items():
            archive.writestr(name, data)
    return buf.getvalue()


@pytest.fixture
def setup(db_session, tmp_path, monkeypatch):
    monkeypatch.setenv('PC_SAVES_DIR', str(tmp_path / 'saves'))
    lib = Library(name=f'SaveLib_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add(lib)
    db_session.flush()
    game = Game(uuid=str(uuid4()), name='Save Game', library_uuid=lib.uuid)
    db_session.add(game)
    uid = str(uuid4())
    me = User(name=f'save_{uid[:8]}', email=f'save_{uid[:8]}@example.com', role='user',
              user_id=uid, state=True)
    me.set_password('save-test-password')
    db_session.add(me)
    db_session.commit()
    return JsonRoutesClient(build_harvest_member_routes, {'me': me}), me, game


def _upload(client, game, data, parent=None, force=False, device='Desk PC'):
    headers = {'Content-Type': 'application/zip', 'X-Device-Name': device}
    if parent is not None:
        headers['X-Parent-Revision'] = str(parent)
    if force:
        headers['X-Force'] = '1'
    return client.request('POST', f'/api/games/{game.uuid}/pc_saves', as_user='me',
                          content=data, headers=headers)


def test_upload_conflict_force_and_download(setup):
    client, _me, game = setup
    first = _zip({'abc123/slot1.sav': b'one'})
    res = _upload(client, game, first)
    assert res.status_code == 201, res.text
    assert res.json()['snapshot']['revision'] == 1

    # Same bytes again: nothing new.
    res = _upload(client, game, first, parent=1)
    assert res.status_code == 200 and res.json()['unchanged'] is True

    # The laptop syncs from revision 1 and uploads revision 2.
    assert _upload(client, game, _zip({'abc123/slot1.sav': b'two'}), parent=1,
                   device='Laptop').status_code == 201
    # The desk PC still thinks revision 1 is newest: conflict, with the head.
    res = _upload(client, game, _zip({'abc123/slot1.sav': b'three'}), parent=1)
    assert res.status_code == 409
    assert res.json()['detail']['head']['device_name'] == 'Laptop'
    # The member keeps the desk PC's copy.
    res = _upload(client, game, _zip({'abc123/slot1.sav': b'three'}), parent=1, force=True)
    assert res.status_code == 201
    assert res.json()['snapshot']['revision'] == 3

    listing = client.request('GET', f'/api/games/{game.uuid}/pc_saves', as_user='me').json()
    assert [r['revision'] for r in listing['revisions']] == [3, 2, 1]
    res = client.request('GET', f'/api/games/{game.uuid}/pc_saves/2/archive', as_user='me')
    assert res.status_code == 200
    with zipfile.ZipFile(io.BytesIO(res.content)) as archive:
        assert archive.read('abc123/slot1.sav') == b'two'


@pytest.mark.parametrize('name', ['../evil.sav', '/abs.sav', 'C:/x.sav', 'a/../../b'])
def test_unsafe_names_are_refused(name):
    with pytest.raises(sync.SaveSyncError, match='unsafe'):
        sync.validate_archive(_zip({name: b'x'}))


def test_not_a_zip_and_too_big(setup, monkeypatch):
    client, _me, game = setup
    assert _upload(client, game, b'not a zip').status_code == 400
    monkeypatch.setenv('PC_SAVE_MAX_MB', '1')
    with pytest.raises(sync.SaveSyncError):
        sync.validate_archive(_zip({'a/b': b'0' * (1024 * 1024 + 10)}))


def test_retention_keeps_the_newest(setup, monkeypatch):
    client, me, game = setup
    monkeypatch.setattr(sync, 'KEEP_REVISIONS', 2)
    for n in range(4):
        sync.store_snapshot(me.id, game.uuid, _zip({'k/f': str(n).encode()}),
                            parent_revision=n or None, device_name='PC')
    listing = sync.list_snapshots(me.id, game.uuid)
    assert [r['revision'] for r in listing['revisions']] == [4, 3]
    with pytest.raises(sync.SaveSyncError):
        sync.archive_file(me.id, game.uuid, 1)


def test_account_deletion_removes_save_archives(setup, db_session, tmp_path):
    from oneirodex.utils.user_deletion import delete_user_account

    client, me, game = setup
    assert _upload(client, game, _zip({'k/a.sav': b'1'})).status_code == 201
    archive = tmp_path / 'saves' / str(me.id) / game.uuid / '1.zip'
    assert archive.is_file()
    assert delete_user_account(db_session, db_session.get(User, me.id)) == 0
    assert not archive.exists()
