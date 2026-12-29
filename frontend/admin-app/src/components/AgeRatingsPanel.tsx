import { useEffect, useRef, useState } from 'react'
import { Button, PageStatus } from '@oneirodex/ui'
import { getJson, postJson } from '../api/adminApi'

type Status = { rated: number; unrated: number; unchecked: number }
type Backfill = {
  checked: number
  rated: number
  failed: number
  remaining: number
  status: Status
}

const ENDPOINT = '/api/library_tools/age_ratings'

/**
 * INSP-17: fetch IGDB age ratings for games matched before ratings were
 * collected. Child accounts with an age limit use them.
 */
export function AgeRatingsPanel() {
  const [status, setStatus] = useState<Status | null>(null)
  const [last, setLast] = useState<Backfill | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  // Fetching everything is a run of 50-game requests; this asks it to end
  // after the request in flight.
  const [running, setRunning] = useState(false)
  const stop = useRef(false)

  useEffect(() => {
    let live = true
    getJson(ENDPOINT)
      .then((data) => {
        if (live) setStatus((data?.status as Status) ?? null)
      })
      .catch((cause) => {
        if (live) setError(cause)
      })
    return () => {
      live = false
    }
  }, [])

  async function fetchNext() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const data = (await postJson(ENDPOINT, { limit: 50 })) as Backfill
      setLast(data)
      setStatus(data.status)
    } catch (cause) {
      setError(cause)
    } finally {
      setBusy(false)
    }
  }

  async function fetchAll() {
    if (busy) return
    stop.current = false
    setBusy(true)
    setRunning(true)
    setError(null)
    try {
      for (;;) {
        const data = (await postJson(ENDPOINT, { limit: 50 })) as Backfill
        setLast(data)
        setStatus(data.status)
        // Stop on an IGDB failure, when nothing is left, or when a batch
        // checked nothing (so a stuck row can never loop forever).
        if (stop.current || data.failed || data.remaining === 0 || data.checked === 0) break
      }
    } catch (cause) {
      setError(cause)
    } finally {
      setBusy(false)
      setRunning(false)
    }
  }
  return (
    <section className="od-admin-panel od-admin-panel--stacked" aria-labelledby="od-age-ratings">
      <h3 id="od-age-ratings" className="od-admin-panel-title">
        Age ratings
      </h3>
      <p className="od-admin-lede">
        New matches get their PEGI, ESRB and other age ratings, and what they are for, from IGDB
        automatically. Games matched earlier can fetch theirs here, 50 at a time. Set a child&apos;s
        age limit under Users.
      </p>
      <PageStatus error={error} errorMessage="Could not load age ratings." />
      {status ? (
        <p>
          {status.rated} rated · {status.unrated} with no rating on IGDB · {status.unchecked} not
          checked yet
        </p>
      ) : null}
      {last ? (
        <p className="od-admin-lede">
          {last.failed
            ? 'IGDB could not be reached; check the IGDB credentials and try again.'
            : `Checked ${last.checked}, ${last.rated} had a rating.`}
        </p>
      ) : null}
      <div className="od-admin-actions">
        <Button
          type="button"
          onClick={() => void fetchNext()}
          disabled={busy || status?.unchecked === 0}
        >
          {busy && !running ? 'Fetching…' : 'Fetch next 50'}
        </Button>
        {running ? (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              stop.current = true
            }}
          >
            Stop after this batch
          </Button>
        ) : (
          <Button
            type="button"
            variant="secondary"
            onClick={() => void fetchAll()}
            disabled={busy || !status || status.unchecked === 0}
          >
            Fetch all remaining
          </Button>
        )}
      </div>
      {running && status ? (
        <PageStatus announcement="status" className="od-admin-lede">
          Fetching… {status.unchecked} left. You can leave this page; fetching stops and picks up
          where it left off.
        </PageStatus>
      ) : null}
    </section>
  )
}
