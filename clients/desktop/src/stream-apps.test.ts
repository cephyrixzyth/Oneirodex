// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

import { invoke } from '@tauri-apps/api/core'
import { bindStreamAppsPanel, hostSummary, streamSyncSummary, syncStreamApps } from './stream-apps'

const UUID = '0f8fad5b-d9cb-469f-a165-70867728950e'

beforeEach(() => vi.mocked(invoke).mockReset())

describe('stream apps', () => {
  it('sends game ids and names to the native side', async () => {
    vi.mocked(invoke).mockResolvedValue([])
    await syncStreamApps([{ uuid: UUID, name: 'Hades' }], false)
    expect(invoke).toHaveBeenCalledWith('stream_sync_apps', {
      games: [{ game_uuid: UUID, name: 'Hades' }],
      prune: false,
    })
  })

  it('summarises hosts and reports', () => {
    expect(hostSummary([])).toMatch(/not found/)
    expect(hostSummary([{ kind: 'apollo', path: 'x', apps: 5, oneirodex_apps: 1 }])).toBe(
      'Apollo: 1 Oneirodex app of 5',
    )
    expect(
      streamSyncSummary([{ path: 'x', added: 2, updated: 1, removed: 1, kept_other: 3 }]),
    ).toBe(
      'Moonlight apps: 2 added, 1 refreshed, 1 removed on 1 host. Restart Apollo or Sunshine to see them.',
    )
  })

  it('panel publishes installed games', async () => {
    vi.mocked(invoke).mockImplementation(async (cmd: string) =>
      cmd === 'stream_hosts'
        ? [{ kind: 'sunshine', path: 'x', apps: 2, oneirodex_apps: 0 }]
        : [{ path: 'x', added: 1, updated: 0, removed: 0, kept_other: 2 }],
    )
    const root = document.createElement('div')
    root.innerHTML = `<p id="stream-hosts"></p><input id="stream-sync-prune" type="checkbox" checked />
      <button id="stream-sync-btn"></button><p id="stream-sync-status"></p>`
    bindStreamAppsPanel(root, { installedGames: () => [{ uuid: UUID, name: 'Hades' }] })
    await vi.waitFor(() =>
      expect(root.querySelector('#stream-hosts')!.textContent).toBe(
        'Sunshine: 0 Oneirodex apps of 2',
      ),
    )
    root.querySelector<HTMLButtonElement>('#stream-sync-btn')!.click()
    await vi.waitFor(() =>
      expect(root.querySelector('#stream-sync-status')!.textContent).toMatch(/1 added/),
    )
    expect(invoke).toHaveBeenCalledWith('stream_sync_apps', {
      games: [{ game_uuid: UUID, name: 'Hades' }],
      prune: true,
    })
  })
})
