import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, useShellConfig } from '@oneirodex/ui'
import { fetchArcadeGames, type ArcadeGames, type ArcadeKind } from '../api/arcade'
import { askForTime } from '../api/household'
import type { Arcade, ArcadeView } from '../arcade/arcadeScene'
import { ArcadeSettingsPanel } from '../arcade/ArcadeSettingsPanel'
import { CABINETS_PER_HALL } from '../arcade/layout'
import { loadSettings, saveSettings, type ArcadeSettings } from '../arcade/settings'
import { TouchPad } from '../arcade/TouchPad'
import { ContextBar } from '../chrome/ContextBar'
import { EmptyNote } from '../components/EmptyNote'
import { PageStatus } from '../components/PageStatus'
import './ArcadePage.css'

const NOBODY: ArcadeView = {
  at: -1,
  game: null,
  machine: null,
  message: '',
  core: '',
  cores: [],
  inVr: false,
}
const KINDS: { id: ArcadeKind; label: string }[] = [
  { id: 'all', label: 'Arcade and console games' },
  { id: 'arcade', label: 'Arcade games' },
  { id: 'console', label: 'Console games' },
]
const CORE_NAMES: Record<string, string> = {
  fbneo: 'FinalBurn Neo',
  mame2003_plus: 'MAME 2003-Plus',
  mame2003: 'MAME 2003',
}

/** What the machine at hand is doing, in a sentence. */
export function machineLine(view: ArcadeView) {
  if (!view.game) return 'Walk up to a cabinet, or choose a game below.'
  const { name } = view.game
  if (!view.machine) return `${name}. Insert a coin to play.`
  if (view.machine === 'loading') return `${name} is starting. ${view.message}`.trim()
  if (view.machine === 'failed') return `${name} did not start. ${view.message}`.trim()
  if (view.machine === 'time-up') return 'Your play time is up. The game is paused.'
  return `Playing ${name}.`
}

/** The arcade: a hall of cabinets that run games from the library, on a screen or in a headset. */
export function ArcadePage() {
  const shell = useShellConfig()
  const canvas = useRef<HTMLCanvasElement>(null)
  const arcade = useRef<Arcade | null>(null)
  const [ready, setReady] = useState(false)
  const [problem, setProblem] = useState('')
  const [view, setView] = useState<ArcadeView>(NOBODY)
  const [settings, setSettings] = useState(loadSettings)
  const [headset, setHeadset] = useState(false)
  const [asked, setAsked] = useState('')
  const [kind, setKind] = useState<ArcadeKind>('all')
  const [typed, setTyped] = useState('')
  const [words, setWords] = useState('')
  const [page, setPage] = useState(1)
  const [hall, setHall] = useState<ArcadeGames | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [retry, setRetry] = useState(0)
  const boardAction = useRef<(action: string) => void>(() => {})

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setWords(typed.trim())
      setPage(1)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [typed])

  useEffect(() => {
    const controller = new AbortController()
    setError(null)
    fetchArcadeGames(
      { kind, q: words, page, perPage: CABINETS_PER_HALL },
      { signal: controller.signal },
    ).then(
      (answer) => (page > answer.pages ? setPage(answer.pages) : setHall(answer)),
      (err) => {
        if (!controller.signal.aborted) setError(err)
      },
    )
    return () => controller.abort()
  }, [kind, words, page, retry])

  const usable = Boolean(hall?.player_ready)
  useEffect(() => {
    if (!usable) return undefined
    let gone = false
    import('../arcade/arcadeScene')
      .then(({ createArcade }) => {
        if (gone || !canvas.current) return
        arcade.current = createArcade(canvas.current, {
          settings: loadSettings(),
          onView: setView,
          onBoard: (action) => boardAction.current(action),
          onGraphicsLost: () =>
            setProblem('The graphics stopped. Reload the page to open the arcade again.'),
        })
        setReady(true)
      })
      .catch(() => {
        if (!gone) setProblem('This browser could not open the 3D arcade.')
      })
    navigator.xr?.isSessionSupported('immersive-vr').then(
      (supported) => !gone && setHeadset(supported),
      () => {},
    )
    return () => {
      gone = true
      setReady(false)
      arcade.current?.dispose()
      arcade.current = null
    }
  }, [usable])

  const change = useCallback((next: Partial<ArcadeSettings>) => {
    setSettings((now) => ({ ...now, ...next }))
  }, [])
  useEffect(() => {
    saveSettings(settings)
    arcade.current?.setSettings(settings)
  }, [settings])

  const games = useMemo(() => hall?.games || [], [hall])
  useEffect(() => {
    if (ready) arcade.current?.setGames(games)
  }, [ready, games])

  function enter() {
    setProblem('')
    arcade.current
      ?.enterVr()
      .catch(() =>
        setProblem(
          'The headset session could not start. Check the headset and the browser permission, then try again.',
        ),
      )
  }
  function pickKind(next: string) {
    setKind(next as ArcadeKind)
    setPage(1)
  }

  // The board in the hall does what the page does, for people in a headset.
  boardAction.current = (action) => {
    if (action === 'next') setPage((now) => now + 1)
    else if (action === 'previous') setPage((now) => Math.max(1, now - 1))
    else if (action === 'kind')
      pickKind(KINDS[(KINDS.findIndex(({ id }) => id === kind) + 1) % KINDS.length].id)
    else if (action === 'move') change({ move: settings.move === 'walk' ? 'teleport' : 'walk' })
    else if (action === 'turn') change({ turn: settings.turn === 'snap' ? 'smooth' : 'snap' })
    else if (action === 'taller') change({ height: Math.min(0.5, settings.height + 0.05) })
    else if (action === 'shorter') change({ height: Math.max(-0.5, settings.height - 0.05) })
    else if (action === 'seated') change({ seated: !settings.seated })
    else if (action === 'vr') {
      if (view.inVr) void arcade.current?.exitVr()
      else enter()
    }
  }
  useEffect(() => {
    if (!ready || !hall) return
    arcade.current?.setBoard({
      title: 'Welcome to the arcade',
      lines: [
        `${hall.total} games, hall ${hall.page} of ${hall.pages}`,
        view.inVr
          ? 'Squeeze the grip to take a coin. Drop it in the slot.'
          : 'Click a cabinet to walk up to it. Click again for a coin.',
        view.inVr
          ? 'Press the left stick to start, the right stick to leave.'
          : 'Arrows and Z, X, A, S play. 5 is a coin, 1 starts, Esc leaves.',
      ],
      buttons: [
        { label: 'Previous hall', action: 'previous', disabled: hall.page <= 1 },
        { label: 'Next hall', action: 'next', disabled: hall.page >= hall.pages },
        { label: KINDS.find(({ id }) => id === kind)?.label || '', action: 'kind' },
        { label: settings.move === 'walk' ? 'Moving: walk' : 'Moving: teleport', action: 'move' },
        { label: settings.turn === 'snap' ? 'Turning: steps' : 'Turning: smooth', action: 'turn' },
        { label: settings.seated ? 'Sitting' : 'Standing', action: 'seated' },
        { label: 'Lower eyes', action: 'shorter', disabled: settings.height <= -0.5 },
        { label: 'Raise eyes', action: 'taller', disabled: settings.height >= 0.5 },
        ...(headset ? [{ label: view.inVr ? 'Leave VR' : 'Enter VR', action: 'vr' }] : []),
      ],
    })
  }, [ready, hall, kind, settings, view.inVr, headset])

  const on = view.machine !== null
  return (
    <>
      {shell.enableNewChrome ? (
        <ContextBar
          views={KINDS}
          activeView={kind}
          onSelectView={pickKind}
          summary={hall ? `${hall.total} games` : null}
        />
      ) : null}
      <div className="od-more-page od-arcade">
        <PageStatus
          loading={!hall && !error}
          error={error}
          errorMessage="Unable to load the arcade."
          loadingMessage="Opening the arcade…"
          onRetry={() => setRetry((n) => n + 1)}
        />
        {hall && !hall.player_ready ? (
          <EmptyNote>
            The arcade needs EmulatorJS, which is missing or switched off on this server. An admin
            can turn it on under browser play in the settings.
          </EmptyNote>
        ) : null}
        {usable ? (
          <>
            <canvas
              ref={canvas}
              className="od-arcade__canvas"
              tabIndex={0}
              aria-label="Arcade hall. Drag to look, W A S D to walk. The buttons and the list below do the same."
            />
            <p className="od-arcade__status" role="status">
              {ready ? machineLine(view) : problem ? '' : 'Building the arcade…'}
            </p>
            {problem ? <p role="alert">{problem}</p> : null}
            {ready ? (
              <div className="od-arcade__controls" role="group" aria-label="Cabinet">
                <Button
                  variant="primary"
                  disabled={!view.game || view.machine === 'time-up'}
                  onClick={() => arcade.current?.coin()}
                >
                  Insert coin
                </Button>
                <Button
                  disabled={view.machine !== 'running'}
                  onClick={() => arcade.current?.start()}
                >
                  Start
                </Button>
                <Button disabled={!on} onClick={() => arcade.current?.leave()}>
                  Leave the game
                </Button>
                {on && view.cores.length > 1 ? (
                  <label>
                    Engine{' '}
                    <select
                      value={view.core}
                      onChange={(event) => arcade.current?.tryCore(event.target.value)}
                    >
                      {view.cores.map((core) => (
                        <option key={core} value={core}>
                          {CORE_NAMES[core] || core}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {view.machine === 'time-up' ? (
                  <Button
                    onClick={() =>
                      askForTime(30, '').then(
                        () => setAsked('You asked for 30 more minutes.'),
                        () => setAsked('That did not work. Try again in a moment.'),
                      )
                    }
                  >
                    Ask for 30 more minutes
                  </Button>
                ) : null}
                {headset ? (
                  <Button onClick={() => (view.inVr ? arcade.current?.exitVr() : enter())}>
                    {view.inVr ? 'Leave VR' : 'Enter VR'}
                  </Button>
                ) : null}
                {asked ? <span role="status">{asked}</span> : null}
              </div>
            ) : null}
            {on && view.machine !== 'failed' ? (
              <TouchPad onPress={(button, pressed) => arcade.current?.touch(button, pressed)} />
            ) : null}
            <ArcadeSettingsPanel settings={settings} onChange={change} />
            <section aria-labelledby="od-arcade-games">
              <div className="od-arcade__finder">
                <h2 id="od-arcade-games">In this hall</h2>
                <label>
                  Find a game
                  <input
                    type="search"
                    value={typed}
                    onChange={(event) => {
                      setTyped(event.target.value)
                    }}
                  />
                </label>
                {shell.enableNewChrome ? null : (
                  <label>
                    Show
                    <select value={kind} onChange={(event) => pickKind(event.target.value)}>
                      {KINDS.map(({ id, label }) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              {hall && !hall.games.length ? (
                <EmptyNote>
                  {words
                    ? 'No game with that name fits a cabinet.'
                    : 'No games for the cabinets yet. Arcade sets (.zip) in an Arcade library, and games of most older consoles, show up here.'}
                </EmptyNote>
              ) : null}
              <ul className="od-arcade__games">
                {games.map((game, index) => (
                  <li key={game.uuid}>
                    <button
                      type="button"
                      className="od-cbtn"
                      aria-pressed={view.at === index}
                      disabled={!ready}
                      onClick={() => {
                        arcade.current?.approach(index)
                        canvas.current?.focus()
                        canvas.current?.scrollIntoView?.({ block: 'nearest' })
                      }}
                    >
                      {game.name}
                    </button>
                  </li>
                ))}
              </ul>
              {hall && hall.pages > 1 ? (
                <nav className="od-arcade__pages" aria-label="Halls">
                  <Button disabled={hall.page <= 1} onClick={() => setPage(hall.page - 1)}>
                    Previous hall
                  </Button>
                  <span>
                    Hall {hall.page} of {hall.pages}
                  </span>
                  <Button disabled={hall.page >= hall.pages} onClick={() => setPage(hall.page + 1)}>
                    Next hall
                  </Button>
                </nav>
              ) : null}
            </section>
          </>
        ) : null}
      </div>
    </>
  )
}
