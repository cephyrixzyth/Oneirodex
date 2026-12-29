"""What is inside an EPUB or a comic archive kept as a walkthrough.

Both are ZIP files somebody else made, so nothing in them is trusted: sizes are
capped while reading, XML goes through defusedxml, and a chapter leaves here as
a tree of a few plain elements that the page builds itself. No markup, style or
script from a book reaches the browser.
"""
from __future__ import annotations

import posixpath
import re
import zipfile
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

from defusedxml import ElementTree
from defusedxml.common import DefusedXmlException

MAX_FILES = 20_000
MAX_TEXT = 8 * 1024 * 1024
MAX_PICTURE = 32 * 1024 * 1024
MAX_CHAPTERS = 2_000
MAX_NODES = 60_000
MAX_DEPTH = 40

PICTURES = {'.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
            '.webp': 'image/webp'}

_KEEP = frozenset(
    'h1 h2 h3 h4 h5 h6 p ul ol li dl dt dd blockquote pre code strong b em i u s sub sup small br hr table thead '
    'tbody tfoot tr th td caption figure figcaption a img'.split())
_VOID = frozenset('br hr img image meta link input col source wbr area base embed'.split())
#: Their text is not reading matter either.
_DROP = frozenset('script style template iframe object noscript head title audio video math form'.split())
_PADDED = re.compile(r'\s+')


class BookError(ValueError):
    pass


def _open(path) -> zipfile.ZipFile:
    try:
        archive = zipfile.ZipFile(path)
    except (zipfile.BadZipFile, OSError):
        raise BookError('The file is damaged') from None
    if len(archive.infolist()) > MAX_FILES:
        archive.close()
        raise BookError('The file holds too many parts')
    return archive


def _read(archive: zipfile.ZipFile, name: str, limit: int) -> bytes:
    try:
        with archive.open(name) as handle:
            # The size in the directory can lie, so stop at the limit itself.
            data = handle.read(limit + 1)
    except (KeyError, RuntimeError, NotImplementedError, zipfile.BadZipFile, OSError, EOFError, ValueError):
        raise BookError('A part of the file could not be read') from None
    except Exception as exc:  # zlib.error, lzma errors: a damaged part, whatever packed it
        raise BookError('A part of the file could not be read') from exc
    if len(data) > limit:
        raise BookError('A part of the file is too large')
    return data


def _xml(archive: zipfile.ZipFile, name: str):
    try:
        return ElementTree.fromstring(_read(archive, name, MAX_TEXT))
    except (ElementTree.ParseError, DefusedXmlException, ValueError) as exc:
        if isinstance(exc, BookError):
            raise
        raise BookError('The book has a damaged list of contents') from None


def _tag(node) -> str:
    return str(node.tag).rpartition('}')[2]


def _all(root, tag: str) -> list:
    return [node for node in root.iter() if _tag(node) == tag]


def _text(node) -> str:
    return _PADDED.sub(' ', ''.join(node.itertext())).strip()[:200]


def _resolve(base: str, href: str) -> tuple[str, str]:
    """A link inside the book as (part, id); the part is '' when it leaves the archive."""
    link = urlsplit(href.strip())
    if link.scheme or link.netloc:
        return '', ''
    name = posixpath.normpath(posixpath.join(posixpath.dirname(base), unquote(link.path))) if link.path else base
    return ('' if name.startswith(('../', '/')) else name), unquote(link.fragment)[:200]


def kind_of(path_or_file) -> str | None:
    """'epub', 'comic', or None for any other ZIP."""
    with _open(path_or_file) as archive:
        names = archive.namelist()
        if 'META-INF/container.xml' in names:
            if 'META-INF/encryption.xml' in names and b'EncryptedData' in _read(
                    archive, 'META-INF/encryption.xml', MAX_TEXT) and 'META-INF/rights.xml' in names:
                raise BookError('This book is copy-protected and cannot be read here')
            _spine(archive)
            return 'epub'
        return 'comic' if _pages(archive) else None


def _spine(archive: zipfile.ZipFile) -> tuple[list[str], dict[str, str]]:
    """The parts in reading order, and the titles the book gives them."""
    roots = _all(_xml(archive, 'META-INF/container.xml'), 'rootfile')
    package = roots[0].get('full-path') if roots else None
    if not package:
        raise BookError('The book does not say where it starts')
    root = _xml(archive, package)
    items, contents = {}, []
    for item in _all(root, 'item'):
        name, _ = _resolve(package, item.get('href') or '')
        items[item.get('id')] = name
        if 'nav' in (item.get('properties') or '').split():
            contents.insert(0, name)
        elif item.get('media-type') == 'application/x-dtbncx+xml':
            contents.append(name)
    names = set(archive.namelist())
    order = [items.get(ref.get('idref')) for ref in _all(root, 'itemref')]
    parts = list(dict.fromkeys(name for name in order if name in names))[:MAX_CHAPTERS]
    if not parts:
        raise BookError('The book has no chapters')
    titles: dict[str, str] = {}
    for name in contents:
        try:
            for part, title in _titles(archive, name):
                titles.setdefault(part, title)
        except BookError:
            continue  # A book without usable titles still reads fine.
        if titles:
            break
    return parts, titles


def _titles(archive: zipfile.ZipFile, name: str):
    root = _xml(archive, name)
    for point in _all(root, 'navPoint'):
        label, content = _all(point, 'text'), _all(point, 'content')
        if label and content:
            yield _resolve(name, content[0].get('src') or '')[0], _text(label[0])
    for link in _all(root, 'a'):
        yield _resolve(name, link.get('href') or '')[0], _text(link)


def chapters(path: Path) -> list[str]:
    with _open(path) as archive:
        parts, titles = _spine(archive)
    return [titles.get(part) or f'Part {number}' for number, part in enumerate(parts, 1)]


class _Tree(HTMLParser):
    """Builds ``[tag, attributes or None, children]`` lists out of a chapter."""

    def __init__(self, part: str, parts: list[str]):
        super().__init__(convert_charrefs=True)
        self.part, self.places = part, {name: index for index, name in enumerate(parts)}
        self.root: list = []
        self.stack: list[tuple[str, list]] = [('', self.root)]
        self.dropped: list[str] = []
        self.nodes = 0

    def _link(self, href: str) -> dict:
        if re.match(r'https?://', href, re.I):
            return {'href': href[:2000]}
        name, anchor = _resolve(self.part, href)
        return {'to': self.places[name], 'id': anchor} if name in self.places else {}

    def _attributes(self, tag: str, raw: dict) -> dict | None:
        kept = {}
        if tag == 'a':
            kept = self._link(raw.get('href') or '') if raw.get('href') else {}
        elif tag == 'img':
            name, _ = _resolve(self.part, raw.get('src') or raw.get('xlink:href') or raw.get('href') or '')
            kept = {'src': name, 'alt': (raw.get('alt') or '')[:500]}
        elif tag in ('td', 'th'):
            for span in ('colspan', 'rowspan'):
                if str(raw.get(span) or '').isdigit():
                    kept[span] = min(int(raw[span]), 50)
        if raw.get('id') and 'id' not in kept:
            kept['anchor'] = raw['id'][:200]
        return kept or None

    def handle_starttag(self, tag, attrs):
        self._start(tag, attrs, tag in _VOID)

    def handle_startendtag(self, tag, attrs):
        self._start(tag, attrs, True)

    def _start(self, tag, attrs, closed):
        if self.dropped:
            if tag == self.dropped[0] and not closed:
                self.dropped.append(tag)
            return
        if tag in _DROP:
            if not closed:
                self.dropped.append(tag)
            return
        raw = {key: value for key, value in attrs if value is not None}
        # A cover is often a picture inside an SVG.
        tag = 'img' if tag == 'image' else tag
        if tag not in _KEEP:
            # What it holds stays; a jump to it lands on an empty mark.
            if raw.get('id'):
                self._add(['span', {'anchor': raw['id'][:200]}, []])
            return
        node = [tag, self._attributes(tag, raw), []]
        if tag == 'img' and PICTURES.get(posixpath.splitext(node[1]['src'])[1].lower()) is None:
            return
        self._add(node)
        if not closed and len(self.stack) < MAX_DEPTH:
            self.stack.append((tag, node[2]))

    def _add(self, node):
        self.nodes += 1
        if self.nodes <= MAX_NODES:
            self.stack[-1][1].append(node)

    def handle_endtag(self, tag):
        if self.dropped:
            if tag == self.dropped[0]:
                self.dropped.pop()
            return
        if any(open_tag == tag for open_tag, _ in self.stack):
            while self.stack.pop()[0] != tag:
                pass

    def handle_data(self, data):
        if self.dropped or not data:
            return
        inside_pre = any(tag == 'pre' for tag, _ in self.stack)
        text = data if inside_pre else _PADDED.sub(' ', data)
        if text != ' ' or len(self.stack) > 1:
            self._add(text)


def chapter(path: Path, number: int) -> list:
    with _open(path) as archive:
        parts, _ = _spine(archive)
        if not 0 <= number < len(parts):
            raise LookupError('That chapter is not in this book')
        data = _read(archive, parts[number], MAX_TEXT)
    tree = _Tree(parts[number], parts)
    tree.feed(data.decode('utf-16' if data[:2] in (b'\xff\xfe', b'\xfe\xff') else 'utf-8-sig', errors='replace'))
    tree.close()
    return tree.root


def _natural(name: str):
    return [(0, int(bit), '') if bit.isdigit() else (1, 0, bit.casefold()) for bit in re.split(r'(\d+)', name) if bit]


def _pages(archive: zipfile.ZipFile) -> list[str]:
    names = [item.filename for item in archive.infolist() if not item.is_dir()]
    return sorted((name for name in names
                   if posixpath.splitext(name)[1].lower() in PICTURES
                   and not posixpath.basename(name).startswith('.') and not name.startswith('__MACOSX/')),
                  key=_natural)


def pages(path: Path) -> list[str]:
    """The pictures of a comic archive, in reading order."""
    with _open(path) as archive:
        return _pages(archive)


def picture(path: Path, name: str) -> tuple[bytes, str]:
    media = PICTURES.get(posixpath.splitext(name)[1].lower())
    if media is None:
        raise LookupError('Picture not found')
    with _open(path) as archive:
        if name not in archive.NameToInfo:
            raise LookupError('Picture not found')
        return _read(archive, name, MAX_PICTURE), media
