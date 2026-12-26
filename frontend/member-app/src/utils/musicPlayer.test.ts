import { vi } from 'vitest'
import type { Track } from '../api/music'
import { clockTime } from './clockTime'

const game = { uuid: 'g', name: 'Alpha', cover_url: null }
const tracks: Track[] = [1, 2, 3].map((id) => ({ id, title: `Track ${id}`, game }))

/** Enough of an audio element to follow what the player asks of it. */
class FakeAudio extends EventTarget {
  static last: FakeAudio
  src = ''
  volume = 1
  currentTime = 0
  duration = 200
  paused = true
  preload = ''
  constructor() {
    super()
    FakeAudio.last = this
  }
  play() {
    this.paused = false
    this.dispatchEvent(new Event('playing'))
    return Promise.resolve()
  }
  pause() {
    this.paused = true
    this.dispatchEvent(new Event('pause'))
  }
  removeAttribute() {
    this.src = ''
  }
}

async function load() {
  vi.resetModules()
  vi.stubGlobal('Audio', FakeAudio)
  return import('./musicPlayer')
}

beforeEach(() => window.sessionStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('plays through the queue and stops at the end', async () => {
  const player = await load()
  player.playTracks(tracks, 1)
  const audio = FakeAudio.last
  expect(audio.src).toBe('/api/music/tracks/2/audio')
  audio.dispatchEvent(new Event('ended'))
  expect(player.currentTrack()?.id).toBe(3)
  audio.pause()
  audio.dispatchEvent(new Event('ended'))
  expect(player.currentTrack()?.id).toBe(3)
  expect(audio.paused).toBe(true)
})

test('previous starts the track again once it is under way', async () => {
  const player = await load()
  player.playTracks(tracks, 1)
  const audio = FakeAudio.last
  audio.currentTime = 40
  audio.dispatchEvent(new Event('timeupdate'))
  player.previous()
  expect([player.currentTrack()?.id, audio.currentTime]).toEqual([2, 0])
  player.previous()
  expect(player.currentTrack()?.id).toBe(1)
})

test('a missing file is skipped, but a queue of them ends', async () => {
  const player = await load()
  player.playTracks(tracks)
  const audio = FakeAudio.last
  audio.play = () => Promise.reject(new Error('no such file'))
  audio.dispatchEvent(new Event('error'))
  audio.dispatchEvent(new Event('error'))
  expect(player.currentTrack()?.id).toBe(3)
  audio.dispatchEvent(new Event('error'))
  expect(player.currentTrack()?.id).toBe(3)
})

test('a page that reloads the app brings the queue back, paused', async () => {
  const first = await load()
  first.playTracks(tracks, 2)
  FakeAudio.last.currentTime = 33
  FakeAudio.last.dispatchEvent(new Event('timeupdate'))
  window.dispatchEvent(new Event('pagehide'))
  const second = await load()
  expect(second.currentTrack()?.id).toBe(3)
  second.toggle()
  expect([FakeAudio.last.src, FakeAudio.last.currentTime]).toEqual([
    '/api/music/tracks/3/audio',
    33,
  ])
  second.closePlayer()
  expect(second.currentTrack()).toBeUndefined()
  expect(window.sessionStorage.getItem('od.music')).toBeNull()
})

test('times read as a clock', () => {
  expect([clockTime(0), clockTime(187.6), clockTime(3729), clockTime(NaN)]).toEqual([
    '0:00',
    '3:07',
    '1:02:09',
    '0:00',
  ])
})
