import { Button, useResource } from '@oneirodex/ui'
import {
  addUpNext,
  fetchPrivate,
  fetchUpNext,
  removeUpNext,
  setPrivate,
  UP_NEXT_KEY,
} from '../api/evenings'
import { useAction } from '../pages/household/useAction'
import { PageStatus } from './PageStatus'

/** Game page: on my Up next list or not, and kept to myself or not. */
export function MyListButtons({ gameUuid }: { gameUuid: string }) {
  const line = useResource(UP_NEXT_KEY, fetchUpNext)
  const hidden = useResource(['private-game', gameUuid], ({ signal }) =>
    fetchPrivate(gameUuid, { signal }),
  )
  const next = useAction(line.reload)
  const quiet = useAction(hidden.reload)
  const listed = Boolean(line.data?.some((game) => game.uuid === gameUuid))
  return (
    <div className="od-details-page__quick-row od-details-page__quick-row--seg">
      {line.data ? (
        <Button
          type="button"
          aria-pressed={listed}
          disabled={next.busy}
          onClick={() =>
            void next.run(() => (listed ? removeUpNext(gameUuid) : addUpNext(gameUuid)))
          }
        >
          {listed ? 'On your Up next list' : 'Add to Up next'}
        </Button>
      ) : null}
      {hidden.data === undefined ? null : (
        <Button
          type="button"
          aria-pressed={hidden.data}
          disabled={quiet.busy}
          title="Playing this game, your scores and your time in it stay out of what other people see"
          onClick={() => void quiet.run(() => setPrivate(gameUuid, !hidden.data))}
        >
          {hidden.data ? 'Private: only you see you play this' : 'Make private'}
        </Button>
      )}
      <PageStatus inline error={next.failure || quiet.failure} />
    </div>
  )
}
