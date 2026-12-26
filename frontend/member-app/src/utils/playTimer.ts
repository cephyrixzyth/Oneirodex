/** The one running play timer. Only its start is kept, so it survives a closed tab. */
export interface PlayTimer {
  gameUuid: string
  gameName: string
  startedAt: number
}

const KEY = 'od.play.timer'

export function readPlayTimer(): PlayTimer | null {
  try {
    const raw = JSON.parse(window.localStorage?.getItem(KEY) || 'null')
    if (raw && typeof raw.gameUuid === 'string' && Number.isFinite(raw.startedAt)) {
      return {
        gameUuid: raw.gameUuid,
        gameName: String(raw.gameName || 'another game'),
        startedAt: raw.startedAt,
      }
    }
  } catch {
    /* A blocked or damaged store means no timer. */
  }
  return null
}

export function startPlayTimer(gameUuid: string, gameName: string): PlayTimer {
  const timer = { gameUuid, gameName, startedAt: Date.now() }
  try {
    window.localStorage?.setItem(KEY, JSON.stringify(timer))
  } catch {
    /* It still runs while this page stays open. */
  }
  return timer
}

export function clearPlayTimer() {
  try {
    window.localStorage?.removeItem(KEY)
  } catch {
    /* ignore */
  }
}

export function elapsedMinutes(timer: PlayTimer, now: number): number {
  return Math.max(0, Math.floor((now - timer.startedAt) / 60_000))
}
