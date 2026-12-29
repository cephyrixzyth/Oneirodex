/** Tournaments, scores and runs, play-alongs, Up next, private games and half-remembered games. */
import { deleteJson, getJson, postJson, putJson } from './client'
import type { Person } from './household'

type Fetch = { signal?: AbortSignal }

export interface GameRef {
  uuid: string
  name: string
  cover_url?: string | null
}

const gamePath = (uuid: string) => `/api/games/${encodeURIComponent(uuid)}`

// -- tournaments --------------------------------------------------------------

export type CupKind = 'knockout' | 'double' | 'league'

export interface CupMatch {
  id: string
  /** Places in the entrants list, or null while nobody got there yet. */
  sides: [number | null, number | null]
  score: [number, number] | null
  winner: number | null
}

export interface Cup {
  id: number
  title: string
  kind: CupKind
  extra: boolean
  host: string | null
  hosting: boolean
  game: GameRef | null
  entrants: string[]
  finished: boolean
  champion: string | null
  played: number
  matches_total: number
}

export interface Standing {
  entrant: number
  played: number
  won: number
  drawn: number
  lost: number
  scored: number
  against: number
  points: number
}

export interface CupDetail extends Cup {
  can_report: boolean
  stages: { name: string; matches: CupMatch[] }[]
  standings: Standing[] | null
}

export const fetchCups = async ({ signal }: Fetch = {}): Promise<Cup[]> =>
  (await getJson('/api/tournaments', { signal, label: 'Tournaments' })).tournaments

export const fetchCup = async (id: string, { signal }: Fetch = {}): Promise<CupDetail> =>
  (await getJson(`/api/tournaments/${id}`, { signal, label: 'Tournament' })).tournament

export const makeCup = async (cup: {
  title: string
  kind: CupKind
  extra: boolean
  shuffle: boolean
  game_uuid: string | null
  entrants: { name?: string; user_id?: number }[]
}): Promise<CupDetail> => (await postJson('/api/tournaments', cup)).tournament

export const reportMatch = (
  cup: number,
  match: string,
  result: { score: [number, number] | null; winner?: number | null },
): Promise<unknown> => putJson(`/api/tournaments/${cup}/matches/${match}`, result)

export const removeCup = (id: number): Promise<unknown> => deleteJson(`/api/tournaments/${id}`)

// -- scores and runs -----------------------------------------------------------

export type ScoreKind = 'score' | 'time' | 'low'

export interface Split {
  name: string
  ms: number
}

export interface Score {
  id: number
  name: string
  mine: boolean
  value: number
  splits: Split[] | null
  note: string | null
  achieved_on: string
}

export interface ScoreBoard {
  kind: ScoreKind
  board: string
  best: Score[]
  mine: Score[]
}

export interface RecentScore extends Score {
  kind: ScoreKind
  board: string
  record: boolean
  game: GameRef
}

export interface NewScore {
  kind: ScoreKind
  board: string
  value: number
  note: string
  achieved_on: string
  splits?: Split[]
}

export const fetchScores = (
  uuid: string,
  { signal }: Fetch = {},
): Promise<{ boards: ScoreBoard[]; private: boolean }> =>
  getJson(`${gamePath(uuid)}/scores`, { signal, label: 'Scores' })

export const addScore = (uuid: string, score: NewScore): Promise<unknown> =>
  postJson(`${gamePath(uuid)}/scores`, score)

export const removeScore = (id: number): Promise<unknown> => deleteJson(`/api/scores/${id}`)

export const fetchRecentScores = async ({ signal }: Fetch = {}): Promise<RecentScore[]> =>
  (await getJson('/api/scores', { signal, label: 'Scores' })).scores

export interface RunMember {
  name: string
  place: string
  state: 'in' | 'kept' | 'lost'
}

export interface ChallengeRun {
  id: number
  name: string
  mine: boolean
  title: string
  rules: string[]
  members: RunMember[]
  deaths: number
  state: 'running' | 'won' | 'lost'
  shared: boolean
  started_at: string
  ended_at: string | null
}

type RunChanges = Partial<
  Pick<ChallengeRun, 'title' | 'rules' | 'members' | 'deaths' | 'state' | 'shared'>
>

export const fetchRuns = async (uuid: string, { signal }: Fetch = {}): Promise<ChallengeRun[]> =>
  (await getJson(`${gamePath(uuid)}/runs`, { signal, label: 'Runs' })).runs

export const startRun = (uuid: string, run: RunChanges): Promise<unknown> =>
  postJson(`${gamePath(uuid)}/runs`, run)

export const changeRun = (id: number, changes: RunChanges): Promise<unknown> =>
  putJson(`/api/runs/${id}`, changes)

export const removeRun = (id: number): Promise<unknown> => deleteJson(`/api/runs/${id}`)

// -- play-alongs ----------------------------------------------------------------

export interface Along {
  id: number
  title: string
  game: GameRef
  parts: string[]
  host: string | null
  hosting: boolean
  ends_on: string | null
  joined: boolean
  /** How many parts this member has finished. */
  reached: number
  members: (Person & { reached: number })[]
}

export interface AlongDetail extends Along {
  comments: {
    id: number
    name: string
    part: number
    text: string
    created_at: string
    can_remove: boolean
  }[]
  /** Comments further on: how many, never what they say. */
  waiting: { part: number; count: number }[]
}

export const fetchAlongs = async ({ signal }: Fetch = {}): Promise<Along[]> =>
  (await getJson('/api/play-alongs', { signal, label: 'Play-alongs' })).alongs

const alongPath = (id: number | string) => `/api/play-alongs/${id}`

export const fetchAlong = async (id: string, { signal }: Fetch = {}): Promise<AlongDetail> =>
  (await getJson(alongPath(id), { signal, label: 'Play-along' })).along

export const makeAlong = async (along: {
  game_uuid: string
  title: string
  parts: string[]
  ends_on: string | null
  guest_ids: number[]
}): Promise<AlongDetail> => (await postJson('/api/play-alongs', along)).along

export const changeAlong = (
  id: number,
  changes: { title?: string; parts?: string[]; ends_on?: string | null },
): Promise<unknown> => putJson(alongPath(id), changes)

export const removeAlong = (id: number): Promise<unknown> => deleteJson(alongPath(id))

export const reachPart = (id: number, reached: number): Promise<unknown> =>
  putJson(`${alongPath(id)}/place`, { reached })

export const leaveAlong = (id: number): Promise<unknown> => deleteJson(`${alongPath(id)}/place`)

export const writeComment = (id: number, part: number, text: string): Promise<unknown> =>
  postJson(`${alongPath(id)}/comments`, { part, text })

export const removeComment = (id: number, comment: number): Promise<unknown> =>
  deleteJson(`${alongPath(id)}/comments/${comment}`)

// -- a member's own lists --------------------------------------------------------

export interface UpNextGame extends GameRef {
  hltb_hours: number | null
  play_url: string | null
}

export const UP_NEXT_KEY = ['up-next']

export const fetchUpNext = async ({ signal }: Fetch = {}): Promise<UpNextGame[]> =>
  (await getJson('/api/me/up-next', { signal, label: 'Up next' })).games

const upNextPath = (uuid: string) => `/api/me/up-next/${encodeURIComponent(uuid)}`

export const addUpNext = (uuid: string): Promise<unknown> => putJson(upNextPath(uuid), {})

export const removeUpNext = (uuid: string): Promise<unknown> => deleteJson(upNextPath(uuid))

export const orderUpNext = (games: string[]): Promise<unknown> =>
  putJson('/api/me/up-next', { games })

export const fetchPrivate = async (uuid: string, { signal }: Fetch = {}): Promise<boolean> =>
  (await getJson(`${gamePath(uuid)}/private`, { signal, label: 'Private game' })).private

export const setPrivate = async (uuid: string, on: boolean): Promise<boolean> =>
  (await putJson(`${gamePath(uuid)}/private`, { private: on })).private

export interface Subscription {
  service: string
  name: string
  leaving: boolean
}

/** What each open wish is included with, by the wish's id. */
export const fetchWishedSubscriptions = async ({ signal }: Fetch = {}): Promise<
  Record<string, Subscription[]>
> => (await getJson('/api/me/subscriptions', { signal, label: 'Subscriptions' })).included

export interface Remembered {
  understood: string[]
  games: (GameRef & {
    year: number | null
    system: string | null
    summary: string | null
    why: string[]
    fits: number
    of: number
  })[]
}

export const findRemembered = (text: string, { signal }: Fetch = {}): Promise<Remembered> =>
  getJson(`/api/remember?${new URLSearchParams({ q: text })}`, { signal, label: 'Search' })

// -- guest mode -------------------------------------------------------------------

export const startGuestMode = (pin: string): Promise<unknown> => postJson('/api/me/guest', { pin })

export const leaveGuestMode = (answer: { pin?: string; password?: string }): Promise<unknown> =>
  deleteJson('/api/me/guest', answer)
