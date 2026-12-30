"""Tests for ROM archives, emulator saves, i18n locale, Playnite import."""

from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path
from uuid import uuid4

import pytest
from flask_login import login_user

from oneirodex.models import Game, Library, User, UserOwnedTitle
from oneirodex.platform import LibraryPlatform
from oneirodex.utils.locale_core import normalize_locale
from oneirodex.utils.playnite_import import import_playnite_csv, import_playnite_json
from oneirodex.utils.launcher_imports import MAX_TITLES
from oneirodex.utils.rom_archive import ArchiveRomError, resolve_playable_rom_path


@pytest.fixture
def member(db_session):
    uid = str(uuid4())
    row = User(
        name=f'mem_{uid[:8]}',
        email=f'mem_{uid[:8]}@example.com',
        role='user',
        user_id=uid,
        state=True,
    )
    row.set_password('password123')
    db_session.add(row)
    db_session.commit()
    return row


def _login(client, app, user):
    with client.session_transaction() as sess:
        sess['_user_id'] = str(user.get_id())
        sess['_fresh'] = True
    with app.test_request_context():
        login_user(user)


def test_normalize_locale():
    assert normalize_locale('es') == 'es-ES'
    assert normalize_locale('es-MX') == 'es-MX'
    assert normalize_locale('fr') == 'fr-FR'
    assert normalize_locale('sv') == 'en-US'


def test_resolve_zip_rom(tmp_path):
    zip_path = tmp_path / 'game.zip'
    with zipfile.ZipFile(zip_path, 'w') as zf:
        zf.writestr('nested/Adventure.nes', b'NESROMDATA')
    cache = tmp_path / 'cache'
    path, name = resolve_playable_rom_path(str(zip_path), cache_dir=str(cache))
    assert name == 'Adventure.nes'
    assert Path(path).is_file()
    assert Path(path).read_bytes() == b'NESROMDATA'


def test_resolve_rejects_7z(tmp_path):
    seven = tmp_path / 'game.7z'
    seven.write_bytes(b'not-a-real-archive')
    with pytest.raises(ArchiveRomError) as exc:
        resolve_playable_rom_path(str(seven), cache_dir=str(tmp_path / 'c'))
    # Corrupt archives → 400; missing py7zr → 415
    assert exc.value.status_code in (400, 415)


def test_resolve_rejects_rar(tmp_path):
    rar = tmp_path / 'game.rar'
    rar.write_bytes(b'not-a-real-archive')
    with pytest.raises(ArchiveRomError) as exc:
        resolve_playable_rom_path(str(rar), cache_dir=str(tmp_path / 'c'))
    # Missing rarfile/unrar tool or invalid archive → 415
    assert exc.value.status_code == 415


def test_playnite_import_matches(app, db_session, member):
    unique = f'Celeste Import Target {uuid4().hex[:8]}'
    lib = Library(name=f'PLib_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add(lib)
    db_session.flush()
    game = Game(
        uuid=str(uuid4()),
        name=unique,
        library_uuid=lib.uuid,
        full_disk_path='',
    )
    db_session.add(game)
    db_session.commit()

    with app.app_context():
        result = import_playnite_json(
            member.id,
            [{'Name': unique, 'Id': f'abc-{uuid4().hex[:8]}'}],
        )
        assert result.imported == 1
        assert result.matched == 0
        row = db_session.query(UserOwnedTitle).filter_by(
            user_id=member.id,
            store='playnite',
            name=unique,
        ).first()
        assert row is not None
        assert row.matched_game_uuid is None


def test_playnite_json_title_limit_rejects_before_database_writes(app, monkeypatch):
    from oneirodex.utils import playnite_import

    monkeypatch.setattr(
        playnite_import.db.session,
        'execute',
        lambda *_args, **_kwargs: pytest.fail('over-limit JSON must be rejected before database reads'),
    )
    monkeypatch.setattr(
        playnite_import.db.session,
        'add',
        lambda *_args, **_kwargs: pytest.fail('over-limit JSON must be rejected before writes'),
    )
    payload = [None] * (MAX_TITLES + 1)

    with app.app_context():
        result = import_playnite_json(1, payload)
    assert result.errors == [f'That export has more than {MAX_TITLES} titles']


def test_playnite_csv_title_limit_rejects_at_cap(app):
    csv_text = 'Name,Id\n' + ''.join(
        f'Title {index},id-{index}\n' for index in range(MAX_TITLES + 1)
    )

    with app.app_context():
        result = import_playnite_csv(1, csv_text)
    assert result.errors == [f'That export has more than {MAX_TITLES} titles']
