import { allRooms } from './arcadeBoard'
import type { ArcadePlan } from './arcadeScene'
import type { ArcadeSource } from './useArcadeFloors'

/** Which room this is, and the ways to another one or to a game. */
export function RoomFinder({
  name,
  floors,
  floor,
  room,
  ready,
  onGo,
  typed,
  onTyped,
  source,
  sources,
  onSource,
}: {
  name: string
  floors: ArcadePlan[]
  floor: number
  room: number
  ready: boolean
  onGo: (floor: number, room: number) => void
  /** Null where there is nothing to search. */
  typed: string | null
  onTyped: (text: string) => void
  /** Null where the page chooses it elsewhere. */
  source: ArcadeSource | null
  sources: { id: ArcadeSource; label: string }[]
  onSource: (source: string) => void
}) {
  return (
    <div className="od-arcade__finder">
      <h2 id="od-arcade-games">{name}</h2>
      <label>
        Room{' '}
        <select
          value={`${floor} ${room}`}
          disabled={!ready}
          onChange={(event) => {
            const [nextFloor, next] = event.target.value.split(' ').map(Number)
            onGo(nextFloor, next)
          }}
        >
          <option value={`${floor} -1`}>Lobby</option>
          {allRooms(floors).map((item) => (
            <option key={`${item.floor} ${item.room}`} value={`${item.floor} ${item.room}`}>
              {floors.length > 1 ? `${item.floorName}: ` : ''}
              {item.name}
            </option>
          ))}
        </select>
      </label>
      {typed === null ? null : (
        <label>
          Find a game{' '}
          <input type="search" value={typed} onChange={(event) => onTyped(event.target.value)} />
        </label>
      )}
      {source === null ? null : (
        <label>
          Show{' '}
          <select value={source} onChange={(event) => onSource(event.target.value)}>
            {sources.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  )
}
