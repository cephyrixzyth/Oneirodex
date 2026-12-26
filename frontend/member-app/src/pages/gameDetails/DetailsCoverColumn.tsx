import { useState } from 'react'
import { Button, Modal } from '@oneirodex/ui'
import { BadgeStack } from '../../components/BadgeStack'
import { GameCase, type CaseGame } from '../../components/GameCase'
import { coverUrl } from '../../utils/coverUrl'
import { DetailsActionsMenu } from './DetailsActionsMenu'
import type { DetailsGame, PathModalRequest, PathRow } from './detailsTypes'

/** Cover art, badge stack and the ☰ actions menu. */
export function DetailsCoverColumn({
  game,
  pathRows,
  setPathModal,
  onGameChanged,
}: {
  game: DetailsGame
  pathRows: PathRow[]
  setPathModal: (request: PathModalRequest | null) => void
  onGameChanged?: () => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [boxOpen, setBoxOpen] = useState(false)

  return (
    <div
      className={`od-details-page__cover-wrap${menuOpen ? ' od-details-page__cover-wrap--menu-open' : ''}`}
    >
      <img className="od-details-page__cover" src={coverUrl(game.cover_url)} alt="" />
      <BadgeStack game={game} preferredCorner="top-left" maxVisible={2} />
      <DetailsActionsMenu
        game={game}
        pathRows={pathRows}
        setPathModal={setPathModal}
        onOpenChange={setMenuOpen}
        onGameChanged={onGameChanged}
      />
      <Button
        type="button"
        className="od-details-page__box-button"
        aria-haspopup="dialog"
        onClick={() => setBoxOpen(true)}
      >
        3D box
      </Button>
      <Modal
        open={boxOpen}
        onClose={() => setBoxOpen(false)}
        label={`${game.name} box`}
        panelClassName="od-modal-default__panel od-details-page__box"
      >
        <GameCase game={game as unknown as CaseGame} />
        <Button type="button" onClick={() => setBoxOpen(false)}>
          Done
        </Button>
      </Modal>
    </div>
  )
}
