"""Download my data as JSON or CSV."""
import csv
import io
import json
from datetime import datetime
from uuid import uuid4

from oneirodex.models import (
    Game,
    Library,
    PlaySession,
    StoreAccount,
    UserGameProgress,
    UserOwnedTitle,
    user_favorites,
    user_game_status,
)
from oneirodex.platform import LibraryPlatform
from oneirodex.utils import game_ratings, member_export
from tests.test_routes_setup import admin_user  # noqa: F401 - fixture


def _seed(db_session, user):
    lib = Library(name=f'EX_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES)
    db_session.add(lib)
    db_session.commit()
    game = Game(uuid=str(uuid4()), name='=SUM(A1)', library_uuid=lib.uuid)
    other = Game(uuid=str(uuid4()), name='Another', library_uuid=lib.uuid)
    db_session.add_all([game, other])
    db_session.commit()
    db_session.execute(user_game_status.insert().values(
        user_id=user.id, game_uuid=game.uuid, status='beaten', source='auto'))
    db_session.execute(user_favorites.insert().values(user_id=user.id, game_uuid=other.uuid))
    db_session.add(UserGameProgress(user_id=user.id, game_uuid=game.uuid, total_seconds=5400,
                                    session_count=2, last_played_at=datetime(2026, 3, 4)))
    db_session.add(PlaySession(user_id=user.id, game_uuid=game.uuid, started_at=datetime(2026, 3, 4),
                               last_heartbeat_at=datetime(2026, 3, 4), duration_seconds=5400,
                               status='ended', note='beat the boss'))
    db_session.add(UserOwnedTitle(user_id=user.id, store='steam', external_app_id='1',
                                  name='Store copy', matched_game_uuid=game.uuid))
    db_session.add(StoreAccount(user_id=user.id, store='steam', external_account_id='765',
                                credential_ciphertext='SECRET-CIPHER'))
    db_session.commit()
    game_ratings.set_rating(user.id, game.uuid, rating=9)
    return game


def test_export_has_every_record_and_no_secrets(db_session, admin_user):  # noqa: F811
    game = _seed(db_session, admin_user)
    data = member_export.build(admin_user)
    assert data['format'] == 'oneirodex-member-export'
    assert data['play_status'][0]['set_by'] == 'auto'
    assert data['ratings'][0]['rating_out_of_10'] == 9
    assert data['play_sessions'][0]['note'] == 'beat the boss'
    assert data['store_titles'][0]['library_game_id'] == game.uuid
    assert 'SECRET-CIPHER' not in json.dumps(data)

    rows = list(csv.DictReader(io.StringIO(member_export.to_csv(data))))
    by_name = {row['game']: row for row in rows}
    assert by_name["'=SUM(A1)"]['my_rating_out_of_5'] == '4.5'
    assert by_name["'=SUM(A1)"]['hours_played'] == '1.5'
    assert by_name["'=SUM(A1)"]['store_owned_on'] == 'steam'
    assert by_name['Another']['favorite'] == 'yes'


def test_export_routes_download_files(client, db_session, admin_user):  # noqa: F811
    _seed(db_session, admin_user)
    with client.session_transaction() as sess:
        sess['_user_id'] = str(admin_user.id)
        sess['_fresh'] = True
    as_json = client.get('/api/me/export.json')
    assert as_json.status_code == 200
    assert 'attachment' in as_json.headers['Content-Disposition']
    assert json.loads(as_json.data)['ratings']
    as_csv = client.get('/api/me/export.csv')
    assert as_csv.status_code == 200 and as_csv.data.startswith(b'game,system,status')
    assert client.get('/api/me/export.xml').status_code == 404
