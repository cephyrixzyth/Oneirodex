/**
 * "Add installed folder" (HEROIC-SIDELOAD-01): register a game the user
 * installed outside Oneirodex.
 *
 * The folder is chosen in the operating system's own dialog, on the native
 * side, which also records it as the one folder this game may launch from. The
 * webview only learns the result. Removing a sideloaded game forgets the folder
 * and never deletes anything in it.
 */
import { invoke } from '@tauri-apps/api/core'

import { persistInstallRecord } from './download.js'
import { loadInstallsFromDisk, saveInstallsToDisk } from './install-store.js'
import type { GameLifecycleState, LifecycleRegistry } from './lifecycle.js'
import { assertValidGameUuid } from './paths.js'

interface PickedFolder {
  path: string
  exe_path: string | null
}

/** Ask for the folder and mark the game installed. `null` when the user cancels. */
export async function registerSideload(
  registry: LifecycleRegistry,
  gameUuid: string,
  gameName: string,
): Promise<GameLifecycleState | null> {
  assertValidGameUuid(gameUuid)
  const picked = await invoke<PickedFolder | null>('pick_sideload_folder', {
    gameUuid,
    gameName,
  })
  if (!picked) return null
  await persistInstallRecord(gameUuid, {
    archivePath: '',
    extractPath: picked.path,
    exePath: picked.exe_path,
    sideloaded: true,
  })
  let state = registry.get(gameUuid)
  if (state === 'not_downloaded') state = registry.apply(gameUuid, 'download')
  if (state === 'downloaded') state = registry.apply(gameUuid, 'install')
  return state
}

/** Forget a sideloaded folder. Its files stay exactly where they are. */
export async function forgetSideload(
  registry: LifecycleRegistry,
  gameUuid: string,
): Promise<GameLifecycleState> {
  assertValidGameUuid(gameUuid)
  await invoke('forget_sideload', { gameUuid })
  const installs = await loadInstallsFromDisk()
  delete installs[gameUuid]
  await saveInstallsToDisk(installs)
  let state = registry.get(gameUuid)
  while (state !== 'not_downloaded') {
    const next = registry.apply(gameUuid, 'uninstall')
    if (next === state) break
    state = next
  }
  return state
}
