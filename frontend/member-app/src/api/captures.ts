import { getJson, putJson } from './client'

export interface Capture {
  id: number
  kind: 'image' | 'clip'
  name: string
  size: number
  taken_at: string
  shared: boolean
  matched_by: 'steam' | 'name' | 'session' | 'hand' | null
  in_session: boolean
  can_change: boolean
  mine: boolean
  /** Null when the file is in no member's folder. */
  owner: { id: number; name: string | null } | null
  game: { uuid: string; name: string } | null
}

export interface CapturePage {
  captures: Capture[]
  more: boolean
  set_up: boolean
  /** With the first page only: the games that have captures. */
  games?: { uuid: string; name: string; captures: number }[]
}

export interface CaptureFilters {
  game?: string
  kind?: string
  only?: string
}

type Options = { signal?: AbortSignal }

export function fetchCaptures(
  filters: CaptureFilters,
  page = 1,
  { signal }: Options = {},
): Promise<CapturePage> {
  const params = new URLSearchParams({ page: String(page) })
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value)
  return getJson(`/api/captures?${params.toString()}`, { signal })
}

export async function changeCapture(
  id: number,
  change: { shared?: boolean; game_uuid?: string | null },
): Promise<Capture> {
  return (await putJson(`/api/captures/${id}`, change)).capture
}

export function captureUrl(capture: Capture, which: 'file' | 'thumb' = 'file') {
  return `/api/captures/${capture.id}/${which}`
}
