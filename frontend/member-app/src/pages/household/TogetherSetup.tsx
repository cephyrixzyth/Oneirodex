import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Button, useResource } from '@oneirodex/ui'
import { fetchRounds, startRound, type TogetherRound } from '../../api/household'
import { PageStatus } from '../../components/PageStatus'
import { PeoplePicker } from './PeoplePicker'

const HOW: [string, string][] = [
  ['any', 'Any way'],
  ['couch', 'On one screen'],
  ['online', 'Online'],
  ['coop', 'On the same team'],
]
const LENGTHS: [string, string][] = [
  ['any', 'Any length'],
  ['short', 'Short, or no story to finish'],
  ['long', 'Long, something for many evenings'],
]

/** Who is playing and how; then the games come up one by one. */
export function TogetherSetup({ onStarted }: { onStarted: (round: TogetherRound) => void }) {
  const rounds = useResource(['together-rounds'], fetchRounds)
  const [people, setPeople] = useState<number[]>([])
  const [how, setHow] = useState('any')
  const [length, setLength] = useState('any')
  const [notify, setNotify] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  async function start(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onStarted(await startRound({ member_ids: people, how, length, notify }))
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  const choice = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    options: [string, string][],
  ) => (
    <label>
      {label}
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )

  return (
    <>
      <form className="od-thing-form od-household__card" onSubmit={(event) => void start(event)}>
        <PeoplePicker legend="Who is playing with you?" value={people} onChange={setPeople} />
        {choice('How', how, setHow, HOW)}
        {choice('How long', length, setLength, LENGTHS)}
        <label className="od-household__check od-thing-form__wide">
          <input
            type="checkbox"
            checked={notify}
            onChange={(event) => setNotify(event.target.checked)}
          />
          Tell them, so each can answer on their own phone. Leave it off to pass one device around.
        </label>
        <div className="od-thing-form__wide od-thing-actions">
          <PageStatus inline error={error} />
          <Button type="submit" variant="primary" disabled={busy || !people.length}>
            {busy ? 'Finding games…' : 'Find games for us'}
          </Button>
        </div>
      </form>
      {rounds.data?.length ? (
        <>
          <h2 className="od-household__heading">Still open</h2>
          <ul className="od-thing-list">
            {rounds.data.map((round) => (
              <li key={round.id} className="od-thing-row">
                <Link to={`/together/${round.id}`}>{round.names.join(', ')}</Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  )
}
