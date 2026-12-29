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
import { BoardPanel } from './BoardPanel.js'
import { useBoardFit, useStackedLayout } from './useBoardFit.js'
import { useBoardPrefs, type HiddenPanels } from './useBoardPrefs.js'
import { BoardLayoutsDialog } from './BoardLayoutsDialog.js'
import { followLinkInOpener, openPanelWindow, panelWindowId } from './panelWindow.js'
import {
  BoardMenu,
  BoardRefresh,
  BoardReorderToggle,
  BoardWidgetActions,
  InlineBoardActions,
  type BoardActionsHost,
} from './PanelBoardActions.js'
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
  saveBoardLayout,
  saveDashboardLayout,
  widgetMins,
  type WidgetItem,
  type WidgetMinsFn,
} from './panelLayout.js'
import type { BoardSnapshot } from './boardLayouts.js'
import { placeByStack, prettyId, resizeDims, type DragState } from './panelBoardHelpers.js'
import './PanelBoard.css'

export type BoardTemplateLayout = { id: string; label: string; layout: () => WidgetItem[] }

const NO_PANELS: readonly string[] = []

/**
 * A board of panels: drag, resize, fold, pin, hide, or open one in its own
 * window; save arrangements by name. Fixed 12-column tracks by default, or
 * `contentSized` for pages whose panels are as tall as what they hold.
 */
export function PanelBoard({
  boardId,
  noun = 'widget',
  Actions = InlineBoardActions,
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
  cards = false,
  lockable = true,
  menu = false,
  hiddenPanels = null,
  lead = NO_PANELS,
  onOrder,
  reveal = null,
}: {
  /** Names this board in exported files and panel windows. */
  boardId: string
  noun?: string
  Actions?: BoardActionsHost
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
  templates?: BoardTemplateLayout[]
  /** Draw a card round each panel, for content that brings no frame. */
  cards?: boolean
  contentSized?: boolean
  /** Offer to lock a panel in place. */
  lockable?: boolean
  /** Put the page-level controls behind one Arrange button. */
  menu?: boolean
  /** For a page that keeps its own list of hidden panels. */
  hiddenPanels?: HiddenPanels | null
  /** Panels that always come first, in this order. They reorder among themselves. */
  lead?: readonly string[]
  /** Told the new order after the member moves a panel. */
  onOrder?: (ids: string[]) => void
  /** Bring this panel back if it is hidden or folded, e.g. for a deep link. */
  reveal?: string | null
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
    hiddenPanels,
  )
  const { pinned, hidden, show, unfold } = prefs
  const [addOpen, setAddOpen] = useState(false)
  const [reordering, setReordering] = useState(false)
  const [layoutsOpen, setLayoutsOpen] = useState(false)
  const soloId = panelWindowId()
  const labelFor = useCallback((id: string) => widgetLabels[id] || prettyId(id), [widgetLabels])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [preview, setPreview] = useState<WidgetItem | null>(null)
  const boardRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const stackedLayout = useStackedLayout()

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
  // A page that keeps its own list keeps their width too, for when they come back.
  useEffect(() => {
    if (hiddenPanels) return
    setLayout((prev) =>
      prev.some((item) => hidden.includes(item.id))
        ? prev.filter((item) => !hidden.includes(item.id))
        : prev,
    )
  }, [layout, hidden, hiddenPanels])

  const pinnedRef = useRef<string[]>(pinned)
  pinnedRef.current = pinned
  useBoardFit({
    boardRef,
    pinnedRef,
    fitIds: layout.map(({ id }) => id).filter((id) => widgets[id] && !hidden.includes(id)),
    setLayout,
    minsFn,
    enabled: !stackedLayout && !contentSized,
  })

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
            swapRef.current(drag.id, target)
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
  }, [layout, minsFn, contentSized])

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
    show(id)
    setAddOpen(false)
    if (hiddenPanels) return
    setLayout((prev) =>
      appendWidget(
        prev.filter((item) => !hidden.includes(item.id)),
        id,
        defaultSize(id),
        minsFn,
        pinned,
      ),
    )
  }

  useEffect(() => {
    if (!reveal) return
    if (hidden.includes(reveal)) addWidget(reveal)
    unfold(reveal)
  }, [reveal]) // eslint-disable-line react-hooks/exhaustive-deps -- once per link, not on every hide

  function hideWidget(id: string) {
    if (!hiddenPanels) setLayout((prev) => prev.filter((item) => item.id !== id))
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
    if (hiddenPanels?.ids.length) hiddenPanels.set([])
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

  function applyTemplate(id: string) {
    const template = templates?.find((option) => option.id === id)
    if (!template) return
    prefs.reset()
    const next = template.layout()
    // On a page as tall as its panels the layout only sets widths.
    if (!contentSized) prefs.orderStack(next.map((item) => item.id))
    setLayout(next)
  }

  function applySnapshot(saved: BoardSnapshot) {
    if (!defaultLayout) return
    prefs.restore(saved.preferences)
    prefs.setQuiet(Boolean(saved.quiet))
    setLayout(mergeBoardLayout(saved.layout, defaultLayout(), minsFn))
  }

  const visibleItems = layout.filter(({ id }) => widgets[id] && !hidden.includes(id))
  const placed = placeByStack(
    visibleItems.map((item) => item.id),
    prefs.stack,
  )
  const order = [
    ...lead.filter((id) => placed.includes(id)),
    ...placed.filter((id) => !lead.includes(id)),
  ]
  const orderedItems =
    stackedLayout || contentSized ? order.map((id) => byId.get(id)!) : visibleItems

  /** The panels this one can trade places with, itself included. */
  const movableWith = (id: string) =>
    order.filter((other) => !pinned.includes(other) && lead.includes(other) === lead.includes(id))

  function swap(id: string, other: string) {
    if (!movableWith(id).includes(other)) return
    const next = order.map((item) => (item === id ? other : item === other ? id : item))
    prefs.orderStack(next)
    onOrder?.(next)
  }
  const swapRef = useRef(swap)
  swapRef.current = swap

  function moveStackItem(id: string, offset: number) {
    // A panel with nothing in it takes no space, so step over it.
    const filled = movableWith(id).filter(
      (other) =>
        other === id ||
        boardRef.current?.querySelector(`[data-widget="${CSS.escape(other)}"] > .od-dash__body`)
          ?.firstChild,
    )
    const neighbor = filled[filled.indexOf(id) + offset]
    if (neighbor) swap(id, neighbor)
  }

  function resizeTo(id: string, preset: SizePreset) {
    if (pinned.includes(id)) return
    const width = (Object.keys(SIZE_PRESET_LABELS).indexOf(preset) + 1) * 3
    setLayout((prev) =>
      contentSized
        ? patchWidget(prev, id, { w: width }, minsFn)
        : applySizePreset(prev, id, preset, minsFn, pinned),
    )
  }

  // A row hidden on the account is not sent with the page, but can still be shown.
  const addable = hiddenPanels ? hidden : hidden.filter((id) => widgets[id])

  const rowCount = Math.max(
    1,
    preview ? preview.y + preview.h : 0,
    visibleItems.reduce(
      (max, item) => Math.max(max, item.y + (prefs.collapsed.includes(item.id) ? 1 : item.h)),
      0,
    ),
  )

  // A window opened for one panel shows that panel and nothing else.
  if (soloId && Object.hasOwn(widgets, soloId)) {
    return (
      <div className="od-dash od-dash--solo" onClickCapture={followLinkInOpener}>
        <div className="od-dash__body" data-widget={soloId}>
          {widgets[soloId] ?? <p role="status">Loading {labelFor(soloId)}…</p>}
        </div>
      </div>
    )
  }

  return (
    <div className="od-dash">
      <Actions label={layoutLabel} slot="page">
        {menu ? (
          <BoardMenu
            {...{ noun, labelFor, reordering }}
            hidden={addable}
            onAdd={addWidget}
            onLayouts={() => setLayoutsOpen(true)}
            onReset={resetLayout}
            onReorder={() => setReordering(!reordering)}
          />
        ) : (
          <>
            {isCustom && (
              <button type="button" className="od-cbtn" onClick={() => setLayoutsOpen(true)}>
                Layouts
              </button>
            )}
            <BoardWidgetActions
              noun={noun}
              hidden={addable}
              labelFor={labelFor}
              onAdd={addWidget}
              open={addOpen}
              onToggle={() => setAddOpen((open) => !open)}
              onDismiss={() => setAddOpen(false)}
              onReset={resetLayout}
            />
            {(stackedLayout || contentSized) && (
              <BoardReorderToggle
                noun={noun}
                active={reordering}
                onToggle={() => setReordering(!reordering)}
              />
            )}
          </>
        )}
      </Actions>
      {menu && reordering ? (
        <BoardReorderToggle noun={noun} active onToggle={() => setReordering(false)} />
      ) : null}
      {isCustom && storageKey && layoutsOpen ? (
        <BoardLayoutsDialog
          open
          onClose={() => setLayoutsOpen(false)}
          {...{ boardId, storageKey, noun, templates }}
          snapshot={() => ({
            layout,
            preferences: {
              pinned,
              hidden,
              stack: prefs.stack,
              collapsed: prefs.collapsed,
            },
            quiet: prefs.quiet,
          })}
          quiet={prefs.quiet}
          onQuietChange={prefs.setQuiet}
          onTemplate={applyTemplate}
          onApply={applySnapshot}
        />
      ) : null}
      {onRefresh && (
        <BoardRefresh
          Host={Actions}
          {...{ asOf, onRefresh, refreshing, refreshDisabled, refreshAriaLabel, statusLabel }}
        />
      )}

      <div
        ref={boardRef}
        className={`od-dash__board${stackedLayout ? ' od-dash__board--stacked' : ''}${contentSized ? ' od-dash__board--content' : ''}${prefs.quiet ? ' od-dash__board--quiet' : ''}`}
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
          const isPinned = pinned.includes(item.id)
          const group = movableWith(item.id)
          return (
            <BoardPanel
              key={item.id}
              item={item}
              label={labelFor(item.id)}
              pinned={isPinned}
              collapsed={prefs.collapsed.includes(item.id)}
              dragging={activeId === item.id}
              stacked={stackedLayout}
              reorder={
                (stackedLayout || contentSized) && reordering && !isPinned
                  ? { index: group.indexOf(item.id), count: group.length }
                  : null
              }
              {...{ noun, cards, contentSized, lockable }}
              onMove={(offset) => moveStackItem(item.id, offset)}
              onGrab={(event, axis) => beginDrag(item.id, event, axis)}
              onKeyDown={(event) => onItemKeyDown(item.id, event)}
              onOpenWindow={() => openPanelWindow(boardId, item.id)}
              onToggleCollapse={() => prefs.toggleCollapse(item.id)}
              onTogglePin={() => prefs.togglePin(item.id)}
              onPreset={(preset) => resizeTo(item.id, preset)}
              onHide={() => hideWidget(item.id)}
            >
              {widgets[item.id]}
            </BoardPanel>
          )
        })}
      </div>
    </div>
  )
}
