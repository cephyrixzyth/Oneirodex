"""Unit tests for companion lifecycle file store (no DB)."""

from pathlib import Path

from oneirodex.utils import client_lifecycle as cl


def test_save_lifecycle_records_merges_partial_snapshot(tmp_path, monkeypatch):
    monkeypatch.setattr(cl, '_library_root', lambda: str(tmp_path))

    cl.save_lifecycle_records(
        7,
        [
            {'game_uuid': 'a', 'state': 'installed'},
            {'game_uuid': 'b', 'state': 'downloaded'},
        ],
    )
    cl.save_lifecycle_records(
        7,
        [{'game_uuid': 'a', 'state': 'update_available'}],
    )

    mapping = cl.load_lifecycle_map(7)
    assert mapping == {
        'a': 'update_available',
        'b': 'downloaded',
    }
    store = Path(tmp_path) / 'client_lifecycle' / 'user_7.json'
    assert store.is_file()


def test_save_lifecycle_records_replace_wipes_missing(tmp_path, monkeypatch):
    monkeypatch.setattr(cl, '_library_root', lambda: str(tmp_path))

    cl.save_lifecycle_records(
        3,
        [
            {'game_uuid': 'keep', 'state': 'installed'},
            {'game_uuid': 'drop', 'state': 'downloaded'},
        ],
    )
    cl.save_lifecycle_records(
        3,
        [{'game_uuid': 'keep', 'state': 'installed'}],
        replace=True,
    )

    assert cl.load_lifecycle_map(3) == {'keep': 'installed'}


def test_device_records_stay_separate_and_merge_for_the_web(tmp_path, monkeypatch):
    monkeypatch.setattr(cl, '_library_root', lambda: str(tmp_path))

    cl.save_lifecycle_records(5, [{'game_uuid': 'a', 'state': 'installed'}], device_id='den')
    cl.save_lifecycle_records(5, [{'game_uuid': 'a', 'state': 'not_downloaded'},
                                  {'game_uuid': 'b', 'state': 'downloaded'}], device_id='office')

    assert cl.load_device_lifecycle_map(5, 'den') == {'a': 'installed'}
    assert cl.load_device_lifecycle_map(5, 'office') == {'a': 'not_downloaded', 'b': 'downloaded'}
    # The web sees a game installed on any device as installed.
    assert cl.load_lifecycle_map(5) == {'a': 'installed', 'b': 'downloaded'}
    assert cl.installed_device_ids(5, 'a') == ['den']
    assert cl.installed_game_uuids(5) == {'a'}

    # Uninstalling on the only device that had it clears the merged state.
    cl.save_lifecycle_records(5, [{'game_uuid': 'a', 'state': 'not_downloaded'}], device_id='den')
    assert cl.load_lifecycle_map(5)['a'] == 'not_downloaded'
    assert cl.installed_device_ids(5, 'a') == []


def test_last_seen_map_carries_over_until_a_device_reports(tmp_path, monkeypatch):
    monkeypatch.setattr(cl, '_library_root', lambda: str(tmp_path))
    # Written before devices were tracked (or by an older companion).
    cl.save_lifecycle_records(9, [{'game_uuid': 'old', 'state': 'installed'},
                                  {'game_uuid': 'kept', 'state': 'installed'}])

    # A device seen for the first time starts from the last-seen map.
    assert cl.load_device_lifecycle_map(9, 'new-pc') == {'old': 'installed', 'kept': 'installed'}

    cl.save_lifecycle_records(9, [{'game_uuid': 'old', 'state': 'not_downloaded'}], device_id='new-pc')
    assert cl.load_lifecycle_map(9) == {'old': 'not_downloaded', 'kept': 'installed'}
    assert cl.load_device_lifecycle_map(9, 'new-pc') == {'old': 'not_downloaded'}


def test_device_ids_are_validated_and_capped(tmp_path, monkeypatch):
    import pytest

    monkeypatch.setattr(cl, '_library_root', lambda: str(tmp_path))
    assert cl.clean_device_id(None) is None
    assert cl.clean_device_id('  ') is None
    assert cl.clean_device_id(' pc ') == 'pc'
    for bad in ('x' * 65, 'a\nb', 7):
        with pytest.raises(ValueError):
            cl.clean_device_id(bad)

    for index in range(cl._MAX_DEVICES + 3):
        cl.save_lifecycle_records(4, [{'game_uuid': 'g', 'state': 'installed'}],
                                  device_id=f'pc-{index:02d}')
    _, devices = cl._read_store(str(Path(tmp_path) / 'client_lifecycle' / 'user_4.json'))
    assert len(devices) == cl._MAX_DEVICES
    assert 'pc-00' not in devices and f'pc-{cl._MAX_DEVICES + 2:02d}' in devices
