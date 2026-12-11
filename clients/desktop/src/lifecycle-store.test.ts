import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createPersistedLifecycleRegistry,
  pullLifecycleRegistryFromServer,
  syncLifecycleRegistryToServer,
} from './lifecycle-store.js'
import { createLifecycleRegistry } from './lifecycle.js'

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}))

describe('lifecycle persistence helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('persists registry changes through onChange hook', async () => {
    const persisted: Array<{ gameUuid: string; state: string }> = []
    const registry = createPersistedLifecycleRegistry({
      persist: async (records) => {
        persisted.push(...records)
      },
    })

    registry.apply('game-1', 'download')
    registry.apply('game-1', 'install')

    await vi.waitFor(() => {
      expect(persisted.at(-1)).toEqual({ gameUuid: 'game-1', state: 'installed' })
    })
  })

  it('reports rejected durable writes instead of dropping the persistence failure', async () => {
    const onPersistenceError = vi.fn()
    const registry = createPersistedLifecycleRegistry({
      persist: async () => {
        throw new Error('disk full')
      },
      onPersistenceError,
    })

    registry.apply('game-1', 'download')

    await vi.waitFor(() => {
      expect(onPersistenceError).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'disk full' }),
      )
    })
  })

  it('hydrates initial records into registry', () => {
    const registry = createLifecycleRegistry({
      initial: [{ gameUuid: 'game-9', state: 'update_available' }],
    })

    expect(registry.get('game-9')).toBe('update_available')
  })

  it('refuses redirects when syncing bearer-authenticated lifecycle state', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 200 })) as unknown as typeof fetch
    await syncLifecycleRegistryToServer(
      { getBaseUrl: () => 'https://server.example', getToken: () => 'gt_secret' } as never,
      [],
      fetchImpl,
    )

    expect(fetchImpl).toHaveBeenCalledWith(
      'https://server.example/api/client/lifecycle',
      expect.objectContaining({ redirect: 'error' }),
    )
  })

  it('files synced states under this device and pulls only its own', async () => {
    const auth = {
      getBaseUrl: () => 'https://server.example',
      getToken: () => 'gt_secret',
    } as never
    const posted = vi.fn(async () => ({ ok: true, status: 200 })) as unknown as typeof fetch
    await syncLifecycleRegistryToServer(
      auth,
      [{ gameUuid: 'game-1', state: 'installed' }],
      posted,
      'den-pc',
    )
    const [, init] = vi.mocked(posted).mock.calls[0]!
    expect(JSON.parse(String(init?.body))).toEqual({
      records: [{ game_uuid: 'game-1', state: 'installed' }],
      device_id: 'den-pc',
    })

    const pulled = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ records: [{ game_uuid: 'game-2', state: 'downloaded' }] }),
    })) as unknown as typeof fetch
    const registry = createLifecycleRegistry()
    await pullLifecycleRegistryFromServer(auth, registry, pulled, 'den pc')
    expect(vi.mocked(pulled).mock.calls[0]![0]).toBe(
      'https://server.example/api/client/lifecycle?device_id=den%20pc',
    )
    expect(registry.get('game-2')).toBe('downloaded')
  })
})
