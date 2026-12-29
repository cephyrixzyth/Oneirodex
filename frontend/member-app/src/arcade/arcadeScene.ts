import { prefersLessMotion } from '@oneirodex/ui'
import * as THREE from 'three'
import {
  arcadeFileUrl,
  type ArcadeAttract,
  type ArcadeCabinet,
  type ArcadeChannel,
  type ArcadeGame,
  type ArcadeRule,
  type ArcadeScores,
  type ArcadeThing,
  type Look,
  type Paper,
} from '../api/arcade'
import { createObservatoryLighting } from '../pages/roomLighting'
import { createRoomPost, roomPixelRatio, type RoomQuality } from '../pages/roomPost'
import { createAttract } from './attract'
import { openCabinet, type CabinetPlayer, type PlayerState } from './cabinetPlayer'
import { createCabinetRoom, type CabinetRoom, type Face } from './cabinetRoom'
import { createDen, type Den, type DenAction, type DenExtra, type DenView } from './den/den'
import type { Song } from './den/musicPlayer'
import { feastOf, seasonOf } from './festive'
import { buildBoard, disposeTree, type BoardButton } from './hall'
import { createGames, GAMES_BOARD, GAMES_DEPTH, SHOOTER_SPOTS, type Games } from './games/play'
import { createTrophies, NO_SCORES } from './games/trophies'
import type { GameId, GameView } from './games/types'
import { createGuns, type GunScreen } from './guns/guns'
import { createHands } from './hands'
import { openHouse } from './house'
import { GALLERY, isHouse, NIGHT_SHIFT, PRACTICE } from './houseGames'
import {
  BOARD,
  cabinetSpots,
  createRow,
  DEN_BOARD,
  DEN_DEPTH,
  entry,
  isFree,
  HALL,
  LOBBY_BOARD,
  nearestCabinet,
  playSpot,
  PRACTICE_SPOT,
  START,
  type Block,
  type Spot,
} from './layout'
import { ROOM_LOOKS } from './looks'
import {
  createPacer,
  createPanel,
  createPresses,
  PAD,
  PLAY_KEYS,
  readGamepad,
  readHands,
} from './pads'
import { createFriendsRoom, type FriendsRoom } from './party/friendsRoom'
import type { Along, Playing, Pose } from './party/messages'
import type { Party } from './party/party'
import { createRoomExtras, type RoomExtras } from './roomExtras'
import { createRoomSound } from './roomSound'
import { CALM_MOOD, createRules } from './ruleEngine'
import { rememberSlow, wasSlow, type ArcadeSettings } from './settings'
import { createSky } from './sky'
import { createTools } from './tools'
import { createViewer } from './viewer'

const ARCADE_PLATFORMS = ['ARCADE', 'NEOGEO']
const PLAY_FOV = 42

/**
 * How wide to look at a machine: half of what has to fit across is the screen
 * and a little of the cabinet. A tall phone picture needs a wider view, or the
 * sides of the screen fall off.
 */
export function playFov(aspect: number, width = 0.6, away = 0.88) {
  const needed = THREE.MathUtils.radToDeg(2 * Math.atan((width / 2 + 0.06) / away / aspect))
  return Math.min(95, Math.max(PLAY_FOV, needed))
}

/** The same on a tall phone, where the sides would fall off. */
export function wideEnough(fov: number, aspect: number) {
  if (aspect >= 1.2) return fov
  const half = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * (1.2 / aspect)
  return Math.min(95, THREE.MathUtils.radToDeg(2 * Math.atan(half)))
}

export interface PlannedRoom {
  key: string
  name: string
  look: Look
  /** A living room with consoles, or the game room, in place of a hall of cabinets. */
  kind?: 'hall' | 'den' | 'games'
  paper?: Paper
  flicker?: boolean
  musicUrl?: string
}
/** One floor: a lobby, and rooms in a row behind it. */
export interface ArcadePlan {
  /** Set in a friend's arcade, whose rooms can have the same keys. */
  visit?: number
  name: string
  rooms: PlannedRoom[]
  /** What the stairs in the lobby lead to; empty for none. */
  up?: string
  down?: string
}

export interface ArcadeView {
  /** The room somebody is in; -1 is the lobby. */
  room: number
  /** The spot of the cabinet somebody stands at, or -1. */
  at: number
  game: ArcadeGame | null
  /** How many games that cabinet holds, and which one is on. */
  games: number
  choice: number
  /** Null while the machine is off. */
  machine: PlayerState | null
  message: string
  core: string
  cores: string[]
  inVr: boolean
  /** A cabinet is being moved, and waits for its new spot. */
  moving: boolean
  /** The living room somebody is in, if it is one. */
  den: DenView | null
  /** A light gun follows the mouse or the hands right now. */
  aiming: boolean
  /** The game of the game room somebody stands at. */
  play: (Omit<GameView, 'power'> & { help: string }) | null
  /** The friend whose machine this is; `as` is the place played here, null for watching. */
  friend: { seat: number; name: string; as: Along | null } | null
  /** Something to tell: from a rule of the room, or something found. */
  said: string
  /** A guest plays at this machine; true while somebody waits for their turn. */
  guest: 'plays' | 'soon' | null
  light: boolean
  /** The cabinets stand in somebody's own room. */
  real: boolean
}

export interface ArcadeBoard {
  title: string
  lines: string[]
  buttons: BoardButton[]
}

export interface ArcadeHost {
  settings: ArcadeSettings
  onView: (view: ArcadeView) => void
  onBoard: (action: string) => void
  onGraphicsLost: () => void
  /** The cabinets of a room, asked for when somebody comes near. */
  loadRoom: (key: string) => Promise<ArcadeCabinet[]>
  attract: (uuid: string) => Promise<ArcadeAttract>
  /** The engine somebody chose for a game before, on this device. */
  engineFor: (uuid: string) => string
  /** The light gun that is plugged in for a game; empty for none. */
  gunFor: (game: ArcadeGame) => string
  onScore: (game: string, score: number, badges: string[]) => void
  onMove: (from: number, to: number) => void
  /** What stands in a living room, and what became of it. */
  loadThings: (key: string) => Promise<ArcadeThing[]>
  onThings: (key: string, things: ArcadeThing[]) => void
  /** The games a shelf holds. */
  shelfGames: (platform: string, page: number) => Promise<{ games: ArcadeGame[]; pages: number }>
  /** Friends in the same arcade. */
  party?: Party
  loadRules: (key: string) => Promise<ArcadeRule[]>
  channels: () => Promise<ArcadeChannel[]>
  songs: () => Promise<Song[]>
  soundtrack: (uuid: string) => Promise<Song[]>
  onPhoto: (photo: Blob) => void
}

function canvas2d(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}
function drawRequest(canvas: HTMLCanvasElement, name: string) {
  const context = canvas.getContext('2d')
  if (!context) return
  context.clearRect(0, 0, 768, 160)
  context.fillStyle = 'rgb(12 12 26 / 0.86)'
  context.beginPath()
  context.roundRect?.(4, 4, 760, 152, 28)
  context.fill()
  context.fillStyle = 'white'
  context.textAlign = 'center'
  context.font = '600 46px system-ui, sans-serif'
  context.fillText(`${name} would like to play`, 384, 66, 720)
  context.font = '34px system-ui, sans-serif'
  context.fillText('Hold both grips to say yes', 384, 122, 720)
}

export function createArcade(canvas: HTMLCanvasElement, host: ArcadeHost) {
  let settings = host.settings
  let quality: RoomQuality = settings.quality === 'auto' ? 'standard' : settings.quality
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'low-power',
  })
  renderer.xr.enabled = true
  renderer.xr.setReferenceSpaceType('local-floor')
  const scene = new THREE.Scene()
  const background = new THREE.Color('#07070d')
  scene.background = background
  const disposeEnvironment = createObservatoryLighting(renderer, scene)
  const root = new THREE.Group()
  scene.add(root)
  const board = buildBoard(root)
  const spots = cabinetSpots()
  /** Everything in the way on this floor; the same list all the time, filled anew. */
  const solid: Block[] = []
  const viewer = createViewer(scene, solid)
  const post = createRoomPost(renderer, scene, viewer.camera)
  const calm = prefersLessMotion()
  const sound = createRoomSound(settings)
  const tools = createTools(renderer, scene, viewer.camera)
  const outside = createSky()
  const view = new THREE.MeshBasicMaterial({ map: outside.texture })
  /** What day it is, once for the whole visit. */
  const today = new Date()
  let said = ''
  let saidUntil = 0
  function tell(text: string) {
    if (!text) return
    said = text
    saidUntil = performance.now() + 9000
    report()
  }
  const attract = createAttract(host.attract)
  let disposed = false

  // -- the light goes along with the player -----------------------------------
  // Few lights and no shadows: a headset draws all of this twice, 72 times a
  // second. Their number changes only with the graphics level, because that
  // builds every material again.
  const sky = new THREE.HemisphereLight('#6a63c9', '#2a1638', 1.5)
  root.add(sky)
  const lamps = [
    [-2.7, 0.15],
    [2.7, 0.15],
    [-2.7, -0.21],
    [2.7, -0.21],
  ].map(([x, along]) => {
    const light = new THREE.PointLight('#ffffff', 9, 9, 1.6)
    root.add(light)
    return { light, x, along }
  })
  /** What the running game throws into the room. */
  const screenLight = new THREE.PointLight('#ffffff', 0, 4.5, 1.6)
  root.add(screenLight)
  const sample = document.createElement('canvas')
  sample.width = 4
  sample.height = 3
  const sampler = sample.getContext('2d', { willReadFrequently: true })
  let sampled = 0

  // -- the floor ----------------------------------------------------------------
  let plan: ArcadePlan = { name: '', rooms: [] }
  let planKey = ''
  let row = createRow([])
  const rooms = new Map<number, CabinetRoom>()
  const dens = new Map<number, Den>()
  const extras = new Map<number, RoomExtras>()
  let mood = CALM_MOOD
  const rules = createRules({
    sound: (file) => sound.play(arcadeFileUrl(file)),
    music: (file) => sound.setMusic(arcadeFileUrl(file)),
    say: tell,
  })
  /** Set while the cabinets stand in somebody's own room: how to get back. */
  let real: { plan: ArcadePlan; here: number; spots: Spot[]; cabinets: ArcadeCabinet[] } | null =
    null
  const seen = new Map<Den, Block[]>()
  let play: { index: number; games: Games; trophies: ReturnType<typeof createTrophies> } | null =
    null
  let scores: ArcadeScores = NO_SCORES
  let here = -1
  /** A cabinet to walk up to as soon as it stands. */
  let wanted: { room: number; spot: number } | null = null

  function gather() {
    solid.length = 0
    if (real) return
    solid.push(...row.walls())
    for (const room of rooms.values()) solid.push(...room.solid)
    const add = (index: number, blocks: Block[]) => {
      const offset = row.middle(index)
      solid.push(
        ...blocks.map((block) => ({
          ...block,
          minZ: block.minZ + offset,
          maxZ: block.maxZ + offset,
        })),
      )
    }
    for (const [index, den] of dens) {
      seen.set(den, den.solid)
      add(index, den.solid)
    }
    if (play) add(play.index, play.games.solid)
  }
  function open(index: number) {
    if (rooms.has(index) || disposed) return
    const lobby = index < 0
    const planned = plan.rooms[index]
    const next = plan.rooms[index + 1]
    const home = planned?.kind === 'den'
    const sport = planned?.kind === 'games'
    const paper = Object.fromEntries(
      Object.entries(planned?.paper || {}).map(([side, id]) => [side, arcadeFileUrl(id)]),
    )
    const room = createCabinetRoom(root, {
      index,
      offset: row.middle(index),
      spots: lobby ? [PRACTICE_SPOT] : home ? [] : sport ? SHOOTER_SPOTS : spots,
      board: lobby ? LOBBY_BOARD : home ? DEN_BOARD : sport ? GAMES_BOARD : BOARD,
      glass: quality !== 'low',
      shell: {
        depth: row.depth(index),
        paper,
        look: ROOM_LOOKS[planned?.look || plan.rooms[0]?.look || 'neon'],
        ahead: next ? (lobby ? 'ARCADE' : next.name) : null,
        behind: lobby ? null : index ? plan.rooms[index - 1].name : 'LOBBY',
        lobby,
      },
    })
    rooms.set(index, room)
    adorn(index)
    if (lobby) room.setCabinets([{ spot: 0, games: [PRACTICE], style: 'stars', marquee: 'bulbs' }])
    else if (home) furnish(index, room, planned.key)
    else if (sport) equip(index, room)
    else
      host.loadRoom(planned.key).then(
        (cabinets) => {
          if (rooms.get(index) === room) fill(room, cabinets)
        },
        () => {},
      )
    gather()
    lampsFor()
  }
  /** Doors, stairs, holiday lights and guests; anew when a setting changes. */
  function adorn(index: number) {
    const room = rooms.get(index)
    if (!room || real) return
    extras.get(index)?.dispose()
    const planned = plan.rooms[index]
    extras.set(
      index,
      createRoomExtras(room, {
        look: ROOM_LOOKS[planned?.look || plan.rooms[0]?.look || 'neon'],
        depth: row.depth(index),
        hall: index >= 0 && (planned?.kind || 'hall') === 'hall',
        rooms: plan.rooms.length,
        settings,
        view,
        up: plan.up || '',
        down: plan.down || '',
        feast: settings.festive ? feastOf(today) : null,
        date: today,
        most: { low: 2, standard: 5, high: 7 }[quality],
        onArrive: () => index === here && rules.happens('visitor', performance.now()),
        onDoor: () => sound.noise('swish', 0.25),
      }),
    )
  }
  function strip(index: number) {
    extras.get(index)?.dispose()
    extras.delete(index)
  }
  function equip(index: number, room: CabinetRoom) {
    const games = createGames(room.group, {
      settings: () => settings,
      noise: sound.noise,
      finish: host.onScore,
      best: (id) => scores.games.find((game) => game.id === id)?.best || 0,
      onFocus(spot) {
        keys.clear()
        if (!spot) return
        viewer.goTo(spot.x, spot.z + room.offset, spot.yaw, { pitch: spot.pitch, now: calm })
        canvas.focus({ preventScroll: true })
      },
    })
    const trophies = createTrophies(room.group, { x: 0.5, y: 1.75, z: -GAMES_DEPTH / 2 + 0.03 })
    trophies.draw(scores)
    play = { index, games, trophies }
    room.setCabinets([
      { spot: 0, games: [GALLERY], style: 'burst', marquee: 'bulbs', panel: 'twin' },
      { spot: 1, games: [NIGHT_SHIFT], style: 'bolts', marquee: 'tired', panel: 'twin' },
    ])
  }
  function closePlay(index: number) {
    if (play?.index !== index) return
    play.games.dispose()
    play.trophies.dispose()
    play = null
  }
  /** The game room, while somebody is in it. */
  const sports = () => (play && play.index === here ? play.games : null)
  function furnish(index: number, room: CabinetRoom, key: string) {
    const den = createDen(
      room.group,
      { depth: row.depth(index), most: 1 },
      {
        settings: () => settings,
        head: () => viewer.camera,
        games: host.shelfGames,
        engineFor: host.engineFor,
        gunFor: host.gunFor,
        onChange: (things) => host.onThings(key, things),
        onFocus: (id) => sitDown(den, room, id),
        thud: sound.thud,
        channels: host.channels,
        songs: host.songs,
        soundtrack: host.soundtrack,
        outside: view,
        hands: () => (session ? hands.states() : null),
      },
    )
    dens.set(index, den)
    host.loadThings(key).then(
      (things) => {
        if (dens.get(index) !== den) return
        den.setThings(things)
        gather()
        report()
      },
      () => {},
    )
  }
  /** Goes to the TV of the console that is played. */
  function sitDown(den: Den, room: CabinetRoom, id: string | null) {
    keys.clear()
    touches.clear()
    const spot = id ? den.placeFor(id) : null
    if (spot)
      viewer.goTo(spot.x, spot.z + room.offset, spot.yaw, {
        pitch: spot.pitch,
        now: calm || Boolean(session),
      })
    if (!id) screenLight.intensity = 0
    canvas.focus({ preventScroll: true })
  }
  function closeDen(index: number) {
    const den = dens.get(index)
    if (!den) return
    dens.delete(index)
    seen.delete(den)
    den.dispose()
  }
  function fill(room: CabinetRoom, cabinets: ArcadeCabinet[]) {
    const busy = at?.room === room ? at.face.index : -1
    if (busy >= 0) {
      // The machine somebody plays stays on when it is still the same.
      const now = cabinets.find((cabinet) => cabinet.spot === busy)
      if (!now?.games.some(({ uuid }) => uuid === at?.face.game?.uuid)) leave()
      else if (player) return
    }
    room.faces.forEach((face) => face && attract.drop(face))
    friends?.clear()
    room.setCabinets(cabinets)
    if (busy >= 0) at = null
    gather()
    room.faces.forEach((_face, index) => drawFace(room, index, true))
    if (wanted?.room === room.index) {
      const { spot } = wanted
      wanted = null
      approach(spot)
    }
    report()
  }
  function close(index: number) {
    const room = rooms.get(index)
    if (!room || at?.room === room) return
    room.faces.forEach((face) => face && attract.drop(face))
    closeDen(index)
    closePlay(index)
    strip(index)
    rooms.delete(index)
    room.dispose()
    friends?.clear()
    gather()
  }
  /** Opens what somebody can see or soon will, and clears away what lies far behind. */
  function lookAround() {
    if (real) return
    const { z } = viewer.headAt()
    const count = plan.rooms.length
    const now = row.at(z)
    const along = z - row.middle(now)
    const half = row.depth(now) / 2
    const near = quality === 'low' ? 4 : 7
    open(now)
    if (now + 1 < count && along < -half + near) open(now + 1)
    if (now >= 0 && along > half - near) open(now - 1)
    for (const index of [...rooms.keys()])
      if (
        Math.abs(index - now) > 1 ||
        (index > now && along > -half + near + 3) ||
        (index < now && along < half - near - 3)
      )
        close(index)
    if ([...dens.values()].some((den) => seen.get(den) !== den.solid)) gather()
    for (const room of rooms.values()) if (room.veil) room.veil.visible = !rooms.has(room.index + 1)
    if (now !== here) {
      here = now
      enter()
    }
  }
  function enter() {
    const room = rooms.get(here)
    if (room) board.putAt(room.board, room.offset)
    lampsFor()
    sound.setMusic(plan.rooms[here]?.musicUrl || '')
    const key = plan.rooms[here]?.key
    rules.set([])
    mood = CALM_MOOD
    if (key && !real)
      host.loadRules(key).then(
        (found) => {
          if (disposed || plan.rooms[here]?.key !== key) return
          rules.set(found)
          rules.happens('enter', performance.now())
        },
        () => {},
      )
    report()
  }
  function lampsFor() {
    const look = ROOM_LOOKS[plan.rooms[here]?.look || plan.rooms[0]?.look || 'neon']
    const depth = row.depth(here)
    background.set(look.haze)
    sky.color.set(look.sky)
    sky.groundColor.set(look.ground)
    const strength = bright * mood.strength
    sky.intensity = look.ambient * strength
    lamps.forEach(({ light, x, along }, index) => {
      light.color.set(mood.color || look.neon[index === 0 || index === 3 ? 0 : 1])
      light.intensity = look.lamps * strength
      light.position.set(x, 3, row.middle(here) + (quality === 'low' ? 0 : along) * depth)
      if (quality === 'low') light.intensity *= 1.7
    })
  }
  /** Switching off the last lamp of a living room makes it dark. */
  let bright = 1
  function dim() {
    const now = dens.get(here)?.light ?? 1
    if (now === bright) return
    bright = now
    lampsFor()
  }
  /** Lamps that fail now and then: slowly, and never for people who asked for calm. */
  function flicker(time: number) {
    const planned = plan.rooms[here]
    if (!planned?.flicker || calm) return
    const full =
      ROOM_LOOKS[planned.look].lamps * bright * mood.strength * (quality === 'low' ? 1.7 : 1)
    lamps.forEach(({ light }, index) => {
      const beat = Math.sin(Math.floor(time / 420) * 12.9898 + index * 78.2) * 43758.5453
      light.intensity = beat - Math.floor(beat) < 0.12 ? full * 0.25 : full
    })
  }

  /** Builds a floor. The same floor again changes nothing. */
  function setPlan(next: ArcadePlan, room = -1) {
    if (real) {
      // The arcade is built again when they come back to it.
      real.plan = next
      return
    }
    const key = JSON.stringify(next)
    if (key !== planKey) {
      planKey = key
      friends?.clear()
      plan = next
      row = createRow(
        next.rooms.map(
          ({ kind }) => ({ hall: HALL.depth, den: DEN_DEPTH, games: GAMES_DEPTH })[kind || 'hall'],
        ),
      )
      leave()
      attract.clear()
      for (const index of [...dens.keys()]) closeDen(index)
      if (play) closePlay(play.index)
      for (const index of [...extras.keys()]) strip(index)
      for (const opened of rooms.values()) opened.dispose()
      rooms.clear()
      goRoom(Math.min(room, next.rooms.length - 1))
    } else if (room !== here) goRoom(room)
  }
  /** Straight to a room, as with the lift. */
  function goRoom(index: number) {
    leave()
    const spot = index < 0 ? START : entry(row.depth(index))
    const offset = row.middle(index)
    viewer.goTo(spot.x, offset + spot.z, spot.yaw, { pitch: 0, now: true })
    here = index
    open(index)
    for (const other of [...rooms.keys()]) if (Math.abs(other - index) > 1) close(other)
    enter()
  }
  /** New cabinets for a room, when somebody changed them. */
  function setCabinets(key: string, cabinets: ArcadeCabinet[]) {
    for (const room of rooms.values())
      if (room.index >= 0 && plan.rooms[room.index].key === key) fill(room, cabinets)
  }

  function setThings(key: string, things: ArcadeThing[]) {
    for (const [index, den] of dens) if (plan.rooms[index].key === key) den.setThings(things)
    gather()
    report()
  }

  function idlePrompt(room: CabinetRoom, face: Face) {
    if (!face.game) return ''
    if (player && at?.room === room && at.face === face) {
      const state = player.state()
      if (state === 'failed') return 'OUT OF ORDER'
      if (state === 'time-up') return 'TIME IS UP'
      return 'STARTING…'
    }
    if (guestAt(face)) return waiting === face ? 'YOU ARE NEXT' : 'PLEASE WAIT'
    if (friends?.busy(face)) return `${friends.at(face)?.name || 'SOMEBODY'} PLAYS`.toUpperCase()
    if (isHouse(face.game.uuid)) return 'FREE PLAY'
    return ARCADE_PLATFORMS.includes(face.game.platform) ? 'INSERT COIN' : 'COIN TO PLAY'
  }
  function drawFace(room: CabinetRoom, index: number, force = false) {
    const face = room.faces[index]
    face?.redraw(idlePrompt(room, face), force)
  }

  /** The machine somebody has asked for while a guest is still at it. */
  let waiting: Face | null = null
  /** The machine somebody stands next to, because a guest or a friend was in front of it. */
  let aside: { face: Face; x: number; z: number } | null = null
  const guests = () => extras.get(here)?.visitors
  const guestAt = (face: Face) =>
    Boolean(
      settings.waitTurn && rooms.get(here)?.faces[face.index] === face && guests()?.at(face.index),
    )

  // -- the machine that is on ------------------------------------------------
  let player: CabinetPlayer | null = null
  /** The machine the buttons go to: a cabinet, or a console in a living room. */
  let target: CabinetPlayer | null = null
  const active = () => player || dens.get(here)?.player() || null
  /** The cabinet somebody stands at. */
  let at: { room: CabinetRoom; face: Face } | null = null
  let coins = 0
  let wasRunning = false
  /** Machines being switched off: their last frames still have to run. */
  const closing = new Set<CabinetPlayer>()
  let live: { texture: THREE.CanvasTexture; key: string } | null = null
  const presses = createPresses((who, button, value) => target?.press(who, button, value))
  let panel = createPanel()
  const due = createPacer()
  const keys = new Set<string>()
  const touches = new Set<number>()
  let moving = false

  let last = ''
  let denView: DenView | null = null
  let denSeen = 0
  function report() {
    const face = at?.face
    const den = dens.get(here)
    const now = performance.now()
    if (!den) denView = null
    else if (!denView || now - denSeen > 120) {
      denSeen = now
      denView = den.view()
    }
    const machine = active()
    const console_ = denView?.things.find(({ id }) => id === den?.focus)
    const view: ArcadeView = {
      room: here,
      at: face ? face.index : -1,
      game: face?.game || console_?.game || null,
      games: face?.cabinet.games.length || 0,
      choice: face?.choice || 0,
      machine: machine ? machine.state() : null,
      message: machine?.message() || '',
      core: machine?.core() || '',
      cores: machine?.cores() || [],
      inVr: Boolean(session),
      moving,
      den: denView,
      aiming: guns.on,
      play: null,
      friend: null,
      said: now < saidUntil ? said : '',
      guest: face && !machine && guestAt(face) ? (waiting === face ? 'soon' : 'plays') : null,
      light: tools.on,
      real: Boolean(real),
    }
    const with_ = machine?.friend
    if (with_) view.friend = { seat: with_.seat, name: with_.name, as: with_.as }
    else if (face && !machine) {
      const other = friends?.at(face)
      if (other) view.friend = { seat: other.seat, name: other.name, as: null }
    }
    const game = sports()?.view(Boolean(session))
    if (game) {
      const { power: _power, ...shown } = game
      view.play = shown
    }
    const key = JSON.stringify(view)
    if (key === last || disposed) return
    last = key
    host.onView(view)
  }

  function dropLive() {
    live?.texture.dispose()
    live = null
    screenLight.intensity = 0
  }
  function showLive(time: number) {
    const picture = player?.canvas()
    if (!at || !picture || !picture.width || player?.state() !== 'running') return
    const { face, room } = at
    const key = `${picture.width}x${picture.height}`
    if (!live || live.key !== key || live.texture.image !== picture) {
      dropLive()
      const texture = new THREE.CanvasTexture(picture)
      texture.colorSpace = THREE.SRGBColorSpace
      texture.generateMipmaps = false
      texture.minFilter = THREE.LinearFilter
      live = { texture, key }
      face.show(texture, picture.width / picture.height, 240)
      const { screen } = face.info
      const reach = screen.z + 0.35
      screenLight.position.set(
        face.spot.x + Math.sin(face.spot.yaw) * reach,
        // A table shines up: a light close above it would burn out its panel.
        screen.y + (screen.tilt < -1 ? 0.75 : 0.12),
        room.offset + face.spot.z + Math.cos(face.spot.yaw) * reach,
      )
    }
    live.texture.needsUpdate = true
    shine(picture, time)
  }
  function shine(picture: HTMLCanvasElement, time: number) {
    if (time - sampled < 120 || !sampler) return
    // The picture's average colour, a few times a second.
    sampled = time
    sampler.drawImage(picture, 0, 0, 4, 3)
    const { data } = sampler.getImageData(0, 0, 4, 3)
    let [r, g, b] = [0, 0, 0]
    for (let i = 0; i < data.length; i += 4) {
      r += data[i]
      g += data[i + 1]
      b += data[i + 2]
    }
    const most = Math.max(r, g, b, 1)
    screenLight.color.lerp(new THREE.Color(r / most, g / most, b / most), 0.5)
    const strength = (most / (12 * 255)) * 5
    screenLight.intensity += (strength - screenLight.intensity) * 0.5
  }
  // -- friends ----------------------------------------------------------------------
  let friends: FriendsRoom | null = null
  const lobbyKey = () => `lobby ${plan.name}`
  const keyOf = (index: number) => (index < 0 ? lobbyKey() : plan.rooms[index]?.key || '')
  const roomOf = (key: string) =>
    key === lobbyKey() ? -1 : plan.rooms.findIndex((room) => room.key === key)
  const inPlan = (key: string) => key === lobbyKey() || roomOf(key) >= 0
  if (host.party)
    friends = createFriendsRoom(root, host.party, {
      offset: (key) => (inPlan(key) ? row.middle(roomOf(key)) : null),
      face: (key, spot) => (inPlan(key) && rooms.get(roomOf(key))?.faces[spot]) || null,
      den: (key) => (inPlan(key) && dens.get(roomOf(key))) || null,
      mine: () => (player && at ? at.face : null),
      rest(face) {
        for (const room of rooms.values())
          if (room.faces[face.index] === face) drawFace(room, face.index, true)
      },
      calm,
    })
  const ears = new THREE.Vector3()
  const ahead = new THREE.Vector3()
  const looking = new THREE.Quaternion()
  const palm = new THREE.Vector3()
  /** Where this member is, for the others. */
  function pose(): Pose {
    const { x, y, z } = viewer.headAt()
    viewer.camera.getWorldQuaternion(looking)
    const offset = row.middle(here)
    return {
      key: keyOf(here),
      at: [x, y, z - offset],
      turn: [looking.x, looking.y, looking.z, looking.w],
      hands: session
        ? hands.states().map(({ pointer }) => {
            pointer.getWorldPosition(palm)
            return [palm.x, palm.y, palm.z - offset]
          })
        : [],
    }
  }
  /** What runs here and is not a friend's own. */
  function running(): { on: Playing; player: CabinetPlayer } | null {
    let machine = active()
    let thing = player ? null : dens.get(here)?.focus || null
    if (!machine) {
      // A film or a jukebox that nobody holds is for everybody in the room.
      const shown = dens.get(here)?.showing()
      machine = shown?.player || null
      thing = shown?.id || null
    }
    if (!machine || machine.friend || machine.state() === 'failed' || real) return null
    return {
      on: {
        key: keyOf(here),
        spot: player && at ? at.face.index : null,
        thing,
        game: machine.game,
      },
      player: machine,
    }
  }
  let followed = false
  /** The friend whose machine is watched as soon as it shows their picture. */
  let watching = 0
  /** In a headset, a request to join in hangs above the machine; both grips say yes. */
  const request = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(canvas2d(768, 160)),
      depthTest: false,
    }),
  )
  request.scale.set(0.84, 0.175, 1)
  request.visible = false
  request.renderOrder = 5
  root.add(request)
  let requested = 0
  let squeezed = 0
  function askSign(seconds: number) {
    const ask = (session && host.party?.waiting()) || null
    const spot = player && at ? at.face.screen : null
    const glow = spot ? null : dens.get(here)?.focus
    request.visible = Boolean(ask && (spot || glow))
    if (!ask || !request.visible) {
      requested = squeezed = 0
      return
    }
    if (requested !== ask.seat) {
      requested = ask.seat
      drawRequest(request.material.map!.image as HTMLCanvasElement, ask.name)
      request.material.map!.needsUpdate = true
    }
    if (spot) spot.getWorldPosition(request.position)
    else request.position.copy(dens.get(here)!.glowAt(glow!) || request.position)
    request.position.y += 0.33
    const grips = hands.states()
    squeezed = grips.length === 2 && grips.every(({ grip }) => grip) ? squeezed + seconds : 0
    if (squeezed < 0.9) return
    squeezed = 0
    host.party?.answer(ask.seat, true)
  }
  function tickFriends(seconds: number, now: number) {
    const { party } = host
    if (!party || !friends) return
    if (!party.on) {
      friends.tick(seconds, now, ears)
      return
    }
    const mine = pose()
    ears.copy(viewer.headAt())
    ahead.set(0, 0, -1).applyQuaternion(looking)
    party.tick(now, mine, ears, ahead, running())
    friends.tick(seconds, now, ears)
    // The friend is done: this member stands at a free machine again.
    if (player?.friend && at && !friends.busy(at.face)) switchOff()
    if (watching && at && friends.at(at.face)?.seat === watching) {
      if (!player) switchOn()
      watching = 0
    }
    const thing = watching && party.friends().find(({ seat }) => seat === watching)?.playing?.thing
    if (thing && dens.get(here)?.lends(thing)) {
      dens.get(here)?.setFocus(thing)
      watching = 0
    }
    const follows = Boolean(active()?.friend)
    if (followed && !follows) party.stopAlong()
    followed = follows
    askSign(seconds)
  }

  function resetScreen(face: Face, room: CabinetRoom) {
    face.rest()
    dropLive()
    drawFace(room, face.index, true)
  }

  function switchOff() {
    if (!player || !at) return
    const old = player
    presses.release()
    rules.happens('leave', performance.now(), at.face.index)
    player = null
    coins = 0
    wasRunning = false
    closing.add(old)
    void old.close().finally(() => closing.delete(old))
    resetScreen(at.face, at.room)
  }
  function switchOn(core?: string) {
    const game = at?.face.game
    if (!at || !game) return
    switchOff()
    attract.drop(at.face)
    const friend = friends?.at(at.face)
    if (friend) {
      // The machine runs at a friend's: this one watches, and may ask to join in.
      const shown = friend.playing?.game
      panel = createPanel()
      player = (shown && host.party?.open(friend.seat, shown)) || null
      return
    }
    panel = createPanel(at.face.cabinet.buttons, at.face.cabinet.four_way)
    player = isHouse(game.uuid)
      ? openHouse(game.uuid, host.onScore)
      : openCabinet(game, {
          volume: settings.volume,
          keepPlace: settings.keepPlace,
          core: core || game.core || host.engineFor(game.uuid) || undefined,
          gun: host.gunFor(game) || undefined,
        })
    drawFace(at.room, at.face.index)
  }
  function stand(room: CabinetRoom | null, face: Face | null) {
    if ((at?.face || null) === face) return
    switchOff()
    const before = at
    waiting = null
    at = room && face ? { room, face } : null
    if (before) drawFace(before.room, before.face.index)
    if (at && !settings.waitTurn) guests()?.ask(at.face.index, performance.now(), true)
    if (at) drawFace(at.room, at.face.index)
    report()
  }
  /** Where to stand and how to look, to play a machine. */
  function placeAt(room: CabinetRoom, face: Face) {
    const friend = friends?.at(face)
    if (!friend && !guestAt(face)) {
      const spot = playSpot(face.spot, face.info.stand)
      return { ...spot, z: spot.z + room.offset }
    }
    // Somebody plays there: next to them, turned to the screen. The next one stands on the other
    // side, and more of them a step further back.
    const nth = (friend && host.party?.order(friend.seat)) || 0
    const beside = (side: number, back: number) => {
      const angle = face.spot.yaw + side * (0.62 - back * 0.12)
      const away = face.info.stand + 0.2 + back * 0.6
      return {
        x: face.spot.x + Math.sin(angle) * away,
        z: face.spot.z + Math.cos(angle) * away + room.offset,
        yaw: angle,
      }
    }
    const spot = beside(nth % 2 ? -1 : 1, Math.floor(nth / 2))
    return isFree(spot.x, spot.z, solid) ? spot : beside(1, 0)
  }
  /** Walks up to a cabinet of the room somebody is in. */
  function approach(index: number) {
    const room = rooms.get(here)
    const face = room?.faces[index]
    if (!room || !face?.game) return
    const spot = placeAt(room, face)
    stand(room, face)
    aside = guestAt(face) || friends?.busy(face) ? { face, x: spot.x, z: spot.z } : null
    viewer.goTo(spot.x, spot.z, spot.yaw, {
      pitch: face.info.pitch,
      now: calm || Boolean(session),
    })
  }
  /** Goes to a cabinet anywhere on this floor. */
  function visit(room: number, spot: number) {
    if (room !== here) goRoom(room)
    const opened = rooms.get(room)
    if (opened?.faces.some(Boolean)) approach(spot)
    else wanted = { room, spot }
  }
  function coin() {
    const game = at?.face.game
    if (!at || !game) return
    sound.wake()
    sound.coin()
    if (guestAt(at.face)) {
      waiting = at.face
      guests()?.ask(at.face.index, performance.now(), false)
      drawFace(at.room, at.face.index)
      report()
      return
    }
    guests()?.ask(at.face.index, performance.now(), true)
    if (aside?.face === at.face && !friends?.busy(at.face)) approach(at.face.index)
    rules.happens('coin', performance.now(), at.face.index)
    if (!player || player.state() === 'failed') switchOn()
    else player.wake()
    // A friend's machine takes a coin only from who plays in it.
    if (player?.friend) {
      if (player.friend.as !== null) presses.tap(PAD.COIN, performance.now())
    } else if (ARCADE_PLATFORMS.includes(game.platform)) {
      if (player?.state() === 'running' && wasRunning) presses.tap(PAD.COIN, performance.now())
      else if (!isHouse(game.uuid)) coins++
    }
    report()
  }
  function leave() {
    watching = 0
    dens.get(here)?.setFocus(null)
    sports()?.leave()
    if (!at) return
    switchOff()
    at = null
    keys.clear()
    touches.clear()
    report()
  }
  /** The next game of a cabinet that holds several. */
  function otherGame(step: number) {
    if (!at || at.face.cabinet.games.length < 2 || friends?.busy(at.face)) return
    switchOff()
    attract.drop(at.face)
    at.room.choose(at.face, at.face.choice + step)
    drawFace(at.room, at.face.index, true)
    report()
  }
  const machineOn = () => {
    const machine = active()
    return Boolean(machine) && machine?.state() !== 'failed'
  }

  // -- light guns and the game room -------------------------------------------
  const guns = createGuns(scene, viewer.camera, {
    settings: () => settings,
    shot: (hit) => sound.noise(hit ? 'shot' : 'click'),
  })
  /** The picture a gun is aimed at. */
  function gunScreen(): GunScreen | null {
    if (player && at)
      return {
        mesh: at.face.screen,
        fit: at.face.material.uniforms.fit.value,
        curved: ['tube', 'mask', 'worn'].includes(at.face.look.picture),
      }
    return dens.get(here)?.gunScreen() || null
  }
  /** Without a mouse the directions aim, and the first two buttons shoot and reload. */
  function aimWith(first: Set<number>, seconds: number) {
    const held = (button: number) => first.delete(button)
    const across = Number(held(PAD.RIGHT)) - Number(held(PAD.LEFT))
    const up = Number(held(PAD.UP)) - Number(held(PAD.DOWN))
    if (across || up) guns.nudge(across * seconds * 0.8, up * seconds * 0.8)
    const trigger = held(PAD.B)
    return held(PAD.A) ? 2 : trigger ? 1 : 0
  }
  /** Where the mouse or the arrow keys point in the game room. */
  const aimAt = new THREE.Vector2()
  const aimRay = new THREE.Raycaster()
  const aimed = () => {
    aimRay.setFromCamera(aimAt, viewer.camera)
    return aimRay.ray
  }
  function runSports(seconds: number) {
    const games = sports()
    if (!games || !play) return
    const { x, z } = viewer.headAt()
    games.tick(seconds, session || !games.focus ? null : aimed(), session ? hands.states() : null, {
      x,
      z: z - row.middle(play.index),
    })
  }

  function runMachine(time: number, elapsed: number) {
    closing.forEach((old) => old.pump(time))
    const machine = active()
    if (!machine) guns.tick(time, 0, null, null, null, 0)
    if (machine !== target) {
      presses.release()
      target = machine
      if (!player) panel = createPanel()
    }
    if (!machine) return
    // A starting game takes the keyboard into its hidden frame; it belongs here.
    if (document.activeElement?.classList.contains('od-arcade__machine'))
      canvas.focus({ preventScroll: true })
    const gamepads = Array.from(navigator.getGamepads?.() || []).filter((pad) => pad !== null)
    const first = new Set<number>(touches)
    for (const key of keys) if (key in PLAY_KEYS) first.add(PLAY_KEYS[key])
    if (session) {
      readHands(hands.sources(), guns.on).forEach((button) => first.add(button))
      hands.fingers().forEach((button) => first.add(button))
    }
    gamepads.slice(0, 4).forEach((pad, index) => {
      const down = readGamepad(pad)
      if (index === 0) down.forEach((button) => first.add(button))
      else presses.update(index, down, time)
    })
    const shooting = guns.on && !session ? aimWith(first, elapsed / 1000) : 0
    guns.tick(time, elapsed / 1000, machine, gunScreen(), session ? hands.states() : null, shooting)
    presses.update(0, panel(first), time)
    if (!player || !at) {
      // A living room runs its consoles itself.
      const den = dens.get(here)
      const picture = den?.picture()
      const glow = den?.focus ? den.glowAt(den.focus) : null
      if (glow && picture && machine.state() === 'running') {
        screenLight.position.copy(glow)
        shine(picture, time)
      }
      return
    }
    for (let i = due(elapsed); i > 0; i--) player.pump(time)
    const running = player.state() === 'running'
    if (running && !wasRunning) {
      player.wake()
      rules.happens('play', time, at.face.index)
      // Boards check themselves first, and lose a coin that comes too early.
      for (; coins > 0; coins--) presses.tap(PAD.COIN, time, 2500)
    }
    if (running !== wasRunning && !running && live) resetScreen(at.face, at.room)
    wasRunning = running
    showLive(time)
    if (!running) drawFace(at.room, at.face.index)
  }

  // -- moving a cabinet ---------------------------------------------------------
  const marks = new THREE.Group()
  root.add(marks)
  const markGeometry = new THREE.RingGeometry(0.24, 0.34, 28).rotateX(-Math.PI / 2)
  const markMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color('#5dffa0') })
  function startMove() {
    const room = rooms.get(here)
    if (!at || !room || (here < 0 && !real)) return
    switchOff()
    moving = true
    if (real) {
      report()
      return
    }
    marks.position.z = room.offset
    room.faces.forEach((face, index) => {
      if (face) return
      const mark = new THREE.Mesh(markGeometry, markMaterial)
      mark.position.set(spots[index].x, 0.03, spots[index].z)
      mark.scale.setScalar(1.3)
      mark.userData.spot = index
      marks.add(mark)
    })
    report()
  }
  function endMove(to?: number) {
    if (!moving) return
    const from = at?.face.index
    moving = false
    marks.clear()
    if (to !== undefined && from !== undefined && to !== from && !real) host.onMove(from, to)
    report()
  }

  // -- walking and looking on a screen ---------------------------------------
  let padUsed = false
  /** Aims a ball or a dart without a mouse. */
  function steer(seconds: number, games: Games) {
    const held = (...codes: string[]) => Number(codes.some((code) => keys.has(code)))
    let across = held('ArrowRight', 'KeyD') - held('ArrowLeft', 'KeyA')
    let up = held('ArrowUp', 'KeyW') - held('ArrowDown', 'KeyS')
    const pad = Array.from(navigator.getGamepads?.() || []).find((item) => item !== null)
    if (pad) {
      const [x, y] = [pad.axes[0] || 0, pad.axes[1] || 0]
      if (Math.hypot(x, y) > 0.18) {
        across += x
        up -= y
      }
      const use = Boolean(pad.buttons[0]?.pressed)
      if (use && !padUsed) games.press(aimed())
      else if (!use && padUsed) games.release(aimed())
      padUsed = use
      if (pad.buttons[1]?.pressed) games.leave()
    }
    const most = (value: number) => THREE.MathUtils.clamp(value, -0.98, 0.98)
    aimAt.set(most(aimAt.x + across * seconds * 0.8), most(aimAt.y + up * seconds * 0.8))
  }
  function moveOnScreen(seconds: number) {
    if (machineOn()) return
    const games = sports()
    if (games?.focus) {
      steer(seconds, games)
      return
    }
    const held = (...codes: string[]) => codes.some((code) => keys.has(code))
    let forward = Number(held('KeyW', 'ArrowUp')) - Number(held('KeyS', 'ArrowDown'))
    let right = Number(held('KeyD')) - Number(held('KeyA'))
    let turn = Number(held('ArrowRight', 'KeyE')) - Number(held('ArrowLeft', 'KeyQ'))
    let tilt = 0
    const pad = Array.from(navigator.getGamepads?.() || []).find((item) => item !== null)
    if (pad) {
      const axis = (index: number) => {
        const value = pad.axes[index] || 0
        return Math.abs(value) > 0.18 ? value : 0
      }
      right += axis(0)
      forward -= axis(1)
      if (pad.mapping === 'standard') {
        turn += axis(2)
        tilt = -axis(3)
      }
      const use = Boolean(pad.buttons[0]?.pressed)
      if (use && !padUsed) act()
      padUsed = use
    }
    if (!forward && !right && !turn && !tilt) return
    viewer.stop()
    if (forward || right) {
      const size = Math.max(1, Math.hypot(forward, right))
      const step = (settings.walkSpeed * seconds) / size
      viewer.walk(forward * step, right * step)
    }
    if (turn || tilt) viewer.look(-turn * 1.9 * seconds, tilt * 1.2 * seconds)
  }
  /** The one button for everything: a coin, or whatever is in the middle of the picture. */
  function act() {
    if (!dens.has(here)) {
      if (at) coin()
      return
    }
    ray.setFromCamera(new THREE.Vector2(), viewer.camera)
    point(ray)
  }
  /** Standing at a cabinet follows from where the head is, unless a machine holds it. */
  function noticeCabinet() {
    if (viewer.gliding || moving) return
    if (sports()?.focus) {
      stand(null, null)
      return
    }
    const den = dens.get(here)
    if (den) {
      const spot = den.focus ? den.placeFor(den.focus) : null
      const { x, z } = viewer.headAt()
      if (spot && Math.hypot(spot.x - x, spot.z + row.middle(here) - z) > 3) den.setFocus(null)
      stand(null, null)
      return
    }
    const { x, z } = viewer.headAt()
    if (player && at) {
      const spot = placeAt(at.room, at.face)
      if (Math.hypot(spot.x - x, spot.z - z) > at.face.info.stand + 0.9) leave()
      return
    }
    // From beside a machine the next one can be nearer, but that is not the one they went to.
    if (at && aside?.face === at.face && Math.hypot(aside.x - x, aside.z - z) < 0.6) return
    const room = rooms.get(here)
    const near = room ? nearestCabinet(x, z - room.offset, room.spots, 0.75) : -1
    const face = room?.faces[near]
    if (room && face?.game) stand(room, face)
    else stand(null, null)
  }

  const ray = new THREE.Raycaster()
  const inside = new THREE.Box3()
  const spotted = new THREE.Vector3()
  function point(from: THREE.Raycaster, hand?: number, pointer?: THREE.Object3D) {
    const den = dens.get(here)
    const home = rooms.get(here)
    // The targets are invisible, which a ray does not mind.
    const targets: THREE.Object3D[] = [board.face, ...marks.children]
    for (const extra of extras.values()) targets.push(...extra.targets)
    if (real) targets.push(ground)
    if (den) targets.push(...den.targets(hand))
    const games = sports()
    if (games) targets.push(...games.targets)
    for (const room of rooms.values()) {
      if (room.floor) targets.push(room.floor)
      if (room.lift) targets.push(room.lift)
      if (Math.abs(room.index - here) < 1)
        room.faces.forEach((face) => face && targets.push(face.target))
    }
    const hit = from.intersectObjects(targets, false)[0]
    const { thing, plug } = hit?.object.userData || {}
    const special = hit?.object.userData.surprise || hit?.object.userData.stairs
    if (den && home && hit?.object !== board.face && !special) {
      if (hand !== undefined && den.trigger(hand, Boolean(thing))) return
      if (hit) spotted.copy(hit.point)
      else {
        const half = row.depth(here) / 2
        inside.min.set(-HALL.width / 2, 0, home.offset - half)
        inside.max.set(HALL.width / 2, HALL.height, home.offset + half)
        if (!from.ray.intersectBox(inside, spotted)) return
      }
      spotted.z -= home.offset
      if (typeof thing === 'string') {
        den.use(thing, spotted, hand ?? null, pointer)
        report()
        return
      }
      if (typeof plug === 'string') {
        den.unplug(plug)
        return
      }
      if (den.ground(spotted)) return
      if (den.focus) den.setFocus(null)
    }
    if (!hit) {
      endMove()
      return
    }
    const { object } = hit
    if (object.userData.stairs) {
      host.onBoard(object.userData.stairs > 0 ? 'stairs up' : 'stairs down')
      return
    }
    if (object.userData.surprise) {
      const [found] = [...extras.values()]
        .map((extra) => extra.touch(object.userData.surprise))
        .filter(Boolean)
      sound.noise(object.userData.surprise === 'coin' ? 'end' : 'good', 0.6)
      tell(found || '')
      return
    }
    if (object === ground) {
      if (moving) standReal(hit.point.x, hit.point.z)
      return
    }
    if (games && object.userData.play) {
      startSport(object.userData.play as GameId)
      return
    }
    const isFloor = [...rooms.values()].some((room) => room.floor === object)
    if (object === board.face) {
      const action = hit.uv && board.actionAt(hit.uv)
      if (action) host.onBoard(action)
    } else if (object === rooms.get(-1)?.lift) host.onBoard('rooms')
    else if (moving) {
      const index = object.userData.spot ?? object.userData.cabinet
      endMove(typeof index === 'number' ? index : undefined)
    } else if (isFloor) {
      if (session && settings.move === 'walk') return
      if (session) viewer.teleport(hit.point.x, hit.point.z)
      else viewer.goTo(hit.point.x, hit.point.z, viewer.headYaw(), { now: calm })
    } else {
      const index = object.userData.cabinet as number
      if (at?.face.index !== index) approach(index)
      // The sign on top changes the game, the rest takes a coin.
      else if (at.face.cabinet.games.length > 1 && hit.point.y > 1.74) otherGame(1)
      else coin()
    }
  }

  /** Walks up to a game of the game room and starts it. */
  function startSport(id: GameId) {
    const games = sports()
    if (!games) return
    sound.wake()
    if (at) leave()
    aimAt.set(0, 0)
    if (session) {
      const spot = games.standFor(id)
      const { x, z } = viewer.headAt()
      const offset = row.middle(here)
      if (spot && Math.hypot(spot.x - x, spot.z + offset - z) > 1)
        viewer.place(spot.x, spot.z + offset, spot.yaw)
    }
    games.begin(id, Boolean(session))
    report()
  }

  const slotAt = new THREE.Vector3()
  const hands = createHands(renderer, scene, {
    viewer,
    solid,
    settings: () => settings,
    playing: machineOn,
    slot: () => (at ? at.face.place.localToWorld(slotAt.copy(at.face.info.slot)) : null),
    coin,
    leave,
    point,
    grab(hand, pointer, from) {
      // The grip reloads a gun, and takes balls and darts.
      if (guns.on || sports()?.active) return true
      const den = dens.get(here)
      if (!den) return false
      den.grab(hand, pointer, from)
      // There is no slot for a coin in a living room.
      return true
    },
    still: () => Boolean(real),
    near: (_hand, pointer) => dens.get(here)?.near(pointer) || sports()?.wants(pointer) || false,
    release: (hand) => dens.get(here)?.release(hand),
    deck: () =>
      at && player ? { place: at.face.place, info: at.face.info, look: at.face.look } : null,
  })

  // -- drawing ----------------------------------------------------------------
  let session: XRSession | null = null
  /** The headset says where the head is with its first frame, not before. */
  let settle = 0
  /** Where somebody stood on the screen, to start from there in the headset. */
  let resume = START
  let previous = 0
  let graphicsLost = false
  let looked = 0
  const step = { x: 0, z: 0 }
  const REASON = { x: 0, z: 0 }
  /** Everything that moves by itself, and the light that goes with it. */
  function liveliness(seconds: number, now: number) {
    const { x, z } = viewer.headAt()
    const friendly = Boolean(host.party?.on && host.party.friends().length)
    const taken = (face: Face) =>
      Boolean(friends?.busy(face)) || Boolean(player && at?.face === face)
    for (const [index, extra] of extras) {
      REASON.x = x
      REASON.z = z - row.middle(index)
      extra.tick({
        seconds,
        now,
        head: REASON,
        here: index === here,
        calm,
        taken,
        party: friendly,
      })
    }
    const steps = here < 0 && !session ? extras.get(-1)?.ways?.at(x, z) : 0
    if (steps && !viewer.gliding) {
      // One step back, so that the way does not start again at once.
      viewer.place(x, z + 0.6, viewer.headYaw())
      host.onBoard(steps > 0 ? 'stairs up' : 'stairs down')
    }
    if (waiting && !guestAt(waiting)) {
      const face = waiting
      waiting = null
      if (at?.face === face) coin()
    }
    const next = rules.tick(now, new Date(), calm)
    if (next.color !== mood.color || next.strength !== mood.strength) {
      mood = next
      lampsFor()
    }
    const windows = here < 0 || (dens.get(here)?.windows ?? false)
    outside.tick(
      now,
      {
        hour: hourOutside(),
        season: settings.season === 'off' ? null : seasonOf(today, settings.season === 'south'),
        feast: settings.festive ? feastOf(today) : null,
        wishes: settings.surprises,
        calm,
      },
      windows,
    )
    const [hand] = session ? hands.states().filter(({ right }) => right) : []
    tools.tick(hand?.pointer || null, at !== null && !session)
  }
  function hourOutside() {
    const now = new Date()
    return { clock: now.getHours() + now.getMinutes() / 60, day: 12, evening: 19, night: 23 }[
      settings.outside
    ]
  }
  function torch() {
    tools.light()
    sound.noise('click')
    report()
  }
  /** Three, two, one: in a headset there is time to look at something nice. */
  async function photo() {
    sound.wake()
    if (session)
      for (let i = 0; i < 3; i++) {
        sound.noise('click')
        await new Promise((resolve) => window.setTimeout(resolve, 700))
      }
    if (disposed) return
    const picture = await tools.photo().catch(() => null)
    sound.noise('shot', 0.25)
    if (picture) host.onPhoto(picture)
    else tell('The photo did not work.')
  }

  // -- somebody's own room -------------------------------------------------------
  /** The floor there: only something for a ray to meet. */
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 30).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial(),
  )
  ground.visible = false
  root.add(ground)
  function furnishReal() {
    if (!real) return
    const old = rooms.get(-1)
    if (old) {
      old.faces.forEach((face) => face && attract.drop(face))
      old.dispose()
    }
    const room = createCabinetRoom(root, {
      index: -1,
      offset: 0,
      spots: real.spots,
      board: { x: 0, z: 1.6, yaw: Math.PI },
      shell: null,
      glass: quality !== 'low',
    })
    rooms.set(-1, room)
    room.setCabinets(real.cabinets)
    room.faces.forEach((_face, index) => drawFace(room, index, true))
    board.putAt(room.board, 0)
  }
  function standReal(x: number, z: number) {
    const index = at?.face.index
    endMove()
    if (!real || index === undefined) return
    const head = viewer.headAt()
    at = null
    real.spots[index] = { x, z, yaw: Math.atan2(head.x - x, head.z - z) }
    furnishReal()
    report()
  }
  function clearFloor() {
    leave()
    attract.clear()
    friends?.clear()
    for (const index of [...dens.keys()]) closeDen(index)
    if (play) closePlay(play.index)
    for (const index of [...extras.keys()]) strip(index)
    for (const room of rooms.values()) room.dispose()
    rooms.clear()
  }
  /** Stands up to four cabinets on the real floor, for headsets that show the room around. */
  async function enterAr(cabinets: ArcadeCabinet[]) {
    if (!navigator.xr || disposed || session || !cabinets.length) return
    const next = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['local-floor'],
      optionalFeatures: ['hand-tracking'],
    })
    if (disposed) {
      await next.end()
      return
    }
    const back = { plan, here }
    clearFloor()
    const chosen = cabinets.slice(0, 4)
    real = {
      ...back,
      cabinets: chosen.map((cabinet, spot) => ({ ...cabinet, spot })),
      // Side by side, a step and a half ahead, all turned a little inwards.
      spots: chosen.map((_cabinet, i) => {
        const angle = (i - (chosen.length - 1) / 2) * 0.55
        return { x: Math.sin(angle) * 1.9, z: -Math.cos(angle) * 1.9, yaw: -angle }
      }),
    }
    here = -1
    scene.background = null
    gather()
    furnishReal()
    viewer.apply({ ...settings, scale: 1, height: 0, seated: false })
    resume = { x: 0, z: 0, yaw: 0 }
    await wear(next)
  }
  function leaveReal() {
    if (!real) return
    const { plan: old, here: room } = real
    clearFloor()
    real = null
    scene.background = background
    planKey = ''
    viewer.apply(settings)
    setPlan(old, room)
  }

  function footsteps() {
    const { x, z } = viewer.headAt()
    const far = Math.hypot(x - step.x, z - step.z)
    step.x = x
    step.z = z
    // A jump by teleport or lift is not a step.
    if (far > 0.004 && far < 0.5) sound.walked(far)
  }
  /** With automatic graphics: one step down when most frames of the last seconds came late. */
  let frames = 0
  let late = 0
  function watchSpeed(elapsed: number) {
    if (settings.quality !== 'auto' || quality === 'low' || !elapsed) return
    frames++
    if (elapsed > (session ? 17 : 34)) late++
    if (frames < 240) return
    const slow = late > frames * 0.5
    frames = late = 0
    if (!slow) return
    quality = quality === 'high' ? 'standard' : 'low'
    applyQuality()
    // The size of the picture in a headset is settled when it starts.
    if (session) rememberSlow()
  }
  function frame(time: number) {
    if (disposed || graphicsLost) return
    const elapsed = previous ? Math.min(250, time - previous) : 0
    previous = time
    const seconds = Math.min(0.1, elapsed / 1000)
    if (session) {
      if (settle > 0 && --settle === 0) {
        const spot = at ? placeAt(at.room, at.face) : resume
        viewer.place(spot.x, spot.z, spot.yaw)
      }
      hands.tick(seconds)
    } else {
      viewer.tick(seconds)
      moveOnScreen(seconds)
      const { camera } = viewer
      const { screen, stand: away } = at?.face.info || {}
      const den = dens.get(here)
      const tv = den?.focus ? den.placeFor(den.focus) : null
      const games = sports()
      const wide = games?.focus
        ? wideEnough(games.fov, camera.aspect)
        : !machineOn()
          ? 60
          : screen && away
            ? playFov(camera.aspect, screen.width, away - screen.z)
            : tv
              ? playFov(camera.aspect, tv.width, tv.away)
              : 60
      if (Math.abs(camera.fov - wide) > 0.1) {
        camera.fov += (wide - camera.fov) * (calm ? 1 : 1 - Math.exp(-seconds * 8))
        camera.updateProjectionMatrix()
      }
    }
    const now = performance.now()
    if (!settle) {
      if (now - looked > 250) {
        looked = now
        lookAround()
        const { x, z } = viewer.headAt()
        const room = rooms.get(here)
        const most = { low: 1, standard: 3, high: 5 }[quality]
        if (room && here >= 0)
          attract.tick(
            now,
            room.faces,
            { x, z, offset: room.offset },
            player ? at?.face || null : null,
            (face) => Boolean(friends?.busy(face)),
            settings,
            most,
          )
      }
      noticeCabinet()
      footsteps()
    }
    for (const room of rooms.values()) room.tick(now)
    liveliness(seconds, now)
    flicker(now)
    const most = { low: 1, standard: 2, high: 3 }[quality]
    for (const [index, den] of dens) den.tick(now, elapsed, index === here ? most : 0)
    dim()
    sound.tick(now, machineOn())
    runMachine(now, elapsed)
    runSports(seconds)
    tickFriends(seconds, now)
    watchSpeed(elapsed)
    report()
    post.render()
  }
  function loop() {
    previous = 0
    const asleep = session
      ? session.visibilityState === 'hidden'
      : document.visibilityState === 'hidden'
    renderer.setAnimationLoop(disposed || graphicsLost || asleep ? null : frame)
    // Friends who watch keep their picture while this page is out of sight for a moment.
    player?.pause(asleep)
    for (const den of dens.values()) den.pause(asleep)
    sound.pause(asleep)
    if (asleep) {
      attract.pause()
      release()
    }
  }
  function resize() {
    if (disposed || renderer.xr.isPresenting) return
    const { width, height } = canvas.getBoundingClientRect()
    if (!width || !height) return
    renderer.setPixelRatio(roomPixelRatio(quality, window.devicePixelRatio))
    renderer.setSize(width, height, false)
    post.setSize(width, height)
    viewer.camera.aspect = width / height
    viewer.camera.updateProjectionMatrix()
  }
  function applyQuality() {
    post.setQuality(quality)
    // Headsets: a smaller picture and softer edges, where nobody looks straight at them.
    if (!renderer.xr.isPresenting)
      renderer.xr.setFramebufferScaleFactor({ low: 0.75, standard: 1, high: 1.2 }[quality])
    renderer.xr.setFoveation({ low: 1, standard: 0.6, high: 0.2 }[quality])
    scene.environmentIntensity = quality === 'low' ? 0.2 : 0.35
    // Every surface counts every light, also a dark one.
    lamps.forEach(({ light }, index) => (light.visible = quality !== 'low' || index < 2))
    tools.spare(quality === 'low')
    lampsFor()
    resize()
  }
  function applySettings(next: ArcadeSettings) {
    const volume = settings.volume !== next.volume
    const anew = (['doors', 'festive', 'surprises', 'visitors'] as const).some(
      (key) => settings[key] !== next[key],
    )
    if (settings.quality !== next.quality)
      quality = next.quality === 'auto' ? 'standard' : next.quality
    settings = next
    if (anew) for (const index of rooms.keys()) adorn(index)
    viewer.apply(real ? { ...next, scale: 1, height: 0, seated: false } : next)
    sound.apply(next)
    if (volume) player?.volume(next.volume)
    applyQuality()
  }

  // -- mouse, touch and keys ----------------------------------------------------
  let drag: { id: number; x: number; y: number; moved: number } | null = null
  const placeOf = (event: PointerEvent, into: THREE.Vector2) => {
    const box = canvas.getBoundingClientRect()
    return into.set(
      ((event.clientX - box.left) / box.width) * 2 - 1,
      1 - ((event.clientY - box.top) / box.height) * 2,
    )
  }
  const pointed = new THREE.Vector2()
  /** The mouse belongs to a gun or a game of the game room, and not to looking around. */
  const aiming = () => !session && (guns.on || Boolean(sports()?.focus))
  const follow = (event: PointerEvent) => {
    placeOf(event, pointed)
    if (guns.on) guns.point(pointed.x, pointed.y)
    else aimAt.copy(pointed)
  }
  const menu = (event: Event) => {
    if (aiming()) event.preventDefault()
  }
  const down = (event: PointerEvent) => {
    if (aiming()) {
      event.preventDefault()
      canvas.setPointerCapture?.(event.pointerId)
      canvas.focus({ preventScroll: true })
      sound.wake()
      active()?.wake()
      follow(event)
      if (guns.on) guns.push(event.button === 2 ? 2 : 1)
      else sports()?.press(aimed())
      return
    }
    if (drag) return
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: 0 }
    canvas.setPointerCapture?.(event.pointerId)
    canvas.focus({ preventScroll: true })
    sound.wake()
    active()?.wake()
  }
  const move = (event: PointerEvent) => {
    if (aiming()) follow(event)
    if (!drag || drag.id !== event.pointerId) return
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    drag.moved += Math.abs(dx) + Math.abs(dy)
    drag.x = event.clientX
    drag.y = event.clientY
    if (drag.moved > 6 && !machineOn()) viewer.look(dx * 0.004, dy * 0.004)
  }
  const up = (event: PointerEvent) => {
    guns.push(0)
    if (aiming() && !drag) {
      if (!guns.on) sports()?.release(aimed())
      return
    }
    if (!drag || drag.id !== event.pointerId) return
    const click = drag.moved <= 6 && event.button !== 2 && event.type === 'pointerup'
    drag = null
    if (!click || session) return
    ray.setFromCamera(placeOf(event, pointed), viewer.camera)
    point(ray)
  }
  const WALK_KEYS = [
    'KeyW',
    'KeyA',
    'KeyS',
    'KeyD',
    'KeyQ',
    'KeyE',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
  ]
  const keyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.code === 'Escape' && (moving || active() || dens.get(here)?.holding)) {
      event.preventDefault()
      if (moving) endMove()
      else if (active()) leave()
      else dens.get(here)?.command('drop')
      return
    }
    const games = sports()
    if (games?.focus) {
      const push = ['Enter', 'Space'].includes(event.code)
      if (!push && event.code !== 'Escape' && !WALK_KEYS.includes(event.code)) return
      event.preventDefault()
      if (event.code === 'Escape') games.leave()
      else if (!push) keys.add(event.code)
      else if (!event.repeat) {
        sound.wake()
        games.press(aimed())
      }
      return
    }
    if (event.code === 'KeyF' && !machineOn()) {
      event.preventDefault()
      if (!event.repeat) torch()
      return
    }
    if (event.code === 'KeyN' && at && !machineOn() && at.face.cabinet.games.length > 1) {
      event.preventDefault()
      otherGame(1)
      return
    }
    const mine = machineOn()
      ? event.code in PLAY_KEYS
      : WALK_KEYS.includes(event.code) || ['Enter', 'Space', 'Digit5'].includes(event.code)
    if (!mine) return
    event.preventDefault()
    if (event.repeat) return
    sound.wake()
    active()?.wake()
    if (!machineOn() && ['Enter', 'Space', 'Digit5'].includes(event.code)) act()
    else keys.add(event.code)
  }
  const keyUp = (event: KeyboardEvent) => {
    keys.delete(event.code)
    if (['Enter', 'Space'].includes(event.code)) sports()?.release(aimed())
  }
  function release() {
    keys.clear()
    touches.clear()
    presses.release()
  }
  const lost = (event: Event) => {
    event.preventDefault()
    graphicsLost = true
    leave()
    loop()
    host.onGraphicsLost()
  }
  const listeners: [EventTarget, string, EventListener][] = [
    [canvas, 'pointerdown', down as EventListener],
    [canvas, 'pointermove', move as EventListener],
    [canvas, 'pointerup', up as EventListener],
    [canvas, 'pointercancel', up as EventListener],
    [canvas, 'contextmenu', menu],
    [canvas, 'keydown', keyDown as EventListener],
    [canvas, 'keyup', keyUp as EventListener],
    [canvas, 'blur', release],
    [canvas, 'webglcontextlost', lost],
    [window, 'blur', release],
    [document, 'visibilitychange', loop],
  ]
  listeners.forEach(([target, name, listener]) => target.addEventListener(name, listener))
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)

  async function enterVr() {
    if (!navigator.xr || disposed || session) return
    const next = await navigator.xr.requestSession('immersive-vr', {
      requiredFeatures: ['local-floor'],
      optionalFeatures: ['hand-tracking'],
    })
    if (disposed) {
      await next.end()
      return
    }
    const { x, z } = viewer.headAt()
    resume = { x, z, yaw: viewer.headYaw() }
    await wear(next)
  }
  async function wear(next: XRSession) {
    const end = () => {
      next.removeEventListener('visibilitychange', loop)
      session = null
      settle = 0
      release()
      const { x, z } = viewer.headAt()
      const yaw = viewer.headYaw()
      viewer.flat()
      if (real) leaveReal()
      else if (at) approachAgain()
      else viewer.place(x, z, yaw)
      loop()
      resize()
      report()
    }
    next.addEventListener('end', end, { once: true })
    next.addEventListener('visibilitychange', loop)
    if (settings.quality === 'auto' && quality !== 'low' && wasSlow()) {
      quality = 'low'
      applyQuality()
    }
    session = next
    try {
      await renderer.xr.setSession(next)
    } catch (error) {
      await next.end().catch(() => {})
      throw error
    }
    settle = 3
    loop()
    report()
  }
  function approachAgain() {
    if (!at) return
    const spot = placeAt(at.room, at.face)
    viewer.goTo(spot.x, spot.z, spot.yaw, { pitch: at.face.info.pitch, now: true })
  }

  applySettings(settings)
  loop()
  return {
    setPlan,
    setCabinets,
    goRoom,
    visit,
    otherGame,
    startMove,
    endMove: () => endMove(),
    setBoard: (next: ArcadeBoard) => board.draw(next.title, next.lines, next.buttons),
    setSettings: applySettings,
    coin,
    leave,
    /** Walks up to where a friend plays, and watches. */
    watch(seat: number) {
      const friend = host.party?.friends().find((other) => other.seat === seat)
      const { playing } = friend || {}
      if (!playing || !inPlan(playing.key)) return
      sound.wake()
      const index = roomOf(playing.key)
      if (index !== here) goRoom(index)
      watching = seat
      if (playing.spot !== null) {
        const face = rooms.get(index)?.faces[playing.spot]
        if (!face) {
          wanted = { room: index, spot: playing.spot }
          return
        }
        approach(playing.spot)
      }
      report()
    },
    pose,
    /** Straight to a place somebody named, a step beside them. */
    stand(at_: Pose) {
      const index = roomOf(at_.key)
      if (!inPlan(at_.key)) return false
      if (index !== here) goRoom(index)
      else leave()
      const [x, , z] = at_.at
      const [wide, deep] = [HALL.width / 2 - 0.5, row.depth(index) / 2 - 0.5]
      const near = (value: number, most: number) => Math.max(-most, Math.min(most, value))
      // Everybody has a corner of their own when the host calls them all at once.
      const first = ((host.party?.order() || 0) * 3 * Math.PI) / 4
      const others = (host.party?.friends() || []).flatMap(({ pose: friend }) =>
        friend?.key === at_.key ? [friend.at] : [],
      )
      const crowded = (x_: number, z_: number) =>
        others.some((other) => Math.hypot(other[0] - x_, other[2] - (z_ - row.middle(index))) < 0.6)
      const places = [0, 1, 2, 3, 4, 5, 6, 7].map((step) => {
        const angle = first + (step / 8) * Math.PI * 2
        return {
          x: near(x + Math.sin(angle) * 1.6, wide),
          z: row.middle(index) + near(z + Math.cos(angle) * 1.6, deep),
          angle,
        }
      })
      const open = places.filter((place) => isFree(place.x, place.z, solid))
      const free = open.find((place) => !crowded(place.x, place.z)) || open[0] || places[0]
      viewer.goTo(free.x, free.z, free.angle, { pitch: 0, now: true })
      return true
    },
    setThings,
    /** What the buttons of the page do in a living room. */
    den(action: DenAction, id?: string, extra?: DenExtra) {
      sound.wake()
      dens.get(here)?.command(action, id, extra)
      gather()
      denView = null
      report()
    },
    /** A small picture of the room as it is seen now. */
    picture() {
      post.render()
      const small = document.createElement('canvas')
      small.width = 320
      small.height = 180
      const scale = Math.max(320 / canvas.width, 180 / canvas.height)
      const [w, h] = [canvas.width * scale, canvas.height * scale]
      small.getContext('2d')?.drawImage(canvas, (320 - w) / 2, (180 - h) / 2, w, h)
      return small.toDataURL('image/webp', 0.7)
    },
    start: () => {
      active()?.wake()
      presses.tap(PAD.START, performance.now())
    },
    /** Starts the game at hand again with another engine. */
    tryCore: (core?: string) => {
      if (at) switchOn(core)
      else dens.get(here)?.tryCore(core)
      report()
    },
    /** Walks up to a game of the game room and starts it. */
    play: startSport,
    /** What the board in the game room says. */
    setScores(next: ArcadeScores) {
      scores = next
      play?.trophies.draw(next)
      report()
    },
    touch(button: number, pressed: boolean) {
      if (pressed) {
        active()?.wake()
        touches.add(button)
      } else touches.delete(button)
    },
    enterVr,
    enterAr,
    torch,
    photo,
    tell,
    /** Hangs a picture on the wall somebody looks at, in a living room. */
    hang(file: number) {
      dens.get(here)?.hang(file)
    },
    exitVr: () => session?.end(),
    dispose() {
      if (disposed) return
      leave()
      disposed = true
      renderer.setAnimationLoop(null)
      // Machines that are closing keep their place on their own, and then go.
      void session?.end().catch(() => {})
      listeners.forEach(([target, name, listener]) => target.removeEventListener(name, listener))
      observer.disconnect()
      friends?.dispose()
      request.material.map?.dispose()
      request.material.dispose()
      hands.dispose()
      guns.dispose()
      tools.dispose()
      outside.dispose()
      view.dispose()
      for (const index of [...extras.keys()]) strip(index)
      if (play) closePlay(play.index)
      sound.dispose()
      attract.clear()
      dropLive()
      for (const index of [...dens.keys()]) closeDen(index)
      for (const room of rooms.values()) room.dispose()
      rooms.clear()
      marks.clear()
      markGeometry.dispose()
      markMaterial.dispose()
      disposeTree(root)
      post.dispose()
      disposeEnvironment()
      renderer.dispose()
    },
  }
}

export type Arcade = ReturnType<typeof createArcade>
