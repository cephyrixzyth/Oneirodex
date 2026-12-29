import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useShellConfig } from '@oneirodex/ui'
import { initiateGameDownload } from '../../api/downloads'
import { queueClientCommand } from '../../api/clientCommands'
import { SocialCompanionDock } from '../../components/SocialCompanionDock'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { PageStatus } from '../../components/PageStatus'
import { coverUrl } from '../../utils/coverUrl'
import { devicePlayHref } from '../../utils/deviceCores'
import { isThinSeat } from '../../utils/seatMode'
import { showToast } from '../../utils/toast'
import { playMenuSound } from '../../utils/menuSounds'
import { hushMenu, nameOf, speakMenu } from '../../utils/speakMenu'
import { useGameMusic } from '../../utils/gameMusic'
import { idleCoversPage } from '../../onei/idleState'
import { attractUrl, refuseOnThinSeat } from './bpSeat'
import { letterJump, typed } from './bpData'
import { BpHero } from './BpHero'
import { useBpGuide } from './useBpGuide'
import { isFiltered, readBpView, saveBpView, viewTitle, type BpView } from './bpView'
import { BpRowStrip } from './BpRowStrip'
import { BpShelf, gameDetailsUrl } from './BpShelf'
import {
  BpControllerMap,
  BpGuide,
  BpKeyboard,
  BpLegend,
  SEARCH_COLS,
  SEARCH_KEYS,
  type GuideItem,
} from './BpOverlays'
import {
  BP_LOOKS,
  countColumns,
  nextBpLook,
  readBpLook,
  saveBpLook,
  showsOneRow,
  steer,
} from './bpLooks'
import { BP_TABS, type BpAction, type BpGame, type BpTab } from './bpTypes'
import { keyAction, useBpGamepad } from './useBpGamepad'
import { BpClock } from './BpClock'
import { useBpRows } from './useBpRows'
import './BigPicturePage.css'
import './bpLooks.css'

const DEFAULT_PER_PAGE = 48

type Zone = 'tabs' | 'rows' | 'keys'
interface Focus {
  zone: Zone
  rowId: string
  col: number
  tab: number
  key: number
}

export function BigPicturePage() {
  const navigate = useNavigate()
  const shellConfig = useShellConfig()
  const isChild = String(shellConfig.role || '').toLowerCase() === 'child'
  const perPage = Number(shellConfig.perPage) || DEFAULT_PER_PAGE
  const thinSeat = isThinSeat()
  useDocumentTitle('Big Picture')

  const [tab, setTab] = useState<BpTab>('home')
  const [retry, setRetry] = useState(0)
  const [look, setLook] = useState(readBpLook)
  const oneRow = showsOneRow(look)
  const [focus, setFocus] = useState<Focus>({
    zone: 'rows',
    rowId: 'recent',
    col: 0,
    tab: 0,
    key: 0,
  })
  const [view, setViewState] = useState(readBpView)
  const setView = (next: BpView) => {
    setViewState(next)
    saveBpView(next)
  }
  const [mapOpen, setMapOpen] = useState(false)
  // Default closed so /api/activity/stream is not held open on enter (SSE gate).
  const [socialOpen, setSocialOpen] = useState(false)
  const [lastGame, setLastGame] = useState<BpGame | null>(null)

  const data = useBpRows(tab, perPage, retry, view)
  const { rows } = data
  const elements = useRef(new Map<string, HTMLElement>())
  const colMemory = useRef(new Map<string, number>())
  const interacted = useRef(false)
  const register = (key: string, element: HTMLElement | null) => {
    if (element) elements.current.set(key, element)
    else elements.current.delete(key)
  }

  // Land on the requested (or first) Recently added title once it loads.
  useEffect(() => {
    if (data.loading || data.libraryEmpty) return
    setFocus((f) => ({ ...f, zone: 'rows', rowId: 'recent', col: data.initialIndex }))
  }, [data.loading, data.libraryEmpty, data.initialIndex])

  // Continue playing arrives after the library; start there if nobody has moved yet.
  const firstRowId = rows[0]?.id || ''
  useEffect(() => {
    if (interacted.current || tab !== 'home' || firstRowId !== 'continue') return
    if (new URLSearchParams(window.location.search).get('game')) return
    setFocus((f) => (f.zone === 'rows' ? { ...f, rowId: 'continue', col: 0 } : f))
  }, [firstRowId, tab])

  const rowIndex = Math.max(
    0,
    rows.findIndex((row) => row.id === focus.rowId),
  )
  const row = rows[rowIndex] || null
  const rowLength = row ? (row.kind === 'system' ? row.systems?.length || 0 : row.games.length) : 0
  const col = Math.min(focus.col, Math.max(0, rowLength - 1))
  const onSystemRow = focus.zone === 'rows' && row?.kind === 'system'
  const focusedGame =
    focus.zone === 'rows' && row && row.kind !== 'system' ? row.games[col] || null : null
  const focusedSystem = onSystemRow ? row?.systems?.[col] || null : null

  useEffect(() => {
    if (focusedGame) setLastGame(focusedGame)
  }, [focusedGame])
  const searchLead = tab === 'search' && rows[0] ? rows[0].games[0] || null : null
  const heroGame = focusedSystem ? null : focusedGame || searchLead || lastGame

  // Rest on a game for a moment and its own music starts, where that is on.
  useGameMusic(heroGame?.uuid, 2000)

  const guideItems: GuideItem[] = [
    ...(heroGame && !thinSeat && devicePlayHref(heroGame)
      ? [{ id: 'play', label: '▶ Play here', detail: heroGame.name }]
      : []),
    { id: 'surprise', label: 'Surprise me', detail: 'A pick from your taste' },
    ...(thinSeat ? [] : [{ id: 'downloads', label: 'Downloads' }]),
    {
      id: 'view',
      label: 'Sort and filter',
      detail: viewTitle(view) || 'Everything',
    },
    { id: 'dock', label: socialOpen ? 'Hide friends' : 'Friends' },
    { id: 'friends', label: 'Send a message', detail: 'Ready-made replies' },
    { id: 'look', label: 'Look', detail: BP_LOOKS.find((entry) => entry.id === look)?.label },
    { id: 'sound', label: 'Sound and idle picture' },
    { id: 'wake', label: 'Turn on the PC or TV' },
    { id: 'attract', label: 'Attract mode' },
    { id: 'controls', label: 'Controller map' },
    { id: 'exit', label: 'Exit Big Picture' },
  ]

  const guide = useBpGuide({
    mainItems: guideItems,
    view,
    setView,
    onMain: (id) => {
      if (id === 'look') {
        // The Guide stays open so each press shows the next look behind it.
        const next = nextBpLook(look)
        setLook(next)
        saveBpLook(next)
        return true
      }
      if (id === 'play' && heroGame) window.location.href = devicePlayHref(heroGame) || ''
      else if (id === 'downloads') navigate('/downloads')
      else if (id === 'dock') setSocialOpen((open) => !open)
      else if (id === 'attract') window.location.href = attractUrl(heroGame?.uuid)
      else if (id === 'controls') setMapOpen(true)
      else if (id === 'exit') navigate('/library')
      else if (id === 'surprise') {
        void data.surpriseMe().then((picked) => {
          if (!picked) return
          if (isFiltered(view)) setView({ ...view, only: [], saved: null })
          setTab('home')
          setFocus((f) => ({ ...f, zone: 'rows', tab: 0, rowId: 'surprise', col: 0 }))
        })
      }
      return false
    },
  })

  // Move real DOM focus only when the logical focus moves, so typing in the
  // friends dock or voice lobby is never pulled back to a tile.
  const domKey = guide.open
    ? `guide:${guide.index}`
    : mapOpen
      ? ''
      : focus.zone === 'tabs'
        ? `tab:${focus.tab}`
        : focus.zone === 'keys'
          ? `key:${focus.key}`
          : row
            ? `${row.id}:${col}`
            : ''
  const mainRef = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const element = domKey ? elements.current.get(domKey) : undefined
    if (!element) {
      // Nothing to land on (an empty or loading tab): keep keys reaching the
      // shell instead of letting focus fall to <body>.
      const main = mainRef.current
      if (main && !main.contains(document.activeElement)) main.focus({ preventScroll: true })
      return
    }
    speakMenu(nameOf(element))
    if (document.activeElement === element) return
    element.focus({ preventScroll: true })
    element.scrollIntoView?.({
      behavior: 'smooth',
      block: oneRow ? 'center' : 'nearest',
      inline: 'center',
    })
  }, [domKey, rows.length, rowLength, tab, oneRow])

  useEffect(() => hushMenu, [])

  const requestDownload = async (uuid: string) => {
    if (isChild || refuseOnThinSeat()) return
    try {
      await initiateGameDownload(uuid)
      navigate('/downloads')
    } catch (error: unknown) {
      showToast(error instanceof Error ? error.message : 'Unable to start this download.', 'error')
    }
  }

  const requestInstall = (uuid: string) => {
    if (isChild) return
    void queueClientCommand(uuid, 'install').then(
      () => showToast('Install queued for companion', 'success'),
      () => showToast('Could not queue the install. Try again.', 'error'),
    )
  }

  const goToRow = (index: number) => {
    const target = rows[index]
    if (!target) return
    if (row) colMemory.current.set(row.id, col)
    let nextCol = colMemory.current.get(target.id) ?? 0
    if (target.kind === 'system') {
      nextCol = Math.max(
        0,
        (target.systems || []).findIndex((s) => s.key === data.systemKey),
      )
    }
    setFocus((f) => ({ ...f, zone: 'rows', rowId: target.id, col: nextCol }))
  }

  const setCol = (nextCol: number) => {
    if (!row) return
    const clamped = Math.max(0, Math.min(rowLength - 1, nextCol))
    setFocus((f) => ({ ...f, zone: 'rows', rowId: row.id, col: clamped }))
    if (row.kind === 'system' && row.systems?.[clamped]) data.setSystemKey(row.systems[clamped].key)
  }

  const switchTab = (index: number) => {
    const wrapped = (index + BP_TABS.length) % BP_TABS.length
    if (row) colMemory.current.set(row.id, col)
    setTab(BP_TABS[wrapped].id)
    setFocus((f) => ({
      ...f,
      tab: wrapped,
      rowId: '',
      col: 0,
      zone: f.zone === 'tabs' ? 'tabs' : BP_TABS[wrapped].id === 'search' ? 'keys' : 'rows',
    }))
  }

  const pressKey = (key: string) => data.setQuery((q) => typed(q, key))

  const leaveRows = () => {
    if (row) colMemory.current.set(row.id, col)
    setFocus((f) => ({ ...f, zone: tab === 'search' ? 'keys' : 'tabs' }))
  }

  const moveInRows = async (move: NonNullable<ReturnType<typeof steer>>) => {
    if (move.kind === 'leave') return leaveRows()
    if (move.kind === 'row') return goToRow(move.to)
    if (move.to >= rowLength && row?.id === 'recent' && row.nextPage) {
      const first = await data.loadMoreRecent()
      if (first >= 0) setFocus((f) => ({ ...f, rowId: 'recent', col: first }))
      return
    }
    setCol(move.to)
  }

  const rowsAction = async (action: BpAction) => {
    if (!row) {
      if (action === 'up' || action === 'back') leaveRows()
      return
    }
    const move = steer(look, action, {
      rowIndex,
      col,
      length: rowLength,
      columns: countColumns((i) => elements.current.get(`${row.id}:${i}`), rowLength),
      hasMore: row.id === 'recent' && !!row.nextPage,
    })
    if (move) return moveInRows(move)
    switch (action) {
      case 'first':
        return setCol(0)
      case 'last':
        return setCol(rowLength - 1)
      case 'prevLetter':
      case 'nextLetter':
        if (row.kind !== 'system')
          setCol(letterJump(row.games, col, action === 'nextLetter' ? 1 : -1))
        return
      case 'confirm':
        if (row.kind === 'system') {
          const system = row.systems?.[col]
          if (system) data.setSystemKey(system.key)
          return goToRow(rowIndex + 1)
        }
        if (focusedGame) navigate(gameDetailsUrl(focusedGame.uuid))
        return
      case 'download':
        if (focusedGame) void requestDownload(focusedGame.uuid)
        return
      case 'back':
        if (tab === 'systems' && rowIndex > 0) return goToRow(0)
        colMemory.current.set(row.id, col)
        return setFocus((f) => ({ ...f, zone: 'tabs' }))
      default:
    }
  }

  const keysAction = (action: BpAction) => {
    const total = SEARCH_KEYS.length
    const k = focus.key
    const move = (next: number) => setFocus((f) => ({ ...f, key: next }))
    if (action === 'left') move(Math.max(0, k - 1))
    else if (action === 'right') move(Math.min(total - 1, k + 1))
    else if (action === 'up') {
      if (k < SEARCH_COLS) setFocus((f) => ({ ...f, zone: 'tabs' }))
      else move(k - SEARCH_COLS)
    } else if (action === 'down') {
      if (k + SEARCH_COLS < total) move(k + SEARCH_COLS)
      else if (rows.length) goToRow(0)
    } else if (action === 'confirm') pressKey(SEARCH_KEYS[k])
    else if (action === 'back') setFocus((f) => ({ ...f, zone: 'tabs' }))
  }

  const onAction = (action: BpAction) => {
    if (idleCoversPage()) return
    interacted.current = true
    if (mapOpen) {
      if (action === 'back' || action === 'confirm' || action === 'controls') setMapOpen(false)
      return
    }
    if (guide.open) return guide.act(action)
    if (action === 'guide') return guide.show('main')
    if (action === 'filter') return guide.show('view')
    playMenuSound(action === 'confirm' ? 'select' : action === 'back' ? 'back' : 'move')
    if (action === 'controls') return setMapOpen(true)
    if (action === 'friends') return setSocialOpen((open) => !open)
    if (action === 'prevTab') return switchTab(focus.tab - 1)
    if (action === 'nextTab') return switchTab(focus.tab + 1)
    if (focus.zone === 'tabs') {
      if (action === 'left') switchTab(focus.tab - 1)
      else if (action === 'right') switchTab(focus.tab + 1)
      else if (action === 'down' || action === 'confirm') {
        if (tab === 'search') setFocus((f) => ({ ...f, zone: 'keys' }))
        else goToRow(0)
      }
      return
    }
    if (focus.zone === 'keys') return keysAction(action)
    void rowsAction(action)
  }

  useBpGamepad(onAction)

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)
      return
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (focus.zone === 'keys' && !guide.open && !mapOpen) {
      if (event.key.length === 1 && event.key !== '?') {
        event.preventDefault()
        pressKey(event.key === ' ' ? 'space' : event.key.toLowerCase())
        return
      }
      if (event.key === 'Backspace') {
        event.preventDefault()
        pressKey('del')
        return
      }
    }
    const action = keyAction(event)
    if (!action) return
    // Let Enter and Space activate a real button the mouse or Tab focused.
    if (
      action === 'confirm' &&
      event.target instanceof HTMLButtonElement &&
      focus.zone !== 'keys' &&
      !guide.open
    ) {
      if (!event.target.closest('.od-bp__row')) return
    }
    event.preventDefault()
    onAction(action)
  }

  let heroTitle = 'No games'
  if (data.loading) heroTitle = 'Loading…'
  else if (heroGame) heroTitle = heroGame.name || 'Untitled'

  const legendMode = guide.open
    ? 'guide'
    : focus.zone === 'tabs'
      ? 'tabs'
      : focus.zone === 'keys'
        ? 'keys'
        : onSystemRow
          ? 'system'
          : tab === 'systems'
            ? 'az'
            : 'rows'

  const backdrop = heroGame?.cover_url ? coverUrl(heroGame.cover_url) : ''

  return (
    <main
      id="main-content"
      ref={mainRef}
      tabIndex={-1}
      className={`od-bp od-bp--${look}${isChild ? ' od-bp--kid' : ''}`}
      onKeyDown={onKeyDown}
    >
      {backdrop ? (
        <div className="od-bp__backdrop" aria-hidden="true">
          <img src={backdrop} alt="" />
        </div>
      ) : null}
      <header className="od-bp__header">
        <h1 className="visually-hidden">Big Picture</h1>
        <div className="od-bp__tabs" role="tablist" aria-label="Big Picture sections">
          {BP_TABS.map((entry, i) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              className={`od-bp__tab${tab === entry.id ? ' is-active' : ''}${
                focus.zone === 'tabs' && focus.tab === i ? ' is-focused' : ''
              }`}
              ref={(element) => register(`tab:${i}`, element)}
              aria-selected={tab === entry.id}
              tabIndex={focus.zone === 'tabs' && focus.tab === i ? 0 : -1}
              onClick={() => {
                interacted.current = true
                switchTab(i)
              }}
            >
              {entry.label}
            </button>
          ))}
        </div>
        <div className="od-bp__header-actions">
          {isChild ? <span className="od-bp__kid-tag">Kid mode</span> : null}
          <button
            type="button"
            className="od-bp__link"
            aria-pressed={socialOpen}
            title="Toggle friends companion (Y)"
            onClick={() => setSocialOpen((value) => !value)}
          >
            Friends
          </button>
          <button
            type="button"
            className="od-bp__link"
            title="Guide (Menu)"
            onClick={() => onAction('guide')}
          >
            Guide
          </button>
          <BpClock />
          <a className="od-bp__exit" href="/library">
            Exit
          </a>
        </div>
      </header>

      {data.error ? (
        <PageStatus
          error={data.error}
          errorMessage="Unable to load Big Picture."
          onRetry={() => setRetry((n) => n + 1)}
          retryLabel="Retry"
          className="od-bp__alert"
        />
      ) : null}

      {!data.error ? (
        <BpHero
          game={heroGame}
          system={focusedSystem}
          title={heroTitle}
          art={look === 'wheel' ? backdrop : ''}
          thinSeat={thinSeat}
          isChild={isChild}
          onDownload={(uuid) => void requestDownload(uuid)}
          onInstall={requestInstall}
        />
      ) : null}

      {!data.error ? (
        <div className="od-bp__shelves">
          {tab === 'search' ? (
            <BpKeyboard
              query={data.query}
              index={focus.key}
              focused={focus.zone === 'keys'}
              onKey={(key) => {
                setFocus((f) => ({ ...f, zone: 'keys', key: SEARCH_KEYS.indexOf(key) }))
                pressKey(key)
              }}
              register={register}
            />
          ) : null}
          {data.loading && tab === 'home' ? (
            <PageStatus loading loadingMessage="Loading games…" className="od-bp__empty" />
          ) : null}
          {tab === 'home' && data.libraryEmpty && !rows.length ? (
            <PageStatus
              emptyMessage={
                isFiltered(view)
                  ? 'No games fit that filter. Press S or the left stick to change it.'
                  : 'No games in your library yet.'
              }
              className="od-bp__empty"
            />
          ) : null}
          {tab !== 'home' && tab !== 'search' && data.tabLoading && !rows.length ? (
            <PageStatus loading loadingMessage="Loading…" className="od-bp__empty" />
          ) : null}
          {tab === 'search' && data.query.trim() && !rows.length ? (
            <p className="od-bp__empty-note">No matches yet.</p>
          ) : null}
          {oneRow ? <BpRowStrip rows={rows} current={rowIndex} onPick={goToRow} /> : null}
          {rows.map((entry, i) =>
            oneRow && i !== rowIndex ? null : (
              <BpShelf
                key={entry.id}
                row={oneRow && entry.kind === 'large' ? { ...entry, kind: 'tall' } : entry}
                rowIndex={i}
                focusCol={focus.zone === 'rows' && i === rowIndex ? col : -1}
                register={register}
                loadingMore={entry.id === 'recent' && data.loadingMore}
                onFocusTile={(r, c) => {
                  const target = rows[r]
                  if (!target) return
                  setFocus((f) =>
                    f.zone === 'rows' && f.rowId === target.id && f.col === c
                      ? f
                      : { ...f, zone: 'rows', rowId: target.id, col: c },
                  )
                  if (target.kind === 'system' && target.systems?.[c]) {
                    data.setSystemKey(target.systems[c].key)
                  }
                }}
              />
            ),
          )}
        </div>
      ) : null}

      <BpLegend mode={legendMode} kid={isChild || thinSeat} onAction={onAction} />

      {guide.open ? (
        <BpGuide
          title={guide.title}
          items={guide.items}
          index={guide.index}
          subtitle={guide.subtitle || (heroGame?.name ? `On ${heroGame.name}` : 'Big Picture')}
          onPick={guide.pick}
          register={register}
        />
      ) : null}
      {mapOpen ? <BpControllerMap onClose={() => setMapOpen(false)} /> : null}

      <SocialCompanionDock
        mode="big-picture"
        hideLauncher
        gameUuid={heroGame?.uuid || ''}
        open={socialOpen}
        onOpenChange={setSocialOpen}
        enableActivity={shellConfig.enableActivity !== false}
      />
    </main>
  )
}
