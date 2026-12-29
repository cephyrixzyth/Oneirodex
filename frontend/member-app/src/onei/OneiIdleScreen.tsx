import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
} from 'react'
import { useLocation } from 'react-router-dom'
import { idleShow, registerOneiIdlePreview, type IdleShow } from '@oneirodex/ui'
import { ArtIdleView } from './ArtIdleView'
import { aboveDialogs, setIdleShowing } from './idleState'
import { chapterOf } from './chapters'
import { NIGHTS_PER_CHAPTER, PLACE_NAMES, storyNight } from './story'
import { OneiSceneView } from './OneiScene'
import { currentScene } from './oneiClock'
import { useOneiNight } from './oneiWorld'
import type { OneiShow as OneiShowType, ShowMoment } from './show/OneiShow'
import './OneiIdleScreen.css'

/** Minutes untouched before the city appears. */
export const ONEI_IDLE_MS = 5 * 60 * 1000

/** Pages where sitting still is the point: watching or a full-screen room. */
const QUIET_PREFIXES = ['/trailers', '/vr', '/arcade', '/chat', '/social-companion']

/** Big Picture is for a TV, where pictures of the library belong and a story does not. */
const ART_ONLY_PREFIX = '/big-picture'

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

/** After "Play it now" the hand is still on the mouse; moves this soon do not count. */
const PREVIEW_GRACE_MS = 1200

/**
 * After a few minutes untouched, the member app plays Onei's show over the
 * page. Any touch, key or pointer move puts the page back; the first press
 * only dismisses, so it never clicks what is under it. Off per device in
 * Preferences, which can also play it right away. Decoration only: no
 * controls, and reduced motion gets a calmer version.
 */
export function OneiIdleScreen({ idleMs = ONEI_IDLE_MS }: { idleMs?: number }) {
  const { pathname } = useLocation()
  const [showing, setShowing] = useState<IdleShow | null>(null)
  const showingRef = useRef(false)
  const artOnly = pathname.startsWith(ART_ONLY_PREFIX)
  const quiet = QUIET_PREFIXES.some((prefix) => pathname.startsWith(prefix))

  useEffect(() => {
    showingRef.current = showing !== null
    setIdleShowing(showing !== null)
    return () => setIdleShowing(false)
  }, [showing])

  useEffect(() => {
    if (quiet) {
      setShowing(null)
      return undefined
    }
    let timer = 0
    let swallowClick = false
    let ignoreMovesUntil = 0
    let pointer = ''
    const arm = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        const show = idleShow()
        if (
          document.visibilityState === 'hidden' ||
          somethingIsPlaying() ||
          show === 'off' ||
          (artOnly && show !== 'art')
        ) {
          arm()
          return
        }
        setShowing(show)
      }, idleMs)
    }
    const stopPreview = registerOneiIdlePreview(() => {
      ignoreMovesUntil = Date.now() + PREVIEW_GRACE_MS
      setShowing(idleShow() === 'art' ? 'art' : 'on')
    })
    const onActivity = (event: Event) => {
      if (event.type === 'pointermove') {
        // Browsers send a move when the page changes under a pointer that is lying still.
        const { screenX, screenY } = event as PointerEvent
        const at = `${screenX},${screenY}`
        const lyingStill = at === pointer
        pointer = at
        if (showingRef.current && (lyingStill || Date.now() < ignoreMovesUntil)) return
      }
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
        setShowing(null)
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
            if (showingRef.current) setShowing(null)
            arm()
          }, GAMEPAD_POLL_MS)
    for (const name of WAKE_EVENTS) {
      window.addEventListener(name, onActivity, { capture: true, passive: false })
    }
    window.addEventListener('click', onClick, { capture: true })
    arm()
    return () => {
      stopPreview()
      window.clearTimeout(timer)
      window.clearInterval(padPoll)
      for (const name of WAKE_EVENTS) {
        window.removeEventListener(name, onActivity, { capture: true })
      }
      window.removeEventListener('click', onClick, { capture: true })
    }
  }, [idleMs, quiet, artOnly])

  // A library without wide pictures: Onei steps in, but not on the TV screen.
  const noArt = useCallback(() => setShowing(artOnly ? null : 'on'), [artOnly])

  if (!showing) return null
  return showing === 'art' ? <ArtIdleView onEmpty={noArt} /> : <OneiIdleView />
}

/** How long to wait for the household's night before starting with this browser's own count. */
const NIGHT_WAIT_MS = 1500

type ShowProps = ComponentProps<typeof OneiShowType>

/** Says the show cannot run, so the still scene takes its place. */
function NoShow({ onUnavailable }: ShowProps) {
  useEffect(onUnavailable, [onUnavailable])
  return null
}

// Loaded only once the screen has gone idle; if it cannot be, the still scene shows.
const OneiShow = lazy(() =>
  import('./show/OneiShow')
    .then((module) => ({ default: module.OneiShow as ComponentType<ShowProps> }))
    .catch(() => ({ default: NoShow as ComponentType<ShowProps> })),
)

function OneiIdleView() {
  const night = useOneiNight()
  const [waited, setWaited] = useState(false)
  const [still, setStill] = useState(false)
  const [moment, setMoment] = useState<ShowMoment | null>(null)
  // The still scene can stay up for hours; re-read the clock so dusk becomes night.
  const [clock, setClock] = useState(0)
  useEffect(() => {
    const wait = window.setTimeout(() => setWaited(true), NIGHT_WAIT_MS)
    const timer = window.setInterval(() => setClock((count) => count + 1), 10 * 60 * 1000)
    return () => {
      window.clearTimeout(wait)
      window.clearInterval(timer)
    }
  }, [])
  const { scene, light, weather } = useMemo(
    () => currentScene(new Date(), undefined, night),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `clock` is the reason to recompute
    [night, clock],
  )
  const showStill = useCallback(() => setStill(true), [])
  const place = still ? scene.place : (moment?.place ?? scene.place)
  const caption = moment?.caption ?? scene.caption
  return (
    <div
      ref={aboveDialogs}
      popover="manual"
      className={still ? 'od-onei-idle is-still' : 'od-onei-idle'}
      data-testid="onei-idle"
      {...(still ? {} : { role: 'img', 'aria-label': `${PLACE_NAMES[place]}. ${caption}` })}
    >
      {still ? (
        <OneiSceneView
          scene={scene}
          light={light}
          weather={weather}
          className="od-onei-idle__scene"
        />
      ) : night !== null || waited ? (
        <Suspense fallback={null}>
          <OneiShow
            night={storyNight(scene.chapter, scene.night)}
            onMoment={setMoment}
            onUnavailable={showStill}
          />
        </Suspense>
      ) : null}
      <div className="od-onei-idle__words" aria-hidden="true">
        {still || !moment ? null : (
          <p key={moment.caption} className="od-onei-idle__caption">
            {moment.caption}
          </p>
        )}
        <p className="od-onei-idle__where">
          {PLACE_NAMES[place]} · {chapterOf(scene.chapter).title} · Night {scene.night + 1} of{' '}
          {NIGHTS_PER_CHAPTER}
        </p>
      </div>
    </div>
  )
}
