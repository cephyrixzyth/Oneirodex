import { useEffect, useState } from 'react'
import { Button, PageStatus } from '@oneirodex/ui'
import { getJson, postJson } from '../api/adminApi'
import { Page } from '../components/Page'
import { QuickMatchDialog } from '../components/QuickMatchDialog'

export type SuspectedMismatch = {
  game_uuid: string
  name: string
  igdb_id?: number | null
  folder_name: string
  folder_title?: string | null
  score: number | null
  reasons?: Array<'system' | 'name'>
  other_systems?: string[]
  library_uuid: string
  library_name: string
  library_platform?: string | null
  match_checked_at?: string | null
}
type LibraryOption = { uuid: string; name: string }
const PAGE_SIZE = 100

/** Why a row is listed, in words. */
export function mismatchReasons(row: SuspectedMismatch): string[] {
  const reasons: string[] = []
  if (row.other_systems?.length)
    reasons.push(
      `Catalog lists it on ${row.other_systems.join(', ')}, not ${row.library_platform || 'this library’s system'}`,
    )
  if (row.score !== null && (row.reasons ? row.reasons.includes('name') : true))
    reasons.push(`Name fits ${Math.round(row.score * 100)}%`)
  return reasons
}

/**
 * Identified games whose match looks wrong: the folder or ROM file name does
 * not fit the title, or the catalog entry is for another system. PC scans
 * already re-check name mismatches on their own and only change a match that
 * clearly fits better; this page lets a person look at the rest: keep a
 * correct match, queue a re-check, or change it: Change match opens catalog titles for the
 * folder already searched, and clicking one applies it.
 */
export function SuspectedMismatchesPage() {
  const [libraries, setLibraries] = useState<LibraryOption[]>([])
  const [library, setLibrary] = useState('')
  const [offset, setOffset] = useState(0)
  const [items, setItems] = useState<SuspectedMismatch[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [changing, setChanging] = useState<SuspectedMismatch | null>(null)

  useEffect(() => {
    getJson('/api/get_libraries')
      .then((rows) => setLibraries(Array.isArray(rows) ? (rows as LibraryOption[]) : []))
      .catch(() => setLibraries([]))
  }, [])

  useEffect(() => {
    let live = true
    setLoading(true)
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) })
    if (library) params.set('library_uuid', library)
    getJson(`/api/unmatched_folders/suspected_mismatches?${params}`)
      .then((data) => {
        if (!live) return
        setItems(Array.isArray(data.items) ? data.items : [])
        setTotal(Number(data.total) || 0)
        setError('')
      })
      .catch((err) => {
        if (live)
          setError(err instanceof Error ? err.message : 'Unable to load suspected mismatches.')
      })
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
    }
  }, [library, offset, reloadKey])

  async function keep(row: SuspectedMismatch) {
    setBusy(row.game_uuid)
    try {
      await postJson('/api/unmatched_folders/suspected_mismatches/keep', {
        game_uuids: [row.game_uuid],
      })
      setStatus(`Kept ${row.name}. It will not be listed or re-checked again.`)
      setReloadKey((value) => value + 1)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to keep this match.')
    } finally {
      setBusy(null)
    }
  }

  async function recheck(row: SuspectedMismatch) {
    setBusy(row.game_uuid)
    try {
      await postJson('/api/unmatched_folders/recheck', { game_uuids: [row.game_uuid] })
      setStatus(
        `Re-check queued for ${row.name}. It changes only if another title fits the folder clearly better, or fits as well and is on this library’s system; see Activity.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to queue a re-check.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <Page
      title="Suspected mismatches"
      lede="Identified games whose folder or file name does not fit their title, or whose catalog entry is for another system. Keep the ones that are right; re-check or change the others."
      className="od-suspected-mismatches"
    >
      <section className="od-admin-panel" aria-label="Suspected mismatch filters">
        <label className="od-admin-field">
          Library
          <select
            className="od-admin-input"
            value={library}
            onChange={(event) => {
              setLibrary(event.target.value)
              setOffset(0)
            }}
          >
            <option value="">All libraries</option>
            {libraries.map((row) => (
              <option key={row.uuid} value={row.uuid}>
                {row.name}
              </option>
            ))}
          </select>
        </label>
      </section>
      {status ? <PageStatus announcement="status">{status}</PageStatus> : null}
      {error ? <PageStatus announcement="alert">{error}</PageStatus> : null}
      <div className="od-admin-table-wrap">
        <table className="od-data-table">
          <caption>
            {loading
              ? 'Loading suspected mismatches…'
              : `${total} suspected ${total === 1 ? 'mismatch' : 'mismatches'}`}
          </caption>
          <thead>
            <tr>
              <th scope="col">Matched title</th>
              <th scope="col">Folder</th>
              <th scope="col">Why</th>
              <th scope="col">Library</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.game_uuid}>
                <td>
                  <a
                    href={`/game_details/${encodeURIComponent(row.game_uuid)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {row.name}
                  </a>
                  {row.igdb_id ? <small> · IGDB {row.igdb_id}</small> : null}
                </td>
                <td>
                  {row.folder_name}
                  {row.folder_title && row.folder_title !== row.folder_name ? (
                    <small> · read as {row.folder_title}</small>
                  ) : null}
                </td>
                <td>
                  {mismatchReasons(row).map((reason) => (
                    <div key={reason}>{reason}</div>
                  ))}
                </td>
                <td>{row.library_name}</td>
                <td>
                  <Button
                    type="button"
                    className="od-suspected-mismatches__keep"
                    disabled={busy !== null}
                    onClick={() => void keep(row)}
                  >
                    Keep match
                  </Button>
                  <Button
                    type="button"
                    className="od-suspected-mismatches__recheck"
                    disabled={busy !== null}
                    onClick={() => void recheck(row)}
                  >
                    Re-check
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    className="od-suspected-mismatches__change"
                    disabled={busy !== null}
                    onClick={() => {
                      setStatus('')
                      setChanging(row)
                    }}
                  >
                    Change match
                  </Button>
                </td>
              </tr>
            ))}
            {!loading && !error && items.length === 0 ? (
              <tr>
                <td colSpan={5}>No suspected mismatches.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {total > PAGE_SIZE ? (
        <div className="od-admin-actions-row">
          <Button
            type="button"
            className="od-suspected-mismatches__page"
            disabled={offset === 0 || loading}
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
          >
            Previous
          </Button>
          <Button
            type="button"
            className="od-suspected-mismatches__page"
            disabled={offset + PAGE_SIZE >= total || loading}
            onClick={() => setOffset(offset + PAGE_SIZE)}
          >
            Next
          </Button>
        </div>
      ) : null}
      {changing ? (
        <QuickMatchDialog
          heading={`Change match · ${changing.name}`}
          subject={changing.folder_name}
          initialQuery={changing.folder_title || changing.folder_name || changing.name}
          target={{ kind: 'game', gameUuid: changing.game_uuid }}
          currentId={changing.igdb_id}
          manualHref={`/game_edit/${encodeURIComponent(changing.game_uuid)}`}
          onClose={() => setChanging(null)}
          onApplied={(message) => {
            setChanging(null)
            setStatus(message)
            setReloadKey((value) => value + 1)
          }}
        />
      ) : null}
    </Page>
  )
}
