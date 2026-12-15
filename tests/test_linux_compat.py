"""Linux / Steam Deck compatibility chip data (INSP-11)."""

from uuid import uuid4

import pytest

from oneirodex.models import Game, Library, User
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import linux_compat as lc
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse

PROTON = {'tier': 'gold', 'total': 120, 'confidence': 'strong', 'trendingTier': 'platinum'}
DECK = {'success': 1, 'results': {'appid': 620, 'resolved_category': 3}}


@pytest.fixture
def live(monkeypatch, tmp_path):
    monkeypatch.setenv('LINUX_COMPAT_CACHE_DIR', str(tmp_path))
    monkeypatch.setattr(lc, '_live_allowed', lambda: True)
    calls = []

    def fake_fetch(url, *, params=None, host_key):
        calls.append(host_key)
        if host_key == 'protondb':
            return dict(PROTON) if '/620.json' in url else None
        return dict(DECK) if params and params.get('nAppID') == '620' else None

    monkeypatch.setattr(lc, '_fetch_json', fake_fetch)
    return calls


def test_parsers_keep_only_known_values():
    assert lc.parse_protondb('1', {'tier': 'mystery'}) is None
    got = lc.parse_protondb('620', PROTON)
    assert got == {'tier': 'gold', 'url': 'https://www.protondb.com/app/620', 'reports': 120,
                   'confidence': 'strong', 'trending': 'platinum'}
    assert lc.parse_deck('620', DECK)['status'] == 'verified'
    assert lc.parse_deck('620', {'results': {'resolved_category': 0}}) is None
    assert lc.parse_deck('620', {'results': {}}) is None


def test_lookup_fetches_once_then_serves_cache(live):
    first = lc.lookup('620')
    assert first['protondb']['tier'] == 'gold' and first['deck']['status'] == 'verified'
    assert live == ['protondb', 'steam']
    assert lc.lookup(620)['deck']['status'] == 'verified'
    assert live == ['protondb', 'steam']  # cached


def test_stale_cache_refetches_and_miss_is_remembered(live):
    lc.lookup('620')
    later = lc.lookup('620', now=10**11)
    assert later is not None and len(live) == 4

    assert lc.lookup('999') is None
    assert lc.lookup('999') is None
    assert live.count('protondb') == 3  # the miss was cached


def test_no_fetch_under_pytest_and_bad_ids(monkeypatch, tmp_path):
    monkeypatch.setenv('LINUX_COMPAT_CACHE_DIR', str(tmp_path))

    def boom(*_a, **_k):
        raise AssertionError('no network in tests')

    monkeypatch.setattr(lc, '_fetch_json', boom)
    assert lc.lookup('620') is None
    assert lc.lookup('abc') is None
    assert lc.lookup(None) is None


def test_route_answers_for_visible_games(db_session, live):
    lib = Library(name=f'PcLib_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add(lib)
    db_session.flush()
    game = Game(uuid=str(uuid4()), name='Portal 2', library_uuid=lib.uuid, steam_app_id=620)
    bare = Game(uuid=str(uuid4()), name='No Steam', library_uuid=lib.uuid)
    db_session.add_all([game, bare])
    uid = str(uuid4())
    member = User(name=f'm_{uid[:8]}', email=f'm_{uid[:8]}@example.com', role='user',
                  user_id=uid, state=True)
    member.set_password('linux-compat-password')
    db_session.add(member)
    db_session.commit()
    client = JsonRoutesClient(build_harvest_member_routes, {'m': member})

    res = client.request('GET', f'/api/games/{game.uuid}/linux_compat', as_user='m')
    assert res.status_code == 200, res.text
    assert res.json()['linux_compat']['protondb']['tier'] == 'gold'
    bare_res = client.request('GET', f'/api/games/{bare.uuid}/linux_compat', as_user='m')
    assert bare_res.json()['linux_compat'] is None
    assert client.request('GET', f'/api/games/{uuid4()}/linux_compat', as_user='m').status_code == 404
