import { Link } from 'react-router-dom'
import { Button, useResource, useShellConfig, useViewer } from '@oneirodex/ui'
import { fetchLeaving, keepGame, stopKeeping, type LeavingGame } from '../../api/libraryCare'
import { EmptyNote } from '../../components/EmptyNote'
import { removeGame } from '../../components/gameMenu/gameMenuActions'
import { PageStatus } from '../../components/PageStatus'
import { useAction } from '../household/useAction'
import { dayText, sizeText } from './careText'

function facts(game: LeavingGame) {
  const played = game.last_played_at
    ? `last played ${dayText(game.last_played_at)}`
    : 'never played here'
  return `${sizeText(game.size)}, ${played}`
}

/** Games a clean-up rule found. Anyone can keep one; only an admin deletes, one by one. */
export function LeavingSoon() {
  const { data, loading, error, reload } = useResource(['library-care', 'leaving'], fetchLeaving)
  const { busy, failure, run } = useAction(reload)
  const { isAdmin } = useViewer()
  const enableDeleteOnDisk = Boolean(useShellConfig().enableDeleteOnDisk)
  return (
    <section className="od-household__card" aria-labelledby="od-care-leaving">
      <h2 id="od-care-leaving" className="od-household__heading">
        Leaving soon
      </h2>
      <p className="od-household__quiet">
        Nobody has played these for a long time, so they may be deleted to make room. Press Keep and
        a game stays for at least half a year. Nothing is deleted without an admin.
      </p>
      <PageStatus
        inline
        loading={loading}
        error={error}
        errorMessage="Unable to load the games."
        loadingMessage="Loading the games…"
        onRetry={reload}
      />
      <PageStatus inline error={failure} />
      {data && !data.games.length ? <EmptyNote>No game is about to leave.</EmptyNote> : null}
      {data?.games.length ? (
        <ul className="od-thing-list">
          {data.games.map((game) => (
            <li key={game.uuid} className="od-thing-row">
              <span>
                <Link to={`/game_details/${game.uuid}`}>{game.name}</Link>
                <span className="od-household__quiet">
                  {game.ready ? 'Time is up' : `Leaves ${dayText(game.leaves_at)}`}, {facts(game)}
                </span>
              </span>
              <span className="od-thing-actions">
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  aria-label={`Keep ${game.name}`}
                  onClick={() => void run(() => keepGame(game.uuid))}
                >
                  Keep
                </Button>
                {isAdmin && game.ready ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    aria-label={`Delete ${game.name}`}
                    onClick={() =>
                      void run(() => removeGame(game, { fromDisk: enableDeleteOnDisk }))
                    }
                  >
                    {enableDeleteOnDisk ? 'Delete from server' : 'Remove from library'}
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {data?.kept.length ? (
        <>
          <h3 className="od-household__heading">You are keeping</h3>
          <ul className="od-thing-list">
            {data.kept.map((game) => (
              <li key={game.uuid} className="od-thing-row">
                <span>
                  <Link to={`/game_details/${game.uuid}`}>{game.name}</Link>
                  <span className="od-household__quiet">until {dayText(game.until)}</span>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  aria-label={`Stop keeping ${game.name}`}
                  onClick={() => void run(() => stopKeeping(game.uuid))}
                >
                  Stop keeping
                </Button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  )
}
