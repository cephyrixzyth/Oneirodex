import { Link } from 'react-router-dom'
import { Button, useResource, useShellConfig } from '@oneirodex/ui'
import {
  addUpNext,
  fetchUpNext,
  orderUpNext,
  removeUpNext,
  UP_NEXT_KEY,
  type UpNextGame,
} from '../api/evenings'
import { usesNewChrome } from '../chrome/usesNewChrome'
import { EmptyNote } from '../components/EmptyNote'
import { PageStatus } from '../components/PageStatus'
import '../components/ThingFields.css'
import { SuggestGame } from './household/SuggestGame'
import { useAction } from './household/useAction'
import './HouseholdPages.css'

/** The list with one game moved a place, or to the front. */
export function moved(games: UpNextGame[], from: number, to: number): string[] {
  const order = games.map((game) => game.uuid)
  order.splice(to, 0, ...order.splice(from, 1))
  return order
}

/** Up next: the games you mean to play, in the order you mean to play them. */
export function UpNextPage() {
  const useNewChrome = usesNewChrome(useShellConfig())
  const { data, loading, error, reload } = useResource(UP_NEXT_KEY, fetchUpNext)
  const { busy, failure, run } = useAction(reload)
  const games = data ?? []
  const hours = Math.round(games.reduce((sum, game) => sum + (game.hltb_hours ?? 0), 0))
  const move = (from: number, to: number) => void run(() => orderUpNext(moved(games, from, to)))
  return (
    <div className="od-more-page od-household">
      {useNewChrome ? null : (
        <div className="od-page-header">
          <h1>Up next</h1>
        </div>
      )}
      <p className="od-more-page__lede">
        The games you want to play next, in your own order. Only you see this list. It also shows on
        Discover and in Big Picture.
      </p>
      <PageStatus
        loading={loading}
        error={error}
        errorMessage="Unable to load your list."
        onRetry={reload}
      />
      <PageStatus inline error={failure} />
      {data && !games.length ? (
        <EmptyNote>Nothing here yet. Add a game below, or from its own page.</EmptyNote>
      ) : null}
      {games.length ? (
        <>
          {hours ? <p className="od-household__quiet">About {hours} h to finish them all</p> : null}
          <ol className="od-thing-list">
            {games.map((game, index) => (
              <li key={game.uuid} className="od-thing-row">
                <div className="od-household__game">
                  {game.cover_url ? <img src={game.cover_url} alt="" loading="lazy" /> : null}
                  <div>
                    <Link to={`/game_details/${game.uuid}`}>
                      <strong>
                        {index + 1}. {game.name}
                      </strong>
                    </Link>
                    <span className="od-household__quiet">
                      {game.hltb_hours ? `${game.hltb_hours} h to beat` : 'Length unknown'}
                    </span>
                  </div>
                </div>
                <div className="od-thing-actions">
                  {game.play_url ? (
                    <a className="od-btn od-btn--sm" href={game.play_url}>
                      Play
                    </a>
                  ) : null}
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy || index === 0}
                    aria-label={`Move ${game.name} to the front`}
                    onClick={() => move(index, 0)}
                  >
                    First
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy || index === 0}
                    aria-label={`Move ${game.name} up`}
                    onClick={() => move(index, index - 1)}
                  >
                    Up
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy || index === games.length - 1}
                    aria-label={`Move ${game.name} down`}
                    onClick={() => move(index, index + 1)}
                  >
                    Down
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    aria-label={`Take ${game.name} off the list`}
                    onClick={() => void run(() => removeUpNext(game.uuid))}
                  >
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        </>
      ) : null}
      {data ? (
        <SuggestGame
          label="Add a game"
          listed={games.map((game) => game.uuid)}
          busy={busy}
          onPick={(uuid) => void run(() => addUpNext(uuid))}
        />
      ) : null}
    </div>
  )
}
