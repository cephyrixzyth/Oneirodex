import { afterEach, describe, expect, it, vi } from 'vitest'
import { isChunkLoadError, recoverFromStaleBuild } from './staleBuild'

describe('stale build recovery', () => {
  afterEach(() => window.sessionStorage.clear())

  it.each([
    'Failed to fetch dynamically imported module: https://x/static/dist/member-app/chunks/WishlistPage-abc12345.js',
    'error loading dynamically imported module',
    'Importing a module script failed.',
    'Unable to preload CSS for /static/dist/member-app/chunks/HelpPage-abc12345.css',
  ])('recognises a missing chunk: %s', (message) => {
    expect(isChunkLoadError(new TypeError(message))).toBe(true)
  })

  it('leaves ordinary render errors alone', () => {
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false)
    expect(isChunkLoadError(null)).toBe(false)
  })

  it('reloads once, then lets the error show instead of looping', async () => {
    const reload = vi.fn()
    expect(recoverFromStaleBuild(reload, 1_000_000)).toBe(true)
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce())
    expect(recoverFromStaleBuild(reload, 1_030_000)).toBe(false)
    expect(recoverFromStaleBuild(reload, 1_070_001)).toBe(true)
  })
})
