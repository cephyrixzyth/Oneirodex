import { Link } from 'react-router-dom'
import { formatLocaleDate } from '../../utils/formatLocaleDate'

export interface UpcomingRelease {
  igdb_id?: number | string | null
  slug?: string | null
  name?: string | null
  first_release_date?: string | null
}

/** The next few releases; null while they load. */
export function UpdatesCalendarPanel({ items }: { items: UpcomingRelease[] | null }) {
  return (
    <section className="od-updates__calendar" aria-labelledby="updates-calendar-heading">
      {/* Same head as Search stores and the inbox — it was the one section
            with its own heading markup, so its title sat on a different
            baseline and its link on a different line from the controls the
            other two put there. */}
      <div className="od-updates__section-head">
        <h2 id="updates-calendar-heading">Upcoming releases</h2>
        <Link className="od-updates__calendar-link" to="/calendar">
          Open calendar
        </Link>
      </div>
      {items === null ? <p className="od-updates__calendar-empty">Loading releases…</p> : null}
      {items && items.length === 0 ? (
        <p className="od-updates__calendar-empty">
          No upcoming releases in the next window.{' '}
          <Link to="/calendar">Browse the full calendar</Link>
        </p>
      ) : null}
      {items && items.length > 0 ? (
        <ul className="od-updates__calendar-list">
          {items.map((item, index) => (
            <li
              key={`${item.igdb_id || item.slug || item.name}-${item.first_release_date || index}`}
            >
              <time dateTime={item.first_release_date || undefined}>
                {formatLocaleDate(item.first_release_date, { fallback: 'TBA' })}
              </time>
              <span>{item.name || 'Untitled'}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
