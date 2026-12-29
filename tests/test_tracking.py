"""Board games, money spent in games, repeating tasks, game night lists, the collage, and looks at other sites."""
import io
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from types import SimpleNamespace
from uuid import uuid4

import pytest
from PIL import Image

from oneirodex.models import (
    BoardGame, Game, GameRequest, Library, PlaySession, PrivateGame, RepeatingTask, User, UserGameCopy, UserGameProgress,
)
from oneirodex.platform import LibraryPlatform
from oneirodex.runtime_native.harvest_member import build_harvest_member_routes
from oneirodex.utils import collage, game_server_panel, night_items, repeating_tasks, speedrun_records, wish_prices
from oneirodex.utils.game_server_power import PowerError
from tests.fixtures.json_routes_client import JsonRoutesClient
from tests.fixtures.native_auth import persistent_login_store  # noqa: F401 -- autouse


@pytest.fixture
def world(db_session):
    def person(role='user'):
        uid = str(uuid4())
        row = User(name=f'trk_{uid[:8]}', email=f'{uid[:8]}@example.com', role=role, user_id=uid, state=True)
        row.set_password('tracking-password')
        db_session.add(row)
        db_session.flush()
        return row

    people = {'ann': person(), 'ben': person(), 'kid': person('child')}
    library = Library(name=f'TR_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES)
    db_session.add(library)
    db_session.flush()
    games = [Game(uuid=str(uuid4()), name=name, library_uuid=library.uuid, full_disk_path='/x', size=1)
             for name in ('Harbour Nights', 'Red Kites')]
    db_session.add_all(games)
    db_session.commit()
    client = JsonRoutesClient(build_harvest_member_routes, people)

    def call(method, path, body=None, who='ann', status=None):
        response = client.request(method, path, as_user=who, json=body)
        assert status is None or response.status_code == status, response.text
        return response

    return SimpleNamespace(call=call, games=games, **people)


def test_board_games_belong_to_one_member_and_are_seen_by_all(world, db_session):
    call, today = world.call, date.today().isoformat()
    made = call('POST', '/api/board-games', {'name': '  Quiet   Harbour ', 'min_players': 2, 'max_players': '4',
                                             'minutes': 60}, status=201).json()
    game = next(row for row in made['games'] if row['name'] == 'Quiet Harbour')
    path = f"/api/board-games/{game['id']}"
    assert (game['max_players'], game['mine'], game['plays']) == (4, True, 0)
    seen = next(row for row in call('GET', '/api/board-games', who='ben').json()['games'] if row['id'] == game['id'])
    assert seen['owner'] == world.ann.name and not seen['can_change']
    assert call('PUT', path, {'name': 'Mine now'}, who='ben').status_code == 400
    assert call('PUT', path, {'min_players': 9}).status_code == 400
    assert call('PUT', path, {'minutes': 'long'}).status_code == 400
    assert call('GET', '/api/board-games', who='kid').status_code == 403

    # Anybody at home writes a play down; its writer and the game's owner may take it back.
    after = call('POST', f'{path}/plays', {'played_on': today, 'players': [
        {'name': 'Ann', 'score': '12', 'won': True}, {'name': 'Ben', 'score': '9'}, {'name': ' '}]},
        who='ben', status=201).json()
    assert after['players'] == [{'name': 'Ann', 'plays': 1, 'wins': 1}, {'name': 'Ben', 'plays': 1, 'wins': 0}]
    assert call('POST', f'{path}/plays', {'played_on': '2999-01-01'}).status_code == 400
    play = after['plays'][0]['id']
    assert call('DELETE', f'/api/board-game-plays/{play}', status=200).json()['plays'] == []
    assert call('DELETE', path, status=200) and db_session.get(BoardGame, game['id']) is None


def test_a_collection_file_is_shown_before_it_is_taken_in(world):
    call = world.call
    call('POST', '/api/board-games', {'name': 'Old Friend'}, status=201)
    sheet = ('"objectname","own","numplays","yearpublished","minplayers","maxplayers","playingtime"\n'
             '"Old Friend","1","3","1990","2","4","30"\n"Sea of Cards","1","5","2001","1","5","45"\n'
             '"Only Wished","0","0","2010","2","2","20"\n"Hill Fort","1","2","2015","0","6","90"\n')
    seen = call('POST', '/api/board-games/sheet', {'text': sheet}).json()
    assert (seen['games'], seen['known'], seen['applied']) == (['Sea of Cards', 'Hill Fort'], 1, False)
    assert call('POST', '/api/board-games/sheet', {'text': sheet, 'apply': True}).json()['applied'] is True
    rows = {row['name']: row for row in call('GET', '/api/board-games').json()['games'] if row['mine']}
    assert rows['Sea of Cards']['plays'] == 5 and rows['Hill Fort']['min_players'] is None
    assert call('POST', '/api/board-games/sheet', {'text': 'a,b\n1,2'}).status_code == 400


def test_h_index():
    from oneirodex.utils.board_games import _h_index

    assert [_h_index(counts) for counts in ([], [1], [5, 5, 1], [9, 4, 4, 4, 1])] == [0, 1, 2, 4]


def test_spending_adds_up_and_gives_an_hours_price(world, db_session):
    game, call = world.games[0], world.call
    path, today = f'/api/games/{game.uuid}/spending', date.today().isoformat()
    db_session.add_all([UserGameCopy(user_id=world.ann.id, game_uuid=game.uuid, price_paid=Decimal('10'), currency='EUR'),
                        UserGameProgress(user_id=world.ann.id, game_uuid=game.uuid, total_seconds=5 * 3600)])
    db_session.commit()
    call('POST', path, {'spent_on': today, 'amount': '9.99', 'currency': 'eur', 'what': 'Season pass'}, status=201)
    seen = call('POST', path, {'spent_on': today, 'amount': '5.01', 'currency': 'EUR'}, status=201).json()
    assert seen['spent'] == [{'currency': 'EUR', 'amount': '15.00'}]
    assert seen['with_copies'] == [{'currency': 'EUR', 'amount': '25.00'}] and seen['an_hour'] == '5.00'
    for bad in ('0', 'NaN', 'lots', '-3'):
        assert call('POST', path, {'spent_on': today, 'amount': bad}).status_code == 400
    summary = call('GET', '/api/me/spending').json()
    assert summary['games'][0]['name'] == 'Harbour Nights' and summary['years'][0]['spent'][0]['amount'] == '15.00'
    assert call('GET', '/api/me/spending', who='ben').json()['games'] == []
    spend = seen['spends'][0]['id']
    assert call('DELETE', f'/api/me/spending/{spend}', who='ben').status_code == 404
    assert len(call('DELETE', f'/api/me/spending/{spend}').json()['spends']) == 1


def test_a_task_starts_again_and_counts_its_streak(world, db_session):
    call, today = world.call, date.today()
    made = call('POST', '/api/me/tasks', {'title': 'Water the farm', 'today': today.isoformat(),
                                          'game_uuid': world.games[0].uuid}, status=201).json()['tasks'][0]
    assert made['game']['name'] == 'Harbour Nights' and made['done'] is False
    path = f"/api/me/tasks/{made['id']}"
    row = db_session.get(RepeatingTask, made['id'])
    row.done_on, row.streak = today - timedelta(days=1), 4
    db_session.commit()
    assert call('PUT', path, {'done': True, 'today': today.isoformat()}).json()['tasks'][0]['streak'] == 5
    undone = call('PUT', path, {'done': False, 'today': today.isoformat()}).json()['tasks'][0]
    assert (undone['done'], undone['streak']) == (False, 4)
    row = db_session.get(RepeatingTask, made['id'])
    row.done_on = today - timedelta(days=2)
    db_session.commit()
    assert call('GET', f'/api/me/tasks?today={today}').json()['tasks'][0]['streak'] == 0
    assert call('PUT', path, {'done': True, 'today': today.isoformat()}).json()['tasks'][0]['streak'] == 1
    assert call('GET', '/api/me/tasks?today=2001-01-01').status_code == 400
    assert call('PUT', path, {'done': True, 'today': today.isoformat()}, who='ben').status_code == 404
    assert call('DELETE', f'{path}?today={today}').json()['tasks'] == []


def test_a_weekly_round_begins_on_its_day():
    task = RepeatingTask(weekday=1)  # Tuesday
    assert repeating_tasks.round_start(task, date(2026, 3, 2)) == date(2026, 2, 24)  # a Monday
    assert repeating_tasks.round_start(task, date(2026, 3, 3)) == date(2026, 3, 3)


def test_costs_are_shared_to_the_cent():
    assert night_items.settle({1: Decimal('10.00')}, [1, 2, 3]) == [(3, 1, Decimal('3.33')), (2, 1, Decimal('3.33'))]
    moves = night_items.settle({1: Decimal('30'), 2: Decimal('10')}, [1, 2, 3, 4])
    assert sum(amount for _from, to, amount in moves if to == 1) == Decimal('20.00') and len(moves) == 2
    # Somebody who paid and cannot come gets it all back.
    assert night_items.settle({9: Decimal('8')}, [1, 2]) == [(2, 9, Decimal('4.00')), (1, 9, Decimal('4.00'))]
    assert night_items.settle({}, [1]) == [] and night_items.settle({1: Decimal('5')}, []) == []


def test_a_night_lists_what_to_bring_and_what_it_cost(world):
    call = world.call
    when = (datetime.now(timezone.utc) + timedelta(days=3)).isoformat()
    night = call('POST', '/api/game-nights', {'title': 'Friday', 'starts_at': when, 'timezone': 'Europe/Berlin',
                                              'guest_ids': [world.ben.id]}, status=201).json()['night']
    path = f"/api/game-nights/{night['id']}/items"
    line = call('POST', path, {'text': 'Crisps'}, status=201).json()['bring'][0]
    assert line['who'] is None
    assert call('PUT', f"{path}/{line['id']}", {'mine': True}, who='ben').json()['bring'][0]['mine'] is True
    assert call('PUT', f"{path}/{line['id']}", {'mine': True}).status_code == 400
    call('PUT', f"/api/game-nights/{night['id']}/answer", {'answer': 'yes'}, who='ben')
    seen = call('POST', path, {'text': 'Pizza', 'amount': '21', 'currency': 'EUR'}, status=201).json()
    assert seen['sharing'] == 2 and seen['sums'] == [{'currency': 'EUR', 'total': '21.00', 'moves': [
        {'from': world.ben.name, 'to': world.ann.name, 'amount': '10.50'}]}]
    assert seen['costs'][0]['who'] == world.ann.name
    assert call('DELETE', f"{path}/{seen['costs'][0]['id']}", who='ben').status_code == 400
    assert call('DELETE', f"{path}/{line['id']}").json()['bring'] == []
    assert call('GET', path, who='kid').status_code in (403, 404)


def test_the_collage_fills_the_sheet_and_leaves_private_games_out(world, db_session):
    boxes = collage.tiles([5, 3, 1, 1], 100, 100)
    assert abs(sum(wide * high for _l, _t, wide, high in boxes) - 10000) < 0.01
    assert all(left >= 0 and top >= 0 and left + wide <= 100.01 and top + high <= 100.01
               for left, top, wide, high in boxes)
    path = '/api/me/collage.jpg?period='
    assert world.call('GET', f'{path}year').status_code == 404
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    for game, seconds in zip(world.games, (7200, 600), strict=True):
        db_session.add(PlaySession(user_id=world.ann.id, game_uuid=game.uuid, status='completed', client='web',
                                   started_at=now - timedelta(days=2), duration_seconds=seconds))
    db_session.commit()
    answer = world.call('GET', f'{path}week', status=200)
    assert Image.open(io.BytesIO(answer.content)).size == (collage.SIDE, collage.SIDE)
    assert [game.name for game, _seconds in collage.played(world.ann, 'week')] == ['Harbour Nights', 'Red Kites']
    db_session.add(PrivateGame(user_id=world.ann.id, game_uuid=world.games[0].uuid))
    db_session.commit()
    assert [game.name for game, _seconds in collage.played(world.ann, 'week')] == ['Red Kites']
    assert world.call('GET', f'{path}decade').status_code == 400


def test_records_are_asked_for_only_when_turned_on(world, monkeypatch):
    path = f'/api/games/{world.games[0].uuid}/speedrun-records'
    asked = []

    def get(url, params):
        asked.append((url, params))
        if url == 'games':
            return [{'id': 'abcd1234', 'names': {'international': 'Harbour Nights 2'}},
                    {'id': 'xyz98765', 'names': {'international': 'Harbour Nights'},
                     'weblink': 'https://www.speedrun.com/harbour'}]
        run = {'times': {'primary_t': 3661.5}, 'date': '2026-01-02', 'weblink': 'javascript:alert(1)'}
        return [{'category': {'data': {'name': 'Any%'}}, 'runs': [{'run': run}],
                 'players': {'data': [{'names': {'international': 'Runner'}}, {'name': 'Guest'}]}},
                {'category': {'data': {'name': 'Empty'}}, 'runs': []}]

    monkeypatch.setattr(speedrun_records, '_kept', {})
    monkeypatch.setattr(speedrun_records.for_game, '__kwdefaults__', {'get': get})
    assert world.call('GET', path).json()['enabled'] is False and not asked
    monkeypatch.setenv('ENABLE_SPEEDRUN_RECORDS', 'true')
    seen = world.call('GET', path).json()
    assert seen['records'] == [{'category': 'Any%', 'ms': 3661500, 'by': 'Runner, Guest', 'date': '2026-01-02',
                                'url': None}]
    assert seen['url'] == 'https://www.speedrun.com/harbour'
    world.call('GET', path)
    assert len(asked) == 2 and asked[1][0] == 'games/xyz98765/records'


def test_a_wish_shows_its_price_and_demo(world, db_session, monkeypatch):
    wish = GameRequest(user_id=world.ann.id, title='Harbour Nights', status='pending')
    db_session.add(wish)
    db_session.commit()

    def get(url, params):
        if url == wish_prices.SEARCH:
            return {'items': [{'id': 1, 'name': 'Harbour Nights Soundtrack'}, {'id': 77, 'name': 'Harbour Nights'}]}
        assert params['appids'] == 77
        return {'77': {'success': True, 'data': {'is_free': False, 'demos': [{'appid': 78}], 'price_overview': {
            'currency': 'EUR', 'initial': 1999, 'final': 999}}}}

    monkeypatch.setattr(wish_prices, '_kept', {})
    monkeypatch.setattr(wish_prices.of_wish, '__kwdefaults__', {'get': get})
    path = f'/api/me/wishes/{wish.id}/price'
    seen = world.call('GET', path).json()
    assert (seen['price'], seen['before'], seen['currency']) == ('9.99', '19.99', 'EUR')
    assert seen['demo_url'] == 'https://store.steampowered.com/app/78/'
    assert world.call('GET', path, who='ben').status_code == 404


def test_a_panel_server_is_started_through_the_panel(monkeypatch):
    calls = []

    def request(method, url, **options):
        calls.append((method, url, options['json'], options['headers']['Authorization']))
        body = {'attributes': {'current_state': 'starting'}}
        return SimpleNamespace(status_code=204 if method == 'POST' else 200, json=lambda: body)

    monkeypatch.setattr('requests.request', request)
    assert game_server_panel.server_id('panel:1a7ce997') == '1a7ce997'
    assert game_server_panel.server_id('valheim') is None and game_server_panel.server_id('panel:../x') is None
    with pytest.raises(PowerError):
        game_server_panel.power('1a7ce997', 'start')
    monkeypatch.setenv('GAME_SERVER_PANEL_URL', 'http://panel.lan/')
    monkeypatch.setenv('GAME_SERVER_PANEL_KEY', 'ptlc_x')
    assert game_server_panel.power('1a7ce997', 'start')['state'] == 'starting'
    assert calls[0] == ('POST', 'http://panel.lan/api/client/servers/1a7ce997/power', {'signal': 'start'}, 'Bearer ptlc_x')
    with pytest.raises(PowerError):
        game_server_panel.power('1a7ce997', 'kill')
