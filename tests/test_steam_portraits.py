"""Real 2:3 Steam art for Discover's free-games and deals rows.

The guessed ``/steam/apps/<id>/library_600x900.jpg`` 404s for newer apps, so
those tiles fell back to a wide banner and letterboxed (not 2x3). These cover
the batched store lookup that replaces the guess.
"""
from oneirodex.utils import free_games as fg
from oneirodex.utils import steam_lookup
from oneirodex.utils import store_deals


class _Resp:
    status_code = 200

    def __init__(self, payload):
        self._payload = payload

    def json(self):
        return self._payload


def _clear():
    steam_lookup.clear_portrait_cache()


def test_portrait_from_assets_builds_hashed_url():
    url = steam_lookup._portrait_from_assets({
        'asset_url_format': 'steam/apps/42/${FILENAME}?t=1',
        'library_capsule': 'abc123/library_600x900.jpg',
    })
    assert url == (
        'https://shared.cloudflare.steamstatic.com/store_item_assets/'
        'steam/apps/42/abc123/library_600x900.jpg?t=1'
    )


def test_portrait_from_assets_rejects_missing_or_odd_paths():
    assert steam_lookup._portrait_from_assets({}) is None
    assert steam_lookup._portrait_from_assets({'asset_url_format': 'steam/apps/1/${FILENAME}'}) is None
    assert steam_lookup._portrait_from_assets({
        'asset_url_format': 'https://evil.example/${FILENAME}',
        'library_capsule': 'x.jpg',
    }) is None


def test_fetch_batch_parses_store_items(monkeypatch):
    payload = {'response': {'store_items': [
        {'appid': 1, 'assets': {'asset_url_format': 'steam/apps/1/${FILENAME}',
                                'library_capsule': 'h/library_600x900.jpg'}},
        {'appid': 2, 'assets': {'asset_url_format': 'steam/apps/2/${FILENAME}',
                                'header': 'header.jpg'}},
    ]}}
    monkeypatch.delenv('PYTEST_CURRENT_TEST', raising=False)
    monkeypatch.setattr(steam_lookup, 'safe_request', lambda *a, **k: _Resp(payload))
    found = steam_lookup._fetch_portrait_batch(['1', '2', '3'], timeout=1)
    assert found['1'].endswith('steam/apps/1/h/library_600x900.jpg')
    assert found['2'] is None
    assert found['3'] is None


def test_portraits_are_memoized_and_failures_not_cached(monkeypatch):
    _clear()
    calls = []

    def fake_batch(appids, *, timeout):
        calls.append(list(appids))
        return None if len(calls) == 1 else {a: f'https://x/{a}.jpg' for a in appids}

    monkeypatch.setattr(steam_lookup, '_fetch_portrait_batch', fake_batch)
    assert steam_lookup.steam_portraits_for_apps(['10', 'bad', '10']) == {}
    assert steam_lookup.steam_portraits_for_apps(['10']) == {'10': 'https://x/10.jpg'}
    assert steam_lookup.steam_portraits_for_apps(['10']) == {'10': 'https://x/10.jpg'}
    assert calls == [['10'], ['10']]
    _clear()


def test_free_game_steam_guess_swaps_to_real_portrait_or_igdb(monkeypatch):
    _clear()
    guess = fg._steam_portrait_capsule_url
    offers = [
        {'store': 'steam', 'title': 'Has Art', 'image_url': guess('1')},
        {'store': 'steam', 'title': 'No Art', 'image_url': guess('2')},
        {'store': 'steam', 'title': 'Unknown', 'image_url': guess('3')},
    ]
    monkeypatch.setattr(
        steam_lookup, 'steam_portraits_for_apps',
        lambda ids: {'1': 'https://real/1.jpg', '2': None},
    )
    fg.resolve_steam_portraits(offers)
    assert offers[0]['image_url'] == 'https://real/1.jpg' and offers[0]['portrait'] is True
    assert offers[1]['image_url'].endswith('/steam/apps/2/header.jpg')
    assert offers[1]['portrait'] is False
    assert offers[2]['image_url'] == guess('3') and 'portrait' not in offers[2]


def test_collect_remote_offers_sends_wide_only_offers_to_igdb(monkeypatch):
    guess = fg._steam_portrait_capsule_url
    monkeypatch.setattr(fg, 'fetch_epic_free_games', lambda: [
        {'store': 'epic', 'external_id': 'e1', 'title': 'Wide Epic',
         'image_url': 'https://epic/wide.jpg', 'portrait': False},
    ])
    monkeypatch.setattr(fg, 'fetch_steam_free_games', lambda: [
        {'store': 'steam', 'external_id': '2', 'title': 'No Art', 'image_url': guess('2')},
    ])
    monkeypatch.setattr(fg, 'fetch_gamerpower_giveaways', lambda: [])
    monkeypatch.setattr(steam_lookup, 'steam_portraits_for_apps', lambda ids: {'2': None})
    monkeypatch.setattr(fg, '_cover_lookup_enabled', lambda: True)
    monkeypatch.setattr(fg, 'igdb_cover_for_title', lambda title: f'https://igdb/{title}.jpg')
    out = fg.collect_remote_offers()
    assert out['epic'][0]['image_url'] == 'https://igdb/Wide Epic.jpg'
    assert out['steam'][0]['image_url'] == 'https://igdb/No Art.jpg'


def test_epic_tall_image_detection():
    assert fg._epic_has_tall_image([{'type': 'OfferImageTall', 'url': 'u'}])
    assert not fg._epic_has_tall_image([{'type': 'OfferImageWide', 'url': 'u'}])
    assert not fg._epic_has_tall_image(None)


def test_deal_portraits_resolve_and_fall_back_to_banner(monkeypatch):
    rows = [
        {'steam_app_id': '1', 'image_url': 'guess1', 'image_fallback_url': 'thumb1'},
        {'steam_app_id': '2', 'image_url': 'guess2', 'image_fallback_url': 'thumb2'},
        {'steam_app_id': '3', 'image_url': 'guess3', 'image_fallback_url': 'thumb3'},
        {'steam_app_id': None, 'image_url': 'boxart', 'image_fallback_url': None},
    ]
    monkeypatch.setattr(
        steam_lookup, 'steam_portraits_for_apps',
        lambda ids: {'1': 'https://real/1.jpg', '2': None},
    )
    store_deals.resolve_deal_portraits(rows)
    assert rows[0]['image_url'] == 'https://real/1.jpg'
    assert rows[1]['image_url'] == 'thumb2' and rows[1]['image_fallback_url'] is None
    assert rows[2]['image_url'] == 'guess3' and rows[2]['image_fallback_url'] == 'thumb3'
    assert rows[3]['image_url'] == 'boxart'
