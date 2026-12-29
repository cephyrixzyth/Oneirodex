import { useState, type FormEvent } from 'react'
import { Button, useResource, useViewer } from '@oneirodex/ui'
import { makeCup, type CupDetail, type CupKind } from '../../api/evenings'
import { fetchPeople } from '../../api/household'
import { PageStatus } from '../../components/PageStatus'
import { ChooseGame, type ChosenGame } from '../household/ChooseGame'

export const CUP_KINDS: Record<CupKind, { name: string; about: string; extra?: string }> = {
  knockout: {
    name: 'Knockout',
    about: 'Lose once and you are out.',
    extra: 'Play for third place too',
  },
  double: {
    name: 'Double knockout',
    about: 'You are out after losing twice.',
  },
  league: {
    name: 'League',
    about: 'Everyone plays everyone, and points decide.',
    extra: 'Play everyone twice',
  },
}

/** Who plays: people with an account are ticked, anybody else is written down. */
export function CupForm({
  onMade,
  onCancel,
}: {
  onMade: (cup: CupDetail) => void
  onCancel: () => void
}) {
  const { userId } = useViewer()
  const people = useResource(['household-people'], fetchPeople)
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<CupKind>('knockout')
  const [extra, setExtra] = useState(false)
  const [shuffle, setShuffle] = useState(true)
  const [ticked, setTicked] = useState<number[]>([])
  const [me, setMe] = useState(true)
  const [others, setOthers] = useState('')
  const [game, setGame] = useState<ChosenGame | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const written = others
    .split(/[\n,]/)
    .map((name) => name.trim())
    .filter(Boolean)
  const count = ticked.length + written.length + (me ? 1 : 0)

  async function make(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onMade(
        await makeCup({
          title,
          kind,
          extra: extra && Boolean(CUP_KINDS[kind].extra),
          shuffle,
          game_uuid: game?.uuid ?? null,
          entrants: [
            ...(me ? [{ user_id: Number(userId) }] : []),
            ...ticked.map((user_id) => ({ user_id })),
            ...written.map((name) => ({ name })),
          ],
        }),
      )
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  return (
    <form className="od-thing-form od-household__card" onSubmit={(event) => void make(event)}>
      <label>
        Name
        <input
          type="text"
          maxLength={120}
          placeholder="Tournament"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label>
        Kind
        <select value={kind} onChange={(event) => setKind(event.target.value as CupKind)}>
          {Object.entries(CUP_KINDS).map(([id, { name }]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <span className="od-household__quiet">{CUP_KINDS[kind].about}</span>
      </label>
      <fieldset className="od-household__people od-thing-form__wide">
        <legend>Who plays</legend>
        <PageStatus inline loading={people.loading} error={people.error} onRetry={people.reload} />
        <div className="od-household__ticks">
          <label>
            <input type="checkbox" checked={me} onChange={(event) => setMe(event.target.checked)} />
            Me
          </label>
          {(people.data ?? []).map((person) => (
            <label key={person.id}>
              <input
                type="checkbox"
                checked={ticked.includes(person.id)}
                onChange={(event) =>
                  setTicked(
                    event.target.checked
                      ? [...ticked, person.id]
                      : ticked.filter((id) => id !== person.id),
                  )
                }
              />
              {person.name}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="od-thing-form__wide">
        Other people or teams
        <textarea
          rows={3}
          placeholder="One name on each line"
          value={others}
          onChange={(event) => setOthers(event.target.value)}
        />
      </label>
      <ChooseGame value={game} onChange={setGame} label="Game (optional)" />
      <div className="od-household__ticks od-thing-form__wide">
        <label>
          <input
            type="checkbox"
            checked={shuffle}
            onChange={(event) => setShuffle(event.target.checked)}
          />
          Draw the order at random
        </label>
        {CUP_KINDS[kind].extra ? (
          <label>
            <input
              type="checkbox"
              checked={extra}
              onChange={(event) => setExtra(event.target.checked)}
            />
            {CUP_KINDS[kind].extra}
          </label>
        ) : null}
      </div>
      {shuffle ? null : (
        <p className="od-household__quiet od-thing-form__wide">
          The order above counts: the first plays the last, so put the strongest first.
        </p>
      )}
      <div className="od-thing-form__wide od-thing-actions">
        <PageStatus inline error={error} />
        <Button type="submit" variant="primary" disabled={busy || count < 2}>
          Start with {count} {count === 1 ? 'player' : 'players'}
        </Button>
        <Button type="button" onClick={onCancel}>
          Close
        </Button>
      </div>
    </form>
  )
}
