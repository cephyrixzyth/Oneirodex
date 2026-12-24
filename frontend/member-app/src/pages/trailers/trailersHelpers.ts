/* Helpers moved out of TrailersPage (v11 cycle, H-D.2) — unchanged. */

export const SETTINGS_STORAGE_KEY = 'trailerAutoplaySettings'
export const ATTRACT_RETURN_KEY = 'attractModeReturnUrl'
export const DEFAULT_SETTINGS = { enabled: true, skipFirst: 0, skipAfter: 0 }
export const EMPTY_FILTERS: TrailerFilters = {
  library: '',
  genres: [],
  themes: [],
  dateFrom: '',
  dateTo: '',
}

/** Mirrors the server-side whitelist in convert_to_embed_url; anything else is rejected. */
export const YOUTUBE_ID_PATTERNS = [
  /youtube\.com\/watch\?v=([a-zA-Z0-9_-]+)/,
  /youtube\.com\/embed\/([a-zA-Z0-9_-]+)/,
  /youtu\.be\/([a-zA-Z0-9_-]+)/,
]

export function youTubeVideoId(url: unknown): string | null {
  if (typeof url !== 'string') {
    return null
  }
  for (const pattern of YOUTUBE_ID_PATTERNS) {
    const match = url.match(pattern)
    if (match?.[1]) {
      return match[1]
    }
  }
  return null
}

export function buildEmbedSrc(videoId: string, skipFirst: number): string {
  const params = new URLSearchParams({
    autoplay: '1',
    rel: '0',
    modestbranding: '1',
    enablejsapi: '1',
  })
  if (skipFirst > 0) {
    params.set('start', String(skipFirst))
  }
  if (window.location?.origin) {
    params.set('origin', window.location.origin)
  }
  return `https://www.youtube.com/embed/${videoId}?${params}`
}

const YOUTUBE_ORIGIN = 'https://www.youtube.com'

export const YOUTUBE_STATE = { ENDED: 0, PLAYING: 1, PAUSED: 2 }

/**
 * Follow an embedded player through its postMessage events.
 *
 * YouTube's own wrapper script (iframe_api) cannot load under this app's
 * script policy, but the embed talks to any page that says it is listening.
 * Returns a function that stops following.
 */
export function followYouTubeFrame(
  frame: HTMLIFrameElement,
  handlers: { onState: (state: number) => void; onError: () => void },
): () => void {
  let answered = false
  let lastState: number | null = null

  function send(message: Record<string, unknown>) {
    frame.contentWindow?.postMessage(
      JSON.stringify({ id: 1, channel: 'widget', ...message }),
      YOUTUBE_ORIGIN,
    )
  }

  function reportState(state: unknown) {
    if (typeof state !== 'number' || state === lastState) return
    lastState = state
    handlers.onState(state)
  }

  function onMessage(event: MessageEvent) {
    if (event.origin !== YOUTUBE_ORIGIN || event.source !== frame.contentWindow) return
    let data: any
    try {
      data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data
    } catch {
      return
    }
    if (!data?.event) return
    if (!answered) {
      answered = true
      for (const name of ['onStateChange', 'onError'])
        send({ event: 'command', func: 'addEventListener', args: [name] })
    }
    if (data.event === 'onStateChange') reportState(data.info)
    else if (data.event === 'onError') handlers.onError()
    else reportState(data.info?.playerState)
  }

  // The embed ignores the greeting until its own script has started.
  const greeting = setInterval(() => {
    if (answered) clearInterval(greeting)
    else send({ event: 'listening' })
  }, 250)
  window.addEventListener('message', onMessage)

  return () => {
    clearInterval(greeting)
    window.removeEventListener('message', onMessage)
  }
}

export interface TrailerSettings {
  enabled: boolean
  skipFirst: number
  skipAfter: number
}

export function normalizeSettings(raw: unknown): TrailerSettings {
  const r = (raw ?? {}) as Partial<Record<keyof TrailerSettings, unknown>>
  return {
    enabled: r.enabled !== false,
    skipFirst: Math.max(0, Number(r.skipFirst) || 0),
    skipAfter: Math.max(0, Number(r.skipAfter) || 0),
  }
}

export function readStoredSettings() {
  try {
    const saved = window.localStorage.getItem(SETTINGS_STORAGE_KEY)
    return saved ? normalizeSettings(JSON.parse(saved)) : DEFAULT_SETTINGS
  } catch {
    return DEFAULT_SETTINGS
  }
}

export interface TrailerFilters {
  library: string
  genres: string[]
  themes: string[]
  dateFrom: string
  dateTo: string
}

export function fromServerFilters(raw: unknown): TrailerFilters {
  const r = (raw ?? {}) as Record<string, unknown>
  return {
    library: r.library_uuid ? String(r.library_uuid) : '',
    genres: Array.isArray(r.genres) ? r.genres.map(String) : [],
    themes: Array.isArray(r.themes) ? r.themes.map(String) : [],
    dateFrom: r.date_from ? String(r.date_from) : '',
    dateTo: r.date_to ? String(r.date_to) : '',
  }
}

export function toServerFilters(filters: TrailerFilters) {
  return {
    library_uuid: filters.library || null,
    genres: filters.genres.map((id) => Number(id)),
    themes: filters.themes.map((id) => Number(id)),
    date_from: filters.dateFrom ? Number(filters.dateFrom) : null,
    date_to: filters.dateTo ? Number(filters.dateTo) : null,
  }
}

export function selectedValues(select: EventTarget | null) {
  if (!(select instanceof HTMLSelectElement)) return []
  return Array.from(select.selectedOptions).map((option) => option.value)
}

export interface TrailerOption {
  id: string | number
  name: string
}

export function labelsFor(
  options: TrailerOption[] | null | undefined,
  ids: Array<string | number>,
) {
  const wanted = new Set(ids.map(String))
  return (options || [])
    .filter((option) => wanted.has(String(option.id)))
    .map((option) => option.name)
}
