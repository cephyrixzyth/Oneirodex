/**
 * Every written chapter of Onei's story, in order (docs/dev/onei-story.md).
 * Add a chapter here and on the server (oneirodex/utils/onei_world.py,
 * CHAPTERS_WRITTEN) together.
 */
import { CHAPTER_ONE } from './chapterOne'
import { CHAPTER_TWO } from './chapterTwo'
import { CHAPTER_THREE } from './chapterThree'
import { CHAPTER_FOUR } from './chapterFour'
import { CHAPTER_FIVE } from './chapterFive'
import { CHAPTER_SIX } from './chapterSix'
import { CHAPTER_SEVEN } from './chapterSeven'
import { CHAPTER_EIGHT } from './chapterEight'
import { CHAPTER_NINE } from './chapterNine'
import { CHAPTER_TEN } from './chapterTen'
import {
  buildStory,
  lawOf,
  NIGHTS_PER_CHAPTER,
  placeAt,
  storyNight,
  type OneiChapter,
  type OneiPlace,
  type OneiScene,
} from './story'

export const CHAPTERS: OneiChapter[] = [
  CHAPTER_ONE,
  CHAPTER_TWO,
  CHAPTER_THREE,
  CHAPTER_FOUR,
  CHAPTER_FIVE,
  CHAPTER_SIX,
  CHAPTER_SEVEN,
  CHAPTER_EIGHT,
  CHAPTER_NINE,
  CHAPTER_TEN,
]

export const STORY: OneiScene[] = buildStory(CHAPTERS)

/** Nights in the whole written story; past the end, the last night holds. */
export const STORY_NIGHTS = CHAPTERS.length * NIGHTS_PER_CHAPTER

export function chapterOf(number: number): OneiChapter {
  return CHAPTERS[Math.max(0, Math.min(CHAPTERS.length - 1, number - 1))]
}

/** The record for one chapter, night and place; nights past the chapter hold the last one. */
export function sceneFor(chapter: number, night: number, place: OneiPlace): OneiScene {
  const c = chapterOf(chapter)
  const n = Math.max(0, Math.min(NIGHTS_PER_CHAPTER - 1, Math.floor(night)))
  const found = STORY.find((s) => s.chapter === c.number && s.night === n && s.place === place)
  return found ?? STORY.find((s) => s.chapter === c.number && s.night === n)!
}

/**
 * The scene for a night counted across the whole story and a part of the
 * night: 0 at dusk, 1 in deep night, 2 before dawn.
 */
export function sceneAt(storyNightIndex: number, slot: 0 | 1 | 2): OneiScene {
  const at = Math.max(0, Math.min(STORY_NIGHTS - 1, Math.floor(storyNightIndex)))
  const chapter = Math.floor(at / NIGHTS_PER_CHAPTER) + 1
  const night = at - storyNight(chapter, 0)
  return sceneFor(chapter, night, chapterOf(chapter).places[slot])
}

/** Every place the story has opened by a night, in the order they opened. */
export function openPlaces(storyNightIndex: number): OneiPlace[] {
  const chapter = Math.floor(Math.max(0, storyNightIndex) / NIGHTS_PER_CHAPTER) + 1
  return [...new Set(CHAPTERS.filter((c) => c.number <= chapter).flatMap((c) => c.places))]
}

/** The lamps lit and the changes made at a place by a night, whether or not a scene is set there. */
export function placeTonight(
  place: OneiPlace,
  storyNightIndex: number,
): Pick<OneiScene, 'lit' | 'marks'> {
  return placeAt(lawOf(CHAPTERS), place, storyNightIndex)
}
