import * as THREE from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HandState } from '../hands'
import { isFree } from '../layout'
import { DEFAULTS } from '../settings'
import { BADGES, SCORED } from './badges'
import { createAlley, PINS } from './bowling'
import { createRink, TABLE } from './hockey'
import { flyBall } from './hoops'
import { force } from './kit'
import { createBurrow } from './moles'
import { createGames, GAMES_DEPTH } from './play'
import {
  bowlingMarks,
  bowlingScore,
  bowlingState,
  dartScore,
  lob,
  punchScore,
  skeeScore,
  swing,
} from './rules'
import { skeeLanding } from './skee'

const steady = (seed = 7) => {
  let now = seed
  return () => (now = (now * 16807) % 2147483647) / 2147483647
}
afterEach(() => vi.restoreAllMocks())

describe('the rules', () => {
  it('counts bowling like a score sheet', () => {
    const perfect = Array(12).fill(10)
    expect(bowlingScore(perfect).total).toBe(300)
    expect(bowlingState(perfect).over).toBe(true)
    expect(bowlingScore(Array(21).fill(5)).total).toBe(150)
    expect(bowlingState(Array(20).fill(4)).over).toBe(true)
    const some = [10, 3, 7, 6, 2, 10]
    expect(bowlingScore(some).frames).toEqual([20, 36, 44, null])
    expect(bowlingState(some)).toEqual({ frame: 4, roll: 0, up: 10, over: false })
    expect(bowlingState([10, 3])).toEqual({ frame: 1, roll: 1, up: 7, over: false })
    expect(bowlingMarks([10, 3, 7, 0, 4]).map((frame) => frame.join(''))).toEqual(['X', '3/', '-4'])
    // The last frame: a strike and a spare still need all three balls.
    const nine = Array(18).fill(0)
    expect(bowlingState([...nine, 10, 4])).toMatchObject({ roll: 2, up: 6, over: false })
    expect(bowlingState([...nine, 4, 6])).toMatchObject({ roll: 2, up: 10, over: false })
    expect(bowlingState([...nine, 4, 5]).over).toBe(true)
  })

  it('knows the dartboard', () => {
    expect(dartScore(0, 0).points).toBe(50)
    expect(dartScore(0, 0.07).points).toBe(25)
    expect(dartScore(0, 0.6)).toEqual({ points: 60, name: 'Triple 20' })
    expect(dartScore(0.98, 0)).toEqual({ points: 12, name: 'Double 6' })
    expect(dartScore(-0.4, 0).points).toBe(11)
    expect(dartScore(0, -0.4).points).toBe(3)
    expect(dartScore(1.1, 0).points).toBe(0)
  })

  it('gives more for harder things', () => {
    expect([
      skeeScore(-0.27, 0.86),
      skeeScore(0, 0.6),
      skeeScore(0.3, 0.5),
      skeeScore(0, 0),
    ]).toEqual([100, 40, 10, 0])
    expect(skeeLanding(0, 0, 6).y).toBeGreaterThan(skeeLanding(0, 0, 4).y)
    expect(punchScore(0.2)).toBe(0)
    expect(punchScore(5)).toBeLessThan(punchScore(8))
    expect(punchScore(40)).toBe(999)
    expect(swing(0.72)).toBeCloseTo(0.8)
    expect(swing(1.8)).toBeCloseTo(0)
  })
})

describe('things that fly and roll', () => {
  it('puts a well thrown ball through the ring, and a weak one not', () => {
    const shoot = (power: number) => {
      const at = new THREE.Vector3(0.12, 1.5, 0.35)
      const [x, y, z] = lob(at.toArray(), [0, 2.25, -1.93], 0.95)
      const speed = new THREE.Vector3(x, y * force(power), z * force(power))
      for (let i = 0; i < 900 && at.y > 0; i++)
        if (flyBall(at, speed, 1 / 240) === 'in') return true
      return false
    }
    expect(shoot(0.8)).toBe(true)
    expect(shoot(0.3)).toBe(false)
  })

  it('knocks pins over with a ball in the middle, and none with one in the gutter', () => {
    const play = (x: number, across: number) => {
      const alley = createAlley()
      alley.rack()
      expect(alley.inPlay.size).toBe(PINS.length)
      alley.roll([x, 0.15, -0.15], [across, 0, -8])
      for (let i = 0; i < 260; i++) alley.step(1 / 60)
      alley.takeBall()
      return alley.sweep()
    }
    expect(play(0.06, 0)).toBeGreaterThan(5)
    expect(play(0.3, 1.4)).toBe(0)
  })

  it('leaves pins alone that nobody touched', () => {
    const alley = createAlley()
    alley.rack()
    for (let i = 0; i < 240; i++) alley.step(1 / 60)
    expect(alley.sweep()).toBe(0)
  })

  it('plays air hockey against a robot that keeps to its side', () => {
    const rink = createRink(steady())
    rink.start()
    let goals = 0
    for (let i = 0; i < 60 * 90; i++) {
      const wish = { x: rink.puck.x, z: rink.puck.z > 0 ? rink.puck.z + 0.02 : 0.8 }
      if (['mine', 'theirs'].includes(rink.step(1 / 60, wish))) goals++
      expect(rink.robot.z).toBeLessThan(0)
      expect(Math.abs(rink.puck.x)).toBeLessThanOrEqual(TABLE.w)
    }
    expect(goals).toBeGreaterThan(0)
    expect(rink.mine + rink.theirs).toBe(goals)
  })

  it('sends moles up, and counts one blow each', () => {
    const burrow = createBurrow(steady())
    let hits = 0
    for (let i = 0; i < 60 * 20; i++) {
      burrow.step(1 / 60, i / 1200)
      burrow.moles.forEach((one, index) => {
        if (one.height < 0.6 || !one.up) return
        const points = burrow.hit(index)
        expect(points).toBe({ mole: 10, gold: 30, cat: -20 }[one.kind])
        expect(burrow.hit(index)).toBe(0)
        hits++
      })
    }
    expect(hits).toBeGreaterThan(15)
  })
})

describe('the game room', () => {
  const build = () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const root = new THREE.Group()
    const finish = vi.fn()
    const onFocus = vi.fn()
    const games = createGames(root, {
      settings: () => DEFAULTS,
      noise: () => {},
      finish,
      best: () => 0,
      onFocus,
    })
    root.updateMatrixWorld(true)
    return { games, finish, onFocus }
  }

  it('has a free place to play in front of every game, inside the room', () => {
    const { games } = build()
    expect(games.list.map(({ id }) => id).sort()).toEqual(
      SCORED.map(({ id }) => id)
        .filter((id) => !['gallery', 'night'].includes(id))
        .sort(),
    )
    for (const { id } of games.list) {
      const { x, z } = games.standFor(id)!
      expect(isFree(x, z, games.solid), id).toBe(true)
      expect(Math.abs(z)).toBeLessThan(GAMES_DEPTH / 2)
    }
    // The way from the door to the end stays open.
    for (let z = GAMES_DEPTH / 2 - 0.5; z > -4.5; z -= 0.25)
      expect(isFree(0, z, games.solid), `at ${z}`).toBe(true)
    games.dispose()
  })

  it('plays three punches with a held button and keeps the best', () => {
    const { games, finish, onFocus } = build()
    const ray = new THREE.Ray(new THREE.Vector3(-3, 1.5, -4), new THREE.Vector3(-1, 0, 0))
    const wait = (seconds: number) => {
      for (let i = 0; i < seconds * 60; i++) games.tick(1 / 60, ray, null, { x: -3.4, z: -4.1 })
    }
    games.begin('punch')
    expect(onFocus).toHaveBeenCalledWith(expect.objectContaining({ yaw: Math.PI / 2 }))
    for (const held of [0.3, 0.72, 0.4]) {
      games.press(ray)
      wait(held)
      games.release(ray)
      wait(1.3)
    }
    expect(finish).toHaveBeenCalledTimes(1)
    const [id, score, badges] = finish.mock.calls[0]
    expect([id, score > 950, badges]).toEqual(['punch', true, ['iron-fist']])
    expect(games.view(false)).toMatchObject({ id: 'punch', running: false, score })
    games.leave()
    expect(games.focus).toBeNull()
    games.dispose()
  })

  it('follows a fist in a headset', () => {
    const { games } = build()
    const pointer = new THREE.Group()
    const hand: HandState = {
      pointer,
      right: true,
      bare: false,
      trigger: false,
      grip: false,
      buzz: vi.fn(),
    }
    const { x, z } = games.standFor('punch')!
    for (let i = 0; i < 40; i++) {
      pointer.position.set(x - i * 0.1, 1.42, z)
      games.tick(1 / 72, null, [hand], { x, z })
    }
    expect(games.active).toBe(true)
    expect(games.view(true)).toMatchObject({ id: 'punch', running: true })
    expect(games.view(true)!.score).toBeGreaterThan(300)
    expect(hand.buzz).toHaveBeenCalled()
    games.dispose()
  })

  it('names every achievement once', () => {
    expect(new Set(BADGES.map(({ id }) => id)).size).toBe(BADGES.length)
  })
})
