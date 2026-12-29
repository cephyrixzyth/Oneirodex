import { useState } from 'react'
import { useResource } from '@oneirodex/ui'
import { fetchContentWarnings, saveContentWarnings } from '../../api/libraryCare'
import { PageStatus } from '../../components/PageStatus'
import { useAction } from '../household/useAction'

/** Which topics this member wants pointed out on a game's page. */
export function ContentWarnings() {
  const { data, loading, error, reload } = useResource(['content-warnings'], fetchContentWarnings)
  const { busy, failure, run } = useAction(reload)
  // Shown while it is being saved, so the tick does not jump back.
  const [saving, setSaving] = useState<string[] | null>(null)
  const chosen = saving ?? data?.chosen ?? []

  async function save(topics: string[]) {
    setSaving(topics)
    await run(() => saveContentWarnings(topics))
    setSaving(null)
  }

  return (
    <section className="od-household__card" aria-labelledby="od-care-warnings">
      <h2 id="od-care-warnings" className="od-household__heading">
        Content warnings
      </h2>
      <PageStatus
        inline
        loading={loading}
        error={error}
        errorMessage="Unable to load the topics."
      />
      {data ? (
        <fieldset className="od-household__people" disabled={busy}>
          <legend>
            Tell me before I play a game with any of these. Only you see your choice. The topics
            come from age rating boards and Steam, so a game without any may simply not be rated.
          </legend>
          <div className="od-household__ticks">
            {data.topics.map(({ id, label }) => (
              <label key={id}>
                <input
                  type="checkbox"
                  checked={chosen.includes(id)}
                  onChange={(event) =>
                    void save(
                      event.target.checked
                        ? [...chosen, id]
                        : chosen.filter((topic) => topic !== id),
                    )
                  }
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <PageStatus inline error={failure} />
    </section>
  )
}
