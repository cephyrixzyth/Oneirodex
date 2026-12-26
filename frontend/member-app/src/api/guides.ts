import { deleteJson, getJson, putJson, send } from './client'

export interface Guide {
  id: number
  title: string
  kind: 'pdf' | 'text' | 'markdown'
  size_bytes: number
  /** A page of a PDF, or how far down a text from 0 to 1. Null when not opened yet. */
  place: number | null
}

const base = (gameUuid: string) => `/api/games/${encodeURIComponent(gameUuid)}/guides`

export async function fetchGuides(
  gameUuid: string,
  { signal }: { signal?: AbortSignal } = {},
): Promise<Guide[]> {
  const data = await getJson(base(gameUuid), { signal })
  return Array.isArray(data?.guides) ? data.guides : []
}

export async function addGuide(gameUuid: string, file: File): Promise<Guide> {
  const data = await send(`${base(gameUuid)}?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    body: file,
    label: 'walkthrough upload',
  })
  return data.guide
}

export async function renameGuide(gameUuid: string, id: number, title: string): Promise<Guide> {
  return (await putJson(`${base(gameUuid)}/${id}`, { title })).guide
}

export async function removeGuide(gameUuid: string, id: number): Promise<void> {
  await deleteJson(`${base(gameUuid)}/${id}`)
}

export async function fetchGuideText(
  gameUuid: string,
  id: number,
  { signal }: { signal?: AbortSignal } = {},
): Promise<string> {
  return String((await getJson(`${base(gameUuid)}/${id}/text`, { signal }))?.text ?? '')
}

export function guidePdfUrl(gameUuid: string, id: number, page: number): string {
  return `${base(gameUuid)}/${id}/pdf#page=${page}`
}

export async function saveGuidePlace(gameUuid: string, id: number, place: number): Promise<void> {
  await putJson(`${base(gameUuid)}/${id}/place`, { place })
}
