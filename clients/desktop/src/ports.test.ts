import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined) }))
vi.mock('./config-store.js', () => ({ isTauriRuntime: () => true }))
vi.mock('./download.js', () => ({ downloadGameArchive: vi.fn() }))
vi.mock('./install.js', () => ({ extractInstallArchive: vi.fn() }))

import { invoke } from '@tauri-apps/api/core'

import type { OneirodexClient } from './api.js'
import type { AuthStore } from './auth.js'
import { downloadGameArchive } from './download.js'
import { extractInstallArchive } from './install.js'
import {
  PORT_INSTALLS_STORAGE_KEY,
  currentPortOs,
  fetchPortGameUuids,
  installablePort,
  installPort,
  loadPortInstalls,
  parsePortOffers,
  portGeneration,
  portLaunchRecord,
  removePort,
  romHandoffHint,
} from './ports.js'

const ID = '0123abcd-4567-89ab-cdef-0123456789ab'

function memoryStorage(): Storage {
  const data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, String(value)),
  }
}

const details = {
  uuid: ID,
  name: "Majora's Mask",
  native_ports: [
    {
      slug: 'zelda64recomp',
      name: 'Zelda 64: Recompiled',
      project_url: 'https://github.com/Zelda64Recomp/Zelda64Recomp',
      rom_status: 'verified',
      packages: [
        { os: 'linux', filename: 'Z-Linux.zip', size: 10 },
        { os: 'amiga', filename: 'nope.zip', size: 1 },
      ],
    },
    { slug: '../bad', project_url: 'https://x.example/' },
    { slug: 'nolink', project_url: 'http://x.example/' },
  ],
}

describe('native ports in the companion', () => {
  beforeEach(() => {
    vi.mocked(invoke).mockClear()
    vi.mocked(downloadGameArchive).mockReset()
    vi.mocked(extractInstallArchive).mockReset()
  })

  it('reads the system from the webview user agent', () => {
    expect(currentPortOs('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows')
    expect(currentPortOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')).toBe('macos')
    expect(currentPortOs('Mozilla/5.0 (X11; Linux x86_64)')).toBe('linux')
    expect(currentPortOs('Mozilla/5.0')).toBeNull()
  })

  it('keeps only well-formed ports and builds from the details payload', () => {
    const offers = parsePortOffers(details)
    expect(offers).toEqual([
      expect.objectContaining({
        slug: 'zelda64recomp',
        romStatus: 'verified',
        packages: [{ os: 'linux', filename: 'Z-Linux.zip', size: 10 }],
      }),
    ])
    expect(installablePort(offers, 'linux')?.pkg.filename).toBe('Z-Linux.zip')
    expect(installablePort(offers, 'windows')).toBeNull()
    expect(parsePortOffers({})).toEqual([])
  })

  it('turns a slug into a plain install folder suffix', () => {
    expect(portGeneration('zelda64recomp')).toBe('port-zelda64recomp')
    expect(portGeneration('mario.64')).toBe('port-mario-64')
  })

  it('asks the server once which listed games have a port', async () => {
    const request = vi.fn(async () => ({ games: [{ uuid: ID }, { uuid: 'other' }] }))
    const api = { request } as unknown as OneirodexClient
    await expect(fetchPortGameUuids(api, [ID, 'mine'])).resolves.toEqual(new Set([ID]))
    expect(request).toHaveBeenCalledWith('/browse_games?play_mode=port&per_page=100')
    await expect(fetchPortGameUuids(api, [])).resolves.toEqual(new Set())
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('downloads the build as a port, unpacks it beside the game and drops the archive', async () => {
    const storage = memoryStorage()
    vi.mocked(downloadGameArchive).mockResolvedValue({
      archivePath: '/data/downloads/x-port-zelda64recomp.zip',
      extractPath: '/data/installs/x-port-zelda64recomp',
    })
    vi.mocked(extractInstallArchive).mockResolvedValue({
      archivePath: '/data/downloads/x-port-zelda64recomp.zip',
      extractPath: '/data/installs/x-port-zelda64recomp',
      exePath: '/data/installs/x-port-zelda64recomp/Zelda64Recompiled',
    })
    const [offer] = parsePortOffers(details)
    const install = await installPort({} as OneirodexClient, {} as AuthStore, ID, offer, 'linux', {
      storage,
    })
    expect(downloadGameArchive).toHaveBeenCalledWith({}, {}, ID, {
      kind: 'port',
      versionUuid: 'zelda64recomp:linux',
      generation: 'port-zelda64recomp',
      onProgress: undefined,
    })
    expect(extractInstallArchive).toHaveBeenCalledWith(ID, expect.anything(), { persist: false })
    expect(invoke).toHaveBeenCalledWith('remove_path', {
      path: '/data/downloads/x-port-zelda64recomp.zip',
    })
    expect(loadPortInstalls(storage)[ID]).toEqual(install)
    expect(portLaunchRecord(install)).toEqual({
      archivePath: '',
      extractPath: '/data/installs/x-port-zelda64recomp',
      exePath: '/data/installs/x-port-zelda64recomp/Zelda64Recompiled',
    })
  })

  it('refuses a system the server has no build for', async () => {
    const [offer] = parsePortOffers(details)
    await expect(
      installPort({} as OneirodexClient, {} as AuthStore, ID, offer, 'windows', {
        storage: memoryStorage(),
      }),
    ).rejects.toThrow(/no Zelda 64: Recompiled build/)
    expect(downloadGameArchive).not.toHaveBeenCalled()
  })

  it('removes only the port folder and forgets it', async () => {
    const storage = memoryStorage()
    storage.setItem(
      PORT_INSTALLS_STORAGE_KEY,
      JSON.stringify({
        [ID]: { slug: 'zelda64recomp', os: 'linux', extractPath: '/data/installs/p' },
        broken: { slug: 'x', os: 'amiga', extractPath: '/x' },
      }),
    )
    expect(Object.keys(loadPortInstalls(storage))).toEqual([ID])
    await removePort(ID, storage)
    expect(invoke).toHaveBeenCalledWith('remove_path', { path: '/data/installs/p' })
    expect(loadPortInstalls(storage)).toEqual({})
  })

  it('points the ROM hand-off at the installed game, or asks to install it', () => {
    expect(romHandoffHint('/data/installs/abc')).toMatch(/pick it from \/data\/installs\/abc/)
    expect(romHandoffHint(undefined)).toMatch(/Install the game too/)
  })
})
