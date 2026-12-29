import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openHouse } from '../house'
import { GALLERY, isHouse, NIGHT_SHIFT } from '../houseGames'
import { cleanSettings } from '../settings'
import { createGallery } from './gallery'
import { gunFor, GUNS, onPicture, rememberGun } from './kinds'
import { createNightShift } from './nightShift'

const steady = (seed = 11) => {
  let now = seed
  return () => (now = (now * 16807) % 2147483647) / 2147483647
}
beforeEach(() => {
  localStorage.clear()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => vi.restoreAllMocks())

describe('light guns', () => {
  it('finds the place in the picture, also when the picture is smaller than the glass', () => {
    expect(onPicture(0.5, 0.5, { x: 1, y: 1 })).toEqual({ x: 0.5, y: 0.5 })
    expect(onPicture(0.25, 1, { x: 0.5, y: 1 })).toEqual({ x: 0, y: 0 })
    expect(onPicture(0.1, 0.5, { x: 0.5, y: 1 }).x).toBeLessThan(0)
    expect(onPicture(0.9, 0.5, { x: 1, y: 1 }, true).x).toBeGreaterThan(0.9)
  })

  it('remembers the gun of a game, and only one its system had', () => {
    const game = { uuid: 'a', platform: 'NES' }
    expect(gunFor(game)).toBe('')
    rememberGun('a', 'zapper')
    expect(gunFor(game)).toBe('zapper')
    expect(gunFor({ ...game, platform: 'SNES' })).toBe('')
    rememberGun('a', '')
    expect(gunFor(game)).toBe('')
    expect(Object.values(GUNS).flat()).toHaveLength(9)
  })

  it('keeps the aim adjustment within reason', () => {
    expect(
      cleanSettings({ gunAim: 90, gunHands: 'both', gunDot: false, gunKick: -1 }),
    ).toMatchObject({ gunAim: 45, gunHands: 'both', gunDot: false, gunKick: 0 })
    expect(cleanSettings({ gunHands: 'feet' }).gunHands).toBe('right')
  })
})

describe('the shooters', () => {
  /** Shoots at a grid of places, as fast as the magazine allows. */
  function sweep(uuid: string, seconds: number) {
    vi.spyOn(Math, 'random').mockImplementation(steady())
    const scored = vi.fn()
    const machine = openHouse(uuid, scored)
    const pull = (player: number, x: number, y: number, down = 1) => {
      machine.aim!(player, x, y, down)
      machine.pump(0)
      machine.aim!(player, x, y, 0)
      machine.pump(0)
    }
    pull(0, 0.5, 0.5)
    pull(1, 0.5, 0.5)
    for (let i = 0; i < seconds * 6 && !scored.mock.calls.length; i++) {
      if (i % 7 === 6) {
        pull(0, -1, -1)
        pull(1, 0.5, 0.5, 2)
      }
      pull(0, ((i * 37) % 100) / 100, 0.2 + ((i * 53) % 60) / 100)
      pull(1, ((i * 61) % 100) / 100, 0.2 + ((i * 29) % 60) / 100)
      for (let k = 0; k < 4; k++) machine.pump(0)
    }
    return { machine, scored }
  }

  it('plays a round of Sharp Shot with two guns', () => {
    const { machine, scored } = sweep(GALLERY.uuid, 240)
    expect(machine.guns).toBe(2)
    expect(scored).toHaveBeenCalledTimes(1)
    const [game, score, badges] = scored.mock.calls[0]
    expect(game).toBe('gallery')
    expect(score).toBeGreaterThan(0)
    expect(badges).toContain('two-guns')
  })

  it('ends Night Shift when all lives are gone', () => {
    const { scored } = sweep(NIGHT_SHIFT.uuid, 400)
    expect(scored).toHaveBeenCalledTimes(1)
    expect(scored.mock.calls[0][0]).toBe('night')
  })

  it('has stages that run on by themselves', () => {
    for (const stage of [createGallery(steady()), createNightShift(steady())]) {
      for (let i = 0; i < 1200 && !stage.over; i++) stage.step()
      expect(stage.round).toBeGreaterThan(0)
      expect(stage.shoot(-50, -50).points).toBeLessThanOrEqual(0)
    }
    expect(isHouse('practice') && isHouse('gallery')).toBe(true)
    expect(isHouse('something')).toBe(false)
  })
})
