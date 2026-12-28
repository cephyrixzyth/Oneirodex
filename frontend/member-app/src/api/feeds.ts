import { deleteJson, getJson, postJson } from './client'

/** A private feed of one of this member's lists (INSP-26). */
export interface ListFeed {
  id: number
  kind: 'collection' | 'favorites' | 'wishlist' | 'releases' | 'nights'
  collection_uuid: string | null
  token_hint: string
  created_at: string | null
  last_read_at: string | null
}

export interface CreatedFeed {
  feed: ListFeed
  rss_url: string
  json_url: string
  /** Only on feeds with dates: releases and game nights. */
  ics_url?: string
}

export async function fetchFeeds(): Promise<ListFeed[]> {
  const data = await getJson('/api/me/feeds')
  return Array.isArray(data?.feeds) ? data.feeds : []
}

export async function createFeed(
  kind: ListFeed['kind'],
  collectionUuid?: string,
): Promise<CreatedFeed> {
  return postJson('/api/me/feeds', { kind, collection_uuid: collectionUuid || null })
}

export async function revokeFeed(id: number): Promise<void> {
  await deleteJson(`/api/me/feeds/${id}`)
}
