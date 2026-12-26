import { expect, test } from 'vitest'
import { STORY_NIGHTS } from '../chapters'
import { LAMP_COUNT, type OneiPlace } from '../story'
import { Director, playVisit } from './director'
import { ROUTINES } from './routines'
import { SETTINGS } from './settings'
import { Stage } from './stage'

const STEP = 1 / 20
const JUNE = new Date(2026, 5, 10, 22)

function watch(night: number, seconds: number, today = JUNE, seed = 7) {
  const stage = new Stage(seed)
  const director = new Director(stage, night, 1, today)
  stage.spawn(director.run())
  const visits: string[] = []
  const captions = new Set<string>()
  const spots: number[] = []
  let current = director.visit
  while (stage.time < seconds) {
    stage.update(STEP)
    if (director.visit !== current) {
      current = director.visit
      visits.push(`${current?.scene?.id ?? 'visit'}:${current?.place}`)
    }
    captions.add(stage.caption)
    spots.push(stage.onei.x)
  }
  return { visits, captions, spots, stage }
}

test('every place in the show has the lamps the story counts', () => {
  for (const [place, setting] of Object.entries(SETTINGS)) {
    expect(setting.lamps).toHaveLength(LAMP_COUNT[place as OneiPlace])
  }
})

test('the show moves on: tonight’s three scenes, visits between them, new captions', () => {
  const { visits, captions, spots } = watch(18, 6 * 60)
  expect(visits.filter((visit) => visit.startsWith('c1-')).slice(0, 3)).toEqual([
    'c1-gate-19:gate',
    'c1-archive-19:archive',
    'c1-harbor-19:harbor',
  ])
  expect(visits.length).toBeGreaterThanOrEqual(6)
  // Never the same place twice running.
  const places = visits.map((visit) => visit.split(':')[1])
  places.slice(1).forEach((place, i) => expect(place).not.toBe(places[i]))
  expect(captions.size).toBeGreaterThan(15)
  // Onei is somewhere else at least every quarter minute.
  const window = 25 / STEP
  for (let i = 0; i + window < spots.length; i += window) {
    const stretch = spots.slice(i, i + window)
    expect(Math.max(...stretch) - Math.min(...stretch)).toBeGreaterThan(5)
  }
})

test('it only visits places the story has opened, and all of them by the end', () => {
  const early = watch(0, 10 * 60).visits.map((visit) => visit.split(':')[1])
  expect(new Set(early)).toEqual(new Set(['harbor', 'gate', 'archive']))
  const late = watch(STORY_NIGHTS - 1, 60 * 60).visits.map((visit) => visit.split(':')[1])
  expect(new Set(late).size).toBe(12)
})

test('two runs differ, and the same seed plays the same', () => {
  const list = (seed: number) => [...watch(100, 200, JUNE, seed).captions]
  expect(list(1)).toEqual(list(1))
  expect(list(1)).not.toEqual(list(2))
})

test('a lamp the story keeps dark stays dark, and lights on its night', () => {
  const topLamp = (night: number) => {
    const stage = new Stage(3)
    const director = new Director(stage, night, 2, JUNE)
    const visit = { ...director.next(), routines: [] }
    expect(visit.place).toBe('archive')
    stage.spawn(playVisit(stage, visit))
    let brightest = 0
    while (stage.time < 60) {
      stage.update(STEP)
      if (stage.place === 'archive') brightest = Math.max(brightest, stage.lamps[4].level)
    }
    return brightest
  }
  expect(topLamp(17)).toBeLessThan(0.6)
  expect(topLamp(18)).toBeGreaterThan(0.9)
})

test.each(ROUTINES.map((routine) => [routine.id, routine] as const))(
  'the %s routine plays to its end and leaves Onei on stage',
  (_id, routine) => {
    const weathers = ['clear', 'rain', 'snow', 'fog'] as const
    const days = [JUNE, new Date(2026, 11, 31, 22)]
    const places = Object.keys(SETTINGS) as OneiPlace[]
    let played = 0
    for (const place of places) {
      const weather = weathers.find((w) =>
        days.some((day) => routine.fits?.(place, w, day) ?? true),
      )
      if (!weather) continue
      const stage = new Stage(played + 1)
      stage.enter(place, [0, 1, 2, 3, 4], [])
      stage.weather = weather
      stage.onei.x = played % 2 ? 40 : 440
      stage.camera = stage.cameraAim()
      let done = false
      stage.spawn(
        (function* () {
          yield* routine.run(stage)
          done = true
        })(),
      )
      while (!done && stage.time < 60) {
        stage.update(STEP)
        expect(stage.onei.x).toBeGreaterThan(20)
        expect(stage.onei.x).toBeLessThan(460)
      }
      expect(done).toBe(true)
      expect(stage.caption).not.toBe('')
      expect(stage.moonHeld).toBe(0)
      played += 1
    }
    expect(played).toBeGreaterThan(0)
  },
)
