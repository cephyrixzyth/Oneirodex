"""Themes made in the editor: built from a recipe, kept apart, rebuilt on update."""
import json
import os
import re

import pytest

from oneirodex.utils import custom_themes as made
from oneirodex.utils.preset_themes import install_preset_themes, is_light_preset, source_fingerprint

SOURCE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                      'oneirodex', 'setup', 'default_theme')
RECIPE = {
    'name': 'Night Bus', 'base': 'signal', 'background': '#0a0e1a', 'surface': '#141b2e',
    'text': '#eef2ff', 'muted': '#aab6d6', 'accent': '#FFB238',
}


def read(*parts):
    with open(os.path.join(*parts), encoding='utf-8') as fh:
        return fh.read()


def token(css, name):
    return re.search(rf'--{name}:\s*([^;]+);', css).group(1)


def test_a_recipe_becomes_an_installed_theme(tmp_path):
    themes = str(tmp_path)
    folder = made.save_custom_theme(themes, SOURCE, RECIPE)
    assert folder == 'night_bus'
    assert os.listdir(themes) == ['night_bus']
    css = read(themes, folder, 'css', 'od-tokens.css')
    assert token(css, 'od-bg') == '#0a0e1a'
    assert token(css, 'od-accent') == '#ffb238'
    assert token(css, 'od-text-muted') == '#aab6d6'
    # The room it sits in answers to the new theme's name.
    era = read(themes, folder, 'css', 'od-era.css')
    assert "html[data-theme='night_bus']" in era
    assert "html[data-theme='signal']" not in era
    data = json.loads(read(themes, folder, 'theme.json'))
    assert data['name'] == 'Night Bus' and 'oneirodex_preset' not in data
    assert made.list_recipes(themes)[folder] == {**RECIPE, 'accent': '#ffb238'}


def test_editing_keeps_the_folder_and_a_new_theme_never_replaces_one(tmp_path):
    themes = str(tmp_path)
    folder = made.save_custom_theme(themes, SOURCE, RECIPE)
    changed = {**RECIPE, 'name': 'Last Bus', 'accent': '#ff7788'}
    assert made.save_custom_theme(themes, SOURCE, changed, replace=folder) == folder
    assert made.list_recipes(themes) == {folder: changed}
    with pytest.raises(ValueError, match='already a theme'):
        made.save_custom_theme(themes, SOURCE, RECIPE)
    for name in ('Default', 'signal', 'Aurora'):
        with pytest.raises(ValueError, match='already a theme'):
            made.save_custom_theme(themes, SOURCE, {**RECIPE, 'name': name})
    os.makedirs(tmp_path / 'uploaded')
    for folder in ('uploaded', '../uploaded', 'signal'):
        with pytest.raises(ValueError, match='no longer be edited'):
            made.save_custom_theme(themes, SOURCE, RECIPE, replace=folder)


@pytest.mark.parametrize('change', [
    {'name': ''}, {'name': '../x'}, {'name': 'x' * 41}, {'name': 7}, {'base': 'nowhere'}, {'base': None},
    {'accent': 'red'}, {'accent': '#fff'}, {'text': "#000000;}"}, {'surface': None},
    {'background': '#ffffff'}, {'base': 'daybreak'},
])
def test_bad_recipes_are_refused(tmp_path, change):
    with pytest.raises(ValueError):
        made.save_custom_theme(str(tmp_path), SOURCE, {**RECIPE, **change})
    assert os.listdir(tmp_path) == []


def test_every_room_can_be_saved_as_it_is(tmp_path):
    for room in made.rooms():
        recipe = made.clean_recipe({'name': 'Mine', 'base': room['slug'], **room['colours']})
        assert is_light_preset(made.recipe_preset(recipe)) == room['light']


def test_light_panels_take_their_own_paper_colour(tmp_path):
    folder = made.save_custom_theme(str(tmp_path), SOURCE, {
        'name': 'Milk', 'base': 'daybreak', 'background': '#f7e9ea', 'surface': '#fff7f7',
        'text': '#3a1c22', 'muted': '#6d4850', 'accent': '#a32a49',
    })
    base = read(tmp_path, folder, 'css', 'base.css')
    assert 'rgba(255, 247, 247,' in base and 'rgba(251, 249, 243,' not in base
    assert 'color-scheme: light;' in read(tmp_path, folder, 'css', 'od-tokens.css')


def test_an_update_rebuilds_made_themes(tmp_path):
    themes = str(tmp_path)
    folder = made.save_custom_theme(themes, SOURCE, RECIPE)
    path = os.path.join(themes, folder, 'theme.json')
    data = json.loads(read(path))
    data['release_date'] = '2026-01-02'
    data[made.RECIPE_KEY]['source'] = 'older'
    with open(path, 'w', encoding='utf-8') as fh:
        json.dump(data, fh)
    os.remove(os.path.join(themes, folder, 'css', 'od-shell.css'))
    fingerprint = source_fingerprint(SOURCE)
    assert made.refresh_custom_themes(themes, SOURCE, fingerprint) == 1
    assert made.refresh_custom_themes(themes, SOURCE, fingerprint) == 0
    assert os.path.isfile(os.path.join(themes, folder, 'css', 'od-shell.css'))
    assert json.loads(read(path))['release_date'] == '2026-01-02'
    install_preset_themes(themes, SOURCE)
    assert folder in made.list_recipes(themes)
