/**
 * Lets this browser change its theme by daylight or by season. Kept on the
 * device, like the idle screen, because it is about this screen: the TV and the
 * laptop can follow different clocks. The account keeps its own saved theme.
 *
 * The page works out which theme applies now and names it in a cookie, so the
 * server draws the next page in that theme from the first paint.
 */
export interface ThemePick {
  slug: string
  era: string
}
export interface ThemeAutoConfig {
  mode: 'off' | 'device' | 'clock'
  day: ThemePick
  night: ThemePick
  dayStart: string
  nightStart: string
  seasons: Record<string, ThemePick> | null
}

const COOKIE = 'od_theme_now'
const SAFE_SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

export const THEME_AUTO_DEFAULTS: ThemeAutoConfig = {
  mode: 'off',
  day: { slug: 'daybreak', era: '' },
  night: { slug: 'default', era: '' },
  dayStart: '07:00',
  nightStart: '19:00',
  seasons: null,
}

const owner = () => document.documentElement.dataset.themeOwner || ''
const storageKey = () => `od.theme.auto.${owner()}`

function pick(value: unknown, fallback: ThemePick): ThemePick {
  const candidate = value as Partial<ThemePick> | null
  return candidate && typeof candidate.slug === 'string' && SAFE_SLUG.test(candidate.slug)
    ? { slug: candidate.slug, era: typeof candidate.era === 'string' ? candidate.era : '' }
    : fallback
}

const clock = (value: unknown, fallback: string) =>
  typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback

export function readThemeAuto(): ThemeAutoConfig {
  try {
    const stored = JSON.parse(window.localStorage.getItem(storageKey()) || '{}') || {}
    const seasons = stored.seasons && typeof stored.seasons === 'object' ? stored.seasons : null
    return {
      mode: stored.mode === 'device' || stored.mode === 'clock' ? stored.mode : 'off',
      day: pick(stored.day, THEME_AUTO_DEFAULTS.day),
      night: pick(stored.night, THEME_AUTO_DEFAULTS.night),
      dayStart: clock(stored.dayStart, THEME_AUTO_DEFAULTS.dayStart),
      nightStart: clock(stored.nightStart, THEME_AUTO_DEFAULTS.nightStart),
      seasons,
    }
  } catch {
    return { ...THEME_AUTO_DEFAULTS }
  }
}

export function saveThemeAuto(config: ThemeAutoConfig): void {
  try {
    if (config.mode === 'off' && !config.seasons) window.localStorage.removeItem(storageKey())
    else window.localStorage.setItem(storageKey(), JSON.stringify(config))
  } catch {
    // Private mode or a full store: the saved theme stays in charge.
  }
}

/** October 1 to November 1 is autumn; December 1 to January 6 is winter. */
export function seasonOn(date: Date): 'autumn' | 'winter' | null {
  const day = (date.getMonth() + 1) * 100 + date.getDate()
  if (day >= 1001 && day <= 1101) return 'autumn'
  if (day >= 1201 || day <= 106) return 'winter'
  return null
}

function isDay(config: ThemeAutoConfig, now: Date, deviceDark: boolean): boolean {
  if (config.mode === 'device') return !deviceDark
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  const { dayStart, nightStart } = config
  return dayStart <= nightStart
    ? time >= dayStart && time < nightStart
    : time >= dayStart || time < nightStart
}

/** The theme this device should show now, or null for the account's saved one. */
export function resolveThemeAuto(
  config: ThemeAutoConfig,
  now: Date,
  deviceDark: boolean,
): ThemePick | null {
  const season = seasonOn(now)
  const seasonal = season ? pick(config.seasons?.[season], { slug: '', era: '' }) : null
  if (seasonal?.slug) return seasonal
  if (config.mode === 'off') return null
  return isDay(config, now, deviceDark) ? config.day : config.night
}

function writeCookie(slug: string | null) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = slug
    ? `${COOKIE}=${owner()}.${slug}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`
    : `${COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`
}

/** Swap the theme's stylesheets in place. Each old sheet goes once its replacement is in. */
function swapStylesheets(from: string, to: string) {
  const folder = `/library/themes/${from}/`
  document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]').forEach((link) => {
    if (!link.href.includes(folder)) return
    const next = link.cloneNode() as HTMLLinkElement
    next.href = link.href.replace(folder, `/library/themes/${to}/`)
    next.onload = () => link.remove()
    // An uploaded theme need not carry every sheet; the old one still fits.
    next.onerror = () => next.remove()
    link.after(next)
  })
}

export function applyThemeAuto({ cookieOnly = false } = {}): void {
  const root = document.documentElement
  if (!owner()) return
  const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true
  const now = resolveThemeAuto(readThemeAuto(), new Date(), dark)
  writeCookie(now?.slug ?? null)
  // The preferences dialog is showing a theme somebody is trying on.
  if (cookieOnly || document.querySelector('.od-preferences')) return
  const shown = root.dataset.theme || 'default'
  const wanted = now?.slug ?? root.dataset.themeSaved ?? shown
  if (wanted === shown) return
  if (!now) {
    // Only the server knows the saved theme's room, so take it from there.
    window.location.reload()
    return
  }
  swapStylesheets(shown, wanted)
  root.dataset.theme = wanted
  if (now.era) root.dataset.era = now.era
}

let installed = false

export function installThemeAuto(): void {
  if (installed || !owner()) return
  installed = true
  const check = () => applyThemeAuto()
  check()
  window.setInterval(check, 60_000)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) check()
  })
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', check)
}
