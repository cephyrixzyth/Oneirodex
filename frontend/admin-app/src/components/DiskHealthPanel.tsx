import { useState } from 'react'
import { Button, PageStatus } from '@oneirodex/ui'
import { getJson } from '../api/adminApi'
import { DataTable, type DataTableColumn } from './DataTable'

type HealthGame = {
  uuid: string
  name?: string | null
  library_uuid?: string
  path?: string | null
}
type IdenticalGroup = { hash_kind: string; hash: string; games: HealthGame[] }
type LooseFile = { library_name?: string; path: string; name: string; size?: number | null }
type DiskHealth = {
  identical: IdenticalGroup[]
  loose_files: LooseFile[]
  missing_paths: HealthGame[]
  counts?: Record<string, number>
  limit?: number
}

function formatBytes(size?: number | null) {
  if (size === null || size === undefined) return '—'
  if (size < 1024) return `${size} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = size / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value.toFixed(1)} ${units[unit]}`
}

/** INSP-23: identical files, loose files and missing paths. Report only. */
export function DiskHealthPanel() {
  const [report, setReport] = useState<DiskHealth | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  async function check() {
    setBusy(true)
    setError(null)
    try {
      const result = (await getJson('/api/library_tools/disk_health')) as DiskHealth
      setReport({
        identical: Array.isArray(result?.identical) ? result.identical : [],
        loose_files: Array.isArray(result?.loose_files) ? result.loose_files : [],
        missing_paths: Array.isArray(result?.missing_paths) ? result.missing_paths : [],
        counts: result?.counts,
        limit: result?.limit,
      })
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const identicalColumns: DataTableColumn[] = [
    {
      key: 'games',
      label: 'Games holding the same file',
      render: (row) =>
        (row as IdenticalGroup).games.map((game) => game.name || game.uuid).join(' · '),
    },
    {
      key: 'paths',
      label: 'Paths',
      render: (row) => (
        <ul className="od-disk-health__paths">
          {(row as IdenticalGroup).games.map((game) => (
            <li key={game.uuid}>
              <code>{game.path || '—'}</code>
            </li>
          ))}
        </ul>
      ),
    },
    { key: 'hash_kind', label: 'Matched by', value: (row) => String(row.hash_kind).toUpperCase() },
  ]
  const looseColumns: DataTableColumn[] = [
    { key: 'library_name', label: 'Library', value: (row) => row.library_name || '—' },
    { key: 'path', label: 'File', render: (row) => <code>{row.path}</code> },
    { key: 'size', label: 'Size', value: (row) => formatBytes(row.size) },
  ]
  const missingColumns: DataTableColumn[] = [
    { key: 'name', label: 'Game', value: (row) => row.name || '—' },
    { key: 'path', label: 'Last known path', render: (row) => <code>{row.path || '—'}</code> },
  ]

  return (
    <section className="od-admin-panel od-disk-health" aria-labelledby="od-disk-health-title">
      <div className="od-admin-panel__toolbar">
        <div>
          <h2 id="od-disk-health-title" className="od-admin-panel-title">
            Disk health
          </h2>
          <p className="od-admin-lede">
            Find games stored twice, files at a library root that no game uses, and games whose
            files have gone. This only reports; nothing is moved or deleted.
          </p>
        </div>
        <Button type="button" onClick={() => void check()} disabled={busy}>
          {busy ? 'Checking…' : report ? 'Check again' : 'Check disks'}
        </Button>
      </div>
      <PageStatus loading={busy} loadingMessage="Checking…" error={error} />
      {report ? (
        <>
          <DataTable
            caption={`Identical files (${report.identical.length})`}
            columns={identicalColumns}
            rows={report.identical}
            getRowKey={(row) => `${row.hash_kind}:${row.hash}`}
            emptyMessage="No game is stored twice. Games without hashes are not compared."
          />
          <DataTable
            caption={`Loose files (${report.loose_files.length})`}
            columns={looseColumns}
            rows={report.loose_files}
            getRowKey={(row) => row.path}
            emptyMessage="Every file at a library root belongs to a game."
          />
          <DataTable
            caption={`Missing paths (${report.missing_paths.length})`}
            columns={missingColumns}
            rows={report.missing_paths}
            getRowKey={(row) => row.uuid}
            emptyMessage="Every game's files were found at the last scan."
          />
          {report.limit ? (
            <p className="od-admin-hint">Each list shows at most {report.limit} entries.</p>
          ) : null}
        </>
      ) : null}
    </section>
  )
}
