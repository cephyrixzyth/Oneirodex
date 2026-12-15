import { deleteJson, getJson, putJson } from './client'

/** INSP-25: a member's gamepad-to-keyboard mapping for one PC game. */
export interface ControllerProfile {
  game_uuid: string
  mapping: Record<string, string>
  updated_at: string | null
}

export interface ControllerProfileResponse {
  profile: ControllerProfile | null
  controls: string[]
  keys: string[]
}

function url(gameUuid: string) {
  return `/api/games/${encodeURIComponent(gameUuid)}/controller_profile`
}

export async function getControllerProfile(gameUuid: string) {
  return (await getJson(url(gameUuid))) as ControllerProfileResponse
}

export async function saveControllerProfile(gameUuid: string, mapping: Record<string, string>) {
  return (await putJson(url(gameUuid), { mapping })) as { profile: ControllerProfile | null }
}

export async function clearControllerProfile(gameUuid: string) {
  await deleteJson(url(gameUuid))
}
