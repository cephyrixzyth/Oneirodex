"""More ways a scan identifies a game, and the guards that keep them safe.

ScreenScraper by checksum and LaunchBox by exact title on the library's system
for console ROMs; the folder's release year to tell same-title games apart; an
``[igdb-1234]`` tag in a folder name; and moving a ROM matched by checksum onto
the IGDB id the hash service gives for it.
"""
from __future__ import annotations

from unittest.mock import MagicMock, patch
from uuid import uuid4

import pytest

from oneirodex.models import Game, GameURL, Library
from oneirodex.platform import LibraryPlatform
from oneirodex.utils.software_identify import CUSTOM_IGDB_BASE

pytestmark = pytest.mark.integration

SS_ENV = {'SCREENSCRAPER_DEV_ID': 'dev', 'SCREENSCRAPER_DEV_PASSWORD': 'pw', 'SCREENSCRAPER_IN_TESTS': '1'}
HASHES = {'crc': 'aabbccdd', 'md5': '0123456789abcdef0123456789abcdef', 'sha1': 'f' * 40}


def _ss_game(**extra):
    game = {
        'id': '1234',
        'noms': [{'region': 'jp', 'text': 'Super Mario World JP'}, {'region': 'us', 'text': 'Super Mario World'}],
        'synopsis': [{'langue': 'fr', 'text': 'Texte'}, {'langue': 'en', 'text': 'Mario saves Dinosaur Land.'}],
        'dates': [{'region': 'us', 'text': '1991-08-23'}],
        'developpeur': {'text': 'Nintendo EAD'},
        'editeur': {'text': 'Nintendo'},
        'genres': [{'noms': [{'langue': 'en', 'text': 'Platform'}]}],
        'medias': [
            {'type': 'ss', 'region': 'us', 'url': 'https://neoclone.screenscraper.fr/media/ss.png?devid=dev&ssid=me&gameid=1'},
            {'type': 'box-2D', 'region': 'eu', 'url': 'https://neoclone.screenscraper.fr/media/box-eu.png?devpassword=pw&gameid=1'},
            {'type': 'box-2D', 'region': 'us', 'url': 'https://neoclone.screenscraper.fr/media/box-us.png?sspassword=x&gameid=1'},
        ],
        'roms': [{'romcrc': 'AABBCCDD', 'rommd5': '', 'romsha1': ''}],
    }
    game.update(extra)
    return game


# --- ScreenScraper -------------------------------------------------------


def test_screenscraper_answer_counts_only_when_a_listed_dump_is_ours():
    from oneirodex.utils.providers.screenscraper import parse_game

    hit = parse_game(_ss_game(), HASHES)
    assert hit['name'] == 'Super Mario World'
    assert hit['summary'] == 'Mario saves Dinosaur Land.'
    assert hit['developer'] == 'Nintendo EAD' and hit['publisher'] == 'Nintendo'
    assert hit['genres'] == ['Platform']
    # US box art first, and no credentials ever kept in a stored URL.
    assert hit['cover_url'] == 'https://neoclone.screenscraper.fr/media/box-us.png?gameid=1'

    # Answered on the file name alone: a guess, not an identity.
    assert parse_game(_ss_game(roms=[{'romcrc': '11111111'}]), HASHES) is None
    assert parse_game(_ss_game(notgame='true'), HASHES) is None


def test_screenscraper_is_off_without_app_credentials(app):
    from oneirodex.utils.providers import screenscraper

    env = {'SCREENSCRAPER_IN_TESTS': '1', 'SCREENSCRAPER_DEV_ID': '', 'SCREENSCRAPER_DEV_PASSWORD': ''}
    with patch.dict('os.environ', env), patch('oneirodex.utils.http_safe.safe_request') as request:
        assert screenscraper.lookup_by_hashes(HASHES, platform='SNES') is None
    request.assert_not_called()


def test_screenscraper_lookup_sends_checksums_and_system(app):
    from oneirodex.utils.providers import screenscraper

    response = MagicMock(status_code=200)
    response.json.return_value = {'response': {'jeu': _ss_game()}}
    with patch.dict('os.environ', SS_ENV), patch(
        'oneirodex.utils.http_safe.safe_request', return_value=response,
    ) as request:
        hit = screenscraper.lookup_by_hashes(HASHES, platform='SNES', rom_name='smw.sfc', size=524288)

    assert hit['name'] == 'Super Mario World'
    params = request.call_args.kwargs['params']
    assert params['systemeid'] == '4' and params['crc'] == HASHES['crc'] and params['romnom'] == 'smw.sfc'
    assert params['devid'] == 'dev' and 'ssid' not in params

    quota = MagicMock(status_code=430)
    with patch.dict('os.environ', SS_ENV), patch('oneirodex.utils.http_safe.safe_request', return_value=quota):
        assert screenscraper.lookup_by_hashes(HASHES, platform='SNES') is None
    with patch.dict('os.environ', SS_ENV):
        assert screenscraper.lookup_by_hashes(HASHES, platform='PCWIN') is None


@pytest.fixture
def snes_library(db_session):
    lib = Library(name=f'SNES_{uuid4().hex[:6]}', platform=LibraryPlatform.SNES)
    db_session.add(lib)
    db_session.commit()
    return lib


def test_a_rom_no_dat_knows_is_identified_by_screenscraper(app, db_session, snes_library, tmp_path):
    from oneirodex.utils.set_completion import try_dat_hash_identify

    rom = tmp_path / 'smw.sfc'
    rom.write_bytes(b'\x00' * 64)
    hit = {
        'source': 'screenscraper', 'name': 'Super Mario World', 'summary': 'Mario saves Dinosaur Land.',
        'cover_url': 'https://neoclone.screenscraper.fr/media/box-us.png?gameid=1',
        'developer': 'Nintendo EAD', 'publisher': 'Nintendo', 'genres': ['Platform'],
        'url': 'https://www.screenscraper.fr/gameinfos.php?gameid=1234',
    }
    with patch('oneirodex.utils.providers.screenscraper.lookup_by_hashes', return_value=hit) as lookup:
        game = try_dat_hash_identify(
            full_disk_path=str(rom), library_uuid=snes_library.uuid, library_platform='SNES',
        )
        db_session.commit()

    assert lookup.call_args.kwargs['platform'] == 'SNES'
    assert lookup.call_args.kwargs['rom_name'] == 'smw.sfc'
    assert game is not None and game.igdb_id >= CUSTOM_IGDB_BASE
    assert game.name == 'Super Mario World'
    assert game.summary == 'Mario saves Dinosaur Land.'
    assert game.cover == hit['cover_url']
    assert game.file_md5
    urls = db_session.query(GameURL).filter_by(game_uuid=game.uuid, url_type='screenscraper').all()
    assert [u.url for u in urls] == [hit['url']]


# --- LaunchBox -----------------------------------------------------------


def _lb(game_id, title='Super Mario World'):
    return {'source': 'launchbox', 'launchbox_id': game_id, 'id': game_id, 'name': title, 'title': title,
            'summary': 'From LaunchBox', 'cover_url': f'https://images.launchbox-app.com/{game_id}.png'}


@pytest.mark.parametrize('answers, expected', [
    ({'Super Mario World': [_lb(1)]}, 1),
    ({'Super Mario World': [_lb(1), _lb(2)]}, None),             # two games under one title
    ({'Super Mario World': [_lb(1)], 'SMW': [_lb(2)]}, None),     # names disagree
    ({}, None),
])
def test_launchbox_identify_needs_one_game_on_the_library_system(app, answers, expected):
    from oneirodex.utils.providers import launchbox

    with patch.object(launchbox, 'is_configured', return_value=True), patch.object(
        launchbox, 'search_launchbox_games', side_effect=lambda name, limit=5, platform=None: answers.get(name, []),
    ):
        hit = launchbox.launchbox_identify_hit(['Super Mario World', 'SMW'], 'SNES')
        assert (hit or {}).get('launchbox_id') == expected
        # A system LaunchBox does not map is never guessed at.
        assert launchbox.launchbox_identify_hit(['Super Mario World'], 'OTHER') is None


def test_launchbox_identify_creates_the_game(app, db_session, snes_library):
    from oneirodex.utils.services.scan_identify import try_launchbox_identify

    with patch('oneirodex.utils.providers.launchbox.launchbox_identify_hit', return_value=_lb(7, 'Super Mario World')):
        game = try_launchbox_identify(
            names=['Super Mario World'], library=snes_library,
            full_disk_path=f'/tmp/snes/{uuid4().hex[:6]}/Super Mario World (USA).sfc',
        )
        db_session.commit()
    assert game.name == 'Super Mario World'
    assert game.igdb_id >= CUSTOM_IGDB_BASE
    assert game.summary == 'From LaunchBox'


# --- Folder release year -------------------------------------------------


DOOM_1993 = {'name': 'Doom', 'first_release_date': 742262400}
DOOM_2016 = {'name': 'DOOM', 'first_release_date': 1463097600}


@pytest.mark.parametrize('label, year', [
    ('Doom (2016)', 2016), ('Doom (1993) [GOG]', 1993), ('Prey 2017', 2017),
    ('Fallout 76', None), ('Hitman', None), ('Game (1999) (2004)', None),
])
def test_folder_release_year(label, year):
    from oneirodex.utils.match_scoring import folder_release_year

    assert folder_release_year(label) == year


def test_same_title_games_years_apart_need_the_folder_year():
    from oneirodex.utils.match_scoring import select_best_match

    assert select_best_match('Doom', [DOOM_1993, DOOM_2016]) == (None, 'low')
    assert select_best_match('Doom', [DOOM_1993, DOOM_2016], year=2016)[0] is DOOM_2016
    assert select_best_match('Doom', [DOOM_1993, DOOM_2016], year=1993)[0] is DOOM_1993
    assert select_best_match('Doom', [DOOM_1993, DOOM_2016], year=2005) == (None, 'low')
    # One listing per title is untouched, with or without a year.
    assert select_best_match('Doom', [DOOM_1993])[0] is DOOM_1993
    # Two listings a year apart are one game (a re-release), not a split.
    near = {'name': 'Doom', 'first_release_date': 742262400 + 300 * 86400}
    assert select_best_match('Doom', [DOOM_1993, near])[1] == 'high'


# --- IGDB id tag in a folder name ---------------------------------------


@pytest.mark.parametrize('label, igdb_id, stripped', [
    ('Hitman [igdb-1234]', 1234, 'Hitman'),
    ('Doom (IGDB 7351)', 7351, 'Doom'),
    ('Doom {igdb:7351} v1.2', 7351, 'Doom v1.2'),
    ('Doom [igdb-1] [igdb-2]', None, 'Doom'),
    ('Higdb (2004)', None, 'Higdb (2004)'),
])
def test_igdb_id_tag(label, igdb_id, stripped):
    from oneirodex.utils.game_name_parse import igdb_id_from_label, strip_igdb_id_tag

    assert igdb_id_from_label(label) == igdb_id
    assert strip_igdb_id_tag(label) == stripped


def test_a_folder_tagged_with_an_igdb_id_imports_that_game_and_locks_it(app, db_session):
    from oneirodex.utils.game_core import retrieve_and_save_game

    lib = Library(name=f'PC_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN)
    db_session.add(lib)
    db_session.commit()
    igdb_id = 880000 + int(uuid4().int % 9999)
    payload = [{'id': igdb_id, 'name': 'Doom', 'slug': f'doom-{uuid4().hex[:6]}', 'summary': 'Rip and tear.'}]
    with patch(
        'oneirodex.utils.services.scan_identify.fetch_game_by_igdb_id', return_value=payload,
    ) as fetch, patch(
        'oneirodex.utils.services.scan_identify.search_igdb_for_game',
    ) as search, patch(
        'oneirodex.utils.services.scan_identify.get_folder_size_in_bytes_updates', return_value=0,
    ), patch('oneirodex.utils.services.scan_identify.smart_process_images_for_game'), patch(
        'oneirodex.utils.services.scan_identify.enrich_game_all_sources',
    ):
        game = retrieve_and_save_game(
            'Doom [igdb-7351]', f'/tmp/pc/{uuid4().hex[:6]}/Doom [igdb-7351]', library_uuid=lib.uuid,
            settings={'use_local_metadata': False, 'write_local_metadata': False, 'use_local_images': False,
                      'local_metadata_filename': 'oneirodex.json', 'propose_only_scan': False},
        )
    fetch.assert_called_once_with(7351)
    search.assert_not_called()
    assert game.igdb_id == igdb_id and game.name == 'Doom'
    assert game.match_locked is True


# --- Checksum route onto IGDB -------------------------------------------


def test_a_rom_matched_by_checksum_moves_onto_the_igdb_id_the_hash_service_gives(app, db_session, snes_library):
    from oneirodex.utils.match_audit import upgrade_catalog_games_to_igdb
    from oneirodex.utils.software_identify import create_custom_kinded_game

    game = create_custom_kinded_game(
        name='Super Mario World (USA)', full_disk_path=f'/tmp/snes/{uuid4().hex[:6]}/smw.sfc',
        library_uuid=snes_library.uuid, item_kind='game',
    )
    game.file_md5 = HASHES['md5']
    db_session.commit()
    igdb_id = 870000 + int(uuid4().int % 9999)
    payload = [{'id': igdb_id, 'name': 'Super Mario World', 'slug': f'smw-{uuid4().hex[:6]}'}]
    with patch('oneirodex.utils.match_audit.igdb_is_configured', return_value=True), patch(
        'oneirodex.utils.hash_identify.lookup_by_hashes', return_value={'name': 'x', 'igdb_id': igdb_id},
    ), patch(
        'oneirodex.utils.services.scan_identify.fetch_game_by_igdb_id', return_value=payload,
    ), patch(
        'oneirodex.utils.services.scan_identify.search_igdb_for_game',
    ) as search, patch('oneirodex.utils.match_audit.is_person_chosen', return_value=False):
        changes = upgrade_catalog_games_to_igdb([game], snes_library)

    search.assert_not_called()
    assert [c['new'] for c in changes] == ['Super Mario World']
    db_session.expire_all()
    assert db_session.get(Game, game.id).igdb_id == igdb_id
