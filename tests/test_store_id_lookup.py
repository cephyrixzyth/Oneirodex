"""Manual identify looks a game up by its Steam app ID or GOG product ID."""
from unittest.mock import MagicMock, patch

import pytest

from oneirodex.runtime_native.metadata_search import MetadataSearchData
from oneirodex.utils import store_id_lookup as lookup


@pytest.mark.parametrize('term, app_id', [
    ('220', 220),
    ('steam:220', 220),
    ('Steam: 220', 220),
    ('https://store.steampowered.com/app/220/HalfLife_2/', 220),
    ('store.steampowered.com/app/220', 220),
    ('Half-Life 2', None),
    ('220 Half-Life', None),
    ('', None),
    (None, None),
])
def test_steam_app_id_from_term(term, app_id):
    assert lookup.steam_app_id_from_term(term) == app_id


@pytest.mark.parametrize('term, product_id', [
    ('1207658924', 1207658924),
    ('gog:1207658924', 1207658924),
    ('1942', None),  # too short for a GOG product ID; a title search
    ('The Witcher', None),
])
def test_gog_product_id_from_term(term, product_id):
    assert lookup.gog_product_id_from_term(term) == product_id


def test_gog_link_searches_by_its_slug():
    assert lookup.gog_search_term('https://www.gog.com/en/game/the_witcher_3_wild_hunt') == 'the witcher 3 wild hunt'
    assert lookup.gog_search_term('The Witcher') == 'The Witcher'


STEAM_DETAILS = {
    'steam_app_id': 220, 'name': 'Half-Life 2', 'steam_type': 'game',
    'header_image': 'https://cdn.example/220.jpg', 'short_description': 'Gordon returns.',
    'developers': ['Valve'], 'publishers': ['Valve'], 'genres': ['Action'],
    'release_date': '16 Nov, 2004',
}


def _search(source, term):
    return MetadataSearchData().search(source, term, limit=5, include_software=True, config={})


def test_steam_link_returns_the_app_without_a_name_search():
    with patch('oneirodex.utils.steam_lookup.fetch_steam_app_details', return_value=STEAM_DETAILS), \
            patch('oneirodex.utils.secondary_scrapers.search_steam_games') as name_search:
        payload = _search('steam', 'https://store.steampowered.com/app/220/')
    name_search.assert_not_called()
    [hit] = payload['results']
    assert hit['steam_app_id'] == 220
    assert hit['name'] == 'Half-Life 2'
    assert hit['developer'] == 'Valve'
    assert hit['match_mode'] == 'app_id'


def test_steam_digits_put_the_app_first_and_keep_title_hits():
    title_hits = [
        {'source': 'steam', 'steam_app_id': 220, 'name': 'Half-Life 2'},
        {'source': 'steam', 'steam_app_id': 9220, 'name': '220 Volts'},
    ]
    with patch('oneirodex.utils.steam_lookup.fetch_steam_app_details', return_value=STEAM_DETAILS), \
            patch('oneirodex.utils.secondary_scrapers.search_steam_games', return_value=title_hits):
        payload = _search('steam', '220')
    assert [hit['steam_app_id'] for hit in payload['results']] == [220, 9220]


def test_unknown_steam_app_falls_back_to_the_title_search():
    with patch('oneirodex.utils.steam_lookup.fetch_steam_app_details', return_value=None), \
            patch('oneirodex.utils.secondary_scrapers.search_steam_games',
                  return_value=[{'source': 'steam', 'steam_app_id': 1, 'name': '1942'}]):
        payload = _search('steam', '1942')
    assert [hit['name'] for hit in payload['results']] == ['1942']


def test_gog_product_id_is_looked_up_directly():
    response = MagicMock(status_code=200)
    response.json.return_value = {
        'id': 1207658924, 'title': 'The Witcher: Enhanced Edition', 'slug': 'the_witcher',
        'links': {'product_card': 'https://www.gog.com/game/the_witcher'},
        'images': {'logo2x': '//images.gog.com/logo.jpg'},
        'description': {'lead': '<p>Geralt wakes.</p>'},
        'release_date': '2008-10-30T00:00:00+0200',
    }
    with patch('oneirodex.utils.store_id_lookup.request_with_backoff', return_value=response) as get, \
            patch('oneirodex.utils.secondary_scrapers.search_gog_games', return_value=[]):
        payload = _search('gog', 'gog:1207658924')
    assert get.call_args.args[0] == 'https://api.gog.com/products/1207658924'
    [hit] = payload['results']
    assert hit['gog_id'] == 1207658924
    assert hit['name'] == 'The Witcher: Enhanced Edition'
    assert hit['cover_url'] == 'https://images.gog.com/logo.jpg'
    assert hit['summary'] == 'Geralt wakes.'
    assert hit['release_date'] == '2008-10-30'


def test_missing_gog_product_returns_title_hits_only():
    with patch('oneirodex.utils.store_id_lookup.request_with_backoff', return_value=None), \
            patch('oneirodex.utils.secondary_scrapers.search_gog_games', return_value=[]):
        payload = _search('gog', '1207658924')
    assert payload['results'] == []
