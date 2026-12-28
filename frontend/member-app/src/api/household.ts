import { deleteJson, getJson, postJson, putJson } from './client'

type Fetch = { signal?: AbortSignal }

export interface Person {
  id: number
  name: string
}

export const deviceTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

export const fetchPeople = async ({ signal }: Fetch = {}): Promise<Person[]> =>
  (await getJson('/api/household/people', { signal, label: 'People' })).people

// -- play-time limits -------------------------------------------------------

export interface PlayTime {
  allowed: boolean
  seconds_left: number | null
  reason: 'limit' | 'bedtime' | null
  used_seconds: number
  allowance_minutes: number | null
  extra_minutes: number
  bedtime_start: string | null
  bedtime_end: string | null
  asked: boolean
}

export interface PlayLimits {
  weekday_minutes: number | null
  weekend_minutes: number | null
  bedtime_start: string | null
  bedtime_end: string | null
  timezone: string
}

export interface WeekSummary {
  week_of: string
  days: number[]
  total_seconds: number
  games: { uuid: string; name: string; seconds: number }[]
}

export interface FamilyChild {
  id: number
  name: string
  limits: PlayLimits | null
  today: PlayTime | null
  played_today: number
  this_week: WeekSummary
  last_week: WeekSummary
  request: { id: number; minutes: number; note: string | null; created_at: string } | null
}

export const fetchPlayTime = async ({ signal }: Fetch = {}): Promise<PlayTime | null> =>
  (await getJson('/api/me/play-time', { signal, label: 'Play time' })).play_time

export const askForTime = (minutes: number, note: string): Promise<void> =>
  postJson('/api/me/play-time', { minutes, note })

export const fetchFamily = async ({ signal }: Fetch = {}): Promise<FamilyChild[]> =>
  (
    await getJson(`/api/family?timezone=${encodeURIComponent(deviceTimezone())}`, {
      signal,
      label: 'Family',
    })
  ).children

export const saveLimits = (id: number, limits: PlayLimits): Promise<void> =>
  putJson(`/api/family/${id}/limits`, limits)

export const giveTime = (id: number, minutes: number): Promise<void> =>
  postJson(`/api/family/${id}/extra`, { minutes })

export const answerTimeRequest = (id: number, grant: boolean): Promise<void> =>
  postJson(`/api/family/requests/${id}`, { grant })

// -- game nights --------------------------------------------------------------

export type NightAnswer = 'yes' | 'maybe' | 'no'

export interface NightGame {
  uuid: string
  name: string
  cover_url: string | null
  proposed_by: string | null
  mine: boolean
  votes: string[]
  voted: boolean
  chosen: boolean
}

export interface GameNight {
  id: number
  title: string
  starts_at: string
  location: string | null
  notes: string | null
  cancelled: boolean
  past: boolean
  remind_minutes: number
  host: string | null
  hosting: boolean
  my_answer: NightAnswer | null
  guests: (Person & { answer: NightAnswer | null })[]
  games: NightGame[]
  hidden_games: number
}

export interface NightFields {
  title: string
  starts_at: string
  timezone: string
  location: string
  notes: string
  remind_minutes: number
  guest_ids: number[]
  game_uuids?: string[]
}

const NIGHTS = '/api/game-nights'

export const fetchNights = ({ signal }: Fetch = {}): Promise<{
  coming: GameNight[]
  past: GameNight[]
}> => getJson(NIGHTS, { signal, label: 'Game nights' })

export const fetchNight = async (id: string, { signal }: Fetch = {}): Promise<GameNight> =>
  (await getJson(`${NIGHTS}/${id}`, { signal, label: 'Game night' })).night

export async function saveNight(id: number | null, fields: NightFields): Promise<GameNight> {
  const data = id ? await putJson(`${NIGHTS}/${id}`, fields) : await postJson(NIGHTS, fields)
  return data.night
}

export const cancelNight = (id: number): Promise<void> => deleteJson(`${NIGHTS}/${id}`)

export const answerNight = (id: number, answer: NightAnswer): Promise<void> =>
  putJson(`${NIGHTS}/${id}/answer`, { answer })

export const suggestGame = (id: number, gameUuid: string): Promise<void> =>
  postJson(`${NIGHTS}/${id}/games`, { game_uuid: gameUuid })

export const voteForGame = (id: number, gameUuid: string, vote: boolean): Promise<void> =>
  putJson(`${NIGHTS}/${id}/games/${gameUuid}`, { vote })

export const removeNightGame = (id: number, gameUuid: string): Promise<void> =>
  deleteJson(`${NIGHTS}/${id}/games/${gameUuid}`)

export const chooseNightGame = (id: number, gameUuid: string | null): Promise<void> =>
  putJson(`${NIGHTS}/${id}/choice`, { game_uuid: gameUuid })

// -- what can we play together? -----------------------------------------------

export interface TogetherGame {
  uuid: string
  name: string
  why: string
  cover_url: string | null
  summary: string
  hours: number | null
}

export interface TogetherRound {
  id: number
  started_by_me: boolean
  members: (Person & { me: boolean; swiped: string[] })[]
  games: TogetherGame[]
  agreed: string[]
  finished: boolean
  closest: string[]
}

export interface TogetherChoice {
  member_ids: number[]
  how: string
  length: string
  notify: boolean
}

export const fetchRounds = async ({ signal }: Fetch = {}): Promise<
  { id: number; created_at: string; names: string[] }[]
> => (await getJson('/api/together', { signal, label: 'Pick a game' })).rounds

export const startRound = async (choice: TogetherChoice): Promise<TogetherRound> =>
  (await postJson('/api/together', choice)).round

export const fetchRound = async (id: string, { signal }: Fetch = {}): Promise<TogetherRound> =>
  (await getJson(`/api/together/${id}`, { signal, label: 'Pick a game' })).round

export const swipeGame = async (
  id: number,
  gameUuid: string,
  liked: boolean,
  userId: number,
): Promise<TogetherRound> =>
  (await postJson(`/api/together/${id}`, { game_uuid: gameUuid, liked, user_id: userId })).round

// -- alerts on this device ----------------------------------------------------

export interface PushDevice {
  id: number
  device: string
  created_at: string
  last_ok_at: string | null
  endpoint_hash: string
}

export const fetchPush = ({ signal }: Fetch = {}): Promise<{
  public_key: string
  devices: PushDevice[]
}> => getJson('/api/me/push', { signal, label: 'Alerts' })

export const addPushDevice = (subscription: PushSubscriptionJSON, device: string): Promise<void> =>
  postJson('/api/me/push', { endpoint: subscription.endpoint, keys: subscription.keys, device })

export const removePushDevice = (id: number): Promise<void> => deleteJson(`/api/me/push/${id}`)

export const testPush = (): Promise<void> => postJson('/api/me/push/test')
