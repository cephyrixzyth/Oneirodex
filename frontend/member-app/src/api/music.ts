import { deleteJson, getJson, postJson, putJson } from './client'

export interface TrackGame {
  uuid: string
  name: string
  cover_url: string | null
}

export interface Track {
  id: number
  title: string
  game: TrackGame
}

export interface Album extends TrackGame {
  tracks: number
}

export interface PlaylistSummary {
  id: number
  name: string
  tracks: number
}

export interface Playlist {
  id: number
  name: string
  tracks: Track[]
}

export type MixKind = 'all' | 'favorites' | 'recent'

type Options = { signal?: AbortSignal }

export function audioUrl(track: Track): string {
  return `/api/music/tracks/${track.id}/audio`
}

export async function fetchSoundtrack(
  gameUuid: string,
  { signal }: Options = {},
): Promise<Track[]> {
  const url = `/api/games/${encodeURIComponent(gameUuid)}/soundtrack`
  const data = await getJson(url, { signal })
  return Array.isArray(data?.tracks) ? data.tracks : []
}

export async function fetchMusic({ signal }: Options = {}): Promise<{
  albums: Album[]
  playlists: PlaylistSummary[]
}> {
  return getJson('/api/music', { signal })
}

export async function fetchMix(kind: MixKind): Promise<Track[]> {
  return (await getJson(`/api/music/mix/${kind}`)).tracks
}

export async function fetchPlaylist(id: number, { signal }: Options = {}): Promise<Playlist> {
  return (await getJson(`/api/music/playlists/${id}`, { signal })).playlist
}

export async function makePlaylist(name: string, tracks: number[]): Promise<Playlist> {
  return (await postJson('/api/music/playlists', { name, tracks })).playlist
}

export async function changePlaylist(
  id: number,
  change: { name?: string; add?: number[]; tracks?: number[] },
): Promise<Playlist> {
  return (await putJson(`/api/music/playlists/${id}`, change)).playlist
}

export async function removePlaylist(id: number): Promise<void> {
  await deleteJson(`/api/music/playlists/${id}`)
}

/** Look through the whole library in steps; returns how many games have a soundtrack. */
export async function findSoundtracks(onStep?: (found: number) => void): Promise<number> {
  let after: number | null = 0
  let found = 0
  while (after !== null) {
    const step: { next: number | null; found: number } = await postJson('/api/music/find', {
      after,
    })
    found += step.found
    after = step.next
    onStep?.(found)
  }
  return found
}
