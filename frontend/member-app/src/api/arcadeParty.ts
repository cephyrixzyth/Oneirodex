import {
  gamesQuery,
  type ArcadeGames,
  type ArcadeKind,
  type ArcadeRoom,
  type ArcadeRoomCard,
  type GamesQuery,
} from './arcade'
import { getJson, postJson, putJson, send } from './client'

export const TINTS = ['coral', 'amber', 'lime', 'mint', 'sky', 'indigo', 'violet', 'rose'] as const
export const HATS = [
  'none',
  'cap',
  'beanie',
  'top',
  'crown',
  'party',
  'headphones',
  'propeller',
] as const
export type Tint = (typeof TINTS)[number]
export type Hat = (typeof HATS)[number]
export interface PartyLook {
  color: Tint
  hat: Hat
  headset: boolean
}
/** Which arcade everybody walks in. */
export interface PartyPlace {
  source: 'mine' | ArcadeKind
  words: string
}
export interface PartyCard {
  id: number
  host: string
  locked: boolean
  people: string[]
  mine: boolean
}
export interface PartyList {
  parties: PartyCard[]
  friends: { id: number; name: string }[]
  voice: boolean
}
export interface PartySeat extends PartyLook {
  id: number
  user: number
  name: string
  host: boolean
  voice: boolean
  silenced: boolean
  may_watch: boolean
}
export interface PartyTicket {
  party: number
  seat: number
  ice: RTCIceServer[]
  voice: boolean
}
export interface PartyBeat {
  party: {
    id: number
    turn: number
    place: PartyPlace
    host: boolean
    locked: boolean
    guests_move: boolean
    open_to_friends: boolean
  }
  seats: PartySeat[]
  notes: { from: number; body: Record<string, unknown> }[]
}
export interface PartyControl {
  locked?: boolean
  guests_move?: boolean
  open_to_friends?: boolean
  resync?: boolean
  end?: boolean
  invite?: number[]
  silence?: number
  unsilence?: number
  remove?: number
}

const BASE = '/api/arcade/parties'
export const fetchParties = ({ signal }: { signal?: AbortSignal } = {}): Promise<PartyList> =>
  getJson(BASE, { signal })
export const startParty = (body: {
  open_to_friends: boolean
  invite: number[]
  place: PartyPlace
  look: PartyLook
}): Promise<PartyTicket> => postJson(BASE, body)
export const joinParty = (id: number, look: PartyLook): Promise<PartyTicket> =>
  postJson(`${BASE}/${id}/join`, { look })
export const beatParty = (
  id: number,
  body: {
    seat: number
    look?: PartyLook
    playing: string | null
    place?: PartyPlace
    notes: { to: number; body: Record<string, unknown> }[]
  },
): Promise<PartyBeat> => postJson(`${BASE}/${id}/beat`, body)
export const controlParty = (id: number, body: PartyControl) => putJson(`${BASE}/${id}`, body)
/** Also from a page that is closing. */
export const leaveParty = (id: number, seat: number) =>
  send(`${BASE}/${id}/leave`, {
    method: 'POST',
    body: JSON.stringify({ seat }),
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
  })

export const fetchPartyRooms = (id: number): Promise<{ rooms: ArcadeRoomCard[] }> =>
  getJson(`${BASE}/${id}/rooms`)
export const fetchPartyRoom = (id: number, room: number): Promise<{ room: ArcadeRoom }> =>
  getJson(`${BASE}/${id}/rooms/${room}`)
/** The host's halls. A game that is not for this member leaves its place empty. */
export type PartyGames = Omit<ArcadeGames, 'games'> & {
  games: (ArcadeGames['games'][number] | null)[]
}
export const fetchPartyGames = (
  id: number,
  query: GamesQuery,
  { signal }: { signal?: AbortSignal } = {},
): Promise<PartyGames> => getJson(`${BASE}/${id}/games?${gamesQuery(query)}`, { signal })
