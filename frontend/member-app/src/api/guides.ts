import type { BookNode } from '../components/guide/BookContent'
import { deleteJson, getJson, putJson, send } from './client'

/** A member's own mark: a place in the walkthrough, and a name if it has one. */
export interface Bookmark {
  place: number
  label: string
}

export interface Guide {
  id: number
  title: string
  kind: 'pdf' | 'epub' | 'comic' | 'text' | 'markdown'
  size_bytes: number
  /**
   * A page of a PDF or comic, how far down a text from 0 to 1, or a book's
   * chapter from 0 with how far down it after the point. Null when not opened yet.
   */
  place: number | null
  bookmarks?: Bookmark[]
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

export async function saveGuideBookmarks(
  gameUuid: string,
  id: number,
  bookmarks: Bookmark[],
): Promise<Bookmark[]> {
  return (await putJson(`${base(gameUuid)}/${id}/bookmarks`, { bookmarks })).bookmarks
}

/** The chapters of a book, or the pages of a comic. */
export async function fetchBook(
  gameUuid: string,
  id: number,
  { signal }: { signal?: AbortSignal } = {},
): Promise<{ chapters?: string[]; pages?: string[] }> {
  return getJson(`${base(gameUuid)}/${id}/book`, { signal })
}

export async function fetchChapter(
  gameUuid: string,
  id: number,
  chapter: number,
  { signal }: { signal?: AbortSignal } = {},
): Promise<BookNode[]> {
  return (await getJson(`${base(gameUuid)}/${id}/book/${chapter}`, { signal })).content
}

export function guidePictureUrl(gameUuid: string, id: number, name: string): string {
  return `${base(gameUuid)}/${id}/picture?name=${encodeURIComponent(name)}`
}
