import { useEffect, useState } from 'react'
import { Button } from '@oneirodex/ui'
import { fetchArcadeGames, type ArcadeGame } from '../api/arcade'

/** Finds a game that runs on a cabinet. */
export function GamePicker({
  label,
  known,
  platform,
  onPick,
}: {
  label: string
  /** Only games of this system. */
  platform?: string
  known: string[]
  onPick: (game: ArcadeGame) => void
}) {
  const [words, setWords] = useState('')
  const [found, setFound] = useState<ArcadeGame[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      fetchArcadeGames(
        { kind: 'all', q: words.trim(), page: 1, perPage: 24, platform },
        { signal: controller.signal },
      ).then(
        (answer) => {
          setFound(answer.games)
          setFailed(false)
        },
        () => !controller.signal.aborted && setFailed(true),
      )
    }, 250)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [words, platform])
  const shown = (found || []).filter(({ uuid }) => !known.includes(uuid))
  return (
    <div className="od-arcade-build__picker">
      <label className="od-arcade-build__field">
        <span>{label}</span>
        <input
          type="search"
          value={words}
          placeholder="Type a name"
          onChange={(event) => setWords(event.target.value)}
        />
      </label>
      {failed ? <p role="alert">The games could not be loaded. Try again in a moment.</p> : null}
      {found && !shown.length ? (
        <p>
          {words ? 'No game with that name fits a cabinet.' : 'No more games for the cabinets.'}
        </p>
      ) : null}
      <ul className="od-arcade__games">
        {shown.map((game) => (
          <li key={game.uuid}>
            <Button size="sm" onClick={() => onPick(game)}>
              {game.name}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}
