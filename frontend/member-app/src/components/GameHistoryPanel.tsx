import { useEffect, useState } from 'react'
import { PageStatus } from '@oneirodex/ui'
import { fetchGameHistory, type HistoryEvent } from '../api/history'
import './GameHistoryPanel.css'

const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

function yearOf(iso: string) {
  return new Date(iso).getFullYear()
}

/**
 * A game's history, newest first: when it came out and arrived, its update
 * and extra files, and this member's own downloads, plays, saves and copies.
 */
export function GameHistoryPanel({ gameUuid }: { gameUuid: string }) {
  const [events, setEvents] = useState<HistoryEvent[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [mineOnly, setMineOnly] = useState(false)

  useEffect(() => {
    let live = true
    setEvents(null)
    setError(null)
    fetchGameHistory(gameUuid)
      .then((rows) => {
        if (live) setEvents(rows)
      })
      .catch((cause) => {
        if (live) setError(cause)
      })
    return () => {
      live = false
    }
  }, [gameUuid])

  const shown = (events || []).filter((event) => !mineOnly || event.mine)
  let lastYear: number | null = null

  return (
    <section className="od-history" aria-label="Game history">
      <PageStatus
        loading={events === null && !error}
        loadingMessage="Loading history…"
        error={error}
        errorMessage="Could not load this game's history."
      />
      {events && events.length ? (
        <label className="od-history__filter">
          <input
            type="checkbox"
            checked={mineOnly}
            onChange={(event) => setMineOnly(event.target.checked)}
          />
          Only my activity
        </label>
      ) : null}
      {events && !shown.length ? <p className="od-history__empty">Nothing here yet.</p> : null}
      {shown.length ? (
        <ol className="od-history__list">
          {shown.map((event, index) => {
            const year = yearOf(event.at)
            const header = year !== lastYear ? year : null
            lastYear = year
            return (
              <li
                key={`${event.kind}-${event.at}-${index}`}
                className="od-history__item"
                data-kind={event.kind}
                data-mine={event.mine ? 'true' : undefined}
              >
                {header !== null ? <h3 className="od-history__year">{header}</h3> : null}
                <time className="od-history__when" dateTime={event.at}>
                  {DATE.format(new Date(event.at))}
                </time>
                <span className="od-history__title">{event.title}</span>
                {event.detail ? <span className="od-history__detail">{event.detail}</span> : null}
              </li>
            )
          })}
        </ol>
      ) : null}
    </section>
  )
}
