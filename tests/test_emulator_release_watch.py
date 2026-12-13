import asyncio

import httpx2 as httpx

from oneirodex.utils import emulator_release_watch as module


def test_release_watch_separates_channels_and_keeps_last_success(monkeypatch):
    clock = [0]
    requests = []
    responses = [
        (200, {'tag_name': 'v1'}, {}),
        (200, [{'tag_name': 'draft', 'draft': True, 'prerelease': True},
               {'tag_name': 'v2-rc', 'prerelease': True}], {}),
        (403, {}, {'X-RateLimit-Remaining': '0'}),
    ]
    real_client = httpx.AsyncClient

    def send(request):
        requests.append(str(request.url))
        status, body, headers = responses.pop(0)
        return httpx.Response(status, json=body, headers=headers)

    monkeypatch.setattr(module, 'PROJECTS', {'retroarch': 'libretro/RetroArch'})
    monkeypatch.setattr(module, 'time', type('Clock', (), {'monotonic': staticmethod(lambda: clock[0])}))
    monkeypatch.setattr(module.httpx, 'AsyncClient',
                        lambda **kwargs: real_client(transport=httpx.MockTransport(send), **kwargs))

    async def run():
        watch = module.EmulatorReleaseWatch()
        first = (await watch.read('stable'))['projects'][0]
        assert first['tag'] == 'v1'
        assert (await watch.read('stable'))['projects'][0] == first
        assert (await watch.read('prerelease'))['projects'][0]['tag'] == 'v2-rc'
        clock[0] += module.SUCCESS_TTL
        stale = (await watch.read('stable'))['projects'][0]
        assert stale['status'] == 'rate_limited'
        assert stale['tag'] == 'v1'
        assert stale['observed_at'] == first['observed_at']
        assert (await watch.read('stable'))['projects'][0] == stale

    asyncio.run(run())
    assert len(requests) == 3
    assert requests[0].endswith('/releases/latest')
    assert requests[1].endswith('/releases?per_page=10')
