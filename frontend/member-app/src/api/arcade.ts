import { deleteJson, getJson, postJson, putJson, send } from './client'

export interface ArcadeGame {
  uuid: string
  name: string
  platform: string
  cover_url: string | null
  /** The engine chosen for it; empty follows from the system. */
  core?: string
}

export interface ArcadeGames {
  games: ArcadeGame[]
  total: number
  page: number
  pages: number
  /** False when the bundled browser player is missing or switched off. */
  player_ready: boolean
}

export type ArcadeKind = 'all' | 'arcade' | 'console'

export const SHAPES = ['upright', 'vertical', 'cocktail', 'dome', 'wide'] as const
export const STYLES = [
  'plain',
  'stripes',
  'burst',
  'grid',
  'waves',
  'stars',
  'checks',
  'bolts',
] as const
export const FINISHES = ['painted', 'wood', 'metal', 'worn'] as const
export const GLASSES = ['clear', 'scratched', 'none'] as const
export const MARQUEES = ['tube', 'bulbs', 'neon', 'tired', 'off'] as const
export const PICTURES = ['clean', 'tube', 'mask', 'lcd', 'worn', 'projector'] as const
export const PANELS = ['six', 'four', 'two', 'one', 'twin'] as const
export const LOOKS = ['neon', 'midnight', 'ocean', 'sunset', 'classic', 'space', 'home'] as const

export type Shape = (typeof SHAPES)[number]
export type Style = (typeof STYLES)[number]
export type Finish = (typeof FINISHES)[number]
export type Glass = (typeof GLASSES)[number]
export type Marquee = (typeof MARQUEES)[number]
export type Picture = (typeof PICTURES)[number]
export type Panel = (typeof PANELS)[number]
export type Look = (typeof LOOKS)[number]

/** A cabinet as it is kept. What is missing follows from the game. */
export interface ArcadeCabinet {
  spot: number
  games: ArcadeGame[]
  number?: number
  shape?: Shape
  style?: Style
  finish?: Finish
  glass?: Glass
  marquee?: Marquee
  picture?: Picture
  panel?: Panel
  color?: string
  color2?: string
  /** What each of the six buttons sends to the engine; -1 is a dead one. */
  buttons?: number[]
  /** The stick only goes up, down, left and right. */
  four_way?: boolean
  side?: number
  marquee_art?: number
  bezel?: number
  clip?: number
  sound?: number
  /** An own 3D model in place of the body, and pictures and colors for its parts. */
  model?: number
  parts?: { name: string; file?: number; color?: string }[]
}

export const THING_KINDS = [
  'tube_tv',
  'flat_tv',
  'cinema',
  'console',
  'handheld',
  'media',
  'shelf',
  'table',
  'stand',
  'couch',
  'bed',
  'lamp',
  'plant',
  'poster',
  'book',
  'bin',
  'ball',
  'crate',
  'vcr',
  'tape',
  'boombox',
  'cassette',
  'jukebox',
  'counter',
  'stool',
  'rope',
  'neon',
  'window',
  'guitar',
  'drums',
  'model',
] as const
export type ThingKind = (typeof THING_KINDS)[number]

/** Something in a den. `at` is the middle of its underside, in metres from the middle of the room. */
export interface ArcadeThing {
  id: string
  kind: ThingKind
  at: [number, number, number]
  turn: [number, number, number, number]
  /** Stays where it is, whatever hits it. */
  frozen?: boolean
  /** A console that is switched on, or a lamp. */
  on?: boolean
  /** The lid. */
  open?: boolean
  /** The system of a console, or the one a shelf holds games of. */
  platform?: string
  /** The TV a console is plugged into. */
  tv?: string
  game?: ArcadeGame
  /** One of the member's files: a label or a poster, the clip of a tape, the sound of a cassette, a model. */
  file?: number
  /** Subtitles for a tape. */
  words?: number
  /** The game whose soundtrack is on a cassette. */
  album?: string
  /** What the file or the soundtrack is called; only told, never kept. */
  title?: string
  /** What a neon sign says. */
  text?: string
  /** What a TV receives without a console. */
  channel?: number
  /** The beat of a drum machine: 16 steps for each of 4 sounds, as bits. */
  notes?: [number, number, number, number]
  tempo?: number
  guide?: number
  page?: number
  color?: string
  volume?: number
  size?: number
}
export const DEN_STYLES = ['living', 'cinema', 'bar', 'vip'] as const
export type DenStyle = (typeof DEN_STYLES)[number]

export const RULE_WHEN = ['enter', 'coin', 'play', 'leave', 'visitor', 'time'] as const
export const RULE_DO = ['lights', 'dark', 'flash', 'sound', 'music', 'say'] as const
/** "When a coin drops, turn the lights red." */
export interface ArcadeRule {
  when: (typeof RULE_WHEN)[number]
  do: (typeof RULE_DO)[number]
  /** Only this cabinet; missing means any. */
  spot?: number
  /** A time of day, such as 18:30. */
  at?: string
  color?: string
  /** 0 stays until somebody leaves the room. */
  seconds?: number
  file?: number
  text?: string
}

export type Paper = Partial<Record<'wall' | 'floor' | 'ceiling', number>>

export interface ArcadeSystem {
  platform: string
  name: string
  games: number
  handheld: boolean
}
export interface ArcadeLayout {
  id: number
  name: string
  kind: 'hall' | 'den' | 'cabinet'
  picture: string
  created_at: string
  /** Every member may copy it. */
  shared: boolean
  /** Who made it, for somebody else's. */
  owner?: string
  cabinet?: Omit<ArcadeCabinet, 'spot'>
}
/** What a cabinet pack turned into. */
export interface ArcadePack {
  name: string
  cabinet: Omit<ArcadeCabinet, 'spot'>
  /** What could not be taken over. */
  notes: string[]
}
export interface ArcadeChannel {
  name: string
  clips: { url: string; title: string }[]
}

export interface ArcadeRoomCard {
  id: number
  name: string
  kind: 'hall' | 'den'
  paper: Paper
  floor: number
  position: number
  look: Look
  flicker: boolean
  fill: '' | ArcadeKind
  music_id: number | null
  revision: number
  cabinets: number
  things: number
}
export type ArcadeRoom = Omit<ArcadeRoomCard, 'cabinets' | 'things'> & {
  cabinets: ArcadeCabinet[]
  things: ArcadeThing[]
  rules: ArcadeRule[]
}

export interface ArcadeFile {
  id: number
  kind: 'picture' | 'clip' | 'sound' | 'words' | 'model'
  title: string
  size_bytes: number
  url: string
}

export interface ArcadeAttract {
  clip: string | null
  pictures: string[]
}
export interface ArcadeCheck {
  state: 'good' | 'warn' | 'bad'
  title: string
  help: string
}

type Abort = { signal?: AbortSignal }

export interface GamesQuery {
  kind: ArcadeKind
  q: string
  page: number
  perPage: number
  platform?: string
}
export function gamesQuery(query: GamesQuery) {
  const params = new URLSearchParams({
    kind: query.kind,
    page: String(query.page),
    per_page: String(query.perPage),
  })
  if (query.q) params.set('q', query.q)
  if (query.platform) params.set('platform', query.platform)
  return params
}
export const fetchArcadeGames = (query: GamesQuery, { signal }: Abort = {}): Promise<ArcadeGames> =>
  getJson(`/api/arcade/games?${gamesQuery(query)}`, { signal })

export interface ArcadeScores {
  games: { id: string; best: number; plays: number; top: { name: string; score: number }[] }[]
  badges: { id: string; earned_at: string }[]
}
export const fetchScores = ({ signal }: Abort = {}): Promise<ArcadeScores> =>
  getJson('/api/arcade/scores', { signal })
export const addScore = (
  game: string,
  score: number,
  badges: string[],
): Promise<ArcadeScores & { fresh: string[]; record: boolean }> =>
  postJson('/api/arcade/scores', { game, score, badges })

export const arcadeFileUrl = (id: number) => `/api/arcade/files/${id}/content`

export const fetchAttract = (uuid: string): Promise<ArcadeAttract> =>
  getJson(`/api/arcade/games/${encodeURIComponent(uuid)}/attract`)
export const checkCabinet = (uuid: string): Promise<{ checks: ArcadeCheck[] }> =>
  getJson(`/api/arcade/games/${encodeURIComponent(uuid)}/check`)

export const fetchRooms = ({ signal }: Abort = {}): Promise<{
  rooms: ArcadeRoomCard[]
  most: number
}> => getJson('/api/arcade/rooms', { signal })
export const fetchRoom = (id: number, { signal }: Abort = {}): Promise<{ room: ArcadeRoom }> =>
  getJson(`/api/arcade/rooms/${id}`, { signal })
export const addRoom = (
  body: Partial<Pick<ArcadeRoom, 'name' | 'floor' | 'look' | 'fill' | 'kind'>> & {
    style?: DenStyle
  },
): Promise<{ room: ArcadeRoom }> => postJson('/api/arcade/rooms', body)

/** What is kept of a cabinet: its games by id only. */
export function cabinetBody(cabinet: ArcadeCabinet) {
  return {
    ...cabinet,
    games: cabinet.games.map(({ uuid, core }) => (core ? { uuid, core } : { uuid })),
  }
}
export const thingBody = ({ title: _title, ...thing }: ArcadeThing) =>
  thing.game ? { ...thing, game: { uuid: thing.game.uuid } } : thing

export function saveRoom(
  room: ArcadeRoom,
  change: Partial<Omit<ArcadeRoom, 'id' | 'revision' | 'position'>>,
): Promise<{ room: ArcadeRoom }> {
  // A cabinet whose games are all hidden from this member has nothing to keep it by.
  const cabinets = change.cabinets?.filter((cabinet) => cabinet.games.length).map(cabinetBody)
  return putJson(`/api/arcade/rooms/${room.id}`, {
    ...change,
    ...(cabinets ? { cabinets } : {}),
    ...(change.things ? { things: change.things.map(thingBody) } : {}),
    revision: room.revision,
  })
}
export const removeRoom = (id: number) => deleteJson(`/api/arcade/rooms/${id}`)
export const moveRoom = (id: number, step: -1 | 1): Promise<{ rooms: ArcadeRoomCard[] }> =>
  postJson(`/api/arcade/rooms/${id}/move`, { step })

export const fetchSystems = (): Promise<{ systems: ArcadeSystem[] }> =>
  getJson('/api/arcade/systems')
export const fetchLayouts = (): Promise<{ layouts: ArcadeLayout[] }> =>
  getJson('/api/arcade/layouts')
export const keepLayout = (
  roomId: number,
  name: string,
  picture: string,
): Promise<{ layout: ArcadeLayout }> =>
  postJson('/api/arcade/layouts', { room_id: roomId, name, picture })
/** Builds a kept room again: as a new room, or in place of what `room` holds now. */
export const buildLayout = (id: number, room?: ArcadeRoom): Promise<{ room: ArcadeRoom }> =>
  postJson(`/api/arcade/layouts/${id}`, room ? { room_id: room.id, revision: room.revision } : {})
/** Keeps one cabinet of a room, to put it into another one or to share it. */
export const keepCabinet = (
  roomId: number,
  spot: number,
  name: string,
): Promise<{ layout: ArcadeLayout }> =>
  postJson('/api/arcade/layouts', { room_id: roomId, spot, name: name.slice(0, 40) })
export const shareLayout = (id: number, shared: boolean): Promise<{ layout: ArcadeLayout }> =>
  putJson(`/api/arcade/layouts/${id}`, { shared })
export const fetchShared = ({ signal }: Abort = {}): Promise<{ layouts: ArcadeLayout[] }> =>
  getJson('/api/arcade/shared', { signal })
/** Somebody else's room or cabinet as an own kept one. */
export const copyShared = (id: number): Promise<{ layout: ArcadeLayout }> =>
  postJson(`/api/arcade/shared/${id}`, {})
export const fetchChannels = (): Promise<{ channels: ArcadeChannel[] }> =>
  getJson('/api/arcade/channels')
export const dropLayout = (id: number) => deleteJson(`/api/arcade/layouts/${id}`)

export const fetchFiles = ({ signal }: Abort = {}): Promise<{ files: ArcadeFile[] }> =>
  getJson('/api/arcade/files', { signal })
const BINARY = { 'Content-Type': 'application/octet-stream' }
/** A large file goes up in pieces: a proxy in front of the server may refuse it whole. */
const PIECE = 8 * 1024 * 1024
async function inPieces(file: File, done: 'file' | 'pack', onPart?: (part: number) => void) {
  const upload = [...crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
  for (let at = 0; ; at += PIECE) {
    const last = at + PIECE >= file.size
    const query = new URLSearchParams({ upload, at: String(at), name: file.name })
    if (last) query.set('done', done)
    const answer = await send(`/api/arcade/files/parts?${query}`, {
      method: 'POST',
      body: file.slice(at, at + PIECE),
      headers: BINARY,
    })
    onPart?.(Math.min(1, (at + PIECE) / Math.max(1, file.size)))
    if (last) return answer
  }
}
export const addFile = (
  file: File,
  onPart?: (part: number) => void,
): Promise<{ file: ArcadeFile }> =>
  (file.size > PIECE
    ? inPieces(file, 'file', onPart)
    : send(`/api/arcade/files?name=${encodeURIComponent(file.name)}`, {
        method: 'POST',
        body: file,
        headers: BINARY,
      })) as Promise<{ file: ArcadeFile }>
/** A ZIP with a description, models and pictures of one cabinet. */
export const addPack = (
  file: File,
  onPart?: (part: number) => void,
): Promise<{ pack: ArcadePack }> => inPieces(file, 'pack', onPart) as Promise<{ pack: ArcadePack }>
export const removeFile = (id: number) => deleteJson(`/api/arcade/files/${id}`)
