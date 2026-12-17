/**
 * Recovery for a browser that is running an older Oneirodex build than the
 * server it is talking to.
 *
 * Every upgrade replaces the hashed route chunks. A tab (or an installed-app
 * service worker cache) still holding the previous entry bundle asks for
 * chunks that no longer exist, so every lazily loaded page fails while the
 * pages bundled into the entry keep working. One reload with the asset cache
 * dropped fetches the new build; a second failure inside the window is a real
 * fault and is shown, not looped on.
 */

const RELOAD_KEY = 'od.staleBuildReloadAt'
const RELOAD_WINDOW_MS = 60_000
const CHUNK_ERROR =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|ChunkLoadError|Loading (?:CSS )?chunk [^ ]+ failed|'text\/html' is not a valid JavaScript MIME type/i

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false
  let text: string
  if (error instanceof Error) {
    text = `${error.name}: ${error.message}`
  } else if (typeof error === 'object' && 'message' in error) {
    text = String((error as { message: unknown }).message)
  } else {
    text = String(error)
  }
  return CHUNK_ERROR.test(text)
}

function recentlyReloaded(now: number): boolean {
  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_KEY) || 0)
    return Number.isFinite(last) && now - last < RELOAD_WINDOW_MS
  } catch {
    // No session storage means no loop guard: never reload automatically.
    return true
  }
}

async function dropAssetCaches(): Promise<void> {
  try {
    if (typeof caches === 'undefined') return
    const names = await caches.keys()
    await Promise.all(
      names
        .filter((name) => name.startsWith('oneirodex-assets-'))
        .map((name) => caches.delete(name)),
    )
  } catch {
    // Cache Storage is optional; the reload alone still revalidates the entry.
  }
}

/**
 * Reload once to pick up the current build. Returns false (and does nothing)
 * when a reload for this reason already happened in the last minute, so the
 * caller shows its error instead.
 */
export function recoverFromStaleBuild(
  reload: () => void = () => window.location.reload(),
  now: number = Date.now(),
): boolean {
  if (recentlyReloaded(now)) return false
  try {
    window.sessionStorage.setItem(RELOAD_KEY, String(now))
  } catch {
    return false
  }
  void dropAssetCaches().finally(reload)
  return true
}

/** Vite fires this when a lazy route's CSS or shared chunk fails to preload. */
export function installStaleBuildRecovery(): void {
  window.addEventListener('vite:preloadError', (event) => {
    if (recoverFromStaleBuild()) event.preventDefault()
  })
}
