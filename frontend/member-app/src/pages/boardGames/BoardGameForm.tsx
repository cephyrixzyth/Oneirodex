import { useState, type FormEvent } from 'react'
import { Button } from '@oneirodex/ui'
import type { BoardGame, BoardGameFields } from '../../api/tracking'

const NUMBERS: ['min_players' | 'max_players' | 'minutes' | 'year', string, number][] = [
  ['min_players', 'Players, from', 99],
  ['max_players', 'Players, up to', 99],
  ['minutes', 'Minutes', 6000],
  ['year', 'Year', 2100],
]

export function BoardGameForm({
  game = null,
  busy,
  onSave,
  onClose,
}: {
  game?: BoardGame | null
  busy: boolean
  onSave: (fields: BoardGameFields) => Promise<boolean>
  onClose: () => void
}) {
  const [draft, setDraft] = useState({
    name: game?.name ?? '',
    min_players: String(game?.min_players ?? ''),
    max_players: String(game?.max_players ?? ''),
    minutes: String(game?.minutes ?? ''),
    year: String(game?.year ?? ''),
    note: game?.note ?? '',
  })

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (await onSave(draft)) onClose()
  }

  return (
    <form className="od-thing-form" onSubmit={(event) => void submit(event)}>
      <label>
        Name
        <input
          type="text"
          required
          maxLength={200}
          value={draft.name}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        />
      </label>
      {NUMBERS.map(([key, label, max]) => (
        <label key={key}>
          {label}
          <input
            type="number"
            min={1}
            max={max}
            value={draft[key]}
            onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
          />
        </label>
      ))}
      <label className="od-thing-form__wide">
        Note
        <input
          type="text"
          maxLength={500}
          placeholder="Cupboard in the hall, one die is missing"
          value={draft.note}
          onChange={(event) => setDraft({ ...draft, note: event.target.value })}
        />
      </label>
      <div className="od-thing-form__wide od-thing-actions">
        <Button type="submit" variant="primary" disabled={busy}>
          {game ? 'Save changes' : 'Add the game'}
        </Button>
        <Button type="button" onClick={onClose}>
          Close
        </Button>
      </div>
    </form>
  )
}
