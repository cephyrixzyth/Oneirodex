/**
 * What each place offers the show: where its lamps hang (same order as the
 * story's lamps), whether Onei wades, and which routines make sense there.
 * Drawn in scenery.ts.
 */
import type { OneiPlace } from '../story'

export type LampStyle = 'post' | 'paper' | 'grown' | 'fruit' | 'shelf'

export interface Setting {
  /** Lamp bulbs, in story order. */
  lamps: Array<[x: number, y: number]>
  lampStyle: LampStyle
  /** Water in front of the route instead of a street. */
  water: boolean
  /** How deep Onei stands. */
  wade: number
  rails: boolean
}

const row = (xs: number[], y: number): Array<[number, number]> => xs.map((x) => [x, y])

export const SETTINGS: Record<OneiPlace, Setting> = {
  harbor: {
    lamps: row([64, 168, 322, 424], 102),
    lampStyle: 'post',
    water: true,
    wade: 14,
    rails: false,
  },
  gate: {
    lamps: row([54, 142, 338, 426], 104),
    lampStyle: 'post',
    water: false,
    wade: 0,
    rails: true,
  },
  archive: {
    lamps: [
      [66, 112],
      [156, 106],
      [246, 100],
      [336, 94],
      [426, 88],
    ],
    lampStyle: 'post',
    water: false,
    wade: 0,
    rails: false,
  },
  arcade: {
    lamps: row([48, 144, 240, 336, 432], 104),
    lampStyle: 'post',
    water: false,
    wade: 0,
    rails: true,
  },
  tramyard: {
    lamps: row([52, 166, 292, 420], 102),
    lampStyle: 'post',
    water: false,
    wade: 0,
    rails: true,
  },
  market: {
    lamps: row([56, 150, 244, 338, 430], 106),
    lampStyle: 'grown',
    water: false,
    wade: 0,
    rails: false,
  },
  observatory: {
    lamps: [
      [48, 108],
      [136, 106],
      [222, 104],
      [306, 102],
      [404, 58],
    ],
    lampStyle: 'post',
    water: false,
    wade: 0,
    rails: false,
  },
  tidal: {
    lamps: row([54, 148, 240, 334, 428], 110),
    lampStyle: 'shelf',
    water: true,
    wade: 6,
    rails: false,
  },
  docks: {
    lamps: row([52, 146, 240, 334, 428], 104),
    lampStyle: 'paper',
    water: true,
    wade: 12,
    rails: false,
  },
  grove: {
    lamps: row([52, 146, 240, 334, 428], 106),
    lampStyle: 'post',
    water: false,
    wade: 0,
    rails: false,
  },
  orchard: {
    lamps: [
      [58, 98],
      [150, 92],
      [242, 100],
      [334, 90],
      [426, 96],
    ],
    lampStyle: 'fruit',
    water: false,
    wade: 0,
    rails: false,
  },
  lighthouse: {
    lamps: [
      [44, 104],
      [126, 104],
      [208, 104],
      [290, 104],
      [404, 56],
    ],
    lampStyle: 'post',
    water: true,
    wade: 10,
    rails: false,
  },
}
