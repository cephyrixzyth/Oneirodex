import { useNavigate } from 'react-router-dom'
import { ActionMenu, useShellConfig, type ActionMenuSection } from '@oneirodex/ui'
import { detailsRootCrumb } from '../../utils/detailsTaxonomy'
import { adminManageSections, reportIssueHref } from '../../components/gameMenu/gameMenuActions'
import type { DetailsGame, PathModalRequest, PathRow } from './detailsTypes'

/**
 * The ☰ on the details cover: the same rows as the library tile's ⋮ menu, in
 * the shared ActionMenu, plus Open path. Every member gets the menu (Report an
 * issue is for anyone); library management stays
 * admin-only, as on the tile. When the title is removed the page leaves for
 * where its breadcrumb points.
 */
export function DetailsActionsMenu({
  game,
  pathRows,
  setPathModal,
  onOpenChange,
  onGameChanged,
}: {
  game: DetailsGame
  pathRows: PathRow[]
  setPathModal: (request: PathModalRequest | null) => void
  onOpenChange?: (open: boolean) => void
  onGameChanged?: () => void
}) {
  const shellConfig = useShellConfig()
  const navigate = useNavigate()
  const isAdmin = Boolean(game.is_admin)
  const menuGame = { uuid: game.uuid, name: game.name, library_uuid: game.library_uuid }

  const manage = isAdmin
    ? adminManageSections({
        game: menuGame,
        enableDeleteOnDisk: Boolean(shellConfig.enableDeleteOnDisk),
        // The page's subject is gone; land where the breadcrumb points.
        onRemoved: () => navigate(detailsRootCrumb(game).to, { replace: true }),
        onMoved: () => onGameChanged?.(),
        extraEditRows: pathRows[0]
          ? [
              {
                key: 'path',
                label: 'Open path',
                icon: 'folder',
                onSelect: () => setPathModal(pathRows[0]),
              },
            ]
          : [],
      })
    : null

  const sections: ActionMenuSection[] = [
    // Add to collection already sits in the page's quick rows, so it is not
    // repeated here.
    manage ? manage.organize : [],
    manage ? manage.edit : [],
    manage ? manage.danger : [],
    [{ key: 'report', label: 'Report an issue', icon: 'flag', href: reportIssueHref(game) }],
  ]

  return (
    // `data-od-menu-root` tells the shared outside-click closer in
    // od_dom_actions.js that this trigger and its panel belong together.
    <div className="od-details-page__admin-menu" data-od-menu-root="">
      <ActionMenu
        label="More actions"
        triggerClassName="od-details-page__admin-menu-btn"
        triggerProps={{ 'data-chrome-anchor': 'top-right' }}
        placement="bottom-start"
        onOpenChange={onOpenChange}
        sections={sections}
      >
        <span aria-hidden="true">☰</span>
      </ActionMenu>
    </div>
  )
}
