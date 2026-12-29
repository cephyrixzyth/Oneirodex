import type { CabinetPlayer } from '../cabinetPlayer'
import { hslHex, gameHue } from '../cabinetLook'
import { PAD } from '../pads'
import { clock, ownContent, soundOf } from './screenPlayers'

export interface Song {
  title: string
  url: string
  /** The game it is from. */
  album?: string
}

/** A boom box or a jukebox: one song after the other. Friends hear it too. */
export function openMusic(options: {
  id: string
  name: string
  songs: () => Promise<Song[]>
  /** The jukebox plays in no order. */
  shuffle?: boolean
  first?: number
}): CabinetPlayer & { songs(): Song[]; play(index: number): void } {
  const audio = new Audio()
  audio.preload = 'auto'
  // Silent until the room has said how far away the ears are.
  audio.volume = 0
  // A small card with the title: what friends get as its picture.
  const canvas = document.createElement('canvas')
  canvas.width = 320
  canvas.height = 180
  const context = canvas.getContext('2d', { alpha: false })
  let songs: Song[] = []
  let at = -1
  let failed = false
  let held = false
  let asleep = false
  let gone = false
  let bad = 0
  let drawn = ''
  function play(index: number) {
    if (!songs.length || gone) return
    at = ((index % songs.length) + songs.length) % songs.length
    held = false
    audio.src = songs[at].url
    if (!asleep) void audio.play().catch(() => {})
  }
  const next = (step: number) =>
    play(
      options.shuffle && songs.length > 2 && step > 0
        ? at + 1 + Math.floor(Math.random() * (songs.length - 1))
        : at + step,
    )
  audio.addEventListener('ended', () => next(1))
  audio.addEventListener('playing', () => (bad = 0))
  audio.addEventListener('error', () => {
    if (gone || !audio.getAttribute('src')) return
    if (++bad >= songs.length) failed = true
    else next(1)
  })
  options.songs().then(
    (list) => {
      if (gone) return
      songs = list
      if (list.length)
        play(options.first ?? (options.shuffle ? Math.floor(Math.random() * list.length) : 0))
      else failed = true
    },
    () => (failed = true),
  )
  function draw() {
    const song = songs[at]
    const text = song ? `${song.title}\n${song.album || options.name}` : options.name
    if (!context || text === drawn) return
    drawn = text
    const hue = gameHue(song?.album || song?.title || options.name)
    context.fillStyle = hslHex(hue, 0.5, 0.16)
    context.fillRect(0, 0, 320, 180)
    context.fillStyle = hslHex((hue + 40) % 360, 0.8, 0.6)
    for (let i = 0; i < 24; i++) {
      const tall = 14 + ((i * 37 + hue) % 50)
      context.fillRect(18 + i * 12, 160 - tall, 7, tall)
    }
    context.fillStyle = '#fff'
    context.textAlign = 'center'
    context.font = '700 22px system-ui, sans-serif'
    context.fillText(text.split('\n')[0], 160, 50, 300)
    context.font = '16px system-ui, sans-serif'
    context.fillText(text.split('\n')[1] || '', 160, 78, 300)
  }
  return {
    game: ownContent(options.id, options.name),
    state: () => (failed ? 'failed' : at >= 0 ? 'running' : 'loading'),
    message: () => (failed ? 'There is no music it can play.' : ''),
    core: () => '',
    cores: () => [],
    pump: draw,
    canvas: () => (at >= 0 ? canvas : null),
    light: true,
    guns: 0,
    title: () =>
      songs[at]
        ? `${songs[at].title}${songs[at].album ? `, ${songs[at].album}` : ''}${held ? ', paused' : ''} (${clock(audio.currentTime)})`
        : '',
    skip: next,
    press(_player, button, value) {
      if (!value) return
      if (button === PAD.RIGHT || button === PAD.DOWN) next(1)
      else if (button === PAD.LEFT || button === PAD.UP) next(-1)
      else if (button === PAD.A || button === PAD.B || button === PAD.START) {
        held = !held
        if (held) audio.pause()
        else void audio.play().catch(() => {})
      }
    },
    sound: () => soundOf(audio),
    volume(value) {
      audio.volume = Math.min(1, Math.max(0, value))
    },
    pause(value) {
      asleep = value
      if (value) audio.pause()
      else if (!held && at >= 0) void audio.play().catch(() => {})
    },
    wake() {
      if (!asleep && !held && at >= 0 && audio.paused) void audio.play().catch(() => {})
    },
    songs: () => songs,
    play,
    async close() {
      gone = true
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    },
  }
}
