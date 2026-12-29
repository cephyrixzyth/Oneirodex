import * as THREE from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ArcadeRule } from '../api/arcade'
import { boardFor, settingFor } from './arcadeBoard'
import { screenOfModel } from './cabinetModel'
import type { DenThingView } from './den/den'
import { extraButtons } from './den/extraButtons'
import { FIRST_BEAT, hasStep, withStep } from './den/instruments'
import { onAir } from './den/screenPlayers'
import { easter, feastOf, seasonOf } from './festive'
import { NOBODY } from './machineLine'
import { createRules } from './ruleEngine'
import { ruleText } from './RulesEditor'
import { cleanSettings, DEFAULTS } from './settings'
import { skyAt } from './sky'
import { dayNumber, hidingPlaces } from './surprises'
import { forRealRoom } from './useArcadeExtras'
import { withStairs } from './useArcadeFloors'
import { wayThrough } from './visitors'

const day = (text: string) => new Date(`${text}T12:00:00`)

describe('the calendar', () => {
  it('knows Easter', () => {
    for (const text of ['2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28', '2028-04-16'])
      expect(easter(Number(text.slice(0, 4))).toDateString()).toBe(day(text).toDateString())
  })

  it('decorates for holidays, and not between them', () => {
    expect(feastOf(day('2026-12-24'))).toBe('winter')
    expect(feastOf(day('2026-12-31'))).toBe('newyear')
    expect(feastOf(day('2027-01-02'))).toBe('newyear')
    expect(feastOf(day('2026-10-31'))).toBe('pumpkins')
    expect(feastOf(day('2027-03-26'))).toBe('eggs')
    expect(feastOf(day('2026-07-10'))).toBeNull()
  })

  it('turns the seasons around south of the equator', () => {
    expect(seasonOf(day('2026-01-15'))).toBe('winter')
    expect(seasonOf(day('2026-01-15'), true)).toBe('summer')
    expect(seasonOf(day('2026-10-15'))).toBe('autumn')
    expect(seasonOf(day('2026-10-15'), true)).toBe('spring')
  })

  it('is dark at night', () => {
    expect(skyAt(0).dark).toBeGreaterThan(skyAt(12).dark)
    expect(skyAt(23.9).dark).toBeGreaterThan(0.5)
  })

  it('hides the coin in the same room all day', () => {
    const morning = hidingPlaces(new Date('2026-12-29T08:00:00'), 5)
    expect(hidingPlaces(new Date('2026-12-29T22:00:00'), 5)).toEqual(morning)
    const rooms = new Set<number>()
    for (let i = 1; i <= 28; i++) {
      const { coin, cat } = hidingPlaces(new Date(2026, 1, i), 5)
      for (const room of [coin, cat]) {
        expect(room).toBeGreaterThanOrEqual(-1)
        expect(room).toBeLessThan(5)
      }
      rooms.add(coin)
    }
    expect(rooms.size).toBeGreaterThan(2)
    expect(dayNumber(new Date(2026, 0, 31))).not.toBe(dayNumber(new Date(2026, 1, 1)))
  })
})

describe('rules of a room', () => {
  const made = (rules: ArcadeRule[]) => {
    const effects = { sound: vi.fn(), music: vi.fn(), say: vi.fn() }
    const engine = createRules(effects)
    engine.set(rules)
    return { effects, engine }
  }

  it('runs only what belongs to the event and the cabinet', () => {
    const { effects, engine } = made([
      { when: 'enter', do: 'say', text: 'Hello' },
      { when: 'coin', do: 'sound', file: 7, spot: 3 },
    ])
    engine.happens('enter', 0)
    engine.happens('coin', 0, 2)
    expect(effects.say).toHaveBeenCalledWith('Hello')
    expect(effects.sound).not.toHaveBeenCalled()
    engine.happens('coin', 0, 3)
    expect(effects.sound).toHaveBeenCalledWith(7)
  })

  it('colors the lights for a while', () => {
    const { engine } = made([{ when: 'coin', do: 'lights', color: '#ff0000', seconds: 5 }])
    engine.happens('coin', 1000, 0)
    expect(engine.tick(5900, new Date(), false)).toEqual({ color: '#ff0000', strength: 1 })
    expect(engine.tick(6000, new Date(), false)).toEqual({ color: null, strength: 1 })
  })

  it('never blinks faster than about once a second, and not at all for less motion', () => {
    const { engine } = made([{ when: 'enter', do: 'flash', color: '#ff0000', seconds: 0 }])
    engine.happens('enter', 0)
    let changes = 0
    let before = 1
    for (let now = 0; now < 10_000; now += 16) {
      const { strength } = engine.tick(now, new Date(), false)
      if (strength !== before) changes++
      before = strength
      expect(engine.tick(now, new Date(), true).strength).toBe(1)
    }
    // Three flashes a second are where it gets dangerous; one is a change up and one down.
    expect(changes / 2 / 10).toBeLessThan(1.5)
  })

  it('runs a time of day once in that minute', () => {
    const { effects, engine } = made([{ when: 'time', at: '18:30', do: 'say', text: 'Late' }])
    engine.tick(0, new Date('2026-12-29T18:29:59'), false)
    expect(effects.say).not.toHaveBeenCalled()
    engine.tick(1, new Date('2026-12-29T18:30:00'), false)
    engine.tick(2, new Date('2026-12-29T18:30:40'), false)
    expect(effects.say).toHaveBeenCalledTimes(1)
  })

  it('reads as a sentence', () => {
    const name = () => 'Bell'
    expect(ruleText({ when: 'coin', do: 'sound', file: 1, spot: 2 }, name)).toBe(
      'When a coin drops at spot 3, a sound plays: Bell.',
    )
    expect(ruleText({ when: 'time', at: '21:00', do: 'dark', seconds: 0 }, name)).toBe(
      'At 21:00, it gets dark until I leave the room.',
    )
  })
})

describe('guests, stairs and tools', () => {
  it('walks along the aisles and never through the middle row', () => {
    const way = wayThrough([-3, 0], [3, -1])
    expect(way.at(-1)).toEqual([3, -1])
    // Changing sides happens only before the first or behind the last cabinet.
    let from: [number, number] = [-3, 0]
    for (const to of way) {
      if (from[0] < 0 !== to[0] < 0) expect([3.4, -5.7]).toContain(to[1])
      from = to
    }
  })

  it('leads the stairs to the floors next to it', () => {
    const floors = withStairs(['A', 'B', 'C'].map((name) => ({ name, rooms: [] })))
    expect(floors.map(({ up, down }) => [up, down])).toEqual([
      ['B', ''],
      ['C', 'A'],
      ['', 'B'],
    ])
  })

  it('takes the cabinet at hand first into the real room', () => {
    const game = { uuid: 'g', name: 'G', platform: 'NES', cover_url: null }
    const cabinets = [0, 1, 2, 3, 4, 5].map((spot) => ({ spot, games: spot === 5 ? [] : [game] }))
    expect(forRealRoom(cabinets, 3).map(({ spot }) => spot)).toEqual([3, 4, 0, 1])
    expect(forRealRoom([], 3)).toEqual([])
  })

  it('has tools and guests on the board', () => {
    const made = boardFor({
      page: 'tools',
      roomsFrom: 0,
      view: { ...NOBODY, light: true },
      settings: DEFAULTS,
      headset: true,
      floors: [],
      floor: 0,
      cabinet: null,
      checks: null,
      problem: '',
    })
    expect(made.buttons.map(({ label }) => label)).toContain('Flashlight: on')
    expect(settingFor('visitors', { ...DEFAULTS, visitors: 'many' })).toEqual({ visitors: 'none' })
    expect(cleanSettings({ visitors: 'crowd', outside: 'night', doors: false })).toEqual({
      ...DEFAULTS,
      outside: 'night',
      doors: false,
    })
  })
})

describe('tapes, channels and instruments', () => {
  it('is always somewhere in a channel', () => {
    expect(onAir([10, 20], 5)).toEqual({ index: 0, at: 5 })
    expect(onAir([10, 20], 12)).toEqual({ index: 1, at: 2 })
    expect(onAir([10, 20], 3012)).toEqual({ index: 1, at: 2 })
    expect(onAir([], 5)).toBeNull()
  })

  it('switches one step of the beat', () => {
    const on = withStep(FIRST_BEAT, 3, 15)
    expect(hasStep(on, 3, 15)).toBe(true)
    expect(withStep(on, 3, 15)).toEqual(FIRST_BEAT)
  })

  it('offers only what a thing can do', () => {
    const thing = (change: Partial<DenThingView>) =>
      extraButtons({ on: false, loaded: true, ...change } as DenThingView)
    expect(thing({ kind: 'vcr', loaded: false }).every(({ disabled }) => disabled)).toBe(true)
    expect(thing({ kind: 'jukebox', on: true }).some(({ disabled }) => disabled)).toBe(false)
    expect(thing({ kind: 'plant' })).toEqual([])
  })
})

describe('own models', () => {
  afterEach(() => vi.restoreAllMocks())

  it('finds the screen and the way it looks', () => {
    const model = new THREE.Group()
    const body = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1))
    body.name = 'Body'
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.4))
    glass.name = 'Screen'
    glass.position.set(0, 1.3, 0.5)
    glass.rotation.x = -0.3
    model.add(body, glass)
    const found = screenOfModel(model)!
    expect(found.mesh).toBe(glass)
    expect(found.normal.z).toBeCloseTo(Math.cos(0.3))
    expect(found.normal.y).toBeCloseTo(Math.sin(0.3))
    expect(found.middle.y).toBeCloseTo(1.3)
    glass.name = 'Door'
    expect(screenOfModel(model)).toBeNull()
  })
})
