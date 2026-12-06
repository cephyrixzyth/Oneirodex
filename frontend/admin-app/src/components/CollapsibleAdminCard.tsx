import type { ReactNode } from 'react'

export function CollapsibleAdminCard({
  title,
  children,
  className = '',
}: {
  title: string
  children: ReactNode
  className?: string
}) {
  return (
    <details
      className={`od-admin-panel od-admin-panel--stacked od-admin-card-fold ${className}`}
      open
    >
      <summary className="od-admin-card-fold__summary">
        <h2 className="od-admin-panel-title">{title}</h2>
      </summary>
      <div className="od-admin-card-fold__body">{children}</div>
    </details>
  )
}
