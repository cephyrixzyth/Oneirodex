/**
 * Uninstall keeps saves (HEROIC-UNINSTALL-01).
 *
 * Saves in the player's own folders (Documents, AppData, XDG dirs) are never
 * touched by an uninstall. Some PC games keep saves inside their game folder;
 * the community save manifest names those as `<base>/…` paths. Uninstall copies
 * those folders to `<installs>/<uuid>.kept-saves` before the game folder goes,
 * and the next install of the same game puts them back.
 */
import { invoke } from '@tauri-apps/api/core'

import { isTauriRuntime } from './config-store.js'
import { logCompanion } from './connect.js'
import { getInstallsDir } from './download.js'
import { assertValidGameUuid } from './paths.js'

// `<root>/<game>` is the same folder as `<base>` in the manifest; `<root>` alone
// is the store's library folder, not this game's.
const INSTALL_BASE = /^(?:<base>|<root>[/\\]<game>)(?:[/\\]|$)/

/**
 * Install-relative save folders from a details payload's `save_paths`.
 *
 * Only `<base>/…` templates qualify. A segment with a wildcard or another
 * placeholder ends the path at its parent folder; `..`, empty and absolute
 * results are dropped, and a folder already covered by a kept parent is not
 * listed twice.
 */
export function installRelativeSavePaths(savePaths: unknown): string[] {
  if (!Array.isArray(savePaths)) return []
  const found: string[] = []
  for (const entry of savePaths) {
    const raw =
      typeof entry === 'string'
        ? entry
        : entry &&
            typeof entry === 'object' &&
            typeof (entry as { path?: unknown }).path === 'string'
          ? (entry as { path: string }).path
          : ''
    if (!INSTALL_BASE.test(raw)) continue
    const rest = raw.replace(INSTALL_BASE, '').split(/[/\\]+/)
    const parts: string[] = []
    let ok = true
    for (const part of rest) {
      if (!part || part === '.') continue
      if (part === '..') {
        ok = false
        break
      }
      if (/[*?[\]<>]/.test(part)) break
      parts.push(part)
    }
    if (!ok || parts.length === 0) continue
    found.push(parts.join('/'))
  }
  const unique = Array.from(new Set(found)).sort((a, b) => a.length - b.length)
  return unique.filter(
    (path, index) => !unique.slice(0, index).some((parent) => path.startsWith(`${parent}/`)),
  )
}

/** Where an uninstall keeps one game's in-folder saves on this device. */
export async function keptSavesPath(gameUuid: string): Promise<string> {
  assertValidGameUuid(gameUuid)
  const installsDir = await getInstallsDir()
  return `${installsDir.replace(/[/\\]+$/, '')}/${gameUuid}.kept-saves`
}

/** Copy the named save folders out of the game folder; returns what was kept. */
export async function keepSaveFolders(
  gameUuid: string,
  extractPath: string,
  relPaths: string[],
): Promise<string[]> {
  if (!isTauriRuntime() || relPaths.length === 0) return []
  return invoke<string[]>('keep_save_folders', {
    path: extractPath,
    relPaths,
    backupPath: await keptSavesPath(gameUuid),
  })
}

/**
 * After a fresh install, put back saves an earlier uninstall kept. A failure
 * leaves the kept copy where it is and never fails the install.
 */
export async function restoreKeptSaves(gameUuid: string, extractPath: string): Promise<boolean> {
  if (!isTauriRuntime()) return false
  try {
    return await invoke<boolean>('restore_kept_saves', {
      from: await keptSavesPath(gameUuid),
      to: extractPath,
    })
  } catch (error) {
    logCompanion(
      'install',
      `kept saves were not restored and remain beside the install: ${error instanceof Error ? error.message : String(error)}`,
    )
    return false
  }
}

/** "Uninstall and delete saves" also removes saves kept by an earlier uninstall. */
export async function discardKeptSaves(gameUuid: string): Promise<void> {
  if (!isTauriRuntime()) return
  await invoke('remove_path', { path: await keptSavesPath(gameUuid) })
}
