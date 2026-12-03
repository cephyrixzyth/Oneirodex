import { postJson } from '../api/adminApi'
import type { UnmatchedRow } from './scanUnmatchedTypes'

/**
 * Ways to settle one Duplicate row. Only the two "delete" choices touch files,
 * and each names the copy it deletes.
 */
export type DuplicateChoice =
  | 'clear' // keep the library game, drop this entry, delete nothing
  | 'delete_folder' // keep the library game, delete this folder from disk
  | 'replace_remove' // keep this folder, remove the library game (files stay)
  | 'replace_delete' // keep this folder, delete the library game's files

export const DUPLICATE_CHOICES: Array<{
  value: DuplicateChoice
  keeps: 'library' | 'folder'
  label: string
  detail: string
  deletesFiles: boolean
}> = [
  {
    value: 'clear',
    keeps: 'library',
    label: 'Keep the library game',
    detail: 'Remove this entry from the list. No files are deleted.',
    deletesFiles: false,
  },
  {
    value: 'delete_folder',
    keeps: 'library',
    label: 'Keep the library game and delete this folder',
    detail: 'Deletes the duplicate folder from the server.',
    deletesFiles: true,
  },
  {
    value: 'replace_remove',
    keeps: 'folder',
    label: 'Use this folder instead',
    detail:
      'Removes the library game from the library, then imports this folder. Its files stay on the server.',
    deletesFiles: false,
  },
  {
    value: 'replace_delete',
    keeps: 'folder',
    label: 'Use this folder and delete the library copy',
    detail: "Deletes the library game's files from the server, then imports this folder.",
    deletesFiles: true,
  },
]

function comparablePath(path: unknown): string {
  return String(path || '')
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/\/$/, '')
    .toLowerCase()
}

/** True when one path is the other or sits inside it. */
export function pathsOverlap(a: unknown, b: unknown): boolean {
  const left = comparablePath(a)
  const right = comparablePath(b)
  if (!left || !right) return false
  return left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`)
}

/** The library game a Duplicate row collides with, when we know it. */
export function libraryCopy(row: UnmatchedRow): { uuid: string; path: string } | null {
  const uuid = String(row.matched_game?.uuid || row.matched_game_uuid || '')
  if (!uuid) return null
  return { uuid, path: String(row.matched_game?.path || '') }
}

/**
 * Why this folder can't be deleted in favour of its library copy, or null.
 * The server repeats these checks; the UI asks first so the button can say so.
 */
export function folderDeleteBlocker(row: UnmatchedRow): string | null {
  if (row.status !== 'Duplicate') return 'Only Duplicate entries can be deleted here.'
  const copy = libraryCopy(row)
  if (!copy) return 'The library copy is unknown, so this folder may be the only copy.'
  if (!copy.path) return 'The library copy has no files on the server.'
  if (pathsOverlap(copy.path, row.folder_path))
    return 'This folder and the library copy share files on disk.'
  return null
}

/** Delete one duplicate folder from disk, keeping its library copy. */
export function deleteDuplicateFolder(row: UnmatchedRow) {
  const copy = libraryCopy(row)
  return postJson('/delete_folder', {
    folder_path: String(row.folder_path || ''),
    keep_game_uuid: copy?.uuid || '',
  })
}

/** Run one choice for one row; resolves to a status sentence. */
export async function resolveDuplicate(row: UnmatchedRow, choice: DuplicateChoice) {
  const rowId = encodeURIComponent(String(row.id))
  const copy = libraryCopy(row)
  if (choice === 'clear') {
    await postJson(`/api/unmatched_folders/${rowId}/fix`, { action: 'merge' })
    return 'Kept the library game. No files were deleted.'
  }
  if (choice === 'delete_folder') {
    const blocker = folderDeleteBlocker(row)
    if (blocker) throw new Error(blocker)
    await deleteDuplicateFolder(row)
    return 'Deleted the duplicate folder. The library game was kept.'
  }
  if (!copy) throw new Error('The library copy is unknown, so nothing was changed.')
  if (choice === 'replace_delete' && pathsOverlap(copy.path, row.folder_path))
    throw new Error('This folder and the library copy share files on disk. Nothing was deleted.')
  if (choice === 'replace_delete') {
    await postJson('/delete_full_game', { game_uuid: copy.uuid })
  } else {
    await postJson(`/delete_game/${encodeURIComponent(copy.uuid)}`, {})
  }
  await postJson(`/api/unmatched_folders/${rowId}/fix`, { action: 'keep' })
  const removed =
    choice === 'replace_delete'
      ? "Deleted the library copy's files"
      : 'Removed the library game (its files are still on the server)'
  try {
    const result = await postJson(`/api/unmatched_folders/${rowId}/retry_match`, {})
    return result?.matched
      ? `${removed} and imported this folder as ${result.name || 'a game'}.`
      : `${removed}. This folder is back in Unmatched; use Fix search to import it.`
  } catch {
    return `${removed}. This folder is back in Unmatched; use Retry match or Fix search to import it.`
  }
}
