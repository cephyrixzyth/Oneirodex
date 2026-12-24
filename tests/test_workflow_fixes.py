"""Faults found by walking every member and admin workflow in a running copy."""
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from uuid import uuid4

import pytest
import requests
from sqlalchemy import select

from oneirodex.models import (
    Game, GlobalSettings, Image, Library, PersistentLoginSession, ScanJob, User,
)
from oneirodex.platform import LibraryPlatform
from oneirodex.utils.secret_store import KEYRING_MISSING_MESSAGE
from oneirodex.utils.setup import get_current_setup_step
from oneirodex.utils.store_credentials import StoreCredentialKeyUnavailable
from tests.test_routes_setup import _park_wizard_at, admin_user  # noqa: F401  (fixture)


def _sign_in(client, user):
    with client.session_transaction() as sess:
        sess['_user_id'] = str(user.id)
        sess['_fresh'] = True


def _member(db_session, email=None):
    uid = str(uuid4())
    row = User(name=f'wf_{uid[:8]}', email=email or f'wf_{uid[:8]}@example.com', role='user',
               user_id=uid, state=True)
    row.set_password('password123')
    db_session.add(row)
    db_session.commit()
    return row


def test_setup_refuses_mail_that_could_never_send(client, db_session, admin_user):
    _park_wizard_at(db_session, 2)
    _sign_in(client, admin_user)
    response = client.post('/api/setup/step', json={
        'step': 2, 'smtp_enabled': True, 'smtp_server': 'mail.example.com', 'smtp_port': 587,
        'smtp_default_sender': 'games@example.com',
    })
    assert response.status_code == 422
    assert 'SMTP username is required' in response.get_json()['error']
    assert get_current_setup_step() == 2


def test_setup_names_a_missing_key_ring(client, db_session, admin_user):
    _park_wizard_at(db_session, 4)
    _sign_in(client, admin_user)
    with patch('oneirodex.utils.secret_store.load_store_credential_keyring',
               side_effect=StoreCredentialKeyUnavailable('no key ring')):
        response = client.post('/api/setup/step', json={
            'step': 4, 'igdb_client_id': 'a' * 30, 'igdb_client_secret': 'b' * 30,
        })
    assert response.status_code == 500
    assert response.get_json()['error'] == KEYRING_MISSING_MESSAGE
    db_session.expire_all()
    assert not db_session.execute(select(GlobalSettings)).scalars().first().igdb_client_id


@pytest.mark.parametrize(('message', 'expected'), [('', 0), ('Disk went away', 1)])
def test_a_running_scan_is_only_a_failure_when_it_reports_an_error(db_session, message, expected):
    from oneirodex.utils.ops_summary import _scan_snapshot

    before = _scan_snapshot()['failure_count']
    db_session.add(ScanJob(status='Running', error_message=message))
    db_session.commit()
    assert _scan_snapshot()['failure_count'] - before == expected


def test_a_member_using_the_web_app_is_online(db_session):
    from oneirodex.utils.presence import presence_for_user

    member = _member(db_session)
    assert presence_for_user(member.id)['status'] == 'offline'
    now = datetime.now(timezone.utc)
    session = PersistentLoginSession(
        id=uuid4().hex, user_id=member.id, secret_hash='0' * 64, created_at=now,
        last_seen_at=now - timedelta(minutes=4), expires_at=now + timedelta(days=1),
    )
    db_session.add(session)
    db_session.commit()
    assert presence_for_user(member.id)['status'] == 'online'
    session.revoked_at = now
    db_session.commit()
    assert presence_for_user(member.id)['status'] == 'offline'


def test_newsletters_skip_accounts_without_a_real_address(db_session):
    from oneirodex.runtime_native.admin_newsletters import AdminNewsletterData
    from oneirodex.utils.accounts import placeholder_email

    real = _member(db_session)
    local = _member(db_session, email=placeholder_email('kid'))
    listed = {row['email'] for row in AdminNewsletterData().list_state()['recipients']}
    assert real.email in listed
    assert local.email not in listed


def test_a_studio_cover_replaces_the_one_a_game_already_has(db_session, tmp_path):
    from oneirodex.utils.cover_art_studio import apply_pack_to_game, save_pack

    library = Library(name=f'WF_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add(library)
    db_session.flush()
    game = Game(uuid=str(uuid4()), name='Has a cover', library_uuid=library.uuid)
    db_session.add(game)
    db_session.flush()
    db_session.add(Image(game_uuid=game.uuid, image_type='cover', url='old.webp'))
    db_session.commit()
    (tmp_path / 'images').mkdir()
    with patch('oneirodex.utils.cover_art_studio.generated_root', return_value=tmp_path / 'generated'):
        pack = save_pack('Has a cover', pack_id='replacecover01')
        applied = apply_pack_to_game(pack['pack_id'], game.uuid, image_save_path=tmp_path / 'images')
    covers = db_session.execute(
        select(Image.url).filter_by(game_uuid=game.uuid, image_type='cover')
    ).scalars().all()
    assert covers == [applied['filename']]


def test_an_unreachable_qbittorrent_is_a_readable_error():
    from oneirodex.utils.arr_hardlink_pipeline import list_completed_torrents

    config = {'qbittorrent_url': 'http://qb.lan', 'qbittorrent_username': 'a', 'qbittorrent_password': 'b'}
    with patch('oneirodex.utils.arr_hardlink_pipeline.get_arr_config', return_value=config), \
         patch('oneirodex.utils.arr_hardlink_pipeline.safe_request',
               side_effect=requests.ConnectionError('refused')):
        with pytest.raises(RuntimeError, match='Could not reach qBittorrent'):
            list_completed_torrents()


def test_a_blocked_qbittorrent_address_is_refused_as_bad_input():
    from oneirodex.runtime_native.arr_indexers_read import ArrIndexersData
    from oneirodex.utils.http_safe import BlockedOutboundUrl

    with patch('oneirodex.utils.arr_hardlink_pipeline.propose_hardlinks',
               side_effect=BlockedOutboundUrl('http://169.254.169.254/', 'URL host is not allowed')):
        with pytest.raises(ValueError, match='URL host is not allowed'):
            ArrIndexersData().hardlink_preview('/library', limit=5, app=None)
