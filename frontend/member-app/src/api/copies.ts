import { deleteJson, getJson, postJson, putJson, send } from './client'

export interface OwnField {
  name: string
  value: string
}

export interface CopyValue {
  on: string
  value: string
  currency: string | null
}

/** A copy of a game this member keeps (INSP-18). Private to them, unless it is on the swap list. */
export interface GameCopy {
  id: number
  /** Null for a game that is on the shelf and not in the library. */
  game_uuid: string | null
  title?: string | null
  system?: string | null
  barcode?: string | null
  kind: 'physical' | 'digital'
  edition: string | null
  region: string | null
  condition: string | null
  completeness: string | null
  grade_game?: string | null
  grade_box?: string | null
  grade_manual?: string | null
  graded_by?: string | null
  grade?: string | null
  cert_number?: string | null
  own_fields?: OwnField[]
  swap?: boolean
  swap_note?: string | null
  price_paid: string | null
  value_now?: string | null
  currency: string | null
  acquired_on: string | null
  location: string | null
  lent_to: string | null
  lent_on: string | null
  notes: string | null
  game_name?: string
  photos?: number[]
  values?: CopyValue[]
}

export type CopyFields = Partial<Omit<GameCopy, 'id' | 'game_name' | 'photos' | 'values'>>

const COPIES = '/api/me/copies'

export async function listCopies(gameUuid: string): Promise<GameCopy[]> {
  const data = await getJson(`/api/games/${encodeURIComponent(gameUuid)}/copies`)
  return Array.isArray(data?.copies) ? data.copies : []
}

/** Without a `game_uuid` the copy is of a game that is only on the shelf, and needs a `title`. */
export async function addCopy(fields: CopyFields): Promise<GameCopy> {
  return (await postJson(COPIES, fields)).copy
}

export async function updateCopy(id: number, fields: CopyFields): Promise<GameCopy> {
  return (await putJson(`${COPIES}/${id}`, fields)).copy
}

export async function removeCopy(id: number): Promise<void> {
  await deleteJson(`${COPIES}/${id}`)
}

export const photoHref = (copyId: number, photoId: number) =>
  `/api/copies/${copyId}/photos/${photoId}`

export async function addPhoto(copyId: number, file: File): Promise<number> {
  const data = await send(`${COPIES}/${copyId}/photos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: file,
    label: 'Photo',
  })
  return data.photo
}

export const removePhoto = (copyId: number, photoId: number): Promise<void> =>
  deleteJson(photoHref(copyId, photoId))

export interface BarcodeAnswer {
  code: string
  title: string | null
  system: string | null
  game: { uuid: string; name: string } | null
  source: 'household' | 'upcitemdb' | null
  /** How many copies with this code the member has already. */
  mine: number
  online: boolean
}

export const findBarcode = (code: string): Promise<BarcodeAnswer> =>
  getJson(`/api/barcodes/${encodeURIComponent(code.trim())}`, { label: 'Barcode' })

export interface SwapCopy {
  id: number
  game_uuid: string | null
  game_name: string
  system: string | null
  kind: string
  edition: string | null
  region: string | null
  condition: string | null
  completeness: string | null
  grade_game: string | null
  grade_box: string | null
  grade_manual: string | null
  graded_by: string | null
  grade: string | null
  swap_note: string | null
  mine: boolean
  owner: string | null
  photos: number[]
}

export async function fetchSwaps({ signal }: { signal?: AbortSignal } = {}): Promise<SwapCopy[]> {
  const data = await getJson('/api/swaps', { signal, label: 'Swap list' })
  return Array.isArray(data?.swaps) ? data.swaps : []
}

export const askForSwap = (copyId: number, message: string): Promise<void> =>
  postJson(`/api/swaps/${copyId}/ask`, { message })

/** The address a tag or a printed code holds. */
export const tapAddress = (gameUuid: string, start: boolean) =>
  `${window.location.origin}/tap/${encodeURIComponent(gameUuid)}${start ? '?do=play' : ''}`

export const tagCodeHref = (gameUuid: string, start: boolean) =>
  `/api/games/${encodeURIComponent(gameUuid)}/tag.svg?origin=${encodeURIComponent(
    window.location.origin,
  )}${start ? '&do=play' : ''}`
