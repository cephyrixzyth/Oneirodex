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
    for (const name of WAKE_EVENTS) {
      window.addEventListener(name, onActivity, { capture: true, passive: false })
    }
    window.addEventListener('click', onClick, { capture: true })
    arm()
    return () => {
      window.clearTimeout(timer)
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
  const { scene, light, weather } = useMemo(
    () => currentScene(new Date(), undefined, night),
    [night],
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
