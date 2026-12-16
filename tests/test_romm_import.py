"""Moving over from RomM: libraries per platform and RomM's IGDB matches."""
from uuid import uuid4

import pytest
from sqlalchemy import select

from oneirodex.models import GlobalSettings, Library, UnmatchedFolder
from oneirodex.utils import romm_import


@pytest.fixture
def romm(monkeypatch, tmp_path):
    (tmp_path / 'roms' / 'snes').mkdir(parents=True)
    (tmp_path / 'gba' / 'roms').mkdir(parents=True)
    seen = []

    def fake_get(base, path, headers, params=None):
        seen.append((path, headers, params))
        if path == '/api/platforms':
            return [
                {'id': 1, 'fs_slug': 'snes', 'name': 'Super Nintendo', 'rom_count': 2},
                {'id': 2, 'fs_slug': 'gba', 'name': 'Game Boy Advance', 'rom_count': 1},
                {'id': 3, 'fs_slug': 'n64', 'name': 'Nintendo 64', 'rom_count': 5},
                {'id': 4, 'fs_slug': 'weird-thing', 'name': 'Weird', 'rom_count': 1},
            ]
        if path == '/api/roms':
            return {'items': [
                {'fs_name': 'Chrono Trigger (USA).sfc', 'name': 'Chrono Trigger', 'igdb_id': 1185},
                {'fs_name': 'Unknown.sfc', 'name': 'Unknown', 'igdb_id': None},
            ], 'total': 2}
        raise AssertionError(path)

    monkeypatch.setattr(romm_import, '_get', fake_get)
    return tmp_path, seen


def test_preview_finds_both_romm_layouts(db_session, romm):
    root, seen = romm
    data = romm_import.preview(url='http://romm.lan', root=str(root), token='t')
    by_slug = {row['fs_slug']: row for row in data['platforms']}
    assert by_slug['snes']['folder'] == str(root / 'roms' / 'snes') and by_slug['snes']['ready']
    assert by_slug['gba']['folder'] == str(root / 'gba' / 'roms') and by_slug['gba']['platform'] == 'GBA'
    assert by_slug['n64']['folder'] is None and not by_slug['n64']['ready']
    assert by_slug['weird-thing']['platform'] is None
    assert seen[0][1] == {'Authorization': 'Bearer t'}


def test_import_creates_libraries_queues_scans_and_keeps_matches(db_session, romm):
    root, _seen = romm
    if db_session.execute(select(GlobalSettings)).scalars().first() is None:
        db_session.add(GlobalSettings())
        db_session.commit()
    scans = []
    result = romm_import.run_import(
        url='http://romm.lan', root=str(root), slugs=['snes', 'n64'], username='u', password='p',
        start_scan=lambda **kw: scans.append(kw) or {'status': 'queued'},
    )
    assert [row['fs_slug'] for row in result['created']] == ['snes']
    assert result['created'][0]['scan'] == 'queued'
    assert result['skipped'][0]['fs_slug'] == 'n64'
    library = db_session.execute(
        select(Library).filter_by(uuid=result['created'][0]['library_uuid'])).scalars().one()
    assert library.platform.name == 'SNES'
    assert scans[0]['folder_path'] == str(root / 'roms' / 'snes')

    folder = UnmatchedFolder(id=str(uuid4()), library_uuid=library.uuid, status='Unmatched',
                             folder_path=str(root / 'roms' / 'snes' / 'Chrono Trigger (USA).sfc'))
    db_session.add(folder)
    db_session.commit()
    waiting = romm_import.unmatched_with_hints()
    assert [row['igdb_id'] for row in waiting if row['library_uuid'] == library.uuid] == [1185]
    picks = []
    applied = romm_import.apply_hints(None, None, identify=lambda pick: picks.append(pick) or {'game_uuid': 'g'})
    assert applied['matched'] >= 1 and picks[0]['igdb_id'] == 1185


def test_login_is_required():
    with pytest.raises(romm_import.RommError):
        romm_import._auth_header(None, 'u', None)
    assert romm_import._auth_header(None, 'u', 'p')['Authorization'].startswith('Basic ')
