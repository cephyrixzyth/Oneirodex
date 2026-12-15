"""Short-code device pairing (INSP-12)."""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest

from oneirodex.models import ApiToken, DevicePairing, User
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import device_pairing as dp
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


@pytest.fixture
def setup(db_session):
    uid = str(uuid4())
    me = User(name=f'pair_{uid[:8]}', email=f'pair_{uid[:8]}@example.com', role='user',
              user_id=uid, state=True)
    me.set_password('pair-test-password')
    db_session.add(me)
    db_session.commit()
    return JsonRoutesClient(build_harvest_member_routes, {'me': me}), me


def test_codes_normalize_and_format():
    assert dp.normalize_code('abcd-2345') == 'ABCD2345'
    assert dp.normalize_code('O0I1 ab') == 'AB'  # ambiguous glyphs are not in the alphabet
    assert dp.format_code('ABCD2345') == 'ABCD-2345'


def test_full_flow_mints_one_token(setup, db_session):
    client, me = setup
    res = client.request('POST', '/api/pairing/start', json={'device_name': 'Living room TV'})
    assert res.status_code == 200, res.text
    started = res.json()
    assert len(dp.normalize_code(started['code'])) == 8
    assert started['approve_path'].startswith('/pair?code=')

    claim = {'pairing_id': started['pairing_id'], 'poll_secret': started['poll_secret']}
    assert client.request('POST', '/api/pairing/claim', json=claim).json()['status'] == 'pending'

    res = client.request('GET', f"/api/pairing/approve?code={started['code']}", as_user='me')
    assert res.json()['device_name'] == 'Living room TV'
    res = client.request('POST', '/api/pairing/approve', as_user='me',
                         json={'code': started['code'].lower()})
    assert res.status_code == 200, res.text

    res = client.request('POST', '/api/pairing/claim', json=claim)
    body = res.json()
    assert body['status'] == 'paired'
    assert body['token'].startswith('gt_')
    tokens = db_session.query(ApiToken).filter_by(user_id=me.id).all()
    assert [t.name for t in tokens] == ['Paired: Living room TV']
    assert set(tokens[0].scopes) == {'read:library', 'write:download', 'write:presence'}

    # The secret is shown once.
    assert client.request('POST', '/api/pairing/claim', json=claim).status_code == 409


def test_wrong_secret_and_expired_code(setup, db_session):
    client, _me = setup
    started = client.request('POST', '/api/pairing/start', json={'device_name': 'Deck'}).json()
    res = client.request('POST', '/api/pairing/claim',
                         json={'pairing_id': started['pairing_id'], 'poll_secret': 'nope'})
    assert res.status_code == 404
    row = db_session.query(DevicePairing).filter_by(pairing_id=started['pairing_id']).one()
    row.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    db_session.commit()
    res = client.request('POST', '/api/pairing/approve', as_user='me', json={'code': started['code']})
    assert res.status_code == 404


def test_approve_needs_sign_in(setup):
    client, _me = setup
    started = client.request('POST', '/api/pairing/start', json={}).json()
    res = client.request('POST', '/api/pairing/approve', json={'code': started['code']})
    assert res.status_code in (302, 400, 401)


def test_open_pairings_are_capped(setup, monkeypatch, db_session):
    client, _me = setup
    already_open = db_session.query(DevicePairing).filter(
        DevicePairing.status.in_(('pending', 'approved')),
        DevicePairing.expires_at > datetime.now(timezone.utc),
    ).count()
    monkeypatch.setattr(dp, 'MAX_OPEN', already_open + 1)
    assert client.request('POST', '/api/pairing/start', json={}).status_code == 200
    assert client.request('POST', '/api/pairing/start', json={}).status_code == 429


def test_anonymous_start_stops_reading_an_oversized_body(setup, db_session):
    client, _me = setup
    before = db_session.query(DevicePairing).count()

    async def chunks():
        for _ in range(64):
            yield b'x' * 1024

    # No Content-Length: the limit has to hold while the body streams in.
    res = client.request('POST', '/api/pairing/start', content=chunks())
    assert res.status_code == 413, res.text
    res = client.request('POST', '/api/pairing/start', content=b'{"device_name":"' + b'x' * 4096 + b'"}')
    assert res.status_code == 413, res.text
    assert db_session.query(DevicePairing).count() == before


def test_one_address_cannot_take_every_pairing_slot(setup):
    from oneirodex.utils import login_rate_limit

    client, _me = setup
    login_rate_limit.reset_for_tests()
    try:
        codes = [client.request('POST', '/api/pairing/start', json={}).status_code for _ in range(12)]
    finally:
        login_rate_limit.reset_for_tests()
    assert codes[:10] == [200] * 10
    assert codes[10:] == [429, 429]
