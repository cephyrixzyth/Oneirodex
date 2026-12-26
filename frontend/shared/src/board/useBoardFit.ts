import { useEffect, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import {
  boardCellMetrics,
  commitResize,
  rowsForContentHeight,
  type WidgetItem,
  type WidgetMinsFn,
} from './panelLayout.js'
import { alignRowNeeds } from './panelBoardHelpers.js'

/** Panels whose height follows their content on a fixed-track board. */
export const fitsContent = (id: string) => id === 'status' || id.startsWith('m-')

/** True on phone-sized screens, where a board is one readable column. */
export function useStackedLayout(): boolean {
  const [stackedLayout, setStackedLayout] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(max-width: 760px)').matches,
  )

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined
    const media = window.matchMedia('(max-width: 760px)')
    const update = () => setStackedLayout(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  return stackedLayout
}

/** Fixed-track boards measure growing metric and status content in an animation frame. */
export function useBoardFit({
  boardRef,
  pinnedRef,
  fitIds,
  setLayout,
  minsFn,
  enabled,
}: {
  boardRef: RefObject<HTMLDivElement | null>
  pinnedRef: RefObject<string[]>
  /** Panels on the board now. */
  fitIds: string[]
  setLayout: Dispatch<SetStateAction<WidgetItem[]>>
  minsFn: WidgetMinsFn
  enabled: boolean
}) {
  const fitKey = fitIds.filter(fitsContent).sort().join('|')
  useEffect(() => {
    const board = boardRef.current
    if (!board || !enabled) return undefined
    const hosts = Array.from(board.querySelectorAll('[data-fit="true"] > .od-dash__body'))
    if (!hosts.length) return undefined

    let raf = 0
    let disposed = false

    const measureAndCommit = () => {
      raf = 0
      if (disposed) return
      const metrics = boardCellMetrics(board)
      const needs = new Map<string, number>()
      for (const host of hosts) {
        const id = (host.parentElement as HTMLElement | null)?.dataset.widget
        if (!id || pinnedRef.current.includes(id)) continue
        const inner = host.firstElementChild
        const height = Math.max(host.scrollHeight, inner ? inner.scrollHeight : 0)
        needs.set(
          id,
          rowsForContentHeight(height + (metrics.rowGap ?? 0), metrics.rowPitch, minsFn(id).h),
        )
      }
      setLayout((prev) => {
        alignRowNeeds(prev, needs)
        let next = prev
        for (const [id, need] of needs) {
          const current = next.find((item) => item.id === id)
          if (!current || current.h >= need) continue
          next = commitResize(next, id, current.w, need, minsFn, pinnedRef.current)
        }
        return next
      })
    }

    const schedule = () => {
      if (raf) return
      const req =
        typeof requestAnimationFrame === 'function'
          ? requestAnimationFrame
          : (cb: () => void) => window.setTimeout(cb, 0)
      raf = req(measureAndCommit)
    }

    schedule()
    if (typeof ResizeObserver === 'undefined') {
      return () => {
        disposed = true
      }
    }
    const observer = new ResizeObserver(schedule)
    hosts.forEach((host) => {
      observer.observe(host)
      // The grid host can keep the same one-row box while overflowing text
      // makes a fit-enabled child taller. Observe that intrinsic child too so
      // async status/metric content schedules a fresh measurement.
      if (host.firstElementChild) observer.observe(host.firstElementChild)
    })
    return () => {
      disposed = true
      if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
      observer.disconnect()
    }
  }, [fitKey, minsFn, enabled, boardRef, pinnedRef, setLayout])
}
