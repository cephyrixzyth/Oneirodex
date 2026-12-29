import { useState, type FormEvent } from 'react'
import { Button, useResource } from '@oneirodex/ui'
import {
  addNightItem,
  fetchNightItems,
  moneyText,
  removeNightItem,
  takeNightItem,
  type NightItem,
} from '../../api/tracking'
import { useAction } from '../../pages/household/useAction'
import { EmptyNote } from '../EmptyNote'
import { PageStatus } from '../PageStatus'

/** Game night: who brings what, what it cost, and who gives how much to whom. */
export function NightNeeds({
  nightId,
  open,
  hosting,
}: {
  nightId: number
  /** Not cancelled and not over. Costs can still be written down afterwards. */
  open: boolean
  hosting: boolean
}) {
  const { data, loading, error, reload } = useResource(
    ['night-items', nightId],
    ({ signal }) => fetchNightItems(nightId, { signal }),
    { refetchInterval: 20000 },
  )
  const { busy, failure, run } = useAction(reload)
  const [bring, setBring] = useState('')
  const [cost, setCost] = useState({ text: '', amount: '', currency: '' })
  const currency = cost.currency || data?.costs.at(-1)?.currency || ''

  async function addBring(event: FormEvent) {
    event.preventDefault()
    if (await run(() => addNightItem(nightId, { text: bring }))) setBring('')
  }

  async function addCost(event: FormEvent) {
    event.preventDefault()
    if (await run(() => addNightItem(nightId, { ...cost, currency })))
      setCost({ text: '', amount: '', currency })
  }

  const remove = (item: NightItem) =>
    item.mine || hosting || !item.who ? (
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={busy}
        aria-label={`Remove ${item.text}`}
        onClick={() => void run(() => removeNightItem(nightId, item.id))}
      >
        Remove
      </Button>
    ) : null

  return (
    <>
      <h3 className="od-household__heading">What to bring</h3>
      <PageStatus inline loading={loading} error={error} onRetry={reload} />
      <PageStatus inline error={failure} />
      {data && !data.bring.length ? <EmptyNote>Nothing on the list.</EmptyNote> : null}
      {data?.bring.length ? (
        <ul className="od-thing-list">
          {data.bring.map((item) => (
            <li key={item.id} className="od-thing-row">
              <span>
                {item.text}
                <span className="od-household__quiet">
                  {item.mine
                    ? 'You bring this'
                    : item.who
                      ? `${item.who} brings this`
                      : 'Nobody yet'}
                </span>
              </span>
              <span className="od-thing-actions">
                {item.mine || !item.who ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    aria-label={`${item.mine ? 'Not me' : 'I bring this'}: ${item.text}`}
                    onClick={() => void run(() => takeNightItem(nightId, item.id, !item.mine))}
                  >
                    {item.mine ? 'Not me' : 'I bring this'}
                  </Button>
                ) : null}
                {remove(item)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {data && open ? (
        <form className="od-thing-actions od-field-row" onSubmit={(event) => void addBring(event)}>
          <input
            type="text"
            required
            maxLength={120}
            aria-label="Something to bring"
            placeholder="Crisps, a fourth controller"
            value={bring}
            onChange={(event) => setBring(event.target.value)}
          />
          <Button type="submit" size="sm" disabled={busy}>
            Put on the list
          </Button>
        </form>
      ) : null}
      <h3 className="od-household__heading">Shared costs</h3>
      {data?.costs.length ? (
        <ul className="od-thing-list">
          {data.costs.map((item) => (
            <li key={item.id} className="od-thing-row">
              <span>
                {item.text}: {moneyText(item.amount, item.currency)}
                <span className="od-household__quiet">
                  {item.mine ? 'You paid' : `${item.who ?? 'Someone who left'} paid`}
                </span>
              </span>
              {remove(item)}
            </li>
          ))}
        </ul>
      ) : null}
      {data?.sums.map((sum) => (
        <div key={sum.currency ?? ''}>
          <p>
            {moneyText(sum.total, sum.currency)}
            {data.sharing > 1
              ? `, shared by the ${data.sharing} who said yes.`
              : '. It is shared once more people say yes.'}
          </p>
          {sum.moves.length ? (
            <ul>
              {sum.moves.map((move) => (
                <li key={`${move.from}-${move.to}`}>
                  {move.from} gives {move.to} {moneyText(move.amount, sum.currency)}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ))}
      {data ? (
        <form className="od-thing-form" onSubmit={(event) => void addCost(event)}>
          <label>
            I paid for
            <input
              type="text"
              required
              maxLength={120}
              placeholder="Pizza"
              value={cost.text}
              onChange={(event) => setCost({ ...cost, text: event.target.value })}
            />
          </label>
          <label>
            Amount
            <input
              type="number"
              required
              min="0.01"
              step="0.01"
              value={cost.amount}
              onChange={(event) => setCost({ ...cost, amount: event.target.value })}
            />
          </label>
          <label>
            Currency
            <input
              type="text"
              maxLength={3}
              placeholder="EUR"
              value={currency}
              onChange={(event) => setCost({ ...cost, currency: event.target.value })}
            />
          </label>
          <div className="od-thing-form__wide">
            <Button type="submit" size="sm" disabled={busy}>
              Add the cost
            </Button>
          </div>
        </form>
      ) : null}
    </>
  )
}
