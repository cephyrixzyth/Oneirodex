import asyncio
from types import SimpleNamespace

import pytest

from oneirodex.utils.store_ownership_xbox import _title_history_async


def test_python_xbox_reads_existing_tokens_and_preserves_the_ownership_shape(monkeypatch):
    manager = pytest.importorskip('pythonxbox.authentication.manager')
    titlehub = pytest.importorskip('pythonxbox.api.provider.titlehub')
    oauth = {
        'token_type': 'bearer', 'expires_in': 3600, 'scope': 'XboxLive.signin',
        'access_token': 'fixture-access', 'refresh_token': 'fixture-refresh', 'user_id': 'fixture',
    }

    async def refresh(self):
        assert self.oauth.refresh_token == 'fixture-refresh'
        self.xsts_token = SimpleNamespace(xuid='12345')

    async def history(self, xuid, *, max_items):
        assert (xuid, max_items) == ('12345', 1000)
        return SimpleNamespace(titles=[SimpleNamespace(title_id='101', name='Fixture Game')])

    monkeypatch.setattr(manager.AuthenticationManager, 'refresh_tokens', refresh)
    monkeypatch.setattr(titlehub.TitlehubProvider, 'get_title_history', history)
    monkeypatch.delenv('XBOX_CLIENT_ID', raising=False)
    monkeypatch.delenv('XBOX_CLIENT_SECRET', raising=False)

    rows, refreshed = asyncio.run(_title_history_async({'oauth': oauth, 'client_id': 'fixture-app'}))

    assert rows == [('101', 'Fixture Game')]
    assert refreshed['xuid'] == '12345'
    assert refreshed['oauth']['refresh_token'] == 'fixture-refresh'
    assert refreshed['client_id'] == 'fixture-app'
