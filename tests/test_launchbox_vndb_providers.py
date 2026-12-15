"""LaunchBox Games DB (offline dump) and VNDB (keyless) enrichment sources."""

from __future__ import annotations

import zipfile

import pytest

from oneirodex.utils import metadata_cascade as mc
from oneirodex.utils.providers import launchbox as lb
from oneirodex.utils.providers import vndb

_XML = """<?xml version="1.0" encoding="utf-8"?>
<LaunchBox>
  <Game>
    <Name>Star Quest</Name>
    <ReleaseDate>1991-07-01T00:00:00-04:00</ReleaseDate>
    <Overview>A space adventure.</Overview>
    <DatabaseID>100</DatabaseID>
    <Platform>Super Nintendo Entertainment System</Platform>
    <Genres>Action; Adventure</Genres>
    <Developer>Orbit Soft</Developer>
    <Publisher>Orbit Pub</Publisher>
  </Game>
  <Game>
    <Name>Star Quest</Name>
    <ReleaseYear>1992</ReleaseYear>
    <Overview>The Genesis port.</Overview>
    <DatabaseID>101</DatabaseID>
    <Platform>Sega Genesis</Platform>
  </Game>
  <GameAlternateName>
    <AlternateName>Hoshi no Quest</AlternateName>
    <DatabaseID>100</DatabaseID>
    <Region>Japan</Region>
  </GameAlternateName>
  <GameImage>
    <DatabaseID>100</DatabaseID>
    <FileName>jp-front.png</FileName>
    <Type>Box - Front</Type>
    <Region>Japan</Region>
  </GameImage>
  <GameImage>
    <DatabaseID>100</DatabaseID>
    <FileName>na-front.png</FileName>
    <Type>Box - Front</Type>
    <Region>North America</Region>
  </GameImage>
  <GameImage>
    <DatabaseID>100</DatabaseID>
    <FileName>shot.png</FileName>
    <Type>Screenshot - Gameplay</Type>
  </GameImage>
</LaunchBox>
"""


@pytest.fixture
def dump(tmp_path, monkeypatch):
    archive = tmp_path / 'Metadata.zip'
    with zipfile.ZipFile(archive, 'w') as zf:
        zf.writestr('Metadata.xml', _XML)
    monkeypatch.setenv('LAUNCHBOX_METADATA_PATH', str(archive))
    monkeypatch.setenv('LAUNCHBOX_CACHE_DIR', str(tmp_path / 'cache'))
    monkeypatch.delenv('LAUNCHBOX_METADATA_DOWNLOAD', raising=False)
    return archive


def test_unconfigured_launchbox_is_a_silent_miss(monkeypatch):
    monkeypatch.delenv('LAUNCHBOX_METADATA_PATH', raising=False)
    monkeypatch.delenv('LAUNCHBOX_METADATA_DOWNLOAD', raising=False)
    assert lb.is_configured() is False
    assert lb.search_launchbox_games('Star Quest') == []


def test_platform_narrows_to_one_hit_with_best_cover(dump):
    hits = lb.search_launchbox_games('Star Quest', platform='SNES')
    assert len(hits) == 1
    hit = hits[0]
    assert hit['launchbox_id'] == '100'
    assert hit['summary'] == 'A space adventure.'
    assert hit['release_date'] == '1991-07-01'
    assert hit['developer'] == 'Orbit Soft'
    assert hit['genres'] == ['Action', 'Adventure']
    assert hit['cover_url'] == 'https://images.launchbox-app.com/na-front.png'


def test_without_platform_both_ports_come_back(dump):
    hits = lb.search_launchbox_games('star quest')
    assert {h['launchbox_id'] for h in hits} == {'100', '101'}
    genesis = next(h for h in hits if h['launchbox_id'] == '101')
    assert genesis['release_date'] == '1992'
    assert 'cover_url' not in genesis


def test_alternate_names_match_and_keep_the_query_name(dump):
    hits = lb.search_launchbox_games('Hoshi no Quest', platform='SNES')
    assert [h['name'] for h in hits] == ['Hoshi no Quest']


def test_index_is_reused_until_the_dump_changes(dump, monkeypatch):
    lb.search_launchbox_games('Star Quest')
    calls = []
    real_build = lb.build_index
    monkeypatch.setattr(lb, 'build_index', lambda *a: calls.append(a) or real_build(*a))
    lb.search_launchbox_games('Star Quest')
    assert calls == []


def test_cascade_uses_launchbox_first_for_consoles(dump, monkeypatch):
    monkeypatch.setattr(mc, 'disabled_enrich_sources', lambda: frozenset())
    metadata, trace = mc.cascade_metadata('Star Quest', library_platform='SNES', max_sources=1)
    assert trace.queried == ['launchbox']
    assert metadata['summary'] == 'A space adventure.'


def test_cascade_drops_unconfigured_launchbox_before_the_window(monkeypatch):
    monkeypatch.delenv('LAUNCHBOX_METADATA_PATH', raising=False)
    monkeypatch.delenv('LAUNCHBOX_METADATA_DOWNLOAD', raising=False)
    monkeypatch.setattr(mc, 'disabled_enrich_sources', lambda: frozenset())
    seen = []
    spec = mc.SourceSpec('thegamesdb', 'TGDB', search_fn=lambda n, limit=10: seen.append(n) or [])
    monkeypatch.setattr(mc, 'CONSOLE_ORDER', (mc._LAUNCHBOX, spec))
    _metadata, trace = mc.cascade_metadata('Star Quest', library_platform='SNES', max_sources=1)
    assert trace.queried == ['thegamesdb']


def _vn(**overrides):
    item = {
        'id': 'v17',
        'title': 'Moon Letters',
        'alttitle': 'Tsuki no Tegami',
        'titles': [{'title': 'Moon Letters'}, {'title': 'Lettres de lune'}],
        'description': 'A [url=https://x]quiet[/url] story.[spoiler]twist[/spoiler]',
        'released': '2009-04-24',
        'developers': [{'name': 'Lantern'}],
        'image': {'url': 'https://t.vndb.org/cv/1.jpg', 'sexual': 0, 'violence': 0},
        'tags': [
            {'name': 'Romance', 'rating': 2.5, 'spoiler': 0, 'category': 'cont'},
            {'name': 'Big Twist', 'rating': 2.9, 'spoiler': 2, 'category': 'cont'},
            {'name': 'Male Protagonist', 'rating': 2.8, 'spoiler': 0, 'category': 'tech'},
        ],
    }
    item.update(overrides)
    return item


def test_vndb_parse_matches_any_title_and_cleans_markup():
    hits = vndb.parse_results('lettres de lune', [_vn()], 5)
    assert len(hits) == 1
    hit = hits[0]
    assert hit['name'] == 'lettres de lune'
    assert hit['summary'] == 'A quiet story.'
    assert hit['release_date'] == '2009-04-24'
    assert hit['developer'] == 'Lantern'
    assert hit['genres'] == ['Romance']
    assert hit['cover_url'] == 'https://t.vndb.org/cv/1.jpg'


def test_vndb_drops_flagged_covers_and_non_matches():
    flagged = _vn(image={'url': 'https://t.vndb.org/cv/2.jpg', 'sexual': 1.2, 'violence': 0})
    assert 'cover_url' not in vndb.parse_results('Moon Letters', [flagged], 5)[0]
    assert vndb.parse_results('Moon', [_vn()], 5) == []


def test_vndb_never_calls_out_under_pytest(monkeypatch):
    def boom(*_a, **_k):
        raise AssertionError('network')

    monkeypatch.setattr('oneirodex.utils.http_safe.safe_request', boom)
    assert vndb.search_vndb_games('Moon Letters') == []


def test_vndb_search_posts_and_parses(monkeypatch):
    monkeypatch.setattr(vndb, '_live_lookups_allowed', lambda: True)
    monkeypatch.setattr('oneirodex.utils.http_retry.throttle', lambda _k: None)
    sent = {}

    class _Resp:
        status_code = 200
        content = b'{}'

        def json(self):
            return {'results': [_vn()]}

    def fake(method, url, **kwargs):
        sent.update(method=method, url=url, **kwargs)
        return _Resp()

    monkeypatch.setattr('oneirodex.utils.http_safe.safe_request', fake)
    hits = vndb.search_vndb_games('Moon Letters')
    assert sent['method'] == 'POST' and sent['url'] == vndb.VNDB_VN_URL
    assert sent['json']['filters'] == ['search', '=', 'Moon Letters']
    assert hits[0]['vndb_id'] == 'v17'


def test_new_sources_have_switches():
    from oneirodex.utils import metadata_providers as mp

    assert {'launchbox', 'vndb'} <= set(mp.PROVIDER_IDS)
