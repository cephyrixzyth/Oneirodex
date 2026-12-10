import { CHAPTER_ONE, CHAPTER_ONE_NIGHTS, MISSING_LAMP, LAMP_COUNT, sceneFor } from './chapterOne'
import { nightIndex, placeAndLight } from './oneiClock'

test('chapter one has 75 records with unique ids and short captions', () => {
  expect(CHAPTER_ONE).toHaveLength(CHAPTER_ONE_NIGHTS * 3)
  expect(new Set(CHAPTER_ONE.map((s) => s.id)).size).toBe(CHAPTER_ONE.length)
  for (const scene of CHAPTER_ONE) {
    expect(scene.caption.length).toBeLessThanOrEqual(90)
    expect(scene.x).toBeGreaterThanOrEqual(0)
    expect(scene.x).toBeLessThanOrEqual(1)
    expect(scene.lit.every((i) => i < LAMP_COUNT[scene.place])).toBe(true)
  }
})

test('the missing lamp stays dark until it is relit, then stays lit', () => {
  for (let night = 0; night < CHAPTER_ONE_NIGHTS; night++) {
    const lit = sceneFor(night, MISSING_LAMP.place).lit.includes(MISSING_LAMP.index)
    expect(lit).toBe(night >= MISSING_LAMP.relitNight)
    // Other places never lose a lamp.
    expect(sceneFor(night, 'harbor').lit).toHaveLength(LAMP_COUNT.harbor)
  }
  // Past the chapter, the last night holds.
  expect(sceneFor(400, 'archive').lit).toContain(MISSING_LAMP.index)
})

function memoryStore() {
  const data = new Map<string, string>()
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  }
}

test('the night advances one per day from the first visit and never resets', () => {
  const store = memoryStore()
  expect(nightIndex(new Date(2026, 11, 10, 22), store)).toBe(0)
  expect(nightIndex(new Date(2026, 11, 11, 22), store)).toBe(1)
  expect(nightIndex(new Date(2026, 11, 30, 22), store)).toBe(20)
  expect(nightIndex(new Date(2027, 5, 1, 22), store)).toBe(CHAPTER_ONE_NIGHTS - 1)
  // No storage: the first night, without throwing.
  expect(nightIndex(new Date(), null)).toBe(0)
})

test('evening is the harbor, late night the gate, before dawn the steps', () => {
  expect(placeAndLight(new Date(2026, 0, 1, 18))).toEqual({ place: 'harbor', light: 'dusk' })
  expect(placeAndLight(new Date(2026, 0, 1, 23))).toEqual({ place: 'gate', light: 'night' })
  expect(placeAndLight(new Date(2026, 0, 1, 4))).toEqual({ place: 'archive', light: 'predawn' })
})
