"""Game-server power through the Docker Engine API (INSP-16)."""

from uuid import uuid4

import pytest

from oneirodex.models import GameServer, User
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import game_server_power as power
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


class FakeDocker:
    def __init__(self, running=False):
        self.running = running
        self.calls = []

    def __call__(self, method, path, *, timeout=20.0):
        self.calls.append((method, path))
        if '/missing/' in path:
            return 404, {'message': 'No such container'}
        if method == 'POST':
            action = path.rsplit('/', 1)[-1].split('?', 1)[0]
            if action == 'start' and self.running:
                return 304, None
            self.running = action in ('start', 'restart')
            return 204, None
        return 200, {'State': {'Status': 'running' if self.running else 'exited',
                               'Running': self.running, 'StartedAt': '2026-12-15T00:00:00Z'}}


@pytest.fixture
def docker(monkeypatch):
    fake = FakeDocker()
    monkeypatch.setenv('GAME_SERVER_DOCKER_HOST', 'tcp://socket-proxy:2375')
    monkeypatch.setattr(power, '_call', fake)
    return fake


def test_container_refs_are_validated():
    assert power.valid_container_ref('valheim_1')
    assert not power.valid_container_ref('../etc')
    assert not power.valid_container_ref('a b')
    with pytest.raises(power.PowerError):
        power.power_container('valheim', 'kill')


def test_start_then_state(docker):
    state = power.power_container('valheim', 'start')
    assert state['running'] is True and state['state'] == 'running'
    assert docker.calls[0] == ('POST', '/containers/valheim/start?t=20')
    # Starting an already running container is a 304, not an error.
    assert power.power_container('valheim', 'start')['running'] is True


def test_missing_container_is_404(docker):
    with pytest.raises(power.PowerError) as err:
        power.container_state('missing')
    assert err.value.status == 404


def test_off_without_a_docker_host(monkeypatch):
    monkeypatch.delenv('GAME_SERVER_DOCKER_HOST', raising=False)
    assert power.power_available() is False


@pytest.fixture
def setup(db_session):
    def user(role):
        uid = str(uuid4())
        row = User(name=f'gs_{uid[:8]}', email=f'gs_{uid[:8]}@example.com', role=role,
                   user_id=uid, state=True)
        row.set_password('server-test-password')
        db_session.add(row)
        return row

    admin, member = user('admin'), user('user')
    server = GameServer(display_name='Valheim', connect_string='nas.local:2456',
                        container_id='valheim')
    db_session.add(server)
    db_session.commit()
    client = JsonRoutesClient(build_harvest_member_routes, {'admin': admin, 'member': member})
    return client, server


def test_admin_route_powers_the_container(setup, docker):
    client, server = setup
    res = client.request('GET', f'/api/game-servers/{server.uuid}/power', as_user='admin')
    assert res.status_code == 200, res.text
    assert res.json()['state'] == 'exited'
    res = client.request('POST', f'/api/game-servers/{server.uuid}/power', as_user='admin',
                         json={'action': 'start'})
    assert res.status_code == 200, res.text
    assert res.json()['running'] is True


def test_members_cannot_power_servers(setup, docker):
    client, server = setup
    res = client.request('POST', f'/api/game-servers/{server.uuid}/power', as_user='member',
                         json={'action': 'stop'})
    assert res.status_code == 403


def test_power_off_reports_unavailable(setup, monkeypatch):
    monkeypatch.delenv('GAME_SERVER_DOCKER_HOST', raising=False)
    client, server = setup
    res = client.request('GET', f'/api/game-servers/{server.uuid}/power', as_user='admin')
    assert res.json()['available'] is False
    res = client.request('POST', f'/api/game-servers/{server.uuid}/power', as_user='admin',
                         json={'action': 'start'})
    assert res.status_code == 503


def test_discover_is_admin_only_and_checks_the_subnet(setup, monkeypatch):
    from oneirodex.utils import a2s

    client = setup[0] if isinstance(setup, tuple) else setup
    seen = {}

    def fake_discover(subnet):
        seen['subnet'] = subnet
        a2s.scan_targets(subnet)
        return [{'host': '192.168.1.20', 'port': 27015, 'name': 'TF2'}]

    monkeypatch.setattr(a2s, 'discover', fake_discover)
    res = client.request('POST', '/api/game-servers/discover', as_user='admin',
                         json={'subnet': '192.168.1.0/24'})
    assert res.status_code == 200
    assert res.json()['servers'][0]['name'] == 'TF2'
    res = client.request('POST', '/api/game-servers/discover', as_user='admin',
                         json={'subnet': '8.8.8.0/24'})
    assert res.status_code == 400
    res = client.request('POST', '/api/game-servers/discover', as_user='member', json={})
    assert res.status_code == 403
