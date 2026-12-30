import { useSyncExternalStore } from 'react'
import { beatVoice, joinVoice, leaveVoice, type VoiceSeat, type VoiceTicket } from '../api/voice'
import { createMesh, type LineState, type Mesh } from './mesh'

export interface VoicePerson {
  seat: number
  name: string
  me: boolean
  line: LineState
  /** Only here to listen. */
  listens: boolean
  muted: boolean
  /** Their screen, when they share it and it is for this member. */
  screen: MediaStream | null
  sharing: boolean
}
export interface VoiceState {
  status: 'out' | 'joining' | 'in'
  room: string
  label: string
  people: VoicePerson[]
  mic: 'on' | 'muted' | 'none' | 'asking'
  listening: boolean
  sharing: boolean
  mayShare: boolean
  /** What went wrong, in words for the member. */
  problem: string
}

const OUT: VoiceState = {
  status: 'out',
  room: '',
  label: '',
  people: [],
  mic: 'none',
  listening: false,
  sharing: false,
  mayShare: false,
  problem: '',
}
const SLOW = 4_000
const FAST = 900
const NO_MIC =
  'The microphone is not available. Allow it in the browser to talk; you can still listen.'
const NO_HTTPS =
  'Browsers only allow the microphone and screen sharing on an HTTPS address. You can still listen.'

/** One voice room at a time, for the whole app: it goes on while pages change. */
export function createVoiceCall() {
  let state = OUT
  const listeners = new Set<() => void>()
  let ticket: VoiceTicket | null = null
  let mesh: Mesh | null = null
  let seats: VoiceSeat[] = []
  let notes: { to: number; body: Record<string, unknown> }[] = []
  let timer = 0
  let beating = false
  let misses = 0
  /** Goes up with every join and leave, so a slow answer of an old one is dropped. */
  let round = 0
  let mic: MediaStreamTrack | null = null
  let screen: MediaStream | null = null
  const sounds = new Map<string, HTMLAudioElement>()
  const screens = new Map<number, MediaStream>()

  function set(change: Partial<VoiceState>) {
    state = { ...state, ...change }
    listeners.forEach((listener) => listener())
  }
  function tell(change: Partial<VoiceState> = {}) {
    if (!ticket) return
    const me = ticket.seat
    const own = seats.find(({ id }) => id === me)
    set({
      status: seats.length ? 'in' : 'joining',
      people: seats.map((seat) => ({
        seat: seat.id,
        name: seat.name,
        me: seat.id === me,
        line: seat.id === me ? 'on' : mesh!.state(seat.id),
        listens: !seat.talks,
        muted: seat.id === me ? state.mic !== 'on' : seat.muted,
        sharing: seat.id === me ? Boolean(screen) : seat.sharing,
        screen: (seat.sharing && screens.get(seat.id)) || null,
      })),
      sharing: Boolean(screen),
      mayShare: Boolean(own?.may_share),
      ...change,
    })
  }

  // -- what is heard and seen ---------------------------------------------------
  function sound(key: string, track: MediaStreamTrack | null) {
    const old = sounds.get(key)
    if (old && (old.srcObject as MediaStream | null)?.getTracks()[0] === track) return
    if (old) {
      old.pause()
      old.srcObject = null
      sounds.delete(key)
    }
    if (!track) return
    const audio = new Audio()
    audio.srcObject = new MediaStream([track])
    sounds.set(key, audio)
    void audio.play().catch(() => {})
  }
  function forget(id: number) {
    sound(`${id} voice`, null)
    sound(`${id} sound`, null)
    screens.delete(id)
  }
  /** Gives everybody what they may have. */
  function hand() {
    if (!mesh || !ticket) return
    const own = seats.find(({ id }) => id === ticket!.seat)
    const [picture] = screen?.getVideoTracks() || []
    const [tune] = screen?.getAudioTracks() || []
    for (const seat of seats) {
      if (seat.id === ticket.seat) continue
      const sees = Boolean(own?.may_share) && seat.may_watch
      mesh.give(seat.id, 'voice', own?.talks ? mic : null)
      mesh.give(seat.id, 'picture', (sees && picture) || null)
      mesh.give(seat.id, 'sound', (sees && tune) || null)
    }
  }

  // -- the server ------------------------------------------------------------------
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
    const sending = notes.splice(0, 20)
    try {
      const answer = await beatVoice({
        seat: now.seat,
        muted: state.mic !== 'on',
        sharing: Boolean(screen),
        notes: sending,
      })
      if (ticket !== now) return
      misses = 0
      take(answer.seats, now.seat)
      answer.notes.forEach(({ from, body }) => mesh?.note(from, body))
    } catch (error) {
      if (ticket !== now) return
      notes.unshift(...sending)
      const { status, message } = error as Error & { status?: number }
      if (status === 404 || status === 403) {
        end(message)
        return
      }
      misses++
      if (misses === 3) tell({ problem: 'The server does not answer. Trying again…' })
    } finally {
      beating = false
    }
    soon(misses ? 2_000 : notes.length ? 50 : mesh?.settled() ? SLOW : FAST)
  }
  function take(next: VoiceSeat[], me: number) {
    const recovered = state.problem.startsWith('The server does not answer')
    for (const { id } of seats) if (!next.some((seat) => seat.id === id)) forget(id)
    seats = next
    mesh?.sync(seats.map(({ id }) => id).filter((id) => id !== me))
    hand()
    tell(recovered ? { problem: '' } : {})
  }

  function begin(next: VoiceTicket) {
    ticket = next
    seats = []
    notes = []
    misses = 0
    mesh = createMesh({
      me: next.seat,
      ice: next.ice,
      note(to, body) {
        notes.push({ to, body })
        soon(50)
      },
      onMessage() {},
      onTracks(from, tracks) {
        // Only what the server says this person may send.
        const seat = seats.find(({ id }) => id === from)
        sound(`${from} voice`, seat?.talks ? tracks.voice : null)
        sound(`${from} sound`, seat?.may_share ? tracks.sound : null)
        if (seat?.may_share && tracks.picture) screens.set(from, new MediaStream([tracks.picture]))
        else screens.delete(from)
        tell()
      },
      onState() {
        hand()
        tell()
      },
    })
    window.addEventListener('pagehide', closing)
    tell()
    soon(0)
  }
  function closing() {
    if (ticket) void leaveVoice(ticket.seat).catch(() => {})
  }
  function end(problem = '') {
    round++
    window.clearTimeout(timer)
    window.removeEventListener('pagehide', closing)
    seats.forEach(({ id }) => forget(id))
    mesh?.close()
    mesh = ticket = null
    seats = []
    mic?.stop()
    mic = null
    screen?.getTracks().forEach((track) => track.stop())
    screen = null
    set({ ...OUT, problem })
  }

  async function openMic() {
    if (!navigator.mediaDevices?.getUserMedia) {
      tell({ mic: 'none', problem: window.isSecureContext ? NO_MIC : NO_HTTPS })
      return
    }
    const mine = round
    tell({ mic: 'asking' })
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
      const [track] = stream.getAudioTracks()
      if (mine !== round || !ticket) {
        track.stop()
        return
      }
      mic = track
      track.onended = () => {
        if (mic !== track) return
        mic = null
        hand()
        tell({ mic: 'none', problem: NO_MIC })
      }
      hand()
      tell({ mic: 'on', problem: '' })
    } catch {
      if (mine === round) tell({ mic: 'none', problem: NO_MIC })
    }
    soon(50)
  }
  function stopSharing() {
    screen?.getTracks().forEach((track) => track.stop())
    screen = null
    hand()
    tell()
    if (ticket) soon(50)
  }

  const call = {
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    async join(room: string, label: string, listening = false) {
      if (ticket) await call.leave()
      const mine = ++round
      set({ ...OUT, status: 'joining', room, label, listening })
      try {
        const next = await joinVoice({ room, listening })
        if (mine !== round) {
          void leaveVoice(next.seat).catch(() => {})
          return
        }
        begin(next)
        if (!listening) await openMic()
      } catch (error) {
        if (mine === round) end((error as Error).message)
      }
    },
    async leave() {
      const old = ticket
      end()
      if (old) await leaveVoice(old.seat).catch(() => {})
    },
    /** Mutes, unmutes, or asks for the microphone when there is none yet. */
    async toggleMic() {
      if (!ticket || state.listening || state.mic === 'asking') return
      if (!mic) {
        await openMic()
        return
      }
      mic.enabled = !mic.enabled
      tell({ mic: mic.enabled ? 'on' : 'muted' })
      soon(50)
    },
    async toggleScreen() {
      if (!ticket) return
      if (screen) {
        stopSharing()
        return
      }
      if (!navigator.mediaDevices?.getDisplayMedia) {
        tell({ problem: window.isSecureContext ? 'This browser cannot share a screen.' : NO_HTTPS })
        return
      }
      const mine = round
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
        if (mine !== round || !ticket) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        screen = stream
        // The browser's own "Stop sharing" button.
        stream.getVideoTracks()[0].onended = () => {
          if (screen === stream) stopSharing()
        }
        hand()
        tell({ problem: '' })
        soon(50)
      } catch {
        // They closed the picker.
      }
    },
  }
  return call
}

export const voiceCall = createVoiceCall()
export const useVoiceCall = () => useSyncExternalStore(voiceCall.subscribe, voiceCall.get)
