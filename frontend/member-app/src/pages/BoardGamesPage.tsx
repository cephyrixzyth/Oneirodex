import { useState } from 'react'
import { Button, confirmAction, useResource, useShellConfig } from '@oneirodex/ui'
import {
  fetchBoardGames,
  removeBoardGame,
  saveBoardGame,
  type BoardGame,
  type BoardGameFields,
} from '../api/tracking'
import { ContextBar } from '../chrome/ContextBar'
import { EmptyNote } from '../components/EmptyNote'
import { PageStatus } from '../components/PageStatus'
import '../components/ThingFields.css'
import { formatLocaleDate } from '../utils/formatLocaleDate'
import { BoardGameForm } from './boardGames/BoardGameForm'
import { BoardGameImport } from './boardGames/BoardGameImport'
import { PlaysPanel } from './boardGames/PlaysPanel'
import { useAction } from './household/useAction'
import './HouseholdPages.css'
import './BoardGamesPage.css'

const SORTS = {
  name: 'Name',
  recent: 'Played last',
  long: 'Longest not played',
  plays: 'Played most',
}
type Sort = keyof typeof SORTS

/** Whether a game is for this many people and this many minutes. What is not known does not rule it out. */
export function fits(game: BoardGame, players: number, minutes: number): boolean {
  if (players) {
    if (game.min_players && players < game.min_players) return false
    if (game.max_players && players > game.max_players) return false
  }
  return !(minutes && game.minutes && game.minutes > minutes)
}

export function sorted(games: BoardGame[], by: Sort): BoardGame[] {
  const last = (game: BoardGame) => game.last_played_on ?? ''
  if (by === 'recent') return [...games].sort((a, b) => last(b).localeCompare(last(a)))
  if (by === 'long') return [...games].sort((a, b) => last(a).localeCompare(last(b)))
  if (by === 'plays') return [...games].sort((a, b) => b.plays - a.plays)
  return games
}

export function gameLine(game: BoardGame): string {
  const { min_players: low, max_players: high } = game
  const players = low && high && low !== high ? `${low} to ${high}` : (low ?? high)
  return [
    players ? `${players} ${players === 1 ? 'player' : 'players'}` : '',
    game.minutes ? `${game.minutes} minutes` : '',
    game.year,
    game.owner ? `${game.owner}’s` : '',
    game.plays
      ? `played ${game.plays} ${game.plays === 1 ? 'time' : 'times'}, last ${formatLocaleDate(game.last_played_on)}`
      : 'never played',
  ]
    .filter(Boolean)
    .join(' · ')
}

function GameRow({
  game,
  suggested,
  busy,
  onSave,
  onRemove,
  onChanged,
}: {
  game: BoardGame
  suggested: string[]
  busy: boolean
  onSave: (fields: BoardGameFields) => Promise<boolean>
  onRemove: () => void
  onChanged: () => unknown
}) {
  const [open, setOpen] = useState<'plays' | 'edit' | null>(null)
  const toggle = (which: 'plays' | 'edit') => setOpen(open === which ? null : which)
  return (
    <li className="od-thing-row od-board-game">
      <span>
        <strong>{game.name}</strong>
        <span className="od-household__quiet">{gameLine(game)}</span>
        {game.note ? <span className="od-household__quiet">{game.note}</span> : null}
      </span>
      <span className="od-thing-actions">
        <Button
          type="button"
          size="sm"
          aria-expanded={open === 'plays'}
          aria-label={`Plays of ${game.name}`}
          onClick={() => toggle('plays')}
        >
          Plays
        </Button>
        {game.can_change ? (
          <>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-expanded={open === 'edit'}
              aria-label={`Edit ${game.name}`}
              onClick={() => toggle('edit')}
            >
              Edit
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              aria-label={`Remove ${game.name}`}
              onClick={onRemove}
            >
              Remove
            </Button>
          </>
        ) : null}
      </span>
      {open === 'plays' ? (
        <PlaysPanel game={game} suggested={suggested} onChanged={onChanged} />
      ) : null}
      {open === 'edit' ? (
        <BoardGameForm game={game} busy={busy} onSave={onSave} onClose={() => setOpen(null)} />
      ) : null}
    </li>
  )
}

/** The board games in the house, what fits tonight, and who won. */
export function BoardGamesPage() {
  const useNewChrome = Boolean(useShellConfig().enableNewChrome)
  const { data, loading, error, reload } = useResource(['board-games'], fetchBoardGames)
  const { busy, failure, run } = useAction(reload)
  const [adding, setAdding] = useState(false)
  const [players, setPlayers] = useState('')
  const [minutes, setMinutes] = useState('')
  const [sort, setSort] = useState<Sort>('name')
  const games = data?.games ?? []
  const shown = sorted(
    games.filter((game) => fits(game, Number(players), Number(minutes))),
    sort,
  )
  const { totals } = data ?? {}

  async function remove(game: BoardGame) {
    const sure =
      !game.plays ||
      (await confirmAction({
        title: `Remove ${game.name}?`,
        body: ['Its plays are removed with it.'],
        confirmLabel: 'Remove',
        tone: 'danger',
      }))
    if (sure) await run(() => removeBoardGame(game.id))
  }

  return (
    <>
      {useNewChrome ? (
        <ContextBar
          summary={games.length ? `${games.length} ${games.length === 1 ? 'game' : 'games'}` : null}
        />
      ) : null}
      <div className="od-more-page od-household">
        {useNewChrome ? null : (
          <div className="od-page-header">
            <h1>Board games</h1>
          </div>
        )}
        <section className="od-household__card" aria-labelledby="od-board-list">
          <h2 id="od-board-list" className="od-household__heading">
            In the house
          </h2>
          <PageStatus
            inline
            loading={loading}
            error={error}
            errorMessage="Unable to load the board games."
            onRetry={reload}
          />
          <PageStatus inline error={failure} />
          {totals?.plays ? (
            <p className="od-household__quiet">
              {totals.plays} {totals.plays === 1 ? 'play' : 'plays'}, {totals.never || 'none'} never
              played.
              {totals.h_index > 1
                ? ` ${totals.h_index} games were each played ${totals.h_index} times or more (the H-index).`
                : ''}
            </p>
          ) : null}
          {games.length ? (
            <div className="od-thing-form" role="group" aria-label="What fits tonight">
              <label>
                How many of us
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={players}
                  onChange={(event) => setPlayers(event.target.value)}
                />
              </label>
              <label>
                Minutes we have
                <input
                  type="number"
                  min={5}
                  step={5}
                  value={minutes}
                  onChange={(event) => setMinutes(event.target.value)}
                />
              </label>
              <label>
                Order
                <select value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
                  {Object.entries(SORTS).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : null}
          {data && !games.length ? <EmptyNote>No board games yet.</EmptyNote> : null}
          {games.length && !shown.length ? (
            <EmptyNote>Nothing here fits that many people in that time.</EmptyNote>
          ) : null}
          {shown.length ? (
            <ul className="od-thing-list od-board-games">
              {shown.map((game) => (
                <GameRow
                  key={game.id}
                  game={game}
                  suggested={data?.players ?? []}
                  busy={busy}
                  onSave={(fields) => run(() => saveBoardGame(game.id, fields))}
                  onRemove={() => void remove(game)}
                  onChanged={reload}
                />
              ))}
            </ul>
          ) : null}
          {adding ? (
            <BoardGameForm
              busy={busy}
              onSave={(fields) => run(() => saveBoardGame(null, fields))}
              onClose={() => setAdding(false)}
            />
          ) : data ? (
            <Button type="button" onClick={() => setAdding(true)}>
              Add a board game
            </Button>
          ) : null}
        </section>
        <BoardGameImport onAdded={reload} />
      </div>
    </>
  )
}
