import { useEffect, useRef } from 'react'

/** Runs each tick; receives an `AbortSignal` cancelled on the next tick / unmount. */
export type VisibilityPollCallback = (ctx: { signal: AbortSignal }) => unknown

/** A tick still running after this long is aborted so polling can resume. */
const STUCK_TICK_MS = 30_000

/**
 * Poll while the tab is visible. Skip overlapping in-flight work, abort on
 * unmount, and abort a tick that hangs so one stuck request cannot stop
 * polling for good.
 */
export function useVisibilityPoll(callback: VisibilityPollCallback, intervalMs: number) {
  const cbRef = useRef(callback)
  cbRef.current = callback

  useEffect(() => {
    let cancelled = false
    let inFlight: AbortController | null = null
    let startedAt = 0
    const stuckAfter = Math.max(STUCK_TICK_MS, intervalMs * 3)

    const tick = () => {
      if (cancelled || document.hidden) return
      if (inFlight) {
        if (Date.now() - startedAt < stuckAfter) return
        inFlight.abort()
      }
      const controller = new AbortController()
      inFlight = controller
      startedAt = Date.now()
      Promise.resolve(cbRef.current({ signal: controller.signal }))
        .catch(() => {})
        .finally(() => {
          if (inFlight === controller) inFlight = null
        })
    }

    tick()
    const timer = window.setInterval(tick, intervalMs)
    const onVis = () => {
      if (!document.hidden) tick()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVis)
      inFlight?.abort()
    }
  }, [intervalMs])
}
