import { useState, type FormEvent } from 'react'
import { Button } from '@oneirodex/ui'
import type { NewScore, ScoreBoard, ScoreKind, Split } from '../../api/evenings'
import { RunTimer } from './RunTimer'
import { readTime, timeText } from './scoreText'

const KINDS: [ScoreKind, string][] = [
  ['score', 'Points, more is better'],
  ['time', 'Time, faster is better'],
  ['low', 'Count, fewer is better'],
]

const BOARD_HINT: Record<ScoreKind, string> = {
  score: 'Hard, level 3…',
  time: 'Any%, all levels…',
  low: 'Deaths, strokes…',
}

function today() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

export function ScoreForm({
  boards,
  busy,
  onAdd,
  onClose,
}: {
  boards: ScoreBoard[]
  busy: boolean
  onAdd: (score: NewScore) => Promise<boolean>
  onClose: () => void
}) {
  const [kind, setKind] = useState<ScoreKind>(boards[0]?.kind ?? 'score')
  const [board, setBoard] = useState(boards[0]?.board ?? '')
  const [text, setText] = useState('')
  const [splits, setSplits] = useState<Split[]>([])
  const [note, setNote] = useState('')
  const [day, setDay] = useState(today)
  const known = boards.filter((row) => row.kind === kind)
  const runs = known.find((row) => row.board.toLowerCase() === board.trim().toLowerCase())?.mine
  const best = runs?.length ? [...runs].sort((a, b) => a.value - b.value)[0].splits : null
  const value = kind === 'time' ? readTime(text) : text === '' ? null : Number(text)

  async function save(event: FormEvent) {
    event.preventDefault()
    if (value === null) return
    const kept = splits.filter((split) => split.ms <= value)
    const added = await onAdd({
      kind,
      board,
      value,
      note,
      achieved_on: day,
      ...(kind === 'time' && kept.length ? { splits: kept } : {}),
    })
    if (added) onClose()
  }

  return (
    <form className="od-thing-form" onSubmit={(event) => void save(event)}>
      <label>
        Kind
        <select
          value={kind}
          onChange={(event) => {
            setKind(event.target.value as ScoreKind)
            setText('')
            setSplits([])
          }}
        >
          {KINDS.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        For what (optional)
        <input
          type="text"
          maxLength={60}
          list="od-score-boards"
          placeholder={BOARD_HINT[kind]}
          value={board}
          onChange={(event) => setBoard(event.target.value)}
        />
        <datalist id="od-score-boards">
          {known
            .filter((row) => row.board)
            .map((row) => (
              <option key={row.board} value={row.board} />
            ))}
        </datalist>
      </label>
      {kind === 'time' ? (
        <div className="od-thing-form__wide">
          <RunTimer
            best={best ?? []}
            onDone={(total, taken) => {
              setText(timeText(total))
              setSplits(taken)
            }}
          />
        </div>
      ) : null}
      <div>
        <label>
          {kind === 'time' ? 'Time' : 'Result'}
          {kind === 'time' ? (
            <input
              type="text"
              required
              inputMode="decimal"
              placeholder="1:02:03.4"
              value={text}
              onChange={(event) => setText(event.target.value)}
              aria-invalid={Boolean(text) && value === null}
              aria-describedby="od-score-time-hint"
            />
          ) : (
            <input
              type="number"
              required
              min={0}
              step={1}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          )}
        </label>
        {kind === 'time' && text && value === null ? (
          <span id="od-score-time-hint" className="od-household__quiet">
            Write it as hours:minutes:seconds
          </span>
        ) : null}
      </div>
      <label>
        When
        <input type="date" required value={day} onChange={(event) => setDay(event.target.value)} />
      </label>
      <label className="od-thing-form__wide">
        Note
        <input
          type="text"
          maxLength={200}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      <div className="od-thing-form__wide od-thing-actions">
        <Button type="submit" variant="primary" disabled={busy || value === null}>
          Save
        </Button>
        <Button type="button" onClick={onClose}>
          Close
        </Button>
      </div>
    </form>
  )
}
