import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { AdminPageActions } from './AdminPageActions'
import { WidgetChrome } from './WidgetChrome'
import { useBoardPrefs } from '../hooks/useBoardPrefs'
import {
  BoardRefresh,
  BoardReorderButtons,
  BoardReorderToggle,
  BoardTemplates,
  BoardWidgetActions,
  type BoardTemplate,
} from './DashboardBoardActions'
import {
  DASHBOARD_STORAGE_KEY,
  appendWidget,
  applySizePreset,
  nudgeWidget,
  patchWidget,
  type SizePreset,
  boardCellMetrics,
  commitMove,
  commitResize,
  defaultDashboardLayout,
  loadBoardLayout,
  loadDashboardLayout,
  mergeBoardLayout,
  SIZE_PRESET_LABELS,
  rowsForContentHeight,
  saveBoardLayout,
  saveDashboardLayout,
  widgetMins,
  type WidgetItem,
  type WidgetMinsFn,
} from './dashboardLayout'
import { prettyId, resizeDims, type DragState } from './dashboardBoardHelpers'

export function DashboardBoard({
  widgets,
  hasErrors = false,
  asOf = null,
  onRefresh = null,
  refreshing = false,
  refreshDisabled = false,
  storageKey = null,
  defaultLayout = null,
  minsFn = widgetMins,
  layoutLabel = 'Dashboard layout',
  statusLabel = 'Dashboard status',
  refreshAriaLabel = 'Refresh dashboard',
  boardAriaLabel = null,
  widgetLabels = {},
  defaultHidden = [],
  templates,
  contentSized = false,
}: {
  widgets: Record<string, ReactNode>
  hasErrors?: boolean
  asOf?: string | null
  onRefresh?: (() => void) | null
  refreshing?: boolean
  refreshDisabled?: boolean
  storageKey?: string | null
  defaultLayout?: (() => WidgetItem[]) | null
  minsFn?: WidgetMinsFn
  layoutLabel?: string
  statusLabel?: string
  refreshAriaLabel?: string
  boardAriaLabel?: string | null
  /** Names shown in each widget's controls and the Add widget menu. */
  widgetLabels?: Record<string, string>
  /** Widgets that start off the board until the admin adds them. */
  defaultHidden?: readonly string[]
  templates?: BoardTemplate[]
  /**
   * Let each widget take its content's height and only swap places, with no
   * free resize. Off by default: Health keeps the 12-column board where every
   * widget can be dragged, resized from its edges and corner, and sized with
   * the S / M / L / Full presets, templates or not.
   */
  contentSized?: boolean
}) {
  const isCustom = Boolean(storageKey && typeof defaultLayout === 'function')

  const [layout, setLayout] = useState<WidgetItem[]>(() => {
    if (isCustom && storageKey && defaultLayout) {
      return loadBoardLayout({ storageKey, defaultLayout, minsFn })
    }
    return loadDashboardLayout(hasErrors)
  })
  const prefs = useBoardPrefs(
    isCustom && storageKey ? storageKey : DASHBOARD_STORAGE_KEY,
    defaultHidden,
  )
  const { pinned, hidden } = prefs
  const [addOpen, setAddOpen] = useState(false)
  const [reordering, setReordering] = useState(false)
  const labelFor = useCallback((id: string) => widgetLabels[id] || prettyId(id), [widgetLabels])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [preview, setPreview] = useState<WidgetItem | null>(null)
  const boardRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<DragState | null>(null)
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

  const visibleKey = useMemo(
    () =>
      Object.keys(widgets)
        .filter((id) => widgets[id])
        .sort()
        .join('|'),
    [widgets],
  )

  useEffect(() => {
    if (!isCustom || !defaultLayout) return
    setLayout((prev) => mergeBoardLayout(prev, defaultLayout(), minsFn))
  }, [isCustom, visibleKey, defaultLayout, minsFn])

  useEffect(() => {
    if (isCustom) return
    setLayout((prev) => {
      const ids = new Set(prev.map((item) => item.id))
      if (hasErrors && !ids.has('errors')) {
        return loadDashboardLayout(true)
      }
      if (!hasErrors && ids.has('errors')) {
        return prev.filter((item) => item.id !== 'errors')
      }
      return prev
    })
  }, [hasErrors, isCustom])

  useEffect(() => {
    if (isCustom && storageKey) {
      saveBoardLayout(storageKey, layout, minsFn)
      return
    }
    saveDashboardLayout(layout)
  }, [layout, isCustom, storageKey, minsFn])

  // Hidden widgets take no space: drop them from the layout whenever either changes.
  useEffect(() => {
    setLayout((prev) =>
      prev.some((item) => hidden.includes(item.id))
        ? prev.filter((item) => !hidden.includes(item.id))
        : prev,
    )
  }, [layout, hidden])

  // Fixed-track boards measure growing metric and status content in an animation frame.
  const fitKey = layout
    .filter(
      ({ id }) => widgets[id] && !hidden.includes(id) && (id === 'status' || id.startsWith('m-')),
    )
    .map(({ id }) => id)
    .sort()
    .join('|')
  const pinnedRef = useRef<string[]>(pinned)
  pinnedRef.current = pinned
  useEffect(() => {
    const board = boardRef.current
    if (!board || stackedLayout || contentSized) return undefined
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
        // Cards that share a row and a height grow together, so one taller
        // metric (Build) lifts its whole row instead of shoving neighbours
        // out of line.
        const rowNeed = new Map<string, number>()
        for (const [id, need] of needs) {
          const item = prev.find((entry) => entry.id === id)
          if (!item) continue
          const key = `${item.y}:${item.h}`
          rowNeed.set(key, Math.max(rowNeed.get(key) ?? 0, need))
        }
        for (const id of needs.keys()) {
          const item = prev.find((entry) => entry.id === id)
          if (item) needs.set(id, rowNeed.get(`${item.y}:${item.h}`) ?? needs.get(id)!)
        }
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
  }, [fitKey, minsFn, stackedLayout, contentSized])

  const byId = useMemo(() => {
    const map = new Map<string, WidgetItem>()
    layout.forEach((item) => map.set(item.id, item))
    return map
  }, [layout])

  useEffect(() => {
    function nextLayout(drag: DragState, event: PointerEvent, current: WidgetItem[]) {
      const boardTop = boardRef.current?.getBoundingClientRect().top ?? drag.boardTop
      const y = event.clientY + drag.boardTop - boardTop
      if (drag.mode === 'move') {
        const col = drag.start.x + Math.round((event.clientX - drag.originX) / drag.colPitch)
        const row = drag.start.y + Math.round((y - drag.originY) / drag.rowPitch)
        return commitMove(current, drag.id, col, row, minsFn, pinnedRef.current)
      }
      const { w, h } = resizeDims(drag, event.clientX, y)
      return commitResize(current, drag.id, w, h, minsFn, pinnedRef.current)
    }

    function onMove(event: PointerEvent) {
      const drag = dragRef.current
      if (!drag || drag.pointerId !== event.pointerId) return
      if (contentSized) return
      const next = nextLayout(drag, event, layout)
      setPreview(next.find((item) => item.id === drag.id) ?? null)
    }

    function finish(event: PointerEvent | KeyboardEvent) {
      const drag = dragRef.current
      if (!drag) return
      if (
        'pointerId' in event
          ? event.pointerId !== drag.pointerId
          : (event as KeyboardEvent).key !== 'Escape'
      )
        return
      if (event.type === 'pointerup') {
        const pointer = event as PointerEvent
        if (contentSized) {
          const target = document
            .elementFromPoint(pointer.clientX, pointer.clientY)
            ?.closest<HTMLElement>('[data-widget]')?.dataset.widget
          if (target && target !== drag.id && !pinnedRef.current.includes(target)) {
            const order = Array.from(
              boardRef.current?.querySelectorAll<HTMLElement>('[data-widget]') ?? [],
            ).map((item) => item.dataset.widget!)
            prefs.orderStack(
              order.map((id) => (id === target ? drag.id : id === drag.id ? target : id)),
            )
          }
        } else setLayout((current) => nextLayout(drag, pointer, current))
      }
      dragRef.current = null
      setActiveId(null)
      setPreview(null)
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
    window.addEventListener('lostpointercapture', finish)
    window.addEventListener('keydown', finish)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      window.removeEventListener('lostpointercapture', finish)
      window.removeEventListener('keydown', finish)
    }
  }, [layout, minsFn, contentSized, prefs.orderStack])

  const beginDrag = useCallback(
    (id: string, event: ReactPointerEvent<HTMLButtonElement>, axis?: 'x' | 'y' | 'both') => {
      if (stackedLayout || dragRef.current || event.button !== 0) return
      if (pinnedRef.current.includes(id)) return
      const board = boardRef.current
      const item = byId.get(id)
      if (!board || !item) return
      const { colPitch, rowPitch } = boardCellMetrics(board)
      dragRef.current = {
        mode: axis ? 'resize' : 'move',
        id,
        pointerId: event.pointerId,
        axis,
        originX: event.clientX,
        originY: event.clientY,
        boardTop: board.getBoundingClientRect().top,
        start: { ...item },
        colPitch,
        rowPitch,
      }
      setActiveId(id)
      setPreview(item)
      event.currentTarget.focus({ preventScroll: true })
      event.currentTarget.setPointerCapture?.(event.pointerId)
      event.preventDefault()
      event.stopPropagation()
    },
    [byId, stackedLayout],
  )

  const defaultSize = useCallback(
    (id: string) => {
      const source =
        isCustom && defaultLayout ? defaultLayout() : defaultDashboardLayout({ hasErrors: true })
      const found = source.find((item) => item.id === id)
      return found ? { w: found.w, h: found.h } : { w: 4, h: 2 }
    },
    [isCustom, defaultLayout],
  )

  function addWidget(id: string) {
    prefs.show(id)
    setLayout((prev) =>
      appendWidget(
        prev.filter((item) => !hidden.includes(item.id)),
        id,
        defaultSize(id),
        minsFn,
        pinned,
      ),
    )
    setAddOpen(false)
  }

  function hideWidget(id: string) {
    setLayout((prev) => prev.filter((item) => item.id !== id))
    prefs.hide(id)
  }

  function onItemKeyDown(id: string, event: ReactKeyboardEvent<HTMLElement>) {
    if (stackedLayout || event.target !== event.currentTarget) return
    const keys: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }
    const step = keys[event.key]
    if (!step) return
    event.preventDefault()
    if (contentSized) {
      if (!pinned.includes(id)) moveStackItem(id, step[0] || step[1])
      return
    }
    setLayout((prev) => nudgeWidget(prev, id, step[0], step[1], event.shiftKey, minsFn, pinned))
  }

  function resetLayout() {
    prefs.reset()
    setAddOpen(false)
    setReordering(false)
    if (isCustom && storageKey && defaultLayout) {
      try {
        window.localStorage?.removeItem(storageKey)
      } catch {
        /* private mode */
      }
      setLayout(defaultLayout())
      return
    }
    setLayout(defaultDashboardLayout({ hasErrors }))
  }

  const visibleItems = layout.filter(({ id }) => widgets[id] && !hidden.includes(id))
  const stackRank = new Map(prefs.stack.map((id, index) => [id, index]))
  const orderedItems =
    stackedLayout || contentSized
      ? visibleItems.sort(
          (a, b) => (stackRank.get(a.id) ?? Infinity) - (stackRank.get(b.id) ?? Infinity),
        )
      : visibleItems
  const movable = orderedItems.filter((item) => !pinned.includes(item.id))

  function moveStackItem(id: string, offset: number) {
    const neighbor = movable[movable.findIndex((item) => item.id === id) + offset]
    if (!neighbor) return
    prefs.orderStack(
      orderedItems.map((item) => {
        if (item.id === id) return neighbor.id
        if (item.id === neighbor.id) return id
        return item.id
      }),
    )
  }

  const rowCount = Math.max(
    1,
    preview ? preview.y + preview.h : 0,
    visibleItems.reduce(
      (max, item) => Math.max(max, item.y + (prefs.collapsed.includes(item.id) ? 1 : item.h)),
      0,
    ),
  )

  return (
    <div className="od-dash">
      <AdminPageActions label={layoutLabel} slot="page">
        {templates && defaultLayout && (
          <BoardTemplates
            {...{ templates, layout, prefs, storageKey, setLayout, defaultLayout, minsFn }}
          />
        )}
        <BoardWidgetActions
          hidden={hidden.filter((id) => widgets[id])}
          labelFor={labelFor}
          onAdd={addWidget}
          open={addOpen}
          onToggle={() => setAddOpen((open) => !open)}
          onDismiss={() => setAddOpen(false)}
          onReset={resetLayout}
        />
      </AdminPageActions>
      {(stackedLayout || contentSized) && (
        <BoardReorderToggle active={reordering} onToggle={() => setReordering(!reordering)} />
      )}
      {onRefresh && (
        <BoardRefresh
          {...{ asOf, onRefresh, refreshing, refreshDisabled, refreshAriaLabel, statusLabel }}
        />
      )}

      <div
        ref={boardRef}
        className={`od-dash__board${stackedLayout ? ' od-dash__board--stacked' : ''}${contentSized ? ' od-dash__board--content' : ''}`}
        aria-label={boardAriaLabel || undefined}
        style={{
          gridTemplateColumns: stackedLayout ? 'minmax(0, 1fr)' : undefined,
          gridTemplateRows:
            stackedLayout || contentSized ? 'none' : `repeat(${rowCount}, var(--od-dash-row))`,
        }}
      >
        {preview && !stackedLayout && !contentSized ? (
          <div
            className="od-dash__drop-preview"
            aria-hidden="true"
            style={{
              gridColumn: `${preview.x + 1} / span ${preview.w}`,
              gridRow: `${preview.y + 1} / span ${preview.h}`,
            }}
          />
        ) : null}
        {orderedItems.map((item) => {
          const body = widgets[item.id]
          if (!body || hidden.includes(item.id)) return null
          const isPinned = pinned.includes(item.id)
          const isCollapsed = prefs.collapsed.includes(item.id)
          const busy = activeId === item.id
          return (
            <div
              key={item.id}
              className={`od-dash__item${busy ? ' is-dragging' : ''}${isPinned ? ' is-pinned' : ''}${isCollapsed ? ' is-collapsed' : ''}`}
              style={{
                gridColumn: stackedLayout
                  ? '1 / -1'
                  : contentSized
                    ? `span ${item.w}`
                    : `${item.x + 1} / span ${item.w}`,
                gridRow:
                  stackedLayout || contentSized
                    ? 'auto'
                    : `${item.y + 1} / span ${isCollapsed ? 1 : item.h}`,
              }}
              data-widget={item.id}
              data-fit={
                !contentSized && (item.id === 'status' || item.id.startsWith('m-'))
                  ? 'true'
                  : undefined
              }
              role="group"
              aria-label={`${labelFor(item.id)}${isPinned ? ' (pinned)' : ''} widget`}
              onKeyDown={(event) => onItemKeyDown(item.id, event)}
            >
              {isCollapsed && <span className="od-dash__collapsed-label">{labelFor(item.id)}</span>}
              <div className="od-dash__body" hidden={isCollapsed}>
                {body}
              </div>
              {(stackedLayout || contentSized) && reordering && !isPinned ? (
                <BoardReorderButtons
                  label={labelFor(item.id)}
                  index={movable.findIndex((widget) => widget.id === item.id)}
                  count={movable.length}
                  onMove={(offset) => moveStackItem(item.id, offset)}
                />
              ) : null}
              <WidgetChrome
                label={labelFor(item.id)}
                pinned={isPinned}
                collapsed={isCollapsed}
                onToggleCollapse={() => prefs.toggleCollapse(item.id)}
                onTogglePin={() => prefs.togglePin(item.id)}
                onPreset={(preset: SizePreset) => {
                  if (isPinned) return
                  const width = (Object.keys(SIZE_PRESET_LABELS).indexOf(preset) + 1) * 3
                  setLayout((prev) =>
                    contentSized
                      ? patchWidget(prev, item.id, { w: width }, minsFn)
                      : applySizePreset(prev, item.id, preset, minsFn, pinned),
                  )
                }}
                onHide={() => hideWidget(item.id)}
              />
              {isPinned || isCollapsed ? null : (
                <>
                  <button
                    type="button"
                    className="od-dash__grip"
                    aria-label={
                      contentSized
                        ? `Move ${labelFor(item.id)}. Arrow keys reorder.`
                        : `Move ${labelFor(item.id)}. Arrow keys move. Shift with arrow keys resizes.`
                    }
                    title={
                      contentSized
                        ? 'Drag to swap widgets. Arrow keys reorder.'
                        : 'Drag to move. Arrow keys move. Shift with arrow keys resizes.'
                    }
                    onPointerDown={(event) => beginDrag(item.id, event)}
                    onKeyDown={(event) => onItemKeyDown(item.id, event)}
                  >
                    <span aria-hidden="true">⠿</span>
                  </button>
                  {!contentSized && (
                    <>
                      <button
                        type="button"
                        className="od-dash__resize od-dash__resize--x"
                        aria-label={`Resize ${labelFor(item.id)} width`}
                        title="Drag to change width"
                        tabIndex={-1}
                        onPointerDown={(event) => beginDrag(item.id, event, 'x')}
                      />
                      <button
                        type="button"
                        className="od-dash__resize od-dash__resize--y"
                        aria-label={`Resize ${labelFor(item.id)} height`}
                        title="Drag to change height"
                        tabIndex={-1}
                        onPointerDown={(event) => beginDrag(item.id, event, 'y')}
                      />
                      <button
                        type="button"
                        className="od-dash__resize"
                        aria-label={`Resize ${labelFor(item.id)}`}
                        title="Drag corner to resize"
                        tabIndex={-1}
                        onPointerDown={(event) => beginDrag(item.id, event, 'both')}
                      />
                    </>
                  )}
                </>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
