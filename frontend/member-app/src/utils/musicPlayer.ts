import { useSyncExternalStore } from 'react'
import { audioUrl, type Track } from '../api/music'

/**
 * One player for the whole app. It lives outside React, so music carries on
 * from page to page; a page that reloads the app brings the queue back, paused.
 */

export interface PlayerState {
  queue: Track[]
  index: number
  playing: boolean
  time: number
  duration: number
  error: string
}

const EMPTY: PlayerState = {
  queue: [],
  index: 0,
  playing: false,
  time: 0,
  duration: 0,
  error: '',
}
const KEY = 'od.music'
const VOLUME_KEY = 'od.music.volume'
/** Previous goes back to the start of a track once it has played this long. */
const RESTART_AFTER = 3

let state = EMPTY
let audio: HTMLAudioElement | null = null
/** Failures in a row, so a queue of missing files stops instead of spinning. */
let failed = 0
const listeners = new Set<() => void>()

function set(change: Partial<PlayerState>) {
  state = { ...state, ...change }
  listeners.forEach((listener) => listener())
}

function keep() {
  try {
    if (!state.queue.length) window.sessionStorage.removeItem(KEY)
    else {
      const { queue, index, time } = state
      window.sessionStorage.setItem(KEY, JSON.stringify({ queue, index, time }))
    }
  } catch {
    /* Private mode or a full store: the queue ends with the page. */
  }
}

function restore() {
  try {
    const kept = JSON.parse(window.sessionStorage.getItem(KEY) || 'null')
    if (!Array.isArray(kept?.queue) || !kept.queue[kept.index]) return
    state = { ...EMPTY, queue: kept.queue, index: kept.index, time: Number(kept.time) || 0 }
  } catch {
    /* Nothing worth bringing back. */
  }
}

if (typeof window !== 'undefined') {
  restore()
  window.addEventListener('pagehide', keep)
}

export function currentTrack(from: PlayerState = state): Track | undefined {
  return from.queue[from.index]
}

function element(): HTMLAudioElement {
  if (audio) return audio
  audio = new Audio()
  audio.preload = 'auto'
  audio.volume = readVolume()
  audio.addEventListener('timeupdate', () => set({ time: audio?.currentTime ?? 0 }))
  audio.addEventListener('durationchange', () => {
    const length = audio?.duration ?? 0
    set({ duration: Number.isFinite(length) ? length : 0 })
  })
  audio.addEventListener('playing', () => {
    failed = 0
    set({ playing: true, error: '' })
  })
  audio.addEventListener('pause', () => set({ playing: false }))
  audio.addEventListener('ended', () => next())
  audio.addEventListener('error', () => {
    failed += 1
    const title = currentTrack()?.title
    if (failed < Math.min(3, state.queue.length) && state.index + 1 < state.queue.length) next()
    else set({ playing: false, error: `Couldn’t play ${title ?? 'this track'}.` })
  })
  const session = navigator.mediaSession
  if (session) {
    session.setActionHandler('play', () => toggle())
    session.setActionHandler('pause', () => toggle())
    session.setActionHandler('previoustrack', () => previous())
    session.setActionHandler('nexttrack', () => next())
  }
  return audio
}

function start(index: number, at = 0) {
  const track = state.queue[index]
  if (!track) return
  const player = element()
  set({ index, time: at, duration: 0, error: '' })
  player.src = audioUrl(track)
  if (at) player.currentTime = at
  if (navigator.mediaSession && typeof MediaMetadata !== 'undefined') {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      album: track.game.name,
      artwork: track.game.cover_url ? [{ src: track.game.cover_url }] : [],
    })
  }
  // The browser may refuse sound until the person has pressed something.
  void player.play()?.catch(() => set({ playing: false }))
}

export function playTracks(queue: Track[], index = 0) {
  if (!queue.length) return
  failed = 0
  set({ queue })
  start(index)
}

export function toggle() {
  if (!state.queue.length) return
  const player = element()
  if (!player.src) start(state.index, state.time)
  else if (player.paused) void player.play()?.catch(() => set({ playing: false }))
  else player.pause()
}

export function next() {
  if (state.index + 1 < state.queue.length) start(state.index + 1)
  else set({ playing: false })
}

export function previous() {
  if (state.time > RESTART_AFTER || state.index === 0) seek(0)
  else start(state.index - 1)
}

export function seek(time: number) {
  if (audio?.src) audio.currentTime = time
  set({ time })
}

export function readVolume(): number {
  const kept = Number(window.localStorage?.getItem(VOLUME_KEY) ?? 0.8)
  return kept >= 0 && kept <= 1 ? kept : 0.8
}

export function setVolume(volume: number) {
  if (audio) audio.volume = volume
  try {
    window.localStorage.setItem(VOLUME_KEY, String(volume))
  } catch {
    /* Remembered for this page only. */
  }
}

export function closePlayer() {
  if (audio) {
    audio.pause()
    audio.removeAttribute('src')
  }
  set(EMPTY)
  keep()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function usePlayer(): PlayerState {
  return useSyncExternalStore(subscribe, () => state)
}
