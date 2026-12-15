import type { ReactNode } from 'react'

/**
 * A titled admin card the operator can fold (UID-236). Open by default; the
 * heading stays an h2 so page outlines and heading queries are unchanged.
 * `id` and `headingId` keep existing anchors and aria-labelledby targets.
 */
export function CollapsibleAdminCard({
  title,
  children,
  className = '',
  id,
  headingId,
  headingClassName = 'od-admin-panel-title',
}: {
  title: ReactNode
  children: ReactNode
  className?: string
  id?: string
  headingId?: string
  headingClassName?: string
}) {
  return (
    <details
      id={id}
      className={`od-admin-panel od-admin-panel--stacked od-admin-card-fold ${className}`.trim()}
      open
    >
      <summary className="od-admin-card-fold__summary">
        <h2 id={headingId} className={headingClassName}>
          {title}
        </h2>
      </summary>
      <div className="od-admin-card-fold__body">{children}</div>
    </details>
  )
}
