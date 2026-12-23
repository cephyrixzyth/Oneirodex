import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { useVisibilityPoll } from './useVisibilityPoll'

describe('useVisibilityPoll', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => false,
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test('skips interval ticks while the tab is hidden', async () => {
    const cb = vi.fn(() => Promise.resolve())
    renderHook(() => useVisibilityPoll(cb, 4000))
    expect(cb).toHaveBeenCalledTimes(1)

    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => true,
    })
    await act(async () => {
      vi.advanceTimersByTime(12000)
    })
    expect(cb).toHaveBeenCalledTimes(1)
  })

  test('does not start a second poll while one is in flight', async () => {
    let resolveFirst: any
    const cb = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve
        }),
    )
    renderHook(() => useVisibilityPoll(cb, 4000))
    expect(cb).toHaveBeenCalledTimes(1)

    await act(async () => {
      vi.advanceTimersByTime(8000)
    })
    expect(cb).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolveFirst()
    })
  })

  test('aborts a hung poll and starts a new one', async () => {
    const signals: AbortSignal[] = []
    const cb = vi.fn(({ signal }: { signal: AbortSignal }) => {
      signals.push(signal)
      return new Promise(() => {})
    })
    renderHook(() => useVisibilityPoll(cb, 4000))
    expect(cb).toHaveBeenCalledTimes(1)

    await act(async () => {
      vi.advanceTimersByTime(32000)
    })
    expect(signals[0].aborted).toBe(true)
    expect(cb).toHaveBeenCalledTimes(2)
    expect(signals[1].aborted).toBe(false)
  })
})
