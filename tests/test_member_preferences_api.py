"""React preferences use the existing preference choices and account session."""
from uuid import uuid4
import re

from oneirodex.models import User


def csrf_header(client):
    page = client.get('/library').get_data(as_text=True)
    token = re.search(r'<meta name="csrf-token" content="([^"]+)"', page)
    assert token is not None
    return {'X-CSRFToken': token.group(1)}


def test_preferences_get_exposes_choices_and_current_values(client, db_session):
    user = User(
        name=f'prefs_{uuid4().hex[:8]}', email=f'{uuid4().hex[:8]}@example.com',
        password_hash='x', role='user', user_id=str(uuid4()),
    )
    db_session.add(user)
    db_session.commit()
    with client.session_transaction() as session:
        session['_user_id'] = user.get_id()
        session['_fresh'] = True

    response = client.get('/api/account/preferences')

    assert response.status_code == 200
    body = response.get_json()
    assert body['preferences']['theme'] == 'default'
    assert body['preferences']['tile_size'] == '50'
    assert body['choices']['themes']
    assert body['choices']['icon_packs']
    assert body['is_admin'] is False


def test_preferences_put_validates_and_persists(client, db_session):
    user = User(
        name=f'prefs_{uuid4().hex[:8]}', email=f'{uuid4().hex[:8]}@example.com',
        password_hash='x', role='user', user_id=str(uuid4()),
    )
    db_session.add(user)
    db_session.commit()
    with client.session_transaction() as session:
        session['_user_id'] = user.get_id()
        session['_fresh'] = True
    headers = csrf_header(client)

    response = client.put('/api/account/preferences', json={
        'items_per_page': 100,
        'default_sort': 'rating',
        'default_sort_order': 'desc',
        'theme': 'default',
        'icon_pack': 'outline',
        'font': 'system-ui',
        'tile_size': '72',
        'show_tile_titles': False,
        'browser_player_engine': '',
        'preferred_game_locale': 'ja-JP',
    }, headers=headers)

    assert response.status_code == 200
    assert response.get_json()['ok'] is True
    db_session.refresh(user)
    assert user.preferences.items_per_page == 100
    assert user.preferences.tile_size == '72'
    assert user.preferences.show_tile_titles is False
    assert user.preferences.preferred_game_locale == 'ja-JP'


def test_preferences_put_rejects_invalid_select_choice(client, db_session):
    user = User(
        name=f'prefs_{uuid4().hex[:8]}', email=f'{uuid4().hex[:8]}@example.com',
        password_hash='x', role='user', user_id=str(uuid4()),
    )
    db_session.add(user)
    db_session.commit()
    with client.session_transaction() as session:
        session['_user_id'] = user.get_id()
        session['_fresh'] = True
    headers = csrf_header(client)

    response = client.put('/api/account/preferences', json={'default_sort': 'arbitrary-column'}, headers=headers)

    assert response.status_code == 400
    assert response.get_json()['error_code'] == 'bad_request'

    malformed = client.put('/api/account/preferences', json={'unrecognized': 'value'}, headers=headers)
    assert malformed.status_code == 422
    assert malformed.get_json()['error_code'] == 'unprocessable'


def _signed_in(client, db_session):
    user = User(
        name=f'prefs_{uuid4().hex[:8]}', email=f'{uuid4().hex[:8]}@example.com',
        password_hash='x', role='user', user_id=str(uuid4()),
    )
    db_session.add(user)
    db_session.commit()
    with client.session_transaction() as session:
        session['_user_id'] = user.get_id()
        session['_fresh'] = True
    return user


def test_look_starts_as_the_theme_draws_it(client, db_session):
    _signed_in(client, db_session)

    body = client.get('/api/account/preferences').get_json()

    assert {name: body['preferences'][name] for name in (
        'accent', 'text_size', 'spacing', 'motion', 'menu_size', 'panel_titles',
    )} == {
        'accent': '', 'text_size': 'standard', 'spacing': 'standard',
        'motion': 'device', 'menu_size': 'standard', 'panel_titles': 'shown',
    }
    assert [row['value'] for row in body['choices']['look']['spacing']] == [
        'standard', 'compact', 'roomy',
    ]
    default = next(
        item for group in body['choices']['themes'] for item in group['items']
        if item['slug'] == 'default'
    )
    assert default['accent'] == '#2fd67b'
    assert default['grounds'] == ['#0b0d10', '#141820', '#1c2230']


def test_look_is_saved_and_drawn_on_the_next_page(client, db_session):
    user = _signed_in(client, db_session)
    headers = csrf_header(client)

    saved = client.put('/api/account/preferences', headers=headers, json={
        'accent': '#FFCC00', 'text_size': 'large', 'motion': 'reduced', 'spacing': 'standard',
    })

    assert saved.status_code == 200, saved.get_json()
    db_session.refresh(user)
    assert user.preferences.look == {'accent': '#ffcc00', 'text_size': 'large', 'motion': 'reduced'}
    page = client.get('/library').get_data(as_text=True)
    tag = re.search(r'<html[^>]*>', page).group(0)
    assert 'data-text-size="large"' in tag
    assert 'data-motion="reduced"' in tag
    assert '--od-accent:#ffcc00' in tag
    assert '--od-accent-contrast:#0b0d10' in tag
    assert 'data-spacing' not in tag

    # Saving something else leaves the look alone; going back to the defaults clears it.
    client.put('/api/account/preferences', headers=headers, json={'items_per_page': 100})
    db_session.refresh(user)
    assert user.preferences.look['text_size'] == 'large'
    client.put('/api/account/preferences', headers=headers, json={
        'accent': '', 'text_size': 'standard', 'motion': 'device',
    })
    db_session.refresh(user)
    assert user.preferences.look is None


def test_look_refuses_values_that_are_not_choices(client, db_session):
    user = _signed_in(client, db_session)
    headers = csrf_header(client)

    for bad in (
        {'accent': 'red'}, {'accent': '#ffcc00;background:url(//x)'},
        {'accent': '#ffcc00\n'}, {'text_size': 'enormous'}, {'panel_titles': '" onload="x'},
    ):
        response = client.put('/api/account/preferences', headers=headers, json=bad)
        assert response.status_code in (400, 422), bad
    db_session.refresh(user)
    assert user.preferences is None or user.preferences.look is None
