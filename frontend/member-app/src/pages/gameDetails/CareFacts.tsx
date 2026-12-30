import { tServer } from '@oneirodex/ui'
import { Link } from 'react-router-dom'

/** What the game contains, with this member's own warnings first, and its accessibility options. */
export function CareFacts({
  topics,
  features,
}: {
  topics?: { id: string; label: string; warn: boolean }[] | null
  features?: string[] | null
}) {
  const warned = topics?.filter((topic) => topic.warn) ?? []
  const others = topics?.filter((topic) => !topic.warn) ?? []
  return (
    <>
      {topics?.length ? (
        <>
          <dt>Contains</dt>
          <dd>
            {warned.map((topic) => (
              <span key={topic.id} className="od-details-page__compat" data-tier="bronze">
                Warning: {tServer(topic.label)}
              </span>
            ))}{' '}
            <span className="od-details-page__anticheat-note">
              {others.map((topic) => tServer(topic.label)).join(' · ')}
            </span>{' '}
            <Link to="/library-care">Choose warnings</Link>
          </dd>
        </>
      ) : null}
      {features?.length ? (
        <>
          <dt>Accessibility</dt>
          <dd>{features.map(tServer).join(' · ')}</dd>
        </>
      ) : null}
    </>
  )
}
