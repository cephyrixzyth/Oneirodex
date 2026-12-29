import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { PartyBeat, PartySeat } from '../../api/arcadeParty'
import type { CabinetPlayer } from '../cabinetPlayer'
import { NOBODY } from '../machineLine'
import { createMesh } from '../../voice/mesh'
import { packPose, readPlaying, readPose, readThings } from './messages'
import { createParty, type PartyState } from './party'
import { partyBoard } from './partyBoard'
import { otherColor } from './useParty'

const api = vi.hoisted(() => ({
  beatParty: vi.fn(),
  startParty: vi.fn(),
  joinParty: vi.fn(),
  leaveParty: vi.fn(),
  controlParty: vi.fn(),
}))
vi.mock('../../api/arcadeParty', async (original) => ({
  ...(await original<object>()),
  ...api,
}))

/** Two of these find each other through the notes, like real connections do. */
class FakeConnection {
  static all: FakeConnection[] = []
  connectionState = 'new'
  iceGatheringState = 'complete'
  signalingState = 'stable'
  localDescription: { sdp: string } | null = null
  onconnectionstatechange: (() => void) | null = null
  ontrack: unknown = null
  other: FakeConnection | null = null
  channels: FakeChannel[] = []
  places: { direction: string; sender: { replaceTrack: (track: unknown) => Promise<void> } }[] = []
  sent: unknown[] = [null, null, null]
  id = FakeConnection.all.push(this) - 1
  createDataChannel() {
    const channel = new FakeChannel()
    this.channels.push(channel)
    return channel
  }
  addTransceiver() {
    const index = this.places.length
    this.places.push({
      direction: 'sendrecv',
      sender: { replaceTrack: async (track) => void (this.sent[index] = track) },
    })
  }
  getTransceivers = () => this.places
  createOffer = async () => ({ type: 'offer', sdp: `offer ${this.id}` })
  createAnswer = async () => ({ type: 'answer', sdp: `answer ${this.id}` })
  async setLocalDescription(description: { type: string; sdp: string }) {
    this.localDescription = description
    if (description.type === 'offer') this.signalingState = 'have-local-offer'
  }
  async setRemoteDescription({ type, sdp }: { type: string; sdp: string }) {
    this.other = FakeConnection.all[Number(sdp.split(' ')[1])]
    if (type === 'offer') for (let i = 0; i < 3; i++) this.addTransceiver()
    else {
      this.signalingState = 'stable'
      this.channels.forEach((channel, i) => channel.join(this.other!.channels[i]))
    }
  }
  addEventListener() {}
  close() {}
}
class FakeChannel {
  readyState = 'connecting'
  bufferedAmount = 0
  onmessage: ((event: { data: string }) => void) | null = null
  onopen: (() => void) | null = null
  other: FakeChannel | null = null
  join(other: FakeChannel) {
    this.other = other
    other.other = this
    for (const channel of [this, other]) channel.readyState = 'open'
    for (const channel of [this, other]) channel.onopen?.()
  }
  send(data: string) {
    this.other?.onmessage?.({ data })
  }
}
const settle = () => vi.advanceTimersByTimeAsync(1)

beforeEach(() => {
  vi.useFakeTimers()
  FakeConnection.all = []
  vi.stubGlobal('RTCPeerConnection', FakeConnection)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

function twoMeshes() {
  const heard: [number, unknown][] = []
  const meshes = new Map<number, ReturnType<typeof createMesh>>()
  let time = 0
  for (const me of [1, 2])
    meshes.set(
      me,
      createMesh({
        me,
        ice: [],
        note: (to, body) => queueMicrotask(() => meshes.get(to)?.note(me, body)),
        onMessage: (_from, message) => heard.push([me, message]),
        onTracks: () => {},
        onState: () => {},
        now: () => time,
      }),
    )
  return { a: meshes.get(1)!, b: meshes.get(2)!, heard, wait: (ms: number) => (time += ms) }
}

it('one side calls, and both can talk', async () => {
  const { a, b, heard } = twoMeshes()
  b.sync([1])
  a.sync([2])
  await settle()
  expect([a.state(2), b.state(1)]).toEqual(['on', 'on'])
  a.send(2, { t: 'hello' })
  b.send(1, { t: 'back' }, true)
  expect(heard).toEqual([
    [2, { t: 'hello' }],
    [1, { t: 'back' }],
  ])
  // Only one of them made a call.
  expect(FakeConnection.all).toHaveLength(2)
})

it('calls again when a line breaks, whoever notices', async () => {
  const { a, b, wait } = twoMeshes()
  a.sync([2])
  b.sync([1])
  await settle()
  const line = FakeConnection.all[1]
  line.connectionState = 'failed'
  line.onconnectionstatechange?.()
  expect(b.state(1)).toBe('lost')
  wait(5000)
  b.sync([1])
  await settle()
  expect([a.state(2), b.state(1)]).toEqual(['on', 'on'])
  expect(FakeConnection.all).toHaveLength(4)
})

it('gives a voice or a picture to one of them without a new call', async () => {
  const { a, b } = twoMeshes()
  a.sync([2])
  b.sync([1])
  await settle()
  const picture = { kind: 'video' } as MediaStreamTrack
  a.give(2, 'picture', picture)
  expect(FakeConnection.all[0].sent).toEqual([null, picture, null])
  a.give(2, 'picture', null)
  expect(FakeConnection.all[0].sent).toEqual([null, null, null])
  expect(FakeConnection.all).toHaveLength(2)
})

it('checks what other browsers send', () => {
  const pose = { key: 'room|1', at: [1, 1.6, 2], turn: [0, 0, 0, 1], hands: [[0, 1, 0]] } as never
  expect(readPose(packPose(pose))).toEqual(pose)
  expect(readPose({ key: 'room|1', at: [1, NaN, 2], turn: [0, 0, 0, 1] })).toBeNull()
  expect(readPose({ key: 'room|1', at: [1, 1, 2], turn: [0, 0, 0, 0] })).toBeNull()
  expect(readPlaying({ key: 'room|1', spot: 'x', game: { uuid: 1 } })).toEqual({
    key: 'room|1',
    spot: null,
    thing: null,
    game: null,
  })
  const ball = { id: 'b', kind: 'ball', at: [0, 0, 0], turn: [0, 0, 0, 1] }
  expect(readThings([ball])).toEqual([ball])
  expect(readThings([ball, { ...ball, kind: 'tank' }])).toBeNull()
})

const seat = (change: Partial<PartySeat>): PartySeat => ({
  id: 1,
  user: 1,
  name: 'Mira',
  host: true,
  color: 'sky',
  hat: 'none',
  headset: false,
  voice: true,
  silenced: false,
  may_watch: true,
  ...change,
})
const beat = (seats: PartySeat[]): PartyBeat => ({
  party: {
    id: 9,
    turn: 1,
    place: { source: 'mine', words: '' },
    host: true,
    locked: false,
    guests_move: false,
    open_to_friends: true,
  },
  seats,
  notes: [],
})
const game = { uuid: 'g-1', name: 'Dot Tester', platform: 'NES', cover_url: null }

/** The host's side of a party with one guest, whose browser is `say`. */
async function hosted(guest: Partial<PartySeat> = {}) {
  const presses: number[][] = []
  const player = {
    game,
    state: () => 'loading',
    canvas: () => null,
    press: (...press: number[]) => presses.push(press),
  } as unknown as CabinetPlayer
  let state = {} as PartyState
  const come = vi.fn()
  const things = vi.fn()
  const party = createParty({
    onState: (next) => (state = next),
    onThings: things,
    onRoom: () => {},
    onCome: come,
  })
  const seats = [seat({}), seat({ id: 2, user: 2, name: 'Bruno', host: false, ...guest })]
  api.leaveParty.mockResolvedValue({})
  api.startParty.mockResolvedValue({ party: 9, seat: 1, ice: [], voice: true })
  api.beatParty.mockImplementation(async () => beat(seats))
  await party.start(true, [], { source: 'mine', words: '' })
  await vi.advanceTimersByTimeAsync(10)
  const heard: Record<string, unknown>[] = []
  const wire = new FakeChannel()
  wire.onmessage = ({ data }) => heard.push(JSON.parse(data))
  FakeConnection.all[0].channels[0].join(wire)
  const place = { x: 0, y: 1.6, z: 0 }
  const pose = { key: 'room|1', at: [0, 1.6, 0], turn: [0, 0, 0, 1], hands: [] } as never
  const play = async (on = true) => {
    party.tick(
      1000,
      pose,
      place,
      place,
      on ? { on: { key: 'room|1', spot: 3, thing: null, game }, player } : null,
    )
    await vi.advanceTimersByTimeAsync(200)
  }
  return {
    party,
    presses,
    heard,
    play,
    things,
    seats,
    state: () => state,
    say: (message: object) => wire.send(JSON.stringify(message)),
  }
}

it('a friend plays along once they may, and lets go of every button when it ends', async () => {
  const { party, presses, heard, play, state, say } = await hosted()
  say({ t: 'press', b: 0, v: 1 })
  await play()
  expect(api.beatParty.mock.calls.at(-1)![1]).toMatchObject({ playing: 'g-1' })
  expect(heard.at(-1)).toMatchObject({ t: 'play', on: { spot: 3, game: { uuid: 'g-1' } } })
  say({ t: 'press', b: 0, v: 1 })
  expect(presses).toEqual([])

  // Player two is free to take; the place of the one who plays is asked for.
  say({ t: 'ask', as: 1 })
  expect(heard.at(-1)).toEqual({ t: 'answer', as: 1 })
  say({ t: 'press', b: 8, v: 1 })
  expect(presses).toEqual([[1, 8, 1]])
  say({ t: 'ask', as: 0 })
  expect(state().people[1].asks).toBe(0)
  // Asking for the other place gives up the first.
  party.answer(2, true)
  expect(presses.at(-1)).toEqual([1, 8, 0])
  say({ t: 'press', b: 3, v: 1 })
  say({ t: 'press', b: 99, v: 1 })
  expect(presses.at(-1)).toEqual([0, 3, 1])
  party.takeBack(2)
  expect(presses.at(-1)).toEqual([0, 3, 0])
  expect(heard.at(-1)).toEqual({ t: 'answer', as: null })
  party.dispose()
})

it('nobody loses their place to the next one who asks for it', async () => {
  const { party, heard, play, state, say, seats } = await hosted()
  await play()
  say({ t: 'ask', as: 1 })
  expect(state().people[1].along).toBe(1)
  seats.push(seat({ id: 3, user: 3, name: 'Dora', host: false }))
  await vi.advanceTimersByTimeAsync(5000)
  const other: Record<string, unknown>[] = []
  const wire = new FakeChannel()
  wire.onmessage = ({ data }) => other.push(JSON.parse(data))
  FakeConnection.all[1].channels[0].join(wire)
  await vi.advanceTimersByTimeAsync(5000)
  wire.send(JSON.stringify({ t: 'ask', as: 1 }))
  expect(state().people.map(({ along, asks }) => [along, asks])).toEqual([
    [null, null],
    [1, null],
    [null, 1],
  ])
  // The one who plays decides.
  party.answer(3, true)
  expect(state().people[1].along).toBeNull()
  expect(heard.at(-1)).toEqual({ t: 'answer', as: null })
  expect(other.at(-1)).toEqual({ t: 'answer', as: 1 })
  party.dispose()
})

it('friends who never picked a color get different ones', () => {
  const people = (['sky', 'coral', 'sky', 'sky'] as const).map((color, i) => ({
    seat: i + 1,
    color,
    me: i === 2,
  }))
  expect(otherColor(people, 'sky')).toBe('amber')
  expect(otherColor(people.slice(1), 'sky')).toBeNull()
  expect(otherColor([], 'sky')).toBeNull()
})

it('a game that is not for a friend is never named or shown to them', async () => {
  const { party, heard, play, presses, say } = await hosted({ may_watch: false })
  await play()
  expect(
    heard
      .filter(({ t }) => t === 'play')
      .every((message) => {
        const on = message.on as { game: unknown } | null
        return !on || on.game === null
      }),
  ).toBe(true)
  say({ t: 'ask', as: 1 })
  expect(heard.at(-1)).toEqual({ t: 'answer', as: null })
  say({ t: 'press', b: 0, v: 1 })
  expect(presses).toEqual([])
  party.dispose()
})

it('only what a guest may do comes through', async () => {
  const { party, things, say } = await hosted()
  say({ t: 'things', key: 'room|1', things: [] })
  expect(things).not.toHaveBeenCalled()
  party.dispose()
})

it('ends when the server says so', async () => {
  const { party, state } = await hosted()
  api.beatParty.mockRejectedValue(Object.assign(new Error('This is over'), { status: 404 }))
  await vi.advanceTimersByTimeAsync(5000)
  expect(state()).toMatchObject({ status: 'off', problem: 'This is over' })
  expect(party.on).toBe(false)
})

it('the board has what a headset needs', async () => {
  const { party, play, say, state } = await hosted()
  await play()
  say({ t: 'ask', as: 0 })
  const board = partyBoard({ state: state(), list: null }, NOBODY)
  expect(board.buttons.map(({ action }) => action)).toEqual(
    expect.arrayContaining([
      'party mic',
      'party yes 2',
      'party no 2',
      'party mute 2',
      'party come',
    ]),
  )
  party.dispose()
  const alone = partyBoard(
    {
      state: state(),
      list: {
        parties: [{ id: 5, host: 'Ada', locked: false, people: ['Ada'], mine: false }],
        friends: [],
        voice: true,
      },
    },
    NOBODY,
  )
  expect(alone.buttons.map(({ label }) => label)).toContain('Join Ada')
})
