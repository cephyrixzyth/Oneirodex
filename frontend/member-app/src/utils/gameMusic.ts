import { useEffect, useSyncExternalStore } from 'react'
import { onSoundSettings, soundSettings } from '@oneirodex/ui'
import { audioUrl, fetchSoundtrack } from '../api/music'
import { usePlayer } from './musicPlayer'

/** Music under a page stays under it: never louder than this, whatever the setting. */
const LOUDEST = 0.5
const FADE_MS = 1400
const STEP_MS = 70

let audio: HTMLAudioElement | null = null
let fading = 0

function fadeTo(volume: number, done?: () => void) {
  window.clearInterval(fading)
  if (!audio) return
  const player = audio
  const step = (volume - player.volume) / (FADE_MS / STEP_MS)
  let left = Math.round(FADE_MS / STEP_MS)
  fading = window.setInterval(() => {
    left -= 1
    player.volume = left <= 0 ? volume : Math.min(1, Math.max(0, player.volume + step))
    if (left > 0) return
    window.clearInterval(fading)
    done?.()
  }, STEP_MS)
}

function hush() {
  const player = audio
  if (player && !player.paused) fadeTo(0, () => player.pause())
}

function begin(url: string) {
  audio ??= new Audio()
  window.clearInterval(fading)
  audio.loop = true
  audio.volume = 0
  audio.src = url
  // Refused until the person has pressed something on this site: stay quiet.
  void audio.play()?.then(
    () => fadeTo(soundSettings().volume * LOUDEST),
    () => {},
  )
}

/**
 * Plays a game's own soundtrack softly while its page is open, when this
 * device has that switched on. It gives way to the music player, to a video
 * with sound, to a trailer frame and to a hidden tab.
 */
export function useGameMusic(gameUuid: string | undefined, waitMs = 600) {
  const { gameMusic, volume } = useSyncExternalStore(onSoundSettings, soundSettings)
  const { playing } = usePlayer()
  const wanted = gameMusic && !playing && volume > 0 ? gameUuid : undefined

  useEffect(() => {
    if (!wanted) return undefined
    const controller = new AbortController()
    let tracks = false
    let gaveWay = false
    const timer = window.setTimeout(() => {
      fetchSoundtrack(wanted, { signal: controller.signal }).then(
        (found) => {
          if (controller.signal.aborted || gaveWay || document.hidden || !found.length) return
          tracks = true
          begin(audioUrl(found[Math.floor(Math.random() * found.length)]))
        },
        () => {},
      )
    }, waitMs)
    const giveWay = () => {
      gaveWay = true
      hush()
    }
    const onPlay = (event: Event) => {
      const media = event.target
      if (media instanceof HTMLMediaElement && media !== audio && !media.muted) giveWay()
    }
    // A press inside a trailer's frame reaches this page only as a lost focus.
    const onBlur = () => {
      if (document.activeElement instanceof HTMLIFrameElement) giveWay()
    }
    const onVisible = () => {
      if (document.hidden) hush()
      else if (tracks && !gaveWay && audio?.src) {
        void audio.play()?.then(
          () => fadeTo(soundSettings().volume * LOUDEST),
          () => {},
        )
      }
    }
    document.addEventListener('play', onPlay, { capture: true })
    window.addEventListener('blur', onBlur)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
      document.removeEventListener('play', onPlay, { capture: true })
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('visibilitychange', onVisible)
      hush()
    }
  }, [wanted, waitMs])

  useEffect(() => {
    if (audio && !audio.paused) fadeTo(volume * LOUDEST)
  }, [volume])
}
