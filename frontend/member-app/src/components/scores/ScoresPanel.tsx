import { useState } from 'react'
import { Button, useResource } from '@oneirodex/ui'
import { addScore, fetchScores, removeScore, type Score, type ScoreBoard } from '../../api/evenings'
import { useAction } from '../../pages/household/useAction'
import { formatLocaleDate } from '../../utils/formatLocaleDate'
import { EmptyNote } from '../EmptyNote'
import { PageStatus } from '../PageStatus'
import { ScoreForm } from './ScoreForm'
import { boardName, scoreText, timeText } from './scoreText'
import '../ThingFields.css'
import '../../pages/HouseholdPages.css'
import './Scores.css'

function Details({ score }: { score: Score }) {
  return (
    <>
      <span className="od-household__quiet">
        {[formatLocaleDate(score.achieved_on), score.note].filter(Boolean).join(' · ')}
      </span>
      {score.splits?.length ? (
        <details>
          <summary>Splits</summary>
          <ol className="od-run-timer__splits">
            {score.splits.map((split, index) => (
              <li key={index}>
                <span>{split.name}</span>
                <span>{timeText(split.ms, 1)}</span>
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </>
  )
}

function Board({
  board,
  busy,
  onRemove,
}: {
  board: ScoreBoard
  busy: boolean
  onRemove: (score: Score) => void
}) {
  const name = boardName(board)
  return (
    <section className="od-score-board" aria-label={name}>
      <h4>{name}</h4>
      <ol>
        {board.best.map((score) => (
          <li key={score.id} data-mine={score.mine || undefined}>
            <span>{score.mine ? `${score.name} (you)` : score.name}</span>
            <strong>{scoreText(board.kind, score.value)}</strong>
            <Details score={score} />
          </li>
        ))}
      </ol>
      {board.mine.length ? (
        <details>
          <summary>
            {board.mine.length === 1 ? 'My result' : `My ${board.mine.length} results`}
          </summary>
          <ul className="od-thing-list">
            {board.mine.map((score) => (
              <li key={score.id} className="od-thing-row">
                <span>
                  {scoreText(board.kind, score.value)}
                  <span className="od-household__quiet">{formatLocaleDate(score.achieved_on)}</span>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  aria-label={`Remove ${scoreText(board.kind, score.value)}`}
                  onClick={() => onRemove(score)}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  )
}

/** Game page: everyone's best scores and times, and a way to add one's own. */
export function ScoresPanel({ gameUuid }: { gameUuid: string }) {
  const { data, loading, error, reload } = useResource(['scores', gameUuid], ({ signal }) =>
    fetchScores(gameUuid, { signal }),
  )
  const { busy, failure, run } = useAction(reload)
  const [adding, setAdding] = useState(false)
  return (
    <section id="scores">
      <h3 className="od-household__heading">Scores and times</h3>
      <PageStatus inline loading={loading} error={error} onRetry={reload} />
      <PageStatus inline error={failure} />
      {data?.private ? (
        <p className="od-household__quiet">
          This game is private, so only you see what you add here.
        </p>
      ) : null}
      {data && !data.boards.length && !adding ? (
        <EmptyNote>Nobody has put a score or a time here yet.</EmptyNote>
      ) : null}
      {data?.boards.length ? (
        <div className="od-score-boards">
          {data.boards.map((board) => (
            <Board
              key={`${board.kind}-${board.board}`}
              board={board}
              busy={busy}
              onRemove={(score) => void run(() => removeScore(score.id))}
            />
          ))}
        </div>
      ) : null}
      {data && adding ? (
        <ScoreForm
          boards={data.boards}
          busy={busy}
          onAdd={(score) => run(() => addScore(gameUuid, score))}
          onClose={() => setAdding(false)}
        />
      ) : data ? (
        <Button type="button" size="sm" onClick={() => setAdding(true)}>
          Add a score or time
        </Button>
      ) : null}
    </section>
  )
}
