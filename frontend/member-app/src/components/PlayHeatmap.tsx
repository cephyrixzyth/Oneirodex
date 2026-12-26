import { useEffect, useMemo, useState } from 'react'
import { Button, confirmAction } from '@oneirodex/ui'
import {
  fetchPlayHeatmap,
  fetchRecentSessions,
  removeLoggedPlay,
  saveSessionNote,
  type PlayHeatmap as Heatmap,
  type RecentSession,
} from '../api/playtime'
import { PageStatus } from './PageStatus'
import './PlayHeatmap.css'

const DAY_MS = 86_400_000

function level(seconds: number) {
  if (!seconds) return 0
  if (seconds < 30 * 60) return 1
  if (seconds < 90 * 60) return 2
  if (seconds < 180 * 60) return 3
  return 4
}

function hours(seconds: number) {
  const minutes = Math.round(seconds / 60)
  return minutes < 60 ? `${minutes} min` : `${(minutes / 60).toFixed(1)} h`
}

/**
 * The local calendar day of a server timestamp, as YYYY-MM-DD, so the list
 * agrees with the calendar above. Timestamps without a zone are UTC.
 */
export function localDay(stamp: string | null | undefined): string {
  if (!stamp) return ''
  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/.test(stamp) ? stamp : `${stamp}Z`
  const date = new Date(zoned)
  if (Number.isNaN(date.getTime())) return stamp.slice(0, 10)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Week columns from the first Sunday on or before start, one cell per day. */
export function heatmapWeeks(start: string, end: string): string[][] {
  const first = new Date(`${start}T00:00:00Z`)
  const last = new Date(`${end}T00:00:00Z`)
  const cursor = new Date(first.getTime() - first.getUTCDay() * DAY_MS)
  const weeks: string[][] = []
  while (cursor <= last) {
    const week: string[] = []
    for (let day = 0; day < 7; day += 1) {
      week.push(cursor.toISOString().slice(0, 10))
      cursor.setTime(cursor.getTime() + DAY_MS)
    }
    weeks.push(week)
  }
  return weeks
}

/** INSP-19: a year of play as a calendar, plus notes on recent sessions. */
export function PlayHeatmap({ onChanged }: { onChanged?: () => void } = {}) {
  const [heat, setHeat] = useState<Heatmap | null>(null)
  const [sessions, setSessions] = useState<RecentSession[]>([])
  const [error, setError] = useState<unknown>(null)
  const [noteFor, setNoteFor] = useState<number | null>(null)
  const [noteText, setNoteText] = useState('')
  const [savingNote, setSavingNote] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      fetchPlayHeatmap({ signal: controller.signal }),
      fetchRecentSessions({ signal: controller.signal }),
    ])
      .then(([map, recent]) => {
        setHeat(map)
        setSessions(recent)
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err)
      })
    return () => controller.abort()
  }, [])

  const weeks = useMemo(() => (heat ? heatmapWeeks(heat.start, heat.end) : []), [heat])

  async function saveNote(id: number) {
    setSavingNote(true)
    try {
      const row = await saveSessionNote(id, noteText)
      setSessions((rows) =>
        rows.map((item) => (item.id === id ? { ...item, note: row.note } : item)),
      )
      setNoteFor(null)
    } catch (err) {
      setError(err)
    } finally {
      setSavingNote(false)
    }
  }

  async function removeLogged(row: RecentSession) {
    const confirmed = await confirmAction({
      title: 'Remove this logged session?',
      body: `${hours(row.duration_seconds)} of ${row.game_name} is taken off your play time.`,
      confirmLabel: 'Remove session',
    })
    if (!confirmed) return
    try {
      await removeLoggedPlay(row.id)
      setSessions((rows) => rows.filter((item) => item.id !== row.id))
      onChanged?.()
      setHeat(await fetchPlayHeatmap())
    } catch (err) {
      setError(err)
    }
  }

  return (
    <section className="od-play-heatmap" aria-labelledby="play-heatmap-heading">
      <div className="od-playtime__section-head">
        <h2 id="play-heatmap-heading">Play calendar</h2>
        {heat ? (
          <span className="od-playtime__count">
            {heat.active_days} days played · streak {heat.current_streak} · best{' '}
            {heat.longest_streak}
          </span>
        ) : null}
      </div>
      <PageStatus loading={!heat && !error} error={error} />
      {heat ? (
        <div
          className="od-play-heatmap__grid"
          role="grid"
          aria-label="Minutes played per day over the last year"
        >
          {weeks.map((week) => (
            <div key={week[0]} className="od-play-heatmap__week" role="row">
              {week.map((day) => {
                const seconds = heat.days[day] || 0
                const outside = day < heat.start || day > heat.end
                return (
                  <span
                    key={day}
                    role="gridcell"
                    className={`od-play-heatmap__day od-play-heatmap__day--${outside ? 'out' : level(seconds)}`}
                    title={outside ? undefined : `${day}: ${seconds ? hours(seconds) : 'no play'}`}
                    aria-label={
                      outside ? undefined : `${day}: ${seconds ? hours(seconds) : 'no play'}`
                    }
                  />
                )
              })}
            </div>
          ))}
        </div>
      ) : null}
      {sessions.length ? (
        <>
          <h3 className="od-play-heatmap__subhead">Recent sessions</h3>
          <ul className="od-playtime__list">
            {sessions.map((row) => (
              <li key={row.id} className="od-playtime__row">
                <a className="od-playtime__title-link" href={`/game_details/${row.game_uuid}`}>
                  <strong>{row.game_name}</strong>
                </a>
                <span className="od-playtime__meta">
                  {localDay(row.started_at)} · {hours(row.duration_seconds)}
                  {row.client === 'manual' ? ' · logged by hand' : ''}
                  {row.note ? ` · ${row.note}` : ''}
                </span>
                {noteFor === row.id ? (
                  <span className="od-play-heatmap__note">
                    <input
                      aria-label={`Note for ${row.game_name}`}
                      value={noteText}
                      maxLength={1000}
                      autoFocus
                      onChange={(event) => setNoteText(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') setNoteFor(null)
                        else if (event.key === 'Enter' && !savingNote) void saveNote(row.id)
                      }}
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={savingNote}
                      onClick={() => void saveNote(row.id)}
                    >
                      Save note
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={savingNote}
                      onClick={() => setNoteFor(null)}
                    >
                      Cancel
                    </Button>
                  </span>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setNoteFor(row.id)
                      setNoteText(row.note || '')
                    }}
                  >
                    {row.note ? 'Edit note' : 'Add note'}
                  </Button>
                )}
                {row.client === 'manual' ? (
                  <Button
                    type="button"
                    size="sm"
                    aria-label={`Remove logged session of ${row.game_name}`}
                    onClick={() => void removeLogged(row)}
                  >
                    Remove
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  )
}
