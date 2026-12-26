import { supportsWebRetroSaves } from '../../api/saves'
import { showsRetroarchCheats } from '../../utils/detailsMedia'
import { isFirmwarePlayBlocked } from '../../utils/playHonesty'
import type { DetailsGame } from './detailsTypes'

/** Where the Play button goes, with the member's core; null when it cannot play here. */
export function browserPlayHref(game: DetailsGame | null, selectedCore: string): string | null {
  if (!game?.can_play_in_browser || isFirmwarePlayBlocked(game)) {
    return null
  }
  const cores = Array.isArray(game.emulator_cores) ? game.emulator_cores : []
  const core = selectedCore || game.emulator_core || cores[0]
  // Prefer the server play_url (WebRetro or BP-1 Nostalgist NES host) and
  // only rewrite query params when the member picks another core.
  const base = game.play_url || null
  if (!core || !game.uuid || (base && !supportsWebRetroSaves(base))) {
    return base
  }
  try {
    const url = new URL(base || '/static/vendor/webretro/webretro.html', window.location.origin)
    url.searchParams.set('guid', game.uuid)
    url.searchParams.set('core', core)
    if (game.library_platform) {
      url.searchParams.set('platform', game.library_platform)
    }
    if (showsRetroarchCheats(game)) {
      url.searchParams.set('cheat_surface', 'retroarch')
    } else {
      url.searchParams.delete('cheat_surface')
    }
    return `${url.pathname}${url.search}`
  } catch {
    return base
  }
}
