import { useCallback, useEffect, useState } from 'react'
import { Button, PageStatus, confirmAction } from '@oneirodex/ui'
import { deleteJson, getJson, postJson } from '../api/adminApi'
import { errorText } from '../utils/errorText'
import { CollapsibleAdminCard } from './CollapsibleAdminCard'

interface BackupRow {
  name: string
  size_bytes: number
  created_at: string
}

interface BackupSummary {
  folder: string
  keep: number
  auto: boolean
  backups: BackupRow[]
  restore_example: string | null
  keyring_note: string
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function asSummary(data: unknown): BackupSummary {
  const raw = (data || {}) as Partial<BackupSummary>
  return {
    folder: String(raw.folder || ''),
    keep: Number(raw.keep || 0),
    auto: Boolean(raw.auto),
    backups: Array.isArray(raw.backups) ? raw.backups : [],
    restore_example: raw.restore_example || null,
    keyring_note: String(raw.keyring_note || ''),
  }
}

/** System › Server: take, download and prune database backups. */
export function BackupsPanel() {
  const [summary, setSummary] = useState<BackupSummary | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const load = useCallback(async () => {
    try {
      setSummary(asSummary(await getJson('/api/admin/backups')))
      setError('')
    } catch (cause) {
      setError(errorText(cause) || 'Could not load backups.')
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function backUpNow() {
    setBusy(true)
    setMessage('')
    try {
      const data = (await postJson('/api/admin/backups', {})) as BackupSummary & {
        backup: BackupRow
      }
      setSummary(asSummary(data))
      setMessage(`Saved ${data.backup.name} (${formatSize(data.backup.size_bytes)}).`)
      setError('')
    } catch (cause) {
      setError(errorText(cause) || 'The backup did not finish.')
    } finally {
      setBusy(false)
    }
  }

  async function remove(name: string) {
    if (
      !(await confirmAction({
        title: `Delete ${name}?`,
        body: 'The backup file is removed from the server and cannot be brought back.',
        confirmLabel: 'Delete backup',
        tone: 'danger',
      }))
    )
      return
    try {
      setSummary(asSummary(await deleteJson(`/api/admin/backups/${encodeURIComponent(name)}`)))
    } catch (cause) {
      setError(errorText(cause) || 'Could not delete that backup.')
    }
  }

  return (
    <CollapsibleAdminCard title="Backups">
      <p className="od-admin-muted">
        A copy of the database (members, play history, settings, collections) taken while Oneirodex
        keeps running.{' '}
        {summary
          ? summary.auto
            ? `One is made every night and the newest ${summary.keep} are kept in ${summary.folder}.`
            : `Nightly backups are off (ONEIRODEX_AUTO_BACKUP). Backups go to ${summary.folder}.`
          : null}{' '}
        Game files, covers and uploads are not included.
      </p>
      {summary?.keyring_note ? <p className="od-admin-muted">{summary.keyring_note}</p> : null}
      <div className="od-btn-bar">
        <Button variant="primary" onClick={() => void backUpNow()} disabled={busy}>
          {busy ? 'Backing up…' : 'Back up now'}
        </Button>
      </div>
      {message ? (
        <PageStatus announcement="status" className="od-admin-muted">
          {message}
        </PageStatus>
      ) : null}
      <PageStatus error={error || null} loading={!summary && !error} loadingMessage="Loading…" />
      {summary && summary.backups.length ? (
        <table className="od-admin-table">
          <thead>
            <tr>
              <th>Backup</th>
              <th>Made</th>
              <th>Size</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {summary.backups.map((row) => (
              <tr key={row.name}>
                <td>{row.name}</td>
                <td>{new Date(row.created_at).toLocaleString()}</td>
                <td>{formatSize(row.size_bytes)}</td>
                <td>
                  <a
                    className="od-btn od-btn--sm"
                    href={`/api/admin/backups/${encodeURIComponent(row.name)}`}
                    download
                  >
                    Download
                  </a>{' '}
                  <Button size="sm" variant="ghost" onClick={() => void remove(row.name)}>
                    Delete
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : summary ? (
        <p className="od-admin-muted">No backups yet.</p>
      ) : null}
      {summary?.restore_example ? (
        <details>
          <summary>How to restore</summary>
          <p className="od-admin-muted">
            Restoring replaces the whole database, so it is a command, not a button. Stop the
            Oneirodex app (leave the database running), then run inside the container:
          </p>
          <pre>
            <code>{summary.restore_example}</code>
          </pre>
          <p className="od-admin-muted">
            Put your key ring files back first if you moved to a new server, then start Oneirodex
            again.
          </p>
        </details>
      ) : null}
    </CollapsibleAdminCard>
  )
}
