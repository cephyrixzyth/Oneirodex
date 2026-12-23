import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { oneiIdleEnabled } from '@oneirodex/ui'
import { chapterOf } from './chapters'
import { NIGHTS_PER_CHAPTER, PLACE_NAMES } from './story'
import { OneiSceneView } from './OneiScene'
import { currentScene } from './oneiClock'
import { useOneiNight } from './oneiWorld'
import './OneiIdleScreen.css'

/** Minutes untouched before the city appears. */
export const ONEI_IDLE_MS = 5 * 60 * 1000

/** Pages where sitting still is the point: watching or a full-screen room. */
const QUIET_PREFIXES = ['/trailers', '/vr', '/chat', '/social-companion', '/big-picture']

const WAKE_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const

/** How often a connected controller is checked for input (no DOM events fire for it). */
const GAMEPAD_POLL_MS = 500

/**
 * A value that changes whenever any connected controller is used: each pad's
 * `timestamp` moves on input. `null` when the browser has no Gamepad API.
 */
export function gamepadInputStamp(): string | null {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return null
  let pads: ReadonlyArray<Gamepad | null>
  try {
    pads = Array.from(navigator.getGamepads() || [])
  } catch {
    return null
  }
  return pads
    .filter((pad): pad is Gamepad => Boolean(pad?.connected))
    .map((pad) => `${pad.index}:${pad.timestamp}`)
    .join('|')
}

function somethingIsPlaying(): boolean {
  return Array.from(document.querySelectorAll('video, audio')).some(
    (media) => !(media as HTMLMediaElement).paused,
  )
}

/**
 * After a few minutes untouched, the member app shows tonight's scene of
 * Onei's city over the page. Any touch, key or pointer move puts the page
 * back; the first press only dismisses, so it never clicks what is under it.
 * Off per device in Preferences. Decoration only: no controls, and reduced
 * motion keeps it still.
 */
export function OneiIdleScreen({ idleMs = ONEI_IDLE_MS }: { idleMs?: number }) {
  const { pathname } = useLocation()
  const [showing, setShowing] = useState(false)
  const showingRef = useRef(false)
  const quiet = QUIET_PREFIXES.some((prefix) => pathname.startsWith(prefix))

  useEffect(() => {
    showingRef.current = showing
  }, [showing])

  useEffect(() => {
    if (quiet) {
      setShowing(false)
      return undefined
    }
    let timer = 0
    let swallowClick = false
    const arm = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (document.visibilityState === 'hidden' || somethingIsPlaying() || !oneiIdleEnabled()) {
          arm()
          return
        }
        setShowing(true)
      }, idleMs)
    }
    const onActivity = (event: Event) => {
      if (showingRef.current) {
        // Swallow the waking press so it does not land on the page below.
        if (
          event.type === 'pointerdown' ||
          event.type === 'keydown' ||
          event.type === 'touchstart'
        ) {
          event.preventDefault()
          event.stopPropagation()
          swallowClick = event.type !== 'keydown'
        }
        setShowing(false)
      } else if (event.type === 'pointermove' || event.type === 'wheel') {
        swallowClick = false
      }
      arm()
    }
    const onClick = (event: Event) => {
      if (!swallowClick) return
      swallowClick = false
      event.preventDefault()
      event.stopPropagation()
    }
    // Playing with a controller (the Library room's pinball, a browser game)
    // sends no pointer or key events, so watch the pads directly: any input
    // counts as activity and also wakes the page.
    let padStamp = gamepadInputStamp()
    const padPoll =
      padStamp === null
        ? 0
        : window.setInterval(() => {
            const stamp = gamepadInputStamp()
            if (stamp === padStamp) return
            padStamp = stamp
            if (showingRef.current) setShowing(false)
            arm()
          }, GAMEPAD_POLL_MS)
    for (const name of WAKE_EVENTS) {
      window.addEventListener(name, onActivity, { capture: true, passive: false })
    }
    window.addEventListener('click', onClick, { capture: true })
    arm()
    return () => {
      window.clearTimeout(timer)
      window.clearInterval(padPoll)
      for (const name of WAKE_EVENTS) {
        window.removeEventListener(name, onActivity, { capture: true })
      }
      window.removeEventListener('click', onClick, { capture: true })
    }
  }, [idleMs, quiet])

  if (!showing) return null
  return <OneiIdleView />
}

function OneiIdleView() {
  const night = useOneiNight()
  // The idle screen can stay up for hours; re-read the clock so dusk becomes night.
  const [clock, setClock] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setClock((count) => count + 1), 10 * 60 * 1000)
    return () => window.clearInterval(timer)
  }, [])
  const { scene, light, weather } = useMemo(
    () => currentScene(new Date(), undefined, night),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `clock` is the reason to recompute
    [night, clock],
  )
  return (
    <div className="od-onei-idle" data-testid="onei-idle">
      <OneiSceneView
        scene={scene}
        light={light}
        weather={weather}
        className="od-onei-idle__scene"
      />
      <p className="od-onei-idle__where" aria-hidden="true">
        {PLACE_NAMES[scene.place]} · {chapterOf(scene.chapter).title} · Night {scene.night + 1} of{' '}
        {NIGHTS_PER_CHAPTER}
      </p>
    </div>
  )
}
