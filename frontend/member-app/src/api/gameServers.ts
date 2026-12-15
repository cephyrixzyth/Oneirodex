import { deleteJson, getJson, postJson, putJson } from './client'

/** A household game server (INSP-16). Admin fields only come back for admins. */
export interface GameServer {
  uuid: string
  display_name: string
  connect_string: string
  game_uuid: string | null
  invite_note: string | null
  health_url?: string | null
  container_id?: string | null
  compose_project?: string | null
}

export interface GameServerHealth {
  reachable: boolean | null
  method?: string | null
  error?: string | null
  latency_ms?: number | null
  /** Live details from a Source-style (A2S) query, for udp:// servers. */
  name?: string | null
  map?: string | null
  game?: string | null
  players?: number | null
  max_players?: number | null
}

/** A server that answered an A2S query on the household network. */
export interface DiscoveredServer {
  host: string
  port: number
  name: string
  map: string
  game: string
  players: number
  max_players: number
  password: boolean
}

export interface GameServerPower {
  available: boolean
  container: string | null
  state: string | null
  running?: boolean
  health?: string | null
  error?: string
}

export interface GameServerAcl {
  can_manage: boolean
}

export type GameServerInput = Partial<
  Pick<
    GameServer,
    'display_name' | 'connect_string' | 'game_uuid' | 'invite_note' | 'health_url' | 'container_id'
  >
>

const base = '/api/game-servers'
const one = (uuid: string) => `${base}/${encodeURIComponent(uuid)}`

export async function listGameServers({ signal }: { signal?: AbortSignal } = {}) {
  const data = await getJson(base, { signal })
  return (Array.isArray(data?.servers) ? data.servers : []) as GameServer[]
}

export async function fetchGameServerAcl({ signal }: { signal?: AbortSignal } = {}) {
  const data = await getJson(`${base}/acl-check`, { signal })
  return { can_manage: Boolean(data?.can_manage) } as GameServerAcl
}

export async function fetchGameServerStatus(uuid: string) {
  return (await getJson(`${one(uuid)}/status`)) as GameServerHealth
}

export async function fetchGameServerPower(uuid: string) {
  return (await getJson(`${one(uuid)}/power`)) as GameServerPower
}

export async function powerGameServer(uuid: string, action: 'start' | 'stop' | 'restart') {
  return (await postJson(`${one(uuid)}/power`, { action })) as GameServerPower
}

export async function createGameServer(input: GameServerInput) {
  return (await postJson(base, input)) as GameServer
}

export async function updateGameServer(uuid: string, input: GameServerInput) {
  return (await putJson(one(uuid), input)) as GameServer
}

export async function deleteGameServer(uuid: string) {
  await deleteJson(one(uuid))
}

export async function discoverGameServers(subnet?: string) {
  return (await postJson('/api/game-servers/discover', subnet ? { subnet } : {})) as {
    subnet: string | null
    servers: DiscoveredServer[]
  }
}
