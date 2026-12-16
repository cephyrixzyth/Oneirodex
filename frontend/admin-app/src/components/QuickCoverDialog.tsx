import { useId } from 'react'
import { Button, Modal } from '@oneirodex/ui'
import { ArtworkPicker } from './ArtworkPicker'
import './QuickMatchDialog.css'

/**
 * Two-click cover fix from an issue list: the dialog opens with covers for
 * the title already found, and clicking one applies it and closes.
 */
export function QuickCoverDialog({
  gameUuid,
  gameName,
  onApplied,
  onClose,
}: {
  gameUuid: string
  gameName: string
  onApplied: (message: string) => void
  onClose: () => void
}) {
  const titleId = useId()
  return (
    <Modal
      open
      onClose={onClose}
      labelledBy={titleId}
      className="od-quick-cover"
      panelClassName="od-quick-cover__panel"
      lockScroll
    >
      <header className="od-quick-cover__header">
        <h2 id={titleId}>Fix cover · {gameName || 'Game'}</h2>
        <p className="od-admin-lede">Click a cover to use it.</p>
      </header>
      <ArtworkPicker
        gameUuid={gameUuid}
        gameName={gameName}
        compact
        autoSearch
        onApplied={() => onApplied(`New cover applied to ${gameName || 'the game'}.`)}
      />
      <footer className="od-quick-cover__actions">
        <Button type="button" onClick={onClose}>
          Close
        </Button>
      </footer>
    </Modal>
  )
}
