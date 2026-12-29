/**
 * How this member wants pages drawn: accent, text size, spacing, motion, menu
 * size and panel titles. The account keeps the choices and the server writes
 * them on <html>; this applies the same ones from the browser, for the live
 * preview and for the admin page, which starts without a server-drawn shell.
 */
export type LookValues = Record<string, string | undefined>

/** The value that means "as the theme draws it"; it needs no attribute. */
const DEFAULTS = {
  text_size: 'standard',
  spacing: 'standard',
  motion: 'device',
  menu_size: 'standard',
  panel_titles: 'shown',
} as const
export const LOOK_FIELDS = ['accent', ...Object.keys(DEFAULTS)]

const LOOK_ATTRIBUTES = Object.keys(DEFAULTS).map((field) => `data-${field.replace('_', '-')}`)
const ACCENT_PROPERTIES = ['--od-accent', '--btn-primary', '--od-accent-contrast']
const HEX = /^#[0-9a-f]{6}$/i

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast between two `#rrggbb` colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

/** The text colour that reads best on `accent`. */
export function accentInk(accent: string): string {
  const dark = '#0b0d10'
  const light = '#ffffff'
  return contrastRatio(accent, dark) >= contrastRatio(accent, light) ? dark : light
}

/** Show an accent. An empty one gives the colour back to the theme's stylesheet. */
export function setAccent(accent: string): void {
  const style = document.documentElement.style
  if (!accent) {
    ACCENT_PROPERTIES.forEach((name) => style.removeProperty(name))
    return
  }
  style.setProperty('--od-accent', accent)
  style.setProperty('--btn-primary', accent)
  if (HEX.test(accent)) style.setProperty('--od-accent-contrast', accentInk(accent))
  else style.removeProperty('--od-accent-contrast')
}

/** Put a look on the page. An empty accent leaves the colour as it is. */
export function applyLook(values: LookValues): void {
  const root = document.documentElement
  for (const [field, standard] of Object.entries(DEFAULTS)) {
    const attribute = `data-${field.replace('_', '-')}`
    const value = values[field]
    if (value && value !== standard) root.setAttribute(attribute, value)
    else root.removeAttribute(attribute)
  }
  if (values.accent && HEX.test(values.accent)) setAccent(values.accent)
}

/** Remember how the page looks now. Call the result to put that back. */
export function captureLook(): () => void {
  const root = document.documentElement
  const packLink = () => document.getElementById('od-icon-pack-css')
  const attributes = ['data-theme', 'data-era', 'data-icon-pack', ...LOOK_ATTRIBUTES].map(
    (name) => [name, root.getAttribute(name)] as const,
  )
  const properties = ACCENT_PROPERTIES.map(
    (name) => [name, root.style.getPropertyValue(name)] as const,
  )
  const href = packLink()?.getAttribute('href') ?? null
  return () => {
    for (const [name, value] of attributes) {
      if (value === null) root.removeAttribute(name)
      else root.setAttribute(name, value)
    }
    for (const [name, value] of properties) {
      if (value) root.style.setProperty(name, value)
      else root.style.removeProperty(name)
    }
    if (href === null) packLink()?.removeAttribute('href')
    else packLink()?.setAttribute('href', href)
  }
}

/** True when the device or the member asked for less motion. */
export function prefersLessMotion(): boolean {
  if (typeof window === 'undefined') return false
  return (
    document.documentElement.dataset.motion === 'reduced' ||
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)
  )
}
