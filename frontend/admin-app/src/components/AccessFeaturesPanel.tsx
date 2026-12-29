import { Button, PageStatus, useResource } from '@oneirodex/ui'
import { useState } from 'react'
import { getJson, postJson } from '../api/adminApi'

const ENDPOINT = '/api/library_tools/access_features'

/** Ask Steam for the accessibility options of games matched before they were collected. */
export function AccessFeaturesPanel() {
  const { data, loading, error, reload } = useResource<{ known: number; unchecked: number }>(
    ['access-features'],
    () => getJson(ENDPOINT),
  )
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<unknown>(null)
  const [last, setLast] = useState<{ checked: number; failed: number } | null>(null)

  async function fetchNext() {
    setBusy(true)
    setFailure(null)
    try {
      setLast(await postJson(ENDPOINT, { limit: 25 }))
      await reload()
    } catch (cause) {
      setFailure(cause)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="od-admin-panel od-admin-panel--stacked" aria-labelledby="od-access-options">
      <h3 id="od-access-options" className="od-admin-panel-title">
        Accessibility options
      </h3>
      <p className="od-admin-lede">
        Subtitles, text size, adjustable difficulty and more, as the makers list them on Steam.
        Games with a Steam ID get them when they are matched. Games matched earlier can fetch theirs
        here, 25 at a time. Members filter the catalog by them.
      </p>
      <PageStatus
        loading={loading}
        error={failure || error}
        errorMessage="Could not load accessibility options."
      />
      {data ? (
        <p>
          {data.known} checked · {data.unchecked} not checked yet
        </p>
      ) : null}
      {last ? (
        <p className="od-admin-lede">
          Checked {last.checked}.{last.failed ? ` Steam had nothing on ${last.failed}.` : ''}
        </p>
      ) : null}
      <div className="od-admin-actions">
        <Button
          type="button"
          onClick={() => void fetchNext()}
          disabled={busy || !data || data.unchecked === 0}
        >
          {busy ? 'Fetching…' : 'Fetch next 25'}
        </Button>
      </div>
    </section>
  )
}
