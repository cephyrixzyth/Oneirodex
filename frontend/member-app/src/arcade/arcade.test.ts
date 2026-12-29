import { afterEach, describe, expect, it, vi } from 'vitest'
import { openCabinet, type CabinetPage } from './cabinetPlayer'
import type { ArcadeCabinet, ArcadeRoomCard } from '../api/arcade'
import { boardFor, moveCabinet, nextChoice, settingFor } from './arcadeBoard'
import { cabinetLook } from './cabinetLook'
import type { ArcadeView } from './arcadeScene'
import {
  blocks,
  CABINETS_PER_HALL,
  cabinetSpots,
  createRow,
  DEN_DEPTH,
  HALL,
  isFree,
  LOBBY_BOARD,
  nearestCabinet,
  playSpot,
  slide,
  START,
  teleportArc,
} from './layout'
import {
  createPacer,
  createPanel,
  createPresses,
  PAD,
  readGamepad,
  readHands,
  type PadLike,
} from './pads'
import { createCatch } from './practice'
import { cleanSettings, DEFAULTS, loadSettings, saveSettings } from './settings'
import { hallFloors, ownFloors } from './useArcadeFloors'

const pad = (buttons: number[], axes: number[] = [], mapping = 'standard'): PadLike => ({
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: buttons.includes(i) })),
  axes,
  mapping,
})

describe('the hall', () => {
  const spots = cabinetSpots()
  const solid = blocks(spots)

  it('has a free place to play in front of every cabinet', () => {
    expect(spots).toHaveLength(CABINETS_PER_HALL)
    expect(isFree(START.x, START.z, solid)).toBe(true)
    spots.forEach((spot, index) => {
      const stand = playSpot(spot)
      expect(isFree(stand.x, stand.z, solid)).toBe(true)
      expect(nearestCabinet(stand.x, stand.z, spots)).toBe(index)
    })
  })

  it('keeps cabinets apart', () => {
    const cabinets = solid.slice(0, spots.length)
    cabinets.forEach((a, i) =>
      cabinets.slice(i + 1).forEach((b) => {
        const apart = a.maxX <= b.minX || b.maxX <= a.minX || a.maxZ <= b.minZ || b.maxZ <= a.minZ
        expect(apart).toBe(true)
      }),
    )
  })

  it('stops at walls and cabinets, and slides along them', () => {
    const wall = slide(0, 2, 0, 50, createRow([HALL.depth]).walls())
    expect(isFree(wall.x, wall.z, createRow([HALL.depth]).walls())).toBe(true)
    // Straight at the middle row, in one long frame: it does not jump through.
    const row = slide(-2.7, 0, 5, 0.4, solid)
    expect(row.x).toBeLessThan(-1)
    expect(row.z).toBeCloseTo(0.4)
  })

  it('joins the lobby and the rooms with doors, and nothing else', () => {
    const lobby = blocks([], { board: LOBBY_BOARD })
    // A living room between two halls.
    const row = createRow([HALL.depth, DEN_DEPTH, HALL.depth])
    const floor = [...row.walls(), ...lobby]
    expect(row.at(slide(0, 2.7, 0, -200, floor).z)).toBe(2)
    // Beside the door is a wall.
    expect(row.at(slide(-3, 0, 0, -200, floor).z)).toBe(-1)
    // Without rooms the lobby is closed.
    const closed = createRow([])
    expect(closed.at(slide(0, 2.7, 0, -200, closed.walls()).z)).toBe(-1)
    for (const room of [-1, 0, 1, 2]) expect(row.at(row.middle(room))).toBe(room)
  })

  it('leaves a free spot open to walk over', () => {
    const { x, z } = spots[0]
    expect(isFree(x, z, blocks(spots, { stands: spots.map((_, i) => i !== 0) }))).toBe(true)
    expect(isFree(x, z, blocks(spots, { stands: spots.map(() => true) }))).toBe(false)
  })

  it('lets somebody who is inside a cabinet walk out', () => {
    const { x, z } = spots[0]
    const out = slide(x, z, 2, 0, solid)
    expect(isFree(out.x, out.z, solid)).toBe(true)
  })

  it('throws the teleport arc to the floor', () => {
    const ahead = teleportArc([0, 1.4, 6], [0, 0.2, -0.98])
    expect(ahead.landed).toBe(true)
    expect(ahead.z).toBeLessThan(3)
    expect(ahead.points.at(-1)?.[1]).toBe(0)
  })
})

describe('controls', () => {
  it('reads a gamepad and an arcade stick', () => {
    expect(readGamepad(pad([0, 8, 9]))).toEqual(new Set([PAD.B, PAD.COIN, PAD.START]))
    expect(readGamepad(pad([], [-1, 0.9]))).toEqual(new Set([PAD.LEFT, PAD.DOWN]))
    const hat = (value: number) => readGamepad(pad([], [0, 0, 0, 0, 0, 0, 0, 0, 0, value], ''))
    expect(hat(-1)).toEqual(new Set([PAD.UP]))
    expect(hat(-5 / 7)).toEqual(new Set([PAD.UP, PAD.RIGHT]))
    expect(hat(1 / 7)).toEqual(new Set([PAD.DOWN]))
    // The resting value of a hat.
    expect(hat(1.28)).toEqual(new Set())
  })

  it('reads headset controllers', () => {
    const left = { handedness: 'left', gamepad: pad([3], [0, 0, 1, 0]) }
    const right = { handedness: 'right', gamepad: pad([0, 1, 5]) }
    expect(readHands([left, right])).toEqual(new Set([PAD.START, PAD.RIGHT, PAD.B, PAD.A]))
    // The grip takes coins and the right stick click leaves: neither reaches the game.
    expect(readHands([{ handedness: 'right', gamepad: pad([1, 3]) }])).toEqual(new Set())
  })

  it('sends one press and one release, and counts coins one by one', () => {
    const sent: string[] = []
    const presses = createPresses((player, button, value) =>
      sent.push(`${player}:${button}:${value}`),
    )
    presses.update(0, new Set([PAD.B]), 0)
    presses.update(0, new Set([PAD.B]), 16)
    presses.update(0, new Set(), 32)
    expect(sent).toEqual(['0:0:1', '0:0:0'])

    sent.length = 0
    presses.tap(PAD.COIN, 100)
    presses.tap(PAD.COIN, 100)
    for (let now = 100; now < 700; now += 16) presses.update(0, new Set(), now)
    expect(sent).toEqual(['0:2:1', '0:2:0', '0:2:1', '0:2:0'])

    sent.length = 0
    presses.update(1, new Set([PAD.A]), 800)
    presses.release()
    expect(sent).toEqual(['1:8:1', '1:8:0'])
  })

  it('gives a cabinet its own buttons and a four-way stick', () => {
    const plain = new Set([PAD.B, PAD.UP, PAD.LEFT])
    expect(createPanel()(plain)).toBe(plain)
    const swapped = createPanel([PAD.A, PAD.B, -1, -1, -1, -1])
    expect(swapped(new Set([PAD.B, PAD.Y, PAD.START]))).toEqual(new Set([PAD.A, PAD.START]))
    const maze = createPanel(undefined, true)
    expect(maze(new Set([PAD.LEFT]))).toEqual(new Set([PAD.LEFT]))
    // The newest direction wins, and the old one is back when it is let go.
    expect(maze(new Set([PAD.LEFT, PAD.UP]))).toEqual(new Set([PAD.UP]))
    expect(maze(new Set([PAD.LEFT, PAD.UP]))).toEqual(new Set([PAD.UP]))
    expect(maze(new Set([PAD.LEFT]))).toEqual(new Set([PAD.LEFT]))
  })

  it('plays the practice game to the end', () => {
    const game = createCatch(() => 0.5)
    // Everything falls down the middle, where the player stands.
    for (let i = 0; i < 60 * 60 + 10; i++) game.step(new Set())
    expect(game.over).toBe(true)
    expect(game.score).toBeGreaterThan(50)
    const away = createCatch(() => 0.5)
    for (let i = 0; i < 60 * 60; i++) away.step(new Set([PAD.LEFT]))
    expect(away.x).toBe(24)
    expect(away.score).toBeLessThan(3)
  })

  it.each([60, 72, 90, 120])('runs 60 game frames a second on a %i Hz screen', (rate) => {
    const due = createPacer()
    let frames = 0
    for (let i = 0; i < rate * 10; i++) frames += due(1000 / rate)
    expect(frames).toBeGreaterThan(590)
    expect(frames).toBeLessThan(610)
  })

  it('does not race to catch up after a pause', () => {
    const due = createPacer()
    expect(due(5000)).toBeLessThanOrEqual(2)
  })
})

describe('floors and cabinets', () => {
  const game = { uuid: 'g-1', name: 'Dot Tester', platform: 'ARCADE', cover_url: null }

  it('spreads every game over halls and floors', () => {
    const floors = hallFloors(9, 'arcade', 'a|b')
    expect(floors.map(({ name, rooms }) => [name, rooms.length])).toEqual([
      ['Ground floor', 8],
      ['Floor 1', 1],
    ])
    expect(floors[1].rooms[0]).toMatchObject({ key: 'hall|arcade|9|a|b', name: 'Hall 9' })
  })

  it('puts own rooms on the floors that have any', () => {
    const room = (id: number, floor: number) =>
      ({ id, floor, name: `R${id}`, look: 'neon', music_id: id === 2 ? 7 : null }) as ArcadeRoomCard
    const floors = ownFloors([room(1, 0), room(2, 0), room(3, 4)])
    expect(floors.map(({ name, rooms }) => [name, rooms.map(({ key }) => key)])).toEqual([
      ['Ground floor', ['room|1', 'room|2']],
      ['Floor 4', ['room|3']],
    ])
    expect(floors[0].rooms.map(({ musicUrl }) => musicUrl)).toEqual([
      '',
      '/api/arcade/files/7/content',
    ])
  })

  it('moves a cabinet, and swaps when the spot is taken', () => {
    const at = (spot: number, number: number) => ({ spot, number, games: [game] })
    const spots = (list: ArcadeCabinet[]) => list.map(({ spot, number }) => [number, spot])
    expect(spots(moveCabinet([at(0, 1), at(5, 2)], 0, 5))).toEqual([
      [1, 5],
      [2, 0],
    ])
    expect(spots(moveCabinet([at(0, 1), at(5, 2)], 0, 9))).toEqual([
      [1, 9],
      [2, 5],
    ])
  })

  it('looks the same on every visit, and follows choices', () => {
    const cabinet = { spot: 0, games: [game] }
    expect(cabinetLook(cabinet)).toEqual(cabinetLook({ ...cabinet, spot: 9 }))
    expect(cabinetLook({ ...cabinet, style: 'waves', color: '#112233' })).toMatchObject({
      style: 'waves',
      color: '#112233',
    })
    expect(cabinetLook({ spot: 0, games: [{ ...game, platform: 'GB' }] })).toMatchObject({
      picture: 'lcd',
      panel: 'two',
    })
    // Nobody sees its game any more: it still stands there.
    expect(cabinetLook({ spot: 0, games: [] }).shape).toBe('upright')
    expect(nextChoice({ ...cabinet, shape: 'wide' }, 'shape')).toEqual({ shape: 'upright' })
    expect(nextChoice(cabinet, 'games')).toEqual({})
  })

  it('offers on the board only what can be done', () => {
    const view: ArcadeView = {
      room: 0,
      at: 0,
      game,
      games: 1,
      choice: 0,
      machine: null,
      message: '',
      core: '',
      cores: [],
      inVr: true,
      moving: false,
      den: null,
      aiming: false,
      play: null,
      friend: null,
      said: '',
      guest: null,
      light: false,
      real: false,
    }
    const board = (change: Partial<Parameters<typeof boardFor>[0]> = {}) =>
      boardFor({
        page: 'cabinet',
        roomsFrom: 0,
        view,
        settings: DEFAULTS,
        headset: true,
        floors: hallFloors(12, 'all', ''),
        floor: 0,
        cabinet: null,
        checks: null,
        problem: '',
        ...change,
      })
    const actions = (made: ReturnType<typeof board>) => made.buttons.map(({ action }) => action)
    // A cabinet of the "every game" halls cannot be painted.
    expect(actions(board())).not.toContain('set style')
    expect(actions(board({ cabinet: { spot: 0, games: [game] } }))).toContain('set style')
    const rooms = board({ page: 'rooms', roomsFrom: 10 })
    expect(actions(rooms).filter((action) => action.startsWith('go'))).toEqual([
      'go 0 -1',
      'go 1 2',
      'go 1 3',
    ])
    expect(actions(board({ page: 'main' }))).toContain('vr')
  })

  it('changes settings from the board within their limits', () => {
    expect(settingFor('taller', { ...DEFAULTS, height: 0.5 })).toEqual({ height: 0.5 })
    expect(settingFor('quality', { ...DEFAULTS, quality: 'high' })).toEqual({ quality: 'auto' })
    expect(settingFor('rooms', DEFAULTS)).toBeNull()
  })
})

describe('settings', () => {
  afterEach(() => localStorage.clear())

  it('keeps good values and drops the rest', () => {
    expect(cleanSettings(null)).toEqual(DEFAULTS)
    const settings = cleanSettings({
      move: 'teleport',
      turn: 'spin',
      snapAngle: 900,
      height: 'tall',
      quality: 'low',
      keepPlace: false,
    })
    expect(settings).toEqual({
      ...DEFAULTS,
      move: 'teleport',
      snapAngle: 90,
      quality: 'low',
      keepPlace: false,
    })
    saveSettings(settings)
    expect(loadSettings()).toEqual(settings)
    localStorage.setItem('od-arcade-settings', '{broken')
    expect(loadSettings()).toEqual(DEFAULTS)
  })
})

describe('a machine', () => {
  const game = { uuid: 'g-1', name: 'Dot Tester', platform: 'ARCADE', cover_url: null }

  it('runs in a hidden frame of this site and keeps the place before it goes', async () => {
    const machine = openCabinet(game, { volume: 0.5, keepPlace: false, core: 'mame2003_plus' })
    const frame = document.querySelector<HTMLIFrameElement>('.od-arcade__machine')!
    const url = new URL(frame.src)
    expect(url.origin).toBe(window.location.origin)
    expect(url.pathname).toBe('/static/vendor/emulatorjs/cabinet.html')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      guid: 'g-1',
      volume: '0.5',
      keep: '0',
      core: 'mame2003_plus',
    })
    expect(frame).toHaveAttribute('aria-hidden', 'true')
    expect(machine.state()).toBe('loading')

    let kept: () => void = () => {}
    const page = {
      state: 'running',
      message: '',
      pump: vi.fn(),
      aspect: () => 0.75,
      leave: () => new Promise<void>((resolve) => (kept = resolve)),
    } as unknown as CabinetPage
    Object.assign(frame.contentWindow!, { odCabinet: page })
    machine.pump(10)
    expect(page.pump).toHaveBeenCalledWith(10)
    expect(frame.style.width).toBe('360px')

    const closing = machine.close()
    await Promise.resolve()
    // Still there: the save needs its last frames.
    expect(document.querySelector('.od-arcade__machine')).toBe(frame)
    kept()
    await closing
    expect(document.querySelector('.od-arcade__machine')).toBeNull()
  })
})
