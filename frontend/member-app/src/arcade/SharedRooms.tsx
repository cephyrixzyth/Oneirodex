import { useEffect, useState } from 'react'
import { Button } from '@oneirodex/ui'
import { fetchShared, type ArcadeLayout } from '../api/arcade'
import type { ArcadeBuilder } from './useArcadeBuilder'

const KIND = { hall: 'Room', den: 'Living room', cabinet: 'Cabinet' }

/** What other members of this server offer. A copy belongs to whoever takes it. */
export function SharedRooms({ builder }: { builder: ArcadeBuilder }) {
  const [shared, setShared] = useState<ArcadeLayout[]>([])
  const [copied, setCopied] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    fetchShared({ signal: controller.signal }).then(
      ({ layouts }) => setShared(layouts),
      () => {},
    )
    return () => controller.abort()
  }, [])
  if (!shared.length) return null
  return (
    <details>
      <summary>From other members ({shared.length})</summary>
      <ul className="od-arcade-build__files">
        {shared.map((layout) => (
          <li key={layout.id}>
            {layout.picture ? <img src={layout.picture} alt="" /> : null}
            <span>
              {KIND[layout.kind]}: {layout.name}, by {layout.owner}
            </span>
            <Button
              size="sm"
              disabled={builder.saving}
              aria-label={`Copy ${layout.name} by ${layout.owner}`}
              onClick={async () => {
                if (await builder.copyShared(layout.id)) setCopied(layout.name)
              }}
            >
              Copy
            </Button>
          </li>
        ))}
      </ul>
      <p role="status">{copied ? `${copied} is now among your kept rooms and cabinets.` : ''}</p>
    </details>
  )
}
