import { useState } from 'react'
import { BadgeStack } from '../../components/BadgeStack'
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
    </div>
  )
}
