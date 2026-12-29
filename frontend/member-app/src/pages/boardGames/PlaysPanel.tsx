import { useState, type FormEvent } from 'react'
import { Button, useResource } from '@oneirodex/ui'
import {
  addBoardGamePlay,
  deviceToday,
  fetchBoardGamePlays,
  removeBoardGamePlay,
  type BoardGame,
  type BoardGamePlayer,
} from '../../api/tracking'
import { EmptyNote } from '../../components/EmptyNote'
import { PageStatus } from '../../components/PageStatus'
import { formatLocaleDate } from '../../utils/formatLocaleDate'
import { useAction } from '../household/useAction'

const playerText = (player: BoardGamePlayer) =>
  [player.name, player.score, player.won ? 'won' : ''].filter(Boolean).join(', ')

function PlayForm({
  suggested,
  busy,
  onAdd,
}: {
  suggested: string[]
  busy: boolean
  onAdd: (play: Parameters<typeof addBoardGamePlay>[1]) => Promise<boolean>
}) {
  const blank: BoardGamePlayer = { name: '', score: '', won: false }
  const [playedOn, setPlayedOn] = useState(deviceToday)
  const [players, setPlayers] = useState([blank, blank])
  const [note, setNote] = useState('')
  const set = (at: number, change: Partial<BoardGamePlayer>) =>
    setPlayers(players.map((player, index) => (index === at ? { ...player, ...change } : player)))

  async function submit(event: FormEvent) {
    event.preventDefault()
    const named = players.filter((player) => player.name.trim())
    if (await onAdd({ played_on: playedOn, players: named, note })) {
      setPlayers(players.map((player) => ({ ...player, score: '', won: false })))
      setNote('')
    }
  }

  return (
    <form className="od-thing-form" onSubmit={(event) => void submit(event)}>
      <label>
        Played on
        <input
          type="date"
          required
          max={deviceToday()}
          value={playedOn}
          onChange={(event) => setPlayedOn(event.target.value)}
        />
      </label>
      <label>
        Note
        <input
          type="text"
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      <datalist id="od-board-players">
        {suggested.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <ol className="od-thing-form__wide od-board-players">
        {players.map((player, index) => (
          <li key={index}>
            <input
              type="text"
              aria-label={`Player ${index + 1}`}
              placeholder={`Player ${index + 1}`}
              list="od-board-players"
              maxLength={60}
              value={player.name}
              onChange={(event) => set(index, { name: event.target.value })}
            />
            <input
              type="text"
              aria-label={`Score of player ${index + 1}`}
              placeholder="Score"
              maxLength={20}
              value={player.score ?? ''}
              onChange={(event) => set(index, { score: event.target.value })}
            />
            <label className="od-household__check">
              <input
                type="checkbox"
                aria-label={`Player ${index + 1} won`}
                checked={Boolean(player.won)}
                onChange={(event) => set(index, { won: event.target.checked })}
              />
              Won
            </label>
          </li>
        ))}
      </ol>
      <div className="od-thing-form__wide od-thing-actions">
        <Button type="submit" variant="primary" disabled={busy}>
          Add this play
        </Button>
        {players.length < 20 ? (
          <Button type="button" onClick={() => setPlayers([...players, blank])}>
            One more player
          </Button>
        ) : null}
      </div>
    </form>
  )
}

/** Who played one board game, when, and who wins it most. */
export function PlaysPanel({
  game,
  suggested,
  onChanged,
}: {
  game: BoardGame
  suggested: string[]
  onChanged: () => unknown
}) {
  const { data, loading, error, reload } = useResource(['board-game', game.id], ({ signal }) =>
    fetchBoardGamePlays(game.id, { signal }),
  )
  const { busy, failure, run } = useAction(() => Promise.all([reload(), onChanged()]))
  return (
    <div className="od-board-plays">
      <PageStatus inline loading={loading} error={error} onRetry={reload} />
      <PageStatus inline error={failure} />
      {data?.players.length ? (
        <p className="od-household__quiet">
          {data.players
            .map(
              (player) =>
                `${player.name}: ${player.wins} ${player.wins === 1 ? 'win' : 'wins'} in ${player.plays}`,
            )
            .join(' · ')}
        </p>
      ) : null}
      {data && !data.plays.length ? <EmptyNote>Not played yet.</EmptyNote> : null}
      {data?.plays.length ? (
        <ul className="od-thing-list">
          {data.plays.map((play) => (
            <li key={play.id} className="od-thing-row">
              <span>
                {formatLocaleDate(play.played_on)}
                {play.times > 1 ? `, ${play.times} times` : ''}
                <span className="od-household__quiet">
                  {[play.players.map(playerText).join(' · '), play.note].filter(Boolean).join('. ')}
                </span>
              </span>
              {play.can_remove ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  aria-label={`Remove the play of ${formatLocaleDate(play.played_on)}`}
                  onClick={() => void run(() => removeBoardGamePlay(play.id))}
                >
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <PlayForm
        suggested={suggested}
        busy={busy}
        onAdd={(play) => run(() => addBoardGamePlay(game.id, play))}
      />
    </div>
  )
}
