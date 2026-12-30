"""Household voice: who may be in a room, what they get to know, and who drops out."""
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

import pytest

from oneirodex.models import (
    ChatChannel, ChatSpace, ChatSpaceMember, Game, Library, User, UserContentFilter, VoiceSeat,
)
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils.voice_rooms import children_allowed_in_lobby, user_may_join_room, voice_enabled
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse

pytestmark = pytest.mark.integration


def test_unidentified_user_is_denied_every_room():
    """No `id` means no access check can be resolved, so nothing is granted."""
    class Anonymous:
        role = 'child'

    assert user_may_join_room(Anonymous(), 'household:lobby') is False
    assert user_may_join_room(Anonymous(), 'adult:lounge') is False


class Child:
    id = 1
    role = 'child'


def test_child_blocked_from_adult_rooms():
    """Unrecognised room names are denied outright, not pattern-matched.

    The stub used to have no `id`, so it was rejected at the identity gate and
    the room rules below were never actually exercised — the test passed for
    the wrong reason until the household-lobby rule changed underneath it.
    """
    assert user_may_join_room(Child(), 'adult:lounge') is False
    assert user_may_join_room(Child(), 'admin-ops') is False


def test_children_are_kept_out_of_the_lobby_by_default():
    """Unchanged behaviour on upgrade: the setting defaults to off."""
    with patch('oneirodex.utils.voice_rooms.children_allowed_in_lobby', return_value=False):
        assert user_may_join_room(Child(), 'household:lobby') is False


def test_a_household_can_let_children_into_the_lobby():
    with patch('oneirodex.utils.voice_rooms.children_allowed_in_lobby', return_value=True):
        assert user_may_join_room(Child(), 'household:lobby') is True
        # Opting in only opens the lobby — nothing else loosens.
        assert user_may_join_room(Child(), 'adult:lounge') is False
        assert user_may_join_room(Child(), 'admin-ops') is False


def test_children_allowed_in_lobby_fails_closed():
    """No app context, or an unmigrated column, must not open the lobby."""
    assert children_allowed_in_lobby() is False


def test_adult_may_join_the_household_lobby():
    class Adult:
        id = 2
        role = 'user'

    assert user_may_join_room(Adult(), 'household:lobby') is True
    # Still denied everything it cannot resolve to a real check.
    assert user_may_join_room(Adult(), 'admin-ops') is False


def test_the_switch(monkeypatch):
    assert voice_enabled(config={'ENABLE_VOICE': True}) is True
    assert voice_enabled(config={'ENABLE_VOICE': False}) is False
    assert voice_enabled(config={}) is True


@pytest.fixture
def world(db_session, tmp_path):
    tag = uuid4().hex[:6]
    users = {}
    for name, role in (('ada', 'user'), ('bo', 'user'), ('kid', 'child')):
        users[name] = User(name=f'{name}_{tag}', email=f'{name}_{tag}@example.com', role=role,
                           user_id=str(uuid4()), state=True)
        users[name].set_password('voice-test-password')
    db_session.add_all(users.values())
    library = Library(name=f'NES {tag}', platform=LibraryPlatform.NES)
    db_session.add(library)
    db_session.flush()
    db_session.query(VoiceSeat).delete()
    db_session.add(UserContentFilter(user_id=users['kid'].id, filter_type='max_age', name='12'))
    game = Game(uuid=str(uuid4()), name=f'Game {tag}', library_uuid=library.uuid, full_disk_path=str(tmp_path / 'g.nes'))
    space = ChatSpace(name=f'Space {tag}', slug=f'space-{tag}', created_by_user_id=users['ada'].id, visibility='invite')
    db_session.add_all([game, space])
    db_session.flush()
    channel = ChatChannel(name='Voice', slug=f'voice-{tag}', kind='voice', space_id=space.id)
    db_session.add_all([channel, ChatSpaceMember(space_id=space.id, user_id=users['ada'].id)])
    db_session.commit()
    client = JsonRoutesClient(build_harvest_member_routes, users)

    def call(path, user='ada', **body):
        return client.request('POST', '/api/voice/' + path, as_user=user, json=body)
    return {'call': call, 'client': client, 'users': users, 'game': game, 'channel': channel, 'session': db_session}


def _in(world, user='ada', **body):
    answer = world['call']('join', user, **body)
    assert answer.status_code == 201, answer.text
    return answer.json()


def test_two_in_the_lobby_know_of_each_other_and_pass_notes_once(world):
    call = world['call']
    ada, bo = _in(world), _in(world, 'bo')
    assert ada['room'] == 'household:lobby'
    note = {'kind': 'offer', 'sdp': 'v=0'}
    answer = call('beat', seat=ada['seat'], sharing=True, notes=[
        {'to': bo['seat'], 'body': note}, {'to': 999_999, 'body': note}])
    assert answer.status_code == 200, answer.text
    seen = call('beat', 'bo', seat=bo['seat']).json()
    assert seen['notes'] == [{'from': ada['seat'], 'body': note}]
    assert [(row['talks'], row['sharing']) for row in seen['seats']] == [(True, True), (True, False)]
    assert call('beat', 'bo', seat=bo['seat']).json()['notes'] == []
    # Nobody speaks for a device that is not theirs.
    assert call('beat', 'bo', seat=ada['seat']).status_code == 404
    assert call('beat', 'bo', seat=bo['seat'], notes=[{'to': ada['seat'], 'body': {'sdp': 'x' * 30_000}}]).status_code == 400
    names = world['client'].request('GET', '/api/voice', as_user='ada').json()['people']
    assert names == [world['users']['ada'].name, world['users']['bo'].name]
    assert call('leave', seat=ada['seat']).status_code == 200
    assert len(call('beat', 'bo', seat=bo['seat']).json()['seats']) == 1


def test_a_channel_is_for_its_space_and_a_party_for_who_may_see_the_game(world):
    call, channel = world['call'], f"voice:{world['channel'].id}"
    ada = _in(world, room=channel)
    assert call('join', 'bo', room=channel).status_code == 404
    look = world['client'].request('GET', f'/api/voice?room={channel}', as_user='bo').json()
    assert (look['room'], look['people']) == (None, [])
    party = f"household:party:{world['game'].uuid}"
    assert _in(world, 'bo', room=party)['room'] == party
    assert call('join', 'bo', room='household:party:' + str(uuid4())).status_code == 404
    # Out of the space is out of its room.
    world['session'].query(ChatSpaceMember).filter_by(user_id=world['users']['ada'].id).delete()
    world['session'].commit()
    assert call('beat', seat=ada['seat']).status_code == 404


def test_children_talk_but_share_and_watch_no_screens(world):
    with patch('oneirodex.utils.voice_rooms.children_allowed_in_lobby', return_value=False):
        assert world['call']('join', 'kid').status_code == 404
    with patch('oneirodex.utils.voice_rooms.children_allowed_in_lobby', return_value=True):
        ada, kid = _in(world), _in(world, 'kid')
        row = world['call']('beat', 'kid', seat=kid['seat'], sharing=True).json()['seats'][1]
        assert (row['talks'], row['may_share'], row['sharing'], row['may_watch']) == (True, False, False, False)
        # The switch goes back: out with the next beat.
    with patch('oneirodex.utils.voice_rooms.children_allowed_in_lobby', return_value=False):
        assert world['call']('beat', 'kid', seat=kid['seat']).status_code == 404
    assert len(world['call']('beat', seat=ada['seat']).json()['seats']) == 1


def test_a_listener_sends_nothing(world):
    seat = _in(world, listening=True)['seat']
    row = world['call']('beat', seat=seat, sharing=True).json()['seats'][0]
    assert (row['talks'], row['muted'], row['may_share'], row['sharing']) == (False, True, False, False)


def test_one_device_at_a_time_and_quiet_ones_are_gone(world):
    first = _in(world)['seat']
    second = _in(world, room=f"voice:{world['channel'].id}")['seat']
    assert world['call']('beat', seat=first).status_code == 404
    row = world['session'].get(VoiceSeat, second)
    row.seen_at = row.seen_at - timedelta(minutes=3)
    world['session'].commit()
    _in(world, 'bo')
    assert world['call']('beat', seat=second).status_code == 404


def test_a_full_room(world, monkeypatch):
    monkeypatch.setattr('oneirodex.utils.voice_rooms.MOST_SEATS', 1)
    _in(world)
    assert world['call']('join', 'bo').status_code == 400


def test_turned_off(world):
    world['client'].flask_app.config['ENABLE_VOICE'] = False
    assert world['client'].request('GET', '/api/voice', as_user='ada').json()['enabled'] is False
    assert world['call']('join').status_code == 403
