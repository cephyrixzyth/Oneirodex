import { useState } from 'react'
import type { MissingCoverGame } from './imagesModel'
import { Button, PageStatus } from '@oneirodex/ui'
import { CollapsibleAdminCard } from '../../components/CollapsibleAdminCard'
import { QuickCoverDialog } from '../../components/QuickCoverDialog'

/** Games with no usable cover, from the health check. */
export function ImagesMissingCoversPanel({
  missingCovers,
  missingError,
  syncGameParam,
  onFixed,
}: {
  missingCovers: MissingCoverGame[]
  missingError: string
  syncGameParam: (uuid: string, name: string) => void
  /** Called after a cover is applied, so the list can drop the title. */
  onFixed?: () => void
}) {
  const [fixing, setFixing] = useState<MissingCoverGame | null>(null)
  const [message, setMessage] = useState('')
  return (
    <CollapsibleAdminCard title="Missing covers (health)">
      <p className="od-admin-lede">
        Titles the health check found without a cover. Fix cover shows covers for the title right
        away; click one to use it.
      </p>
      <PageStatus error={missingError} />
      {message ? <PageStatus announcement="status">{message}</PageStatus> : null}
      {!missingCovers.length && !missingError ? (
        <p className="od-admin-lede">No missing-cover titles in the health sample.</p>
      ) : (
        <ul className="od-images-missing">
          {missingCovers.map((g) => (
            <li key={g.uuid}>
              <Button
                type="button"
                variant="primary"
                className="od-images-missing__fix"
                onClick={() => {
                  setMessage('')
                  setFixing(g)
                }}
              >
                Fix cover
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => syncGameParam(g.uuid, g.name || '')}
              >
                {g.name}
              </Button>
              <span className="od-admin-lede">score {g.score}</span>
            </li>
          ))}
        </ul>
      )}
      {fixing ? (
        <QuickCoverDialog
          gameUuid={fixing.uuid}
          gameName={fixing.name || ''}
          onClose={() => setFixing(null)}
          onApplied={(text) => {
            setFixing(null)
            setMessage(text)
            onFixed?.()
          }}
        />
      ) : null}
    </CollapsibleAdminCard>
  )
}
