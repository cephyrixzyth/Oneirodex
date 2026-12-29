import type { ArcadeGame, ArcadeThing } from '../../api/arcade'
import {
  beatParty,
  controlParty,
  joinParty,
  leaveParty,
  startParty,
  type PartyBeat,
  type PartyControl,
  type PartyLook,
  type PartyPlace,
  type PartySeat,
  type PartyTicket,
} from '../../api/arcadeParty'
import type { CabinetPlayer } from '../cabinetPlayer'
import { isHouse } from '../houseGames'
import { createMesh, type LineState, type Mesh } from '../../voice/mesh'
import {
  packPose,
  readAlong,
  readPlaying,
  readPose,
  readThings,
  type Along,
  type Playing,
  type Pose,
} from './messages'
import { createPicture, openRemote, type FriendPicture } from './remotePlayer'
import { createShare } from './share'
import { createVoices, type Placed } from './voices'

export interface Person {
  seat: number
  user: number
  name: string
  me: boolean
  host: boolean
  color: PartyLook['color']
  hat: PartyLook['hat']
  headset: boolean
  line: LineState
  talks: boolean
  /** Silenced by the host for everybody, or here by this member. */
  silenced: boolean
  muted: boolean
  playing: Playing | null
  /** Wants to join my game, or already plays in it. */
  asks: Along | null
  along: Along | null
}
export interface PartyState {
  status: 'off' | 'joining' | 'in'
  id: number
  host: boolean
  party: PartyBeat['party'] | null
  people: Person[]
  mic: 'off' | 'on' | 'refused'
  voice: boolean
  /** Whose game I play in, or asked to. */
  with: { seat: number; as: Along; agreed: boolean } | null
  problem: string
}
export const ALONE: PartyState = {
  status: 'off',
  id: 0,
  host: false,
  party: null,
  people: [],
  mic: 'off',
  voice: false,
  with: null,
  problem: '',
}

/** A friend, as the room draws them. */
export interface Friend {
  seat: number
  name: string
  color: PartyLook['color']
  hat: PartyLook['hat']
  headset: boolean
  pose: Pose | null
  /** 0 to 1: how loud they talk. */
  loud: number
  playing: Playing | null
  picture: FriendPicture
}

interface Guest {
  seat: PartySeat
  pose: Pose | null
  playing: Playing | null
  picture: FriendPicture
  asks: Along | null
  along: Along | null
  held: Set<number>
  muted: boolean
  told: string
}

interface Hooks {
  onState: (state: PartyState) => void
  onThings: (key: string, things: ArcadeThing[]) => void
  onRoom: (key: string) => void
  /** The host calls everybody. */
  onCome: (pose: Pose) => void
}

const SLOW = 4_000
const FAST = 900
const POSE_MS = 66

/** Friends in one arcade: who is there, and everything that goes between their browsers. */
export function createParty(hooks: Hooks) {
  let state = ALONE
  let ticket: PartyTicket | null = null
  let mesh: Mesh | null = null
  let turn = 0
  let look: PartyLook = { color: 'sky', hat: 'none', headset: false }
  let place: PartyPlace | undefined
  let timer = 0
  let beating = false
  let misses = 0
  let notes: { to: number; body: Record<string, unknown> }[] = []
  let seats: PartySeat[] = []
  let mic: MediaStreamTrack | null = null
  let micState: PartyState['mic'] = 'off'
  let along: PartyState['with'] = null
  /** The machine that runs here, and the library game the server knows of. */
  let mine: { on: Playing; player: CabinetPlayer } | null = null
  let cleared: string | null = null
  let sentPose = 0
  let lastPose = ''
  let kept = 0
  const guests = new Map<number, Guest>()
  const share = createShare()
  const voices = createVoices({ voices: 1, volume: 0.6 })
  let freeSeat = true

  const playingId = () => (mine?.on.game && !isHouse(mine.on.game.uuid) ? mine.on.game.uuid : null)
  const canHear = (guest: Guest) => guest.seat.voice && !guest.muted

  function tell(problem = state.problem) {
    if (!ticket) return
    const { seat: me } = ticket
    const own = seats.find(({ id }) => id === me)
    state = {
      status: seats.length ? 'in' : 'joining',
      id: ticket.party,
      host: Boolean(own?.host),
      party: state.party,
      people: seats.map((seat) => {
        const guest = guests.get(seat.id)
        return {
          seat: seat.id,
          user: seat.user,
          name: seat.name,
          me: seat.id === me,
          host: seat.host,
          color: seat.color,
          hat: seat.hat,
          headset: seat.headset,
          line: guest ? mesh!.state(seat.id) : 'on',
          talks: seat.voice,
          silenced: seat.silenced,
          muted: Boolean(guest?.muted),
          playing: guest ? guest.playing : mine?.on || null,
          asks: guest?.asks ?? null,
          along: guest?.along ?? null,
        }
      }),
      mic: micState,
      voice: Boolean(own ? own.voice : ticket.voice),
      with: along,
      problem,
    }
    hooks.onState(state)
  }

  // -- the server ----------------------------------------------------------------
  function soon(wait: number) {
    window.clearTimeout(timer)
    timer = window.setTimeout(beat, wait)
  }
  async function beat() {
    const now = ticket
    if (!now) return
    if (beating) {
      soon(120)
      return
    }
    beating = true
    const sending = notes
    notes = []
    const playing = playingId()
    try {
      const answer = await beatParty(now.party, {
        seat: now.seat,
        look,
        playing,
        place,
        notes: sending.splice(0, 20),
      })
      notes.unshift(...sending)
      if (ticket !== now) return
      misses = 0
      cleared = playing
      take(answer)
    } catch (error) {
      notes.unshift(...sending)
      if (ticket !== now) return
      const { status, message } = error as Error & { status?: number }
      if (status === 404 || status === 403) {
        end(message)
        return
      }
      misses++
      if (misses === 3) tell('The server does not answer. Trying again…')
    } finally {
      beating = false
    }
    soon(misses ? 2_000 : notes.length ? 50 : mesh?.settled() ? SLOW : FAST)
  }
  function take(answer: PartyBeat) {
    if (!ticket) return
    const { seat: me } = ticket
    seats = answer.seats
    const others = seats.filter(({ id }) => id !== me)
    for (const id of [...guests.keys()]) if (!others.some((seat) => seat.id === id)) forget(id)
    for (const seat of others) {
      const guest = guests.get(seat.id)
      if (guest) guest.seat = seat
      else
        guests.set(seat.id, {
          seat,
          pose: null,
          playing: null,
          picture: createPicture(),
          asks: null,
          along: null,
          held: new Set(),
          muted: false,
          told: '',
        })
    }
    mesh?.sync(others.map(({ id }) => id))
    if (turn && answer.party.turn !== turn) mesh?.again()
    turn = answer.party.turn
    answer.notes.forEach(({ from, body }) => mesh?.note(from, body))
    state = { ...state, party: answer.party }
    hand()
    tell('')
  }
  function forget(id: number) {
    const guest = guests.get(id)
    if (!guest) return
    dropAlong(guest)
    guest.picture.set(null)
    guests.delete(id)
    voices.set(`${id} voice`, null)
    voices.set(`${id} sound`, null)
    if (along?.seat === id) along = null
  }

  // -- voices, and the picture of my game --------------------------------------------
  /** Gives everybody what they may have: my voice, and my game if it is one for them. */
  function hand() {
    if (!mesh || !ticket) return
    const own = seats.find(({ id }) => id === ticket!.seat)
    const speaks = own?.voice ? mic : null
    for (const [id, guest] of guests) {
      mesh.give(id, 'voice', speaks)
      // The server has to have said who may see this very game.
      const sees = Boolean(mine) && cleared === playingId() && guest.seat.may_watch
      mesh.give(id, 'picture', sees ? share.picture : null)
      mesh.give(id, 'sound', sees ? share.sound : null)
      const on = mine ? { ...mine.on, game: sees ? mine.on.game : null } : null
      const told = JSON.stringify(on)
      if (told !== guest.told && mesh.send(id, { t: 'play', on })) guest.told = told
      if (!sees) dropAlong(guest)
    }
  }
  function dropAlong(guest: Guest) {
    if (guest.along !== null && mine)
      for (const button of guest.held) mine.player.press(guest.along, button, 0)
    guest.held.clear()
    guest.along = guest.asks = null
  }

  function heard(from: number, message: Record<string, unknown>) {
    const guest = guests.get(from)
    if (!guest) return
    if (message.t === 'at') {
      guest.pose = readPose(message) || guest.pose
      return
    }
    if (message.t === 'press') {
      const { b, v } = message
      if (guest.along === null || !mine || typeof b !== 'number' || typeof v !== 'number') return
      if (!Number.isInteger(b) || b < 0 || b > 23) return
      if (v) guest.held.add(b)
      else guest.held.delete(b)
      mine.player.press(guest.along, b, v)
      return
    }
    if (message.t === 'play') {
      guest.playing = readPlaying(message.on)
      if (!guest.playing) guest.picture.clear()
      if (along?.seat === from && !guest.playing) along = null
    } else if (message.t === 'ask') {
      const as = readAlong(message.as)
      if (as === null) dropAlong(guest)
      else if (!mine || guest.told === '' || !JSON.parse(guest.told)?.game)
        mesh?.send(from, { t: 'answer', as: null })
      else {
        guest.asks = as
        // A place somebody has is asked for, also when an empty one is free to take.
        const taken = [...guests.values()].some((other) => other.along === as)
        if (as === 1 && freeSeat && !taken) {
          agree(from, true)
          return
        }
      }
    } else if (message.t === 'answer') {
      if (along?.seat !== from) return
      const as = readAlong(message.as)
      along = as === null ? null : { seat: from, as, agreed: true }
      if (as === null) {
        tell(`${guest.seat.name} plays on alone for now.`)
        return
      }
    } else if (message.t === 'things' && typeof message.key === 'string') {
      const things = readThings(message.things)
      if (things && (guest.seat.host || state.party?.guests_move))
        hooks.onThings(message.key, things)
      return
    } else if (message.t === 'room' && typeof message.key === 'string') {
      if (guest.seat.host) hooks.onRoom(message.key)
      return
    } else if (message.t === 'come') {
      const pose = readPose(message)
      if (pose && guest.seat.host) hooks.onCome(pose)
      return
    } else return
    tell()
  }

  function agree(seat: number, yes: boolean) {
    const guest = guests.get(seat)
    if (!guest || guest.asks === null || !mine) return
    const as = yes ? guest.asks : null
    dropAlong(guest)
    if (as !== null)
      // One person to a place.
      for (const [id, other] of guests)
        if (other.along === as) {
          dropAlong(other)
          mesh?.send(id, { t: 'answer', as: null })
        }
    guest.along = as
    mesh?.send(seat, { t: 'answer', as })
    tell()
  }

  function begin(next: PartyTicket) {
    ticket = next
    turn = 0
    seats = []
    mesh = createMesh({
      me: next.seat,
      ice: next.ice,
      note(to, body) {
        notes.push({ to, body })
        soon(50)
      },
      onMessage: heard,
      onTracks(from, tracks) {
        voices.set(`${from} voice`, tracks.voice)
        voices.set(`${from} sound`, tracks.sound)
        guests.get(from)?.picture.set(tracks.picture)
      },
      onState() {
        // A fresh line knows nothing yet.
        for (const [id, guest] of guests) if (mesh?.state(id) !== 'on') guest.told = ''
        hand()
        tell()
      },
    })
    window.addEventListener('pagehide', closing)
    tell('')
    soon(0)
  }
  function end(problem = '') {
    window.clearTimeout(timer)
    window.removeEventListener('pagehide', closing)
    for (const id of [...guests.keys()]) forget(id)
    mesh?.close()
    mesh = null
    ticket = null
    seats = []
    notes = []
    along = null
    mic?.stop()
    mic = null
    micState = 'off'
    share.tick(null, 0)
    state = { ...ALONE, problem }
    hooks.onState(state)
  }
  async function enter(work: Promise<PartyTicket>) {
    state = { ...ALONE, status: 'joining' }
    hooks.onState(state)
    try {
      begin(await work)
    } catch (error) {
      end((error as Error).message)
    }
  }
  const broadcast = (message: Record<string, unknown>) => {
    for (const id of guests.keys()) mesh?.send(id, message)
  }
  const closing = () => {
    if (ticket) void leaveParty(ticket.party, ticket.seat).catch(() => {})
  }

  return {
    get on() {
      return ticket !== null
    },
    start(open: boolean, invite: number[], where: PartyPlace) {
      voices.wake()
      place = where
      return enter(startParty({ open_to_friends: open, invite, place: where, look }))
    },
    join(id: number) {
      voices.wake()
      place = undefined
      return enter(joinParty(id, look))
    },
    async leave() {
      const old = ticket
      end()
      if (old) await leaveParty(old.party, old.seat).catch(() => {})
    },
    setLook(next: PartyLook) {
      if (JSON.stringify(next) === JSON.stringify(look)) return
      look = next
      if (ticket) soon(200)
    },
    /** The host took everybody to another arcade. */
    setPlace(next: PartyPlace) {
      if (!state.host || JSON.stringify(next) === JSON.stringify(place)) return
      place = next
      soon(0)
    },
    async talk(on: boolean) {
      voices.wake()
      if (!on) {
        mic?.stop()
        mic = null
        micState = 'off'
      } else if (!mic) {
        try {
          if (!navigator.mediaDevices) throw new Error('no microphone')
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          })
          mic = stream.getAudioTracks()[0]
          micState = 'on'
          if (!ticket) {
            mic.stop()
            mic = null
            micState = 'off'
          }
        } catch {
          micState = 'refused'
        }
      }
      hand()
      tell()
    },
    mute(seat: number, muted: boolean) {
      // Every device of that person.
      const user = guests.get(seat)?.seat.user
      for (const guest of guests.values()) if (guest.seat.user === user) guest.muted = muted
      tell()
    },
    async control(change: PartyControl) {
      if (!ticket) return
      try {
        await controlParty(ticket.party, change)
        if (change.end) end()
        else soon(0)
      } catch (error) {
        tell((error as Error).message)
      }
    },
    ask(seat: number, as: Along) {
      if (!guests.get(seat)?.playing) return
      along = { seat, as, agreed: false }
      mesh?.send(seat, { t: 'ask', as })
      tell('')
    },
    stopAlong() {
      if (!along) return
      mesh?.send(along.seat, { t: 'ask', as: null })
      along = null
      tell('')
    },
    answer: agree,
    /** Who waits for an answer, for a sign above the machine. */
    waiting(): { seat: number; name: string } | null {
      for (const [seat, guest] of guests)
        if (guest.asks !== null) return { seat, name: guest.seat.name }
      return null
    },
    /** Takes the buttons back from somebody. */
    takeBack(seat: number) {
      const guest = guests.get(seat)
      if (!guest) return
      dropAlong(guest)
      mesh?.send(seat, { t: 'answer', as: null })
      tell()
    },
    come(pose: Pose) {
      if (state.host) broadcast({ ...packPose(pose), t: 'come' })
    },
    things(key: string, things: ArcadeThing[]) {
      if (state.host || state.party?.guests_move) broadcast({ t: 'things', key, things })
    },
    room(key: string) {
      if (state.host) broadcast({ t: 'room', key })
    },
    // -- what the room asks for, every frame ---------------------------------------
    wake: voices.wake,
    levels(next: { voices: number; volume: number; freeSeat: boolean }) {
      freeSeat = next.freeSeat
      voices.apply(next)
    },
    /** How many came in before this member, `but` for one: so that no two stand in one spot. */
    order: (but?: number) =>
      seats.filter(({ id }) => ticket && id < ticket.seat && id !== but).length,
    friends(): Friend[] {
      return [...guests].map(([id, guest]) => ({
        seat: id,
        name: guest.seat.name,
        color: guest.seat.color,
        hat: guest.seat.hat,
        headset: guest.seat.headset,
        pose: guest.pose,
        loud: canHear(guest) ? voices.level(`${id} voice`) : 0,
        playing: guest.playing,
        picture: guest.picture,
      }))
    },
    /** Where this member is, the ears, and the machine that runs here. */
    tick(
      now: number,
      pose: Pose,
      ears: Placed,
      ahead: Placed,
      machine: { on: Playing; player: CabinetPlayer } | null,
    ) {
      if (!ticket) return
      if (machine?.player !== mine?.player) {
        for (const guest of guests.values()) dropAlong(guest)
        mine = machine
        soon(0)
        hand()
        tell()
      } else mine = machine
      const { picture, sound } = share
      share.tick(mine?.player || null, now)
      if (picture !== share.picture || sound !== share.sound) hand()
      voices.listen(ears, ahead)
      if (now - sentPose < POSE_MS) return
      sentPose = now
      const packed = packPose(pose)
      const text = JSON.stringify(packed)
      // Somebody who stands still is heard of now and then.
      if (text === lastPose && now - kept < 2_000) return
      lastPose = text
      kept = now
      for (const id of guests.keys()) mesh?.send(id, packed, true)
    },
    /** Where a friend's voice and game come from; null for another floor. */
    hear(seat: number, head: Placed | null, screen: Placed | null, ears: Placed) {
      const guest = guests.get(seat)
      if (!guest) return
      voices.place(`${seat} voice`, head, canHear(guest) ? 1 : 0, ears)
      voices.place(`${seat} sound`, screen, screen ? 1 : 0, ears)
    },
    /** A friend's machine, to watch or to play along. */
    open(seat: number, game: ArcadeGame): CabinetPlayer | null {
      const guest = guests.get(seat)
      if (!guest) return null
      return openRemote({
        seat,
        name: guest.seat.name,
        game,
        picture: guest.picture,
        as: () => (along?.seat === seat && along.agreed ? along.as : null),
        press: (b, v) => mesh?.send(seat, { t: 'press', b, v }),
      })
    },
    dispose() {
      closing()
      if (ticket) end()
      share.dispose()
      voices.dispose()
    },
  }
}
export type Party = ReturnType<typeof createParty>
