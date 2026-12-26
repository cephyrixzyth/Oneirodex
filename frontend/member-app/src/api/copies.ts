import { deleteJson, getJson, postJson, putJson } from './client'

/** A copy of a game this member keeps (INSP-18). Private to them. */
export interface GameCopy {
  id: number
  game_uuid: string
  kind: 'physical' | 'digital'
  edition: string | null
  region: string | null
  condition: string | null
  completeness: string | null
  price_paid: string | null
  value_now?: string | null
  currency: string | null
  acquired_on: string | null
  location: string | null
  lent_to: string | null
  lent_on: string | null
  notes: string | null
  game_name?: string
}

export type CopyFields = Partial<Omit<GameCopy, 'id' | 'game_uuid' | 'game_name'>>

const base = (gameUuid: string) => `/api/games/${encodeURIComponent(gameUuid)}/copies`

export async function listCopies(gameUuid: string): Promise<GameCopy[]> {
  const data = await getJson(base(gameUuid))
  return Array.isArray(data?.copies) ? data.copies : []
}

export async function addCopy(gameUuid: string, fields: CopyFields): Promise<GameCopy> {
  return (await postJson(base(gameUuid), fields)).copy
}

export async function updateCopy(
  gameUuid: string,
  id: number,
  fields: CopyFields,
): Promise<GameCopy> {
  return (await putJson(`${base(gameUuid)}/${id}`, fields)).copy
}

export async function removeCopy(gameUuid: string, id: number): Promise<void> {
  await deleteJson(`${base(gameUuid)}/${id}`)
}
