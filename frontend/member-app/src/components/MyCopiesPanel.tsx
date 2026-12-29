import { useEffect, useState } from 'react'
import { listCopies, type GameCopy } from '../api/copies'
import { CopyList } from './copies/CopyList'
import { TapToPlay } from './copies/TapToPlay'
import { PageStatus } from './PageStatus'

/** INSP-18: this member's own copies of the game. Nobody else sees them, unless one is up for a swap. */
export function MyCopiesPanel({
  game,
  canStart = false,
}: {
  game: { uuid: string; name?: string | null; library_platform?: string | null }
  canStart?: boolean
}) {
  const gameUuid = game.uuid
  const gameName = game.name ?? ''
  const [copies, setCopies] = useState<GameCopy[] | null>(null)
  const [error, setError] = useState<unknown>(null)

  useEffect(() => {
    let live = true
    listCopies(gameUuid)
      .then((rows) => live && setCopies(rows))
      .catch((err) => live && setError(err))
    return () => {
      live = false
    }
  }, [gameUuid])

  return (
    <section className="od-details-page__section od-my-copies" id="copies">
      <h2>My copies</h2>
      <p className="od-details-page__muted">
        Only you can see these: condition, what came in the box, what you paid, where it lives and
        who borrowed it. A copy on the swap list shows others what it is, and nothing about money.
      </p>
      <PageStatus loading={copies === null && !error} error={error} />
      {copies ? (
        <CopyList
          copies={copies}
          onChange={setCopies}
          initial={{ game_uuid: gameUuid }}
          nameOf={() => gameName}
          systemOf={() => game.library_platform}
          empty="You have not recorded a copy of this game."
        />
      ) : null}
      <TapToPlay gameUuid={gameUuid} gameName={gameName} canStart={canStart} />
    </section>
  )
}
