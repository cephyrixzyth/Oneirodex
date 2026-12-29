import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  arcadeFileUrl,
  fetchArcadeGames,
  fetchRoom,
  fetchRooms,
  LOOKS,
  saveRoom,
  type ArcadeCabinet,
  type ArcadeKind,
  type ArcadeRoom,
  type ArcadeRoomCard,
  type ArcadeRule,
  type ArcadeThing,
} from '../api/arcade'
import {
  fetchPartyGames,
  fetchPartyRoom,
  fetchPartyRooms,
  type PartyGames,
  type PartyPlace,
} from '../api/arcadeParty'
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

/** The stairs in each lobby lead one floor up and one down. */
export const withStairs = (floors: ArcadePlan[]): ArcadePlan[] =>
  floors.map((floor, index) => ({
    ...floor,
    up: floors[index + 1]?.name || '',
    down: floors[index - 1]?.name || '',
  }))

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
  typed: string,
  onChanged: (key: string, cabinets: ArcadeCabinet[]) => void,
  onThings: (key: string, things: ArcadeThing[]) => void = () => {},
  /** A friend's arcade, while visiting it. */
  visit: { party: number; place: PartyPlace } | null = null,
) {
  const words = visit ? visit.place.words : typed
  const guest = visit?.party || 0
  const [chosen, setChosen] = useState<ArcadeSource | null>(firstSource)
  const [rooms, setRooms] = useState<ArcadeRoomCard[] | null>(null)
  const [halls, setHalls] = useState<PartyGames | null>(null)
  /** Whose halls those are: 0 for this member's own. */
  const [hallsOf, setHallsOf] = useState(0)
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

  const inside = useRef(guest)
  if (inside.current !== guest) {
    // The same names stand for other rooms here.
    inside.current = guest
    known.current.clear()
    own.current.clear()
  }

  // Somebody's own arcade opens first, once there is one.
  const source: ArcadeSource = visit
    ? visit.place.source
    : chosen || (rooms?.length ? 'mine' : 'all')
  const kind: ArcadeKind = source === 'mine' ? 'all' : source

  useEffect(() => {
    const controller = new AbortController()
    setError(null)
    setRooms(null)
    ;(guest ? fetchPartyRooms(guest) : fetchRooms({ signal: controller.signal })).then(
      (answer) => !controller.signal.aborted && setRooms(answer.rooms),
      (err) => {
        if (!controller.signal.aborted) setError(err)
      },
    )
    return () => controller.abort()
  }, [retry, guest])

  useEffect(() => {
    const controller = new AbortController()
    gamesOf(guest, { kind, q: words, page: 1, perPage: CABINETS_PER_HALL }, controller.signal).then(
      (answer) => {
        known.current.set(`hall|${kind}|1|${words}`, Promise.resolve(standing(answer)))
        setHalls(answer)
        setHallsOf(guest)
      },
      (err) => {
        if (!controller.signal.aborted) setError(err)
      },
    )
    return () => controller.abort()
  }, [kind, words, retry, guest])

  const pages = halls?.total ? halls.pages : 0
  const floors = useMemo(
    () =>
      withStairs(
        withGameRoom(source === 'mine' ? ownFloors(rooms || []) : hallFloors(pages, kind, words)),
      ).map((floor) => (guest ? { ...floor, visit: guest } : floor)),
    [source, rooms, pages, kind, words, guest],
  )

  const load = useCallback((key: string): Promise<ArcadeCabinet[]> => {
    let wanted = known.current.get(key)
    if (!wanted) {
      const [what, id, page, ...rest] = key.split('|')
      wanted =
        what === GAME_ROOM
          ? Promise.resolve([])
          : what === 'room'
            ? (inside.current
                ? fetchPartyRoom(inside.current, Number(id))
                : fetchRoom(Number(id))
              ).then(({ room }) => {
                own.current.set(key, room)
                return room.cabinets
              })
            : gamesOf(inside.current, {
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
  const loadRules = useCallback(
    async (key: string): Promise<ArcadeRule[]> => {
      await load(key)
      return own.current.get(key)?.rules || []
    },
    [load],
  )
  /** Keeps where everything in a living room lies now. The room shows it already. */
  const keepThings = useCallback((key: string, things: ArcadeThing[]) => {
    const done = saving.current.then(async () => {
      const room = own.current.get(key)
      if (!room) return
      if (inside.current) {
        // A friend's room: it stays there, and only they keep it.
        own.current.set(key, { ...room, things })
        return
      }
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

  /** The host changed a room: it is fetched again and shown. */
  const reload = useCallback(
    async (key: string) => {
      if (!known.current.delete(key)) return
      const cabinets = await load(key)
      changed.current(key, cabinets)
      const room = own.current.get(key)
      if (room) moved.current(key, room.things)
    },
    [load],
  )

  return {
    reload,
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
    ready: halls !== null && hallsOf === guest && rooms !== null,
    error,
    retry: () => setRetry((count) => count + 1),
    load,
    edit,
    loadThings,
    loadRules,
    keepThings,
  }
}

type HallQuery = Parameters<typeof fetchArcadeGames>[0]
const gamesOf = (guest: number, query: HallQuery, signal?: AbortSignal): Promise<PartyGames> =>
  guest ? fetchPartyGames(guest, query, { signal }) : fetchArcadeGames(query, { signal })

/** A game somebody may not see leaves a cabinet that is switched off. */
function standing(answer: PartyGames): ArcadeCabinet[] {
  return answer.games.map((game, spot) => ({
    spot,
    games: game ? [game] : [],
    number: (answer.page - 1) * CABINETS_PER_HALL + spot + 1,
  }))
}
