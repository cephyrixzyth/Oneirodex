import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  elementScroll,
  observeElementOffset,
  observeElementRect,
  observeWindowOffset,
  observeWindowRect,
  useVirtualizer,
  windowScroll,
} from '@tanstack/react-virtual'
import './GameGrid.css'
import { CatalogGridSections } from './CatalogGridSections'
import { GameCard } from './GameCard'
import { GameCarousel } from './GameCarousel'
import { SpineShelves } from './SpineShelves'
import {
  chunkGamesIntoRows,
  computeGridColumns,
  estimateGridRowHeight,
  findScrollParent,
  readCssPx,
} from './gameGridLayout'
import { catalogRowHeightPx, normalizeCatalogLayout } from '../utils/catalogLayout'

const TILE_REMEASURE_DEBOUNCE_MS = 160

/**
 * Distance from the top of the scrollable content to the top of the grid.
 *
 * The virtualizer decides which rows to mount by comparing row offsets against
 * the scroll offset, so both have to be in the same coordinate space: document
 * coordinates when the window scrolls, and content coordinates (i.e. what
 * `scrollTop` counts) when an element does.
 */
function measureScrollMargin(el: any, scrollEl: any) {
  const top = el.getBoundingClientRect?.().top
  if (!Number.isFinite(top)) {
    return el.offsetTop || 0
  }
  if (!scrollEl) {
    return top + (window.scrollY || 0)
  }
  const box = scrollEl.getBoundingClientRect()
  const borderTop = readCssPx(scrollEl, 'border-top-width', 0)
  return Math.max(0, top - box.top - borderTop + (scrollEl.scrollTop || 0))
}

function measureGridMetrics(el: any, scrollEl: any) {
  if (!el) {
    return { width: 0, tileMin: 180, gap: 10, titleH: 0, scrollMargin: 0 }
  }
  const width = el.clientWidth || 0
  const tileMin = readCssPx(el, '--od-tile-min', 180)
  const gap = readCssPx(el, '--od-tile-gap', 10)
  // Title strip is a preference, expressed as a CSS var so the grid learns
  // about it the same way it learns tile size — 0 when the member has it off.
  const titleH = readCssPx(el, '--od-tile-title-h', 0)
  return { width, tileMin, gap, titleH, scrollMargin: measureScrollMargin(el, scrollEl) }
}

function metricsEqual(a: any, b: any) {
  return (
    a.width === b.width &&
    a.tileMin === b.tileMin &&
    a.gap === b.gap &&
    a.titleH === b.titleH &&
    a.scrollMargin === b.scrollMargin
  )
}

export function GameGrid({
  games,
  showPlayStatus = false,
  isAdmin = false,
  enableDeleteOnDisk = false,
  onToggleFavorite,
  onStatusChange,
  hidePlatformChip = false,
  selectionEnabled = false,
  selectedIds = null,
  onSelectionToggle,
  activePlatform = '',
  layout = 'tile',
  // Grid's shelves fetch per genre and inherit the catalog bar's filters, so
  // "Action" under a platform filter means Action *on that platform*. Tile and
  // Rows never read this — they render the page they were handed.
  filters = null,
  // Carousel covers the page, so it needs a way out, and the pages of a longer list.
  onLeaveCarousel,
  onNextPage,
  onPreviousPage,
}: LooseProps) {
  const catalogLayout = normalizeCatalogLayout(layout)
  const listRef = useRef<any>(null)
  // `undefined` = not resolved yet, `null` = resolved to "the window scrolls".
  const [scrollEl, setScrollEl] = useState<any>(undefined)
  const [metrics, setMetrics] = useState(() => ({
    width: 0,
    tileMin: 180,
    gap: 10,
    titleH: 0,
    scrollMargin: 0,
  }))

  useLayoutEffect(() => {
    const el = listRef.current
    if (!el) {
      return undefined
    }

    const scroller = findScrollParent(el)
    setScrollEl(scroller)

    let tileTimer = 0
    let resizeRaf = 0

    const commit = (next: any) => {
      setMetrics((current) => (metricsEqual(current, next) ? current : next))
    }

    const updateNow = () => {
      commit(measureGridMetrics(el, scroller))
    }

    /** Resize / scroll-margin: immediate (batched via rAF). */
    const updateResize = () => {
      if (resizeRaf) {
        cancelAnimationFrame(resizeRaf)
      }
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0
        updateNow()
      })
    }

    /**
     * Tile size slider writes --od-tile-* on <html> every tick.
     * Debounce remeasure so CSS var transitions can run without virtualizer thrash.
     */
    const updateTileVars = () => {
      window.clearTimeout(tileTimer)
      tileTimer = window.setTimeout(updateNow, TILE_REMEASURE_DEBOUNCE_MS)
    }

    updateNow()

    let resizeObserver: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(updateResize)
      resizeObserver.observe(el)
      // Anything between the grid and the scroll container changing height
      // moves the grid without resizing it — the selection bar appearing above
      // it is the case that matters, since it is inserted into the flow the
      // moment a tile is picked. Observing those ancestors keeps scrollMargin
      // honest; `commit` no-ops when nothing actually changed, so the extra
      // callbacks cost a measure and nothing else.
      for (let node = el.parentElement; node; node = node.parentElement) {
        resizeObserver.observe(node)
        if (node === scroller) {
          break
        }
      }
    }

    const mutationObserver =
      typeof MutationObserver !== 'undefined' ? new MutationObserver(updateTileVars) : null
    mutationObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style'],
    })

    window.addEventListener('resize', updateResize)
    return () => {
      window.clearTimeout(tileTimer)
      if (resizeRaf) {
        cancelAnimationFrame(resizeRaf)
      }
      resizeObserver?.disconnect()
      mutationObserver?.disconnect()
      window.removeEventListener('resize', updateResize)
    }
    // Grid, Spines and the tile views each draw their own root element.
  }, [catalogLayout])

  const width = metrics.width > 0 ? metrics.width : 960
  const tileMin = metrics.tileMin
  const columnCount = catalogLayout === 'rows' ? 1 : computeGridColumns(width, tileMin, metrics.gap)
  const rowHeight =
    catalogLayout === 'rows'
      ? catalogRowHeightPx(metrics.tileMin)
      : estimateGridRowHeight(width, columnCount, metrics.gap, metrics.titleH)
  const rows = useMemo(() => chunkGamesIntoRows(games, columnCount), [games, columnCount])

  /**
   * Virtualise against whatever actually scrolls.
   *
   * This was `useWindowVirtualizer`, and in the member shell the window never
   * scrolls: `.od-shell` is `height: 100dvh; overflow: hidden` and
   * `.od-shell__main` is, by its own comment, "the only scroll container in the
   * shell". `window.scrollY` therefore stayed 0 forever, the virtualizer never
   * advanced its range past the first screenful, and everything below the first
   * few rows was empty space inside a container still sized for the whole page.
   *
   * `useWindowVirtualizer` is `useVirtualizer` with the window observers
   * swapped in, so selecting the observers by what we found is the same call
   * with the choice made explicit — and it keeps the window path for surfaces
   * where the page itself scrolls, jsdom in tests included.
   */
  const usesWindow = !scrollEl
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () =>
      usesWindow ? (typeof document === 'undefined' ? null : window) : scrollEl,
    observeElementRect: usesWindow ? observeWindowRect : observeElementRect,
    observeElementOffset: usesWindow ? observeWindowOffset : observeElementOffset,
    scrollToFn: usesWindow ? windowScroll : elementScroll,
    initialOffset: () => {
      if (usesWindow) {
        return typeof document === 'undefined' ? 0 : window.scrollY
      }
      return scrollEl.scrollTop || 0
    },
    estimateSize: () => rowHeight,
    overscan: 3,
    scrollMargin: metrics.scrollMargin,
    gap: catalogLayout === 'rows' ? 1 : metrics.gap,
  } as any)

  useEffect(() => {
    virtualizer.measure()
    // measure() only when layout inputs change; virtualizer identity is unstable.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional
  }, [
    rowHeight,
    columnCount,
    catalogLayout,
    metrics.gap,
    metrics.scrollMargin,
    rows.length,
    scrollEl,
  ])

  const cardProps = {
    showPlayStatus,
    isAdmin,
    enableDeleteOnDisk,
    onToggleFavorite,
    onStatusChange,
    hidePlatformChip,
    selectionEnabled,
    onSelectionToggle,
    activePlatform,
    layout: catalogLayout,
  }

  const selecting = selectionEnabled && selectedIds && selectedIds.size > 0

  // Empty list: keep a grid root for LibraryApp empty-state layout / tests.
  if (games.length === 0) {
    return (
      <div
        ref={listRef}
        className={`game-library-container${selecting ? ' is-selecting' : ''}`}
        data-library-grid
        data-library-virtual={catalogLayout === 'grid' ? undefined : true}
        data-layout={catalogLayout}
      />
    )
  }

  // Grid is Steam-like genre shelves — not the denser wrap Tile grid.
  if (catalogLayout === 'grid') {
    return (
      <CatalogGridSections
        games={games}
        filters={filters}
        showPlayStatus={showPlayStatus}
        isAdmin={isAdmin}
        enableDeleteOnDisk={enableDeleteOnDisk}
        onToggleFavorite={onToggleFavorite}
        hidePlatformChip={hidePlatformChip}
        selectionEnabled={selectionEnabled}
        selectedIds={selectedIds}
        onSelectionToggle={onSelectionToggle}
        activePlatform={activePlatform}
        listRef={listRef}
        selecting={selecting}
      />
    )
  }

  if (catalogLayout === 'spines') {
    return <SpineShelves games={games} listRef={listRef} tileMin={tileMin} width={width} />
  }

  const virtualRows = virtualizer.getVirtualItems()
  const carousel =
    layout === 'carousel' ? (
      <GameCarousel
        games={games}
        onLeave={onLeaveCarousel}
        onNextPage={onNextPage}
        onPreviousPage={onPreviousPage}
      />
    ) : null

  return (
    <div
      ref={listRef}
      className={`game-library-container${selecting ? ' is-selecting' : ''}`}
      data-library-grid
      data-library-virtual
      data-layout={catalogLayout}
      style={{
        height: `${virtualizer.getTotalSize()}px`,
        position: 'relative',
        // No `width` here. The shell pads by the hover bleed and this
        // container pulls back out with a negative margin-inline; a block only
        // WIDENS from negative margins when width is auto. Pinning width:100%
        // resolved against the parent content box instead, so the grid slid
        // left (clipped) and fell short on the right (dead space) by exactly
        // the bleed on each side. Rows keep width:100% — they resolve against
        // this container once it is the right width.
      }}
    >
      {carousel}
      {virtualRows.map((virtualRow) => {
        const rowGames = rows[virtualRow.index] || []
        return (
          <div
            key={virtualRow.key}
            className="game-library-row"
            data-index={virtualRow.index}
            ref={virtualizer.measureElement}
            style={{
              position: 'absolute',
              // `top`, not `transform: translateY()`.
              //
              // A transform makes the row its own stacking context, which
              // trapped every z-index inside it: `.game-card:hover` could only
              // order cards WITHIN their row, never lift one above the rows
              // around it. The workaround was to raise the whole ROW on hover,
              // so all four tiles in it rose together and painted over the
              // chrome — the reported "other tiles overlap too".
              // Positioning with `top` removes the stacking context, so the
              // card's own z-index does the job and only the hovered tile
              // moves. measureElement measures height and does not care which
              // property placed the row.
              top: `${virtualRow.start - virtualizer.options.scrollMargin}px`,
              left: 0,
              width: '100%',
            }}
          >
            {rowGames.map((game: any) => (
              <GameCard
                key={game.uuid}
                game={game}
                selected={Boolean(selectedIds?.has(game.uuid))}
                {...cardProps}
              />
            ))}
          </div>
        )
      })}
    </div>
  )
}
