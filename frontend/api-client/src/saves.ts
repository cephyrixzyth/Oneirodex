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
  /** The screen as it was, at `savePictureUrl`. */
  has_picture?: boolean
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

/** Where a save came from: a state, a battery save, a RetroArch file or a PC save. */
export type SaveTimelineKind = 'state' | 'battery' | 'retroarch' | 'pc'

export interface SaveTimelineEntry {
  kind: SaveTimelineKind
  at: string | null
  size_bytes: number
  /** The device that sent it, or null when it was not recorded. */
  device: string | null
  /** False for an earlier version that is still kept. */
  current: boolean
  /** Playtime on record when it was saved, or null when unknown. */
  played_seconds: number | null
  /** State and battery saves; `version_id` is null for the current one. */
  slot_name?: string
  revision?: number
  version_id?: number | null
  /** RetroArch files. */
  path?: string
  file_id?: number
  version?: number
}

/** One side of a choice between two saves. */
export interface SaveChoiceSide {
  device: string | null
  at: string | null
  size_bytes: number
  played_seconds: number | null
}

/** A device's save and the library's save that nobody has chosen between yet. */
export interface SaveChoice {
  file_id: number
  path: string
  device: SaveChoiceSide
  library: SaveChoiceSide
}

export interface SaveTimelineResponse {
  /** Newest first. */
  entries: SaveTimelineEntry[]
  truncated: boolean
  choices: SaveChoice[]
}

/** One run through a game, with its own battery save and state. */
export interface SavePlaythrough {
  id: number
  name: string
  active: boolean
  pinned: boolean
  updated_at: string | null
}

export interface SavePlaythroughsResponse {
  playthroughs: SavePlaythrough[]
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

    timeline(gameUuid: string, signal?: AbortSignal): Promise<SaveTimelineResponse> {
      return request(`/api/games/${encodeURIComponent(gameUuid)}/save-timeline`, { signal })
    },

    /** Settle a choice. The save that loses stays in its history. */
    choose(fileId: number, keep: 'device' | 'library' | 'both'): Promise<{ link: string }> {
      return request(`/api/me/retroarch/files/${encodeURIComponent(String(fileId))}`, {
        method: 'POST',
        body: JSON.stringify({ keep }),
      })
    },

    /** Make a kept version of a RetroArch file current; devices get it on their next sync. */
    restoreFile(fileId: number, version: number): Promise<{ link: string }> {
      return request(`/api/me/retroarch/files/${encodeURIComponent(String(fileId))}`, {
        method: 'POST',
        body: JSON.stringify({ restore: version }),
      })
    },

    playthroughs(gameUuid: string, signal?: AbortSignal): Promise<SavePlaythroughsResponse> {
      return request(`/api/games/${encodeURIComponent(gameUuid)}/playthroughs`, { signal })
    },

    /** Start another playthrough from the current saves and switch to it. */
    startPlaythrough(gameUuid: string, name: string): Promise<SavePlaythroughsResponse> {
      return request(`/api/games/${encodeURIComponent(gameUuid)}/playthroughs`, {
        method: 'POST',
        body: JSON.stringify({ name }),
      })
    },

    updatePlaythrough(
      gameUuid: string,
      id: number,
      changes: { name?: string; pinned?: boolean; active?: true },
    ): Promise<SavePlaythroughsResponse> {
      return request(
        `/api/games/${encodeURIComponent(gameUuid)}/playthroughs/${encodeURIComponent(String(id))}`,
        { method: 'PUT', body: JSON.stringify(changes) },
      )
    },

    removePlaythrough(gameUuid: string, id: number): Promise<SavePlaythroughsResponse> {
      return request(
        `/api/games/${encodeURIComponent(gameUuid)}/playthroughs/${encodeURIComponent(String(id))}`,
        { method: 'DELETE' },
      )
    },
  }
}

export type SavesApi = ReturnType<typeof createSavesApi>
