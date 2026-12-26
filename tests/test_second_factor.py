"""Two-factor sign-in and passkeys, with a software authenticator."""
import asyncio
import hashlib
import json
import os
import struct
from uuid import uuid4

import httpx
import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import FastAPI
from fido2 import cbor
from fido2.cose import ES256
from fido2.utils import websafe_decode, websafe_encode
from flask import Flask
from flask_login import LoginManager

from oneirodex.models import User, UserSecondFactor
from oneirodex.runtime_native.auth_form_posts import create_auth_form_post_router
from oneirodex.runtime_native.auth_login import mount_auth_login_routes
from oneirodex.runtime_native.second_factor import mount_second_factor_routes
from oneirodex.utils import login_rate_limit
from oneirodex.utils import second_factor as factor
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse

PASSWORD = 'second-factor-password'
ORIGIN = 'https://games.example.org'


@pytest.fixture
def world(db_session, monkeypatch):
    login_rate_limit.reset_for_tests()
    people = {}
    for name, role in (('mira', 'user'), ('boss', 'admin')):
        uid = str(uuid4())
        row = User(name=f'{name}_{uid[:8]}', email=f'{uid[:8]}@example.com', role=role, user_id=uid,
                   state=True, is_email_verified=True)
        row.set_password(PASSWORD)
        db_session.add(row)
        people[name] = row
    db_session.commit()
    clock = {'now': 1_800_000_000.0}
    monkeypatch.setattr(factor.time, 'time', lambda: clock['now'])
    yield people, clock
    login_rate_limit.reset_for_tests()


class Browser:
    """Keeps its cookies between requests, as a browser does."""

    def __init__(self, db_session, origin=ORIGIN):
        flask_app = Flask('second-factor-test')
        flask_app.config.update(SECRET_KEY='second-factor-test', SESSION_PROTECTION='none', TESTING=True,
                                WTF_CSRF_ENABLED=False)

        def load(identity):
            return db_session.get(User, int(str(identity).split(':', 1)[0]))

        manager = LoginManager(flask_app)
        manager.login_view = 'login.login'
        manager.user_loader(load)
        flask_app.add_url_rule('/login', endpoint='login.login', view_func=lambda: 'login')
        kwargs = {'find_user': load, 'find_token': lambda _prefix: None, 'load_user_id': load,
                  'commit_token_touch': lambda _token: None, 'login_manager': manager}
        self.app, self.origin, self.cookies = FastAPI(), origin, httpx.Cookies()
        mount_auth_login_routes(self.app, flask_app, **kwargs)
        mount_second_factor_routes(self.app, flask_app, **kwargs)
        self.app.include_router(create_auth_form_post_router(flask_app, **kwargs))

    def call(self, method, path, body=None, **extra):
        async def go():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url=self.origin,
                                         cookies=self.cookies) as client:
                answer = await client.request(method, path, headers={'Origin': self.origin},
                                              **({'json': body} if body is not None else {}), **extra)
                self.cookies = client.cookies
                return answer
        return asyncio.run(go())

    def post(self, path, body=None):
        return self.call('POST', path, body or {})

    def login(self, user, password=PASSWORD):
        return self.post('/api/auth/login', {'username': user.name, 'password': password})

    def signed_in(self):
        return self.call('GET', '/api/me/security').status_code == 200


def turn_on(browser, clock):
    begun = browser.post('/api/me/security/start', {'password': PASSWORD}).json()
    import base64

    secret = base64.b32decode(begun['secret'])
    done = browser.post('/api/me/security/confirm', {'code': now_code(secret, clock)})
    assert done.status_code == 200, done.text
    clock['now'] += 60
    return secret, done.json()['recovery_codes'], begun


def now_code(secret, clock):
    return factor.code_at(secret, int(clock['now'] // 30))


def test_codes_match_the_published_vectors():
    # RFC 6238, appendix B, cut to six digits.
    for moment, expected in ((59, '287082'), (1111111109, '081804'), (20000000000, '353130')):
        assert factor.code_at(b'12345678901234567890', moment // 30) == expected


def test_a_code_is_needed_after_the_password_and_works_once(world, db_session):
    people, clock = world
    browser = Browser(db_session)
    assert 'next_url' in browser.login(people['mira']).json()
    secret, codes, begun = turn_on(browser, clock)
    assert begun['qr'].startswith('data:image/svg+xml')
    assert len(codes) == 10
    stored = db_session.get(UserSecondFactor, people['mira'].id)
    assert begun['secret'] not in stored.secret and codes[0].replace('-', '') not in json.dumps(stored.recovery)

    other = Browser(db_session)
    first = other.login(people['mira']).json()
    assert first['second_factor'] is True and 'next_url' not in first
    assert not other.signed_in()
    assert other.post('/api/auth/second-factor', {'code': '000000'}).status_code == 401
    code = now_code(secret, clock)
    assert other.post('/api/auth/second-factor', {'code': f'{code[:3]} {code[3:]}'}).json()['next_url']
    assert other.signed_in()

    again = Browser(db_session)
    again.login(people['mira'])
    assert again.post('/api/auth/second-factor', {'code': code}).status_code == 401
    assert again.post('/api/auth/second-factor', {'code': codes[0]}).status_code == 200
    assert again.call('GET', '/api/me/security').json()['recovery_codes_left'] == 9
    last = Browser(db_session)
    last.login(people['mira'])
    assert last.post('/api/auth/second-factor', {'code': codes[0]}).status_code == 401


def test_the_code_step_cannot_be_reached_without_the_password(world, db_session):
    people, clock = world
    browser = Browser(db_session)
    browser.login(people['mira'])
    secret, codes, _ = turn_on(browser, clock)
    stranger = Browser(db_session)
    assert stranger.post('/api/auth/second-factor', {'code': codes[0]}).status_code == 401
    assert stranger.login(people['mira'], 'wrong-password').status_code == 401
    assert stranger.post('/api/auth/second-factor', {'code': codes[0]}).status_code == 401
    slow = Browser(db_session)
    slow.login(people['mira'])
    clock['now'] += factor.PENDING_SECONDS + 1
    assert slow.post('/api/auth/second-factor', {'code': now_code(secret, clock)}).status_code == 401


def test_guessing_codes_is_paused_for_the_account(world, db_session):
    people, clock = world
    browser = Browser(db_session)
    browser.login(people['mira'])
    secret, _codes, _ = turn_on(browser, clock)
    statuses = []
    for _ in range(12):
        guesser = Browser(db_session)
        guesser.login(people['mira'])
        statuses.append(guesser.post('/api/auth/second-factor', {'code': '123456'}).status_code)
    assert statuses[0] == 401 and statuses[-1] == 429
    guesser.login(people['mira'])
    assert guesser.post('/api/auth/second-factor', {'code': now_code(secret, clock)}).status_code == 429


def test_the_plain_form_goes_to_the_code_step(world, db_session):
    people, clock = world
    browser = Browser(db_session)
    browser.login(people['mira'])
    secret, _codes, _ = turn_on(browser, clock)
    plain = Browser(db_session)
    answer = plain.call('POST', '/login?next=/library', data={'username': people['mira'].name, 'password': PASSWORD})
    assert answer.status_code == 302
    assert answer.headers['location'] == '/login?step=code&next=%2Flibrary'
    assert not plain.signed_in()
    done = plain.post('/api/auth/second-factor?next=/library', {'code': now_code(secret, clock)})
    assert done.json()['next_url'] == '/library'


def test_changes_need_the_password_and_setup_needs_a_working_code(world, db_session):
    people, clock = world
    browser = Browser(db_session)
    browser.login(people['mira'])
    assert browser.post('/api/me/security/start', {'password': 'nope'}).status_code == 422
    browser.post('/api/me/security/start', {'password': PASSWORD})
    assert browser.post('/api/me/security/confirm', {'code': '000000'}).status_code == 422
    assert not factor.is_on(people['mira'].id)
    # Half set up does not change signing in.
    assert 'next_url' in Browser(db_session).login(people['mira']).json()
    _secret, codes, _ = turn_on(browser, clock)
    assert browser.post('/api/me/security/start', {'password': PASSWORD}).status_code == 409
    fresh = browser.post('/api/me/security/recovery-codes', {'password': PASSWORD}).json()['recovery_codes']
    assert not set(fresh) & set(codes)
    assert browser.post('/api/me/security/off', {}).status_code == 422
    assert browser.post('/api/me/security/off', {'password': PASSWORD}).status_code == 200
    assert 'next_url' in Browser(db_session).login(people['mira']).json()


def test_a_changed_secret_key_leaves_the_recovery_codes(world):
    people, clock = world
    user = people['mira']
    begun = factor.begin(user, {'SECRET_KEY': 'old'})
    import base64

    secret = base64.b32decode(begun['secret'])
    codes = factor.confirm(user, {'SECRET_KEY': 'old'}, now_code(secret, clock))
    clock['now'] += 60
    assert factor.check(user.id, {'SECRET_KEY': 'new'}, now_code(secret, clock)) is None
    assert factor.check(user.id, {'SECRET_KEY': 'new', 'SECRET_KEY_FALLBACKS': ['old']},
                        now_code(secret, clock)) == 'code'
    assert factor.check(user.id, {'SECRET_KEY': 'new'}, codes[3].upper()) == 'recovery'


class Authenticator:
    """Just enough of a passkey device: one P-256 key and a counter."""

    def __init__(self):
        self.key, self.key_id, self.counter = ec.generate_private_key(ec.SECP256R1()), os.urandom(32), 0
        self.flags = 0x05  # person present and checked

    def _client_data(self, kind, options, origin):
        return json.dumps({'type': kind, 'challenge': options['challenge'], 'origin': origin,
                           'crossOrigin': False}).encode()

    def _auth_data(self, rp_id, flags):
        self.counter += 1
        return hashlib.sha256(rp_id.encode()).digest() + struct.pack('>BI', flags, self.counter)

    def create(self, options, origin=ORIGIN):
        options = options['publicKey']
        self.handle, self.rp_id = options['user']['id'], options['rp']['id']
        cose = cbor.encode(dict(ES256.from_cryptography_key(self.key.public_key())))
        data = self._auth_data(self.rp_id, self.flags | 0x40) + bytes(16) + struct.pack('>H', 32) + self.key_id + cose
        client = self._client_data('webauthn.create', options, origin)
        return {'id': websafe_encode(self.key_id), 'rawId': websafe_encode(self.key_id), 'type': 'public-key',
                'response': {'clientDataJSON': websafe_encode(client), 'attestationObject': websafe_encode(
                    cbor.encode({'fmt': 'none', 'attStmt': {}, 'authData': data}))}}

    def get(self, options, origin=ORIGIN, rp_id=None):
        options = options['publicKey']
        assert options['userVerification'] == 'required'
        data = self._auth_data(rp_id or self.rp_id, self.flags)
        client = self._client_data('webauthn.get', options, origin)
        signature = self.key.sign(data + hashlib.sha256(client).digest(), ec.ECDSA(hashes.SHA256()))
        return {'id': websafe_encode(self.key_id), 'rawId': websafe_encode(self.key_id), 'type': 'public-key',
                'response': {'clientDataJSON': websafe_encode(client), 'authenticatorData': websafe_encode(data),
                             'signature': websafe_encode(signature), 'userHandle': self.handle}}


def add_passkey(browser, device, name='Phone'):
    options = browser.post('/api/me/security/passkey-options', {'password': PASSWORD}).json()
    return browser.post('/api/me/security/passkey', {'credential': device.create(options), 'name': name})


def sign_in(browser, device, **changes):
    return browser.post('/api/auth/passkey', device.get(browser.post('/api/auth/passkey/options').json(), **changes))


def test_a_passkey_signs_in_without_password_or_code(world, db_session):
    people, clock = world
    browser = Browser(db_session)
    browser.login(people['mira'])
    turn_on(browser, clock)
    device = Authenticator()
    added = add_passkey(browser, device)
    assert added.status_code == 201, added.text
    assert [row['name'] for row in added.json()['passkeys']] == ['Phone']
    assert websafe_decode(device.handle).decode() == people['mira'].user_id

    visitor = Browser(db_session)
    assert sign_in(visitor, device).json()['next_url']
    assert visitor.signed_in()
    row = visitor.call('GET', '/api/me/security').json()['passkeys'][0]
    assert row['last_used_at']
    assert visitor.call('DELETE', f"/api/me/security/passkeys/{row['id']}").json()['passkeys'] == []
    assert sign_in(Browser(db_session), device).status_code == 401


def test_bad_passkey_answers_are_refused(world, db_session):
    people, _clock = world
    browser = Browser(db_session)
    browser.login(people['mira'])
    device = Authenticator()
    assert add_passkey(browser, device).status_code == 201
    assert add_passkey(browser, device).status_code == 409

    # A look-alike site, relaying.
    evil = 'https://games.example.org.evil.test'
    assert sign_in(Browser(db_session), device, origin=evil).status_code == 401
    assert sign_in(Browser(db_session, evil), device, origin=evil).status_code == 401
    # The same answer twice, and an answer nobody asked for.
    visitor = Browser(db_session)
    answer = device.get(visitor.post('/api/auth/passkey/options').json())
    assert Browser(db_session).post('/api/auth/passkey', answer).status_code == 401
    assert visitor.post('/api/auth/passkey', answer).status_code == 200
    # A copied key whose counter is behind, and a device that did not check the person.
    device.counter = 0
    assert sign_in(Browser(db_session), device).status_code == 401
    device.counter, device.flags = 50, 0x01
    assert sign_in(Browser(db_session), device).status_code == 401
    device.flags = 0x05
    # Someone else's key for this id.
    device.key = ec.generate_private_key(ec.SECP256R1())
    assert sign_in(Browser(db_session), device).status_code == 401
    assert Browser(db_session).post('/api/auth/passkey', {'id': 'x'}).status_code == 401


def test_a_banned_member_cannot_use_a_passkey(world, db_session):
    people, _clock = world
    browser = Browser(db_session)
    browser.login(people['mira'])
    device = Authenticator()
    add_passkey(browser, device)
    people['mira'].state = False
    db_session.commit()
    visitor = Browser(db_session)
    assert sign_in(visitor, device).status_code == 403
    assert not visitor.signed_in()


@pytest.mark.parametrize(('origin', 'host'), [
    ('https://games.example.org', 'games.example.org'), ('https://games.example.org:8443', 'games.example.org'),
    ('http://localhost:5006', 'localhost'), ('http://games.example.org', None), ('https://192.168.1.20', None),
    ('https://[fd00::1]:8443', None), ('', None), (None, None), ('null', None),
])
def test_where_passkeys_can_work(origin, host):
    assert factor.passkey_host(origin) == host


def test_an_admin_lets_a_locked_out_member_back_in(world, db_session):
    people, clock = world
    browser = Browser(db_session)
    browser.login(people['mira'])
    turn_on(browser, clock)
    add_passkey(browser, Authenticator())
    path = f"/api/admin/users/{people['mira'].id}/second-factor"
    assert browser.call('DELETE', path).status_code == 403
    boss = Browser(db_session)
    boss.login(people['boss'])
    assert boss.call('DELETE', path).json()['passkeys_removed'] == 1
    assert 'next_url' in Browser(db_session).login(people['mira']).json()


def test_nothing_pending_is_left_in_the_session(world, db_session):
    people, clock = world
    browser = Browser(db_session)
    browser.login(people['mira'])
    secret, _codes, _ = turn_on(browser, clock)
    visitor = Browser(db_session)
    visitor.login(people['mira'])
    visitor.post('/api/auth/second-factor', {'code': now_code(secret, clock)})
    from oneirodex.runtime_native.session_compat import load_session_cookie

    data = load_session_cookie(visitor.cookies.get('session'), 'second-factor-test', max_age=10**9)
    assert '_user_id' in data and not {'_second_factor', '_passkey'} & set(data)
