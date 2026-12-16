import { storeActivityText, storeActivityTitle } from '../../utils/storeActivity'
import type { DetailsGame, StoreActivity } from './detailsTypes'

/** Play status (manual or automatic) and per-store activity chips on the status row. */
export function DetailsStatusChips({ game }: { game: DetailsGame }) {
  return (
    <>
      {game.status_label ? (
        <span
          className="chip od-chip"
          title={
            game.status_source === 'auto'
              ? 'Set automatically from your play activity. Pick a status to override it.'
              : undefined
          }
        >
          {game.status_label}
          {game.status_source === 'auto' ? ' · auto' : null}
        </span>
      ) : null}
      {((game.store_activity || []) as StoreActivity[]).map((entry: StoreActivity) => (
        <span
          key={`store-${entry.store}`}
          className="chip od-chip"
          title={storeActivityTitle(entry)}
        >
          {storeActivityText(entry)}
        </span>
      ))}
    </>
  )
}
