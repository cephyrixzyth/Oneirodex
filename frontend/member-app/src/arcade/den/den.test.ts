import { describe, expect, it, vi } from 'vitest'
import type { ArcadeThing } from '../../api/arcade'
import { newThing, putAt } from '../DenEditor'
import { leverAt, pressedAt } from '../handModels'
import { PAD } from '../pads'
import { paginate } from './books'
import { denLine, thingName } from './names'
import { createPhysics } from './physics'
import { fits, footprint, restHeight, yawOf, yawTurn } from './things'

const thing = (change: Partial<ArcadeThing> & Pick<ArcadeThing, 'id' | 'kind'>): ArcadeThing => ({
  at: [0, 0, 0],
  turn: [0, 0, 0, 1],
  ...change,
})

describe('things in a living room', () => {
  it('knows which games fit a console', () => {
    expect(fits('GBA', 'GB')).toBe(true)
    expect(fits('GB', 'GBA')).toBe(false)
    expect(fits('NES', 'SNES')).toBe(false)
    expect(fits(undefined, 'NES')).toBe(false)
  })

  it('turns and measures them', () => {
    for (const yaw of [0, 1, -2.5]) expect(yawOf(yawTurn(yaw))).toBeCloseTo(yaw)
    const box = footprint(thing({ id: 'a', kind: 'stand', turn: yawTurn(Math.PI / 2) }))
    expect(box.maxX - box.minX).toBeCloseTo(0.5)
    expect(box.maxZ - box.minZ).toBeCloseTo(1.5)
  })

  it('lays things on what stands there, and hangs posters on a wall', () => {
    const table = thing({ id: 'table', kind: 'table' })
    const console_ = thing({ id: 'nes', kind: 'console', at: [3, 0, 3] })
    expect(restHeight([table, console_], 'nes', 0, 0)).toBeCloseTo(0.46)
    expect(putAt([table, console_], 'nes', 0.1, 0.1)[1].at).toEqual([0.1, 0.46, 0.1])
    // Outside is not a place.
    expect(putAt([console_], 'nes', 90, 0)[0].at[0]).toBeLessThan(5.2)
    const poster = newThing([], 'poster')
    expect(Math.abs(poster.at[0])).toBeGreaterThan(5)
    const [moved] = putAt([poster], poster.id, 0.5, -3.5)
    expect(moved.at[2]).toBeLessThan(-3.9)
    expect(yawOf(moved.turn)).toBeCloseTo(0)
  })

  it('drops things until they lie still, and keeps them inside', () => {
    const physics = createPhysics(8)
    const ball = thing({ id: 'ball', kind: 'crate', at: [4, 1.5, 0] })
    physics.add(ball)
    physics.letGo(ball, [40, 2, 0])
    let last = ball.at
    let busy = true
    for (let i = 0; i < 900 && busy; i++) busy = physics.tick(1 / 60, (_id, at) => (last = at))
    expect(busy).toBe(false)
    expect(Math.abs(last[0])).toBeLessThan(5.2)
    expect(last[1]).toBeLessThan(0.35)
    // Held in place, nothing moves it.
    const moved = vi.fn()
    physics.add({ ...ball, frozen: true })
    physics.tick(1 / 60, moved)
    expect(moved).not.toHaveBeenCalled()
    physics.dispose()
  })

  it('cuts a manual into pages', () => {
    const text = Array.from({ length: 70 }, (_, i) => `Line ${i}`).join('\r\n')
    const pages = paginate(text, (line) => [line])
    expect(pages.length).toBeGreaterThan(1)
    expect(pages.flat()).toHaveLength(70)
    expect(paginate('', (line) => [line])).toHaveLength(1)
  })

  it('says what a thing is', () => {
    const game = { uuid: 'g', name: 'Dot', platform: 'NES', cover_url: null }
    expect(thingName({ kind: 'console', platform: 'NES', game }, { NES: 'Nintendo' })).toBe(
      'Nintendo: Dot',
    )
    expect(thingName({ kind: 'shelf', platform: 'SEGA_MS', game: null })).toBe(
      'Shelf of games, SEGA MS',
    )
    expect(denLine({ note: 'It fits.' } as never, false)).toEqual(['It fits.'])
  })
})

describe('bare hands on a cabinet', () => {
  it('presses the button under a finger', () => {
    expect(pressedAt([0.02, 0.01, 0.055])).toBe(PAD.B)
    expect(pressedAt([0.02, 0.09, 0.055])).toBeNull()
    expect(pressedAt([-0.05, 0.01, -0.09])).toBe(PAD.COIN)
    // This panel has no button there.
    expect(pressedAt([0.17, 0.01, -0.02], [3, 4])).toBeNull()
  })
  it('pushes the lever, also diagonally', () => {
    expect(leverAt([-0.19, 0.09, 0.02])).toEqual([])
    expect(leverAt([-0.23, 0.09, -0.02])).toEqual([PAD.LEFT, PAD.UP])
    expect(leverAt([0.1, 0.09, 0.02])).toEqual([])
  })
})
