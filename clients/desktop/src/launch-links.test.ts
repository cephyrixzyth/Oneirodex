// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }))
vi.mock('./config-store.js', () => ({ isTauriRuntime: () => true }))

import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

import { confirmLinkLaunch, launchLinkFor, startLaunchLinks } from './launch-links.js'

const ID = '0123abcd-4567-89ab-cdef-0123456789ab'

describe('launch links', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    vi.mocked(invoke).mockReset()
    vi.mocked(listen).mockReset()
  })

  it('writes the link the native side accepts', () => {
    expect(launchLinkFor(ID.toUpperCase())).toBe(`oneirodex://launch/${ID}`)
  })

  it('delivers the cold-start link and later ones, ignoring malformed IDs', async () => {
    let handler: (() => void) | undefined
    vi.mocked(listen).mockImplementation(async (_event, callback) => {
      handler = callback as () => void
      return () => undefined
    })
    vi.mocked(invoke)
      .mockResolvedValueOnce(ID)
      .mockResolvedValueOnce('../../not-a-game')
      .mockResolvedValueOnce(null)
    const onLink = vi.fn()
    await startLaunchLinks(onLink)
    expect(onLink).toHaveBeenCalledWith(ID)
    handler?.()
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(2))
    expect(onLink).toHaveBeenCalledTimes(1)
    expect(invoke).toHaveBeenCalledWith('take_pending_deep_link')
  })

  it('asks first, with Cancel focused, and launches only on Launch', async () => {
    const cancelled = confirmLinkLaunch('Fixture Game')
    expect(document.querySelector('h3')?.textContent).toBe('Launch Fixture Game?')
    expect(document.activeElement?.textContent).toBe('Cancel')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await expect(cancelled).resolves.toBe(false)

    const accepted = confirmLinkLaunch('<b>Name</b>')
    expect(document.querySelector('h3')?.innerHTML).toContain('&lt;b&gt;')
    ;(document.querySelector('.od-version-confirm') as HTMLButtonElement).click()
    await expect(accepted).resolves.toBe(true)
  })
})
