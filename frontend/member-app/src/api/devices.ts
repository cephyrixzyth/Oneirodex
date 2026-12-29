/** The screen beside the game, and waking the PC and the TV. */
import { getJson, postJson } from './client'

type Fetch = { signal?: AbortSignal }

export interface PlayingNow {
  game: { uuid: string; name: string; cover_url?: string | null } | null
  playing: boolean
  since: string | null
}

export const PLAYING_NOW_KEY = ['playing-now']
export const fetchPlayingNow = ({ signal }: Fetch = {}): Promise<PlayingNow> =>
  getJson('/api/me/playing-now', { signal })

export interface WakeDevice {
  id: string
  name: string
  /** Whether the server can ask it if it is on. */
  can_tell: boolean
}

export const WAKE_KEY = ['wake-devices']
export const fetchWakeDevices = async ({ signal }: Fetch = {}): Promise<WakeDevice[]> =>
  (await getJson('/api/me/wake', { signal })).devices

const wakePath = (id: string) => `/api/me/wake/${encodeURIComponent(id)}`

export const wakeDevice = (id: string) => postJson(wakePath(id), {})

export const isDeviceOn = async (id: string): Promise<boolean | null> =>
  (await getJson(wakePath(id))).on

const EVERY_MS = 5000
const TRIES = 24

/** Sends the wake call and waits up to two minutes for an answer. Null: nobody can tell. */
export async function wakeAndWait(device: WakeDevice, wait = EVERY_MS): Promise<boolean | null> {
  await wakeDevice(device.id)
  if (!device.can_tell) return null
  for (let tries = 0; tries < TRIES; tries += 1) {
    if (await isDeviceOn(device.id)) return true
    await new Promise((resolve) => window.setTimeout(resolve, wait))
  }
  return false
}
