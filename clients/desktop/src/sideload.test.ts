import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('./config-store.js', () => ({ isTauriRuntime: () => true }))

import { invoke } from '@tauri-apps/api/core'

import { createLifecycleRegistry } from './lifecycle.js'
import { forgetSideload, registerSideload } from './sideload.js'
import { kickoffUninstall } from './uninstall.js'

const ID = '0123abcd-4567-89ab-cdef-0123456789ab'

describe('sideloaded games', () => {
  let installs: Record<string, Record<string, unknown>>

  beforeEach(() => {
    installs = {}
    vi.mocked(invoke).mockReset()
    vi.mocked(invoke).mockImplementation(async (command: string, args?: unknown) => {
      const typed = args as Record<string, unknown> | undefined
      switch (command) {
        case 'pick_sideload_folder':
          return { path: '/games/Fixture', exe_path: '/games/Fixture/game.exe' }
        case 'load_installs':
          return { installs: structuredClone(installs) }
        case 'save_installs':
          installs = structuredClone(
            (typed?.installsFile as { installs: typeof installs }).installs ?? {},
          )
          return undefined
        case 'forget_sideload':
          return undefined
        default:
          throw new Error(`unexpected ${command}`)
      }
    })
  })

  it('registers the picked folder and marks the game installed', async () => {
    const registry = createLifecycleRegistry()
    await expect(registerSideload(registry, ID, 'Fixture')).resolves.toBe('installed')
    expect(invoke).toHaveBeenCalledWith('pick_sideload_folder', {
      gameUuid: ID,
      gameName: 'Fixture',
    })
    expect(installs[ID]).toMatchObject({
      extract_path: '/games/Fixture',
      exe_path: '/games/Fixture/game.exe',
      sideloaded: true,
    })
  })

  it('leaves everything alone when the dialog is cancelled', async () => {
    vi.mocked(invoke).mockImplementationOnce(async () => null)
    const registry = createLifecycleRegistry()
    await expect(registerSideload(registry, ID, 'Fixture')).resolves.toBeNull()
    expect(registry.get(ID)).toBe('not_downloaded')
    expect(installs).toEqual({})
  })

  it('uninstall only forgets the folder and never removes files', async () => {
    const registry = createLifecycleRegistry()
    await registerSideload(registry, ID, 'Fixture')
    await expect(kickoffUninstall(registry, ID)).resolves.toBe('not_downloaded')
    expect(invoke).toHaveBeenCalledWith('forget_sideload', { gameUuid: ID })
    expect(invoke).not.toHaveBeenCalledWith('remove_path', expect.anything())
    expect(installs[ID]).toBeUndefined()
  })

  it('forgetting works from update_available too', async () => {
    const registry = createLifecycleRegistry({
      initial: [{ gameUuid: ID, state: 'update_available' }],
    })
    await expect(forgetSideload(registry, ID)).resolves.toBe('not_downloaded')
  })
})
