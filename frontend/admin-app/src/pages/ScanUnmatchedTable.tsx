import { PlaceUpdateDialog } from './PlaceUpdateDialog'
import { QuickMatchDialog } from '../components/QuickMatchDialog'
import { UnmatchedRowMenu, canQuickMatch, identifyHref, quickMatchQuery } from './UnmatchedRowMenu'
import { parseLookupId } from './lookupId'
import { useState } from 'react'
import { Button, Modal, PageStatus, confirmAction } from '@oneirodex/ui'
import { postJson } from '../api/adminApi'
import {
  detectLeafType,
  detectPlatformMismatch,
  isGarbageScaffolding,
} from '../components/unmatchedTriage'
import type { ScanUnmatchedModel, UnmatchedRow } from './scanUnmatchedTypes'

type Props = Pick<
  ScanUnmatchedModel,
  | 'badMatchReasons'
  | 'loading'
  | 'error'
  | 'setError'
  | 'setPathModal'
  | 'setActionStatus'
  | 'busyId'
  | 'selectedIds'
  | 'setSelectedIds'
  | 'searchNames'
  | 'setSearchNames'
  | 'setReloadKey'
  | 'sort'
  | 'visibleRows'
  | 'runRowAction'
  | 'toggleSelected'
  | 'toggleIgnore'
  | 'markKind'
  | 'saveSearchName'
  | 'retryMatch'
  | 'placeUpdate'
  | 'saveBadMatch'
  | 'deleteFolderFromDisk'
  | 'toggleSort'
> & { onResolveDuplicate: (row: UnmatchedRow) => void }
export function ScanUnmatchedTable({
  badMatchReasons,
  loading,
  error,
  setError,
  setPathModal,
  setActionStatus,
  busyId,
  selectedIds,
  setSelectedIds,
  searchNames,
  setSearchNames,
  setReloadKey,
  sort,
  visibleRows,
  runRowAction,
  toggleSelected,
  toggleIgnore,
  markKind,
  saveSearchName,
  retryMatch,
  placeUpdate,
  saveBadMatch,
  deleteFolderFromDisk,
  toggleSort,
  onResolveDuplicate,
}: Props) {
  const [updateRow, setUpdateRow] = useState<UnmatchedRow | null>(null)
  const [fixRow, setFixRow] = useState<UnmatchedRow | null>(null)
  const [matchRow, setMatchRow] = useState<UnmatchedRow | null>(null)
  const [draft, setDraft] = useState('')
  const draftId = parseLookupId(draft)
  return (
    <div
      className="od-scan-unmatched__table-wrap"
      tabIndex={0}
      aria-label="Unmatched folders table"
    >
      <table className="od-scan-unmatched__table">
        <thead>
          <tr>
            <th scope="col">
              <input
                type="checkbox"
                aria-label="Select visible folders"
                checked={
                  visibleRows.length > 0 &&
                  visibleRows.every((row) => selectedIds.has(String(row.id)))
                }
                onChange={(event) =>
                  setSelectedIds((current) => {
                    const next = new Set(current)
                    visibleRows.forEach((row) =>
                      event.target.checked ? next.add(String(row.id)) : next.delete(String(row.id)),
                    )
                    return next
                  })
                }
              />
            </th>
            {(
              [
                ['folder', 'Folder'],
                ['status', 'Status'],
                ['library', 'Library'],
                ['system', 'System'],
                ['region', 'Region'],
              ] as const
            ).map(([key, label]) => (
              <th
                key={key}
                scope="col"
                aria-sort={
                  sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'
                }
              >
                <Button
                  type="button"
                  aria-pressed={sort.key === key}
                  className={`od-scan-unmatched__sort${sort.key === key ? ' is-active' : ''}`}
                  onClick={() => toggleSort(key)}
                >
                  {label}
                  {sort.key === key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ' ↕'}
                </Button>
              </th>
            ))}
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {visibleRows.map((row) => (
            <tr key={row.id} data-status={row.status || 'Unknown'}>
              <td>
                <input
                  type="checkbox"
                  aria-label={`Select folder ${row.folder_path || row.id}`}
                  checked={selectedIds.has(String(row.id))}
                  onChange={() => toggleSelected(row.id)}
                />
              </td>
              <td className="od-scan-unmatched__path">
                <label
                  className="od-scan-unmatched__name-label"
                  htmlFor={`unmatched-name-${row.id}`}
                >
                  Search name
                </label>
                <div className="od-scan-unmatched__name-edit od-field-row">
                  <input
                    id={`unmatched-name-${row.id}`}
                    type="text"
                    value={
                      searchNames[String(row.id)] ??
                      row.search_name ??
                      row.folder_name ??
                      row.folder_path?.split(/[\\/]/).filter(Boolean).at(-1) ??
                      ''
                    }
                    onChange={(event) =>
                      setSearchNames((current) => ({
                        ...current,
                        [String(row.id)]: event.target.value,
                      }))
                    }
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        void saveSearchName(row)
                      }
                    }}
                    title="Search name for Fix search; does not rename the folder on disk"
                  />
                  <Button
                    type="button"
                    className="od-scan-unmatched__save"
                    disabled={busyId === row.id}
                    onClick={() => void saveSearchName(row)}
                  >
                    Save
                  </Button>
                  {['Unmatched', 'Pending', 'Duplicate'].includes(row.status || '') &&
                  !row.is_bare_update_package ? (
                    <Button
                      type="button"
                      disabled={loading || busyId !== null}
                      onClick={() => void retryMatch(row)}
                    >
                      Queue rematch
                    </Button>
                  ) : null}
                </div>
                <small className="od-scan-unmatched__on-disk">
                  On disk:{' '}
                  <span title={row.folder_path || undefined}>
                    {row.folder_path?.split(/[\\/]/).filter(Boolean).at(-1) || 'Unknown path'}
                  </span>
                </small>
                <div className="od-scan-unmatched__badges">
                  <span>
                    {detectLeafType(row.folder_path) === 'file-leaf' ? 'ROM files' : 'Folder'}
                  </span>
                  {detectPlatformMismatch(row.folder_path, row.library_name, row.platform_name) ? (
                    <span>Platform mismatch</span>
                  ) : null}
                  {isGarbageScaffolding(row) ? <span>Garbage</span> : null}
                </div>
                {row.matched_game?.name ? (
                  <small className="od-scan-unmatched__match-target">
                    {row.status === 'Duplicate' ? 'Duplicate of' : 'Matched title'}:{' '}
                    {row.matched_game.uuid ? (
                      <a
                        href={`/game_details/${encodeURIComponent(row.matched_game.uuid)}`}
                        target="_blank"
                        rel="noreferrer"
                        title={row.matched_game.path || undefined}
                      >
                        {row.matched_game.name}
                      </a>
                    ) : (
                      row.matched_game.name
                    )}
                    {row.matched_game.path ? (
                      <span className="od-scan-unmatched__match-path">
                        {' '}
                        · {row.matched_game.path.split(/[\\/]/).filter(Boolean).at(-1)}
                      </span>
                    ) : null}
                  </small>
                ) : null}
                {row.transforms?.length || row.stage_e_candidates?.length ? (
                  <details className="od-scan-unmatched__details">
                    <summary>Match details</summary>
                    {row.transforms?.length ? (
                      <ol>
                        {row.transforms.map((step, index) => (
                          <li key={`${step.stage || 'step'}-${index}`}>
                            <strong>{step.stage || 'Name change'}</strong>{' '}
                            <code>{step.before || ''}</code> → <code>{step.after || ''}</code>
                            {step.reason ? ` · ${step.reason}` : ''}
                          </li>
                        ))}
                      </ol>
                    ) : null}
                    {row.stage_e_candidates?.length ? (
                      <ul>
                        {row.stage_e_candidates.map((candidate, index) => (
                          <li key={`${candidate.source || 'catalog'}-${index}`}>
                            {candidate.name || 'Catalog candidate'}
                            {candidate.source ? ` · ${candidate.source}` : ''}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </details>
                ) : null}
              </td>
              <td className="od-scan-unmatched__status">
                <span
                  className={`od-scan-unmatched__status-label od-scan-unmatched__status-label--${String(row.status || 'unknown').toLowerCase()}`}
                >
                  {row.status === 'Ignore' ? 'Ignored' : row.status || 'Unknown'}
                </span>
                {row.why_unmatched ||
                row.unmatched_reason ||
                row.match_reason ||
                row.match_score != null ? (
                  <small className="od-scan-unmatched__why">
                    <strong>Why unmatched?</strong>{' '}
                    {row.why_unmatched ||
                      row.unmatched_reason ||
                      row.match_reason ||
                      'No match reason'}
                    {row.match_score != null ? ` · Match confidence ${row.match_score}` : ''}
                  </small>
                ) : (
                  <small className="od-scan-unmatched__why">
                    {row.status === 'Pending' ? 'Waiting for match review.' : 'No reason recorded.'}
                  </small>
                )}
                {row.status !== 'Duplicate' && (row.search_name || row.suggested_search_name) ? (
                  <small className="od-scan-unmatched__why">
                    Searched as: {row.search_name || row.suggested_search_name}
                  </small>
                ) : null}
                {row.match_candidates?.length && !row.matched_game?.name ? (
                  <small className="od-scan-unmatched__why">
                    Closest catalog matches:{' '}
                    {row.match_candidates.map((hit, index) => {
                      const label =
                        hit.score != null && hit.score > 0
                          ? `${hit.name} (${Math.round(hit.score * 100)}%)`
                          : hit.name
                      return (
                        <span key={`${hit.igdb_id ?? hit.name}-${index}`}>
                          {index > 0 ? ', ' : ''}
                          {hit.igdb_id && hit.igdb_id > 0 && row.status !== 'Duplicate' ? (
                            <a
                              href={identifyHref(row, hit.igdb_id)}
                              title={`Use ${hit.name} for this folder: opens Manual identify filled in from IGDB ${hit.igdb_id}`}
                            >
                              {label}
                            </a>
                          ) : (
                            label
                          )}
                        </span>
                      )
                    })}
                  </small>
                ) : null}
                {row.suggested_candidate_name && !row.matched_game?.name ? (
                  <small className="od-scan-unmatched__why">
                    Candidate: {row.suggested_candidate_name}
                  </small>
                ) : null}
                {row.bad_match_reason ? (
                  <small className="od-scan-unmatched__why">
                    Flagged:{' '}
                    {badMatchReasons.find((reason) => reason.id === row.bad_match_reason)?.label ||
                      row.bad_match_reason}
                  </small>
                ) : null}
              </td>
              <td>{row.library_name || '—'}</td>
              <td>{row.platform_name || '—'}</td>
              <td>{row.rom_region || '—'}</td>
              <td className="od-scan-unmatched__row-actions">
                {canQuickMatch(row) ? (
                  <Button
                    type="button"
                    variant="primary"
                    className="od-scan-unmatched__quick"
                    disabled={busyId !== null}
                    title="Pick the right catalog title; it is applied on click"
                    onClick={() => setMatchRow(row)}
                  >
                    Fix match
                  </Button>
                ) : row.status === 'Duplicate' ? (
                  <Button
                    type="button"
                    variant="primary"
                    className="od-scan-unmatched__quick"
                    disabled={busyId !== null}
                    title="Compare both copies and pick the one to keep"
                    onClick={() => onResolveDuplicate(row)}
                  >
                    Resolve
                  </Button>
                ) : null}
                <UnmatchedRowMenu
                  row={row}
                  busy={busyId === row.id}
                  badMatchReasons={badMatchReasons}
                  onFixSearch={() => {
                    setDraft(
                      searchNames[String(row.id)] ??
                        row.search_name ??
                        row.suggested_search_name ??
                        row.folder_name ??
                        '',
                    )
                    setFixRow(row)
                  }}
                  onFixMatch={canQuickMatch(row) ? () => setMatchRow(row) : undefined}
                  onReview={() => setReloadKey((n) => n + 1)}
                  onOpenPath={() => setPathModal(String(row.folder_path || ''))}
                  onMarkKind={(value, label) => void markKind(row, value, label)}
                  onPlaceUpdate={() => setUpdateRow(row)}
                  onRetry={() => void retryMatch(row)}
                  onBadMatch={(reason) => void saveBadMatch(row, reason)}
                  onToggleIgnore={() => void toggleIgnore(row, null)}
                  onDuplicate={(action) => void runRowAction(row, action)}
                  onResolveDuplicate={() => onResolveDuplicate(row)}
                  onClear={async () => {
                    if (
                      !(await confirmAction({
                        title: 'Remove this entry from the unmatched list?',
                        confirmLabel: 'Remove',
                      }))
                    )
                      return
                    void postJson('/api/unmatched_folders/batch/clear', {
                      ids: [String(row.id)],
                    })
                      .then(() => {
                        setActionStatus('Entry removed successfully.')
                        setReloadKey((value) => value + 1)
                      })
                      .catch(setError)
                  }}
                  onDeleteFromDisk={() => void deleteFolderFromDisk(row)}
                />
              </td>
            </tr>
          ))}
          {!loading && !error && visibleRows.length === 0 ? (
            <tr>
              <td colSpan={7}>No folders for this filter.</td>
            </tr>
          ) : null}
        </tbody>
      </table>
      {updateRow && (
        <PlaceUpdateDialog
          row={updateRow}
          busy={busyId !== null}
          onClose={() => setUpdateRow(null)}
          onPlace={(name, uuid) => placeUpdate(updateRow, name, uuid)}
        />
      )}
      {matchRow && (
        <QuickMatchDialog
          heading="Fix match"
          subject={matchRow.folder_path || matchRow.folder_name || ''}
          initialQuery={quickMatchQuery(matchRow)}
          target={{
            kind: 'folder',
            fullDiskPath: String(matchRow.folder_path || ''),
            libraryUuid: String(matchRow.library_uuid || ''),
          }}
          suggestions={(matchRow.match_candidates || [])
            .filter((hit) => hit.igdb_id && hit.igdb_id > 0)
            .map((hit) => ({ id: Number(hit.igdb_id), name: hit.name, score: hit.score }))}
          manualHref={identifyHref(matchRow)}
          onClose={() => setMatchRow(null)}
          onApplied={(message) => {
            setMatchRow(null)
            setActionStatus(message)
            setReloadKey((value) => value + 1)
          }}
        />
      )}
      {fixRow && (
        <Modal open label="Fix search" onClose={() => setFixRow(null)}>
          <section className="od-admin-panel">
            <h2>Fix search</h2>
            <p>{fixRow.folder_name || fixRow.folder_path}</p>
            <form
              onSubmit={(event) => {
                event.preventDefault()
                if (draftId) return
                void saveSearchName(fixRow, draft).then((saved) => {
                  if (!saved) return
                  setSearchNames((current) => ({ ...current, [String(fixRow.id)]: draft.trim() }))
                  setFixRow(null)
                })
              }}
            >
              <label>
                Search name
                <input
                  className="od-admin-input"
                  value={draft}
                  required
                  onChange={(event) => setDraft(event.target.value)}
                />
              </label>
              {draftId ? (
                <PageStatus announcement="status" className="od-scan-unmatched__why">
                  That is {draftId.kind === 'igdb' ? 'an' : 'a'} {draftId.label}, not a name. Scans
                  search by name, so look it up in Manual identify instead.
                </PageStatus>
              ) : null}
              {draftId ? (
                <a
                  className="od-cbtn od-cbtn--primary"
                  href={
                    draftId.kind === 'igdb'
                      ? identifyHref(fixRow, draftId.id)
                      : identifyHref(fixRow, null, draftId.term)
                  }
                >
                  Look up {draftId.label}
                </a>
              ) : (
                <Button type="submit" disabled={busyId !== null || !draft.trim()}>
                  Save search name
                </Button>
              )}
              <Button onClick={() => setFixRow(null)}>Cancel</Button>
            </form>
          </section>
        </Modal>
      )}
    </div>
  )
}
