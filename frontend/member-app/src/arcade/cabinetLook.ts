import type {
  ArcadeCabinet,
  Finish,
  Glass,
  Marquee,
  Panel,
  Picture,
  Shape,
  Style,
} from '../api/arcade'
import { STYLES } from '../api/arcade'

/** Everything about a cabinet, with the open choices made. */
export interface CabinetLook {
  shape: Shape
  style: Style
  finish: Finish
  glass: Glass
  marquee: Marquee
  picture: Picture
  panel: Panel
  color: string
  color2: string
}

function hash(text: string) {
  let value = 2166136261
  for (const letter of text) value = Math.imul(value ^ letter.charCodeAt(0), 16777619)
  return value >>> 0
}
/** A steady colour for each game, so a cabinet looks the same on every visit. */
export const gameHue = (text: string) => hash(text) % 360

const HANDHELD = ['GB', 'GBC', 'GBA', 'NDS', 'SEGA_GG', 'LYNX', 'NGP', 'NGPC', 'WS']
const TWO_BUTTONS = [
  'NES',
  'GB',
  'GBC',
  'SEGA_MS',
  'SEGA_GG',
  'LYNX',
  'NGP',
  'NGPC',
  'PCE',
  'COLECO',
  'ATARI_7800',
]
const ONE_BUTTON = ['ATARI_2600']

export function hslHex(hue: number, saturation: number, light: number) {
  const a = saturation * Math.min(light, 1 - light)
  const part = (n: number) => {
    const k = (n + hue / 30) % 12
    const value = light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, '0')
  }
  return `#${part(0)}${part(8)}${part(4)}`
}

export function cabinetLook(cabinet: ArcadeCabinet): CabinetLook {
  const game = cabinet.games[0]
  const name = game?.name || ''
  const platform = (game?.platform || '').toUpperCase()
  const seed = hash(name)
  const hue = seed % 360
  const marquee: Marquee =
    cabinet.marquee || (seed % 5 === 0 ? 'bulbs' : seed % 5 === 1 ? 'neon' : 'tube')
  const panel: Panel = ONE_BUTTON.includes(platform)
    ? 'one'
    : TWO_BUTTONS.includes(platform)
      ? 'two'
      : 'six'
  return {
    shape: cabinet.shape || 'upright',
    style: cabinet.style || STYLES[(seed >>> 9) % STYLES.length],
    finish: cabinet.finish || 'painted',
    glass: cabinet.glass || 'clear',
    marquee,
    picture: cabinet.picture || (HANDHELD.includes(platform) ? 'lcd' : 'tube'),
    panel: cabinet.panel || panel,
    color: cabinet.color || hslHex(hue, 0.62, 0.34),
    color2: cabinet.color2 || hslHex((hue + 40 + ((seed >>> 4) % 140)) % 360, 0.8, 0.56),
  }
}

/** The six buttons of a cabinet, and what each sends when nobody chose anything else. */
export const USUAL_BUTTONS = [0, 8, 1, 9, 10, 11]
