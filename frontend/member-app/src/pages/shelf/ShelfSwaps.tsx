import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Button, useResource } from '@oneirodex/ui'
import { askForSwap, fetchSwaps, photoHref, type SwapCopy } from '../../api/copies'
import { EmptyNote } from '../../components/EmptyNote'
import { PageStatus } from '../../components/PageStatus'
import { copyParts } from '../../components/thingLabels'
import { showToast } from '../../utils/toast'

function Ask({ copy, onDone }: { copy: SwapCopy; onDone: (asked: boolean) => void }) {
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  async function ask(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await askForSwap(copy.id, message)
      showToast(`${copy.owner} has been told`, 'success')
      onDone(true)
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  return (
    <form className="od-swap__ask" onSubmit={(event) => void ask(event)}>
      <label>
        What do you offer?
        <input
          type="text"
          autoFocus
          maxLength={300}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
        />
      </label>
      <Button type="submit" variant="primary" disabled={busy}>
        Send
      </Button>
      <Button type="button" disabled={busy} onClick={() => onDone(false)}>
        Cancel
      </Button>
      <PageStatus inline error={error} />
    </form>
  )
}

function SwapRow({ copy }: { copy: SwapCopy }) {
  const [asking, setAsking] = useState(false)
  const [asked, setAsked] = useState(false)
  const name = [copy.game_name, copy.system].filter(Boolean).join(', ')
  return (
    <li className="od-thing-row">
      <div className="od-copy-row__words">
        <strong>
          {copy.game_uuid ? (
            <Link to={`/game_details/${encodeURIComponent(copy.game_uuid)}#copies`}>{name}</Link>
          ) : (
            name
          )}
        </strong>
        <span className="od-thing-row__lent">
          {[...copyParts(copy), copy.owner ? `from ${copy.owner}` : null]
            .filter(Boolean)
            .join(' · ')}
        </span>
        {copy.swap_note ? (
          <span className="od-thing-row__lent">Would like: {copy.swap_note}</span>
        ) : null}
        {copy.photos.length ? (
          <ul className="od-copy-photos">
            {copy.photos.map((photo, index) => (
              <li key={photo}>
                <a href={photoHref(copy.id, photo)} target="_blank" rel="noreferrer">
                  <img
                    src={photoHref(copy.id, photo)}
                    alt={`${copy.game_name}, photo ${index + 1}`}
                    loading="lazy"
                  />
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {copy.mine || asking ? null : (
        <Button type="button" disabled={asked} onClick={() => setAsking(true)}>
          {asked ? 'Asked' : 'I would like this'}
        </Button>
      )}
      {asking ? (
        <Ask
          copy={copy}
          onDone={(done) => {
            setAsking(false)
            setAsked(done || asked)
          }}
        />
      ) : null}
    </li>
  )
}

/** What the household would swap. */
export function ShelfSwaps() {
  const { data, loading, error, reload } = useResource(['swaps'], fetchSwaps)
  if (!data) {
    return (
      <PageStatus
        loading={loading}
        error={error}
        errorMessage="Unable to load the swap list."
        onRetry={reload}
      />
    )
  }
  const mine = data.filter((copy) => copy.mine)
  const others = data.filter((copy) => !copy.mine)
  return (
    <section className="od-myshelf-report">
      <div className="od-myshelf__bar">
        <p className="od-myshelf__quiet">
          To put a copy here, edit it and tick <em>On the swap list</em>.
        </p>
        {data.length ? (
          <Button type="button" onClick={() => window.print()}>
            Print or save as PDF
          </Button>
        ) : null}
      </div>
      <h2 className="od-myshelf__heading">From others</h2>
      {others.length ? (
        <ul className="od-thing-list">
          {others.map((copy) => (
            <SwapRow key={copy.id} copy={copy} />
          ))}
        </ul>
      ) : (
        <EmptyNote>Nobody else has something to swap right now.</EmptyNote>
      )}
      <h2 className="od-myshelf__heading">From you</h2>
      {mine.length ? (
        <ul className="od-thing-list">
          {mine.map((copy) => (
            <SwapRow key={copy.id} copy={copy} />
          ))}
        </ul>
      ) : (
        <EmptyNote>None of your copies are on the list.</EmptyNote>
      )}
    </section>
  )
}
