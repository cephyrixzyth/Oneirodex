/**
 * Straight lines between the browsers in a party: one to each of the others.
 *
 * Every line has the same three media places from the start (voice, picture of
 * a game, sound of a game), so nothing has to be agreed on again when somebody
 * starts to talk or to play. The device with the lower number calls the other.
 */
export interface Tracks {
  voice: MediaStreamTrack | null
  picture: MediaStreamTrack | null
  sound: MediaStreamTrack | null
}
export type TrackName = keyof Tracks
const PLACES: TrackName[] = ['voice', 'picture', 'sound']
export type LineState = 'connecting' | 'on' | 'lost'

type Note = { kind: 'offer' | 'answer' | 'again'; n: number; sdp?: string }

interface Host {
  me: number
  ice: RTCIceServer[]
  /** Sends a note by way of the server. */
  note: (to: number, body: Record<string, unknown>) => void
  onMessage: (from: number, message: Record<string, unknown>) => void
  onTracks: (from: number, tracks: Tracks) => void
  onState: () => void
  /** For tests. */
  connect?: (config: RTCConfiguration) => RTCPeerConnection
  now?: () => number
}

interface Line {
  other: number
  n: number
  pc: RTCPeerConnection | null
  /** Arrives, in order. */
  sure: RTCDataChannel | null
  /** Fast; what gets lost is old anyway. */
  fast: RTCDataChannel | null
  sending: Tracks
  state: LineState
  since: number
}

/** How long a line may take, and how long a broken one may rest. */
const PATIENCE = 15_000
const BROKEN = 4_000
const GATHER = 1_500

const silent = (): Tracks => ({ voice: null, picture: null, sound: null })

export function createMesh(host: Host) {
  const lines = new Map<number, Line>()
  const now = host.now || (() => performance.now())
  let closed = false

  function hangUp(line: Line) {
    const { pc } = line
    line.pc = line.sure = line.fast = null
    if (!pc) return
    pc.onconnectionstatechange = null
    pc.ontrack = null
    pc.close()
    host.onTracks(line.other, silent())
  }
  function mark(line: Line, state: LineState) {
    if (line.state === state) return
    line.state = state
    line.since = now()
    host.onState()
  }
  function open(line: Line) {
    hangUp(line)
    const pc = (host.connect || ((config) => new RTCPeerConnection(config)))({
      iceServers: host.ice,
    })
    line.pc = pc
    line.since = now()
    mark(line, 'connecting')
    line.sure = pc.createDataChannel('sure', { negotiated: true, id: 0 })
    line.fast = pc.createDataChannel('fast', {
      negotiated: true,
      id: 1,
      ordered: false,
      maxRetransmits: 0,
    })
    for (const channel of [line.sure, line.fast])
      channel.onmessage = ({ data }) => {
        if (typeof data !== 'string' || data.length > 262_144) return
        try {
          const message: unknown = JSON.parse(data)
          if (message && typeof message === 'object')
            host.onMessage(line.other, message as Record<string, unknown>)
        } catch {
          // Not ours.
        }
      }
    line.sure.onopen = () => {
      if (line.pc === pc) mark(line, 'on')
    }
    pc.onconnectionstatechange = () => {
      if (line.pc !== pc) return
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected')
        mark(line, 'lost')
      else if (pc.connectionState === 'connected' && line.sure?.readyState === 'open')
        mark(line, 'on')
    }
    const got = silent()
    pc.ontrack = ({ transceiver, track }) => {
      const name = PLACES[pc.getTransceivers().indexOf(transceiver)]
      if (!name || line.pc !== pc) return
      got[name] = track
      host.onTracks(line.other, { ...got })
    }
    return pc
  }
  async function attach(line: Line, pc: RTCPeerConnection) {
    const places = pc.getTransceivers()
    await Promise.all(
      PLACES.map(async (name, index) => {
        const place = places[index]
        if (!place) return
        place.direction = 'sendrecv'
        await place.sender.replaceTrack(line.sending[name])
      }),
    )
  }
  /** Waits until the browser knows its own addresses, so one note is enough. */
  function gathered(pc: RTCPeerConnection) {
    return new Promise<void>((done) => {
      if (pc.iceGatheringState === 'complete') done()
      else {
        const timer = setTimeout(done, GATHER)
        pc.addEventListener('icegatheringstatechange', () => {
          if (pc.iceGatheringState !== 'complete') return
          clearTimeout(timer)
          done()
        })
      }
    })
  }
  const send = (line: Line, note: Note) =>
    host.note(line.other, note as unknown as Record<string, unknown>)

  async function call(line: Line) {
    if (host.me > line.other) {
      hangUp(line)
      line.since = now()
      mark(line, 'connecting')
      send(line, { kind: 'again', n: line.n })
      return
    }
    line.n++
    const pc = open(line)
    try {
      pc.addTransceiver('audio')
      pc.addTransceiver('video')
      pc.addTransceiver('audio')
      await attach(line, pc)
      await pc.setLocalDescription(await pc.createOffer())
      await gathered(pc)
      if (line.pc === pc && pc.localDescription)
        send(line, { kind: 'offer', n: line.n, sdp: pc.localDescription.sdp })
    } catch {
      if (line.pc === pc) mark(line, 'lost')
    }
  }
  async function answer(line: Line, n: number, sdp: string) {
    line.n = n
    const pc = open(line)
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp })
      await attach(line, pc)
      await pc.setLocalDescription(await pc.createAnswer())
      await gathered(pc)
      if (line.pc === pc && pc.localDescription)
        send(line, { kind: 'answer', n, sdp: pc.localDescription.sdp })
    } catch {
      if (line.pc === pc) mark(line, 'lost')
    }
  }

  return {
    /** Keeps a line to each of these devices, and to nobody else. */
    sync(others: number[]) {
      if (closed) return
      for (const [other, line] of lines)
        if (!others.includes(other)) {
          hangUp(line)
          lines.delete(other)
        }
      for (const other of others) {
        const known = lines.get(other)
        if (!known) {
          const line: Line = {
            other,
            n: 0,
            pc: null,
            sure: null,
            fast: null,
            sending: silent(),
            state: 'connecting',
            since: now(),
          }
          lines.set(other, line)
          // The other one waits to be called.
          if (host.me < other) void call(line)
        } else {
          const waited = now() - known.since
          if (
            (known.state === 'lost' && waited > BROKEN) ||
            (known.state === 'connecting' && waited > PATIENCE)
          )
            void call(known)
        }
      }
    },
    /** Makes every line anew. */
    again() {
      for (const line of lines.values()) if (host.me < line.other) void call(line)
    },
    note(from: number, body: Record<string, unknown>) {
      const line = lines.get(from)
      const { kind, n, sdp } = body as Partial<Note>
      if (!line || closed) return
      if (kind === 'offer' && typeof n === 'number' && typeof sdp === 'string' && host.me > from)
        void answer(line, n, sdp)
      else if (kind === 'answer' && n === line.n && typeof sdp === 'string' && line.pc) {
        const { pc } = line
        if (pc.signalingState === 'have-local-offer')
          pc.setRemoteDescription({ type: 'answer', sdp }).catch(() => {
            if (line.pc === pc) mark(line, 'lost')
          })
      } else if (kind === 'again' && host.me < from) void call(line)
    },
    /** What goes to one of them; null for silence or no picture. */
    give(other: number, name: TrackName, track: MediaStreamTrack | null) {
      const line = lines.get(other)
      if (!line || line.sending[name] === track) return
      line.sending[name] = track
      const place = line.pc?.getTransceivers()[PLACES.indexOf(name)]
      void place?.sender.replaceTrack(track).catch(() => {})
    },
    send(other: number, message: Record<string, unknown>, fast = false) {
      const line = lines.get(other)
      const channel = fast ? line?.fast : line?.sure
      if (channel?.readyState !== 'open') return false
      // A line that cannot keep up gets the next one.
      if (fast && channel.bufferedAmount > 4_000) return false
      channel.send(JSON.stringify(message))
      return true
    },
    state: (other: number): LineState => lines.get(other)?.state || 'connecting',
    settled: () => [...lines.values()].every(({ state }) => state === 'on'),
    close() {
      closed = true
      for (const line of lines.values()) hangUp(line)
      lines.clear()
    },
  }
}
export type Mesh = ReturnType<typeof createMesh>
