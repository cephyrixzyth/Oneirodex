import { useEffect, useId, useState } from 'react'
import { Button, Modal, PageStatus } from '@oneirodex/ui'
import { errorText } from '../utils/errorText'
import { folderBasename, formatByteSize, formatDiskDate } from '../components/unmatchedDupe'
import {
  DUPLICATE_CHOICES,
  type DuplicateChoice,
  folderDeleteBlocker,
  libraryCopy,
  pathsOverlap,
  resolveDuplicate,
} from './duplicateResolve'
import type { UnmatchedRow } from './scanUnmatchedTypes'
import './DuplicateResolveModal.css'

function CopyCard({
  heading,
  name,
  path,
  size,
  date,
  dateLabel,
  kept,
}: {
  heading: string
  name: string
  path: string
  size: unknown
  date: unknown
  dateLabel: string
  kept: boolean
}) {
  const sizeText = formatByteSize(size)
  const dateText = formatDiskDate(date)
  return (
    <section
      className={`od-dupe-resolve__copy${kept ? ' is-kept' : ' is-dropped'}`}
      aria-label={heading}
    >
      <header>
        <span className="od-dupe-resolve__copy-heading">{heading}</span>
        <span className="od-dupe-resolve__badge">{kept ? 'Keep' : 'Remove'}</span>
      </header>
      <strong className="od-dupe-resolve__name">{name}</strong>
      <code className="od-dupe-resolve__path" title={path}>
        {path || 'No files on the server'}
      </code>
      <dl>
        <div>
          <dt>Size</dt>
          <dd>{sizeText || 'Unknown'}</dd>
        </div>
        <div>
          <dt>{dateLabel}</dt>
          <dd>{dateText || 'Unknown'}</dd>
        </div>
      </dl>
    </section>
  )
}

/**
 * Settle one Duplicate row: show both copies side by side and let the admin
 * pick which one stays. The default keeps the library game and deletes
 * nothing; the two choices that delete files say which copy they delete.
 */
export function DuplicateResolveModal({
  row,
  onClose,
  onResolved,
}: {
  row: UnmatchedRow | null
  onClose: () => void
  onResolved: (message: string) => void
}) {
  const titleId = useId()
  const [choice, setChoice] = useState<DuplicateChoice>('clear')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setChoice('clear')
    setBusy(false)
    setError('')
  }, [row])

  if (!row) return null
  const copy = libraryCopy(row)
  const game = row.matched_game || {}
  const folderName =
    String(row.search_name || row.folder_name || '') || folderBasename(row.folder_path)
  const selected = DUPLICATE_CHOICES.find((item) => item.value === choice) ?? DUPLICATE_CHOICES[0]
  const keepsLibrary = selected.keeps === 'library'

  function unavailable(value: DuplicateChoice): string | null {
    if (value === 'clear') return null
    if (value === 'delete_folder') return folderDeleteBlocker(row as UnmatchedRow)
    if (!copy) return 'The library copy is unknown.'
    if (value === 'replace_delete' && pathsOverlap(copy.path, row?.folder_path))
      return 'This folder and the library copy share files on disk.'
    return null
  }

  async function apply() {
    if (!row || busy) return
    setBusy(true)
    setError('')
    try {
      onResolved(await resolveDuplicate(row, choice))
    } catch (cause) {
      setError(errorText(cause) || 'Could not resolve this duplicate. Nothing was deleted.')
      setBusy(false)
    }
  }

  const confirmLabel =
    choice === 'delete_folder'
      ? 'Delete folder'
      : choice === 'replace_delete'
        ? 'Delete library copy'
        : choice === 'replace_remove'
          ? 'Use this folder'
          : 'Keep library game'

  return (
    <Modal
      open
      onClose={busy ? undefined : onClose}
      labelledBy={titleId}
      className="od-dupe-resolve"
      panelClassName="od-dupe-resolve__panel"
      closeOnEscape={!busy}
      closeOnBackdrop={!busy}
      lockScroll
    >
      <header className="od-dupe-resolve__header">
        <h2 id={titleId}>Resolve duplicate</h2>
        <p className="od-admin-lede">Pick the copy to keep.</p>
      </header>
      <div className="od-dupe-resolve__copies">
        <CopyCard
          heading="In your library"
          name={String(game.name || 'Library game')}
          path={String(game.path || '')}
          size={game.size_bytes}
          date={game.mtime}
          dateLabel="Added"
          kept={keepsLibrary}
        />
        <CopyCard
          heading="Duplicate folder"
          name={folderName || 'Folder'}
          path={String(row.folder_path || '')}
          size={row.size_bytes ?? row.folder_size_bytes}
          date={row.folder_mtime}
          dateLabel="Found"
          kept={!keepsLibrary}
        />
      </div>
      <fieldset className="od-dupe-resolve__choices" disabled={busy}>
        <legend className="visually-hidden">What to do</legend>
        {DUPLICATE_CHOICES.map((item) => {
          const blocked = unavailable(item.value)
          return (
            <label
              key={item.value}
              className={`od-dupe-resolve__choice${item.deletesFiles ? ' is-destructive' : ''}${
                blocked ? ' is-blocked' : ''
              }`}
            >
              <input
                type="radio"
                name={`${titleId}-choice`}
                value={item.value}
                checked={choice === item.value}
                disabled={Boolean(blocked)}
                onChange={() => setChoice(item.value)}
              />
              <span>
                <strong>{item.label}</strong>
                <small>{blocked || item.detail}</small>
              </span>
            </label>
          )
        })}
      </fieldset>
      {error ? <PageStatus error={error} errorMessage="Could not resolve this duplicate." /> : null}
      <footer className="od-dupe-resolve__actions">
        <Button type="button" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          variant={selected.deletesFiles ? 'danger' : 'primary'}
          disabled={busy || Boolean(unavailable(choice))}
          onClick={() => void apply()}
        >
          {busy ? 'Working…' : confirmLabel}
        </Button>
      </footer>
    </Modal>
  )
}
