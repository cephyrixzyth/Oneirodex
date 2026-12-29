/**
 * Whether the idle picture covers the page. A controller sends no events that
 * could be stopped, so what reads the pads asks here first: the press that
 * wakes the screen must not also open a game behind it.
 */
const SETTLE_MS = 300

let showing = false
let hiddenAt = -SETTLE_MS

export function setIdleShowing(next: boolean) {
  if (showing && !next) hiddenAt = performance.now()
  showing = next
}

export const idleCoversPage = () => showing || performance.now() - hiddenAt < SETTLE_MS

/** An open dialog is drawn above every page layer; a popover opened after it is above that. */
export function aboveDialogs(element: HTMLElement | null) {
  try {
    element?.showPopover?.()
  } catch {
    /* Already open, or a browser without popovers: the page's own order has to do. */
  }
}
