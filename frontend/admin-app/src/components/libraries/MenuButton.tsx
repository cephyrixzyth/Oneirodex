import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface MenuItem {
  label: string
  onSelect: () => void
  danger?: boolean
  disabled?: boolean
}

/**
 * A button that opens a small action menu. The menu is portalled to <body>
 * with fixed positioning so a scrolling table cannot clip it. The wrapper is
 * marked `data-od-menu-root` so the global menu closer leaves it alone.
 */
export function MenuButton({
  label,
  children,
  items,
  className = 'od-cbtn',
  align = 'end',
}: {
  label: string
  children: ReactNode
  items: MenuItem[]
  className?: string
  align?: 'start' | 'end'
}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left?: number; right?: number } | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const menuId = useId()

  const close = useCallback((focus = false) => {
    setOpen(false)
    if (focus) triggerRef.current?.focus()
  }, [])

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return
    const rect = triggerRef.current.getBoundingClientRect()
    setPos(
      align === 'end'
        ? { top: rect.bottom + 4, right: Math.max(8, window.innerWidth - rect.right) }
        : { top: rect.bottom + 4, left: rect.left },
    )
  }, [align, open])

  useEffect(() => {
    if (!open) return undefined
    menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      close()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        close(true)
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const buttons = [
          ...(menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || []),
        ]
        if (!buttons.length) return
        event.preventDefault()
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
        const next = event.key === 'ArrowDown' ? at + 1 : at - 1
        buttons[(next + buttons.length) % buttons.length]?.focus()
      }
    }
    const onScroll = () => close()
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', onScroll)
    document.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', onScroll)
      document.removeEventListener('scroll', onScroll, true)
    }
  }, [close, open])

  return (
    <span className="od-menu-button" data-od-menu-root="">
      <button
        ref={triggerRef}
        type="button"
        className={className}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        {children}
      </button>
      {open && pos
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              role="menu"
              aria-label={label}
              className="od-menu-button__menu od-menu-surface"
              data-od-menu-root=""
              style={{ position: 'fixed', ...pos }}
            >
              {items.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  className={`od-menu-button__item${item.danger ? ' is-danger' : ''}`}
                  disabled={item.disabled}
                  onClick={() => {
                    close(true)
                    item.onSelect()
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </span>
  )
}
