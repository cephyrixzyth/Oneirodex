"""Wikidata keyless fallback (INSP-7b): parsing, query safety and cascade wiring."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from oneirodex.utils import metadata_cascade as mc
from oneirodex.utils.providers import wikidata as wd


def _row(qid, **cells):
    row = {'item': {'type': 'uri', 'value': f'http://www.wikidata.org/entity/{qid}'}}
    for key, value in cells.items():
        row[key] = {'type': 'literal', 'value': value}
    return row


def test_rows_group_into_one_hit_per_item():
    rows = [
        _row('Q123', itemDescription='1997 action role-playing game',
             date='+1997-12-31T00:00:00Z', devLabel='Studio A', pubLabel='Pub A',
             genreLabel='action role-playing game'),
        _row('Q123', date='1997-03-01T00:00:00Z', devLabel='Studio A',
             pubLabel='Pub B', genreLabel='hack and slash'),
    ]
    hits = wd.parse_bindings('Some Game', rows, limit=5)
    assert len(hits) == 1
    hit = hits[0]
    assert hit['source'] == 'wikidata'
    assert hit['id'] == hit['wikidata_id'] == 'Q123'
    assert hit['name'] == 'Some Game'
    assert hit['url'] == 'https://www.wikidata.org/wiki/Q123'
    assert hit['summary'] == '1997 action role-playing game'
    assert hit['release_date'] == '1997-03-01'  # earliest date wins
    assert hit['developer'] == 'Studio A'
    assert hit['publisher'] == 'Pub A'
    assert hit['genres'] == ['action role-playing game', 'hack and slash']
    assert 'cover_url' not in hit


def test_bare_qid_labels_are_dropped():
    rows = [_row('Q9', devLabel='Q55555', genreLabel='Q1')]
    hit = wd.parse_bindings('X', rows, limit=5)[0]
    assert 'developer' not in hit and 'genres' not in hit


def test_two_items_stay_two_hits_so_the_cascade_can_skip_ambiguity():
    rows = [_row('Q1'), _row('Q2'), _row('Q3')]
    assert [h['id'] for h in wd.parse_bindings('Doom', rows, limit=2)] == ['Q1', 'Q2']


def test_query_escapes_the_title():
    query = wd.build_query('Evil "Game" \\ x\nDROP', 5)
    assert 'rdfs:label "Evil \\"Game\\" \\\\ x DROP"@en' in query
    assert 'wd:Q7889' in query


@pytest.fixture
def live(monkeypatch):
    monkeypatch.setattr(wd, '_live_lookups_allowed', lambda: True)


def test_suite_never_reaches_the_live_endpoint(monkeypatch):
    def boom(*_a, **_k):
        raise AssertionError('should not call out')

    monkeypatch.setattr('oneirodex.utils.http_retry.request_with_backoff', boom)
    assert wd.search_wikidata_games('Some Game') == []


def test_search_uses_polite_host_key_and_parses(monkeypatch, live):
    seen = {}

    def fake_request(url, **kwargs):
        seen['url'] = url
        seen.update(kwargs)
        payload = {'results': {'bindings': [_row('Q42', itemDescription='a game')]}}
        return SimpleNamespace(content=b'{}', json=lambda: payload)

    monkeypatch.setattr('oneirodex.utils.http_retry.request_with_backoff', fake_request)
    hits = wd.search_wikidata_games('  Hitchhiker  Game ', limit=10)
    assert seen['url'] == wd.WIKIDATA_SPARQL_URL
    assert seen['host_key'] == 'wikidata'
    assert 'Oneirodex' in seen['headers']['User-Agent']
    assert '"Hitchhiker Game"@en' in seen['params']['query']
    assert hits[0]['summary'] == 'a game'


@pytest.mark.parametrize('name', ['', '   ', 'x' * 300])
def test_search_skips_empty_or_oversized_names(monkeypatch, live, name):
    def boom(*_a, **_k):
        raise AssertionError('should not call out')

    monkeypatch.setattr('oneirodex.utils.http_retry.request_with_backoff', boom)
    assert wd.search_wikidata_games(name) == []


def test_search_swallows_network_errors(monkeypatch, live):
    def boom(*_a, **_k):
        raise RuntimeError('down')

    monkeypatch.setattr('oneirodex.utils.http_retry.request_with_backoff', boom)
    assert wd.search_wikidata_games('Some Game') == []


def test_wikidata_is_in_both_orders_within_the_default_window():
    pc = [s.id for s in mc.PC_ORDER]
    console = [s.id for s in mc.CONSOLE_ORDER]
    assert 'wikidata' in pc[:6]
    assert 'wikidata' in console[:6]


def test_cascade_fills_from_wikidata_hit(monkeypatch):
    def search(name, limit=10):
        return wd.parse_bindings(name, [_row('Q7', itemDescription='puzzle game',
                                             devLabel='Dev', genreLabel='puzzle')], 5)

    spec = mc.SourceSpec('wikidata', 'Wikidata', search_fn=search)
    monkeypatch.setattr(mc, 'disabled_enrich_sources', lambda: frozenset())
    monkeypatch.setattr(mc, 'CONSOLE_ORDER', (spec,))
    metadata, trace = mc.cascade_metadata('Tiny Puzzle', library_platform='SNES')
    assert metadata['summary'] == 'puzzle game'
    assert metadata['developer'] == 'Dev'
    assert trace.contributed == ['wikidata']
    assert 'wikidata_id' not in metadata


def test_wikidata_can_be_switched_off(monkeypatch):
    from oneirodex.utils import metadata_providers as mp

    monkeypatch.setattr(mp, 'resolve_metadata_providers',
                        lambda settings=None: {k: k != 'wikidata' for k in mp.PROVIDER_IDS})
    assert 'wikidata' in mp.disabled_enrich_sources()
