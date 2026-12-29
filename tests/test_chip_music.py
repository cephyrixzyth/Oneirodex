"""Music in a console's own format, found in a soundtrack folder and made playable."""
from __future__ import annotations

import json
import struct
import wave

import pytest

from oneirodex.models import GameTrack
from oneirodex.utils import chip_music, soundtracks


def _nsf(songs: int) -> bytes:
    """A NES sound file that plays one steady note, another one for each song."""
    init = bytes.fromhex('8510a9018d1540a9bf8d0040a9008d0140a5100a0a0a0a0a69608d0240a9018d034060')
    names = b''.join(text.ljust(32, b'\0') for text in (b'Harbour', b'Somebody', b'2026'))
    return (b'NESM\x1a\x01' + bytes([songs, 1]) + struct.pack('<HHH', 0x8000, 0x8000, 0x8000 + len(init)) + names
            + struct.pack('<H', 16666) + bytes(8) + struct.pack('<H', 20000) + bytes(6) + init + b'\x60')


@pytest.fixture
def folder(tmp_path):
    music = tmp_path / 'Soundtrack'
    music.mkdir()
    (music / '01 - Harbour.nsf').write_bytes(_nsf(3))
    (music / 'Song #2.mp3').write_bytes(b'x')
    return tmp_path


def test_each_song_inside_a_chip_file_is_a_track(folder, monkeypatch):
    monkeypatch.setattr(chip_music, '_present', {'gme': True, 'openmpt': False})
    calls = []

    def run(*arguments, seconds):
        calls.append(arguments)
        if arguments[0] == 'list':
            return json.dumps(['Title', '', 'Title']).encode()
        with open(arguments[3], 'wb') as out:
            out.write(b'RIFF')
        return b''

    monkeypatch.setattr(chip_music, '_run', run)
    (folder / 'Soundtrack' / 'tune.xm').write_bytes(b'x')
    found = soundtracks.find_tracks(str(folder))
    assert found == [('Soundtrack/01 - Harbour.nsf#1', 'Title'), ('Soundtrack/01 - Harbour.nsf#2', 'Harbour 2'),
                     ('Soundtrack/01 - Harbour.nsf#3', 'Title'), ('Soundtrack/Song #2.mp3', 'Song #2')]
    soundtracks.find_tracks(str(folder))
    assert len(calls) == 1  # looked into once while it stays the same

    track = GameTrack(path='Soundtrack/01 - Harbour.nsf#2', title='Harbour 2')
    source = folder / 'Soundtrack' / '01 - Harbour.nsf'
    made = soundtracks.heard(track, source)
    assert made.read_bytes() == b'RIFF' and calls[-1][:3] == ('play', str(source), '2')
    assert soundtracks.heard(track, source) == made and len(calls) == 2
    plain = folder / 'Soundtrack' / 'Song #2.mp3'
    assert soundtracks.heard(GameTrack(path='Soundtrack/Song #2.mp3', title='x'), plain) == plain


def test_without_the_library_chip_files_are_left_alone(folder, monkeypatch):
    monkeypatch.setattr(chip_music, '_present', {'gme': False, 'openmpt': False})
    assert [title for _path, title in soundtracks.find_tracks(str(folder))] == ['Song #2']


def test_a_real_file_becomes_sound(folder):
    if not chip_music.playable('.nsf'):
        pytest.skip('libgme is not installed here')
    source = str(folder / 'Soundtrack' / '01 - Harbour.nsf')
    assert len(chip_music.tracks(source)) == 3
    with wave.open(chip_music.recording(source, 2)) as sound:
        assert sound.getnframes() > 60 * chip_music.RATE
        assert max(sound.readframes(2000)) > 0
    with pytest.raises(LookupError):
        chip_music.recording(source, 9)
    broken = folder / 'Soundtrack' / 'broken.spc'
    broken.write_bytes(b'\x01' * 3000)
    assert chip_music.tracks(str(broken)) == []
