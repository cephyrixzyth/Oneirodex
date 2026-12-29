import { useState, type FormEvent } from 'react'
import { Button, useResource } from '@oneirodex/ui'
import { askForTime, fetchPlayTime } from '../../api/household'
import { PageStatus } from '../../components/PageStatus'
import { hoursText, playTimeText } from './playTimeText'
import { useAction } from './useAction'

/** What a child sees: how much is left today, and a way to ask for more. */
export function MyPlayTime() {
  const { data, loading, error, reload } = useResource(['play-time'], fetchPlayTime, {
    refetchInterval: 30000,
  })
  const { busy, failure, run } = useAction(reload)
  const [minutes, setMinutes] = useState(30)
  const [note, setNote] = useState('')

  async function ask(event: FormEvent) {
    event.preventDefault()
    if (await run(() => askForTime(minutes, note))) setNote('')
  }

  if (data === undefined)
    return (
      <PageStatus loading={loading} error={error} errorMessage="Unable to load your play time." />
    )
  if (data === null) return <p>There is no play-time limit on your account.</p>
  return (
    <section className="od-household__card">
      <h2 className="od-household__heading">{playTimeText(data)}</h2>
      <p className="od-household__quiet">
        {[
          `Played today: ${hoursText(data.used_seconds)}`,
          data.allowance_minutes !== null
            ? `allowed: ${hoursText(data.allowance_minutes * 60)}`
            : null,
          data.extra_minutes ? `extra: ${hoursText(data.extra_minutes * 60)}` : null,
          data.bedtime_start ? `bedtime: ${data.bedtime_start} to ${data.bedtime_end}` : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <PageStatus inline error={failure} />
      {data.asked ? (
        <p role="status">You asked for more time. You get a notice when there is an answer.</p>
      ) : (
        <form className="od-thing-actions od-field-row" onSubmit={(event) => void ask(event)}>
          <label className="od-household__check">
            Ask for
            <select value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>
              {[15, 30, 45, 60].map((choice) => (
                <option key={choice} value={choice}>
                  {choice} more minutes
                </option>
              ))}
            </select>
          </label>
          <input
            type="text"
            aria-label="Why"
            placeholder="Why? (optional)"
            maxLength={200}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <Button type="submit" variant="primary" disabled={busy}>
            Ask
          </Button>
        </form>
      )}
    </section>
  )
}
