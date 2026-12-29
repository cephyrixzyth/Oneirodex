import { useState, type FormEvent } from 'react'
import { Button, useResource } from '@oneirodex/ui'
import {
  addSpend,
  deviceToday,
  fetchSpending,
  moneyText,
  removeSpend,
  sumsText,
} from '../../api/tracking'
import { useAction } from '../../pages/household/useAction'
import { formatLocaleDate } from '../../utils/formatLocaleDate'
import { PageStatus } from '../PageStatus'
import '../ThingFields.css'
import '../../pages/HouseholdPages.css'

/** Game page: what the member spent inside a game, and what an hour of it cost. */
export function SpendingPanel({ gameUuid }: { gameUuid: string }) {
  const { data, loading, error, reload } = useResource(['spending', gameUuid], ({ signal }) =>
    fetchSpending(gameUuid, { signal }),
  )
  const { busy, failure, run } = useAction(reload)
  const [draft, setDraft] = useState({
    spent_on: deviceToday(),
    amount: '',
    currency: '',
    what: '',
  })
  const [adding, setAdding] = useState(false)
  // The last one used is most likely the next one too.
  const currency = draft.currency || data?.with_copies[0]?.currency || ''

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (await run(() => addSpend(gameUuid, { ...draft, currency })))
      setDraft({ ...draft, amount: '', currency: '', what: '' })
  }

  return (
    <section id="spending">
      <h3 className="od-household__heading">Spent in this game</h3>
      <p className="od-household__quiet">
        Season passes, coins, add-ons and subscriptions. Only you see this.
      </p>
      <PageStatus inline loading={loading} error={error} onRetry={reload} />
      <PageStatus inline error={failure} />
      {data?.with_copies.length ? (
        <p>
          {data.spent.length ? `${sumsText(data.spent)} spent in the game. ` : ''}
          {sumsText(data.with_copies)}{' '}
          {sumsText(data.with_copies) === sumsText(data.spent) ? 'in all' : 'with your copies'}
          {data.an_hour
            ? `, which is ${moneyText(data.an_hour, data.with_copies[0]?.currency ?? null)} for each hour played`
            : ''}
          .
        </p>
      ) : null}
      {data?.spends.length ? (
        <ul className="od-thing-list">
          {data.spends.map((spend) => (
            <li key={spend.id} className="od-thing-row">
              <span>
                {moneyText(spend.amount, spend.currency)}
                {spend.what ? `, ${spend.what}` : ''}
                <span className="od-household__quiet">{formatLocaleDate(spend.spent_on)}</span>
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                aria-label={`Remove ${spend.what || moneyText(spend.amount, spend.currency)}`}
                onClick={() => void run(() => removeSpend(spend.id))}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {adding ? (
        <form className="od-thing-form" onSubmit={(event) => void submit(event)}>
          <label>
            Amount
            <input
              type="number"
              required
              min="0.01"
              step="0.01"
              value={draft.amount}
              onChange={(event) => setDraft({ ...draft, amount: event.target.value })}
            />
          </label>
          <label>
            Currency
            <input
              type="text"
              maxLength={3}
              placeholder="EUR"
              value={currency}
              onChange={(event) => setDraft({ ...draft, currency: event.target.value })}
            />
          </label>
          <label>
            On
            <input
              type="date"
              required
              max={deviceToday()}
              value={draft.spent_on}
              onChange={(event) => setDraft({ ...draft, spent_on: event.target.value })}
            />
          </label>
          <label>
            What for
            <input
              type="text"
              maxLength={120}
              placeholder="Season pass"
              value={draft.what}
              onChange={(event) => setDraft({ ...draft, what: event.target.value })}
            />
          </label>
          <div className="od-thing-form__wide od-thing-actions">
            <Button type="submit" variant="primary" disabled={busy}>
              Add
            </Button>
            <Button type="button" onClick={() => setAdding(false)}>
              Close
            </Button>
          </div>
        </form>
      ) : data ? (
        <Button type="button" size="sm" onClick={() => setAdding(true)}>
          Add a payment
        </Button>
      ) : null}
    </section>
  )
}
