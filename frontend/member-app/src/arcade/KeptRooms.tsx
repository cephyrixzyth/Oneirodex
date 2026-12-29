import { Button, confirmAction } from '@oneirodex/ui'
import type { ArcadeRoom } from '../api/arcade'
import type { ArcadeBuilder } from './useArcadeBuilder'

/** Rooms and cabinets as they were once: to go back to, to build again, or to share. */
export function KeptRooms({
  room,
  builder,
  onOpen,
}: {
  room: ArcadeRoom | null
  builder: ArcadeBuilder
  onOpen: (id: number) => void
}) {
  const { layouts } = builder
  if (!room && !layouts.length) return null
  return (
    <details>
      <summary>Kept rooms and cabinets ({layouts.length})</summary>
      <p>
        A kept room is a copy: change the room as you like, and go back to the copy when you want.
        Keep it from inside the arcade to add a picture. A kept cabinet goes on any free spot.
        Shared ones can be copied by everybody on this server, with their pictures and sounds, but
        only with games they may see.
      </p>
      {room ? (
        <Button disabled={builder.saving} onClick={() => builder.keepLayout(room)}>
          Keep {room.name} as it is now
        </Button>
      ) : null}
      <ul className="od-arcade-build__files">
        {layouts.map((layout) => (
          <li key={layout.id}>
            {layout.picture ? <img src={layout.picture} alt="" /> : null}
            <span>
              {layout.kind === 'cabinet' ? 'Cabinet: ' : ''}
              {layout.name}, {new Date(layout.created_at).toLocaleString()}
            </span>
            {room && room.kind === layout.kind ? (
              <Button
                size="sm"
                disabled={builder.saving}
                aria-label={`Put ${layout.name} in place of ${room.name}`}
                onClick={async () => {
                  const sure = await confirmAction({
                    title: `Put ${layout.name} in place of ${room.name}?`,
                    body: 'What stands in the room now goes away. Keep a copy of it first if you want it back.',
                    confirmLabel: 'Replace the room',
                    tone: 'danger',
                  })
                  if (sure) await builder.buildLayout(layout.id, true)
                }}
              >
                Put it here
              </Button>
            ) : null}
            {layout.kind === 'cabinet' ? null : (
              <Button
                size="sm"
                disabled={builder.saving}
                aria-label={`Build ${layout.name} as a new room`}
                onClick={async () => {
                  const id = await builder.buildLayout(layout.id, false)
                  if (id) onOpen(id)
                }}
              >
                Build as a new room
              </Button>
            )}
            <Button
              size="sm"
              disabled={builder.saving}
              aria-pressed={layout.shared}
              aria-label={`Share ${layout.name} with other members`}
              onClick={() => builder.shareLayout(layout.id, !layout.shared)}
            >
              {layout.shared ? 'Shared' : 'Share'}
            </Button>
            <Button
              size="sm"
              aria-label={`Remove ${layout.name}`}
              onClick={async () => {
                const sure = await confirmAction({
                  title: `Remove the copy ${layout.name}?`,
                  body: 'What you built from it stays, and so do copies of other members.',
                  confirmLabel: 'Remove the copy',
                  tone: 'danger',
                })
                if (sure) await builder.dropLayout(layout.id)
              }}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
    </details>
  )
}
