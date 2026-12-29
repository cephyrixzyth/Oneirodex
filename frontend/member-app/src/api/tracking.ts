import { deleteJson, getJson, postJson, putJson } from './client'

type Fetch = { signal?: AbortSignal }

export interface Sum {
  currency: string | null
  amount: string
}

/** "12.50 EUR" the way this device writes it; without a known currency, the bare number. */
export function moneyText(amount: string | number, currency: string | null): string {
  const value = Number(amount)
  if (!currency) return value.toFixed(2)
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(value)
  } catch {
    return `${value.toFixed(2)} ${currency}`
  }
}

export const sumsText = (sums: Sum[]): string =>
  sums.map((sum) => moneyText(sum.amount, sum.currency)).join(' and ')

/** The date on this device, as yyyy-mm-dd. */
export function deviceToday(): string {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

// -- board games --------------------------------------------------------------------

export interface BoardGame {
  id: number
  name: string
  year: number | null
  min_players: number | null
  max_players: number | null
  minutes: number | null
  note: string | null
  owner: string | null
  mine: boolean
  can_change: boolean
  plays: number
  last_played_on: string | null
}

export interface BoardGames {
  games: BoardGame[]
  players: string[]
  totals: { games: number; plays: number; never: number; h_index: number }
}

export type BoardGameFields = Partial<
  Record<'name' | 'year' | 'min_players' | 'max_players' | 'minutes' | 'note', string>
>

export interface BoardGamePlayer {
  name: string
  score?: string | null
  won?: boolean
}

export interface BoardGamePlays {
  plays: {
    id: number
    played_on: string
    times: number
    players: BoardGamePlayer[]
    note: string | null
    can_remove: boolean
  }[]
  players: { name: string; plays: number; wins: number }[]
}

export const fetchBoardGames = ({ signal }: Fetch = {}): Promise<BoardGames> =>
  getJson('/api/board-games', { signal, label: 'Board games' })

export const saveBoardGame = (id: number | null, fields: BoardGameFields): Promise<BoardGames> =>
  id === null ? postJson('/api/board-games', fields) : putJson(`/api/board-games/${id}`, fields)

export const removeBoardGame = (id: number): Promise<BoardGames> =>
  deleteJson(`/api/board-games/${id}`)

export const fetchBoardGamePlays = (id: number, { signal }: Fetch = {}): Promise<BoardGamePlays> =>
  getJson(`/api/board-games/${id}/plays`, { signal, label: 'Board game plays' })

export const addBoardGamePlay = (
  id: number,
  play: { played_on: string; players: BoardGamePlayer[]; note: string },
): Promise<BoardGamePlays> => postJson(`/api/board-games/${id}/plays`, play)

export const removeBoardGamePlay = (id: number): Promise<BoardGamePlays> =>
  deleteJson(`/api/board-game-plays/${id}`)

export interface BoardGameSheet {
  games: string[]
  new: number
  known: number
  applied: boolean
}

export const importBoardGames = (text: string, apply: boolean): Promise<BoardGameSheet> =>
  postJson('/api/board-games/sheet', { text, apply })

// -- money spent in games ---------------------------------------------------------------

export interface GameSpending {
  spends: {
    id: number
    spent_on: string
    amount: string
    currency: string | null
    what: string | null
  }[]
  spent: Sum[]
  with_copies: Sum[]
  an_hour: string | null
}

const spendingPath = (uuid: string) => `/api/games/${encodeURIComponent(uuid)}/spending`

export const fetchSpending = (uuid: string, { signal }: Fetch = {}): Promise<GameSpending> =>
  getJson(spendingPath(uuid), { signal, label: 'Spending' })

export const addSpend = (
  uuid: string,
  spend: { spent_on: string; amount: string; currency: string; what: string },
): Promise<GameSpending> => postJson(spendingPath(uuid), spend)

export const removeSpend = (id: number): Promise<GameSpending> =>
  deleteJson(`/api/me/spending/${id}`)

export interface SpendingSummary {
  total: Sum[]
  games: { uuid: string; name: string; spent: Sum[] }[]
  years: { year: number; spent: Sum[] }[]
}

export const fetchSpendingSummary = ({ signal }: Fetch = {}): Promise<SpendingSummary> =>
  getJson('/api/me/spending', { signal, label: 'Spending' })

// -- repeating tasks ------------------------------------------------------------------------

export interface RepeatingTask {
  id: number
  title: string
  /** 0 is Monday. Without one the task starts again every day. */
  weekday: number | null
  done: boolean
  streak: number
  again_on: string
  game: { uuid: string; name: string } | null
}

export const fetchTasks = async ({ signal }: Fetch = {}): Promise<RepeatingTask[]> =>
  (await getJson(`/api/me/tasks?today=${deviceToday()}`, { signal, label: 'Repeating tasks' }))
    .tasks

export const addTask = (task: {
  title: string
  weekday: number | null
  game_uuid: string | null
}): Promise<unknown> => postJson('/api/me/tasks', { ...task, today: deviceToday() })

export const tickTask = (id: number, done: boolean): Promise<unknown> =>
  putJson(`/api/me/tasks/${id}`, { done, today: deviceToday() })

export const removeTask = (id: number): Promise<unknown> =>
  deleteJson(`/api/me/tasks/${id}?today=${deviceToday()}`)

// -- what a game night needs ---------------------------------------------------------------------

export interface NightItem {
  id: number
  text: string
  who: string | null
  mine: boolean
}

export interface NightItems {
  bring: NightItem[]
  costs: (NightItem & Sum)[]
  sums: {
    currency: string | null
    total: string
    moves: { from: string; to: string; amount: string }[]
  }[]
  sharing: number
}

const nightPath = (id: number) => `/api/game-nights/${id}/items`

export const fetchNightItems = (id: number, { signal }: Fetch = {}): Promise<NightItems> =>
  getJson(nightPath(id), { signal, label: 'What to bring' })

export const addNightItem = (
  id: number,
  item: { text: string; mine?: boolean; amount?: string; currency?: string },
): Promise<unknown> => postJson(nightPath(id), item)

export const takeNightItem = (id: number, item: number, mine: boolean): Promise<unknown> =>
  putJson(`${nightPath(id)}/${item}`, { mine })

export const removeNightItem = (id: number, item: number): Promise<unknown> =>
  deleteJson(`${nightPath(id)}/${item}`)

// -- looks at other sites ----------------------------------------------------------------------------

export interface SpeedrunRecords {
  enabled: boolean
  url: string | null
  failed?: boolean
  records: {
    category: string
    ms: number
    by: string | null
    date: string | null
    url: string | null
  }[]
}

export const fetchSpeedrunRecords = (
  uuid: string,
  { signal }: Fetch = {},
): Promise<SpeedrunRecords> =>
  getJson(`/api/games/${encodeURIComponent(uuid)}/speedrun-records`, { signal, label: 'Records' })

export interface WishPrice {
  found: boolean
  price: string | null
  before: string | null
  currency: string | null
  free: boolean
  url: string | null
  demo_url: string | null
}

export const fetchWishPrice = (id: number): Promise<WishPrice> =>
  getJson(`/api/me/wishes/${id}/price`, { label: 'Price' })

export const collageUrl = (period: string) => `/api/me/collage.jpg?period=${period}`
