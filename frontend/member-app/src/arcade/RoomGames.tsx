import type { ArcadeCabinet } from '../api/arcade'
import type { ArcadeView, PlannedRoom } from './arcadeScene'

/** The cabinets of the room somebody is in, and from the lobby the rooms, as buttons. */
export function RoomGames({
  ready,
  view,
  cabinets,
  rooms,
  onCabinet,
  onRoom,
}: {
  ready: boolean
  view: ArcadeView
  cabinets: ArcadeCabinet[]
  rooms: PlannedRoom[]
  onCabinet: (spot: number) => void
  onRoom: (index: number) => void
}) {
  return (
    <>
      <ul className="od-arcade__games">
        {cabinets.map((item) =>
          item.games.length ? (
            <li key={item.spot}>
              <button
                type="button"
                className="od-cbtn"
                aria-pressed={view.at === item.spot}
                disabled={!ready}
                onClick={() => onCabinet(item.spot)}
              >
                {item.games[0].name}
                {item.games.length > 1 ? ` and ${item.games.length - 1} more` : ''}
              </button>
            </li>
          ) : null,
        )}
      </ul>
      {rooms.length ? (
        <ul className="od-arcade__games">
          {rooms.map((room, index) => (
            <li key={room.key}>
              <button
                type="button"
                className="od-cbtn"
                disabled={!ready}
                onClick={() => onRoom(index)}
              >
                {room.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  )
}
