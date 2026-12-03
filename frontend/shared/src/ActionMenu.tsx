import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { actionMenuIconPaths, type ActionMenuIconName } from './actionMenuIcons.js'
import './ActionMenu.css'

/**
 * One context menu for both apps: the "compact command list" style.
 *
 * Every overflow, row and tile menu used to be built its own way: legacy
 * `.popup-menu` rows driven by delegated jQuery handlers, a hand-rolled panel on
 * the details page, a portalled `MenuButton` in admin, `<details>` dropdowns on
 * the scan pages. Each had its own row height, hover colour, danger treatment
 * and keyboard story. This component owns all of that once:
 *
 * - 32px rows with an optional icon column and a right-aligned hint (shortcut,
 *   badge, chevron or ↗ for external links).
 * - Sections separated by a hairline, never by headings. Danger rows are red
 *   and conventionally go in the last section.
 * - Submenus fly out to the side (and flip when there is no room); they can be
 *   given as a list or as a loader that runs the first time they open.
 * - The panel is portalled to <body> with fixed positioning, so a scrolling
 *   table or a clipped tile cannot cut it off, and it flips above the trigger
 *   when there is no room below.
 * - Arrow keys / Home / End move, Enter / Space run, → / ← open and close a
 *   submenu, Esc closes and returns focus to the trigger.
 *
 * The trigger and panel carry `data-od-menu-root` so the global outside-click
 * closer in od_dom_actions.js leaves them alone.
 */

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

type Placement = 'bottom-end' | 'bottom-start'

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

type Pos = { top: number; left: number; maxHeight: number }

function iconNode(icon: ActionMenuItem['icon']): ReactNode {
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

function rowsOf(panel: HTMLElement | null): HTMLElement[] {
  if (!panel) return []
  return Array.from(panel.querySelectorAll<HTMLElement>(ITEM_SELECTOR))
}

function focusRow(panel: HTMLElement | null, which: 'first' | 'last' | number) {
  const rows = rowsOf(panel)
  if (!rows.length) return
  const index = which === 'first' ? 0 : which === 'last' ? rows.length - 1 : which
  rows[(index + rows.length) % rows.length]?.focus()
}

/** Keep a fixed panel inside the viewport, flipping above / left when needed. */
function placePanel(anchor: DOMRect, panel: HTMLElement, placement: Placement | 'side'): Pos {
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

function MenuPanel({
  id,
  label,
  sections,
  anchor,
  placement,
  className,
  onClose,
  onBack,
  depth,
}: {
  id?: string
  label: string
  sections: ActionMenuSection[]
  anchor: () => DOMRect | null
  placement: Placement | 'side'
  className?: string
  onClose: (refocus: boolean) => void
  onBack?: () => void
  depth: number
}) {
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [pos, setPos] = useState<Pos | null>(null)
  const [subKey, setSubKey] = useState<string | null>(null)
  const [subRows, setSubRows] = useState<Record<string, ActionMenuItem[] | 'loading' | 'error'>>({})
  const rowRefs = useRef<Record<string, HTMLElement | null>>({})
  const [focusTick, setFocusTick] = useState(0)

  const reposition = useCallback(() => {
    const rect = anchor()
    if (!rect || !panelRef.current) return
    setPos(placePanel(rect, panelRef.current, placement))
  }, [anchor, placement])

  useLayoutEffect(() => {
    reposition()
  }, [reposition, sections])

  useEffect(() => {
    if (depth === 0) focusRow(panelRef.current, 'first')
  }, [depth])

  const cleanSections = sections
    .map((section) => section.filter(Boolean) as ActionMenuItem[])
    .filter((section) => section.length)

  async function openSub(item: ActionMenuItem, key: string, focusFirst: boolean) {
    setFocusTick((tick) => (focusFirst ? tick + 1 : 0))
    setSubKey(key)
    if (Array.isArray(item.submenu)) {
      setSubRows((rows) => ({ ...rows, [key]: item.submenu as ActionMenuItem[] }))
      return
    }
    const current = subRows[key]
    if (current && current !== 'error') return
    setSubRows((rows) => ({ ...rows, [key]: 'loading' }))
    try {
      const loaded = await (item.submenu as () => Promise<ActionMenuItem[]>)()
      setSubRows((rows) => ({ ...rows, [key]: loaded }))
    } catch {
      setSubRows((rows) => ({ ...rows, [key]: 'error' }))
    }
  }

  function select(item: ActionMenuItem, key: string) {
    if (item.disabled) return
    if (item.submenu) {
      // Hover may already have opened it; a click (or Enter) moves focus in.
      void openSub(item, key, true)
      return
    }
    // Focus goes back to the trigger, so a confirm dialog the action opens
    // returns there too when it closes.
    if (!item.keepOpen) onClose(true)
    item.onSelect?.()
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.target instanceof HTMLElement && !panelRef.current?.contains(event.target)) return
    // Typing in an embedded field keeps its own keys; only Escape leaves.
    if (
      event.key !== 'Escape' &&
      event.target instanceof HTMLElement &&
      event.target.closest('input, select, textarea')
    ) {
      return
    }
    const rows = rowsOf(panelRef.current)
    const at = rows.indexOf(document.activeElement as HTMLElement)
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        focusRow(panelRef.current, at + 1)
        break
      case 'ArrowUp':
        event.preventDefault()
        focusRow(panelRef.current, at < 0 ? -1 : at - 1)
        break
      case 'Home':
        event.preventDefault()
        focusRow(panelRef.current, 'first')
        break
      case 'End':
        event.preventDefault()
        focusRow(panelRef.current, 'last')
        break
      case 'ArrowRight': {
        const key = (document.activeElement as HTMLElement | null)?.dataset.menuKey
        const item = key ? findItem(key) : null
        if (item?.submenu && key) {
          event.preventDefault()
          void openSub(item, key, true)
        }
        break
      }
      case 'ArrowLeft':
        if (onBack) {
          event.preventDefault()
          event.stopPropagation()
          onBack()
        }
        break
      case 'Escape':
        event.preventDefault()
        event.stopPropagation()
        if (onBack) onBack()
        else onClose(true)
        break
      case 'Tab':
        // Back to the trigger, so the browser's own Tab continues from there.
        onClose(true)
        break
      default:
    }
  }

  function findItem(key: string): ActionMenuItem | null {
    for (const section of cleanSections) {
      for (const [index, item] of section.entries()) {
        if (keyOf(item, index) === key) return item
      }
    }
    return null
  }

  function keyOf(item: ActionMenuItem, index: number) {
    return item.key || (typeof item.label === 'string' ? item.label : `row-${index}`)
  }

  const style: CSSProperties = pos
    ? { position: 'fixed', top: pos.top, left: pos.left, maxHeight: pos.maxHeight }
    : { position: 'fixed', top: -9999, left: -9999, visibility: 'hidden' }

  const openItem = subKey ? findItem(subKey) : null
  const sub = subKey ? subRows[subKey] : undefined

  return (
    <>
      <div
        ref={panelRef}
        id={id}
        role="menu"
        aria-label={label}
        className={`od-action-menu${depth ? ' od-action-menu--sub' : ''}${className ? ` ${className}` : ''}`}
        data-od-menu-root=""
        style={style}
        onKeyDown={onKeyDown}
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {cleanSections.map((section, sectionIndex) => (
          <div key={sectionIndex} className="od-action-menu__section" role="none">
            {sectionIndex ? <div className="od-action-menu__sep" role="separator" /> : null}
            {section.map((item, index) => {
              const key = keyOf(item, index)
              if (item.render) {
                return (
                  <div key={key} className="od-action-menu__custom" role="none">
                    {item.render()}
                  </div>
                )
              }
              const classes = [
                'od-action-menu__item',
                item.danger ? 'is-danger' : '',
                subKey === key ? 'is-open' : '',
              ]
                .filter(Boolean)
                .join(' ')
              const trailing = item.submenu ? (
                <svg className="od-action-menu__chev" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m9 6 6 6-6 6" />
                </svg>
              ) : item.badge != null && item.badge !== false ? (
                <span className="od-action-menu__badge">{item.badge}</span>
              ) : item.hint ? (
                <kbd className="od-action-menu__hint">{item.hint}</kbd>
              ) : item.external ? (
                <span className="od-action-menu__ext" aria-hidden="true">
                  ↗
                </span>
              ) : null
              const body = (
                <>
                  {iconNode(item.icon)}
                  <span className="od-action-menu__text">
                    <span className="od-action-menu__label">{item.label}</span>
                    {item.description ? (
                      <span className="od-action-menu__desc">{item.description}</span>
                    ) : null}
                  </span>
                  {trailing}
                </>
              )
              const common = {
                role: 'menuitem',
                tabIndex: -1,
                className: classes,
                'data-menu-key': key,
                'aria-label': item.ariaLabel,
                'aria-disabled': item.disabled ? true : undefined,
                title: item.title,
                ref: (node: HTMLElement | null) => {
                  rowRefs.current[key] = node
                },
              } as const
              if (item.href && !item.disabled && !item.submenu) {
                return (
                  <a
                    key={key}
                    {...common}
                    href={item.href}
                    target={item.external ? '_blank' : undefined}
                    rel={item.external ? 'noreferrer' : undefined}
                    onClick={() => {
                      if (!item.keepOpen) onClose(false)
                      item.onSelect?.()
                    }}
                  >
                    {body}
                  </a>
                )
              }
              return (
                <button
                  key={key}
                  type="button"
                  {...common}
                  disabled={item.disabled}
                  aria-haspopup={item.submenu ? 'menu' : undefined}
                  aria-expanded={item.submenu ? subKey === key : undefined}
                  onClick={(event) => {
                    event.preventDefault()
                    select(item, key)
                  }}
                  onMouseEnter={() => {
                    if (item.submenu && subKey !== key && !item.disabled) {
                      void openSub(item, key, false)
                    } else if (!item.submenu && subKey) {
                      setSubKey(null)
                    }
                  }}
                >
                  {body}
                </button>
              )
            })}
          </div>
        ))}
      </div>
      {openItem && subKey ? (
        <SubPanel
          label={typeof openItem.label === 'string' ? openItem.label : label}
          state={sub}
          empty={openItem.submenuEmpty}
          anchor={() => rowRefs.current[subKey]?.getBoundingClientRect() ?? null}
          focusTick={focusTick}
          onClose={onClose}
          onBack={() => {
            const row = rowRefs.current[subKey]
            setSubKey(null)
            row?.focus()
          }}
          depth={depth + 1}
          onRetry={() => void openSub(openItem, subKey, true)}
        />
      ) : null}
    </>
  )
}

function SubPanel({
  label,
  state,
  empty,
  anchor,
  focusTick,
  onClose,
  onBack,
  depth,
  onRetry,
}: {
  label: string
  state: ActionMenuItem[] | 'loading' | 'error' | undefined
  empty?: string
  anchor: () => DOMRect | null
  focusTick: number
  onClose: (refocus: boolean) => void
  onBack: () => void
  depth: number
  onRetry: () => void
}) {
  const sections: ActionMenuSection[] =
    state === 'loading' || state === undefined
      ? [[{ key: '__loading', label: 'Loading…', disabled: true }]]
      : state === 'error'
        ? [
            [
              {
                key: '__error',
                label: 'Could not load. Retry',
                icon: 'refresh',
                onSelect: onRetry,
                keepOpen: true,
              },
            ],
          ]
        : state.length
          ? [state]
          : [[{ key: '__empty', label: empty || 'Nothing here yet', disabled: true }]]
  const wrapRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!focusTick || !Array.isArray(state)) return
    const panel = wrapRef.current?.querySelector<HTMLElement>('.od-action-menu--sub')
    focusRow(panel ?? null, 'first')
  }, [focusTick, state])
  return (
    <div ref={wrapRef} style={{ display: 'contents' }}>
      <MenuPanel
        label={label}
        sections={sections}
        anchor={anchor}
        placement="side"
        onClose={onClose}
        onBack={onBack}
        depth={depth}
      />
    </div>
  )
}

/**
 * Uncontrolled: renders its own trigger button (`children` is its content).
 * Controlled: pass `open`, `onOpenChange` and `anchorRef` and no children when
 * the trigger already lives elsewhere (e.g. on a game tile).
 */
export function ActionMenu({
  label,
  sections,
  children,
  triggerClassName = 'od-action-menu-trigger',
  triggerProps,
  placement = 'bottom-end',
  open: openProp,
  onOpenChange,
  anchorRef,
  className,
  disabled,
  rootClassName,
  id,
}: ActionMenuProps) {
  const controlled = openProp !== undefined
  const [openState, setOpenState] = useState(false)
  const open = controlled ? openProp : openState
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const generatedId = useId()
  const menuId = id || generatedId
  const anchorEl = useCallback(
    () => (anchorRef?.current ?? triggerRef.current) as HTMLElement | null,
    [anchorRef],
  )

  const setOpen = useCallback(
    (next: boolean) => {
      if (!controlled) setOpenState(next)
      onOpenChange?.(next)
    },
    [controlled, onOpenChange],
  )

  const close = useCallback(
    (refocus: boolean) => {
      setOpen(false)
      if (refocus) anchorEl()?.focus()
    },
    [anchorEl, setOpen],
  )

  useEffect(() => {
    if (!open) return undefined
    const inside = (target: EventTarget | null) =>
      target instanceof Node &&
      (anchorEl()?.contains(target) ||
        Array.from(document.querySelectorAll('.od-action-menu')).some((panel) =>
          panel.contains(target),
        ))
    const onDown = (event: Event) => {
      if (!inside(event.target)) close(false)
    }
    const onScroll = (event: Event) => {
      if (!inside(event.target)) close(false)
    }
    const onResize = () => close(false)
    const onKey = (event: KeyboardEvent) => {
      // The panel handles its own Escape; this catches it anywhere else.
      if (event.key === 'Escape') close(true)
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('scroll', onScroll, true)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('scroll', onScroll, true)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onResize)
    }
  }, [anchorEl, close, open])

  const anchorRect = useCallback(() => anchorEl()?.getBoundingClientRect() ?? null, [anchorEl])

  const panel =
    open && typeof document !== 'undefined'
      ? createPortal(
          <MenuPanel
            id={menuId}
            label={label}
            sections={sections}
            anchor={anchorRect}
            placement={placement}
            className={className}
            onClose={close}
            depth={0}
          />,
          document.body,
        )
      : null

  if (controlled && anchorRef) return panel

  return (
    <span
      className={`od-action-menu-root${rootClassName ? ` ${rootClassName}` : ''}`}
      data-od-menu-root=""
    >
      <button
        ref={triggerRef}
        type="button"
        className={triggerClassName}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        {...triggerProps}
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          setOpen(!open)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault()
            setOpen(true)
          }
        }}
      >
        {children}
      </button>
      {panel}
    </span>
  )
}

export { actionMenuIconPaths }
export type { ActionMenuIconName }
