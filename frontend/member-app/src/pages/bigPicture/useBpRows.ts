import { useEffect, useRef, useState } from 'react'
import { fetchSurprise } from '../../api/discover'
import { showToast } from '../../utils/toast'
import { placeFocusedGame } from '../bigPictureFocus'
import {
  loadDiscoverRows,
  loadHomeExtras,
  loadRecentPage,
  loadSystemGames,
  loadSystems,
  searchLibrary,
} from './bpData'
import type { BpGame, BpRow, BpSystem, BpTab } from './bpTypes'

/**
 * Every shelf the shell shows, per tab, loaded lazily: Home on mount, the rest
 * the first time their tab opens. Only Home's own library read can fail the
 * page; extra shelves that fail are simply not shown.
 */
export function useBpRows(tab: BpTab, perPage: number, retry: number) {
  const [recent, setRecent] = useState<BpGame[] | null>(null)
  const [recentNext, setRecentNext] = useState(0)
  const [initialIndex, setInitialIndex] = useState(0)
  const [error, setError] = useState<unknown>(null)
  const [extras, setExtras] = useState<BpRow[]>([])
  const [surprise, setSurprise] = useState<BpRow | null>(null)
  const [discover, setDiscover] = useState<BpRow[] | null>(null)
  const [systems, setSystems] = useState<BpSystem[] | null>(null)
  const [systemKey, setSystemKey] = useState('')
  const [systemGames, setSystemGames] = useState<Record<string, BpGame[]>>({})
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<BpGame[]>([])
  const [loadingMore, setLoadingMore] = useState(false)
  const pageRequest = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    setError(null)
    setRecent(null)
    loadRecentPage(1, perPage, controller.signal)
      .then(async ({ games, nextPage }) => {
        let found = -1
        try {
          found = await placeFocusedGame(games, controller.signal)
        } catch {
          if (active) showToast('That game is unavailable in your library.', 'info')
        }
        if (!active) return
        setRecentNext(nextPage)
        setInitialIndex(found >= 0 ? found : 0)
        setRecent(games)
      })
      .catch((err: LooseProps) => {
        if (active && err?.name !== 'AbortError') setError(err)
      })
    loadHomeExtras(controller.signal)
      .then((rows) => active && setExtras(rows))
      .catch(() => {})
    return () => {
      active = false
      controller.abort()
      pageRequest.current?.abort()
      pageRequest.current = null
    }
  }, [perPage, retry])

  useEffect(() => {
    if (tab !== 'discover' || discover) return undefined
    const controller = new AbortController()
    // A failed or abandoned load leaves `null`, so reopening the tab tries again.
    loadDiscoverRows(controller.signal).then(setDiscover, () => {})
    return () => controller.abort()
  }, [tab, discover])

  useEffect(() => {
    if (tab !== 'systems' || systems) return undefined
    const controller = new AbortController()
    loadSystems(controller.signal).then(
      (list) => {
        setSystems(list)
        if (list[0]) setSystemKey((key) => key || list[0].key)
      },
      () => {},
    )
    return () => controller.abort()
  }, [tab, systems])

  useEffect(() => {
    if (!systemKey || systemGames[systemKey]) return undefined
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      loadSystemGames(systemKey, controller.signal).then(
        (games) => setSystemGames((cache) => ({ ...cache, [systemKey]: games })),
        () => {},
      )
    }, 250)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [systemKey, systemGames])

  useEffect(() => {
    const trimmed = query.trim()
    if (!trimmed) {
      setResults([])
      return undefined
    }
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      searchLibrary(trimmed, controller.signal).then(setResults, () => {})
    }, 300)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query])

  /** Appends the next Recently added page; resolves to the index of its first title. */
  const loadMoreRecent = async (): Promise<number> => {
    if (!recentNext || pageRequest.current || !recent) return -1
    const controller = new AbortController()
    pageRequest.current = controller
    setLoadingMore(true)
    try {
      const { games, nextPage } = await loadRecentPage(recentNext, perPage, controller.signal)
      if (controller.signal.aborted) return -1
      const ids = new Set(recent.map((game) => game.uuid))
      const added = games.filter((game) => !ids.has(game.uuid))
      setRecentNext(nextPage)
      if (!added.length) return -1
      setRecent([...recent, ...added])
      return recent.length
    } catch {
      if (!controller.signal.aborted) showToast('Could not load more games. Try again.', 'error')
      return -1
    } finally {
      if (pageRequest.current === controller) {
        pageRequest.current = null
        setLoadingMore(false)
      }
    }
  }

  const surpriseMe = async () => {
    try {
      const pick = await fetchSurprise({ exclude: surprise?.games.map((game) => game.uuid) })
      if (!pick.game) {
        showToast('Nothing to suggest yet. Play a few games first.', 'info')
        return false
      }
      setSurprise({
        id: 'surprise',
        title: 'Surprise pick',
        subtitle: pick.reason,
        kind: 'large',
        games: [pick.game as BpGame],
      })
      return true
    } catch {
      showToast('Could not pick a game right now.', 'error')
      return false
    }
  }

  const recentRow: BpRow = {
    id: 'recent',
    title: 'Recently added',
    kind: 'tall',
    games: recent || [],
    nextPage: recentNext,
  }

  let rows: BpRow[] = []
  if (tab === 'home') {
    const [first, ...rest] = extras
    const lead = first?.id === 'continue' ? [first] : []
    const tail = first?.id === 'continue' ? rest : extras
    rows = [surprise, ...lead, recentRow, ...tail].filter(Boolean) as BpRow[]
    if (!recent?.length) rows = surprise ? [surprise] : []
  } else if (tab === 'discover') {
    rows = discover || []
  } else if (tab === 'systems') {
    const current = (systems || []).find((system) => system.key === systemKey)
    rows = systems?.length
      ? [
          { id: 'systems', title: 'Systems', kind: 'system', games: [], systems },
          {
            id: `system-${systemKey}`,
            title: current?.name || 'Games',
            subtitle: 'A–Z · LT / RT jump a letter',
            kind: 'tall',
            games: systemGames[systemKey] || [],
          },
        ]
      : []
  } else {
    rows = results.length ? [{ id: 'results', title: 'Results', kind: 'tall', games: results }] : []
  }

  return {
    rows,
    error,
    loading: !error && recent === null,
    libraryEmpty: recent !== null && recent.length === 0,
    initialIndex,
    tabLoading:
      (tab === 'discover' && discover === null) ||
      (tab === 'systems' && (systems === null || (!!systemKey && !systemGames[systemKey]))),
    systems: systems || [],
    systemKey,
    setSystemKey,
    query,
    setQuery,
    loadMoreRecent,
    loadingMore,
    surpriseMe,
  }
}
