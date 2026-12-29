import { afterEach, describe, expect, it, vi } from 'vitest'
import { openCabinet, type CabinetPage } from './cabinetPlayer'
import {
  blocks,
  CABINETS_PER_HALL,
  cabinetSpots,
  isFree,
  nearestCabinet,
  playSpot,
  slide,
  START,
  teleportArc,
} from './layout'
import { createPacer, createPresses, PAD, readGamepad, readHands, type PadLike } from './pads'
import { cleanSettings, DEFAULTS, loadSettings, saveSettings } from './settings'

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
    const wall = slide(0, 7, 0, 50, solid)
    expect(isFree(wall.x, wall.z, solid)).toBe(true)
    // Straight at the middle row, in one long frame: it does not jump through.
    const row = slide(-2.7, 0, 5, 0.4, solid)
    expect(row.x).toBeLessThan(-1)
    expect(row.z).toBeCloseTo(0.4)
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
