/**
 * The shape of Onei's story (docs/dev/onei-story.md).
 *
 * A chapter is twenty-five nights. Each night Onei walks three places of the
 * route, one for each part of the night (dusk, deep night, before dawn), so a
 * chapter is 75 authored scene records. A record is data, not a picture: the
 * renderer composes the place's plate, the lamps, Onei and the residents
 * from it.
 *
 * Lamps are the world's memory. A dark lamp stays dark until the night the
 * story relights it, and a lasting change (a mark) stays in every later
 * scene. Both are counted in nights across the whole story, so a change made
 * in chapter two still shows in chapter nine.
 */

export type OneiPlace =
  | 'harbor'
  | 'gate'
  | 'archive'
  | 'arcade'
  | 'tramyard'
  | 'market'
  | 'observatory'
  | 'tidal'
  | 'docks'
  | 'grove'
  | 'orchard'
  | 'lighthouse'
export type OneiPose = 'rise' | 'walk' | 'tend' | 'rest' | 'lift'
export type OneiProp = 'tram' | 'wick' | 'note' | 'moths' | 'boat' | 'spark'

/** Lasting changes the story leaves behind; the renderer draws each one on its place. */
export type OneiMark =
  | 'arcade-steady'
  | 'gate-glass'
  | 'tram-wire'
  | 'gate-wire'
  | 'harbor-seedling'
  | 'harbor-sprout'
  | 'far-beacon'
  | 'tidal-causeway'
  | 'docks-garland'
  | 'grove-song'
  | 'yard-mast'
  | 'market-fruit'
  | 'lighthouse-beam'
export interface OneiScene {
  id: string
  chapter: number
  /** Night within the chapter, from 0. */
  night: number
  place: OneiPlace
  pose: OneiPose
  /** Onei's position across the plate, 0 (left) to 1 (right). */
  x: number
  props: OneiProp[]
  /** Lamps lit on this plate, by index along the route. */
  lit: number[]
  /** Lasting changes visible on this plate tonight. */
  marks: OneiMark[]
  caption: string
}

export const NIGHTS_PER_CHAPTER = 25

export const PLACE_NAMES: Record<OneiPlace, string> = {
  harbor: 'Black-water Harbor',
  gate: 'Launch Gate',
  archive: 'Archive Steps',
  arcade: 'Arcade Row',
  tramyard: 'Tram Yard',
  market: 'Moss Market',
  observatory: 'Observatory Hill',
  tidal: 'Tidal Library',
  docks: 'Paper Docks',
  grove: 'Signal Grove',
  orchard: 'Orchard Roofs',
  lighthouse: 'Quiet Lighthouse',
}

/** Lamps per plate. */
export const LAMP_COUNT: Record<OneiPlace, number> = {
  harbor: 4,
  gate: 4,
  archive: 5,
  arcade: 5,
  tramyard: 4,
  market: 5,
  observatory: 5,
  tidal: 5,
  docks: 5,
  grove: 5,
  orchard: 5,
  lighthouse: 5,
}

export type Row = [pose: OneiPose, x: number, props: OneiProp[], caption: string]

/** A lamp that is dark from one night of a chapter until the night it is relit. */
export interface DarkLamp {
  place: OneiPlace
  index: number
  /** Chapter-local nights. */
  fromNight: number
  relitNight: number
}

export interface ChapterMark {
  mark: OneiMark
  /** Where the change shows; 'everywhere' for something seen from every place. */
  place: OneiPlace | 'everywhere'
  /** Chapter-local night the change first shows. */
  night: number
}

export interface OneiChapter {
  number: number
  title: string
  /** The three places walked each night: at dusk, in deep night, before dawn. */
  places: [OneiPlace, OneiPlace, OneiPlace]
  /** Twenty-five rows per place, in night order. */
  rows: Partial<Record<OneiPlace, Row[]>>
  dark: DarkLamp[]
  marks: ChapterMark[]
}

/** Night counted from the first night of chapter one. */
export function storyNight(chapter: number, night: number): number {
  return (chapter - 1) * NIGHTS_PER_CHAPTER + night
}

export interface StoryLaw {
  dark: Array<{ place: OneiPlace; index: number; from: number; until: number }>
  marks: Array<{ mark: OneiMark; place: OneiPlace | 'everywhere'; from: number }>
}

export function lawOf(chapters: OneiChapter[]): StoryLaw {
  return {
    dark: chapters.flatMap((c) =>
      c.dark.map((d) => ({
        place: d.place,
        index: d.index,
        from: storyNight(c.number, d.fromNight),
        until: storyNight(c.number, d.relitNight),
      })),
    ),
    marks: chapters.flatMap((c) =>
      c.marks.map((m) => ({ mark: m.mark, place: m.place, from: storyNight(c.number, m.night) })),
    ),
  }
}

/** Which lamps can be lit at a place, and which changes show there, on a night of the whole story. */
export function placeAt(
  law: StoryLaw,
  place: OneiPlace,
  at: number,
): Pick<OneiScene, 'lit' | 'marks'> {
  return {
    lit: Array.from({ length: LAMP_COUNT[place] }, (_, i) => i).filter(
      (i) =>
        !law.dark.some((d) => d.place === place && d.index === i && at >= d.from && at < d.until),
    ),
    marks: law.marks
      .filter((m) => (m.place === place || m.place === 'everywhere') && at >= m.from)
      .map((m) => m.mark),
  }
}

/** Builds every scene record of every chapter, applying the dark lamps and marks across chapters. */
export function buildStory(chapters: OneiChapter[]): OneiScene[] {
  const law = lawOf(chapters)
  const scenes: OneiScene[] = []
  for (const chapter of chapters) {
    for (const place of chapter.places) {
      const rows = chapter.rows[place] ?? []
      rows.forEach(([pose, x, props, caption], night) => {
        const at = storyNight(chapter.number, night)
        const { lit, marks } = placeAt(law, place, at)
        scenes.push({
          id: `c${chapter.number}-${place}-${String(night + 1).padStart(2, '0')}`,
          chapter: chapter.number,
          night,
          place,
          pose,
          x,
          props,
          lit,
          marks,
          caption,
        })
      })
    }
  }
  return scenes
}
