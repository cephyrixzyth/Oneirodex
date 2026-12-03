import type { RefObject } from 'react'
import { ActionMenu, type ActionMenuItem, type ActionMenuSection } from '@oneirodex/ui'
import type { CardGame } from './cardTypes'
import { GameActionBar } from '../GameActionBar'
import {
  addToCollectionRows,
  adminManageSections,
  reportIssueHref,
} from '../gameMenu/gameMenuActions'

export function tileMenuId(uuid: string) {
  return `od-tile-menu-${uuid}`
}

/**
 * The tile's ⋮ menu, in the shared ActionMenu: install / play bar, collection
 * and library moves, editing, outside links, the destructive pair, and Report
 * an issue last — the same rows, in the same order, as the details page menu.
 *
 * The actions are wired directly (gameMenuActions) rather than through the
 * legacy delegated handlers in popup_menu.js, which looked for markup that is
 * no longer here.
 */
export function GameCardAdminMenu({
  anchorRef,
  enableDeleteOnDisk,
  game,
  igdbUrl,
  onRowPreview,
  rowItems = [],
  isAdmin,
  menuOpen,
  setMenuOpen,
  onRemoved,
  steamRunUrl,
  steamStoreUrl,
}: {
  anchorRef: RefObject<HTMLElement | null>
  enableDeleteOnDisk: boolean
  game: CardGame
  rowItems?: ActionMenuItem[]
  onRowPreview?: () => void
  igdbUrl: string | null
  isAdmin: boolean
  menuOpen: boolean
  setMenuOpen: (open: boolean) => void
  onRemoved: () => void
  steamRunUrl: string | null
  steamStoreUrl: string | null
}) {
  if (!menuOpen) return null
  const menuGame = {
    uuid: game.uuid,
    name: game.name,
    library_uuid: (game.library_uuid as string | null | undefined) ?? null,
  }
  const manage = isAdmin
    ? adminManageSections({ game: menuGame, enableDeleteOnDisk, onRemoved })
    : null

  const sections: ActionMenuSection[] = [
    [
      ...rowItems,
      {
        key: 'action-bar',
        label: 'Install or play',
        render: () => (
          <GameActionBar
            gameUuid={game.uuid}
            gameName={game.name}
            variant="compact"
            lifecycleState={game.lifecycle_state || 'not_downloaded'}
            clientConnected={Boolean(game.client_connected)}
          />
        ),
      },
      onRowPreview
        ? { key: 'preview', label: 'Preview', icon: 'preview', onSelect: onRowPreview }
        : null,
      steamRunUrl
        ? { key: 'steam-run', label: 'Launch via Steam', icon: 'steam', href: steamRunUrl }
        : null,
    ],
    [
      {
        key: 'collection',
        label: 'Add to collection',
        icon: 'collection',
        submenu: addToCollectionRows(menuGame),
        submenuEmpty: 'No shelves yet. Make one from Collections.',
      },
      ...(manage ? manage.organize : []),
    ],
    manage ? manage.edit : [],
    [
      igdbUrl
        ? { key: 'catalog', label: 'Catalog page', icon: 'external', href: igdbUrl, external: true }
        : null,
      steamStoreUrl
        ? {
            key: 'steam-store',
            label: 'Steam store page',
            icon: 'external',
            href: steamStoreUrl,
            external: true,
          }
        : null,
    ],
    manage ? manage.danger : [],
    // Last, and always present: what a member reaches for when the title is
    // wrong. The report form is prefilled with which game it was.
    [{ key: 'report', label: 'Report an issue', icon: 'flag', href: reportIssueHref(game) }],
  ]

  return (
    <ActionMenu
      id={tileMenuId(game.uuid)}
      label={`Actions for ${game.name}`}
      open={menuOpen}
      onOpenChange={setMenuOpen}
      anchorRef={anchorRef}
      className="od-tile-menu"
      sections={sections}
    />
  )
}
