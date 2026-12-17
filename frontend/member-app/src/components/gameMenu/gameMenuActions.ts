import { confirmAction, type ActionMenuItem } from '@oneirodex/ui'
import { batchRefreshImages, queueCatalogRematch } from '../../api/batchActions'
import { getJson, sendResult } from '../../api/client'
import { addCollectionItem, fetchCollections } from '../../api/collections'
import { showToast } from '../../utils/toast'

/**
 * The game actions shared by the library tile's ⋮ menu and the details page's
 * ☰ menu. Both used to wire these differently (legacy delegated handlers in
 * popup_menu.js on the tile, direct calls on the details page); now both call
 * the same functions and differ only in what they do once a title is gone.
 */

export type MenuGame = { uuid: string; name: string; library_uuid?: string | null }

function resultMessage(data: unknown, fallback: string) {
  if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>
    for (const key of ['message', 'error']) {
      const value = record[key]
      if (typeof value === 'string' && value) return value
    }
  }
  return fallback
}

export function reportIssueHref(game: MenuGame) {
  return `/report?${new URLSearchParams({
    area: 'library',
    title: `Issue with ${game.name}`,
    url: `/game_details/${game.uuid}`,
  })}`
}

async function queueGameRematch(game: MenuGame) {
  try {
    const result = await queueCatalogRematch([game.uuid])
    showToast(
      result.queued ? 'Sent to the scan queue.' : 'This game could not be queued.',
      result.queued ? 'success' : 'warn',
    )
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Could not queue the game.', 'error')
  }
}

export async function refreshGameImages(game: MenuGame) {
  try {
    const outcome = await batchRefreshImages([game.uuid])
    if (outcome.queued?.length) {
      showToast(`Image refresh queued for ${game.name}`, 'success')
    } else {
      showToast(`Images for ${game.name} were not queued`, 'warn')
    }
  } catch (err: unknown) {
    showToast(
      err instanceof Error && err.message ? err.message : 'Could not queue the image refresh',
      'error',
    )
  }
}

async function moveGame(game: MenuGame, library: { uuid: string; name: string }) {
  const ok = await confirmAction({
    title: `Move ${game.name}?`,
    body: `It will be listed under the "${library.name}" library. Files are not moved on disk.`,
    confirmLabel: 'Move',
    tone: 'neutral',
  })
  if (!ok) return false
  try {
    const { ok: moved, data } = await sendResult('/api/move_game_to_library', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ game_uuid: game.uuid, target_library_uuid: library.uuid }),
    })
    if (moved && data?.success !== false) {
      showToast(`Moved to ${library.name}`, 'success')
      return true
    }
    showToast(resultMessage(data, 'Could not move the game'), 'error')
  } catch {
    showToast('Could not move the game', 'error')
  }
  return false
}

/** Submenu loader: every library except the one the game is in. */
export function moveToLibraryRows(
  game: MenuGame,
  onMoved?: () => void,
): () => Promise<ActionMenuItem[]> {
  return async () => {
    const rows = await getJson('/api/get_libraries', { label: 'libraries' })
    if (!Array.isArray(rows)) return []
    return (rows as Array<Record<string, unknown> | null>)
      .filter((row) => row?.uuid && row.uuid !== game.library_uuid)
      .map((row) => {
        const library = { uuid: String(row!.uuid), name: String(row!.name || 'Library') }
        return {
          key: library.uuid,
          label: library.name,
          icon: 'folder' as const,
          onSelect: () => {
            void moveGame(game, library).then((moved) => {
              if (moved) onMoved?.()
            })
          },
        }
      })
  }
}

/**
 * Submenu loader (admins): the Noctiflux recipes that would do something for
 * this game right now, such as compressing its disc images to CHD. Empty when
 * Noctiflux is off or nothing applies, so the row explains itself.
 */
export function sendToNoctifluxRows(game: MenuGame): () => Promise<ActionMenuItem[]> {
  return async () => {
    const data = (await getJson(`/api/admin/noctiflux/games/${encodeURIComponent(game.uuid)}`, {
      label: 'Noctiflux',
    })) as { ready?: unknown; recipes?: unknown } | null
    if (!data || data.ready !== true || !Array.isArray(data.recipes)) return []
    type RecipeRow = { key?: unknown; label?: unknown; files?: unknown; ready?: unknown }
    return (data.recipes as RecipeRow[])
      .filter((row) => row && row.ready === true && typeof row.key === 'string')
      .map((row) => {
        const files = Array.isArray(row.files) ? row.files.length : 0
        const label = String(row.label || row.key)
        return {
          key: String(row.key),
          label: files > 1 ? `${label} (${files} files)` : label,
          icon: 'tool' as const,
          onSelect: () => void sendToNoctiflux(game, String(row.key), label),
        }
      })
  }
}

async function sendToNoctiflux(game: MenuGame, recipe: string, label: string) {
  try {
    const { ok, data } = await sendResult(
      `/api/admin/noctiflux/games/${encodeURIComponent(game.uuid)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipe }),
      },
    )
    if (ok) {
      showToast(`${label}: sent to Noctiflux`, 'success')
      return true
    }
    showToast(resultMessage(data, 'Could not send to Noctiflux'), 'error')
  } catch {
    showToast('Could not send to Noctiflux', 'error')
  }
  return false
}

/** Submenu loader: the member's own editable shelves. */
export function addToCollectionRows(game: MenuGame): () => Promise<ActionMenuItem[]> {
  return async () => {
    const data: unknown = await fetchCollections({})
    const list: unknown = Array.isArray(data)
      ? data
      : data && typeof data === 'object'
        ? (data as { collections?: unknown }).collections
        : null
    type ShelfRow = { uuid?: unknown; name?: unknown; is_system?: unknown; can_edit?: unknown }
    const rows: ShelfRow[] = Array.isArray(list)
      ? list.filter((row): row is ShelfRow => Boolean(row && typeof row === 'object'))
      : []
    // System shelves (Favorites and friends) are maintained by the product.
    return rows
      .filter((row) => !row.is_system && row.can_edit !== false)
      .map((collection) => ({
        key: String(collection.uuid),
        label: String(collection.name),
        icon: 'collection' as const,
        onSelect: () => {
          addCollectionItem(collection.uuid, game.uuid)
            .then(() => showToast(`${game.name} added to ${collection.name}`, 'success'))
            .catch((err: unknown) =>
              showToast(
                err instanceof Error && err.message ? err.message : 'Could not add to that shelf.',
                'error',
              ),
            )
        },
      }))
  }
}

/** Confirm, then remove from the library or delete from the server. */
export async function removeGame(game: MenuGame, { fromDisk }: { fromDisk: boolean }) {
  const ok = await confirmAction(
    fromDisk
      ? {
          title: `Delete ${game.name} from the server?`,
          body: [
            'This deletes its files from disk and removes it from the library.',
            'This cannot be undone.',
          ],
          confirmLabel: 'Delete from server',
        }
      : {
          title: `Remove ${game.name} from the library?`,
          body: 'Its files stay on disk, so the next scan may add it again.',
          confirmLabel: 'Remove from library',
        },
  )
  if (!ok) return false
  try {
    const { ok: done, data } = fromDisk
      ? await sendResult('/delete_full_game', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ game_uuid: game.uuid }),
        })
      : await sendResult(`/delete_game/${game.uuid}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        })
    if (done && data?.success !== false) {
      showToast(
        resultMessage(data, fromDisk ? 'Game deleted from the server' : 'Game removed'),
        'success',
      )
      return true
    }
    showToast(
      resultMessage(data, fromDisk ? 'Could not delete the game' : 'Could not remove the game'),
      'error',
    )
  } catch {
    showToast(fromDisk ? 'Could not delete the game' : 'Could not remove the game', 'error')
  }
  return false
}

/** The admin-only management rows, identical on tile and details page. */
export function adminManageSections({
  game,
  enableDeleteOnDisk,
  onRemoved,
  onMoved,
  extraEditRows = [],
}: {
  game: MenuGame
  enableDeleteOnDisk: boolean
  onRemoved: () => void
  onMoved?: () => void
  extraEditRows?: ActionMenuItem[]
}): { organize: ActionMenuItem[]; edit: ActionMenuItem[]; danger: ActionMenuItem[] } {
  return {
    organize: [
      {
        key: 'move',
        label: 'Move to library',
        icon: 'move',
        submenu: moveToLibraryRows(game, onMoved),
        submenuEmpty: 'No other libraries',
      },
    ],
    edit: [
      { key: 'edit', label: 'Edit details', icon: 'edit', href: `/game_edit/${game.uuid}` },
      {
        key: 'rematch',
        label: 'Queue for rematch',
        icon: 'refresh',
        onSelect: () => void queueGameRematch(game),
      },
      {
        key: 'images',
        label: 'Edit images',
        icon: 'image',
        href: `/edit_game_images/${game.uuid}`,
      },
      {
        key: 'refresh',
        label: 'Refresh images',
        icon: 'refresh',
        onSelect: () => void refreshGameImages(game),
      },
      ...extraEditRows,
      {
        key: 'noctiflux',
        label: 'Send to Noctiflux',
        icon: 'tool',
        submenu: sendToNoctifluxRows(game),
        submenuEmpty: 'Noctiflux is off, or nothing here to convert',
      },
    ],
    danger: [
      {
        key: 'remove',
        label: 'Remove from library',
        icon: 'remove',
        danger: true,
        onSelect: () => {
          void removeGame(game, { fromDisk: false }).then((done) => done && onRemoved())
        },
      },
      enableDeleteOnDisk
        ? {
            key: 'delete',
            label: 'Delete from server',
            icon: 'trash',
            danger: true,
            onSelect: () => {
              void removeGame(game, { fromDisk: true }).then((done) => done && onRemoved())
            },
          }
        : null,
    ].filter(Boolean) as ActionMenuItem[],
  }
}
