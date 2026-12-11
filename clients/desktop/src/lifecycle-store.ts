import { invoke } from '@tauri-apps/api/core'

import { formatBearerAuthorization } from '@oneirodex/api-client'

import type { AuthStore } from './auth.js'
import {
  createLifecycleRegistry,
  isGameLifecycleState,
  type GameLifecycleRecord,
  type GameLifecycleState,
  type LifecycleRegistry,
} from './lifecycle.js'
import { isTauriRuntime } from './config-store.js'
import { getOrCreateDeviceId } from './heartbeat.js'

interface RawLifecycleRecord {
  game_uuid: string
  state: string
}

interface RawLifecycleRegistryFile {
  records?: RawLifecycleRecord[]
}

function toRawRecords(records: GameLifecycleRecord[]): RawLifecycleRecord[] {
  return records.map((record) => ({
    game_uuid: record.gameUuid,
    state: record.state,
  }))
}

function fromRawRecords(records: RawLifecycleRecord[] | undefined): GameLifecycleRecord[] {
  if (!records) {
    return []
  }

  return records.flatMap((record) => {
    if (!isGameLifecycleState(record.state)) {
      return []
    }
    return [{ gameUuid: record.game_uuid, state: record.state }]
  })
}

export async function loadLifecycleRegistryFromDisk(): Promise<GameLifecycleRecord[]> {
  if (!isTauriRuntime()) {
    return []
  }

  const raw = await invoke<RawLifecycleRegistryFile>('load_lifecycle_registry')
  return fromRawRecords(raw.records)
}

export async function saveLifecycleRegistryToDisk(records: GameLifecycleRecord[]): Promise<void> {
  if (!isTauriRuntime()) {
    return
  }

  await invoke('save_lifecycle_registry', {
    registry: {
      records: toRawRecords(records),
    },
  })
}

/**
 * Push local install states so the web library can show Install/Installed/filter.
 * States are filed under this device, so two PCs never overwrite each other.
 */
export async function syncLifecycleRegistryToServer(
  auth: AuthStore,
  records: GameLifecycleRecord[],
  fetchImpl: typeof fetch = fetch,
  deviceId: string = getOrCreateDeviceId(),
): Promise<void> {
  const baseUrl = auth.getBaseUrl()
  const token = auth.getToken()
  if (!baseUrl || !token) {
    return
  }

  try {
    const response = await fetchImpl(`${baseUrl.replace(/\/$/, '')}/api/client/lifecycle`, {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: formatBearerAuthorization(token),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ records: toRawRecords(records), device_id: deviceId }),
    })
    if (!response.ok) {
      console.warn(`[lifecycle] sync failed: ${response.status}`)
    }
  } catch (err) {
    console.warn('[lifecycle] sync error', err)
  }
}

/**
 * Pull this device's server lifecycle and merge into the local registry (local
 * wins on conflict). Only this device's states come back, so another PC's
 * installs are never adopted as local ones.
 */
export async function pullLifecycleRegistryFromServer(
  auth: AuthStore,
  registry: LifecycleRegistry,
  fetchImpl: typeof fetch = fetch,
  deviceId: string = getOrCreateDeviceId(),
): Promise<void> {
  const baseUrl = auth.getBaseUrl()
  const token = auth.getToken()
  if (!baseUrl || !token) {
    return
  }

  try {
    const url = `${baseUrl.replace(/\/$/, '')}/api/client/lifecycle?device_id=${encodeURIComponent(deviceId)}`
    const response = await fetchImpl(url, {
      method: 'GET',
      redirect: 'error',
      headers: {
        Authorization: formatBearerAuthorization(token),
      },
    })
    if (!response.ok) {
      console.warn(`[lifecycle] pull failed: ${response.status}`)
      return
    }
    const data = (await response.json()) as RawLifecycleRegistryFile
    registry.merge(fromRawRecords(data.records))
  } catch (err) {
    console.warn('[lifecycle] pull error', err)
  }
}

export interface PersistedLifecycleRegistryOptions {
  initial?: GameLifecycleRecord[]
  persist?: (records: GameLifecycleRecord[]) => void | Promise<void>
  onPersistenceError?: (error: unknown) => void
}

export function createPersistedLifecycleRegistry(
  options: PersistedLifecycleRegistryOptions = {},
): LifecycleRegistry {
  let persistenceQueue: Promise<void> = Promise.resolve()
  const registry = createLifecycleRegistry({
    initial: options.initial,
    onChange: (records) => {
      const snapshot = records.map((record) => ({ ...record }))
      const save = persistenceQueue.catch(() => undefined).then(() => options.persist?.(snapshot))
      persistenceQueue = Promise.resolve(save)
      return save
    },
    onPersistenceError: options.onPersistenceError,
  })

  return registry
}

export async function hydrateLifecycleRegistry(
  auth?: AuthStore,
  onPersistenceError?: (error: unknown) => void,
): Promise<LifecycleRegistry> {
  const initial = await loadLifecycleRegistryFromDisk()
  return createPersistedLifecycleRegistry({
    initial,
    persist: async (records) => {
      await saveLifecycleRegistryToDisk(records)
      if (auth) {
        await syncLifecycleRegistryToServer(auth, records)
      }
    },
    onPersistenceError,
  })
}

export type { GameLifecycleRecord, GameLifecycleState, LifecycleRegistry }
