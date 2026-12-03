import type { ReactNode } from 'react'
import { ActionMenu, type ActionMenuIconName } from '@oneirodex/ui'

export interface MenuItem {
  label: string
  onSelect: () => void
  icon?: ActionMenuIconName
  hint?: string
  danger?: boolean
  disabled?: boolean
  /** Starts a new section (draws a divider above this row). */
  section?: boolean
}

/**
 * A button that opens a small action menu. A thin adapter over the shared
 * `ActionMenu` so every admin menu has the same rows, keyboard and placement.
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
  const sections: MenuItem[][] = []
  for (const item of items) {
    if (!sections.length || item.section) sections.push([])
    sections[sections.length - 1].push(item)
  }
  return (
    <ActionMenu
      label={label}
      triggerClassName={className}
      rootClassName="od-menu-button"
      placement={align === 'end' ? 'bottom-end' : 'bottom-start'}
      sections={sections.map((section) => section.map(({ section: _section, ...item }) => item))}
    >
      {children}
    </ActionMenu>
  )
}
