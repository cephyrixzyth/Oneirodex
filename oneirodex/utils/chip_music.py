"""Music in a console's own format (NSF, SPC, VGM …) and tracker modules, made playable.

Such a file is a small program for the console's sound chip, not a recording,
so a browser cannot play it. Two small system libraries can: libgme for the
chips and libopenmpt for modules. They are native code reading files from
anywhere, so they run in a process of their own: this same file, started as a
script. A file that crashes them costs one track, not the server.

One chip file often holds a game's whole soundtrack. ``tracks`` lists what is
inside, and a track is named ``file.nsf#3``.
"""
from __future__ import annotations

import ctypes
import json
import os
import sys

CHIP = ('.ay', '.gbs', '.gym', '.hes', '.kss', '.nsf', '.nsfe', '.sap', '.spc', '.vgm', '.vgz')
MODULE = ('.mod', '.xm', '.s3m', '.it', '.mptm')
RATE = 44100
MAX_BYTES = 32 * 1024 * 1024
MAX_SECONDS = 600
MAX_INSIDE = 256
FADE_SECONDS = 8
KEEP = 24
_LIBRARIES = {'gme': ('libgme.so.0', 'libgme.so.1', 'libgme.dylib'),
              'openmpt': ('libopenmpt.so.0', 'libopenmpt.0.dylib')}


# -- asked by the app -----------------------------------------------------------

_present: dict[str, bool] = {}
_inside: dict[tuple[str, int], list[str]] = {}


def _has(library: str) -> bool:
    if library not in _present:
        # Loading maps the library into this process; none of its code reads a file here.
        _present[library] = _load(library) is not None
    return _present[library]


def playable(ending: str) -> bool:
    return (ending in CHIP and _has('gme')) or (ending in MODULE and _has('openmpt'))


def _run(*arguments: str, seconds: int) -> bytes | None:
    import subprocess

    try:
        done = subprocess.run([sys.executable, '-I', os.path.abspath(__file__), *arguments], capture_output=True,
                              timeout=seconds, stdin=subprocess.DEVNULL, check=False)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return done.stdout if done.returncode == 0 else None


def tracks(path: str) -> list[str]:
    """The titles inside a file, "" where it gives none. Empty when it cannot be read."""
    try:
        key = (path, os.stat(path).st_mtime_ns)
    except OSError:
        return []
    if key not in _inside:
        out = _run('list', path, seconds=20)
        try:
            found = [str(title)[:200] for title in json.loads(out or b'[]')][:MAX_INSIDE]
        except ValueError:
            found = []
        if len(_inside) > 2000:
            _inside.clear()
        _inside[key] = found
    return _inside[key]


def recording(path: str, number: int) -> str:
    """A WAV of track ``number`` (from 1). The last few made are kept."""
    import hashlib
    import tempfile

    info = os.stat(path)
    name = hashlib.sha256(f'{path}\0{info.st_mtime_ns}\0{info.st_size}\0{number}'.encode()).hexdigest()[:32]
    folder = os.path.join(tempfile.gettempdir(), f'oneirodex-chip-music-{os.getpid()}')
    os.makedirs(folder, mode=0o700, exist_ok=True)
    made = os.path.join(folder, f'{name}.wav')
    if os.path.isfile(made):
        os.utime(made)
        return made
    handle, part = tempfile.mkstemp(suffix='.part', dir=folder)
    os.close(handle)
    if _run('play', path, str(number), part, seconds=60) is None:
        os.unlink(part)
        raise LookupError('This track could not be read')
    os.replace(part, made)
    kept = sorted((entry for entry in os.scandir(folder) if entry.name.endswith('.wav')),
                  key=lambda entry: entry.stat().st_mtime, reverse=True)
    for entry in kept[KEEP:]:
        os.unlink(entry.path)
    return made


# -- the script: native code from here on ------------------------------------------

def _load(library: str):
    for name in _LIBRARIES[library]:
        try:
            return ctypes.CDLL(name)
        except OSError:
            continue
    return None


class _GmeInfo(ctypes.Structure):
    _fields_ = [('length', ctypes.c_int), ('intro', ctypes.c_int), ('loop', ctypes.c_int), ('play', ctypes.c_int),
                ('spare', ctypes.c_int * 12), ('system', ctypes.c_char_p), ('game', ctypes.c_char_p),
                ('song', ctypes.c_char_p)]


def _title(raw: bytes | None) -> str:
    return ' '.join((raw or b'').decode('utf-8', 'replace').split()).strip('<?>').strip()


class _Chip:
    def __init__(self, data: bytes):
        self.library = _load('gme')
        self.library.gme_open_data.restype = self.library.gme_start_track.restype = ctypes.c_char_p
        self.library.gme_play.restype = self.library.gme_track_info.restype = ctypes.c_char_p
        self.emulator = ctypes.c_void_p()
        problem = self.library.gme_open_data(data, ctypes.c_long(len(data)), ctypes.byref(self.emulator), RATE)
        if problem:
            raise ValueError(problem.decode('utf-8', 'replace'))
        self.count = self.library.gme_track_count(self.emulator)

    def _info(self, number: int) -> tuple[str, int]:
        info = ctypes.POINTER(_GmeInfo)()
        if self.library.gme_track_info(self.emulator, ctypes.byref(info), number):
            return '', 150_000
        return _title(info.contents.song), info.contents.play

    def titles(self) -> list[str]:
        return [self._info(number)[0] for number in range(min(self.count, MAX_INSIDE))]

    def sound(self, number: int):
        if not 0 <= number < self.count:
            raise ValueError('No such track')
        length = min(max(self._info(number)[1], 1000) / 1000, MAX_SECONDS)
        problem = self.library.gme_start_track(self.emulator, number)
        if problem:
            raise ValueError(problem.decode('utf-8', 'replace'))
        self.library.gme_set_fade(self.emulator, int(length * 1000))
        buffer = (ctypes.c_short * (RATE * 2))()
        for _second in range(int(length) + FADE_SECONDS + 1):
            if self.library.gme_track_ended(self.emulator) or self.library.gme_play(
                    self.emulator, len(buffer), buffer):
                break
            yield bytes(buffer)


class _Module:
    count = 1

    def __init__(self, data: bytes):
        self.library = _load('openmpt')
        create = self.library.openmpt_module_create_from_memory2
        create.restype = ctypes.c_void_p
        self.module = ctypes.c_void_p(create(data, ctypes.c_size_t(len(data)), *([None] * 7)))
        if not self.module:
            raise ValueError('Not a module')

    def titles(self) -> list[str]:
        self.library.openmpt_module_get_metadata.restype = ctypes.c_char_p
        return [_title(self.library.openmpt_module_get_metadata(self.module, b'title'))]

    def sound(self, _number: int):
        read = self.library.openmpt_module_read_interleaved_stereo
        read.restype = ctypes.c_size_t
        buffer = (ctypes.c_short * (RATE * 2))()
        for _second in range(MAX_SECONDS):
            frames = read(self.module, RATE, ctypes.c_size_t(RATE), buffer)
            if not frames:
                break
            yield bytes(buffer)[:frames * 4]


def _open(path: str):
    with open(path, 'rb') as file:
        data = file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError('Too big')
    if data[:2] == b'\x1f\x8b':  # .vgz: libgme unpacks it, but trusts its size
        import zlib

        data = zlib.decompressobj(31).decompress(data, MAX_BYTES)
    return (_Module if os.path.splitext(path)[1].lower() in MODULE else _Chip)(data)


def _main(arguments: list[str]) -> int:
    try:
        import resource

        resource.setrlimit(resource.RLIMIT_AS, (1024 ** 3, 1024 ** 3))
        resource.setrlimit(resource.RLIMIT_CPU, (60, 60))
    except (ImportError, ValueError, OSError):
        pass
    opened = _open(arguments[1])
    if arguments[0] == 'list':
        sys.stdout.write(json.dumps(opened.titles()))
        return 0
    import wave

    with wave.open(arguments[3], 'wb') as out:
        out.setnchannels(2)
        out.setsampwidth(2)
        out.setframerate(RATE)
        for step in opened.sound(int(arguments[2]) - 1):
            out.writeframesraw(step)
    return 0


if __name__ == '__main__':
    sys.exit(_main(sys.argv[1:]))
