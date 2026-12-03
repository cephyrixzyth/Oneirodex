import { ActionMenu, type ActionMenuItem, type ActionMenuSection } from '@oneirodex/ui'
import { MatchReview } from './MatchReview'
import type { BadMatchReason, UnmatchedRow } from './scanUnmatchedTypes'

function fixSearchHref(row: UnmatchedRow) {
  return `/add_game_manual?${new URLSearchParams({
    full_disk_path: String(row.folder_path || ''),
    library_uuid: String(row.library_uuid || ''),
    name: String(
      row.search_name ||
        row.suggested_search_name ||
        row.folder_name ||
        String(row.folder_path || '')
          .split(/[\\/]/)
          .pop() ||
        '',
    ),
    from_unmatched: 'true',
  })}`
}

/**
 * One unmatched folder's Actions menu, in the shared ActionMenu. It used to be
 * a `<details>` disclosure holding a wrap of full-size buttons; now it is the
 * same compact list as every other row menu, with the two form controls
 * (catalog match review and the bad-match flag) kept at the bottom.
 */
export function UnmatchedRowMenu({
  row,
  busy,
  badMatchReasons,
  onReview,
  onOpenPath,
  onMarkKind,
  onPlaceUpdate,
  onRetry,
  onBadMatch,
  onToggleIgnore,
  onDuplicate,
  onResolveDuplicate,
  onClear,
  onDeleteFromDisk,
}: {
  row: UnmatchedRow
  busy: boolean
  badMatchReasons: BadMatchReason[]
  onReview: () => void
  onOpenPath: () => void
  onMarkKind: (value: string, label: string) => void
  onPlaceUpdate: () => void
  onRetry: () => void
  onBadMatch: (reason: string) => void
  onToggleIgnore: () => void
  onDuplicate: (action: 'merge' | 'keep' | 'ignore') => void
  onResolveDuplicate: () => void
  onClear: () => void
  onDeleteFromDisk: () => void
}) {
  const triage =
    row.status === 'Unmatched' || row.status === 'Pending' || row.status === 'Duplicate'
  const resolve: ActionMenuItem[] = []
  if (row.status === 'Unmatched') {
    resolve.push(
      row.is_bare_update_package
        ? {
            key: 'place',
            label: 'Place update',
            icon: 'move',
            disabled: busy,
            onSelect: onPlaceUpdate,
          }
        : {
            key: 'retry',
            label: 'Retry match',
            icon: 'refresh',
            disabled: busy,
            onSelect: onRetry,
          },
    )
  }
  if (triage) {
    resolve.push({
      key: 'mark',
      label: 'Mark as',
      icon: 'tag',
      disabled: busy,
      submenu: [
        {
          key: 'soft',
          label: 'Soft title',
          onSelect: () => onMarkKind('experience', 'Soft title'),
        },
        { key: 'emu', label: 'Emulator', onSelect: () => onMarkKind('emulator', 'Emulator') },
        { key: 'util', label: 'Utility', onSelect: () => onMarkKind('tool', 'Utility') },
      ],
    })
  }
  if (row.status === 'Duplicate') {
    resolve.push(
      {
        key: 'resolve',
        label: 'Resolve…',
        icon: 'layers',
        title: 'Compare both copies and pick the one to keep',
        disabled: busy,
        onSelect: onResolveDuplicate,
      },
      {
        key: 'merge',
        label: 'Merge',
        icon: 'copy',
        disabled: busy,
        onSelect: () => onDuplicate('merge'),
      },
      {
        key: 'keep',
        label: 'Keep',
        icon: 'check',
        disabled: busy,
        onSelect: () => onDuplicate('keep'),
      },
      {
        key: 'dup-ignore',
        label: 'Ignore',
        icon: 'hide',
        disabled: busy,
        onSelect: () => onDuplicate('ignore'),
      },
    )
  } else {
    resolve.push({
      key: 'ignore',
      label: row.status === 'Ignore' ? 'Unignore' : 'Ignore',
      icon: row.status === 'Ignore' ? 'show' : 'hide',
      disabled: busy,
      onSelect: onToggleIgnore,
    })
  }

  const sections: ActionMenuSection[] = [
    [
      { key: 'path', label: 'Open path', icon: 'folder', onSelect: onOpenPath },
      { key: 'fix', label: 'Fix search', icon: 'edit', href: fixSearchHref(row) },
    ],
    resolve,
    [
      {
        key: 'review',
        label: 'Review catalog match',
        render: () => (
          <div className="od-scan-unmatched__menu-form">
            <MatchReview row={row} onChange={onReview} />
          </div>
        ),
      },
      badMatchReasons.length
        ? {
            key: 'badmatch',
            label: 'Bad match',
            render: () => (
              <label className="od-scan-unmatched__badmatch od-scan-unmatched__menu-form">
                Bad match
                <select
                  aria-label={`Flag bad match for ${row.folder_path || row.id}`}
                  disabled={busy}
                  value={row.bad_match_reason || ''}
                  onChange={(event) => onBadMatch(event.target.value)}
                >
                  <option value="">Not flagged</option>
                  {badMatchReasons.map((reason) => (
                    <option key={reason.id} value={reason.id}>
                      {reason.label}
                    </option>
                  ))}
                </select>
              </label>
            ),
          }
        : null,
    ],
    [
      {
        key: 'clear',
        label: 'Clear',
        icon: 'remove',
        danger: true,
        disabled: busy,
        onSelect: onClear,
      },
      {
        key: 'delete',
        label: 'Delete from disk',
        icon: 'trash',
        danger: true,
        disabled: busy,
        onSelect: onDeleteFromDisk,
      },
    ],
  ]

  return (
    <ActionMenu
      label={`Actions for ${row.folder_path || row.id}`}
      triggerClassName="od-btn od-scan-unmatched__row-menu-summary"
      className="od-scan-unmatched__row-menu-panel"
      sections={sections}
    >
      Actions
    </ActionMenu>
  )
}
