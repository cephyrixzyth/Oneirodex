import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { MemberRoom, RoomPieceGame } from '../api/memberRoom'
import type { RoomPiece } from './roomPieces'
import './RoomArranger.css'

/** The floor pieces can stand on, in metres; the server keeps to the same. */
const FLOOR = { left: -4.4, right: 4.4, top: -2.7, bottom: 3.9 }
const STEP = 0.2
const MOST = 40

const NAMES: Record<RoomPiece['kind'], string> = {
  figure: 'Figure of a finished game',
  poster: 'Cover on a stand',
  plant: 'Plant',
  lamp: 'Floor lamp',
  table: 'Small table',
  beanbag: 'Beanbag',
  crate: 'Crate of games',
  rug: 'Round rug',
}
const MARKS: Record<RoomPiece['kind'], string> = {
  figure: '🏆',
  poster: '🖼',
  plant: '🪴',
  lamp: '💡',
  table: '⏺',
  beanbag: '🛋',
  crate: '📦',
  rug: '◎',
}

const within = (value: number, low: number, high: number) =>
  Math.round(Math.min(high, Math.max(low, value)) * 100) / 100

const nameOf = (piece: RoomPiece) =>
  piece.game
    ? `${piece.kind === 'figure' ? 'Figure' : 'Cover'}: ${piece.game.name}`
    : NAMES[piece.kind]

/**
 * A plan of the floor, seen from above. Pieces are dragged, or moved with the
 * arrow keys and turned with R; the 3D room follows along.
 */
export function RoomArranger({
  room,
  finished,
  atDesk,
  saved,
  onChange,
}: {
  room: MemberRoom
  finished: RoomPieceGame[]
  /** The title on the reading desk: a cover can be made of it. */
  atDesk: RoomPieceGame | null
  /** What happened to the last change, in words. */
  saved: string
  onChange: (room: MemberRoom) => void
}) {
  const floor = useRef<HTMLDivElement>(null)
  const [picked, setPicked] = useState(0)
  const [kind, setKind] = useState<RoomPiece['kind']>('plant')
  const [gameId, setGameId] = useState('')
  const { pieces } = room
  const piece = pieces[picked]

  const games =
    kind === 'poster' && atDesk && !finished.some((game) => game.uuid === atDesk.uuid)
      ? [atDesk, ...finished]
      : finished
  const needsGame = kind === 'figure' || kind === 'poster'
  const game = needsGame ? games.find((entry) => entry.uuid === gameId) || games[0] : undefined

  const change = (index: number, next: Partial<RoomPiece>) =>
    onChange({
      ...room,
      pieces: pieces.map((entry, i) => (i === index ? { ...entry, ...next } : entry)),
    })
  const place = (index: number, x: number, z: number) =>
    change(index, { x: within(x, FLOOR.left, FLOOR.right), z: within(z, FLOOR.top, FLOOR.bottom) })
  const turn = (index: number, by: number) =>
    change(index, { turn: (pieces[index].turn + by + 360) % 360 })
  const remove = (index: number) => {
    onChange({ ...room, pieces: pieces.filter((_, i) => i !== index) })
    setPicked(0)
  }

  const onKey = (event: KeyboardEvent, index: number) => {
    const at = pieces[index]
    if (event.key === 'ArrowLeft') place(index, at.x - STEP, at.z)
    else if (event.key === 'ArrowRight') place(index, at.x + STEP, at.z)
    else if (event.key === 'ArrowUp') place(index, at.x, at.z - STEP)
    else if (event.key === 'ArrowDown') place(index, at.x, at.z + STEP)
    else if (event.key === 'r' || event.key === 'R') turn(index, event.shiftKey ? -45 : 45)
    else if (event.key === 'Delete') remove(index)
    else return
    event.preventDefault()
  }

  const onDrag = (event: PointerEvent<HTMLButtonElement>, index: number) => {
    if (!event.currentTarget.hasPointerCapture?.(event.pointerId)) return
    const box = floor.current?.getBoundingClientRect()
    if (!box?.width) return
    place(
      index,
      FLOOR.left + ((event.clientX - box.left) / box.width) * (FLOOR.right - FLOOR.left),
      FLOOR.top + ((event.clientY - box.top) / box.height) * (FLOOR.bottom - FLOOR.top),
    )
  }

  return (
    <div className="od-room-arranger">
      <div className="od-room-arranger__add">
        <select
          aria-label="Piece to add"
          value={kind}
          onChange={(event) => setKind(event.target.value as RoomPiece['kind'])}
        >
          {Object.entries(NAMES).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        {needsGame && games.length ? (
          <select
            aria-label="Game"
            value={game?.uuid}
            onChange={(event) => setGameId(event.target.value)}
          >
            {games.map((entry) => (
              <option key={entry.uuid} value={entry.uuid}>
                {entry.name}
              </option>
            ))}
          </select>
        ) : null}
        <button
          type="button"
          className="od-cbtn"
          disabled={pieces.length >= MOST || (needsGame && !game)}
          onClick={() => {
            // Beside the last one, so new pieces do not pile up in one spot.
            const x = within(-1.6 + (pieces.length % 5) * 0.8, FLOOR.left, FLOOR.right)
            onChange({ ...room, pieces: [...pieces, { kind, x, z: 2.6, turn: 0, game }] })
            setPicked(pieces.length)
          }}
        >
          Add to the room
        </button>
        {needsGame && !games.length ? (
          <span>
            {kind === 'figure'
              ? 'Mark a game as beaten or completed, and its figure is yours to place.'
              : 'Take a title to the reading desk first.'}
          </span>
        ) : null}
      </div>
      <div ref={floor} className="od-room-arranger__floor" role="group" aria-label="Floor plan">
        <span className="od-room-arranger__wall" aria-hidden="true">
          Library wall
        </span>
        {pieces.map((entry, index) => (
          <button
            // Two pieces may be alike in every way; their order is what they are.
            key={index}
            type="button"
            className="od-room-arranger__piece"
            aria-pressed={index === picked}
            aria-label={nameOf(entry)}
            title={nameOf(entry)}
            style={{
              left: `${((entry.x - FLOOR.left) / (FLOOR.right - FLOOR.left)) * 100}%`,
              top: `${((entry.z - FLOOR.top) / (FLOOR.bottom - FLOOR.top)) * 100}%`,
            }}
            onFocus={() => setPicked(index)}
            onPointerDown={(event) => {
              setPicked(index)
              event.currentTarget.setPointerCapture?.(event.pointerId)
            }}
            onPointerMove={(event) => onDrag(event, index)}
            onKeyDown={(event) => onKey(event, index)}
          >
            <span aria-hidden="true" style={{ rotate: `${-entry.turn}deg` }}>
              {MARKS[entry.kind]}
            </span>
          </button>
        ))}
      </div>
      <div className="od-room-arranger__add">
        {piece ? (
          <>
            <strong>{nameOf(piece)}</strong>
            <button type="button" className="od-cbtn" onClick={() => turn(picked, 45)}>
              Turn
            </button>
            <button type="button" className="od-cbtn" onClick={() => remove(picked)}>
              Take away
            </button>
          </>
        ) : (
          <span>
            Nothing placed yet. Drag pieces on the plan, or move them with the arrow keys.
          </span>
        )}
      </div>
      <label>
        <input
          type="checkbox"
          checked={room.open_to_friends}
          onChange={(event) => onChange({ ...room, open_to_friends: event.target.checked })}
        />{' '}
        My friends can visit this room
      </label>
      <p role="status">{saved}</p>
    </div>
  )
}
