import { CHAPTER_ONE, MISSING_LAMP } from './chapterOne'
import { CHAPTERS, sceneAt, sceneFor, STORY, STORY_NIGHTS } from './chapters'
import { nightIndex, slotAndLight } from './oneiClock'
import { LAMP_COUNT, NIGHTS_PER_CHAPTER, PLACE_NAMES } from './story'

test('every chapter has 75 records with unique ids and short captions', () => {
  expect(STORY).toHaveLength(CHAPTERS.length * NIGHTS_PER_CHAPTER * 3)
  expect(new Set(STORY.map((s) => s.id)).size).toBe(STORY.length)
  for (const chapter of CHAPTERS) {
    expect(new Set(chapter.places).size).toBe(3)
    for (const place of chapter.places) {
      expect(chapter.rows[place]).toHaveLength(NIGHTS_PER_CHAPTER)
      expect(PLACE_NAMES[place]).toBeTruthy()
    }
  }
  for (const scene of STORY) {
    expect(scene.caption.length).toBeLessThanOrEqual(90)
    expect(scene.x).toBeGreaterThanOrEqual(0)
    expect(scene.x).toBeLessThanOrEqual(1)
    expect(scene.lit.every((i) => i < LAMP_COUNT[scene.place])).toBe(true)
  }
  // No caption is used twice anywhere in the story.
  expect(new Set(STORY.map((s) => s.caption)).size).toBe(STORY.length)
})

test('the missing lamp stays dark until it is relit, then stays lit for good', () => {
  for (let night = 0; night < NIGHTS_PER_CHAPTER; night++) {
    const lit = sceneFor(1, night, MISSING_LAMP.place).lit.includes(MISSING_LAMP.index)
    expect(lit).toBe(night >= MISSING_LAMP.relitNight)
    // Other places never lose a lamp.
    expect(sceneFor(1, night, 'harbor').lit).toHaveLength(LAMP_COUNT.harbor)
  }
  // Every later chapter that walks the steps keeps it lit.
  for (const scene of STORY.filter((s) => s.chapter > 1 && s.place === MISSING_LAMP.place)) {
    expect(scene.lit).toContain(MISSING_LAMP.index)
  }
  expect(CHAPTER_ONE.places).toEqual(['harbor', 'gate', 'archive'])
})

test('past the written story, the last night holds', () => {
  const last = sceneAt(STORY_NIGHTS - 1, 1)
  expect(sceneAt(STORY_NIGHTS + 400, 1)).toBe(last)
  expect(last.chapter).toBe(CHAPTERS.length)
  expect(last.night).toBe(NIGHTS_PER_CHAPTER - 1)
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
  expect(nightIndex(new Date(2036, 5, 1, 22), store)).toBe(STORY_NIGHTS - 1)
  // No storage: the first night, without throwing.
  expect(nightIndex(new Date(), null)).toBe(0)
})

test('dusk is the first place, deep night the second, before dawn the third', () => {
  expect(slotAndLight(new Date(2026, 0, 1, 18))).toEqual({ slot: 0, light: 'dusk' })
  expect(slotAndLight(new Date(2026, 0, 1, 23))).toEqual({ slot: 1, light: 'night' })
  expect(slotAndLight(new Date(2026, 0, 1, 4))).toEqual({ slot: 2, light: 'predawn' })
  expect(sceneAt(0, 0).place).toBe('harbor')
  expect(sceneAt(0, 1).place).toBe('gate')
  expect(sceneAt(0, 2).place).toBe('archive')
})
