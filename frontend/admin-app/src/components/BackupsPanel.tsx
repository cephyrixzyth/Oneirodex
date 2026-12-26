import { useCallback, useEffect, useState } from 'react'
import { Button, PageStatus, confirmAction } from '@oneirodex/ui'
import { deleteJson, getJson, postJson, putJson } from '../api/adminApi'
import { errorText } from '../utils/errorText'
import { BackupScheduleForm } from './BackupScheduleForm'
import type { BackupRow, BackupSettings, BackupSummary } from './backupTypes'
import { CollapsibleAdminCard } from './CollapsibleAdminCard'

const API = '/api/admin/backups'
const RESTORE_API = '/api/admin/backup-restore'

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function when(value: string): string {
  return new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
}

/** What "Back up now" answers with: the summary plus the new file. */
type BackupAnswer = BackupSummary & { backup?: BackupRow }

function asSummary(data: unknown): BackupAnswer {
  const answer = (data || {}) as Partial<BackupAnswer>
  if (!answer.settings || !answer.restore || !Array.isArray(answer.backups))
    throw new Error('Backups returned an invalid response.')
  return answer as BackupAnswer
}

/** System › Server: schedule, take, download, delete and restore backups. */
export function BackupsPanel() {
  const [summary, setSummary] = useState<BackupSummary | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [backingUp, setBackingUp] = useState(false)
  const [message, setMessage] = useState('')

  const load = useCallback(async () => {
    try {
      setSummary(asSummary(await getJson(API)))
      setError('')
    } catch (cause) {
      setError(errorText(cause) || 'Could not load backups.')
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  /** Run one change. Every backup endpoint answers with the new summary. */
  async function change(
    action: () => Promise<unknown>,
    done: (answer: BackupAnswer) => string,
    failed: string,
  ): Promise<boolean> {
    setBusy(true)
    setMessage('')
    setError('')
    try {
      const answer = asSummary(await action())
      setSummary(answer)
      setMessage(done(answer))
      return true
    } catch (cause) {
      setError(errorText(cause) || failed)
      return false
    } finally {
      setBusy(false)
    }
  }

  async function backUpNow() {
    setBackingUp(true)
    await change(
      () => postJson(API, {}),
      ({ backup }) => (backup ? `Saved ${backup.name} (${formatSize(backup.size_bytes)}).` : ''),
      'The backup did not finish.',
    )
    setBackingUp(false)
  }

  function save(changes: Partial<BackupSettings>) {
    return change(
      () => putJson(API, changes),
      () => 'Backup settings saved.',
      'Could not save the backup settings.',
    )
  }

  async function remove(name: string) {
    const agreed = await confirmAction({
      title: `Delete ${name}?`,
      body: 'The backup file is removed from the server and cannot be brought back.',
      confirmLabel: 'Delete backup',
      tone: 'danger',
    })
    if (!agreed) return
    await change(
      () => deleteJson(`${API}/${encodeURIComponent(name)}`),
      () => `Deleted ${name}.`,
      'Could not delete that backup.',
    )
  }

  async function restore(row: BackupRow) {
    const agreed = await confirmAction({
      title: `Restore the backup from ${when(row.created_at)}?`,
      body:
        'It replaces the whole database the next time Oneirodex restarts. Anything added since ' +
        'this backup is lost, including accounts and play history. The current database is ' +
        'backed up first.',
      confirmLabel: 'Restore at next restart',
      tone: 'danger',
    })
    if (!agreed) return
    await change(
      () => postJson(RESTORE_API, { name: row.name }),
      () => '',
      'Could not set up the restore.',
    )
  }

  function cancelRestore() {
    return change(
      () => deleteJson(RESTORE_API),
      () => 'Restore cancelled.',
      'Could not cancel the restore.',
    )
  }

  const last = summary?.restore.last
  return (
    <CollapsibleAdminCard title="Backups">
      <p className="od-admin-muted">
        A copy of the database (members, play history, settings, collections), made while Oneirodex
        keeps running. Game files, covers and themes are not included. Keep your key ring files and
        secret key separately: saved store sign-ins, two-factor sign-in and encrypted saves can only
        be read with them.
      </p>
      <PageStatus error={error || null} loading={!summary && !error} loadingMessage="Loading…" />
      {message ? (
        <PageStatus announcement="status" className="od-admin-muted">
          {message}
        </PageStatus>
      ) : null}
      {summary ? (
        <>
          {summary.restore.pending ? (
            <PageStatus announcement="status">
              <p>
                <strong>{summary.restore.pending}</strong> will be restored when Oneirodex restarts.
                Restart the container or app now, or cancel.
              </p>
              <Button size="sm" disabled={busy} onClick={() => void cancelRestore()}>
                Cancel restore
              </Button>
            </PageStatus>
          ) : null}
          {last?.ok ? (
            <p className="od-admin-muted">
              Last restore, {when(last.at)}: {last.message}
            </p>
          ) : null}
          {last && !last.ok ? (
            <PageStatus error={`The restore on ${when(last.at)} did not work. ${last.message}`} />
          ) : null}
          {summary.last_error && summary.last_error_at ? (
            <PageStatus
              error={`The backup on ${when(summary.last_error_at)} failed. ${summary.last_error}`}
            />
          ) : null}
          <p>
            {summary.next_run_at
              ? `Next automatic backup: ${when(summary.next_run_at)}.`
              : 'Automatic backups are off.'}
          </p>
          <div className="od-admin-actions-row">
            <Button variant="primary" onClick={() => void backUpNow()} disabled={busy}>
              {backingUp ? 'Backing up…' : 'Back up now'}
            </Button>
          </div>
          {summary.backups.length ? (
            <BackupTable
              rows={summary.backups}
              busy={busy}
              onRestore={(row) => void restore(row)}
              onDelete={(name) => void remove(name)}
            />
          ) : (
            <p className="od-admin-muted">No backups in {summary.folder} yet.</p>
          )}
          <p className="od-admin-muted">
            To use a backup from another server, copy the file into {summary.folder} and reload this
            page.
          </p>
          <BackupScheduleForm summary={summary} busy={busy} onSave={save} />
        </>
      ) : null}
    </CollapsibleAdminCard>
  )
}

function BackupTable({
  rows,
  busy,
  onRestore,
  onDelete,
}: {
  rows: BackupRow[]
  busy: boolean
  onRestore: (row: BackupRow) => void
  onDelete: (name: string) => void
}) {
  return (
    <table className="od-admin-table">
      <thead>
        <tr>
          <th>Made</th>
          <th>Contents</th>
          <th>Size</th>
          <th aria-label="Actions" />
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.name}>
            <td title={row.name}>{when(row.created_at)}</td>
            <td>{row.has_files ? 'Database, saves and uploads' : 'Database'}</td>
            <td>{formatSize(row.size_bytes)}</td>
            <td>
              <a
                className="od-btn od-btn--sm"
                href={`${API}/${encodeURIComponent(row.name)}`}
                download
              >
                Download
              </a>{' '}
              <Button size="sm" disabled={busy} onClick={() => onRestore(row)}>
                Restore
              </Button>{' '}
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDelete(row.name)}>
                Delete
              </Button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
