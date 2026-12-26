import { useCallback, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { findScrollParent } from '../components/gameGridLayout'
import type { BrowseResult, LetterPage } from './libraryTypes'

export function useCatalogNavigation(
  initialPerPage: number,
  loading: boolean,
  result: BrowseResult | null,
) {
  const location = useLocation()
  const navigate = useNavigate()
  const [returnView] = useState(() => location.state?.catalogView)
  const [page, setPage] = useState<number>(returnView?.page ?? 1)
  const [perPage, setPerPage] = useState<number>(returnView?.perPage ?? initialPerPage)
  const pendingScroll = useRef<number | undefined>(returnView?.scroll)
  const catalogRef = useRef<HTMLDivElement>(null)

  const catalogScroller = useCallback(
    () => catalogRef.current && findScrollParent(catalogRef.current),
    [],
  )
  const scrollCatalog = useCallback(
    (top: number) => {
      const scroller = catalogScroller()
      if (scroller) scroller.scrollTop = top
      else window.scrollTo({ top, behavior: 'instant' })
    },
    [catalogScroller],
  )

  function openCatalogGame(event: MouseEvent<HTMLDivElement>) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return
    const link = (event.target as Element).closest<HTMLAnchorElement>('a[href^="/game_details/"]')
    if (!link || link.target || link.hasAttribute('download')) return
    event.preventDefault()
    const catalogView = { page, perPage, scroll: catalogScroller()?.scrollTop ?? window.scrollY }
    window.history.replaceState(
      { ...window.history.state, usr: { ...location.state, catalogView } },
      '',
    )
    navigate(link.getAttribute('href')!, {
      state: { fromCatalog: location.pathname + location.search, catalogView },
    })
    scrollCatalog(0)
  }

  function changePage(nextPage: number) {
    pendingScroll.current = undefined
    setPage(nextPage)
    scrollCatalog(0)
  }

  function changePageSize(nextPerPage: number) {
    changePage(1)
    setPerPage(nextPerPage)
  }

  const [pendingIndex, setPendingIndex] = useState<number | null>(null)

  /** Open the page a letter starts on and bring its first game to the top. */
  function jumpToLetter(target: LetterPage) {
    if (target.page !== page) changePage(target.page)
    setPendingIndex(target.index)
  }

  // Rows are drawn only near the viewport, so the row is found by arithmetic:
  // every row is the same height, and the first drawn one tells how many fit.
  useLayoutEffect(() => {
    if (pendingIndex === null || loading || !result) return
    const frame = requestAnimationFrame(() => {
      const spine = catalogRef.current?.querySelector(`[data-spine-index="${pendingIndex}"]`)
      if (spine) {
        spine.scrollIntoView({ block: 'center' })
        ;(spine as HTMLElement).focus({ preventScroll: true })
      }
      const grid = catalogRef.current?.querySelector('[data-library-virtual]')
      const columns = grid?.querySelector('.game-library-row')?.childElementCount
      if (grid && columns) {
        const rows = Math.ceil(result.games.length / columns)
        const box = grid.getBoundingClientRect()
        const scroller = catalogScroller()
        const start = box.top - (scroller?.getBoundingClientRect().top ?? 0)
        const offset = (box.height * Math.floor(pendingIndex / columns)) / rows
        // The top bar floats over the list, so stop the row just below it.
        const bar = parseFloat(
          getComputedStyle(document.body).getPropertyValue('--od-topbar-reserve-h'),
        )
        scrollCatalog((scroller?.scrollTop ?? window.scrollY) + start + offset - (bar || 0) - 8)
      }
      setPendingIndex(null)
    })
    return () => cancelAnimationFrame(frame)
  }, [catalogScroller, loading, pendingIndex, result, scrollCatalog])

  useLayoutEffect(() => {
    const top = pendingScroll.current
    if (loading || !result || top === undefined) return
    let frame = 0
    let attempts = 0
    const restore = () => {
      scrollCatalog(top)
      if ((catalogScroller()?.scrollTop ?? window.scrollY) >= top - 1 || ++attempts >= 90) {
        pendingScroll.current = undefined
      } else {
        frame = requestAnimationFrame(restore)
      }
    }
    frame = requestAnimationFrame(restore)
    return () => cancelAnimationFrame(frame)
  }, [catalogScroller, loading, result, scrollCatalog])

  return {
    page,
    setPage,
    perPage,
    catalogRef,
    openCatalogGame,
    changePage,
    changePageSize,
    jumpToLetter,
  }
}
