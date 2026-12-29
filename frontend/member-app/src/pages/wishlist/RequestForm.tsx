import { useId, useState, type FormEvent } from 'react'
import { Button, useResource, useResourceMutation } from '@oneirodex/ui'
import { createRequest, fetchRequestOptions } from '../../api/wishlist'
import { PageStatus } from '../../components/PageStatus'
import { formatLocaleDate } from '../../utils/formatLocaleDate'

export const WISHLIST_QUERY_KEY = ['wishlist']

/**
 * Ask for a game. `onSent` runs only after a request went out: closing the
 * panel on a failure would take the message and the typed title with it.
 */
export function RequestForm({ onSent }: { onSent?: () => void }) {
  const id = useId()
  const [title, setTitle] = useState('')
  const [notes, setNotes] = useState('')
  const [system, setSystem] = useState('')
  const [error, setError] = useState<unknown>(null)
  // Nice to have: without it the form still sends a title and notes.
  const { data: options } = useResource([...WISHLIST_QUERY_KEY, 'options'], fetchRequestOptions)
  const create = useResourceMutation<unknown, Parameters<typeof createRequest>[0]>(createRequest, {
    invalidate: [WISHLIST_QUERY_KEY],
  })
  const allowance = options?.allowance

  async function send(event: FormEvent) {
    event.preventDefault()
    if (!title.trim()) {
      setError(new Error('Enter a title before sending your request.'))
      return
    }
    setError(null)
    try {
      await create.mutateAsync({ title: title.trim(), notes: notes.trim(), system })
      setTitle('')
      setNotes('')
      onSent?.()
    } catch (err) {
      setError(err)
    }
  }

  return (
    <form className="od-wishlist__form" onSubmit={(event) => void send(event)}>
      <div className="od-wishlist__field">
        <label htmlFor={`${id}-title`}>Title</label>
        <input
          id={`${id}-title`}
          type="text"
          maxLength={255}
          required
          placeholder="Game title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>
      {options?.systems?.length ? (
        <div className="od-wishlist__field">
          <label htmlFor={`${id}-system`}>System</label>
          <select
            id={`${id}-system`}
            value={system}
            onChange={(event) => setSystem(event.target.value)}
          >
            <option value="">Any</option>
            {options.systems.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="od-wishlist__field">
        <label htmlFor={`${id}-notes`}>Notes</label>
        <input
          id={`${id}-notes`}
          type="text"
          maxLength={400}
          placeholder="Optional details"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
      </div>
      {error ? <PageStatus error={error} className="od-wishlist__action-error" /> : null}
      <Button type="submit" variant="primary" disabled={create.loading || allowance?.left === 0}>
        {create.loading ? 'Requesting…' : 'Request'}
      </Button>
      {allowance ? (
        <p className="od-wishlist__allowance">
          {allowance.left} of {allowance.limit} requests left this week.
          {allowance.left === 0 && allowance.next_at
            ? ` The next one is free on ${formatLocaleDate(allowance.next_at)}.`
            : ''}
        </p>
      ) : null}
    </form>
  )
}
