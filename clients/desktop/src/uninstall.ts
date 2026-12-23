import { invoke } from '@tauri-apps/api/core'

import type { AuthStore } from './auth.js'
import type { OneirodexClient } from './api.js'
import { isTauriRuntime } from './config-store.js'
import { logCompanion } from './connect.js'
import { downloadGameArchive } from './download.js'
import { extractInstallArchive, getInstallRecord } from './install.js'
import {
  loadInstallsFromDisk,
  saveInstallsToDisk,
  type SupersededInstall,
} from './install-store.js'
import type { GameLifecycleState, LifecycleRegistry } from './lifecycle.js'
import { assertValidGameUuid } from './paths.js'
import { discardKeptSaves, keepSaveFolders } from './save-retention.js'
import { forgetSideload } from './sideload.js'

async function removeLocalPath(path: string | undefined | null): Promise<void> {
  if (!path || !isTauriRuntime()) {
    return
  }
  await invoke('remove_path', { path })
}

/**
 * Everything on disk that belongs to the generation an update replaced, minus
 * anything the current install still uses.
 */
function supersededPaths(
  superseded: SupersededInstall | null | undefined,
  inUse: Array<string | null | undefined> = [],
): string[] {
  if (!superseded) {
    return []
  }
  const live = new Set(inUse.filter(Boolean))
  return [
    superseded.extractPath ? `${superseded.extractPath}.staging` : null,
    superseded.extractPath,
    superseded.archivePath,
    superseded.retainedPath,
  ].filter((path): path is string => Boolean(path) && !live.has(path as string))
}

/**
 * Remove the superseded generation after the record that no longer points at it
 * is already saved. Best effort by design: a failure can only leave an
 * unreferenced copy behind, and must never undo or fail the operation that
 * triggered it.
 */
async function removeSupersededBestEffort(
  superseded: SupersededInstall | null | undefined,
  inUse: Array<string | null | undefined>,
): Promise<void> {
  for (const path of supersededPaths(superseded, inUse)) {
    try {
      await removeLocalPath(path)
    } catch (error) {
      logCompanion(
        'uninstall',
        `could not remove superseded install file: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }
}

export async function kickoffUninstall(
  registry: LifecycleRegistry,
  gameUuid: string,
  options: {
    removeArchive?: boolean
    /** Install-relative save folders to keep (see save-retention.ts). */
    keepSaves?: string[]
    /** Delete in-folder saves too, including any an earlier uninstall kept. */
    deleteSaves?: boolean
  } = {},
): Promise<GameLifecycleState> {
  assertValidGameUuid(gameUuid)
  const state = registry.get(gameUuid)
  if (state !== 'downloaded' && state !== 'installed' && state !== 'update_available') {
    throw new Error(`Game ${gameUuid} cannot be uninstalled from state ${state}`)
  }

  const removeArchive = options.removeArchive ?? true
  const record = await getInstallRecord(gameUuid)
  // A folder the user registered stays theirs: forget it, delete nothing.
  if (record?.sideloaded) return forgetSideload(registry, gameUuid)
  if (record && removeArchive) {
    // Nothing is kept, so nothing is copied: a snapshot here would cost a full
    // extra copy of the game, could fail on a locked file or a full disk, and
    // would be orphaned the moment the record is dropped.
    //
    // The order matters. The record is the only thing that remembers these paths,
    // so it goes last: a removal that fails part way (a locked exe, an antivirus
    // scan) throws with the record still in place, the registry still on
    // `installed`, and a second Uninstall simply tries again. Every removal is a
    // no-op for a path that is already gone.
    if (record.extractPath) {
      // Keep known in-folder saves before the folder goes. A failed copy
      // throws here, before anything is removed, so nothing is lost.
      if (!options.deleteSaves && state !== 'downloaded' && options.keepSaves?.length) {
        await keepSaveFolders(gameUuid, record.extractPath, options.keepSaves)
      }
      // Update staging dirs may remain after a failed rename — clean them too.
      await removeLocalPath(`${record.extractPath}.staging`)
      if (state !== 'downloaded') await removeLocalPath(record.extractPath)
    }
    if (options.deleteSaves) await discardKeptSaves(gameUuid)
    await removeLocalPath(record.archivePath)
    // An earlier archive-retaining uninstall (or a reinstall from its snapshot)
    // left a snapshot behind; this is the "remove everything" path.
    await removeLocalPath(record.retainedPath)
    // The generation an update replaced is only reachable through this record too.
    for (const path of supersededPaths(record.superseded)) {
      await removeLocalPath(path)
    }
    const installs = await loadInstallsFromDisk()
    delete installs[gameUuid]
    await saveInstallsToDisk(installs)
  } else if (record) {
    // Archive-retaining uninstall: preserve the complete merged install,
    // including game-local saves. Archive retention alone cannot reconstruct a
    // base game plus later patch packs.
    const retainedPath =
      state === 'downloaded' || record.pendingUninstall
        ? record.retainedPath
        : isTauriRuntime()
          ? await invoke<string | null>('preserve_install_files', {
              path: record.extractPath,
              backupPath: `${record.extractPath}.uninstalled-${crypto.randomUUID()}`,
            })
          : record.retainedPath
    // Update staging dirs may remain after a failed rename — clean them too.
    if (record.extractPath) {
      await removeLocalPath(`${record.extractPath}.staging`)
    }

    // The snapshot is recorded before the working files go: the record is what
    // makes the snapshot reachable, so a crash in between keeps both copies.
    const installs = await loadInstallsFromDisk()
    installs[gameUuid] = {
      ...record,
      retainedPath,
      pendingUninstall: true,
      exePath: null,
      superseded: null,
    }
    await saveInstallsToDisk(installs)
    if (state !== 'downloaded') await removeLocalPath(record.extractPath)
    // The snapshot above is the complete current install; the generation an
    // earlier update replaced is no longer needed.
    await removeSupersededBestEffort(record.superseded, [
      record.extractPath,
      record.archivePath,
      retainedPath,
    ])
  }

  let next =
    !removeArchive && state === 'downloaded' ? state : registry.apply(gameUuid, 'uninstall')
  // Default uninstall removes the archive — `downloaded` without files is a dead end.
  if (removeArchive && next === 'downloaded') {
    next = registry.apply(gameUuid, 'uninstall')
  }
  return next
}

const UPDATE_SLOTS = ['update-a', 'update-b', 'update-c']

function pathLeaf(path: string): string {
  return (path.split(/[/\\]/).pop() ?? '').replace(/\.zip$/i, '')
}

/**
 * A generation name no file of the current install or the one it replaced
 * uses. Names repeat between attempts, so an interrupted download resumes and
 * a failed attempt's leftovers are overwritten instead of piling up.
 */
function freeUpdateGeneration(
  gameUuid: string,
  existing: {
    archivePath?: string | null
    extractPath?: string | null
    retainedPath?: string | null
    superseded?: SupersededInstall | null
  },
): string {
  const used = new Set(
    [
      existing.archivePath,
      existing.extractPath,
      existing.retainedPath,
      existing.superseded?.archivePath,
      existing.superseded?.extractPath,
      existing.superseded?.retainedPath,
    ]
      .filter((path): path is string => Boolean(path))
      .map(pathLeaf),
  )
  return (
    UPDATE_SLOTS.find(
      (slot) => ![...used].some((leaf) => leaf.startsWith(`${gameUuid}-${slot}`)),
    ) ?? `update-${crypto.randomUUID()}`
  )
}

async function removeQuietly(path: string | undefined | null): Promise<void> {
  try {
    await removeLocalPath(path)
  } catch {
    // Leftovers of a failed attempt are unreferenced; the next attempt retries.
  }
}

export async function kickoffUpdate(
  api: OneirodexClient,
  auth: AuthStore,
  registry: LifecycleRegistry,
  gameUuid: string,
  options: {
    fetchImpl?: typeof fetch
    onProgress?: (progress: { bytesReceived: number; totalBytes: number | null }) => void
    kind?: 'base' | 'update' | 'extra'
    versionUuid?: string
  } = {},
): Promise<GameLifecycleState> {
  assertValidGameUuid(gameUuid)
  if ((await getInstallRecord(gameUuid))?.sideloaded) {
    throw new Error(
      'This game was installed outside Oneirodex. Update it the way you installed it, or remove the folder and install the server copy.',
    )
  }
  const state = registry.get(gameUuid)
  const applyingPack =
    Boolean(options.versionUuid) || options.kind === 'update' || options.kind === 'extra'
  const needsForcedUpdateState =
    state !== 'update_available' &&
    applyingPack &&
    (state === 'installed' || state === 'downloaded')

  if (state !== 'update_available' && !needsForcedUpdateState) {
    throw new Error(`Game ${gameUuid} is not in update_available state`)
  }

  const existing = await getInstallRecord(gameUuid)
  if (!existing) throw new Error('No working install record found for update')
  if (existing.pendingUninstall) throw new Error('Finish uninstall or reinstall before updating')
  // An attempt never writes over files the record points at. The atomic
  // registry replacement is the commit point; a crash before it leaves the
  // previous install selected. A failed download keeps its partial file so the
  // next attempt resumes it.
  const record = await downloadGameArchive(api, auth, gameUuid, {
    fetchImpl: options.fetchImpl,
    onProgress: options.onProgress,
    kind: options.kind,
    versionUuid: options.versionUuid,
    generation: freeUpdateGeneration(gameUuid, existing),
  })

  // Never remove a path the saved record still points at.
  const recorded = new Set(
    [
      existing.archivePath,
      existing.extractPath,
      existing.retainedPath,
      existing.superseded?.archivePath,
      existing.superseded?.extractPath,
      existing.superseded?.retainedPath,
    ].filter(Boolean),
  )
  const attemptPaths = (paths: string[]) => paths.filter((path) => !recorded.has(path))
  let extracted: Awaited<ReturnType<typeof extractInstallArchive>>
  try {
    // An earlier attempt that died after extracting left this folder behind;
    // nothing references it.
    for (const path of attemptPaths([`${record.extractPath}.staging`, record.extractPath])) {
      await removeLocalPath(path)
    }
    extracted = await extractInstallArchive(gameUuid, record, { persist: false })
    if (isTauriRuntime() && state !== 'downloaded') {
      // Carry files absent from the update (including saves and base files in
      // patch packs). Colliding files remain recoverable in the old directory.
      await invoke('retain_install_files', {
        from: existing.extractPath,
        to: extracted.extractPath,
      })
      const oldRoot = existing.extractPath
      const oldExe = existing.exePath
      // Windows joins the exe with a backslash.
      if (
        !extracted.exePath &&
        oldRoot &&
        oldExe &&
        (oldExe.startsWith(`${oldRoot}/`) || oldExe.startsWith(`${oldRoot}\\`))
      ) {
        extracted.exePath = extracted.extractPath + oldExe.slice(oldRoot.length)
      }
    }
  } catch (error) {
    // Nothing was committed: drop this attempt's files so a failed update
    // does not strand an archive and an extracted copy.
    for (const path of attemptPaths([
      `${record.extractPath}.staging`,
      record.extractPath,
      record.archivePath,
    ])) {
      await removeQuietly(path)
    }
    throw error
  }
  // Keep the generation this update replaces — a file the new archive overwrote
  // stays recoverable there — but only that one: the generation it replaced
  // earlier is removed once the new record is saved, so repeated updates never
  // pile up full copies of the game.
  const superseded: SupersededInstall = {
    archivePath: existing.archivePath,
    extractPath: existing.extractPath,
    ...(existing.retainedPath ? { retainedPath: existing.retainedPath } : {}),
  }
  const updatedInstalls = await loadInstallsFromDisk()
  updatedInstalls[gameUuid] = { ...extracted, superseded }
  await saveInstallsToDisk(updatedInstalls)
  await removeSupersededBestEffort(existing.superseded, [
    extracted.extractPath,
    extracted.archivePath,
    superseded.extractPath,
    superseded.archivePath,
    superseded.retainedPath,
  ])

  if (needsForcedUpdateState) {
    registry.signalUpdateAvailable(gameUuid)
  }
  return registry.apply(gameUuid, 'update')
}
