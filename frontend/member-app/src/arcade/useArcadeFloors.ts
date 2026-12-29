import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  arcadeFileUrl,
  fetchArcadeGames,
  fetchRoom,
  fetchRooms,
  LOOKS,
  saveRoom,
  type ArcadeCabinet,
  type ArcadeGames,
  type ArcadeKind,
  type ArcadeRoom,
  type ArcadeRoomCard,
  type ArcadeThing,
} from '../api/arcade'
import type { ArcadePlan } from './arcadeScene'
import { CABINETS_PER_HALL } from './layout'

export type ArcadeSource = 'mine' | ArcadeKind
/** Halls of the "every game" arcade on one floor. */
export const HALLS_PER_FLOOR = 8
const SOURCE = 'od-arcade-source'

export const floorName = (floor: number) => (floor === 0 ? 'Ground floor' : `Floor ${floor}`)

/** Every game of a kind, 24 to a hall and eight halls to a floor. */
export function hallFloors(pages: number, kind: ArcadeKind, words: string): ArcadePlan[] {
  const floors: ArcadePlan[] = []
  for (let page = 1; page <= pages; page++) {
    const floor = Math.floor((page - 1) / HALLS_PER_FLOOR)
    floors[floor] ||= { name: floorName(floor), rooms: [] }
    floors[floor].rooms.push({
      key: `hall|${kind}|${page}|${words}`,
      name: `Hall ${page}`,
      look: LOOKS[(page - 1) % LOOKS.length],
    })
  }
  return floors
}

export function ownFloors(rooms: ArcadeRoomCard[]): ArcadePlan[] {
  const floors = new Map<number, ArcadePlan>()
  for (const room of rooms) {
    const floor = floors.get(room.floor) || { name: floorName(room.floor), rooms: [] }
    floor.rooms.push({
      key: `room|${room.id}`,
      name: room.name,
      look: room.look,
      kind: room.kind,
      paper: room.paper,
      flicker: room.flicker,
      musicUrl: room.music_id ? arcadeFileUrl(room.music_id) : '',
    })
    floors.set(room.floor, floor)
  }
  return [...floors.values()]
}

/** The room with bowling and the rest. It is always there, behind the other rooms of the first floor. */
export const GAME_ROOM = 'games'
export function withGameRoom(floors: ArcadePlan[]): ArcadePlan[] {
  const [first = { name: floorName(0), rooms: [] }, ...others] = floors
  const room = { key: GAME_ROOM, name: 'Game room', look: 'sunset', kind: 'games' } as const
  return [{ ...first, rooms: [...first.rooms, room] }, ...others]
}

function firstSource(): ArcadeSource | null {
  try {
    const kept = localStorage.getItem(SOURCE)
    return kept === 'mine' || kept === 'all' || kept === 'arcade' || kept === 'console'
      ? kept
      : null
  } catch {
    return null
  }
}

/** Which floors and rooms there are, and what stands in them. Rooms are fetched when needed. */
export function useArcadeFloors(
  words: string,
  onChanged: (key: string, cabinets: ArcadeCabinet[]) => void,
  onThings: (key: string, things: ArcadeThing[]) => void = () => {},
) {
  const [chosen, setChosen] = useState<ArcadeSource | null>(firstSource)
  const [rooms, setRooms] = useState<ArcadeRoomCard[] | null>(null)
  const [halls, setHalls] = useState<ArcadeGames | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [retry, setRetry] = useState(0)
  /** What is known of the rooms, by key. */
  const known = useRef(new Map<string, Promise<ArcadeCabinet[]>>())
  const own = useRef(new Map<string, ArcadeRoom>())
  const changed = useRef(onChanged)
  changed.current = onChanged
  const moved = useRef(onThings)
  moved.current = onThings
  const saving = useRef<Promise<unknown>>(Promise.resolve())

  // Somebody's own arcade opens first, once there is one.
  const source: ArcadeSource = chosen || (rooms?.length ? 'mine' : 'all')
  const kind: ArcadeKind = source === 'mine' ? 'all' : source

  useEffect(() => {
    const controller = new AbortController()
    setError(null)
    fetchRooms({ signal: controller.signal }).then(
      (answer) => setRooms(answer.rooms),
      (err) => {
        if (!controller.signal.aborted) setError(err)
      },
    )
    return () => controller.abort()
  }, [retry])

  useEffect(() => {
    const controller = new AbortController()
    fetchArcadeGames(
      { kind, q: words, page: 1, perPage: CABINETS_PER_HALL },
      { signal: controller.signal },
    ).then(
      (answer) => {
        known.current.set(`hall|${kind}|1|${words}`, Promise.resolve(standing(answer)))
        setHalls(answer)
      },
      (err) => {
        if (!controller.signal.aborted) setError(err)
      },
    )
    return () => controller.abort()
  }, [kind, words, retry])

  const pages = halls?.total ? halls.pages : 0
  const floors = useMemo(
    () => withGameRoom(source === 'mine' ? ownFloors(rooms || []) : hallFloors(pages, kind, words)),
    [source, rooms, pages, kind, words],
  )

  const load = useCallback((key: string): Promise<ArcadeCabinet[]> => {
    let wanted = known.current.get(key)
    if (!wanted) {
      const [what, id, page, ...rest] = key.split('|')
      wanted =
        what === GAME_ROOM
          ? Promise.resolve([])
          : what === 'room'
            ? fetchRoom(Number(id)).then(({ room }) => {
                own.current.set(key, room)
                return room.cabinets
              })
            : fetchArcadeGames({
                kind: id as ArcadeKind,
                q: rest.join('|'),
                page: Number(page),
                perPage: CABINETS_PER_HALL,
              }).then(standing)
      wanted.catch(() => known.current.delete(key))
      known.current.set(key, wanted)
    }
    return wanted
  }, [])

  /** Changes the cabinets of one of this member's rooms. */
  const edit = useCallback(
    async (key: string, change: (cabinets: ArcadeCabinet[]) => ArcadeCabinet[]) => {
      await load(key)
      const room = own.current.get(key)
      if (!room) return
      const keep = (next: ArcadeRoom) => {
        own.current.set(key, next)
        known.current.set(key, Promise.resolve(next.cabinets))
        changed.current(key, next.cabinets)
      }
      const cabinets = change(room.cabinets)
      // Shown at once; the answer of the server has the last word.
      keep({ ...room, cabinets })
      try {
        keep((await saveRoom(room, { cabinets })).room)
      } catch (err) {
        keep((await fetchRoom(room.id)).room)
        throw err
      }
    },
    [load],
  )

  const loadThings = useCallback(
    async (key: string): Promise<ArcadeThing[]> => {
      await load(key)
      return own.current.get(key)?.things || []
    },
    [load],
  )
  /** Keeps where everything in a living room lies now. The room shows it already. */
  const keepThings = useCallback((key: string, things: ArcadeThing[]) => {
    const done = saving.current.then(async () => {
      const room = own.current.get(key)
      if (!room) return
      try {
        own.current.set(key, (await saveRoom(room, { things })).room)
      } catch (err) {
        // Changed somewhere else meanwhile: that is what stands there now.
        const { room: now } = await fetchRoom(room.id)
        own.current.set(key, now)
        moved.current(key, now.things)
        throw err
      }
    })
    saving.current = done.catch(() => {})
    return done
  }, [])

  return {
    source,
    setSource(next: ArcadeSource) {
      setChosen(next)
      try {
        localStorage.setItem(SOURCE, next)
      } catch {
        // A private window: the choice lasts as long as the visit.
      }
    },
    floors,
    rooms,
    halls,
    ready: halls !== null && rooms !== null,
    error,
    retry: () => setRetry((count) => count + 1),
    load,
    edit,
    loadThings,
    keepThings,
  }
}

function standing(answer: ArcadeGames): ArcadeCabinet[] {
  return answer.games.map((game, spot) => ({
    spot,
    games: [game],
    number: (answer.page - 1) * CABINETS_PER_HALL + spot + 1,
  }))
}
