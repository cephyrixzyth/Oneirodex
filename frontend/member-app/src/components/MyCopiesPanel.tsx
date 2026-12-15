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
import './MyCopiesPanel.css'

const CONDITIONS: Record<string, string> = {
  sealed: 'Sealed',
  mint: 'Mint',
  good: 'Good',
  fair: 'Fair',
  poor: 'Poor',
}
const COMPLETENESS: Record<string, string> = {
  cib: 'Complete in box',
  boxed: 'Boxed, no manual',
  loose: 'Loose',
  manual: 'Manual only',
}
const EMPTY: CopyFields = { kind: 'physical' }

function summary(copy: GameCopy) {
  const parts = [
    copy.kind === 'digital' ? 'Digital' : 'Physical',
    copy.edition,
    copy.region,
    copy.completeness ? COMPLETENESS[copy.completeness] || copy.completeness : null,
    copy.condition ? CONDITIONS[copy.condition] || copy.condition : null,
    copy.price_paid ? `${copy.price_paid}${copy.currency ? ` ${copy.currency}` : ''}` : null,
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
        <ul className="od-my-copies__list">
          {copies.map((copy) => (
            <li key={copy.id} className="od-my-copies__row">
              <div>
                <strong>{summary(copy)}</strong>
                {copy.lent_to ? (
                  <span className="od-my-copies__lent">
                    Lent to {copy.lent_to}
                    {copy.lent_on ? ` since ${copy.lent_on}` : ''}
                  </span>
                ) : null}
                {copy.notes ? <p className="od-details-page__muted">{copy.notes}</p> : null}
              </div>
              <div className="od-my-copies__actions">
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
        <form className="od-my-copies__form" onSubmit={(event) => void save(event)}>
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
              value={text('edition')}
              maxLength={120}
              onChange={(e) => field('edition', e.target.value)}
            />
          </label>
          <label>
            Region
            <input
              value={text('region')}
              maxLength={32}
              onChange={(e) => field('region', e.target.value)}
            />
          </label>
          <label>
            Condition
            <select value={text('condition')} onChange={(e) => field('condition', e.target.value)}>
              <option value="">Not recorded</option>
              {Object.entries(CONDITIONS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            In the box
            <select
              value={text('completeness')}
              onChange={(e) => field('completeness', e.target.value)}
            >
              <option value="">Not recorded</option>
              {Object.entries(COMPLETENESS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Price paid
            <input
              inputMode="decimal"
              value={text('price_paid')}
              onChange={(e) => field('price_paid', e.target.value)}
            />
          </label>
          <label>
            Currency
            <input
              value={text('currency')}
              maxLength={3}
              onChange={(e) => field('currency', e.target.value)}
            />
          </label>
          <label>
            Acquired on
            <input
              type="date"
              value={text('acquired_on')}
              onChange={(e) => field('acquired_on', e.target.value)}
            />
          </label>
          <label>
            Where it lives
            <input
              value={text('location')}
              maxLength={120}
              onChange={(e) => field('location', e.target.value)}
            />
          </label>
          <label>
            Lent to
            <input
              value={text('lent_to')}
              maxLength={120}
              onChange={(e) => field('lent_to', e.target.value)}
            />
          </label>
          <label>
            Lent on
            <input
              type="date"
              value={text('lent_on')}
              onChange={(e) => field('lent_on', e.target.value)}
            />
          </label>
          <label className="od-my-copies__notes">
            Notes
            <textarea
              value={text('notes')}
              maxLength={2000}
              onChange={(e) => field('notes', e.target.value)}
            />
          </label>
          <div className="od-my-copies__actions">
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
