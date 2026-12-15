/**
 * Per-device emulator cores for browser play (INSP-13).
 *
 * The household picks one preferred core per platform (Admin → Emulator
 * profiles). A device can differ: a phone may want the lighter SNES core, the
 * living-room PC the accurate one. The choice is kept in this browser only and
 * is applied when it is one of the cores the server offers for the game.
 */
const STORAGE_KEY = 'od-device-cores'

type CoreMap = Record<string, string>

function read(): CoreMap {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: CoreMap = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string' && value) out[key.toUpperCase()] = value
    }
    return out
  } catch {
    return {}
  }
}

export function deviceCores(): CoreMap {
  return read()
}

export function deviceCoreFor(platform: string | null | undefined): string | null {
  if (!platform) return null
  return read()[platform.toUpperCase()] || null
}

export function setDeviceCore(platform: string | null | undefined, core: string | null) {
  if (!platform) return
  const next = read()
  const key = platform.toUpperCase()
  if (core) next[key] = core
  else delete next[key]
  try {
    if (Object.keys(next).length) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    else window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage full or blocked: the choice lasts for this page only.
  }
}

/** This device's core for the game, when the server offers it; else null. */
export function deviceCoreForGame(game: {
  library_platform?: string | null
  emulator_cores?: unknown
}): string | null {
  const core = deviceCoreFor(game.library_platform)
  const offered = Array.isArray(game.emulator_cores) ? game.emulator_cores : []
  return core && offered.includes(core) ? core : null
}

/** Rewrite a WebRetro play href's `core` to this device's choice, when there is one. */
export function withDeviceCore(
  href: string | null | undefined,
  game: { library_platform?: string | null; emulator_cores?: unknown },
): string | null {
  if (!href) return null
  const core = deviceCoreForGame(game)
  if (!core) return href
  try {
    const url = new URL(href, window.location.origin)
    if (!url.searchParams.has('core')) return href
    url.searchParams.set('core', core)
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return href
  }
}

/** Tile Play target: the server play URL on this device's core, else a demo URL. */
export function devicePlayHref(game: {
  play_url?: string | null
  demo_url?: string | null
  library_platform?: string | null
  emulator_cores?: unknown
}): string | null {
  return withDeviceCore(game.play_url, game) || game.demo_url || null
}
