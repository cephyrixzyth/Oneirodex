import { useEffect, useId, useState } from 'react'
import { Button, Modal } from '@oneirodex/ui'
import {
  fetchSaveHistory,
  restoreSaveVersion,
  slotLabel,
  type GameSave,
  type GameSaveGeneration,
} from '../api/saves'
import { formatRelativeTime } from '../utils/formatRelativeTime'
import { showToast } from '../utils/toast'
import { PageStatus } from './PageStatus'

export function formatSaveSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatWhen(iso: string | null): string {
  if (!iso) return 'Unknown time'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Unknown time'
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function sizeChange(current: number, version: number): string {
  const diff = version - current
  if (diff === 0) return 'Same size as your current save.'
  const word = diff > 0 ? 'larger' : 'smaller'
  return `${formatSaveSize(Math.abs(diff))} ${word} than your current save.`
}

/**
 * Earlier versions of one save slot, with a preview step before restoring.
 * Every replaced save is kept by the server, so restoring keeps the current
 * one in this list too: a restore can always be undone from here.
 */
export function SaveHistoryDialog({
  gameUuid,
  save,
  canRestore,
  onClose,
  onRestored,
}: {
  gameUuid: string
  save: GameSave
  canRestore: boolean
  onClose: () => void
  onRestored: () => void
}) {
  const titleId = useId()
  const label = slotLabel(save.slot_name)
  const [versions, setVersions] = useState<GameSaveGeneration[]>([])
  const [nextBefore, setNextBefore] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [reloadTick, setReloadTick] = useState(0)
  const [preview, setPreview] = useState<GameSaveGeneration | null>(null)
  const [restoring, setRestoring] = useState(false)
  const [restoreError, setRestoreError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    setLoading(true)
    setError(null)
    fetchSaveHistory(gameUuid, save.slot_name, { signal: controller.signal })
      .then((data) => {
        if (!active) return
        setVersions(data.versions)
        setNextBefore(data.nextBefore)
        setLoading(false)
      })
      .catch((err: { name?: string }) => {
        if (!active || err?.name === 'AbortError') return
        setError(err)
        setLoading(false)
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [gameUuid, save.slot_name, reloadTick])

  async function loadMore() {
    if (!nextBefore || loadingMore) return
    setLoadingMore(true)
    try {
      const data = await fetchSaveHistory(gameUuid, save.slot_name, { before: nextBefore })
      setVersions((rows) => [...rows, ...data.versions])
      setNextBefore(data.nextBefore)
    } catch (err) {
      showToast((err as Error)?.message || 'Could not read older versions.', 'error')
    } finally {
      setLoadingMore(false)
    }
  }

  async function handleRestore() {
    if (!preview || restoring) return
    setRestoring(true)
    setRestoreError('')
    try {
      await restoreSaveVersion(gameUuid, save.slot_name, preview.id, save.revision)
      showToast(`Restored ${label} from ${formatWhen(preview.retained_at)}`, 'success')
      onRestored()
    } catch (err) {
      const status = (err as { status?: number })?.status
      setRestoreError(
        status === 409
          ? 'This save changed after you opened it. Close and reopen history to see the latest version.'
          : (err as Error)?.message || 'Could not restore that version.',
      )
      setRestoring(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      labelledBy={titleId}
      panelClassName="od-modal-default__panel od-save-history"
    >
      <h2 id={titleId} className="od-save-history__title">
        {preview ? `Restore ${label}?` : `${label}: earlier versions`}
      </h2>
      {preview ? (
        <div className="od-save-history__preview" data-testid="save-restore-preview">
          <dl className="od-save-history__compare">
            <div>
              <dt>Now</dt>
              <dd>
                Saved {formatRelativeTime(save.updated_at)} · {formatSaveSize(save.size_bytes)}
              </dd>
            </div>
            <div>
              <dt>After restoring</dt>
              <dd>
                Version kept {formatWhen(preview.retained_at)} ·{' '}
                {formatSaveSize(preview.size_bytes)}
              </dd>
            </div>
          </dl>
          <p className="od-save-history__note">{sizeChange(save.size_bytes, preview.size_bytes)}</p>
          <p className="od-save-history__note">
            Your current save is kept in this list, so you can switch back later.
            {save.is_state ? ' Progress made after this version will not be loaded.' : ''}
          </p>
          {restoreError ? (
            <p className="od-save-history__error" role="alert">
              {restoreError}
            </p>
          ) : null}
          <div className="od-save-history__buttons">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setPreview(null)}
              disabled={restoring}
            >
              Back
            </Button>
            <Button type="button" variant="primary" onClick={handleRestore} disabled={restoring}>
              {restoring ? 'Restoring…' : 'Restore this version'}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <p className="od-save-history__note">
            Each time this save is replaced, the old copy is kept here.
          </p>
          <PageStatus
            loading={loading}
            loadingMessage="Reading earlier versions…"
            error={error}
            onRetry={() => setReloadTick((n) => n + 1)}
            errorMessage="Could not read earlier versions."
            inline
          />
          {loading || error ? null : versions.length === 0 ? (
            <p className="od-save-history__note">No earlier versions yet.</p>
          ) : (
            <ul className="od-save-history__list">
              {versions.map((row) => (
                <li key={row.id} className="od-save-history__row">
                  <span className="od-save-history__meta">
                    <strong>{formatWhen(row.retained_at)}</strong>
                    <span className="od-save-history__size">{formatSaveSize(row.size_bytes)}</span>
                  </span>
                  {canRestore ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setRestoreError('')
                        setPreview(row)
                      }}
                      aria-label={`Preview restoring the version from ${formatWhen(row.retained_at)}`}
                    >
                      Preview restore
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          <div className="od-save-history__buttons">
            {nextBefore ? (
              <Button type="button" variant="ghost" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? 'Loading…' : 'Show older'}
              </Button>
            ) : null}
            <Button type="button" variant="primary" onClick={onClose}>
              Close
            </Button>
          </div>
        </>
      )}
    </Modal>
  )
}
