import { useCallback, useEffect, useRef, useState } from 'react'

const STORAGE_KEY = 'od-rail-state'
/** The form to come back to when a hidden menu is shown again. */
const VISIBLE_KEY = 'od-rail-visible'
const MOBILE_QUERY = '(max-width: 900px)'
const REQUEST_EVENT = 'od-rail:request'

type VisibleMode = 'expanded' | 'collapsed'
export type RailMode = VisibleMode | 'hidden'
export type RailStateValue = 'open' | RailMode

/** Ask the shell to switch labels, or to hide/show the menu, from any component. */
export function requestRail(change: 'labels' | 'hidden') {
  window.dispatchEvent(new CustomEvent(REQUEST_EVENT, { detail: change }))
}

/** True while the rail is on screen — what the toggle's aria-expanded reports. */
export function railIsShown(railState: string, isMobile = false) {
  return isMobile ? railState === 'open' : railState !== 'collapsed' && railState !== 'hidden'
}

function readStored(key: string): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(key)
  } catch {
    // Private mode / disabled storage must not break navigation.
    return null
  }
}

function readMode(): { mode: RailMode; visible: VisibleMode } {
  const stored = readStored(STORAGE_KEY)
  if (stored === 'hidden')
    return {
      mode: 'hidden',
      visible: readStored(VISIBLE_KEY) === 'collapsed' ? 'collapsed' : 'expanded',
    }
  const visible = stored === 'collapsed' ? 'collapsed' : 'expanded'
  return { mode: visible, visible }
}

/** How the side menu is shown on this device. */
export function readRailMode(): RailMode {
  return readMode().mode
}

/** Choose it from outside the shell. The shell reads it when the page next loads. */
export function saveRailMode(mode: RailMode) {
  try {
    if (mode !== 'hidden') window.localStorage.setItem(VISIBLE_KEY, mode)
    window.localStorage.setItem(STORAGE_KEY, mode)
  } catch {
    /* not fatal: the menu just will not remember */
  }
}

export interface RailState {
  drawerOpen: boolean
  isMobile: boolean
  /** Value for the shell's `data-rail` attribute. */
  railState: RailStateValue
  toggle: () => void
  closeDrawer: () => void
}

/**
 * Rail open/collapsed state, shared by both shells (GT-B2).
 *
 * Lives in frontend/shared rather than in either app because member-app and
 * admin-app are separate Vite builds that cannot import from one another. The
 * rail behaves identically in both, and a copy in each would be two things to
 * keep in step — exactly the pattern the GT-A4 button work was undoing.
 * Imported by relative path; there is no package boundary to set up.
 *
 * The rail has four states, not two, and they do not mean the same thing on
 * every viewport:
 *
 *   expanded   desktop default — icons plus labels
 *   collapsed  desktop, icon-only strip; labels stay in the a11y tree
 *   hidden     desktop, no rail at all; the top bar's menu button restores it
 *   open       mobile only — the drawer is showing over the content
 *
 * Keeping "collapsed" and "open" as one attribute value would make the mobile
 * drawer inherit whatever the user last chose on desktop, so a member who
 * collapsed the rail on a laptop would find the phone drawer showing bare
 * icons. They are separate here, and the stylesheet re-expands labels under the
 * mobile breakpoint regardless of the persisted desktop preference.
 *
 * Only the desktop preference is persisted. A drawer that reopened itself on
 * next load because it was open when you navigated away would be a bug.
 *
 * Ctrl+\ switches labels and icons; Ctrl+Shift+\ hides and restores the rail.
 */
export function useRailState(): RailState {
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false
    return window.matchMedia(MOBILE_QUERY).matches
  })
  const [{ mode, visible }, setRail] = useState(readMode)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const drawerOpener = useRef<HTMLElement | null>(null)

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, mode)
      window.localStorage.setItem(VISIBLE_KEY, visible)
    } catch {
      /* not fatal — the rail just will not remember */
    }
  }, [mode, visible])

  const switchLabels = useCallback(
    () =>
      setRail((current) => {
        // A hidden menu comes back as it was; only a visible one changes form.
        if (current.mode === 'hidden') return { ...current, mode: current.visible }
        const next = current.visible === 'expanded' ? 'collapsed' : 'expanded'
        return { mode: next, visible: next }
      }),
    [],
  )

  const switchHidden = useCallback(() => {
    // Focus must not be left inside a rail that is about to disappear.
    if (document.activeElement?.closest('.od-rail'))
      document.getElementById('od-rail-toggle')?.focus()
    setRail((current) => ({
      ...current,
      mode: current.mode === 'hidden' ? current.visible : 'hidden',
    }))
  }, [])

  // A phone only has the drawer, so neither change applies there.
  useEffect(() => {
    if (isMobile) return undefined
    function onKey(event: KeyboardEvent) {
      const backslash = event.code === 'Backslash' || event.key === '\\' || event.key === '|'
      if (!backslash || !event.ctrlKey || event.altKey || event.metaKey || event.repeat) return
      event.preventDefault()
      if (event.shiftKey) switchHidden()
      else switchLabels()
    }
    function onRequest(event: Event) {
      if ((event as CustomEvent).detail === 'hidden') switchHidden()
      else switchLabels()
    }
    document.addEventListener('keydown', onKey)
    window.addEventListener(REQUEST_EVENT, onRequest)
    return () => {
      document.removeEventListener('keydown', onKey)
      window.removeEventListener(REQUEST_EVENT, onRequest)
    }
  }, [isMobile, switchHidden, switchLabels])

  // Close the drawer when the viewport grows past the breakpoint, or it stays
  // "open" invisibly and the next mobile resize flashes it back in.
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined
    const mq = window.matchMedia(MOBILE_QUERY)
    function onChange(event: MediaQueryListEvent) {
      setIsMobile(event.matches)
      if (!event.matches) setDrawerOpen(false)
    }
    setIsMobile(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  // The mobile rail is a modal drawer: put focus inside it, keep keyboard
  // focus there, and make the rest of the shell inert for keyboard and AT.
  useEffect(() => {
    if (!drawerOpen || !isMobile) return undefined
    const rail = document.querySelector<HTMLElement>('.od-rail')
    const parent = rail?.parentElement
    if (!rail || !parent) return undefined
    const railNode = rail

    const previousInert = new Map<HTMLElement, boolean>()
    Array.from(parent.children).forEach((child) => {
      if (!(child instanceof HTMLElement) || child === rail || child.matches('.od-rail__scrim'))
        return
      previousInert.set(child, child.inert)
      child.inert = true
    })

    const focusable = () =>
      Array.from(
        railNode.querySelectorAll<HTMLElement>(
          'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getClientRects().length > 0)

    // The mobile rail transitions from `visibility: hidden`. Browsers ignore
    // focus() while that transition is still hidden, even after React commits
    // the open state, so retry briefly until the target is actually visible.
    let focusFrame = 0
    let focusAttempts = 0
    function focusWhenVisible() {
      focusAttempts += 1
      const first = focusable()[0]
      if (first && getComputedStyle(first).visibility !== 'hidden') {
        first.focus()
        if (railNode.contains(document.activeElement)) return
      }
      if (focusAttempts < 60) focusFrame = window.requestAnimationFrame(focusWhenVisible)
    }
    focusFrame = window.requestAnimationFrame(focusWhenVisible)

    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setDrawerOpen(false)
        return
      }
      if (event.key !== 'Tab') return
      const items = focusable()
      if (!items.length) {
        event.preventDefault()
        railNode.focus()
        return
      }
      const firstItem = items[0]
      const lastItem = items[items.length - 1]
      if (
        event.shiftKey &&
        (document.activeElement === firstItem || !railNode.contains(document.activeElement))
      ) {
        event.preventDefault()
        lastItem.focus()
      } else if (
        !event.shiftKey &&
        (document.activeElement === lastItem || !railNode.contains(document.activeElement))
      ) {
        event.preventDefault()
        firstItem.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      window.cancelAnimationFrame(focusFrame)
      document.removeEventListener('keydown', onKey)
      previousInert.forEach((wasInert, element) => {
        element.inert = wasInert
      })
      const opener = drawerOpener.current
      if (opener?.isConnected) opener.focus()
      drawerOpener.current = null
    }
  }, [drawerOpen, isMobile])

  const toggle = useCallback(() => {
    // One button drives both behaviours: on mobile it opens the drawer, on
    // desktop it collapses, or brings a hidden rail back. Deciding here rather than in the component keeps
    // both shells from re-implementing the branch.
    if (isMobile)
      setDrawerOpen((open) => {
        if (!open && document.activeElement instanceof HTMLElement)
          drawerOpener.current = document.activeElement
        return !open
      })
    else switchLabels()
  }, [isMobile, switchLabels])

  const closeDrawer = useCallback(() => setDrawerOpen(false), [])

  /** Value for the shell's data-rail attribute. */
  const railState = drawerOpen ? 'open' : isMobile && mode === 'hidden' ? 'expanded' : mode

  return { drawerOpen, isMobile, railState, toggle, closeDrawer }
}
