import type { Requester } from './client.js'

/** One row of `/api/games/<uuid>/saves` — a libretro state or SRAM. */
export interface GameSave {
  id: number
  game_uuid: string
  /** `auto` (taken on leave), `cloud-state` (Sync now), `qs-<name>` (named), `cloud-sram` (battery). */
  slot_name: string
  filename: string
  size_bytes: number
  encrypted: boolean
  revision: number
  updated_at: string | null
  /** True for a resumable state; false for SRAM. */
  is_state: boolean
}

/** One retained earlier version of a save slot. */
export interface GameSaveGeneration {
  id: number
  filename: string
  size_bytes: number
  /** When this version was replaced and kept. */
  retained_at: string | null
}

export interface GameSaveHistoryResponse {
  /** Newest first, at most 25 per page. */
  generations: GameSaveGeneration[]
  /** Pass as `before` for the next page; null on the last page. */
  next_before: number | null
}

export interface GameSavesResponse {
  enabled: boolean
  game_uuid: string
  can_write_own_save: boolean
  can_delete_own_save: boolean
  /** Newest first. */
  saves: GameSave[]
}

/**
 * Emulator save states — per member, per game. Upload happens from the play
 * shell (multipart from the WebRetro bridge), so only list, delete, history
 * and restore live here.
 */
export function createSavesApi(request: Requester) {
  return {
    list(gameUuid: string, signal?: AbortSignal): Promise<GameSavesResponse> {
      return request<GameSavesResponse>(`/api/games/${encodeURIComponent(gameUuid)}/saves`, {
        signal,
      })
    },

    remove(gameUuid: string, slotName: string): Promise<{ status: string; slot_name: string }> {
      return request(
        `/api/games/${encodeURIComponent(gameUuid)}/saves/${encodeURIComponent(slotName)}`,
        { method: 'DELETE' },
      )
    },

    history(
      gameUuid: string,
      slotName: string,
      { before, signal }: { before?: number | null; signal?: AbortSignal } = {},
    ): Promise<GameSaveHistoryResponse> {
      const query = before ? `?before=${encodeURIComponent(String(before))}` : ''
      return request<GameSaveHistoryResponse>(
        `/api/games/${encodeURIComponent(gameUuid)}/saves/${encodeURIComponent(slotName)}/history${query}`,
        { signal },
      )
    },

    /**
     * Makes a retained version current again. The version it replaces is kept
     * in history, so a restore can itself be undone. `expectedRevision` must
     * match the slot's current revision or the server answers 409.
     */
    restore(
      gameUuid: string,
      slotName: string,
      generationId: number,
      expectedRevision: number,
    ): Promise<GameSave> {
      return request<GameSave>(
        `/api/games/${encodeURIComponent(gameUuid)}/saves/${encodeURIComponent(slotName)}/history/${encodeURIComponent(String(generationId))}/restore?expected_revision=${encodeURIComponent(String(expectedRevision))}`,
        { method: 'POST' },
      )
    },

    /** Copy a state to an accepted friend. Answers with the slot it landed in. */
    give(gameUuid: string, slotName: string, friendId: number): Promise<{ slot_name: string }> {
      return request(
        `/api/games/${encodeURIComponent(gameUuid)}/saves/${encodeURIComponent(slotName)}/share`,
        { method: 'POST', body: JSON.stringify({ user_id: friendId }) },
      )
    },
  }
}

export type SavesApi = ReturnType<typeof createSavesApi>
