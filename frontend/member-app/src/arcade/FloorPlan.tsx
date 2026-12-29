import { t } from '@oneirodex/ui'
import type { ArcadeCabinet } from '../api/arcade'
import { CABINET, cabinetSpots, HALL } from './layout'

const SPOTS = cabinetSpots()
const FRONT = 3.4
const BACK = -5.6
const across = (x: number) => ((x + HALL.width / 2) / HALL.width) * 100
const along = (z: number) => ((FRONT - z) / (FRONT - BACK)) * 100

/** A room from above, with its 24 spots. The door you come in by is at the bottom. */
export function FloorPlan({
  cabinets,
  chosen,
  moving,
  onChoose,
}: {
  cabinets: ArcadeCabinet[]
  chosen: number
  moving: boolean
  onChoose: (spot: number) => void
}) {
  return (
    <div className="od-arcade-build__plan" role="group" aria-label="Floor plan">
      {SPOTS.map(({ x, z, yaw }, spot) => {
        const cabinet = cabinets.find((item) => item.spot === spot)
        const name = cabinet ? cabinet.games[0]?.name || 'A game you cannot see' : t('Free')
        return (
          <button
            key={spot}
            type="button"
            className="od-arcade-build__spot"
            data-taken={cabinet ? '' : undefined}
            data-faces={yaw > 0 ? 'right' : 'left'}
            aria-pressed={chosen === spot}
            aria-label={`${moving ? 'Move to spot' : 'Spot'} ${spot + 1}: ${name}`}
            title={name}
            style={{
              left: `${across(x)}%`,
              bottom: `${along(z)}%`,
              width: `${(CABINET.depth / HALL.width) * 100}%`,
            }}
            onClick={() => onChoose(spot)}
          >
            {cabinet?.number || (cabinet ? '●' : '+')}
          </button>
        )
      })}
      <span className="od-arcade-build__door">Way in</span>
    </div>
  )
}
