import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { panelWindowId, useShellConfig, useViewer, type WidgetItem, t } from '@oneirodex/ui'
import { fetchDiscoverSections } from './api/discover'
import { fetchDiscoverPins, saveDiscoverPins } from './api/discoverPins'
import { useShelfGridNavigation } from './hooks/useShelfGridNavigation'
import { ContextBar } from './chrome/ContextBar'
import { DiscoverShelf, formatEventEnds, rowItems } from './components/DiscoverShelf'
import { DiscoverRowSettings } from './components/DiscoverRowSettings'
import { DiscoverSurprise } from './components/DiscoverSurprise'
import { ContinueStrip } from './components/ContinueStrip'
import { MemberBoard } from './components/MemberBoard'
import { PlayNext } from './components/PlayNext'
import { ALL_ZONES, rememberDiscoverZones, useDiscoverZoneViews } from './components/discoverZones'
import { PageStatus } from './components/PageStatus'
import { UpNextStrip } from './components/UpNextStrip'

/**
 * Apply pin order and hidden rows on the client so Pin / Hide take effect
 * immediately. The feed only honours arrangement on the next load, which made
 * the heading buttons look dead.
 */
export function arrangeDiscoverSections(
  sections: any,
  { pins = [], hidden = [] }: LooseProps = {},
) {
  const hiddenSet = new Set(hidden.map(String))
  const shown = sections.filter((section: any) => {
    if (hiddenSet.has(String(section.identifier || ''))) return false
    return rowItems(section).length > 0
  })
  if (!pins.length) return shown
  const pinIndex = new Map(pins.map((id: any, i: any) => [String(id), i]))
  const pinned = []
  const rest = []
  for (const section of shown) {
    if (pinIndex.has(String(section.identifier || ''))) pinned.push(section)
    else rest.push(section)
  }
  pinned.sort(
    (a, b) =>
      Number(pinIndex.get(String(a.identifier))) - Number(pinIndex.get(String(b.identifier))),
  )
  return pinned.concat(rest)
}

const rowId = (section: { identifier?: string | null; title?: string | null }) =>
  String(section.identifier || section.title || 'section')

/** The feed's rows, with each row it leaves out put back after the one it follows. */
function everyRow(feed: string[], known: string[]) {
  const all = [...new Set(feed)]
  known.forEach((id, index) => {
    if (!all.includes(id)) all.splice(index ? all.indexOf(known[index - 1]) + 1 : 0, 0, id)
  })
  return all
}

const sameRows = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, index) => id === b[index])

/** Every row across the whole page, in the order the feed sends them. */
const rowLayout = (rowKey: string): WidgetItem[] =>
  rowKey.split('\n').map((id, y) => ({ id, x: 0, y, w: 12, h: 1 }))

export function DiscoverApp() {
  const shelfRootRef = useRef(null)
  useShelfGridNavigation(shelfRootRef)

  const { isAdmin, isGuest } = useViewer()
  const shellConfig = useShellConfig()
  const [sections, setSections] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<any>(null)
  const [pins, setPins] = useState<any[]>([])
  const [hidden, setHidden] = useState<any[]>([])
  const [maxPins, setMaxPins] = useState(0)
  // Every row the feed can show, hidden ones included. The sections payload
  // only carries what is actually rendered, so a hidden row is absent from it
  // by construction — which is exactly the row the settings panel has to be
  // able to list. Kept from the arrangement response, which is derived from
  // `resolve_feed` and therefore always the complete set.
  const [known, setKnown] = useState<any[]>([])
  // The page waits for the member's own arrangement, so rows do not jump about.
  const [arranged, setArranged] = useState(false)
  const [barSlot, setBarSlot] = useState<HTMLElement | null>(null)
  const [zones, setZones] = useState<any[]>([])

  useEffect(() => {
    const controller = new AbortController()
    let cancelled = false
    setLoading(true)
    setError(null)
    fetchDiscoverSections({ signal: controller.signal })
      .then((next) => {
        if (cancelled) return
        setSections(next.sections)
        setZones(next.zones)
        rememberDiscoverZones(next.zones)
        setLoading(false)
      })
      .catch((err: any) => {
        if (cancelled || err?.name === 'AbortError') return
        setError(true)
        setLoading(false)
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [])

  const loadArrangement = useCallback((signal: any) => {
    return fetchDiscoverPins({ signal })
      .then((state) => {
        setPins(state.pins)
        setHidden(state.hidden)
        setMaxPins(state.maxPins)
        setKnown(state.available)
      })
      .catch(() => {
        // Arrangement is an enhancement. A feed that loaded is still a feed, so
        // a failure here hides the controls rather than breaking the page.
      })
  }, [])

  useEffect(() => {
    // A guest cannot rearrange the member's page.
    if (isGuest) {
      setArranged(true)
      return undefined
    }
    const controller = new AbortController()
    loadArrangement(controller.signal).finally(() => {
      if (!controller.signal.aborted) setArranged(true)
    })
    return () => controller.abort()
  }, [isGuest, loadArrangement])

  /**
   * Push an arrangement change and roll back if the server refuses it.
   *
   * Optimistic: pin order and hides apply on this feed immediately. A refetch
   * after a successful save keeps the payload in agreement with the buttons.
   */
  const reloadFeed = useCallback(() => {
    return fetchDiscoverSections()
      .then((next) => {
        setSections(next.sections)
        // Hiding the last shelf in a zone removes that zone from the strip, so
        // the strip has to be refreshed with the feed, not just once at mount.
        setZones(next.zones)
        rememberDiscoverZones(next.zones)
      })
      .catch(() => {
        /* Arrangement already applied locally; a failed refetch is not a rollback. */
      })
  }, [])

  const commit = useCallback(
    (next: any, previous: any) => {
      saveDiscoverPins(next)
        .then(() => reloadFeed())
        .catch(() => {
          if (previous.pins) setPins(previous.pins)
          if (previous.hidden) setHidden(previous.hidden)
        })
    },
    [reloadFeed],
  )

  const togglePin = useCallback(
    (identifier: any) => {
      setPins((current) => {
        const next = current.includes(identifier)
          ? current.filter((pin) => pin !== identifier)
          : current.concat(identifier).slice(0, maxPins || current.length + 1)
        commit({ pins: next }, { pins: current })
        return next
      })
    },
    [commit, maxPins],
  )

  const changeHidden = useCallback(
    (next: string[]) => {
      setHidden((current) => {
        if (sameRows(current, next)) return current
        commit({ hidden: next }, { hidden: current })
        return next
      })
      // A hidden row cannot also be pinned — the feed would have to both
      // reserve a slot for it and not render it. Dropping the pin here keeps
      // the two lists from disagreeing rather than leaving the server to
      // arbitrate.
      setPins((current) => {
        const kept = current.filter((pin) => !next.includes(pin))
        if (kept.length === current.length) return current
        commit({ pins: kept }, { pins: current })
        return kept
      })
    },
    [commit],
  )

  const toggleHidden = useCallback(
    (identifier: any) =>
      changeHidden(
        hidden.includes(identifier)
          ? hidden.filter((row) => row !== identifier)
          : hidden.concat(identifier),
      ),
    [changeHidden, hidden],
  )

  /** Rows were dragged: pinned ones keep their new order on the account. */
  const keepPinOrder = useCallback(
    (order: string[]) => {
      setPins((current) => {
        const moved = order.filter((id) => current.includes(id))
        // A pinned row this feed is not showing keeps its place at the end.
        const next = moved.concat(current.filter((pin) => !moved.includes(pin)))
        if (sameRows(current, next)) return current
        commit({ pins: next }, { pins: current })
        return next
      })
    },
    [commit],
  )

  /** Move a pinned row one place up (-1) or down (+1) in the member's order. */
  const movePin = useCallback(
    (identifier: any, delta: any) => {
      setPins((current) => {
        const from = current.indexOf(identifier)
        const to = from + delta
        if (from < 0 || to < 0 || to >= current.length) return current
        const next = current.slice()
        next.splice(to, 0, next.splice(from, 1)[0])
        commit({ pins: next }, { pins: current })
        return next
      })
    },
    [commit],
  )

  // Rows of games carry `games`, rows of anything else carry `items`. Reading
  // only the former would have hidden the news row entirely.
  const visible = useMemo(
    () => arrangeDiscoverSections(sections, { pins, hidden }),
    [hidden, pins, sections],
  )

  /**
   * Every row the settings panel can offer, with a title for each.
   *
   * Titles come from the rendered sections where we have them. A hidden row is
   * not in that payload, so it falls back to its identifier prettified — which
   * is not ideal, and is the honest cost of the feed not shipping rows it is
   * not going to render. It stays recognisable ("free_this_week" reads as "Free
   * this week"), and showing the row again replaces it with the real title.
   */
  const settingsRows = useMemo(() => {
    const titles = new Map(
      sections.map((section) => [
        String(section.identifier || ''),
        section.title || String(section.identifier || ''),
      ]),
    )
    return known.map((identifier) => ({
      identifier,
      title: titles.get(identifier) || prettifyIdentifier(identifier),
    }))
  }, [known, sections])

  const zoneBar = useDiscoverZoneViews(ALL_ZONES, zones)

  // Every row there could be, so one that is away for now keeps its place and width.
  const rowKey = everyRow(
    sections.map((section) => rowId(section)),
    known.map(String),
  ).join('\n')
  const layout = useCallback(() => rowLayout(rowKey), [rowKey])
  const hiddenPanels = useMemo(() => ({ ids: hidden, set: changeHidden }), [hidden, changeHidden])
  const BoardActions = useCallback(
    ({ children }: { children?: ReactNode }) => (barSlot ? createPortal(children, barSlot) : null),
    [barSlot],
  )

  if (loading || error || !arranged) {
    return (
      <div ref={shelfRootRef}>
        <PageStatus
          loading={loading || !arranged}
          error={error}
          errorMessage="Unable to load Discover shelves."
          loadingMessage="Loading Discover…"
        />
      </div>
    )
  }

  /* One bar for the whole page: zones as the view strip (same control Game
     Catalog uses), Surprise me as a one-press bar button, and the row settings behind the
     "N rows" summary when the server told us what the feed could contain. The
     bar renders even without settings — zones and Surprise me do not depend on
     them. */
  const bar = (
    <ContextBar
      {...zoneBar}
      summary={settingsRows.length ? `${visible.length} rows` : null}
      filterCount={hidden.length}
      filtersOnSummary
      filters={
        settingsRows.length ? (
          <DiscoverRowSettings
            rows={settingsRows}
            pins={pins}
            hidden={hidden}
            maxPins={maxPins}
            onTogglePin={togglePin}
            onToggleHidden={toggleHidden}
            onMovePin={movePin}
          />
        ) : null
      }
      actions={
        <>
          {isGuest ? null : <PlayNext />}
          <DiscoverSurprise />
          <span ref={setBarSlot} />
        </>
      }
    />
  )

  if (!visible.length) {
    return (
      <div ref={shelfRootRef}>
        {bar}
        <PageStatus emptyMessage="No Discover shelves to show yet." />
      </div>
    )
  }

  return (
    <div ref={shelfRootRef} className="od-discover-board">
      {panelWindowId() ? null : (
        <>
          {bar}
          {isGuest ? null : (
            <>
              <ContinueStrip />
              <UpNextStrip />
            </>
          )}
        </>
      )}
      <MemberBoard
        id="discover"
        label="Discover"
        noun="row"
        labels={Object.fromEntries(settingsRows.map((row) => [row.identifier, row.title]))}
        layout={layout}
        cards={false}
        lockable={false}
        menu
        Actions={isGuest ? undefined : BoardActions}
        hiddenPanels={hiddenPanels}
        lead={pins}
        onOrder={keepPinOrder}
        panels={Object.fromEntries(
          visible.map((section: any) => {
            const identifier = rowId(section)
            return [
              identifier,
              <DiscoverShelf
                key={identifier}
                section={section}
                isAdmin={isAdmin}
                showPlayStatus={Boolean(shellConfig.showPlayStatus)}
                enableDeleteOnDisk={Boolean(shellConfig.enableDeleteOnDisk)}
                pinned={pins.includes(identifier)}
                canPin={pins.length < maxPins}
                onTogglePin={maxPins ? togglePin : undefined}
                onHide={isGuest ? undefined : toggleHidden}
              />,
            ]
          }),
        )}
      />
    </div>
  )
}

/** "free_this_week" → "Free this week". Only used for a row we cannot name. */
export function prettifyIdentifier(identifier: any) {
  const words = String(identifier || '')
    .replace(/[_:-]+/g, ' ')
    .trim()
  if (!words) return t('Row')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

// Re-exported for the tests and callers that imported it from here before the
// shelf became its own component.
export { formatEventEnds }
