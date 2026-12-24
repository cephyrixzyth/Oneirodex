import { useState } from 'react'
import {
  ActionMenu,
  Button,
  Modal,
  type ActionMenuItem,
  type ActionMenuSection,
} from '@oneirodex/ui'
import { MatchReview } from './MatchReview'
import type { BadMatchReason, UnmatchedRow } from './scanUnmatchedTypes'

/**
 * Manual identify for this folder: IGDB ID lookup and every metadata source.
 * `storeTerm` (a Steam or GOG ID or link) opens the page with that term in the
 * name field and searches every source straight away.
 */
/** A folder a single catalog pick can identify (not duplicates or bare updates). */
export function canQuickMatch(row: UnmatchedRow): boolean {
  return (
    row.status !== 'Duplicate' &&
    !row.is_bare_update_package &&
    Boolean(row.folder_path) &&
    Boolean(row.library_uuid)
  )
}

/**
 * "Super Boss Gaiden (Japan) [v1.2].sfc" searches as "Super Boss Gaiden". One
 * letter after a dot is part of the name ("F.E.A.R"), not a file type.
 */
function searchableName(name: string): string {
  const bare = name
    .replace(/\.(?=[a-z0-9]*[a-z])[a-z0-9]{2,4}$/i, '')
    .replace(/\s*(\([^)]*\)|\[[^\]]*\])/g, '')
    .trim()
  return bare || name
}

/** The name the scan searched for, falling back to the folder's own name. */
export function quickMatchQuery(row: UnmatchedRow): string {
  if (row.search_name) return String(row.search_name)
  return searchableName(
    String(
      row.suggested_search_name ||
        row.folder_name ||
        String(row.folder_path || '')
          .split(/[\\/]/)
          .filter(Boolean)
          .pop() ||
        '',
    ),
  )
}

export function identifyHref(row: UnmatchedRow, igdbId?: number | null, storeTerm?: string) {
  const pick: Record<string, string> =
    igdbId && igdbId > 0 ? { igdb_id: String(igdbId), load_igdb: '1' } : {}
  if (storeTerm) pick.auto_search = '1'
  return `/add_game_manual?${new URLSearchParams({
    full_disk_path: String(row.folder_path || ''),
    library_uuid: String(row.library_uuid || ''),
    name: storeTerm || quickMatchQuery(row),
    from_unmatched: 'true',
    ...pick,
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
  onFixSearch,
  onFixMatch,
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
  onFixSearch: () => void
  /** Opens the two-click catalog pick; absent where a pick can't apply. */
  onFixMatch?: () => void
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
  const [reviewOpen, setReviewOpen] = useState(false)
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
      ...(onFixMatch
        ? [
            {
              key: 'fix-match',
              label: 'Fix match',
              icon: 'check',
              disabled: busy,
              onSelect: onFixMatch,
            },
          ]
        : []),
      { key: 'path', label: 'Open path', icon: 'folder', onSelect: onOpenPath },
      { key: 'fix', label: 'Fix search', icon: 'edit', onSelect: onFixSearch },
      {
        key: 'identify',
        label: 'Identify by ID or store',
        icon: 'search',
        href: identifyHref(row),
      },
    ],
    resolve,
    [
      {
        key: 'review',
        label: 'Review catalog match',
        icon: 'search',
        onSelect: () => setReviewOpen(true),
      },
      badMatchReasons.length
        ? {
            key: 'badmatch',
            label: 'Bad match',
            icon: 'tag',
            disabled: busy,
            submenu: [
              { key: 'unflag', label: 'Not flagged', onSelect: () => onBadMatch('') },
              ...badMatchReasons.map((reason) => ({
                key: reason.id,
                label: reason.label,
                onSelect: () => onBadMatch(reason.id),
              })),
            ],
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
    <>
      <ActionMenu
        label={`Actions for ${row.folder_path || row.id}`}
        triggerClassName="od-btn od-scan-unmatched__row-menu-summary"
        className="od-scan-unmatched__row-menu-panel"
        sections={sections}
      >
        Actions
      </ActionMenu>
      {reviewOpen && (
        <Modal open label="Review catalog match" onClose={() => setReviewOpen(false)}>
          <section className="od-admin-panel">
            <h2>Review catalog match</h2>
            <p>{row.folder_name || row.folder_path}</p>
            <p>{row.why_unmatched || row.match_reason || row.status}</p>
            {row.match_score != null && <p>Match score · {row.match_score}</p>}
            {row.suggested_candidate_name && (
              <p>Suggested title · {row.suggested_candidate_name}</p>
            )}
            {row.matched_game?.name && <p>Current match · {row.matched_game.name}</p>}
            {row.matched_game?.path && (
              <p>
                <code>{row.matched_game.path}</code>
              </p>
            )}
            {Boolean(row.transforms?.length) && (
              <details>
                <summary>Search name changes</summary>
                <ul>
                  {row.transforms?.map((step, index) => (
                    <li key={index}>
                      {step.before} → {step.after}
                      {step.reason ? ` (${step.reason})` : ''}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <MatchReview
              row={row}
              onChange={() => {
                setReviewOpen(false)
                onReview()
              }}
            />
            <Button onClick={() => setReviewOpen(false)}>Close</Button>
          </section>
        </Modal>
      )}
    </>
  )
}
