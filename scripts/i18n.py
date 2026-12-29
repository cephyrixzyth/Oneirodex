"""Keep the translation catalogs in step with the text in the sources.

    python scripts/i18n.py           list every English message in source.json
    python scripts/i18n.py --check   say what is missing, change nothing

Text without a translation is shown in English, so a new message never breaks
a page. Needs Node and `npm ci` for the web app sources.
"""

from __future__ import annotations

import argparse
import ast
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOCALES = ROOT / 'oneirodex' / 'locales'
sys.path.insert(0, str(ROOT))

# Calls whose text reaches a page as the server's own words.
SAYING = {
    'api_error_payload', 'json_error', '_error', 'error', 'ApiFailure', '_flash', 'flash',
    'ValueError', '_json_error', 'fail', '_fail', 'api_error', '_bad_request', '_invalid',
}


# Onei's story and the loading-screen trivia are jokes and prose. They stay in
# English until somebody writes them properly in another language.
PROSE = re.compile(r'loadingTrivia/lines/|/onei/(chapter\w*|story|show/)')


# Stored values that pages show through tServer(): the code compares them, so
# they stay English in the sources and are translated where they are drawn.
SHOWN = {
    'Seated', 'Close reach', 'Kick', 'Snare', 'Hat', 'Clap', 'Unchecked', 'Checking', 'Checked',
    'Unavailable', 'Navigate', 'Account', 'View', 'Sections', 'Admin', 'Running', 'Queued',
    'Completed', 'Failed', 'Canceled', 'Scheduled', 'Stopping', 'All', 'Standard', 'Auth', 'Library',
    'Download', 'Companion', 'Acquire', 'Social', 'Themes', 'Security', 'Other', 'Browser play',
    'Warning!', 'This action will delete the game from disk. This action cannot be undone.',
    'On', 'Off', 'Yes', 'No', 'Scanner unavailable. Check its connection settings.', 'Delete game', 'Cancel', 'Application Uptime', 'System Uptime', 'Current Time', 'Hostname',
    'IP Address', 'Operating System', 'Operating System Version', 'Python Version', 'Because You Played',
}


def _server_messages() -> set[str]:
    from oneirodex.utils.access_features import FEATURES
    from oneirodex.utils.content_topics import TOPICS
    from oneirodex.utils.feature_catalog import FEATURE_ENV_TOGGLES

    found = {*SHOWN, *FEATURES.values(), *TOPICS.values()}
    zones = ROOT / 'oneirodex' / 'utils' / 'discover_zones.py'
    for node in ast.walk(ast.parse(zones.read_text(encoding='utf-8'))):
        if isinstance(node, ast.keyword) and node.arg in ('title', 'lede') and isinstance(node.value, ast.Constant):
            found.add(node.value.value)
    for _form, _key, label, text, _lock in FEATURE_ENV_TOGGLES:
        found |= {label, text}
    # The built-in Discover rows.
    for node in ast.walk(ast.parse((ROOT / 'oneirodex' / 'init_manager.py').read_text(encoding='utf-8'))):
        if isinstance(node, ast.Dict):
            row = {getattr(key, 'value', None): value for key, value in zip(node.keys, node.values)}
            if {'name', 'identifier'} <= row.keys() and isinstance(row['name'], ast.Constant):
                found.add(row['name'].value)

    def add(node):
        if isinstance(node, ast.Constant) and isinstance(node.value, str):
            text = node.value.strip()
            if ' ' in text and re.match(r'[A-Z]', text) and not re.search(r'[<>{}=\\]|%[sd]|\n', text):
                found.add(text)

    for path in sorted((ROOT / 'oneirodex' / 'runtime_native').glob('*.py')):
        for node in ast.walk(ast.parse(path.read_text(encoding='utf-8'))):
            if isinstance(node, ast.Call):
                name = getattr(node.func, 'id', getattr(node.func, 'attr', ''))
                if name in SAYING:
                    for arg in node.args:
                        add(arg)
    # Labels in the settings lists: (value, label) pairs.
    for name in ('forms_native.py', 'utils/member_look.py'):
        for node in ast.walk(ast.parse((ROOT / 'oneirodex' / name).read_text(encoding='utf-8'))):
            if isinstance(node, ast.Tuple) and len(node.elts) == 2:
                label = node.elts[1]
                if isinstance(label, ast.Constant) and isinstance(label.value, str):
                    if re.match(r'[A-Z][a-z]', label.value):
                        found.add(label.value)
    # Theme groups and descriptions, metadata sources, Noctiflux recipes.
    for name in ('preset_themes', 'preset_themes_catalog', 'noctiflux_bridge'):
        source = (ROOT / 'oneirodex' / 'utils' / f'{name}.py').read_text(encoding='utf-8')
        for node in ast.walk(ast.parse(source)):
            if not isinstance(node, ast.Dict):
                continue
            for key, value in zip(node.keys, node.values):
                if getattr(key, 'value', None) in ('description', 'label', 'hint'):
                    add(value)
                    if isinstance(value, ast.Constant) and re.fullmatch(r'[A-Z][a-z]+', str(value.value)):
                        found.add(value.value)
    inventory = ROOT / 'oneirodex' / 'utils' / 'integrations_inventory.py'
    for node in ast.walk(ast.parse(inventory.read_text(encoding='utf-8'))):
        if isinstance(node, ast.keyword) and node.arg == 'notes':
            add(node.value)
    return found


def messages() -> dict[str, str]:
    raw = subprocess.run(
        ['node', str(ROOT / 'frontend' / 'shared' / 'i18n' / 'extract.mjs')],
        check=True, capture_output=True, encoding='utf-8',
    ).stdout
    apps: dict[str, str] = {}
    for text, files in json.loads(raw).items():
        files = [name for name in files if not PROSE.search(name)]
        if not files:
            continue
        kinds = {name.split('/', 1)[0] for name in files}
        apps[text] = 'ma' if 'shared' in kinds or len(kinds) > 1 else 'm' if 'member-app' in kinds else 'a'
    for text in _server_messages():
        apps[text] = 'ma'
    return dict(sorted(apps.items()))


def write(name: str, data: dict) -> None:
    (LOCALES / f'{name}.json').write_text(
        json.dumps(data, ensure_ascii=False, indent=0) + '\n', encoding='utf-8',
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    from oneirodex.utils.locale_core import LANGUAGES

    source = messages()
    if not args.check:
        write('source', source)
    for language, _name, regions in LANGUAGES[1:]:
        path = LOCALES / f'{language}.json'
        done = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
        missing = sum(1 for text in source if text not in done)
        old = sum(1 for text in done if text not in source)
        print(f'{language}: {len(source) - missing} of {len(source)} translated, {old} no longer used')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
