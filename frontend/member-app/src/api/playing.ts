/** Notes for a game, and play goals. */
import { deleteJson, getJson, postJson, putJson } from './client'
import { utcOffsetMinutes } from './yearReview'

type Fetch = { signal?: AbortSignal }

export interface ChecklistItem {
  text: string
  done: boolean
}

export interface Notebook {
  text: string
  items: ChecklistItem[]
  /** Achievements this member is working on. */
  pins: number[]
  shared: boolean
  others: { name: string; text: string; items: ChecklistItem[] }[]
}

const notebookPath = (uuid: string) => `/api/games/${encodeURIComponent(uuid)}/notebook`

export const fetchNotebook = (uuid: string, { signal }: Fetch = {}): Promise<Notebook> =>
  getJson(notebookPath(uuid), { signal, label: 'Notes' })

/** Changes only what it names. */
export const saveNotebook = (
  uuid: string,
  changes: Partial<Omit<Notebook, 'others'>>,
): Promise<Notebook> => putJson(notebookPath(uuid), changes)

export type GoalPeriod = 'week' | 'month' | 'year'

export type NewGoal =
  | { kind: 'hours' | 'games' | 'finish'; target: number; period: GoalPeriod }
  | { kind: 'game'; game_uuid: string; due_on?: string }

export interface Goal {
  id: number
  kind: 'hours' | 'games' | 'finish' | 'game'
  target: number
  period: GoalPeriod | null
  game: { uuid: string; name: string | null } | null
  progress: number
  reached: boolean
  ends_on: string | null
  days_left: number | null
  late: boolean
}

const goalsPath = (id?: number) => `/api/me/goals${id ? `/${id}` : ''}?offset=${utcOffsetMinutes()}`

export const fetchGoals = ({ signal }: Fetch = {}): Promise<{ goals: Goal[] }> =>
  getJson(goalsPath(), { signal, label: 'Goals' })

export const addGoal = (goal: NewGoal): Promise<{ goals: Goal[] }> => postJson(goalsPath(), goal)

export const removeGoal = (id: number): Promise<{ goals: Goal[] }> => deleteJson(goalsPath(id))
