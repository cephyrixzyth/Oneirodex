import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Button } from './Button.js'
import { Modal } from './Modal.js'
import { RailBrandMark } from './RailBrandMark.js'
import { showToast } from './toast.js'
import { saveWalkthroughDone, walkthroughIsDone, type WalkthroughId } from './walkthroughApi.js'
import { placeCard, type Box } from './walkthroughPlacement.js'
import './Walkthrough.css'

export interface WalkthroughStep {
  title: string
  body: string
  /** Area of the app this belongs to, shown above the title. */
  section?: string
  /** Page to open for this step. Its rail entry is highlighted by default. */
  to?: string
  /** CSS selector of the control to highlight instead of the rail entry. */
  target?: string
}

export interface WalkthroughProps {
  id: WalkthroughId
  welcome: { title: string; body: string }
  steps: WalkthroughStep[]
  /** The router's current path plus query. */
  location: string
  navigate: (to: string, options?: { replace?: boolean }) => void
  /** Offered beside Finish on the last step. */
  onward?: { href: string; label: string }
}

const OPEN_EVENT = 'od-walkthrough:open'
const ACTIVE_RAIL_LINK = '#od-primary-navigation .od-rail__link.is-active'
const RAIL_TOGGLE = '#od-rail-toggle'
/** Query flag that starts the tour on arrival (the member tour links to admin). */
const START_PARAM = 'tour'

/** Start the current app's walkthrough from the beginning. */
export function openWalkthrough() {
  document.dispatchEvent(new Event(OPEN_EVENT))
}

// Used only when the server could not store the answer, so a read-only server
// does not offer the tour on every page load.
const localKey = (id: WalkthroughId) => `od.walkthrough.done.${id}`

function doneLocally(id: WalkthroughId) {
  try {
    return window.localStorage.getItem(localKey(id)) === '1'
  } catch {
    return false
  }
}

function rememberLocally(id: WalkthroughId) {
  try {
    window.localStorage.setItem(localKey(id), '1')
  } catch {
    // Private mode: the tour is offered again next time.
  }
}

/** On-screen width-wise; a closed mobile drawer sits off the left edge. */
function isReachable(element: Element) {
  const box = element.getBoundingClientRect()
  return box.width > 0 && box.height > 0 && box.right > 0 && box.left < window.innerWidth
}

function findTarget(step: WalkthroughStep): { element: Element; inMenu: boolean } | null {
  const selector = step.target ?? (step.to ? ACTIVE_RAIL_LINK : null)
  if (!selector) return null
  // A page still loading covers the whole window, rail included.
  if (document.querySelector('.od-page-status--takeover')) return null
  const element = [...document.querySelectorAll(selector)].find(isReachable)
  if (element) return { element, inMenu: false }
  // A closed phone drawer or a hidden menu: point at the button that opens it.
  const isRailStep = selector === ACTIVE_RAIL_LINK || selector.includes('data-rail-item')
  const toggle =
    isRailStep && document.querySelector(".od-rail[inert], [data-rail='hidden'] .od-rail")
      ? document.querySelector(RAIL_TOGGLE)
      : null
  return toggle && isReachable(toggle) ? { element: toggle, inMenu: true } : null
}

/**
 * The first-load tour. Offers itself once per account, then walks through the
 * app page by page with the matching control highlighted. Skipping counts as
 * done; `openWalkthrough()` replays it.
 */
export function Walkthrough({ id, welcome, steps, location, navigate, onward }: WalkthroughProps) {
  // null: closed. -1: the welcome offer. 0 and up: a step.
  const [index, setIndex] = useState<number | null>(null)
  const [spot, setSpot] = useState<Box | null>(null)
  const [inMenu, setInMenu] = useState(false)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)
  const cardRef = useRef<HTMLDivElement | null>(null)
  const primaryRef = useRef<HTMLButtonElement | null>(null)
  const titleId = useId()
  const nav = useRef({ location, navigate })
  nav.current = { location, navigate }

  useEffect(() => {
    const open = () => setIndex(0)
    document.addEventListener(OPEN_EVENT, open)

    const { location: here, navigate: go } = nav.current
    const [path, query = ''] = here.split('?')
    const params = new URLSearchParams(query)
    const controller = new AbortController()
    if (params.has(START_PARAM)) {
      params.delete(START_PARAM)
      go(params.size ? `${path}?${params}` : path, { replace: true })
      open()
    } else if (!doneLocally(id)) {
      walkthroughIsDone(id, controller.signal)
        // Replay may have been pressed while this was loading.
        .then((done) => {
          if (!done && !controller.signal.aborted) setIndex((current) => current ?? -1)
        })
        .catch(() => {
          // The tour is a convenience: no answer means no offer.
        })
    }
    return () => {
      controller.abort()
      document.removeEventListener(OPEN_EVENT, open)
    }
  }, [id])

  const step = index !== null && index >= 0 ? steps[index] : null

  useEffect(() => {
    if (step?.to && step.to !== nav.current.location) nav.current.navigate(step.to)
  }, [step])

  const measure = useCallback(() => {
    const found = step ? findTarget(step) : null
    const box = found?.element.getBoundingClientRect()
    const next = box ? { left: box.left, top: box.top, width: box.width, height: box.height } : null
    const card = cardRef.current
    setInMenu(Boolean(found?.inMenu))
    setSpot((old) => (sameBox(old, next) ? old : next))
    if (!card) return
    const to = placeCard(
      next,
      { width: card.offsetWidth, height: card.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
    )
    setPlace((old) => (old && old.left === to.left && old.top === to.top ? old : to))
  }, [step])

  // Pages load lazily and shift as they fill in, so the highlight keeps
  // measuring for as long as the tour is open.
  useLayoutEffect(() => {
    if (index === null) return undefined
    let scrolledTo: Element | null = null
    const tick = () => {
      const element = step ? findTarget(step)?.element : null
      if (element && element !== scrolledTo) {
        scrolledTo = element
        element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      }
      measure()
    }
    tick()
    const timer = window.setInterval(tick, 200)
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [index, step, measure])

  if (index === null) return null

  const last = index === steps.length - 1

  function finish() {
    saveWalkthroughDone(id).catch(() => rememberLocally(id))
    setIndex(null)
  }

  function skip() {
    finish()
    showToast('Tour skipped. You can take it any time from the account menu.', 'info')
  }

  return (
    <Modal
      open
      onClose={last ? finish : skip}
      closeOnBackdrop={false}
      labelledBy={titleId}
      initialFocusRef={primaryRef}
      className={spot ? 'od-walkthrough has-spot' : 'od-walkthrough'}
      panelClassName="od-walkthrough__panel"
    >
      {spot ? <div className="od-walkthrough__spot" style={spot} aria-hidden="true" /> : null}
      <div className="od-walkthrough__card" ref={cardRef} style={place ?? undefined}>
        {step ? null : (
          <div className="od-walkthrough__mark" aria-hidden="true">
            <RailBrandMark />
          </div>
        )}
        <div aria-live="polite">
          {step?.section ? <p className="od-walkthrough__section">{step.section}</p> : null}
          <h2 id={titleId} className="od-walkthrough__title">
            {step ? step.title : welcome.title}
          </h2>
          <p className="od-walkthrough__body">{step ? step.body : welcome.body}</p>
          {inMenu ? (
            <p className="od-walkthrough__hint">On this screen it is inside the menu.</p>
          ) : null}
        </div>
        {step ? (
          <div className="od-walkthrough__progress">
            <span className="od-walkthrough__bar" aria-hidden="true">
              <span style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
            </span>
            <span>
              {index + 1} of {steps.length}
            </span>
          </div>
        ) : null}
        <div className="od-walkthrough__actions">
          {last ? null : (
            <Button key="skip" variant="quiet" onClick={skip}>
              Skip the tour
            </Button>
          )}
          <span className="od-walkthrough__spacer" />
          {index > 0 ? (
            <Button key="back" onClick={() => setIndex(index - 1)}>
              Back
            </Button>
          ) : null}
          {last && onward ? (
            <a key="onward" className="od-btn" href={onward.href} onClick={finish}>
              {onward.label}
            </a>
          ) : null}
          <Button
            key="primary"
            ref={primaryRef}
            variant="primary"
            onClick={() => (last ? finish() : setIndex(index + 1))}
          >
            {last ? 'Finish' : step ? 'Next' : 'Start the tour'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function sameBox(a: Box | null, b: Box | null) {
  if (!a || !b) return a === b
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height
}
