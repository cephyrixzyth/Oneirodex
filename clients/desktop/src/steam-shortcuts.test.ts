import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

import { invoke } from '@tauri-apps/api/core'

import { fetchServerImage, steamSyncSummary, syncSteamShortcuts } from './steam-shortcuts.js'

const ID = '0123abcd-4567-89ab-cdef-0123456789ab'

describe('Steam shortcuts', () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset()
  })

  it('syncs installed games and copies their art to every account', async () => {
    vi.mocked(invoke).mockImplementation(async (command: string) => {
      if (command === 'steam_sync_shortcuts')
        return [
          {
            user: '1',
            added: 1,
            updated: 0,
            removed: 0,
            kept_other: 2,
            app_ids: { [ID]: 3000000001 },
          },
          {
            user: '2',
            added: 0,
            updated: 1,
            removed: 1,
            kept_other: 0,
            app_ids: { [ID]: 3000000001 },
          },
        ]
      if (command === 'steam_write_artwork') return undefined
      throw new Error(`unexpected ${command}`)
    })
    const result = await syncSteamShortcuts([{ uuid: ID, name: 'Moonfall' }], {
      prune: true,
      loadArtwork: async () => ({ portrait: new Uint8Array([1, 2]), hero: null }),
    })
    expect(invoke).toHaveBeenCalledWith('steam_sync_shortcuts', {
      games: [{ game_uuid: ID, name: 'Moonfall' }],
      prune: true,
      users: null,
    })
    expect(invoke).toHaveBeenCalledWith('steam_write_artwork', {
      user: '2',
      appId: 3000000001,
      kind: 'portrait',
      bytes: [1, 2],
    })
    expect(result.artworkSaved).toBe(2)
    expect(steamSyncSummary(result)).toBe(
      'Steam shortcuts: 1 added, 1 refreshed, 1 removed for 2 Steam accounts. 2 artwork files saved. Restart Steam to see the changes.',
    )
  })

  it('counts artwork that Steam refused without failing the sync', async () => {
    vi.mocked(invoke).mockImplementation(async (command: string) => {
      if (command === 'steam_sync_shortcuts')
        return [
          { user: '1', added: 1, updated: 0, removed: 0, kept_other: 0, app_ids: { [ID]: 5 } },
        ]
      throw new Error('Artwork must be PNG or JPEG.')
    })
    const result = await syncSteamShortcuts([{ uuid: ID, name: 'Moonfall' }], {
      prune: false,
      loadArtwork: async () => ({ portrait: new Uint8Array([1]), hero: new Uint8Array([2]) }),
    })
    expect(result.artworkFailed).toBe(2)
    expect(steamSyncSummary(result)).toContain('2 could not be saved')
  })

  it('only sends the token to the server itself', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
          headers: { 'content-type': 'image/jpeg' },
        }),
    ) as unknown as typeof fetch
    expect(
      await fetchServerImage('https://od.example', 't', 'https://images.example/x.jpg', fetchImpl),
    ).toBeNull()
    expect(fetchImpl).not.toHaveBeenCalled()
    const bytes = await fetchServerImage(
      'https://od.example',
      't',
      '/static/library/images/c.jpg',
      fetchImpl,
    )
    expect(bytes).toEqual(new Uint8Array([0xff, 0xd8, 0xff]))
    expect(fetchImpl).toHaveBeenCalledWith('https://od.example/static/library/images/c.jpg', {
      headers: { Authorization: 'Bearer t' },
      redirect: 'error',
    })
  })

  it('skips art that is not a PNG or JPEG response', async () => {
    const fetchImpl = vi.fn(
      async () => new Response('<html>', { headers: { 'content-type': 'text/html' } }),
    ) as unknown as typeof fetch
    expect(await fetchServerImage('https://od.example', null, '/x', fetchImpl)).toBeNull()
  })
})
