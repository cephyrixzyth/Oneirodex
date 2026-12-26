import type { ReactNode } from 'react'
import './EmptyNote.css'

/**
 * The sentence a member page shows when it has nothing to list.
 *
 * `page` adds the side margin for pages that render it outside a padded
 * container (Favorites).
 */
export function EmptyNote({
  children,
  className = '',
  page = false,
  role,
}: {
  children: ReactNode
  className?: string
  page?: boolean
  role?: string
}) {
  return (
    <p
      className={`od-empty-note${page ? ' od-empty-note--page' : ''} ${className}`.trimEnd()}
      role={role}
    >
      {children}
    </p>
  )
}
