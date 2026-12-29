/**
 * Device setting for Onei's idle screen (member app). Kept in this browser
 * rather than the account because it is about this screen: a TV in the
 * living room and a work laptop want different answers.
 */
export const ONEI_IDLE_STORAGE_KEY = 'od-onei-idle'

/** `on` is Onei's night city, `art` the pictures of the member's own games. */
export type IdleShow = 'on' | 'art' | 'off'

export function idleShow(storage: Pick<Storage, 'getItem'> | null = safeStorage()): IdleShow {
  try {
    const kept = storage?.getItem(ONEI_IDLE_STORAGE_KEY)
    return kept === 'off' || kept === 'art' ? kept : 'on'
  } catch {
    return 'on'
  }
}

export function setIdleShow(
  show: IdleShow,
  storage: Pick<Storage, 'setItem'> | null = safeStorage(),
): void {
  try {
    storage?.setItem(ONEI_IDLE_STORAGE_KEY, show)
  } catch {
    // Private mode or a full store: the screen keeps its default.
  }
}

let playNow: (() => void) | null = null

/** The member app's idle screen offers to play right away; returns how to take the offer back. */
export function registerOneiIdlePreview(play: () => void): () => void {
  playNow = play
  return () => {
    if (playNow === play) playNow = null
  }
}

/** Plays the idle screen now, or null where there is none (the admin app, a page that stays awake). */
export function oneiIdlePreview(): (() => void) | null {
  return playNow
}

function safeStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}
