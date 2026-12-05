import { useCallback, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { findScrollParent } from '../components/gameGridLayout'
import type { BrowseResult } from './libraryTypes'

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

  return { page, setPage, perPage, catalogRef, openCatalogGame, changePage, changePageSize }
}
