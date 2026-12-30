import { getJson, postJson, send } from './client'

/** Who is in a voice room, seen from its door. `room` is null when it is not for this member. */
export interface VoiceDoor {
  enabled: boolean
  room: string | null
  people: string[]
}
export interface VoiceTicket {
  room: string
  seat: number
  ice: RTCIceServer[]
}
export interface VoiceSeat {
  id: number
  user: number
  name: string
  /** False for somebody who only listens. */
  talks: boolean
  muted: boolean
  may_share: boolean
  sharing: boolean
  may_watch: boolean
}
export interface VoiceBeat {
  seats: VoiceSeat[]
  notes: { from: number; body: Record<string, unknown> }[]
}

export const HOUSEHOLD_LOBBY = 'household:lobby'
export function partyRoom(gameUuid?: string | null) {
  const id = (gameUuid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
  return id ? `household:party:${id}` : HOUSEHOLD_LOBBY
}

export const fetchVoiceDoor = (
  room = HOUSEHOLD_LOBBY,
  { signal }: { signal?: AbortSignal } = {},
): Promise<VoiceDoor> => getJson(`/api/voice?room=${encodeURIComponent(room)}`, { signal })
export const joinVoice = (body: { room: string; listening: boolean }): Promise<VoiceTicket> =>
  postJson('/api/voice/join', body)
export const beatVoice = (body: {
  seat: number
  muted: boolean
  sharing: boolean
  notes: { to: number; body: Record<string, unknown> }[]
}): Promise<VoiceBeat> => postJson('/api/voice/beat', body)
/** Also from a page that is closing. */
export const leaveVoice = (seat: number) =>
  send('/api/voice/leave', {
    method: 'POST',
    body: JSON.stringify({ seat }),
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
  })
