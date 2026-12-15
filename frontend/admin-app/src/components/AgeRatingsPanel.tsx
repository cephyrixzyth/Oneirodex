import { useEffect, useState } from 'react'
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

  return (
    <section className="od-admin-panel od-admin-panel--stacked" aria-labelledby="od-age-ratings">
      <h3 id="od-age-ratings" className="od-admin-panel-title">
        Age ratings
      </h3>
      <p className="od-admin-lede">
        New matches get their PEGI, ESRB and other age ratings from IGDB automatically. Games
        matched earlier can fetch theirs here, 50 at a time. Set a child&apos;s age limit under
        Users.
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
      <Button
        type="button"
        onClick={() => void fetchNext()}
        disabled={busy || status?.unchecked === 0}
      >
        {busy ? 'Fetching…' : 'Fetch next 50'}
      </Button>
    </section>
  )
}
