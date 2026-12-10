"""RECOMP-01: curated native ports attached to ROM games (docs/dev/recomp-support.md)."""

from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import delete, select

from oneirodex.models import Game, GlobalSettings, Library, User
from oneirodex.platform import LibraryPlatform
from oneirodex.utils.native_ports import native_ports_for, normalize_title, seed_ports

MM_MD5 = '2a0a8acb61538235bc1094d297fb6556'


def _game(name, platform='N64', **hashes):
    library = SimpleNamespace(platform=SimpleNamespace(name=platform))
    return SimpleNamespace(
        name=name,
        library=library,
        file_md5=hashes.get('md5'),
        file_sha1=hashes.get('sha1'),
        file_crc=hashes.get('crc'),
    )


def test_seed_list_is_valid_and_links_are_https():
    ports = seed_ports()
    assert {p['slug'] for p in ports} >= {'zelda64recomp', 'starfox64recomp', 'banjorecomp'}
    for port in ports:
        assert port['project_url'].startswith('https://')
        assert LibraryPlatform.__members__.get(port['platform']) is not None
        for item in port['accepted_hashes']:
            assert item['algo'] in {'md5', 'sha1', 'crc32'}
            assert item['value'] == item['value'].lower()


def test_titles_normalize_across_naming_styles():
    assert normalize_title("Legend of Zelda, The - Majora's Mask") == normalize_title(
        "The Legend of Zelda: Majora's Mask"
    )


def test_matching_rom_is_verified():
    [port] = native_ports_for(_game("The Legend of Zelda: Majora's Mask", md5=MM_MD5.upper()))
    assert port['slug'] == 'zelda64recomp'
    assert port['rom_status'] == 'verified'
    assert port['project_url'].startswith('https://')


def test_other_dump_is_a_mismatch_and_no_hash_is_unverified():
    [wrong] = native_ports_for(_game("The Legend of Zelda: Majora's Mask", md5='0' * 32))
    assert wrong['rom_status'] == 'mismatch'
    [unknown] = native_ports_for(_game("The Legend of Zelda: Majora's Mask"))
    assert unknown['rom_status'] == 'unverified'
    # A port that publishes no hash can never claim a verified dump.
    [fox] = native_ports_for(_game('Star Fox 64', md5='1' * 32))
    assert fox['rom_status'] == 'unverified'


def test_same_title_on_another_system_or_unknown_game_has_no_port():
    assert native_ports_for(_game("The Legend of Zelda: Majora's Mask", platform='GBA')) == []
    assert native_ports_for(_game('Super Mario 64')) == []
    assert native_ports_for(None) == []
    assert native_ports_for(SimpleNamespace(name='Star Fox 64', library=None)) == []


@pytest.fixture
def port_user(db_session):
    tag = uuid4().hex[:8]
    user = User(
        name=f'port-{tag}',
        email=f'port-{tag}@example.com',
        password_hash='unused',
        role='user',
        user_id=str(uuid4()),
    )
    db_session.add(user)
    db_session.commit()
    return user


@pytest.fixture
def n64_library(db_session):
    rows = db_session.execute(select(GlobalSettings).order_by(GlobalSettings.id)).scalars().all()
    if len(rows) > 1:
        db_session.execute(delete(GlobalSettings).where(GlobalSettings.id != rows[0].id))
        db_session.commit()
    elif not rows:
        db_session.add(GlobalSettings())
        db_session.commit()
    library = Library(
        name=f'Port Lib {uuid4().hex[:8]}', platform=LibraryPlatform.N64, display_order=1
    )
    db_session.add(library)
    db_session.commit()
    return library


def test_browse_play_mode_port_lists_only_ported_titles(
    client, db_session, port_user, n64_library,
):
    with client.session_transaction() as sess:
        sess['_user_id'] = str(port_user.id)
        sess['_fresh'] = True
    for name in ("The Legend of Zelda: Majora's Mask", 'Banjo-Kazooie', 'Super Mario 64'):
        db_session.add(
            Game(
                uuid=str(uuid4()),
                name=name,
                library_uuid=n64_library.uuid,
                full_disk_path=f'/test/port/{uuid4().hex}',
            )
        )
    db_session.commit()

    response = client.get(
        f'/browse_games?library_uuid={n64_library.uuid}&per_page=100&play_mode=port'
    )
    assert response.status_code == 200
    names = {g['name'] for g in response.get_json()['games']}
    assert names == {"The Legend of Zelda: Majora's Mask", 'Banjo-Kazooie'}
