/** A theme made in the editor: a room, a name and five colours. */
export type ThemeColours = {
  background: string
  surface: string
  text: string
  muted: string
  accent: string
}
export type ThemeRecipe = ThemeColours & { name: string; base: string }
export type ThemeRoom = { slug: string; name: string; light: boolean; colours: ThemeColours }

export const COLOUR_FIELDS: Array<{ key: keyof ThemeColours; label: string }> = [
  { key: 'background', label: 'Page' },
  { key: 'surface', label: 'Panels' },
  { key: 'text', label: 'Text' },
  { key: 'muted', label: 'Quiet text' },
  { key: 'accent', label: 'Accent' },
]

/** WCAG AA for body text. */
const READABLE = 4.5
/** Matches `_LIGHT_FROM` in custom_themes.py. */
const LIGHT_FROM = 0.18
const INKS = ['#0b0d10', '#f2f4f8']
const HEX = /^#[0-9a-f]{6}$/

const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))

export function mix(from: string, to: string, amount: number) {
  const end = channels(to)
  return `#${channels(from)
    .map((value, i) =>
      Math.round(value + (end[i] - value) * amount)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((raw) => {
    const c = raw / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(a: string, b: string) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}

export const isLight = (background: string) => luminance(background) > LIGHT_FROM

/** What is written on the accent, such as a button's label. */
export const inkOn = (accent: string) =>
  contrast(INKS[0], accent) >= contrast(INKS[1], accent) ? INKS[0] : INKS[1]

/** The raised panels, a shade off the main ones: `od-surface-2` on the server. */
const raised = (recipe: ThemeColours) =>
  mix(recipe.surface, '#ffffff', isLight(recipe.background) ? 0.5 : 0.1)

export type ReadingProblem = {
  key: 'text' | 'muted' | 'accent'
  what: string
  ratio: number
  /** The nearest colour that reads everywhere; null when no colour could. */
  fix: string | null
}

const READ_AS = {
  text: 'Text',
  muted: 'Quiet text',
  accent: 'Links and icons in the accent colour',
}

/** Colours that are hard to read on this theme's own page and panels. */
export function readingProblems(recipe: ThemeColours): ReadingProblem[] {
  const grounds = [recipe.background, recipe.surface, raised(recipe)]
  const worst = (hex: string) => Math.min(...grounds.map((ground) => contrast(hex, ground)))
  return (['text', 'muted', 'accent'] as const).flatMap((key) => {
    const ratio = worst(recipe[key])
    if (ratio >= READABLE) return []
    let fix: string | null = null
    for (let step = 1; step <= 50 && !fix; step += 1) {
      fix =
        ['#ffffff', '#000000']
          .map((end) => mix(recipe[key], end, step / 50))
          .find((hex) => worst(hex) >= READABLE) ?? null
    }
    return [{ key, what: READ_AS[key], ratio, fix }]
  })
}

const TEXT_PREFIX = 'oneirodex-theme?'

/** One line that carries the whole theme, for pasting into another server. */
export function recipeToText({ name, base, ...colours }: ThemeRecipe) {
  const fields = new URLSearchParams({ name, base })
  for (const { key } of COLOUR_FIELDS) fields.set(key, colours[key].slice(1))
  return TEXT_PREFIX + fields
}

/** Reads a shared theme; null when the text is not one. */
export function recipeFromText(text: string): ThemeRecipe | null {
  const line = text.trim()
  if (!line.startsWith(TEXT_PREFIX)) return null
  const fields = new URLSearchParams(line.slice(TEXT_PREFIX.length))
  const colour = (key: string) => `#${(fields.get(key) ?? '').toLowerCase()}`
  const recipe: ThemeRecipe = {
    name: fields.get('name') ?? '',
    base: fields.get('base') ?? '',
    background: colour('background'),
    surface: colour('surface'),
    text: colour('text'),
    muted: colour('muted'),
    accent: colour('accent'),
  }
  const whole = COLOUR_FIELDS.every(({ key }) => HEX.test(recipe[key]))
  return whole && recipe.name && recipe.base ? recipe : null
}

const starter = (
  name: string,
  base: string,
  [background, surface, text, muted, accent]: string[],
): ThemeRecipe => ({ name, base, background, surface, text, muted, accent })

/** Ready palettes, each checked by themeRecipe.test.ts to read well. */
export const STARTERS: ThemeRecipe[] = [
  starter('Pocket Green', 'greenhouse', ['#101a0c', '#1a2914', '#e4f2c4', '#b3c98a', '#a7cf3f']),
  starter('Cherry Cola', 'afterglow', ['#14070a', '#260f15', '#ffeef0', '#e0aab3', '#ff6b7d']),
  starter('Night Bus', 'signal', ['#0a0e1a', '#141b2e', '#eef2ff', '#aab6d6', '#ffb238']),
  starter('Lilac Memory Card', 'tape-deck', [
    '#15111f',
    '#221b33',
    '#f4efff',
    '#bfb2dc',
    '#b79cff',
  ]),
  starter('Rock Pool', 'tideglass', ['#06181c', '#0e272d', '#e6fbfb', '#9dc9cb', '#3fd9c9']),
  starter('Copper Wire', 'monochrome', ['#12100e', '#211c18', '#f7f0e8', '#c4b3a2', '#e58f5a']),
  starter('Strawberry Milk', 'daybreak', ['#f7e9ea', '#fff7f7', '#3a1c22', '#6d4850', '#a32a49']),
  starter('Seaside Paper', 'daybreak', ['#e6eef2', '#f7fbfd', '#14252e', '#445964', '#0d5f86']),
]
