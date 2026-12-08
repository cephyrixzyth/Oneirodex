import { useEffect, useRef, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import './Modal.css'

/**
 * `<Modal>` — the dialog shell every popup was hand-rolling.
 *
 * OpenPathModal (twice), OpsLogModal, ScanConflictModal, the lightbox and the
 * account modal each re-implemented the same five things: a portal to
 * `document.body`, Escape closes, clicking the backdrop closes while clicking
 * the panel does not, `role="dialog" aria-modal`, and moving focus in on open.
 * Some did four of the five. This owns them once; the dialog keeps its own
 * CSS — `className` is the overlay, `panelClassName` the panel — so adopting
 * it changes no pixels.
 *
 * Why a portal: a host page's stacking rules can reach a modal rendered in
 * place (`.od-details-page > :not(…) { position: relative }` once pinned a
 * `position: fixed` lightbox into the page flow — the memory note on
 * verifying UI fixes live exists because of it). Rendered under `body`, no
 * ancestor rule applies.
 *
 * Focus: on open, `initialFocusRef` if given, else the first focusable inside
 * the panel, else the panel itself (which carries `tabIndex={-1}` for that).
 * Tab and Shift+Tab cycle inside the panel. On close, focus goes back to
 * whatever had it before the modal opened — the control that opened it, in
 * practice — so a keyboard user does not land at the top of the page.
 */

export interface ModalProps {
  open: boolean
  onClose?: () => void
  /** id of the element that titles the dialog (preferred over `label`). */
  labelledBy?: string
  /** Plain-text title when nothing visible titles the dialog. */
  label?: string
  /** Overlay classes — the dialog's own `.od-thing` root. */
  className?: string
  /** Panel classes — the dialog's own `.od-thing__panel`. */
  panelClassName?: string
  /** Optional state hook for panel styling, emitted as `data-panel`. */
  panelData?: string
  /** Element to restore focus to when its launcher is removed while opening. */
  restoreFocusRef?: RefObject<HTMLElement | null>
  /** Element to focus on open; defaults to the first focusable in the panel. */
  initialFocusRef?: RefObject<HTMLElement | null>
  /** Escape closes unless the dialog is mid-action. Default true. */
  closeOnEscape?: boolean
  /** Backdrop click closes. Default true. */
  closeOnBackdrop?: boolean
  /** Hold `body` scroll while open (tall dialogs over long pages). Default false. */
  lockScroll?: boolean
  children: ReactNode
}

const FOCUSABLE =
  'a[href], button, input:not([type="hidden"]), select, textarea, details > summary:first-of-type, [tabindex]'

function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((element) => {
    if (element.matches(':disabled') || element.closest('[hidden], [inert], [aria-hidden="true"]'))
      return false
    if (element.hasAttribute('tabindex') && element.tabIndex < 0) return false
    if (element.checkVisibility?.({ visibilityProperty: true }) === false) return false

    // The summary remains available even when its disclosure is folded.
    let details = element.closest('details:not([open])')
    while (details) {
      if (!details.querySelector(':scope > summary')?.contains(element)) return false
      details = details.parentElement?.closest('details:not([open])') ?? null
    }
    return true
  })
}

export function Modal({
  open,
  onClose,
  labelledBy,
  label,
  className = 'od-modal-default',
  panelClassName = className === 'od-modal-default' ? 'od-modal-default__panel' : '',
  panelData,
  restoreFocusRef,
  initialFocusRef,
  closeOnEscape = true,
  closeOnBackdrop = true,
  lockScroll = false,
  children,
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement | null>(null)
  const restoreRef = useRef<HTMLElement | null>(null)
  const closeRef = useRef({ onClose, closeOnEscape })
  closeRef.current = { onClose, closeOnEscape }

  useEffect(() => {
    if (!open) return undefined
    restoreRef.current =
      restoreFocusRef?.current ?? (document.activeElement as HTMLElement | null) ?? null
    const panel = panelRef.current
    const target = initialFocusRef?.current ?? (panel ? (focusables(panel)[0] ?? panel) : null)
    target?.focus()

    // Keep the rest of the document out of the accessibility tree while the
    // modal is open. The dialog is portaled directly under body, so its siblings
    // are the page roots and any other top-level interface surfaces.
    const dialog = panel?.parentElement
    const hiddenSiblings = Array.from(document.body.children)
      .filter((child) => child !== dialog)
      .map((child) => {
        const element = child as HTMLElement
        const previous = {
          element,
          hadInert: element.hasAttribute('inert'),
          ariaHidden: element.getAttribute('aria-hidden'),
        }
        element.setAttribute('inert', '')
        element.setAttribute('aria-hidden', 'true')
        return previous
      })

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (closeRef.current.closeOnEscape) {
          event.stopPropagation()
          closeRef.current.onClose?.()
        }
        return
      }
      if (event.key !== 'Tab' || !panel) return
      const items = focusables(panel)
      if (!items.length) {
        event.preventDefault()
        panel.focus()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (event.shiftKey && (active === first || !panel.contains(active))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    const previousOverflow = document.body.style.overflow
    if (lockScroll) document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      if (lockScroll) document.body.style.overflow = previousOverflow
      hiddenSiblings.forEach(({ element, hadInert, ariaHidden }) => {
        if (!hadInert) element.removeAttribute('inert')
        if (ariaHidden === null) element.removeAttribute('aria-hidden')
        else element.setAttribute('aria-hidden', ariaHidden)
      })
      const back = restoreRef.current
      if (back && back.isConnected && typeof back.focus === 'function') back.focus()
    }
  }, [open, lockScroll, initialFocusRef, restoreFocusRef])

  if (!open || typeof document === 'undefined') return null

  const onBackdrop = (event: MouseEvent<HTMLDivElement>) => {
    if (!closeOnBackdrop) return
    if (event.target === event.currentTarget) onClose?.()
  }

  return createPortal(
    <div className={className} onClick={onBackdrop}>
      <div
        data-panel={panelData}
        ref={panelRef}
        className={panelClassName}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-label={labelledBy ? undefined : label}
        tabIndex={-1}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}

export default Modal
