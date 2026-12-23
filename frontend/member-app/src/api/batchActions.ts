import { errorFromBody } from '@oneirodex/ui'
import { sendResult } from './client'

async function postJson(url: string, body: unknown) {
  const { ok, status, data } = await sendResult(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { ok, status, data: data ?? {} }
}

export const BATCH_FAVORITE_URL = '/api/games/batch/favorite'
export const BATCH_FRESHNESS_URL = '/api/games/batch/freshness/check'
export const BATCH_STATUS_URL = '/api/games/batch/status'
export const BATCH_WISHLIST_URL = '/api/games/batch/wishlist'
export const BATCH_REFRESH_IMAGES_URL = '/api/games/batch/refresh_images'
/** Max uuids accepted by `POST /api/games/batch/refresh_images` (librarian+). */
export const BATCH_REFRESH_IMAGES_MAX = 20

/** Play-status values accepted by `POST /api/games/batch/status` (empty = clear). */
export const BATCH_PLAY_STATUS_OPTIONS = [
  { value: 'unplayed', label: 'Unplayed' },
  { value: 'unfinished', label: 'Unfinished' },
  { value: 'beaten', label: 'Beaten' },
  { value: 'completed', label: 'Completed' },
  // INSP-4/21: the fifth status the single-tile menu has always offered. The
  // backend refused it in bulk until now, so marking a run of titles you will
  // not play meant clicking each one.
  { value: 'null', label: "Won't play" },
  { value: '', label: 'Clear' },
]

/**
 * Bulk favorite (`POST /api/games/batch/favorite`).
 *
 * @param {string[]} uuids
 * @param {boolean} favorite
 */
export async function batchSetFavorite(uuids: string[] = [], favorite: any) {
  const list: string[] = Array.from(new Set((uuids || []).filter(Boolean)))
  if (list.length === 0) {
    return { ok: true, updated: [], skipped: [], errors: [], mode: 'noop' }
  }

  const { ok, status, data } = await postJson(BATCH_FAVORITE_URL, {
    uuids: list,
    favorite: Boolean(favorite),
  })

  if (ok) {
    return {
      ok: data.ok !== false,
      updated: data.updated || list,
      skipped: data.skipped || [],
      errors: data.errors || [],
      mode: 'bulk',
      ...data,
    }
  }

  const error: LooseProps = errorFromBody(data, status, 'batch favorite')
  error.payload = data
  throw error
}

/**
 * Call Backend bulk freshness check (`POST /api/games/batch/freshness/check`).
 * Missing/disabled route still throws with `unavailable` for callers that care.
 *
 * @param {string[]} uuids
 */
export async function batchCheckFreshness(uuids: any) {
  const list = Array.from(new Set((uuids || []).filter(Boolean)))
  if (list.length === 0) {
    return { ok: true, updated: [], skipped: [], errors: [], mode: 'noop' }
  }

  // The sticky bar always re-probes the selection; the API defaults to stale-only.
  const { ok, status, data } = await postJson(BATCH_FRESHNESS_URL, {
    uuids: list,
    only_stale: false,
  })

  if (ok) {
    return {
      ok: data.ok !== false,
      updated: data.updated || [],
      skipped: data.skipped || [],
      errors: data.errors || [],
      mode: 'bulk',
      ...data,
    }
  }

  if (status === 404 || status === 501) {
    const error: LooseProps = new Error('Bulk freshness check is not available yet')
    error.status = status
    error.unavailable = true
    throw error
  }

  const error: LooseProps = errorFromBody(data, status, 'batch freshness')
  error.payload = data
  throw error
}

/**
 * Call Backend bulk play-status (`POST /api/games/batch/status`).
 * Missing/disabled route throws with `unavailable` so the sticky bar can disable.
 *
 * @param {string[]} uuids
 * @param {string} status — `unplayed` | `unfinished` | `beaten` | `completed` | ``
 */
export async function batchSetPlayStatus(uuids: any, playStatus: any) {
  const list = Array.from(new Set((uuids || []).filter(Boolean)))
  const nextStatus = typeof playStatus === 'string' ? playStatus : ''
  if (list.length === 0) {
    return {
      ok: true,
      updated: [],
      skipped: [],
      errors: [],
      mode: 'noop',
      status: nextStatus || null,
    }
  }

  const { ok, status, data } = await postJson(BATCH_STATUS_URL, {
    uuids: list,
    status: nextStatus,
  })

  if (ok) {
    return {
      ok: data.ok !== false,
      updated: data.updated || [],
      skipped: data.skipped || [],
      errors: data.errors || [],
      mode: 'bulk',
      ...data,
    }
  }

  if (status === 404 || status === 501) {
    const error: LooseProps = new Error('Bulk play status is not available yet')
    error.status = status
    error.unavailable = true
    throw error
  }

  const error: LooseProps = errorFromBody(data, status, 'batch status')
  error.payload = data
  throw error
}

/**
 * Call Backend bulk wishlist (`POST /api/games/batch/wishlist`).
 * Missing/disabled route throws with `unavailable` so the sticky bar can disable.
 *
 * @param {string[]} uuids
 * @param {{ action?: 'add' | 'remove' }} [opts]
 */
export async function batchAddToWishlist(uuids: any, opts: LooseProps = {}) {
  const list = Array.from(new Set((uuids || []).filter(Boolean)))
  if (list.length === 0) {
    return { ok: true, updated: [], skipped: [], errors: [], mode: 'noop' }
  }

  const action = opts.action === 'remove' ? 'remove' : 'add'
  const { ok, status, data } = await postJson(BATCH_WISHLIST_URL, { uuids: list, action })

  if (ok) {
    return {
      ok: data.ok !== false,
      updated: data.updated || [],
      skipped: data.skipped || [],
      errors: data.errors || [],
      mode: 'bulk',
      ...data,
    }
  }

  if (status === 404 || status === 501) {
    const error: LooseProps = new Error('Bulk wishlist is not available yet')
    error.status = status
    error.unavailable = true
    throw error
  }

  const error: LooseProps = errorFromBody(data, status, 'batch wishlist')
  error.payload = data
  throw error
}

/**
 * Call Backend bulk cover refresh (`POST /api/games/batch/refresh_images`).
 * Expect 202 `{ ok, queued, skipped, errors }` (max 20). Missing route → `unavailable`.
 *
 * @param {string[]} uuids
 */
export async function batchRefreshImages(uuids: any) {
  const list = Array.from(new Set((uuids || []).filter(Boolean)))
  if (list.length === 0) {
    return { ok: true, queued: [], skipped: [], errors: [], mode: 'noop' }
  }

  if (list.length > BATCH_REFRESH_IMAGES_MAX) {
    const error: LooseProps = new Error(
      `Select at most ${BATCH_REFRESH_IMAGES_MAX} titles to refresh covers`,
    )
    error.status = 400
    error.limit = BATCH_REFRESH_IMAGES_MAX
    error.requested = list.length
    throw error
  }

  const { ok, status, data } = await postJson(BATCH_REFRESH_IMAGES_URL, { uuids: list })

  if (ok) {
    return {
      ok: data.ok !== false,
      queued: data.queued || [],
      skipped: data.skipped || [],
      errors: data.errors || [],
      mode: 'bulk',
      ...data,
    }
  }

  if (status === 404 || status === 501) {
    const error: LooseProps = new Error('Batch cover refresh is not available yet')
    error.status = status
    error.unavailable = true
    throw error
  }

  const error: LooseProps = errorFromBody(data, status, 'batch refresh images')
  error.payload = data
  throw error
}

export async function queueCatalogRematch(
  gameUuids: string[],
): Promise<{ queued: number; skipped: number; skipped_reasons?: unknown }> {
  const result = await postJson('/api/unmatched_folders/recheck', { game_uuids: gameUuids })
  if (!result.ok) throw errorFromBody(result.data, result.status, 'Queue rematch')
  return {
    queued: Number(result.data.queued) || 0,
    skipped: Number(result.data.skipped) || 0,
    skipped_reasons: result.data.skipped_reasons,
  }
}
