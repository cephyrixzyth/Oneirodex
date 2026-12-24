"""Deep-discount Discover row (CheapShark, read-only)."""

from __future__ import annotations

from oneirodex.utils import store_deals
from oneirodex.utils import store_deals_poller


class _FakeResponse:
    def __init__(self, payload):
        self._payload = payload

    def json(self):
        return self._payload


def _reset_cache():
    store_deals._cache['next_fetch'] = None
    store_deals._cache['rows'] = []


def _payload():
    return [
        {
            'dealID': 'a1',
            'title': 'Owned Steam Hit',
            'storeID': '1',
            'savings': '90.0',
            'salePrice': '1.99',
            'normalPrice': '19.99',
            'steamAppID': '42',
            'thumb': 'https://example.test/a.jpg',
        },
        {
            'dealID': 'b2',
            'title': 'Deep Cut Adventure',
            'storeID': '7',
            'savings': '80.0',
            'salePrice': '2.00',
            'normalPrice': '10.00',
            'steamAppID': None,
            'thumb': 'https://example.test/b.jpg',
        },
        {
            'dealID': 'c3',
            'title': 'Mild Sale',
            'storeID': '1',
            'savings': '20.0',
            'salePrice': '8.00',
            'normalPrice': '10.00',
            'steamAppID': '99',
            'thumb': None,
        },
        {
            'dealID': 'free1',
            'title': 'Free Promotion Duplicate',
            'storeID': '25',
            'savings': '100.0',
            'salePrice': '0.00',
            'normalPrice': '29.99',
            'steamAppID': None,
            'thumb': 'https://example.test/free.jpg',
        },
    ]


def test_list_deep_discount_articles_keeps_steep_savings_and_skips_owned(monkeypatch):
    _reset_cache()
    captured = {}

    def fake_get(*args, **kwargs):
        captured['args'] = args
        captured['kwargs'] = kwargs
        return _FakeResponse(_payload())

    monkeypatch.setattr(store_deals, 'request_with_backoff', fake_get)
    monkeypatch.setattr(
        store_deals,
        '_owned_keys',
        lambda _user: ({('steam', '42')}, {'owned steam hit'}),
    )

    articles = store_deals.list_deep_discount_articles(object(), limit=10)
    assert len(articles) == 1
    assert articles[0]['kind'] == 'deal'
    assert articles[0]['title'] == 'Deep Cut Adventure'
    assert articles[0]['store'] == 'gog'
    assert articles[0]['savings'] == 80
    assert articles[0]['href'].startswith('https://www.cheapshark.com/redirect?dealID=')
    params = captured['kwargs']['params']
    assert params['desc'] == '0'
    assert params['sortBy'] == 'Savings'
    assert captured['kwargs']['headers']['User-Agent'] == store_deals.USER_AGENT
    assert 'python-requests' not in captured['kwargs']['headers']['User-Agent']


def test_steam_deals_prefer_portrait_library_art_and_keep_thumbnail_fallback(monkeypatch):
    monkeypatch.setattr(store_deals, 'request_with_backoff', lambda *args, **kwargs: _FakeResponse(_payload()))

    deals = store_deals.fetch_cheapshark_deals()

    steam = next(row for row in deals if row['deal_id'] == 'a1')
    gog = next(row for row in deals if row['deal_id'] == 'b2')
    assert steam['image_url'] == 'https://cdn.cloudflare.steamstatic.com/steam/apps/42/library_600x900_2x.jpg'
    assert steam['image_fallback_url'] == 'https://example.test/a.jpg'
    assert gog['image_url'] == 'https://example.test/b.jpg'
    assert gog['image_fallback_url'] is None


def test_failed_fetch_keeps_stale_snapshot(monkeypatch):
    _reset_cache()
    monkeypatch.setattr(
        store_deals,
        'request_with_backoff',
        lambda *args, **kwargs: _FakeResponse(_payload()),
    )
    first = store_deals.cached_deep_discounts(force=True)
    assert [row['deal_id'] for row in first] == ['a1', 'b2']

    monkeypatch.setattr(
        store_deals,
        'request_with_backoff',
        lambda *args, **kwargs: None,
    )
    stale = store_deals.cached_deep_discounts(force=True)
    assert [row['deal_id'] for row in stale] == [row['deal_id'] for row in first]


def test_successful_empty_pull_clears_snapshot(monkeypatch):
    _reset_cache()
    monkeypatch.setattr(
        store_deals,
        'request_with_backoff',
        lambda *args, **kwargs: _FakeResponse(_payload()),
    )
    first = store_deals.cached_deep_discounts(force=True)
    assert [row['deal_id'] for row in first] == ['a1', 'b2']

    monkeypatch.setattr(
        store_deals,
        'request_with_backoff',
        lambda *args, **kwargs: _FakeResponse([]),
    )
    empty = store_deals.cached_deep_discounts(force=True)
    assert empty == []


def test_below_threshold_pull_clears_snapshot(monkeypatch):
    _reset_cache()
    monkeypatch.setattr(
        store_deals,
        'request_with_backoff',
        lambda *args, **kwargs: _FakeResponse(_payload()),
    )
    assert store_deals.cached_deep_discounts(force=True)

    mild = [row for row in _payload() if float(row['savings']) < 75]
    monkeypatch.setattr(
        store_deals,
        'request_with_backoff',
        lambda *args, **kwargs: _FakeResponse(mild),
    )
    assert store_deals.cached_deep_discounts(force=True) == []


def test_store_deals_row_is_registered():
    from oneirodex.utils.discover_providers import _REGISTRY

    assert 'store_deals' in _REGISTRY
    spec, _selector = _REGISTRY['store_deals']
    assert spec.item_kind == 'articles'


def test_store_deals_scheduler_starts_once():
    first = store_deals_poller.start_store_deals_scheduler(object())
    try:
        thread = first.thread
        assert thread.name == 'oneirodex-store-deals'
        assert store_deals_poller.start_store_deals_scheduler(object()).thread is thread
    finally:
        first.stop()
    assert not thread.is_alive()


def _itad_payload():
    return {
        'list': [
            {
                'id': 'g-1',
                'title': 'Deep Cut Adventure',
                'type': 'game',
                'assets': {'boxart': 'https://example.test/box.jpg'},
                'deal': {
                    'shop': {'id': 35, 'name': 'GOG'},
                    'price': {'amount': 2.0, 'currency': 'USD'},
                    'regular': {'amount': 10.0, 'currency': 'USD'},
                    'historyLow': {'amount': 2.0, 'currency': 'USD'},
                    'cut': 80,
                    'url': 'https://itad.link/abc/',
                },
            },
            {
                'id': 'g-2',
                'title': 'Only On ITAD',
                'type': 'game',
                'assets': {},
                'deal': {
                    'shop': {'id': 37, 'name': 'Humble'},
                    'price': {'amount': 1.5, 'currency': 'USD'},
                    'regular': {'amount': 15.0, 'currency': 'USD'},
                    'historyLow': {'amount': 0.99, 'currency': 'USD'},
                    'cut': 90,
                    'url': 'https://itad.link/def/',
                },
            },
            {
                'id': 'g-3',
                'title': 'Shallow',
                'type': 'game',
                'deal': {
                    'shop': {'id': 61},
                    'price': {'amount': 9.0},
                    'cut': 10,
                    'url': 'https://itad.link/x/',
                },
            },
            {
                'id': 'dlc',
                'title': 'Some DLC',
                'type': 'dlc',
                'deal': {'shop': {'id': 61}, 'price': {'amount': 1.0}, 'cut': 95, 'url': 'https://itad.link/y/'},
            },
        ]
    }


def test_itad_is_skipped_without_a_key(monkeypatch):
    monkeypatch.delenv('ITAD_API_KEY', raising=False)

    def boom(*_a, **_k):
        raise AssertionError('no ITAD call without a key')

    monkeypatch.setattr(store_deals, 'request_with_backoff', boom)
    assert store_deals.fetch_itad_deals() == []


def test_itad_deals_parse_and_merge_with_cheapshark(monkeypatch):
    _reset_cache()
    monkeypatch.setenv('ITAD_API_KEY', 'k')
    calls = []

    def fake_get(url, *args, **kwargs):
        calls.append((url, kwargs))
        if 'isthereanydeal' in url:
            return _FakeResponse(_itad_payload())
        return _FakeResponse(_payload())

    monkeypatch.setattr(store_deals, 'request_with_backoff', fake_get)
    monkeypatch.setattr(store_deals, '_owned_keys', lambda _user: (set(), set()))

    itad = store_deals.fetch_itad_deals()
    assert [row['title'] for row in itad] == ['Deep Cut Adventure', 'Only On ITAD']
    assert itad[0]['store'] == 'gog' and itad[0]['historical_low'] is True
    assert itad[1]['historical_low'] is False and itad[1]['image_url'] is None
    itad_call = next(kw for url, kw in calls if 'isthereanydeal' in url)
    assert itad_call['params']['key'] == 'k'
    assert itad_call['params']['country'] == 'US'

    articles = store_deals.list_deep_discount_articles(None, limit=10)
    titles = [a['title'] for a in articles]
    # One row per (title, store); CheapShark's copy kept, ITAD lends the flag.
    assert titles.count('Deep Cut Adventure') == 1
    deep = next(a for a in articles if a['title'] == 'Deep Cut Adventure')
    assert deep['href'].startswith('https://www.cheapshark.com/')
    assert deep['summary'].endswith('lowest price yet')
    assert titles[0] == 'Owned Steam Hit'  # 90% from CheapShark sorts first
    assert 'Only On ITAD' in titles


def test_cheapshark_failure_without_itad_keeps_snapshot(monkeypatch):
    _reset_cache()
    monkeypatch.delenv('ITAD_API_KEY', raising=False)
    store_deals._cache['rows'] = [{'title': 'Kept', 'store': 'steam'}]
    store_deals._cache['next_fetch'] = None
    monkeypatch.setattr(store_deals, 'request_with_backoff', lambda *a, **k: None)
    assert store_deals.cached_deep_discounts(force=True) == [{'title': 'Kept', 'store': 'steam'}]


def test_a_failed_or_empty_pull_is_not_repeated_for_every_request(monkeypatch):
    clock = [1000.0]
    calls = []
    answer = [None]

    def fetch():
        calls.append(clock[0])
        return answer[0]

    monkeypatch.setattr(store_deals.time, 'monotonic', lambda: clock[0])
    monkeypatch.setattr(store_deals, '_fetch_all_deals', fetch)

    _reset_cache()
    assert store_deals.cached_deep_discounts() == []
    assert store_deals.cached_deep_discounts() == []
    assert len(calls) == 1
    clock[0] += store_deals.RETRY_AFTER_FAILURE_SEC
    answer[0] = []
    assert store_deals.cached_deep_discounts() == []
    assert len(calls) == 2
    # An honest "no deals" answer lasts as long as any other.
    clock[0] += store_deals.RETRY_AFTER_FAILURE_SEC
    store_deals.cached_deep_discounts()
    assert len(calls) == 2
    # A failure on top of a good snapshot keeps serving it without asking again.
    clock[0] += store_deals.CACHE_TTL_SEC
    answer[0] = [{'title': 'Kept', 'store': 'steam'}]
    assert store_deals.cached_deep_discounts() == answer[0]
    clock[0] += store_deals.CACHE_TTL_SEC
    answer[0] = None
    kept = [{'title': 'Kept', 'store': 'steam'}]
    assert store_deals.cached_deep_discounts() == kept
    assert store_deals.cached_deep_discounts() == kept
    assert len(calls) == 4
    _reset_cache()
