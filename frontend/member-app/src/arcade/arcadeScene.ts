import * as THREE from 'three'
import type { ArcadeAttract, ArcadeCabinet, ArcadeGame, Look } from '../api/arcade'
import { createObservatoryLighting } from '../pages/roomLighting'
import { createRoomPost, roomPixelRatio, type RoomQuality } from '../pages/roomPost'
import { createAttract } from './attract'
import { openCabinet, type CabinetPlayer, type PlayerState } from './cabinetPlayer'
import { createCabinetRoom, type CabinetRoom, type Face } from './cabinetRoom'
import { buildBoard, disposeTree, type BoardButton } from './hall'
import { createHands } from './hands'
import {
  cabinetSpots,
  ENTRY,
  nearestCabinet,
  playSpot,
  PRACTICE_SPOT,
  roomAt,
  roomDepth,
  roomOffset,
  START,
  walls,
  type Block,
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
import { openPractice, PRACTICE } from './practice'
import { createRoomSound } from './roomSound'
import type { ArcadeSettings } from './settings'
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

export interface PlannedRoom {
  key: string
  name: string
  look: Look
  flicker?: boolean
  musicUrl?: string
}
/** One floor: a lobby, and rooms in a row behind it. */
export interface ArcadePlan {
  name: string
  rooms: PlannedRoom[]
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
  onMove: (from: number, to: number) => void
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
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  const sound = createRoomSound(settings)
  const attract = createAttract(host.attract)
  let disposed = false

  // -- the light goes along with the player -----------------------------------
  // Few lights and no shadows: a headset draws all of this twice, 72 times a
  // second. Their number never changes, because that would build every
  // material again.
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
  const rooms = new Map<number, CabinetRoom>()
  let here = -1
  /** A cabinet to walk up to as soon as it stands. */
  let wanted: { room: number; spot: number } | null = null

  function gather() {
    solid.length = 0
    solid.push(...walls(plan.rooms.length))
    for (const room of rooms.values()) solid.push(...room.solid)
  }
  function open(index: number) {
    if (rooms.has(index) || disposed) return
    const lobby = index < 0
    const planned = plan.rooms[index]
    const next = plan.rooms[index + 1]
    const room = createCabinetRoom(root, {
      index,
      spots: lobby ? [PRACTICE_SPOT] : spots,
      glass: quality !== 'low',
      shell: {
        look: ROOM_LOOKS[planned?.look || plan.rooms[0]?.look || 'neon'],
        ahead: next ? (lobby ? 'ARCADE' : next.name) : null,
        behind: lobby ? null : index ? plan.rooms[index - 1].name : 'LOBBY',
        lobby,
      },
    })
    rooms.set(index, room)
    if (lobby) room.setCabinets([{ spot: 0, games: [PRACTICE], style: 'stars', marquee: 'bulbs' }])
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
  function fill(room: CabinetRoom, cabinets: ArcadeCabinet[]) {
    const busy = at?.room === room ? at.face.index : -1
    if (busy >= 0) {
      // The machine somebody plays stays on when it is still the same.
      const now = cabinets.find((cabinet) => cabinet.spot === busy)
      if (!now?.games.some(({ uuid }) => uuid === at?.face.game?.uuid)) leave()
      else if (player) return
    }
    room.faces.forEach((face) => face && attract.drop(face))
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
    rooms.delete(index)
    room.dispose()
    gather()
  }
  /** Opens what somebody can see or soon will, and clears away what lies far behind. */
  function lookAround() {
    const { z } = viewer.headAt()
    const count = plan.rooms.length
    const now = roomAt(z, count)
    const along = z - roomOffset(now)
    const half = roomDepth(now) / 2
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
    report()
  }
  function lampsFor() {
    const look = ROOM_LOOKS[plan.rooms[here]?.look || plan.rooms[0]?.look || 'neon']
    const depth = roomDepth(here)
    background.set(look.haze)
    sky.color.set(look.sky)
    sky.groundColor.set(look.ground)
    sky.intensity = look.ambient
    lamps.forEach(({ light, x, along }, index) => {
      light.color.set(look.neon[index === 0 || index === 3 ? 0 : 1])
      light.intensity = look.lamps
      light.position.set(x, 3, roomOffset(here) + along * depth)
    })
  }
  /** Lamps that fail now and then: slowly, and never for people who asked for calm. */
  function flicker(time: number) {
    const planned = plan.rooms[here]
    if (!planned?.flicker || calm) return
    const { lamps: full } = ROOM_LOOKS[planned.look]
    lamps.forEach(({ light }, index) => {
      const beat = Math.sin(Math.floor(time / 420) * 12.9898 + index * 78.2) * 43758.5453
      light.intensity = beat - Math.floor(beat) < 0.12 ? full * 0.25 : full
    })
  }

  /** Builds a floor. The same floor again changes nothing. */
  function setPlan(next: ArcadePlan, room = -1) {
    const key = JSON.stringify(next)
    if (key !== planKey) {
      planKey = key
      plan = next
      leave()
      attract.clear()
      for (const opened of rooms.values()) opened.dispose()
      rooms.clear()
      goRoom(Math.min(room, next.rooms.length - 1))
    } else if (room !== here) goRoom(room)
  }
  /** Straight to a room, as with the lift. */
  function goRoom(index: number) {
    leave()
    const spot = index < 0 ? START : ENTRY
    const offset = roomOffset(index)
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

  function idlePrompt(room: CabinetRoom, face: Face) {
    if (!face.game) return ''
    if (player && at?.room === room && at.face === face) {
      const state = player.state()
      if (state === 'failed') return 'OUT OF ORDER'
      if (state === 'time-up') return 'TIME IS UP'
      return 'STARTING…'
    }
    return ARCADE_PLATFORMS.includes(face.game.platform) ? 'INSERT COIN' : 'COIN TO PLAY'
  }
  function drawFace(room: CabinetRoom, index: number, force = false) {
    const face = room.faces[index]
    face?.redraw(idlePrompt(room, face), force)
  }

  // -- the machine that is on ------------------------------------------------
  let player: CabinetPlayer | null = null
  /** The cabinet somebody stands at. */
  let at: { room: CabinetRoom; face: Face } | null = null
  let coins = 0
  let wasRunning = false
  /** Machines being switched off: their last frames still have to run. */
  const closing = new Set<CabinetPlayer>()
  let live: { texture: THREE.CanvasTexture; key: string } | null = null
  const presses = createPresses((who, button, value) => player?.press(who, button, value))
  let panel = createPanel()
  const due = createPacer()
  const keys = new Set<string>()
  const touches = new Set<number>()
  let moving = false

  let last = ''
  function report() {
    const face = at?.face
    const view: ArcadeView = {
      room: here,
      at: face ? face.index : -1,
      game: face?.game || null,
      games: face?.cabinet.games.length || 0,
      choice: face?.choice || 0,
      machine: player ? player.state() : null,
      message: player?.message() || '',
      core: player?.core() || '',
      cores: player?.cores() || [],
      inVr: Boolean(session),
      moving,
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
  function resetScreen(face: Face, room: CabinetRoom) {
    face.rest()
    dropLive()
    drawFace(room, face.index, true)
  }

  function switchOff() {
    if (!player || !at) return
    const old = player
    presses.release()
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
    panel = createPanel(at.face.cabinet.buttons, at.face.cabinet.four_way)
    player =
      game.uuid === PRACTICE.uuid
        ? openPractice()
        : openCabinet(game, {
            volume: settings.volume,
            keepPlace: settings.keepPlace,
            core: core || game.core || host.engineFor(game.uuid) || undefined,
          })
    drawFace(at.room, at.face.index)
  }
  function stand(room: CabinetRoom | null, face: Face | null) {
    if ((at?.face || null) === face) return
    switchOff()
    at = room && face ? { room, face } : null
    report()
  }
  /** Where to stand and how to look, to play a machine. */
  function placeAt(room: CabinetRoom, face: Face) {
    const spot = playSpot(face.spot, face.info.stand)
    return { ...spot, z: spot.z + room.offset }
  }
  /** Walks up to a cabinet of the room somebody is in. */
  function approach(index: number) {
    const room = rooms.get(here)
    const face = room?.faces[index]
    if (!room || !face?.game) return
    const spot = placeAt(room, face)
    stand(room, face)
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
    if (!player || player.state() === 'failed') switchOn()
    else player.wake()
    if (ARCADE_PLATFORMS.includes(game.platform)) {
      if (player?.state() === 'running' && wasRunning) presses.tap(PAD.COIN, performance.now())
      else if (game.uuid !== PRACTICE.uuid) coins++
    }
    report()
  }
  function leave() {
    if (!at) return
    switchOff()
    at = null
    keys.clear()
    touches.clear()
    report()
  }
  /** The next game of a cabinet that holds several. */
  function otherGame(step: number) {
    if (!at || at.face.cabinet.games.length < 2) return
    switchOff()
    attract.drop(at.face)
    at.room.choose(at.face, at.face.choice + step)
    drawFace(at.room, at.face.index, true)
    report()
  }
  const machineOn = () => Boolean(player) && player?.state() !== 'failed'

  function runMachine(time: number, elapsed: number) {
    closing.forEach((old) => old.pump(time))
    if (!player || !at) return
    const gamepads = Array.from(navigator.getGamepads?.() || []).filter((pad) => pad !== null)
    const first = new Set<number>(touches)
    for (const key of keys) if (key in PLAY_KEYS) first.add(PLAY_KEYS[key])
    if (session) readHands(hands.sources()).forEach((button) => first.add(button))
    gamepads.slice(0, 4).forEach((pad, index) => {
      const down = readGamepad(pad)
      if (index === 0) down.forEach((button) => first.add(button))
      else presses.update(index, down, time)
    })
    presses.update(0, panel(first), time)
    for (let i = due(elapsed); i > 0; i--) player.pump(time)
    const running = player.state() === 'running'
    if (running && !wasRunning) {
      player.wake()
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
    if (!at || !room || here < 0) return
    switchOff()
    moving = true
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
    if (to !== undefined && from !== undefined && to !== from) host.onMove(from, to)
    report()
  }

  // -- walking and looking on a screen ---------------------------------------
  let padUsed = false
  function moveOnScreen(seconds: number) {
    if (machineOn()) return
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
      if (use && !padUsed && at) coin()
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
  /** Standing at a cabinet follows from where the head is, unless a machine holds it. */
  function noticeCabinet() {
    if (viewer.gliding || moving) return
    const { x, z } = viewer.headAt()
    if (player && at) {
      const spot = placeAt(at.room, at.face)
      if (Math.hypot(spot.x - x, spot.z - z) > at.face.info.stand + 0.9) leave()
      return
    }
    const room = rooms.get(here)
    const near = room ? nearestCabinet(x, z - room.offset, room.spots, 0.75) : -1
    const face = room?.faces[near]
    if (room && face?.game) stand(room, face)
    else stand(null, null)
  }

  const ray = new THREE.Raycaster()
  function point(from: THREE.Raycaster) {
    // The targets are invisible, which a ray does not mind.
    const targets: THREE.Object3D[] = [board.face, ...marks.children]
    for (const room of rooms.values()) {
      if (room.floor) targets.push(room.floor)
      if (room.lift) targets.push(room.lift)
      if (Math.abs(room.index - here) < 1)
        room.faces.forEach((face) => face && targets.push(face.target))
    }
    const hit = from.intersectObjects(targets, false)[0]
    if (!hit) {
      endMove()
      return
    }
    const { object } = hit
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
      const wide =
        machineOn() && screen && away ? playFov(camera.aspect, screen.width, away - screen.z) : 60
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
            settings,
            most,
          )
      }
      noticeCabinet()
      footsteps()
    }
    for (const room of rooms.values()) room.tick(now)
    flicker(now)
    sound.tick(now, machineOn())
    runMachine(now, elapsed)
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
    player?.pause(asleep)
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
    resize()
  }
  function applySettings(next: ArcadeSettings) {
    const volume = settings.volume !== next.volume
    if (settings.quality !== next.quality)
      quality = next.quality === 'auto' ? 'standard' : next.quality
    settings = next
    viewer.apply(next)
    sound.apply(next)
    if (volume) player?.volume(next.volume)
    applyQuality()
  }

  // -- mouse, touch and keys ----------------------------------------------------
  let drag: { id: number; x: number; y: number; moved: number } | null = null
  const down = (event: PointerEvent) => {
    if (drag) return
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: 0 }
    canvas.setPointerCapture?.(event.pointerId)
    canvas.focus({ preventScroll: true })
    sound.wake()
    player?.wake()
  }
  const move = (event: PointerEvent) => {
    if (!drag || drag.id !== event.pointerId) return
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    drag.moved += Math.abs(dx) + Math.abs(dy)
    drag.x = event.clientX
    drag.y = event.clientY
    if (drag.moved > 6 && !machineOn()) viewer.look(dx * 0.004, dy * 0.004)
  }
  const up = (event: PointerEvent) => {
    if (!drag || drag.id !== event.pointerId) return
    const click = drag.moved <= 6 && event.type === 'pointerup'
    drag = null
    if (!click || session) return
    const box = canvas.getBoundingClientRect()
    ray.setFromCamera(
      new THREE.Vector2(
        ((event.clientX - box.left) / box.width) * 2 - 1,
        1 - ((event.clientY - box.top) / box.height) * 2,
      ),
      viewer.camera,
    )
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
    if (event.code === 'Escape' && (moving || (at && player))) {
      event.preventDefault()
      if (moving) endMove()
      else leave()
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
    player?.wake()
    if (!machineOn() && ['Enter', 'Space', 'Digit5'].includes(event.code)) coin()
    else keys.add(event.code)
  }
  const keyUp = (event: KeyboardEvent) => {
    keys.delete(event.code)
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
    })
    if (disposed) {
      await next.end()
      return
    }
    const end = () => {
      next.removeEventListener('visibilitychange', loop)
      session = null
      settle = 0
      release()
      const { x, z } = viewer.headAt()
      const yaw = viewer.headYaw()
      viewer.flat()
      if (at) approachAgain()
      else viewer.place(x, z, yaw)
      loop()
      resize()
      report()
    }
    next.addEventListener('end', end, { once: true })
    next.addEventListener('visibilitychange', loop)
    const { x, z } = viewer.headAt()
    resume = { x, z, yaw: viewer.headYaw() }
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
    start: () => {
      player?.wake()
      presses.tap(PAD.START, performance.now())
    },
    /** Starts the game at hand again with another engine. */
    tryCore: (core: string) => {
      switchOn(core)
      report()
    },
    touch(button: number, pressed: boolean) {
      if (pressed) {
        player?.wake()
        touches.add(button)
      } else touches.delete(button)
    },
    enterVr,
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
      hands.dispose()
      sound.dispose()
      attract.clear()
      dropLive()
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
