import type { RoomPiece } from '../pages/roomPieces'
import { getJson, putJson } from './client'

export type RoomPieceGame = NonNullable<RoomPiece['game']>

export interface MemberRoom {
  theme: string
  open_to_friends: boolean
  pieces: RoomPiece[]
}

export interface OwnRoom {
  room: MemberRoom
  /** Games a figure can be made for. */
  finished: RoomPieceGame[]
  friends: { id: number; name: string }[]
}

export async function fetchOwnRoom({ signal }: { signal?: AbortSignal } = {}): Promise<OwnRoom> {
  return getJson('/api/me/room', { signal })
}

export async function saveOwnRoom({
  theme,
  open_to_friends,
  pieces,
}: MemberRoom): Promise<MemberRoom> {
  const body = {
    theme,
    open_to_friends,
    pieces: pieces
      // A piece whose game has left the library cannot be kept.
      .filter((piece) => piece.game || (piece.kind !== 'figure' && piece.kind !== 'poster'))
      .map(({ kind, x, z, turn, game }) => ({ kind, x, z, turn, game_uuid: game?.uuid })),
  }
  return (await putJson('/api/me/room', body)).room
}

export async function visitRoom(
  userId: number,
): Promise<{ owner: { id: number; name: string }; theme: string; pieces: RoomPiece[] }> {
  return (await getJson(`/api/members/${userId}/room`)).room
}
