"""Copies of an admin's own GOG installers, against a stand-in for GOG."""
import hashlib
import json
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
import requests

from oneirodex.models import GogCopy, StoreAccount, User, UserOwnedTitle
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import gog_copies as gog
from oneirodex.utils import http_safe, store_ownership_gog
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse

CDN = 'https://cdn.gog.example/secure/'


class Answer:
    def __init__(self, body=b'', status=200, breaks_after=None):
        self.content, self.status_code, self.breaks_after = body, status, breaks_after

    def json(self):
        return json.loads(self.content)

    def raise_for_status(self):
        if self.status_code >= 400:
            raise requests.HTTPError(str(self.status_code))

    def iter_content(self, size):
        body = self.content if self.breaks_after is None else self.content[:self.breaks_after]
        for at in range(0, len(body), 1000):
            yield body[at:at + 1000]
        if self.breaks_after is not None:
            raise requests.ConnectionError('gone')

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


class Store:
    """One game with two installer files, an owned and a foreign add-on, and a manual without a sum."""

    def __init__(self):
        self.version = '1.0'
        self.files = {'en1installer0': ('setup_alpha_1.0.exe', b'A' * 9000), 'en1installer1': ('setup_alpha_1.0-1.bin', b'B' * 5000),
                      'addon': ('setup_addon.exe', b'C' * 700), 'foreign': ('setup_foreign.exe', b'D' * 700),
                      'manual': ('manual%20(en).pdf', b'E' * 300)}
        self.no_sum, self.breaks, self.asked, self.link = {'manual'}, [], [], None

    def installer(self, *ids, system='windows'):
        return {'os': system, 'language': 'en', 'language_full': 'English', 'version': self.version,
                'total_size': sum(len(self.files[key][1]) for key in ids),
                'files': [{'id': key, 'size': len(self.files[key][1]), 'downlink': f'{gog.API}products/1/downlink/{key}'}
                          for key in ids]}

    def product(self):
        return {'title': 'Alpha: The Game', 'downloads': {
            'installers': [self.installer('en1installer0', 'en1installer1')],
            'bonus_content': [{**self.installer('manual'), 'os': None}]},
            'expanded_dlcs': [{'id': 2, 'downloads': {'installers': [self.installer('addon')]}},
                              {'id': 3, 'downloads': {'installers': [self.installer('foreign')]}}]}

    def outbound(self, method, url, headers=None, **_):
        headers = headers or {}
        if url.startswith(CDN):
            assert 'Authorization' not in headers
            key = url.split('/')[-2]
            if key in self.no_sum:
                return Answer(status=404)
            body = self.files[key][1]
            return Answer(f'<file md5="{hashlib.md5(body).hexdigest()}" total_size="{len(body)}"/>'.encode())
        if '/downlink/' in url:
            assert headers['Authorization'] == 'Bearer token'
            key = url.rsplit('/', 1)[-1]
            base = f'{CDN}{key}/{self.files[key][0]}'
            return Answer(json.dumps({'downlink': self.link or f'{base}?sig=1', 'checksum': f'{base}.xml?sig=1'}).encode())
        return Answer(json.dumps(self.product()).encode())

    def request(self, method, url, headers=None, **_):
        assert 'Authorization' not in headers
        key, start = url.split('/')[-2], int(headers.get('Range', 'bytes=0-')[6:-1])
        self.asked.append((key, start))
        return Answer(self.files[key][1][start:], 206 if start else 200, self.breaks.pop(0) if self.breaks else None)


@pytest.fixture
def world(db_session, tmp_path, monkeypatch):
    store = Store()
    monkeypatch.setenv('ENABLE_GOG_COPIES', 'true')
    monkeypatch.setenv('GOG_COPIES_DIR', str(tmp_path))
    monkeypatch.setattr(gog, '_outbound', store.outbound)
    monkeypatch.setattr(gog, 'SPARE_SPACE', 0)
    monkeypatch.setattr(gog.time, 'sleep', lambda _s: None)
    monkeypatch.setattr(gog._patiently, '__defaults__', (lambda _s: None,))
    monkeypatch.setattr(http_safe, 'safe_request', store.request)
    monkeypatch.setattr(store_ownership_gog, '_refresh_gog_access', lambda *_: 'token')
    db_session.query(GogCopy).delete()
    people = {}
    for name, role in (('admin', 'admin'), ('member', 'user')):
        uid = str(uuid4())
        row = User(name=f'gc_{uid[:8]}', email=f'{uid[:8]}@example.com', role=role, user_id=uid, state=True)
        row.set_password('gog-copies-password')
        db_session.add(row)
        people[name] = row
    db_session.flush()
    me = people['admin'].id
    db_session.add(StoreAccount(user_id=me, store='gog'))
    for number, name in (('1', 'Alpha: The Game'), ('2', 'Alpha Add-on')):
        db_session.add(UserOwnedTitle(user_id=me, store='gog', external_app_id=number, name=name))
    db_session.commit()
    return JsonRoutesClient(build_harvest_member_routes, people), store, tmp_path / 'Alpha The Game', people['admin']


URL = '/api/admin/gog-copies'
PICK = {'product_id': '1', 'system': 'windows', 'language': 'en'}


def _ask(client, **more):
    answer = client.request('POST', URL, json={**PICK, **more}, as_user='admin')
    assert answer.status_code == 200, answer.text
    return answer.json()['copies'][0]


def _work():
    copy_id = gog.claim()
    gog.copy_one(copy_id)
    return gog.db.session.get(GogCopy, copy_id)


def test_a_copy_holds_the_owned_files_and_their_sums(world):
    client, store, place, _user = world
    offer = client.request('GET', f'{URL}/offer/1', as_user='admin').json()
    assert offer['installers'][0]['language_name'] == 'English' and offer['extras'] == 1
    assert _ask(client, extras=True)['status'] == 'waiting'
    row = _work()
    assert (row.status, row.error, row.version) == ('done', None, '1.0')
    assert sorted(item.name for item in place.iterdir()) == [
        'checksums.md5', 'manual (en).pdf', 'setup_addon.exe', 'setup_alpha_1.0-1.bin', 'setup_alpha_1.0.exe']
    assert (place / 'setup_alpha_1.0.exe').read_bytes() == b'A' * 9000
    assert f"{hashlib.md5(b'A' * 9000).hexdigest()} *setup_alpha_1.0.exe\n" in (place / 'checksums.md5').read_text()
    shown = client.request('GET', URL, as_user='admin').json()['copies'][0]
    assert shown['unchecked'] == 1 and shown['done_bytes'] == shown['total_bytes'] == 15000


def test_a_broken_connection_goes_on_where_it_stopped(world):
    client, store, place, _user = world
    store.breaks = [4000]
    _ask(client)
    assert _work().status == 'done'
    assert store.asked[:2] == [('en1installer0', 0), ('en1installer0', 4000)]
    assert (place / 'setup_alpha_1.0.exe').read_bytes() == b'A' * 9000


def test_a_damaged_file_never_gets_its_name(world, monkeypatch):
    client, store, place, _user = world
    _ask(client)
    monkeypatch.setattr(gog, '_sum_for', lambda link: ('0' * 32, 9000))
    row = _work()
    assert row.status == 'failed' and 'checksum' in row.error
    assert list(place.iterdir()) == []


def test_right_files_are_not_fetched_twice_and_a_new_version_is_only_announced(world, db_session):
    client, store, place, _user = world
    _ask(client)
    row = _work()
    fetched = len(store.asked)
    store.version, row.checked_at = '1.1', datetime.now(timezone.utc) - timedelta(days=2)
    store.files['en1installer0'] = ('setup_alpha_1.1.exe', b'F' * 9000)
    db_session.commit()
    gog.look_for_newer()
    assert row.newer == '1.1' and row.status == 'done' and len(store.asked) == fetched
    assert client.request('POST', f'{URL}/{row.id}', as_user='admin').status_code == 200
    row = _work()
    assert (row.version, row.newer) == ('1.1', None)
    assert store.asked[fetched:] == [('en1installer0', 0)]
    assert (place / 'setup_alpha_1.0.exe').exists() and (place / 'setup_alpha_1.1.exe').exists()


def test_taking_a_copy_off_the_list_stops_it_and_keeps_finished_files(world, db_session):
    client, store, place, _user = world
    _ask(client)
    copy_id = gog.claim()
    calls = []

    def stop():
        calls.append(1)
        if (place / 'setup_alpha_1.0.exe').exists():
            db_session.query(GogCopy).delete()
            db_session.commit()
        return False

    gog.copy_one(copy_id, stop)
    assert [item.name for item in place.iterdir()] == ['setup_alpha_1.0.exe']
    assert db_session.get(GogCopy, copy_id) is None


def test_a_stopped_server_takes_it_up_again(world, db_session):
    client, *_ = world
    _ask(client)
    copy_id = gog.claim()
    assert gog.claim() is None
    gog.copy_one(copy_id, lambda: True)
    row = db_session.get(GogCopy, copy_id)
    assert row.status == 'downloading'
    row.updated_at = datetime.now(timezone.utc) - timedelta(minutes=5)
    db_session.commit()
    assert gog.claim() == copy_id


@pytest.mark.parametrize('link', ['http://cdn.gog.example/en1installer0/a.exe', 'https://cdn.gog.example/en1installer0/'])
def test_odd_links_are_refused(world, link):
    client, store, place, _user = world
    store.link = link
    _ask(client)
    assert _work().status == 'failed'
    assert list(place.iterdir()) == []


def test_file_names_stay_in_their_folder():
    assert gog._file_name(f'{CDN}..%2F..%2Fetc%2Fpasswd') == 'passwd'
    assert gog._clean('../..') == ''
    with pytest.raises(gog.CopyError):
        gog._json('https://evil.example/products/1', 'token')


def test_who_may_and_when(world, monkeypatch):
    client, _store, _place, _user = world
    assert client.request('GET', URL, as_user='member').status_code == 403
    assert client.request('POST', URL, json={**PICK, 'product_id': '3'}, as_user='admin').status_code == 400
    assert client.request('POST', URL, json={**PICK, 'system': 'mac'}, as_user='admin').status_code == 400
    monkeypatch.setenv('ENABLE_GOG_COPIES', 'false')
    assert client.request('POST', URL, json=PICK, as_user='admin').status_code == 400
    body = client.request('GET', URL, as_user='admin').json()
    assert body['enabled'] is False and body['titles'] == []
    assert gog.start_gog_copies(None) is None
