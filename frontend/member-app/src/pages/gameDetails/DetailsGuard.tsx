import { useState } from 'react'
import { Button, useResource } from '@oneirodex/ui'
import { fetchDetailsHistory, lockField, undoChange, type FieldChange } from '../../api/libraryCare'
import { EmptyNote } from '../../components/EmptyNote'
import { PageStatus } from '../../components/PageStatus'
import { useAction } from '../household/useAction'
import '../../components/ThingFields.css'
import '../HouseholdPages.css'

const WHEN = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function short(value: FieldChange['old']) {
  const text = Array.isArray(value) ? value.join(', ') : value
  if (!text) return 'nothing'
  return `“${text.length > 120 ? `${text.slice(0, 120)}…` : text}”`
}

/** For librarians: which details scans may not change, where each came from, and undo. */
export function DetailsGuard({ gameUuid }: { gameUuid: string }) {
  const { data, loading, error, reload } = useResource(['details-history', gameUuid], (options) =>
    fetchDetailsHistory(gameUuid, options),
  )
  const { busy, failure, run } = useAction(reload)
  // Shown while it is being saved, so the tick does not jump back.
  const [saving, setSaving] = useState<{ field: string; locked: boolean } | null>(null)

  async function lock(field: string, locked: boolean) {
    setSaving({ field, locked })
    await run(() => lockField(gameUuid, field, locked))
    setSaving(null)
  }

  return (
    <section className="od-household" aria-labelledby="od-details-guard">
      <h3 id="od-details-guard" className="od-household__heading">
        Changes to the details
      </h3>
      <PageStatus
        inline
        loading={loading}
        error={error}
        errorMessage="Unable to load the changes."
      />
      {data ? (
        <>
          <fieldset className="od-household__people" disabled={busy}>
            <legend>
              Locked details stay as they are when a scan or another source brings new ones. You can
              still edit them yourself.
            </legend>
            <div className="od-household__ticks">
              {data.fields.map(({ field, label, locked, from }) => (
                <label key={field} title={from ? `Last changed by ${from}` : undefined}>
                  <input
                    type="checkbox"
                    checked={saving?.field === field ? saving.locked : locked}
                    onChange={(event) => void lock(field, event.target.checked)}
                  />
                  Lock {label.toLowerCase()}
                </label>
              ))}
            </div>
          </fieldset>
          <PageStatus inline error={failure} />
          {data.changes.length ? (
            <ul className="od-thing-list">
              {data.changes.map((change) => (
                <li key={change.id} className="od-thing-row">
                  <span>
                    {change.label}: {short(change.old)} became {short(change.new)}
                    <span className="od-household__quiet">
                      {change.by}, {WHEN.format(new Date(change.at))}
                    </span>
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    aria-label={`Put back the ${change.label.toLowerCase()} from before ${WHEN.format(new Date(change.at))}`}
                    onClick={() => void run(() => undoChange(gameUuid, change.id))}
                  >
                    Put back
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyNote>No changes yet. They are kept from now on.</EmptyNote>
          )}
        </>
      ) : null}
    </section>
  )
}
