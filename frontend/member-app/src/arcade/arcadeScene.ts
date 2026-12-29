import * as THREE from 'three'
import type { ArcadeGame } from '../api/arcade'
import { createObservatoryLighting } from '../pages/roomLighting'
import { createRoomPost, roomPixelRatio } from '../pages/roomPost'
import {
  buildCabinets,
  canvasTexture,
  COIN_SLOT,
  drawIdle,
  drawMarquee,
  gameHue,
  SCREEN,
} from './cabinetMesh'
import { openCabinet, type CabinetPlayer, type PlayerState } from './cabinetPlayer'
import { buildBoard, buildHall, type BoardButton } from './hall'
import { createHands } from './hands'
import { blocks, cabinetSpots, nearestCabinet, PLAY_DISTANCE, playSpot, START } from './layout'
import { createPacer, createPresses, PAD, PLAY_KEYS, readGamepad, readHands } from './pads'
import type { ArcadeSettings } from './settings'
import { createViewer } from './viewer'

const ARCADE_PLATFORMS = ['ARCADE', 'NEOGEO']
/** How far down to look at a cabinet's screen from where its player stands. */
const PLAY_PITCH = -0.27
const PLAY_FOV = 42
/** Half of what has to fit across: the screen and a little of the cabinet. */
const PLAY_WIDTH = 0.36 / 0.88

/** A tall phone picture needs a wider view, or the sides of the screen fall off. */
export function playFov(aspect: number) {
  const needed = THREE.MathUtils.radToDeg(2 * Math.atan(PLAY_WIDTH / aspect))
  return Math.min(95, Math.max(PLAY_FOV, needed))
}

export interface ArcadeView {
  /** The cabinet somebody stands at, or -1. */
  at: number
  game: ArcadeGame | null
  /** Null while the machine is off. */
  machine: PlayerState | null
  message: string
  core: string
  cores: string[]
  inVr: boolean
}

export interface ArcadeBoard {
  title: string
  lines: string[]
  buttons: BoardButton[]
}

interface ArcadeHost {
  settings: ArcadeSettings
  onView: (view: ArcadeView) => void
  onBoard: (action: string) => void
  onGraphicsLost: () => void
}

export function createArcade(canvas: HTMLCanvasElement, host: ArcadeHost) {
  let settings = host.settings
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'low-power',
  })
  renderer.xr.enabled = true
  renderer.xr.setReferenceSpaceType('local-floor')
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#07070d')
  const disposeEnvironment = createObservatoryLighting(renderer, scene)
  const root = new THREE.Group()
  scene.add(root)
  const { floor } = buildHall(root)
  const board = buildBoard(root)
  const spots = cabinetSpots()
  const solid = blocks(spots)
  const { cabinets, materials, paint } = buildCabinets(root, spots)
  const viewer = createViewer(scene, solid)
  const post = createRoomPost(renderer, scene, viewer.camera)
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

  // -- what is on each cabinet ----------------------------------------------
  const faces = cabinets.map((cabinet) => {
    const marquee = canvasTexture(512, 148)
    const idle = canvasTexture(400, 300)
    const lit = new THREE.MeshBasicMaterial({ map: marquee.texture })
    const screen = new THREE.MeshBasicMaterial({ map: idle.texture })
    return {
      ...cabinet,
      marqueeArt: marquee,
      idleArt: idle,
      lit,
      idleMaterial: screen,
      game: null as ArcadeGame | null,
      cover: undefined as HTMLImageElement | undefined,
      prompt: '',
    }
  })
  let gamesRevision = 0
  let disposed = false

  function idlePrompt(index: number) {
    const face = faces[index]
    if (!face.game) return ''
    if (player && at === index) {
      const state = player.state()
      if (state === 'failed') return 'OUT OF ORDER'
      if (state === 'time-up') return 'TIME IS UP'
      return 'STARTING…'
    }
    return ARCADE_PLATFORMS.includes(face.game.platform) ? 'INSERT COIN' : 'COIN TO PLAY'
  }
  function drawFace(index: number, force = false) {
    const face = faces[index]
    const prompt = idlePrompt(index)
    if (!face.game || !face.idleArt.context || (!force && prompt === face.prompt)) return
    face.prompt = prompt
    drawIdle(
      face.idleArt.context,
      { title: face.game.name, prompt },
      gameHue(face.game.name),
      face.cover,
    )
    face.idleArt.texture.needsUpdate = true
  }
  function setGames(games: ArcadeGame[]) {
    const revision = ++gamesRevision
    const kept = player?.game.uuid
    if (kept && games[at]?.uuid !== kept) leave()
    faces.forEach((face, index) => {
      const game = games[index] || null
      face.game = game
      face.cover = undefined
      face.prompt = ''
      paint(index, game ? gameHue(game.name) : null)
      face.marquee.material = game ? face.lit : materials.off
      if (face.screen.material !== live?.material)
        face.screen.material = game ? face.idleMaterial : materials.off
      if (!game) return
      if (face.marqueeArt.context) {
        drawMarquee(face.marqueeArt.context, game.name, gameHue(game.name))
        face.marqueeArt.texture.needsUpdate = true
      }
      drawFace(index, true)
      if (!game.cover_url) return
      const cover = new Image()
      // Covers from elsewhere may only be drawn when their server allows it.
      cover.crossOrigin = 'anonymous'
      cover.onload = () => {
        if (disposed || revision !== gamesRevision) return
        face.cover = cover
        drawFace(index, true)
      }
      cover.src = game.cover_url
    })
    report()
  }

  // -- the machine that is on ------------------------------------------------
  let player: CabinetPlayer | null = null
  let at = -1
  let coins = 0
  let wasRunning = false
  /** Machines being switched off: their last frames still have to run. */
  const closing = new Set<CabinetPlayer>()
  let live: {
    material: THREE.MeshBasicMaterial
    texture: THREE.CanvasTexture
    key: string
  } | null = null
  const presses = createPresses((who, button, value) => player?.press(who, button, value))
  const due = createPacer()
  const keys = new Set<string>()
  const touches = new Set<number>()

  let last = ''
  function report() {
    const view: ArcadeView = {
      at,
      game: at < 0 ? null : faces[at].game,
      machine: player ? player.state() : null,
      message: player?.message() || '',
      core: player?.core() || '',
      cores: player?.cores() || [],
      inVr: Boolean(session),
    }
    const key = JSON.stringify(view)
    if (key === last || disposed) return
    last = key
    host.onView(view)
  }

  function dropLive() {
    if (!live) return
    live.texture.dispose()
    live.material.dispose()
    live = null
  }
  function showLive() {
    const picture = player?.canvas()
    if (!player || !picture || !picture.width || player.state() !== 'running') return
    const face = faces[at]
    const key = `${picture.width}x${picture.height}`
    if (!live || live.key !== key || live.texture.image !== picture) {
      dropLive()
      const texture = new THREE.CanvasTexture(picture)
      texture.colorSpace = THREE.SRGBColorSpace
      texture.generateMipmaps = false
      texture.minFilter = THREE.LinearFilter
      live = { texture, key, material: new THREE.MeshBasicMaterial({ map: texture }) }
      const shape = picture.width / picture.height
      const wide = Math.min(SCREEN.width, SCREEN.height * shape)
      face.screen.scale.set(wide, wide / shape, 1)
      face.screen.material = live.material
    }
    live.texture.needsUpdate = true
  }
  function resetScreen(index: number) {
    const face = faces[index]
    face.screen.scale.set(SCREEN.width, SCREEN.height, 1)
    face.screen.material = face.game ? face.idleMaterial : materials.off
    dropLive()
    drawFace(index, true)
  }

  function switchOff() {
    if (!player) return
    const old = player
    const index = at
    presses.release()
    player = null
    coins = 0
    wasRunning = false
    closing.add(old)
    void old.close().finally(() => closing.delete(old))
    resetScreen(index)
  }
  function switchOn(core?: string) {
    const game = at < 0 ? null : faces[at].game
    if (!game) return
    switchOff()
    player = openCabinet(game, { volume: settings.volume, keepPlace: settings.keepPlace, core })
    drawFace(at)
  }
  function stand(index: number) {
    if (at === index) return
    switchOff()
    at = index
    report()
  }
  /** Walks up to a cabinet. */
  function approach(index: number) {
    if (!faces[index]?.game) return
    const spot = playSpot(spots[index])
    stand(index)
    viewer.goTo(spot.x, spot.z, spot.yaw, { pitch: PLAY_PITCH, now: calm || Boolean(session) })
  }
  function coin() {
    if (at < 0 || !faces[at].game) return
    if (!player || player.state() === 'failed') switchOn()
    else player.wake()
    if (ARCADE_PLATFORMS.includes(faces[at].game!.platform)) {
      if (player?.state() === 'running') presses.tap(PAD.COIN, performance.now())
      else coins++
    }
    report()
  }
  function leave() {
    if (at < 0) return
    switchOff()
    at = -1
    keys.clear()
    touches.clear()
    report()
  }
  const machineOn = () => Boolean(player) && player?.state() !== 'failed'

  function runMachine(time: number, elapsed: number) {
    closing.forEach((old) => old.pump(time))
    if (!player) return
    const gamepads = Array.from(navigator.getGamepads?.() || []).filter((pad) => pad !== null)
    const first = new Set<number>(touches)
    for (const key of keys) if (key in PLAY_KEYS) first.add(PLAY_KEYS[key])
    if (session) readHands(hands.sources()).forEach((button) => first.add(button))
    gamepads.slice(0, 4).forEach((pad, index) => {
      const down = readGamepad(pad)
      if (index === 0) down.forEach((button) => first.add(button))
      else presses.update(index, down, time)
    })
    presses.update(0, first, time)
    for (let i = due(elapsed); i > 0; i--) player.pump(time)
    const running = player.state() === 'running'
    if (running && !wasRunning) {
      player.wake()
      // Boards check themselves first, and lose a coin that comes too early.
      for (; coins > 0; coins--) presses.tap(PAD.COIN, time, 2500)
    }
    if (running !== wasRunning && !running && live) resetScreen(at)
    wasRunning = running
    showLive()
    if (!running) drawFace(at)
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
      if (use && !padUsed && at >= 0) coin()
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
    if (viewer.gliding) return
    const { x, z } = viewer.headAt()
    if (player) {
      const stand = playSpot(spots[at])
      if (Math.hypot(stand.x - x, stand.z - z) > PLAY_DISTANCE + 0.9) leave()
      return
    }
    const near = nearestCabinet(x, z, spots, 0.75)
    stand(near >= 0 && faces[near].game ? near : -1)
  }

  const ray = new THREE.Raycaster()
  const targets = cabinets.map((cabinet) => cabinet.target)
  function point(from: THREE.Raycaster) {
    // The targets are invisible, which a ray does not mind.
    const hit = from.intersectObjects([board.face, floor, ...targets], false)[0]
    if (!hit) return
    if (hit.object === board.face) {
      const action = hit.uv && board.actionAt(hit.uv)
      if (action) host.onBoard(action)
    } else if (hit.object === floor) {
      if (session && settings.move === 'walk') return
      if (session) viewer.teleport(hit.point.x, hit.point.z)
      else viewer.goTo(hit.point.x, hit.point.z, viewer.headYaw(), { now: calm })
    } else {
      const index = hit.object.userData.cabinet as number
      if (index === at) coin()
      else approach(index)
    }
  }

  const slotAt = new THREE.Vector3()
  const hands = createHands(renderer, scene, {
    viewer,
    solid,
    settings: () => settings,
    playing: machineOn,
    slot: () => (at < 0 ? null : cabinets[at].place.localToWorld(slotAt.copy(COIN_SLOT))),
    coin,
    leave,
    point,
  })

  // -- drawing ----------------------------------------------------------------
  let session: XRSession | null = null
  /** The headset says where the head is with its first frame, not before. */
  let settle = 0
  let previous = 0
  let graphicsLost = false
  function frame(time: number) {
    if (disposed || graphicsLost) return
    const elapsed = previous ? Math.min(250, time - previous) : 0
    previous = time
    const seconds = Math.min(0.1, elapsed / 1000)
    if (session) {
      if (settle > 0 && --settle === 0) {
        const spot = at >= 0 ? playSpot(spots[at]) : START
        viewer.place(spot.x, spot.z, spot.yaw)
      }
      hands.tick(seconds)
    } else {
      viewer.tick(seconds)
      moveOnScreen(seconds)
      const { camera } = viewer
      const wanted = machineOn() ? playFov(camera.aspect) : 60
      if (Math.abs(camera.fov - wanted) > 0.1) {
        camera.fov += (wanted - camera.fov) * (calm ? 1 : 1 - Math.exp(-seconds * 8))
        camera.updateProjectionMatrix()
      }
    }
    if (!settle) noticeCabinet()
    runMachine(performance.now(), elapsed)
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
    if (asleep) release()
  }
  function resize() {
    if (disposed || renderer.xr.isPresenting) return
    const { width, height } = canvas.getBoundingClientRect()
    if (!width || !height) return
    renderer.setPixelRatio(roomPixelRatio(settings.quality, window.devicePixelRatio))
    renderer.setSize(width, height, false)
    post.setSize(width, height)
    viewer.camera.aspect = width / height
    viewer.camera.updateProjectionMatrix()
  }
  function applySettings(next: ArcadeSettings) {
    const volume = settings.volume !== next.volume
    settings = next
    viewer.apply(next)
    post.setQuality(next.quality)
    if (volume) player?.volume(next.volume)
    // Headsets: a smaller picture and softer edges, where nobody looks straight at them.
    if (!renderer.xr.isPresenting)
      renderer.xr.setFramebufferScaleFactor({ low: 0.75, standard: 1, high: 1.2 }[next.quality])
    renderer.xr.setFoveation({ low: 1, standard: 0.6, high: 0.2 }[next.quality])
    scene.environmentIntensity = next.quality === 'low' ? 0.2 : 0.35
    resize()
  }

  // -- mouse, touch and keys ----------------------------------------------------
  let drag: { id: number; x: number; y: number; moved: number } | null = null
  const down = (event: PointerEvent) => {
    if (drag) return
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: 0 }
    canvas.setPointerCapture?.(event.pointerId)
    canvas.focus({ preventScroll: true })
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
    if (event.code === 'Escape' && at >= 0 && player) {
      event.preventDefault()
      leave()
      return
    }
    const mine = machineOn()
      ? event.code in PLAY_KEYS
      : WALK_KEYS.includes(event.code) || ['Enter', 'Space', 'Digit5'].includes(event.code)
    if (!mine) return
    event.preventDefault()
    if (event.repeat) return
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
      if (at >= 0) approachAgain()
      else viewer.place(x, z, yaw)
      loop()
      resize()
      report()
    }
    next.addEventListener('end', end, { once: true })
    next.addEventListener('visibilitychange', loop)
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
    const spot = playSpot(spots[at])
    viewer.goTo(spot.x, spot.z, spot.yaw, { pitch: PLAY_PITCH, now: true })
  }

  applySettings(settings)
  loop()
  return {
    setGames,
    setBoard: (next: ArcadeBoard) => board.draw(next.title, next.lines, next.buttons),
    setSettings: applySettings,
    approach,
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
      dropLive()
      faces.forEach((face) => {
        face.marqueeArt.texture.dispose()
        face.idleArt.texture.dispose()
        face.lit.dispose()
        face.idleMaterial.dispose()
      })
      root.traverse((item) => {
        if (!(item instanceof THREE.Mesh)) return
        item.geometry.dispose()
        for (const material of [item.material].flat() as (THREE.Material & {
          map?: THREE.Texture | null
        })[]) {
          material.map?.dispose()
          material.dispose()
        }
        if (item instanceof THREE.InstancedMesh) item.dispose()
      })
      post.dispose()
      disposeEnvironment()
      renderer.dispose()
    },
  }
}

export type Arcade = ReturnType<typeof createArcade>
