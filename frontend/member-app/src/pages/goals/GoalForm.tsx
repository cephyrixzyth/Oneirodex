import { useState, type FormEvent } from 'react'
import { Button } from '@oneirodex/ui'
import { searchGames } from '../../api/collections'
import type { GoalPeriod, NewGoal } from '../../api/playing'
import { EmptyNote } from '../../components/EmptyNote'

interface Found {
  uuid: string
  name: string
}

const KINDS = {
  finish: 'Finish games',
  games: 'Play different games',
  hours: 'Play a number of hours',
  game: 'Finish one game',
}

export function GoalForm({
  busy,
  onAdd,
  onClose,
}: {
  busy: boolean
  onAdd: (goal: NewGoal) => Promise<boolean>
  onClose: () => void
}) {
  const [kind, setKind] = useState<NewGoal['kind']>('finish')
  const [target, setTarget] = useState('3')
  const [period, setPeriod] = useState<GoalPeriod>('month')
  const [dueOn, setDueOn] = useState('')
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<Found[] | null>(null)
  const [game, setGame] = useState<Found | null>(null)
  const [failed, setFailed] = useState(false)

  async function search() {
    setFailed(false)
    try {
      setFound(await searchGames(query, { limit: 8 }))
    } catch {
      setFailed(true)
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (kind === 'game' && !game) {
      await search()
      return
    }
    const goal: NewGoal =
      kind === 'game'
        ? { kind, game_uuid: game?.uuid ?? '', ...(dueOn ? { due_on: dueOn } : {}) }
        : { kind, target: Number(target), period }
    if (await onAdd(goal)) onClose()
  }

  return (
    <form className="od-thing-form" onSubmit={(event) => void submit(event)}>
      <label>
        Goal
        <select value={kind} onChange={(event) => setKind(event.target.value as NewGoal['kind'])}>
          {Object.entries(KINDS).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {kind === 'game' ? (
        <>
          <label>
            Game
            <input
              type="search"
              value={game ? game.name : query}
              onChange={(event) => {
                setGame(null)
                setQuery(event.target.value)
              }}
            />
          </label>
          <label>
            By (if you like)
            <input type="date" value={dueOn} onChange={(event) => setDueOn(event.target.value)} />
          </label>
          {!game && found ? (
            <div className="od-thing-form__wide od-household__ticks">
              {found.map((row) => (
                <Button key={row.uuid} type="button" size="sm" onClick={() => setGame(row)}>
                  {row.name}
                </Button>
              ))}
              {found.length ? null : <EmptyNote>No game by that name here.</EmptyNote>}
            </div>
          ) : null}
          {failed ? <EmptyNote>The search did not work. Try again.</EmptyNote> : null}
        </>
      ) : (
        <>
          <label>
            How many
            <input
              type="number"
              min={1}
              max={kind === 'hours' ? 8760 : 1000}
              required
              value={target}
              onChange={(event) => setTarget(event.target.value)}
            />
          </label>
          <label>
            Every
            <select
              value={period}
              onChange={(event) => setPeriod(event.target.value as GoalPeriod)}
            >
              <option value="week">Week</option>
              <option value="month">Month</option>
              <option value="year">Year</option>
            </select>
          </label>
        </>
      )}
      <div className="od-thing-form__wide od-thing-actions">
        <Button
          type="submit"
          variant="primary"
          disabled={busy || (kind === 'game' && !game && !query.trim())}
        >
          {kind === 'game' && !game ? 'Find the game' : 'Add goal'}
        </Button>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
