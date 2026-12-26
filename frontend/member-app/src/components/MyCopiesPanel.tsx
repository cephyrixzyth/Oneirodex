import { useEffect, useState, type FormEvent } from 'react'
import { Button, confirmAction } from '@oneirodex/ui'
import {
  addCopy,
  listCopies,
  removeCopy,
  updateCopy,
  type CopyFields,
  type GameCopy,
} from '../api/copies'
import { PageStatus } from './PageStatus'
import { showToast } from '../utils/toast'
import { ConditionField, OptionSelect, ThingFields } from './ThingFields'
import { COMPLETENESS, CONDITIONS, money } from './thingLabels'

const EMPTY: CopyFields = { kind: 'physical' }

function summary(copy: GameCopy) {
  const parts = [
    copy.kind === 'digital' ? 'Digital' : 'Physical',
    copy.edition,
    copy.region,
    copy.completeness ? COMPLETENESS[copy.completeness] || copy.completeness : null,
    copy.condition ? CONDITIONS[copy.condition] || copy.condition : null,
    copy.value_now
      ? `worth ${money(copy.value_now, copy.currency)}`
      : money(copy.price_paid, copy.currency),
    copy.location ? `at ${copy.location}` : null,
  ]
  return parts.filter(Boolean).join(' · ')
}

/** INSP-18: this member's own copies of the game. Nobody else sees them. */
export function MyCopiesPanel({ gameUuid }: { gameUuid: string }) {
  const [copies, setCopies] = useState<GameCopy[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [editing, setEditing] = useState<number | 'new' | null>(null)
  const [draft, setDraft] = useState<CopyFields>(EMPTY)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    listCopies(gameUuid)
      .then((rows) => live && setCopies(rows))
      .catch((err) => live && setError(err))
    return () => {
      live = false
    }
  }, [gameUuid])

  function field<K extends keyof CopyFields>(key: K, value: CopyFields[K]) {
    setDraft((current) => ({ ...current, [key]: value === '' ? null : value }))
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (editing === 'new') {
        const row = await addCopy(gameUuid, draft)
        setCopies((rows) => [...(rows || []), row])
      } else if (typeof editing === 'number') {
        const row = await updateCopy(gameUuid, editing, draft)
        setCopies((rows) => (rows || []).map((item) => (item.id === row.id ? row : item)))
      }
      setEditing(null)
      showToast('Copy saved', 'success')
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  async function remove(copy: GameCopy) {
    const confirmed = await confirmAction({
      title: 'Remove this copy record?',
      body: [summary(copy), 'Its notes, price and lending details go with it.'],
      confirmLabel: 'Remove copy',
    })
    if (!confirmed) return
    setBusy(true)
    setError(null)
    try {
      await removeCopy(gameUuid, copy.id)
      setCopies((rows) => (rows || []).filter((item) => item.id !== copy.id))
      // The form may be open on the copy that just went away.
      setEditing((current) => (current === copy.id ? null : current))
      showToast('Copy removed', 'success')
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const text = (key: keyof CopyFields) => (draft[key] as string | null | undefined) ?? ''

  return (
    <section className="od-details-page__section od-my-copies" id="copies">
      <h2>My copies</h2>
      <p className="od-details-page__muted">
        Only you can see these: condition, what came in the box, what you paid, where it lives and
        who borrowed it.
      </p>
      <PageStatus loading={copies === null && !error} error={error} />
      {copies?.length ? (
        <ul className="od-thing-list">
          {copies.map((copy) => (
            <li key={copy.id} className="od-thing-row">
              <div>
                <strong>{summary(copy)}</strong>
                {copy.lent_to ? (
                  <span className="od-thing-row__lent">
                    Lent to {copy.lent_to}
                    {copy.lent_on ? ` since ${copy.lent_on}` : ''}
                  </span>
                ) : null}
                {copy.notes ? <p className="od-details-page__muted">{copy.notes}</p> : null}
              </div>
              <div className="od-thing-actions">
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setDraft(copy)
                    setEditing(copy.id)
                  }}
                >
                  Edit
                </Button>
                <Button type="button" disabled={busy} onClick={() => void remove(copy)}>
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : copies ? (
        <p className="od-details-page__muted">You have not recorded a copy of this game.</p>
      ) : null}
      {editing === null ? (
        <Button
          type="button"
          onClick={() => {
            setDraft(EMPTY)
            setEditing('new')
          }}
        >
          Add a copy
        </Button>
      ) : (
        <form className="od-thing-form" onSubmit={(event) => void save(event)}>
          <label>
            Kind
            <select
              value={draft.kind || 'physical'}
              onChange={(e) => field('kind', e.target.value as 'physical')}
            >
              <option value="physical">Physical</option>
              <option value="digital">Digital</option>
            </select>
          </label>
          <label>
            Edition
            <input
              type="text"
              value={text('edition')}
              maxLength={120}
              onChange={(e) => field('edition', e.target.value)}
            />
          </label>
          <label>
            Region
            <input
              type="text"
              value={text('region')}
              maxLength={32}
              onChange={(e) => field('region', e.target.value)}
            />
          </label>
          <ConditionField draft={draft} onField={field} />
          <OptionSelect
            label="In the box"
            value={text('completeness')}
            options={COMPLETENESS}
            onChange={(value) => field('completeness', value)}
          />
          <ThingFields draft={draft} onField={field} />
          <div className="od-thing-actions">
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save copy'}
            </Button>
            <Button type="button" disabled={busy} onClick={() => setEditing(null)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </section>
  )
}
