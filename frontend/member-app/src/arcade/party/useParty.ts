import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { ArcadeThing } from '../../api/arcade'
import {
  fetchParties,
  HATS,
  TINTS,
  type PartyList,
  type PartyLook,
  type PartyPlace,
} from '../../api/arcadeParty'
import type { Arcade, ArcadePlan, ArcadeView } from '../arcadeScene'
import type { ArcadeSettings } from '../settings'
import type { Pose } from './messages'
import { ALONE, createParty, type Party, type PartyState } from './party'

const KEY = 'od-arcade-figure'
export type Figure = Pick<PartyLook, 'color' | 'hat'>

export function loadFigure(): Figure {
  try {
    const { color, hat } = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<Figure>
    return {
      color: TINTS.includes(color!) ? color! : 'sky',
      hat: HATS.includes(hat!) ? hat! : 'none',
    }
  } catch {
    return { color: 'sky', hat: 'none' }
  }
}

/** Friends in the arcade, for the page: the party, the parties to choose from, and finding each other. */
export function useParty(arcade: RefObject<Arcade | null>) {
  const [state, setState] = useState<PartyState>(ALONE)
  const [list, setList] = useState<PartyList | null>(null)
  const [figure, setFigure] = useState(loadFigure)
  const party = useRef<Party | null>(null)
  const heard = useRef({
    things: (_key: string, _things: ArcadeThing[]) => {},
    room: (_key: string) => {},
  })
  /** Somewhere to go, as soon as that floor is there. */
  const going = useRef<{ pose: Pose; watch?: number } | null>(null)
  const [asked, setAsked] = useState(0)

  const goTo = useCallback((pose: Pose, watch?: number) => {
    going.current = { pose, watch }
    setAsked((count) => count + 1)
  }, [])
  if (!party.current)
    party.current = createParty({
      onState: setState,
      onThings: (key, things) => heard.current.things(key, things),
      onRoom: (key) => heard.current.room(key),
      onCome: goTo,
    })
  useEffect(() => {
    const mine = party.current
    return () => mine?.dispose()
  }, [])

  const alone = state.status === 'off'
  const refresh = useCallback(() => {
    fetchParties().then(setList, () => {})
  }, [])
  useEffect(() => {
    refresh()
    if (!alone) return undefined
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh()
    }, 20_000)
    return () => window.clearInterval(timer)
  }, [alone, refresh])
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(figure))
    } catch {
      // Private browsing: it lasts for this visit.
    }
  }, [figure])

  const visit = useMemo(
    () => (state.party && !state.host ? { party: state.party.id, place: state.party.place } : null),
    [state.party, state.host],
  )
  return {
    party: party.current,
    state,
    list,
    figure,
    setFigure,
    refresh,
    heard,
    /** The arcade of somebody else, while visiting it. */
    visit,
    goTo,
    asked,
    going,
    arcade,
  }
}
export type PartyHook = ReturnType<typeof useParty>

/** Keeps the party and the page in step: where, how loud, and who goes along. */
export function usePartyWithPage(
  hook: PartyHook,
  page: {
    ready: boolean
    view: ArcadeView
    settings: ArcadeSettings
    place: PartyPlace
    floors: ArcadePlan[]
    floor: number
    setFloor: (floor: number) => void
  },
) {
  const { party, figure, visit, asked, going, arcade } = hook
  const { ready, view, settings, place, floors, floor, setFloor } = page
  const { voices, volume, freeSeat } = settings
  useEffect(() => party.setLook({ ...figure, headset: view.inVr }), [party, figure, view.inVr])
  useEffect(() => party.levels({ voices, volume, freeSeat }), [party, voices, volume, freeSeat])
  const { source, words } = place
  useEffect(() => {
    if (!visit) party.setPlace({ source, words })
  }, [party, visit, source, words, hook.state.host])

  // Another floor is built first; then there is somewhere to stand.
  useEffect(() => {
    const goal = going.current
    if (!goal || !ready) return
    const there = floors.findIndex(
      ({ name, rooms }) =>
        goal.pose.key === `lobby ${name}` || rooms.some(({ key }) => key === goal.pose.key),
    )
    if (there < 0) return
    if (there !== floor) {
      setFloor(there)
      return
    }
    going.current = null
    if (goal.watch !== undefined) arcade.current?.watch(goal.watch)
    else arcade.current?.stand(goal.pose)
  }, [asked, ready, floors, floor, setFloor, going, arcade])
}
