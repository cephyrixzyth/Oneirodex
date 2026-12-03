import type { ReactNode, RefObject } from 'react'
import { actionMenuIconPaths, type ActionMenuIconName } from './actionMenuIcons.js'

/** ActionMenu's item model, row icon and the focus / placement helpers. */

export interface ActionMenuItem {
  /** Stable key; defaults to the label. */
  key?: string
  label: ReactNode
  /** Accessible name when `label` is not plain text. */
  ariaLabel?: string
  icon?: ActionMenuIconName | ReactNode
  /** Short right-aligned hint, e.g. a shortcut key. */
  hint?: ReactNode
  /** Right-aligned pill, e.g. a count. */
  badge?: ReactNode
  /** Second line under the label. */
  description?: ReactNode
  /** Native tooltip, e.g. why a row is disabled. */
  title?: string
  danger?: boolean
  disabled?: boolean
  /** Renders the row as a link. */
  href?: string
  /** Opens `href` in a new tab and shows ↗. */
  external?: boolean
  /** Runs on select; the menu closes first unless `keepOpen` is set. */
  onSelect?: () => void
  keepOpen?: boolean
  /** A list, or a loader that runs the first time the submenu opens. */
  submenu?: ActionMenuItem[] | (() => Promise<ActionMenuItem[]>)
  /** Shown when a submenu resolves to no rows. */
  submenuEmpty?: string
  /** Free-form content instead of a row (e.g. an embedded control bar). */
  render?: () => ReactNode
}

/** A section is a list of rows; sections are separated by a divider. */
export type ActionMenuSection = Array<ActionMenuItem | null | false | undefined>

export type Placement = 'bottom-end' | 'bottom-start'

export interface ActionMenuProps {
  /** Accessible name for the trigger and the menu. */
  label: string
  sections: ActionMenuSection[]
  /** Trigger content; omit together with `anchorRef` for a controlled menu. */
  children?: ReactNode
  triggerClassName?: string
  triggerProps?: Record<string, unknown>
  placement?: Placement
  /** Controlled open state (used with `anchorRef` when the caller owns the trigger). */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  anchorRef?: RefObject<HTMLElement | null>
  className?: string
  disabled?: boolean
  /** Wrapper element class (uncontrolled mode). */
  rootClassName?: string
  /** Panel id (defaults to a generated one). */
  id?: string
}

export type Pos = { top: number; left: number; maxHeight: number }

export function iconNode(icon: ActionMenuItem['icon']): ReactNode {
  if (!icon) return null
  if (typeof icon === 'string') {
    const paths = actionMenuIconPaths[icon as ActionMenuIconName]
    if (!paths) return null
    return (
      <svg
        className="od-action-menu__icon"
        viewBox="0 0 24 24"
        aria-hidden="true"
        focusable="false"
      >
        {paths}
      </svg>
    )
  }
  return <span className="od-action-menu__icon">{icon}</span>
}

/** A row icon on its own, for menus that are not ActionMenu instances. */
export function ActionMenuIcon({ name }: { name: ActionMenuIconName }) {
  return (
    <svg className="od-action-menu__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {actionMenuIconPaths[name]}
    </svg>
  )
}

const ITEM_SELECTOR =
  '[role="menuitem"]:not([aria-disabled="true"]), .od-action-menu__custom :is(button, a[href]):not(:disabled)'

export function rowsOf(panel: HTMLElement | null): HTMLElement[] {
  if (!panel) return []
  return Array.from(panel.querySelectorAll<HTMLElement>(ITEM_SELECTOR))
}

export function focusRow(panel: HTMLElement | null, which: 'first' | 'last' | number) {
  const rows = rowsOf(panel)
  if (!rows.length) return
  const index = which === 'first' ? 0 : which === 'last' ? rows.length - 1 : which
  rows[(index + rows.length) % rows.length]?.focus()
}

/** Keep a fixed panel inside the viewport, flipping above / left when needed. */
export function placePanel(
  anchor: DOMRect,
  panel: HTMLElement,
  placement: Placement | 'side',
): Pos {
  const margin = 8
  const vw = window.innerWidth
  const vh = window.innerHeight
  const width = panel.offsetWidth
  const height = panel.scrollHeight
  let left: number
  let top: number
  if (placement === 'side') {
    left = anchor.right + 4
    if (left + width > vw - margin) left = anchor.left - width - 4
    top = anchor.top - 5
  } else {
    left = placement === 'bottom-end' ? anchor.right - width : anchor.left
    top = anchor.bottom + 6
    const below = vh - top - margin
    const above = anchor.top - 6 - margin
    if (height > below && above > below) {
      top = Math.max(margin, anchor.top - 6 - Math.min(height, above))
    }
  }
  left = Math.max(margin, Math.min(left, vw - width - margin))
  const maxHeight = Math.max(120, vh - top - margin)
  if (placement === 'side' && height > maxHeight) {
    top = Math.max(margin, vh - margin - height)
  }
  return { top, left, maxHeight: Math.max(120, vh - top - margin) }
}
