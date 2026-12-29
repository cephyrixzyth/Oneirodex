import { useEffect, useState } from 'react'
import { Button, confirmAction } from '@oneirodex/ui'
import type { ArcadeLayout, ArcadeRoom } from '../api/arcade'
import type { ArcadeBuilder } from './useArcadeBuilder'

/** Rooms as they were once: to go back to, or to build again. */
export function KeptRooms({
  room,
  builder,
  onOpen,
}: {
  room: ArcadeRoom | null
  builder: ArcadeBuilder
  onOpen: (id: number) => void
}) {
  const [layouts, setLayouts] = useState<ArcadeLayout[]>([])
  const { loadLayouts } = builder
  useEffect(() => {
    let gone = false
    loadLayouts().then(
      (answer) => !gone && setLayouts(answer),
      () => {},
    )
    return () => {
      gone = true
    }
  }, [loadLayouts])
  if (!room && !layouts.length) return null
  return (
    <details>
      <summary>Kept rooms ({layouts.length})</summary>
      <p>
        A kept room is a copy: change the room as you like, and go back to the copy when you want.
        Keep it from inside the arcade to add a picture.
      </p>
      {room ? (
        <Button
          disabled={builder.saving}
          onClick={async () => {
            const kept = await builder.keepLayout(room)
            if (kept) setLayouts((now) => [kept, ...now])
          }}
        >
          Keep {room.name} as it is now
        </Button>
      ) : null}
      <ul className="od-arcade-build__files">
        {layouts.map((layout) => (
          <li key={layout.id}>
            {layout.picture ? <img src={layout.picture} alt="" /> : null}
            <span>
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
            <Button
              size="sm"
              aria-label={`Remove ${layout.name}`}
              onClick={async () => {
                const sure = await confirmAction({
                  title: `Remove the copy ${layout.name}?`,
                  body: 'Rooms you built from it stay.',
                  confirmLabel: 'Remove the copy',
                  tone: 'danger',
                })
                if (sure && (await builder.dropLayout(layout.id)))
                  setLayouts((now) => now.filter(({ id }) => id !== layout.id))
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
