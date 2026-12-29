import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button, useShellConfig, useViewer } from '@oneirodex/ui'
import {
  checkCabinet,
  fetchArcadeGames,
  fetchAttract,
  keepLayout,
  type ArcadeCabinet,
  type ArcadeCheck,
  type ArcadeThing,
} from '../api/arcade'
import { askForTime } from '../api/household'
import {
  allRooms,
  boardFor,
  moveCabinet,
  nextChoice,
  settingFor,
  type BoardPage,
} from '../arcade/arcadeBoard'
import type { Arcade, ArcadeView } from '../arcade/arcadeScene'
import { ArcadeSettingsPanel } from '../arcade/ArcadeSettingsPanel'
import { CORE_NAMES, engineFor, rememberEngine } from '../arcade/engines'
import { loadSettings, saveSettings, type ArcadeSettings } from '../arcade/settings'
import { GameRoomPanel } from '../arcade/GameRoomPanel'
import { gunFor, rememberGun } from '../arcade/guns/kinds'
import { GunPicker } from '../arcade/GunPicker'
import { CheckList } from '../arcade/CheckList'
import type { DenAction } from '../arcade/den/den'
import { DenPanel } from '../arcade/den/DenPanel'
import { SHELF_GAMES } from '../arcade/den/things'
import { partyAction } from '../arcade/party/partyBoard'
import { PartyPanel } from '../arcade/party/PartyPanel'
import { useParty, usePartyWithPage } from '../arcade/party/useParty'
import { machineLine, NOBODY } from '../arcade/machineLine'
import { RoomGames } from '../arcade/RoomGames'
import { TouchPad } from '../arcade/TouchPad'
import { GAME_ROOM, useArcadeFloors, type ArcadeSource } from '../arcade/useArcadeFloors'
import { useArcadeScores } from '../arcade/useArcadeScores'
import { ContextBar } from '../chrome/ContextBar'
import { EmptyNote } from '../components/EmptyNote'
import { PageStatus } from '../components/PageStatus'
import './ArcadePage.css'

const SOURCES: { id: ArcadeSource; label: string }[] = [
  { id: 'mine', label: 'My arcade' },
  { id: 'all', label: 'Every game' },
  { id: 'arcade', label: 'Arcade games' },
  { id: 'console', label: 'Console games' },
]

/** The arcade: rooms of cabinets that run games from the library, on a screen or in a headset. */
export function ArcadePage() {
  const shell = useShellConfig()
  const [query] = useSearchParams()
  const canvas = useRef<HTMLCanvasElement>(null)
  const arcade = useRef<Arcade | null>(null)
  const [ready, setReady] = useState(false)
  const [problem, setProblem] = useState('')
  const [view, setView] = useState<ArcadeView>(NOBODY)
  const [settings, setSettings] = useState(loadSettings)
  const [headset, setHeadset] = useState(false)
  const [asked, setAsked] = useState('')
  const [typed, setTyped] = useState('')
  const [words, setWords] = useState('')
  const [floor, setFloor] = useState(0)
  const [goal, setGoal] = useState(-1)
  const [here, setHere] = useState<{ key: string; cabinets: ArcadeCabinet[] } | null>(null)
  const [board, setBoard] = useState<{ page: BoardPage; from: number }>({ page: 'main', from: 0 })
  const [checks, setChecks] = useState<{ uuid: string; checks: ArcadeCheck[] | null } | null>(null)

  const onChanged = useCallback((key: string, cabinets: ArcadeCabinet[]) => {
    arcade.current?.setCabinets(key, cabinets)
    setHere((now) => (now?.key === key ? { key, cabinets } : now))
  }, [])
  const onThings = useCallback(
    (key: string, things: ArcadeThing[]) => arcade.current?.setThings(key, things),
    [],
  )
  const { isGuest } = useViewer()
  const friends = useParty(arcade)
  const { party, visit, state: partyState, list: partyList } = friends
  const floors = useArcadeFloors(words, onChanged, onThings, visit)
  const { source, load, edit, loadThings, keepThings } = floors
  const plan = floors.floors[Math.min(floor, floors.floors.length - 1)]
  const at = Math.max(0, Math.min(floor, floors.floors.length - 1))
  const actions = useRef({
    board: (_action: string) => {},
    move: (_from: number, _to: number) => {},
  })

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setWords(typed.trim())
      setFloor(0)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [typed])

  const usable = Boolean(floors.halls?.player_ready)
  const { scores, news, keep: onScore } = useArcadeScores(usable)
  useEffect(() => {
    if (!usable) return undefined
    let gone = false
    import('../arcade/arcadeScene')
      .then(({ createArcade }) => {
        if (gone || !canvas.current) return
        arcade.current = createArcade(canvas.current, {
          settings: loadSettings(),
          onView: setView,
          onBoard: (action) => actions.current.board(action),
          onMove: (from, to) => actions.current.move(from, to),
          loadRoom: load,
          loadThings,
          onThings: (key, things) => {
            keepThings(key, things).catch((error: Error) => setProblem(error.message))
            party.things(key, things)
          },
          shelfGames: (platform, page) =>
            fetchArcadeGames({ kind: 'all', q: '', page, perPage: SHELF_GAMES, platform }),
          attract: fetchAttract,
          engineFor,
          gunFor,
          onScore,
          party,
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
  }, [usable, load, loadThings, keepThings, onScore, party])

  const change = useCallback((next: Partial<ArcadeSettings>) => {
    setSettings((now) => ({ ...now, ...next }))
  }, [])
  useEffect(() => {
    saveSettings(settings)
    arcade.current?.setSettings(settings)
  }, [settings])

  useEffect(() => {
    if (ready && scores) arcade.current?.setScores(scores)
  }, [ready, scores])

  // A link to one room: from the builder, or kept by somebody.
  const linked = query.get('room')
  const followed = useRef('')
  const { setSource } = floors
  const rooms = floors.rooms
  useEffect(() => {
    if (!linked || !rooms || followed.current === linked) return
    const room = rooms.find(({ id }) => String(id) === linked)
    followed.current = linked
    if (!room) return
    setSource('mine')
    setFloor([...new Set(rooms.map((item) => item.floor))].indexOf(room.floor))
    setGoal(rooms.filter((item) => item.floor === room.floor).indexOf(room))
  }, [linked, rooms, setSource])

  useEffect(() => {
    if (!ready || !floors.ready) return
    arcade.current?.setPlan(plan || { name: '', rooms: [] }, goal)
    // The place to go is used once; after that people walk.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, floors.ready, plan])

  const place = { source, words: visit ? visit.place.words : words }
  usePartyWithPage(friends, {
    ready: ready && floors.ready,
    view,
    settings,
    place,
    floors: floors.floors,
    floor: at,
    setFloor,
  })
  friends.heard.current = {
    room: (changed) => void floors.reload(changed).catch(() => {}),
    things(changed, things) {
      arcade.current?.setThings(changed, things)
      keepThings(changed, things).catch(() => {})
    },
  }

  const key = plan?.rooms[view.room]?.key || ''
  useEffect(() => {
    if (!key) {
      setHere(null)
      return undefined
    }
    let gone = false
    load(key).then(
      (cabinets) => !gone && setHere({ key, cabinets }),
      () => !gone && setHere({ key, cabinets: [] }),
    )
    return () => {
      gone = true
    }
  }, [key, load])

  function go(nextFloor: number, room: number) {
    setGoal(room)
    if (nextFloor === at) arcade.current?.goRoom(room)
    else setFloor(nextFloor)
  }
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
  function pick(next: string) {
    setSource(next as ArcadeSource)
    setFloor(0)
    setGoal(-1)
  }
  function check() {
    const uuid = view.game?.uuid
    if (!uuid) return
    setChecks({ uuid, checks: null })
    checkCabinet(uuid).then(
      (answer) => setChecks({ uuid, checks: answer.checks }),
      () =>
        setChecks({
          uuid,
          checks: [{ state: 'bad', title: 'The check did not work. Try again.', help: '' }],
        }),
    )
  }
  function editHere(edited: (cabinets: ArcadeCabinet[]) => ArcadeCabinet[]) {
    setProblem('')
    edit(key, edited).then(
      () => party.room(key),
      (error: Error) => setProblem(error.message),
    )
  }

  function keepRoom() {
    keepLayout(
      Number(key.split('|')[1]),
      plan?.rooms[view.room]?.name || '',
      arcade.current?.picture() || '',
    ).then(
      () => setAsked('Kept, with a picture. Find it under Build my arcade, Kept rooms.'),
      (error: Error) => setProblem(error.message),
    )
  }

  const mine = !visit && !isGuest && key.startsWith('room|')
  const sports = key === GAME_ROOM
  const cabinet =
    (here?.key === key && here.cabinets.find(({ spot }) => spot === view.at)) || undefined
  // The board in the arcade does what the page does, for people in a headset.
  actions.current = {
    move: (from, to) => editHere((cabinets) => moveCabinet(cabinets, from, to)),
    board(action) {
      const [what, first, second] = action.split(' ')
      const setting = settingFor(action, settings)
      if (setting) change(setting)
      else if (what === 'go') {
        go(Number(first), Number(second))
        setBoard({ page: 'main', from: 0 })
      } else if (what === 'den') arcade.current?.den(first as DenAction)
      else if (
        what === 'main' ||
        what === 'rooms' ||
        what === 'cabinet' ||
        what === 'thing' ||
        what === 'guns' ||
        (what === 'party' && !first)
      )
        setBoard({ page: what, from: 0 })
      else if (what === 'party') partyAction(friends, [first, second, action.split(' ')[3]], place)
      else if (what === 'rooms-on') setBoard((now) => ({ ...now, from: now.from + 10 }))
      else if (what === 'rooms-back')
        setBoard((now) => ({ ...now, from: Math.max(0, now.from - 10) }))
      else if (what === 'gun' && view.game) {
        rememberGun(view.game.uuid, first === 'none' ? '' : first)
        if (view.machine) arcade.current?.tryCore()
        setBoard({ page: 'guns', from: 0 })
      } else if (what === 'next-game') arcade.current?.otherGame(1)
      else if (what === 'check') {
        check()
        setBoard({ page: 'check', from: 0 })
      } else if (what === 'move') arcade.current?.startMove()
      else if (what === 'set' && cabinet)
        editHere((cabinets) =>
          cabinets.map((item) =>
            item.spot === cabinet.spot ? { ...item, ...nextChoice(item, first) } : item,
          ),
        )
      else if (what === 'vr') {
        if (view.inVr) void arcade.current?.exitVr()
        else enter()
      }
    },
  }
  const shownChecks = checks && checks.uuid === view.game?.uuid ? checks.checks : null
  useEffect(() => {
    if (!ready) return
    arcade.current?.setBoard(
      boardFor({
        ...board,
        roomsFrom: board.from,
        view,
        settings,
        headset,
        floors: floors.floors,
        floor: at,
        cabinet: mine && cabinet ? cabinet : null,
        checks: shownChecks,
        problem,
        party: { state: partyState, list: partyList },
      }),
    )
  }, [
    ready,
    board,
    view,
    settings,
    headset,
    floors.floors,
    at,
    mine,
    cabinet,
    shownChecks,
    problem,
    partyState,
    partyList,
  ])

  const on = view.machine !== null
  const empty =
    floors.ready &&
    !floors.floors.some(({ rooms }) => rooms.some(({ key: id }) => id !== GAME_ROOM))
  return (
    <>
      {shell.enableNewChrome ? (
        <ContextBar
          views={visit ? [] : SOURCES}
          activeView={source}
          onSelectView={pick}
          summary={floors.halls ? `${floors.halls.total} games` : null}
        />
      ) : null}
      <div className="od-more-page od-arcade">
        <PageStatus
          loading={!floors.ready && !floors.error}
          error={floors.error}
          errorMessage="Unable to load the arcade."
          loadingMessage="Opening the arcade…"
          onRetry={floors.retry}
        />
        {floors.halls && !floors.halls.player_ready ? (
          <EmptyNote>
            The arcade needs EmulatorJS, which is missing or switched off on this server. An admin
            can turn it on under Admin, Emulators.
          </EmptyNote>
        ) : null}
        {usable ? (
          <>
            <canvas
              ref={canvas}
              className="od-arcade__canvas"
              tabIndex={0}
              aria-label="Arcade. Drag to look, W A S D to walk. The buttons and the lists below do the same."
            />
            <p className="od-arcade__status" role="status">
              {ready ? machineLine(view) : problem ? '' : 'Building the arcade…'}
            </p>
            {problem ? <p role="alert">{problem}</p> : null}
            {ready ? (
              <div className="od-arcade__controls" role="group" aria-label="Cabinet">
                {view.den ? null : (
                  <Button
                    variant="primary"
                    disabled={!view.game || view.machine === 'time-up' || view.moving}
                    onClick={() => arcade.current?.coin()}
                  >
                    Insert coin
                  </Button>
                )}
                <Button
                  disabled={view.machine !== 'running'}
                  onClick={() => arcade.current?.start()}
                >
                  Start
                </Button>
                <Button disabled={!on && !view.play} onClick={() => arcade.current?.leave()}>
                  Leave the game
                </Button>
                {view.games > 1 ? (
                  <Button onClick={() => arcade.current?.otherGame(1)}>
                    Next game on this cabinet
                  </Button>
                ) : null}
                {on && view.cores.length > 1 && view.game ? (
                  <label>
                    Engine{' '}
                    <select
                      value={view.core}
                      onChange={(event) => {
                        rememberEngine(view.game!.uuid, event.target.value)
                        arcade.current?.tryCore(event.target.value)
                      }}
                    >
                      {view.cores.map((core) => (
                        <option key={core} value={core}>
                          {CORE_NAMES[core] || core}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {view.game && (!view.den || view.den.focus) ? (
                  <GunPicker
                    key={view.game.uuid}
                    game={view.game}
                    onChange={() => on && arcade.current?.tryCore()}
                  />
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
                {view.game && view.room >= 0 && !view.den && !sports ? (
                  <Button onClick={check}>Check this cabinet</Button>
                ) : null}
                {mine && cabinet && !on ? (
                  <Button
                    onClick={() =>
                      view.moving ? arcade.current?.endMove() : arcade.current?.startMove()
                    }
                  >
                    {view.moving ? 'Leave it here' : 'Move it'}
                  </Button>
                ) : null}
                {mine ? <Button onClick={keepRoom}>Keep a copy of this room</Button> : null}
                {headset ? (
                  <Button onClick={() => (view.inVr ? arcade.current?.exitVr() : enter())}>
                    {view.inVr ? 'Leave VR' : 'Enter VR'}
                  </Button>
                ) : null}
                {isGuest ? null : (
                  <Link
                    className="od-btn"
                    to={mine ? `/arcade/build?room=${key.split('|')[1]}` : '/arcade/build'}
                  >
                    Build my arcade
                  </Link>
                )}
                {asked ? <span role="status">{asked}</span> : null}
              </div>
            ) : null}
            {shownChecks ? <CheckList checks={shownChecks} /> : null}
            {on && view.machine !== 'failed' ? (
              <TouchPad onPress={(button, pressed) => arcade.current?.touch(button, pressed)} />
            ) : null}
            {ready && sports ? (
              <GameRoomPanel
                scores={scores}
                news={news}
                onPlay={(id) => {
                  arcade.current?.play(id)
                  canvas.current?.scrollIntoView?.({ block: 'nearest' })
                }}
                onShooter={(spot) => {
                  arcade.current?.visit(view.room, spot)
                  canvas.current?.focus()
                  canvas.current?.scrollIntoView?.({ block: 'nearest' })
                }}
              />
            ) : null}
            {ready && view.den ? <DenPanel den={view.den} act={arcade.current!.den} /> : null}
            {ready && !isGuest ? (
              <PartyPanel
                hook={friends}
                view={view}
                place={place}
                linked={Number(query.get('party')) || 0}
              />
            ) : null}
            <ArcadeSettingsPanel settings={settings} onChange={change} />
            <section aria-labelledby="od-arcade-games">
              <div className="od-arcade__finder">
                <h2 id="od-arcade-games">{plan?.rooms[view.room]?.name || 'Lobby'}</h2>
                <label>
                  Room{' '}
                  <select
                    value={`${at} ${view.room}`}
                    disabled={!ready}
                    onChange={(event) => {
                      const [nextFloor, room] = event.target.value.split(' ').map(Number)
                      go(nextFloor, room)
                    }}
                  >
                    <option value={`${at} -1`}>Lobby</option>
                    {allRooms(floors.floors).map((room) => (
                      <option
                        key={`${room.floor} ${room.room}`}
                        value={`${room.floor} ${room.room}`}
                      >
                        {floors.floors.length > 1 ? `${room.floorName}: ` : ''}
                        {room.name}
                      </option>
                    ))}
                  </select>
                </label>
                {source === 'mine' ? null : (
                  <label>
                    Find a game{' '}
                    <input
                      type="search"
                      value={typed}
                      onChange={(event) => setTyped(event.target.value)}
                    />
                  </label>
                )}
                {shell.enableNewChrome || visit ? null : (
                  <label>
                    Show{' '}
                    <select value={source} onChange={(event) => pick(event.target.value)}>
                      {SOURCES.map(({ id, label }) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              {empty ? (
                <EmptyNote>
                  {source === 'mine' ? (
                    <>
                      Your own arcade has no rooms yet. <Link to="/arcade/build">Build one</Link>:
                      choose the games, or let a room fill itself.
                    </>
                  ) : words ? (
                    'No game with that name fits a cabinet.'
                  ) : (
                    'No games for the cabinets yet. Arcade sets (.zip) in an Arcade library, and games of most older consoles, show up here.'
                  )}
                </EmptyNote>
              ) : null}
              {here && !here.cabinets.length && !view.den && !sports ? (
                <EmptyNote>No cabinets in this room yet.</EmptyNote>
              ) : null}
              <RoomGames
                ready={ready}
                view={view}
                cabinets={here?.cabinets || []}
                rooms={view.room < 0 && plan ? plan.rooms : []}
                onCabinet={(spot) => {
                  arcade.current?.visit(view.room, spot)
                  canvas.current?.focus()
                  canvas.current?.scrollIntoView?.({ block: 'nearest' })
                }}
                onRoom={(index) => go(at, index)}
              />
            </section>
          </>
        ) : null}
      </div>
    </>
  )
}
