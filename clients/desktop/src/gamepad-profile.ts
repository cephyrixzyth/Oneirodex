/**
 * Gamepad-to-keyboard layouts (INSP-25).
 *
 * The member sets a layout per PC game on the game's Controller tab. Before
 * Play, the companion fetches it (and keeps a copy for offline play), turns it
 * into an AntiMicroX profile and asks AntiMicroX to load it. A game without a
 * layout unloads the last one Oneirodex loaded, so keys never leak into the
 * next game.
 */
import { invoke } from '@tauri-apps/api/core'
import { formatBearerAuthorization } from '@oneirodex/api-client'

export type PadMapping = Record<string, string>

const CACHE_KEY = 'od-pad-profiles'
const LOADED_KEY = 'od-pad-profile-loaded'

const BUTTONS: Record<string, number> = {
  a: 1,
  b: 2,
  x: 3,
  y: 4,
  back: 5,
  start: 7,
  ls: 8,
  rs: 9,
  lb: 10,
  rb: 11,
}
const DPAD: Record<string, number> = { dpad_up: 1, dpad_right: 2, dpad_down: 4, dpad_left: 8 }
const TRIGGERS: Record<string, number> = { lt: 5, rt: 6 }
const STICKS: Record<string, [number, number]> = {
  ls_up: [1, 1],
  ls_right: [1, 3],
  ls_down: [1, 5],
  ls_left: [1, 7],
  rs_up: [2, 1],
  rs_right: [2, 3],
  rs_down: [2, 5],
  rs_left: [2, 7],
}

const NAMED_KEYS: Record<string, number> = {
  Escape: 0x01000000,
  Tab: 0x01000001,
  Backspace: 0x01000003,
  Enter: 0x01000004,
  Insert: 0x01000006,
  Delete: 0x01000007,
  Home: 0x01000010,
  End: 0x01000011,
  Left: 0x01000012,
  Up: 0x01000013,
  Right: 0x01000014,
  Down: 0x01000015,
  PageUp: 0x01000016,
  PageDown: 0x01000017,
  Shift: 0x01000020,
  Ctrl: 0x01000021,
  Alt: 0x01000023,
  Space: 0x20,
}

/** Qt key code AntiMicroX stores for a key name, or null. */
export function qtKeyCode(key: string): number | null {
  if (key in NAMED_KEYS) return NAMED_KEYS[key] ?? null
  if (/^[A-Z0-9]$/.test(key)) return key.charCodeAt(0)
  const fn = /^F([1-9]|1[0-2])$/.exec(key)
  if (fn) return 0x01000030 + Number(fn[1]) - 1
  return null
}

function slot(key: string, indent: string): string | null {
  const code = qtKeyCode(key)
  if (code === null) return null
  return (
    `${indent}<slots>\n${indent}    <slot>\n` +
    `${indent}        <code>0x${code.toString(16)}</code>\n` +
    `${indent}        <mode>keyboard</mode>\n` +
    `${indent}    </slot>\n${indent}</slots>\n`
  )
}

/** AntiMicroX `.gamecontroller.amgp` text for a layout; null when it maps nothing. */
export function buildAmgp(mapping: PadMapping): string | null {
  const parts: string[] = []
  for (const stick of [1, 2]) {
    const rows = Object.entries(STICKS)
      .filter(([control, [index]]) => index === stick && mapping[control])
      .map(([control, [, direction]]) => {
        const body = slot(mapping[control]!, '                    ')
        return body
          ? `                <stickbutton index="${direction}">\n${body}                </stickbutton>\n`
          : ''
      })
      .join('')
    if (rows) parts.push(`            <stick index="${stick}">\n${rows}            </stick>\n`)
  }
  const dpad = Object.entries(DPAD)
    .filter(([control]) => mapping[control])
    .map(([control, direction]) => {
      const body = slot(mapping[control]!, '                    ')
      return body
        ? `                <dpadbutton index="${direction}">\n${body}                </dpadbutton>\n`
        : ''
    })
    .join('')
  if (dpad) parts.push(`            <dpad index="1">\n${dpad}            </dpad>\n`)
  for (const [control, index] of Object.entries(TRIGGERS)) {
    const key = mapping[control]
    const body = key ? slot(key, '                    ') : null
    if (body) {
      parts.push(
        `            <trigger index="${index}">\n` +
          `                <throttle>positivehalf</throttle>\n` +
          `                <triggerbutton index="2">\n${body}                </triggerbutton>\n` +
          `            </trigger>\n`,
      )
    }
  }
  for (const [control, index] of Object.entries(BUTTONS)) {
    const key = mapping[control]
    const body = key ? slot(key, '                ') : null
    if (body) parts.push(`            <button index="${index}">\n${body}            </button>\n`)
  }
  if (!parts.length) return null
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<gamecontroller configversion="19" appversion="3.5.1">\n' +
    '    <!--Written by Oneirodex from your Controller tab layout.-->\n' +
    '    <names/>\n    <sets>\n        <set index="1">\n' +
    parts.join('') +
    '        </set>\n    </sets>\n</gamecontroller>\n'
  )
}

function readCache(): Record<string, PadMapping | null> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}')
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, PadMapping | null>) : {}
  } catch {
    return {}
  }
}

/** The layout from the server, falling back to the last copy seen offline. */
export async function fetchPadMapping(
  baseUrl: string | null,
  token: string | null,
  gameUuid: string,
  fetchImpl: typeof fetch = fetch,
): Promise<PadMapping | null> {
  const cache = readCache()
  if (baseUrl && token) {
    try {
      const response = await fetchImpl(
        `${baseUrl.replace(/\/$/, '')}/api/games/${encodeURIComponent(gameUuid)}/controller_profile`,
        { redirect: 'error', headers: { Authorization: formatBearerAuthorization(token) } },
      )
      if (response.ok) {
        const body = (await response.json()) as { profile?: { mapping?: PadMapping } | null }
        const mapping = body.profile?.mapping ?? null
        cache[gameUuid] = mapping
        localStorage.setItem(CACHE_KEY, JSON.stringify(cache))
        return mapping
      }
    } catch {
      // Offline: use the cached copy.
    }
  }
  return cache[gameUuid] ?? null
}

export interface PadApplyResult {
  mapper: string | null
  profile_path: string | null
  loaded: boolean
}

/**
 * Load this game's layout, or unload the one Oneirodex loaded for an earlier
 * game. Returns a status line for the member, or null when nothing changed.
 */
export async function applyPadLayout(
  gameUuid: string,
  mapping: PadMapping | null,
): Promise<string | null> {
  const xml = mapping ? buildAmgp(mapping) : null
  const hadLoaded = localStorage.getItem(LOADED_KEY)
  if (!xml && !hadLoaded) return null
  const result = await invoke<PadApplyResult>('gamepad_profile_apply', { gameUuid, xml })
  if (!result.mapper) {
    return xml
      ? 'This game has a controller layout, but AntiMicroX is not installed on this computer.'
      : null
  }
  if (xml) {
    localStorage.setItem(LOADED_KEY, gameUuid)
    return 'Controller layout loaded in AntiMicroX.'
  }
  localStorage.removeItem(LOADED_KEY)
  return null
}
