/**
 * The show's colors, all derived from the theme's tokens so every theme
 * recolors the city. A light theme still gets a night: the darker of its
 * background and text becomes the night, the lighter one the light.
 */
import { clamp, lerp } from './motion'

export type Rgb = [number, number, number]

export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
}

export function css(color: Rgb, alpha = 1): string {
  const [r, g, b] = color.map((v) => Math.round(clamp(v, 0, 255)))
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`
}

export function luminance([r, g, b]: Rgb): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
}

const TOKENS = {
  bg: '--od-bg',
  surface: '--od-surface-2',
  text: '--od-text',
  accent: '--od-accent',
  accent2: '--od-accent-2',
  warning: '--od-warning',
  info: '--od-info',
  danger: '--od-danger',
  success: '--od-success',
} as const

export type ThemeTokens = Record<keyof typeof TOKENS, Rgb>

/** Reads the theme's colors as numbers, whatever notation the theme wrote them in. */
export function readTokens(host: Element): ThemeTokens | null {
  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  const probe = document.createElement('span')
  probe.style.display = 'none'
  host.appendChild(probe)
  const tokens = {} as ThemeTokens
  for (const [name, token] of Object.entries(TOKENS)) {
    probe.style.color = `var(${token})`
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = getComputedStyle(probe).color
    ctx.fillRect(0, 0, 1, 1)
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
    tokens[name as keyof ThemeTokens] = [r, g, b]
  }
  probe.remove()
  return tokens
}

export interface Palette {
  night: Rgb
  pale: Rgb
  surface: Rgb
  accent: Rgb
  accent2: Rgb
  warm: Rgb
  info: Rgb
  danger: Rgb
  leaf: Rgb
  /** Lamp colors on Arcade Row, by lamp. */
  hues: Rgb[]
}

function brightEnough(color: Rgb, pale: Rgb, least: number): Rgb {
  let out = color
  for (let i = 0; i < 8 && luminance(out) < least; i += 1) out = mix(out, pale, 0.2)
  return out
}

/** The violet of the mark's crest, for themes whose second color is a shade of the first. */
const CREST_VIOLET: Rgb = [160, 128, 255]

function hue([r, g, b]: Rgb): number {
  return (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI
}

function alike(a: Rgb, b: Rgb): boolean {
  const apart = Math.abs(hue(a) - hue(b)) % 360
  return Math.min(apart, 360 - apart) < 28
}

export function paletteFrom(tokens: ThemeTokens): Palette {
  const lightTheme = luminance(tokens.bg) > luminance(tokens.text)
  let night = lightTheme ? tokens.text : tokens.bg
  const pale = lightTheme ? tokens.bg : tokens.text
  if (luminance(night) > 0.07) night = mix(night, [0, 0, 0], 1 - 0.07 / luminance(night))
  const surface = lightTheme ? mix(night, pale, 0.12) : tokens.surface
  const accent = brightEnough(tokens.accent, pale, 0.3)
  const second = alike(tokens.accent2, tokens.accent) ? CREST_VIOLET : tokens.accent2
  const accent2 = brightEnough(second, pale, 0.38)
  const warm = brightEnough(tokens.warning, pale, 0.6)
  const info = brightEnough(tokens.info, pale, 0.45)
  const danger = brightEnough(tokens.danger, pale, 0.35)
  return {
    night,
    pale,
    surface,
    accent,
    accent2,
    warm,
    info,
    danger,
    leaf: mix(tokens.success, night, 0.45),
    hues: [danger, accent2, info, warm, accent],
  }
}

export interface Sky {
  top: Rgb
  mid: Rgb
  low: Rgb
}

/** The sky for a part of the night: 0 dusk, 1 deep night, 2 before dawn, and anything between. */
export function skyAt(p: Palette, t: number, overcast: number): Sky {
  const dusk: Sky = {
    top: mix(p.night, p.accent2, 0.14),
    mid: mix(mix(p.night, p.accent2, 0.3), p.danger, 0.12),
    low: mix(p.night, mix(p.warm, p.danger, 0.35), 0.62),
  }
  const night: Sky = {
    top: mix(p.night, mix(p.info, p.accent2, 0.5), 0.09),
    mid: mix(p.night, mix(p.info, p.accent2, 0.45), 0.24),
    low: mix(p.night, mix(p.info, p.accent, 0.4), 0.46),
  }
  const dawn: Sky = {
    top: mix(p.night, p.info, 0.14),
    mid: mix(p.night, mix(p.info, p.accent2, 0.5), 0.34),
    low: mix(p.night, mix(p.danger, p.warm, 0.5), 0.55),
  }
  const [a, b, k] = t < 1 ? [dusk, night, t] : [night, dawn, t - 1]
  const grey = mix(p.night, p.pale, 0.16)
  const at = (key: keyof Sky) => mix(mix(a[key], b[key], clamp(k, 0, 1)), grey, overcast * 0.6)
  return { top: at('top'), mid: at('mid'), low: at('low') }
}
