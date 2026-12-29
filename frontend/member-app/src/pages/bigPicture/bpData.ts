import { fetchBrowseGames } from '../../api/browse'
import { fetchDiscoverSections } from '../../api/discover'
import { fetchUpNext } from '../../api/evenings'
import { fetchGameDetails } from '../../api/gameDetails'
import { fetchRecentSessions } from '../../api/playtime'
import { fetchLibraryPlatforms } from '../../api/systems'
import type { BpGame, BpRow, BpSystem } from './bpTypes'
import { viewParams, type BpView } from './bpView'

const CONTINUE_LIMIT = 8
const DISCOVER_ON_HOME = 3

function gamesOf(section: LooseProps): BpGame[] {
  const kind = section?.item_kind || 'games'
  if (kind !== 'games') return []
  const list = Array.isArray(section?.games) ? section.games : section?.items
  return Array.isArray(list) ? list.filter((game: LooseProps) => game && game.uuid) : []
}

/** Discover's game shelves as Big Picture rows; other item kinds are left out. */
export async function loadDiscoverRows(signal: AbortSignal): Promise<BpRow[]> {
  const { sections } = await fetchDiscoverSections({ signal })
  return sections
    .map((section: LooseProps, i: number) => ({
      id: `discover-${section.identifier || i}`,
      title: String(section.title || 'Discover'),
      kind: 'tall' as const,
      games: gamesOf(section),
    }))
    .filter((row: BpRow) => row.games.length > 0)
}

/**
 * Continue playing, from this member's own sessions: newest first, one tile a
 * game. Sessions carry only a name, so each title's card is read once.
 */
export async function loadContinueRow(signal: AbortSignal): Promise<BpRow | null> {
  const sessions = await fetchRecentSessions({ signal })
  const seen = new Map<string, LooseProps>()
  for (const session of sessions) {
    if (session.game_uuid && !seen.has(session.game_uuid)) seen.set(session.game_uuid, session)
    if (seen.size >= CONTINUE_LIMIT) break
  }
  const cards = await Promise.all(
    [...seen.keys()].map((uuid) =>
      fetchGameDetails(uuid, { signal }).then(
        (game: LooseProps) =>
          game?.uuid === uuid ? { ...game, last_session: seen.get(uuid) } : null,
        () => null,
      ),
    ),
  )
  const games = cards.filter(Boolean) as unknown as BpGame[]
  if (!games.length) return null
  return {
    id: 'continue',
    title: 'Continue playing',
    subtitle: 'From your sessions',
    kind: 'large',
    games,
  }
}

/** The member's own list of what to play next. */
async function loadUpNextRow(signal: AbortSignal): Promise<BpRow | null> {
  const games = await fetchUpNext({ signal })
  return games.length ? { id: 'up-next', title: 'Up next', kind: 'tall', games } : null
}

/** Home: continue playing, recently added (paged), Up next, then the top Discover shelves. */
export async function loadHomeExtras(signal: AbortSignal): Promise<BpRow[]> {
  const [continueRow, upNext, discover] = await Promise.all([
    loadContinueRow(signal).catch(() => null),
    loadUpNextRow(signal).catch(() => null),
    loadDiscoverRows(signal).catch(() => [] as BpRow[]),
  ])
  // Discover can carry its own "Continue Playing"; one of them is enough here.
  const extra = continueRow
    ? discover.filter(
        (row) =>
          row.id !== 'discover-continue_playing' &&
          row.title.toLowerCase() !== continueRow.title.toLowerCase(),
      )
    : discover
  return [continueRow, upNext, ...extra.slice(0, DISCOVER_ON_HOME)].filter(Boolean) as BpRow[]
}

export async function loadRecentPage(
  page: number,
  perPage: number,
  view: BpView,
  signal: AbortSignal,
) {
  const params: LooseProps = { per_page: perPage, ...viewParams(view, 'date_identified') }
  if (page > 1) params.page = page
  const data = await fetchBrowseGames(params, { signal })
  const games: BpGame[] = Array.isArray(data?.games) ? [...data.games] : []
  const pages = Number(data?.pages) || 1
  return { games, nextPage: page < pages ? page + 1 : 0 }
}

/** The systems this member can see that hold at least one game. */
export async function loadSystems(signal: AbortSignal): Promise<BpSystem[]> {
  const data = await fetchLibraryPlatforms({ signal })
  const list = Array.isArray(data) ? data : []
  return list
    .map((platform: LooseProps) => {
      const key = String(platform.value || platform.id || '')
      const completion = platform.set_completion
      const percent = Number(completion?.percent ?? completion?.percentage)
      return {
        key,
        name: String(platform.name || key),
        count: Number(platform.game_count) || 0,
        completion: Number.isFinite(percent) ? percent : null,
      }
    })
    .filter((system: BpSystem) => system.key && system.count > 0)
}

/** One system's games, A to Z unless asked otherwise, every page (a console shelf is browsed end to end). */
export async function loadSystemGames(
  key: string,
  view: BpView,
  signal: AbortSignal,
): Promise<BpGame[]> {
  const games: BpGame[] = []
  for (let page = 1; page <= 20; page += 1) {
    const data = await fetchBrowseGames(
      { library_platform: key, per_page: 100, page, ...viewParams(view, 'name') },
      { signal },
    )
    games.push(...(Array.isArray(data?.games) ? data.games : []))
    if (page >= (Number(data?.pages) || 1)) break
  }
  return games
}

export async function searchLibrary(query: string, signal: AbortSignal): Promise<BpGame[]> {
  const data = await fetchBrowseGames({ q: query, per_page: 48 }, { signal })
  return Array.isArray(data?.games) ? data.games : []
}

/** First letter bucket for A-Z jumps: digits and symbols share '#'. */
export function letterOf(game: BpGame): string {
  const first = String(game.name || '')
    .trim()
    .charAt(0)
    .toUpperCase()
  return first >= 'A' && first <= 'Z' ? first : '#'
}

/** Index of the next (dir 1) or previous (dir -1) letter group from `from`. */
export function letterJump(games: BpGame[], from: number, dir: 1 | -1): number {
  if (!games.length) return 0
  const here = letterOf(games[from] || games[0])
  if (dir > 0) {
    for (let i = from + 1; i < games.length; i += 1) if (letterOf(games[i]) !== here) return i
    return games.length - 1
  }
  // Back: to the start of this group, or of the previous one when already there.
  let i = from
  while (i > 0 && letterOf(games[i - 1]) === here) i -= 1
  if (i !== from) return i
  if (i === 0) return 0
  const prev = letterOf(games[i - 1])
  i -= 1
  while (i > 0 && letterOf(games[i - 1]) === prev) i -= 1
  return i
}

/** The search text after a press on the on-screen keyboard. */
export function typed(query: string, key: string): string {
  if (key === 'del') return query.slice(0, -1)
  if (key === 'clear') return ''
  return query + (key === 'space' ? ' ' : key)
}
