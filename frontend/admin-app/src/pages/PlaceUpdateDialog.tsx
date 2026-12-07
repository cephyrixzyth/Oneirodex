import { useEffect, useState } from 'react'
import { Button, Modal, PageStatus } from '@oneirodex/ui'
import { getJson } from '../api/adminApi'
import type { UnmatchedRow } from './scanUnmatchedTypes'

type Candidate = { uuid: string; name: string; year?: number }

export function PlaceUpdateDialog({
  row,
  busy,
  onClose,
  onPlace,
}: {
  row: UnmatchedRow
  busy: boolean
  onClose: () => void
  onPlace: (name: string, uuid?: string) => Promise<boolean>
}) {
  const initial = row.suggested_search_name || row.search_name || ''
  const [draft, setDraft] = useState(initial)
  const [query, setQuery] = useState(initial.trim())
  const [searchAttempt, setSearchAttempt] = useState(0)
  const [name, setName] = useState(initial)
  const [selected, setSelected] = useState<Candidate | null>(null)
  const [results, setResults] = useState<Candidate[]>([])
  const [loading, setLoading] = useState(false)
  const [searchError, setSearchError] = useState(false)
  const [moveFailed, setMoveFailed] = useState(false)

  useEffect(() => {
    if (query.length < 2) return
    const controller = new AbortController()
    setLoading(true)
    setSearchError(false)
    setResults([])
    const params = new URLSearchParams({ q: query })
    getJson(`/api/unmatched/${encodeURIComponent(String(row.id))}/candidates?${params}`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setResults(Array.isArray(data?.items) ? data.items : [])
      })
      .catch(() => {
        if (!controller.signal.aborted) setSearchError(true)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [query, row.id, searchAttempt])

  const exact = results.filter((item) => item.name.toLowerCase() === name.trim().toLowerCase())
  const target = selected ?? (exact.length === 1 ? exact[0] : null)

  return (
    <Modal open label="Place update" onClose={busy ? undefined : onClose}>
      <section className="od-admin-panel">
        <h2>Place update</h2>
        <p>{row.folder_name || row.folder_path}</p>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            setQuery(draft.trim())
            setSearchAttempt((attempt) => attempt + 1)
          }}
        >
          <label className="od-admin-field">
            Search {row.library_name || 'this library'}
            <input
              className="od-admin-input"
              type="search"
              value={draft}
              maxLength={120}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          <Button type="submit" disabled={busy || draft.trim().length < 2}>
            Search catalog
          </Button>
        </form>
        <PageStatus
          loading={loading}
          inline
          loadingMessage="Searching the library…"
          error={searchError ? 'Catalog search is unavailable.' : null}
        />
        <ul className="od-admin-list">
          {results.map((item) => (
            <li key={item.uuid}>
              <Button
                aria-pressed={target?.uuid === item.uuid}
                disabled={busy}
                onClick={() => {
                  setSelected(item)
                  setName(item.name)
                }}
              >
                {item.name}
                {item.year ? ` · ${item.year}` : ''}
              </Button>
            </li>
          ))}
        </ul>
        {query.length >= 2 && !loading && !searchError && !results.length ? (
          <p>No matching titles.</p>
        ) : null}
        {target ? (
          <p>
            <a
              href={`/game_details/${encodeURIComponent(target.uuid)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open {target.name} in a new tab
            </a>
          </p>
        ) : null}
        <form
          onSubmit={(event) => {
            event.preventDefault()
            setMoveFailed(false)
            void onPlace(target?.name || name, target?.uuid).then((saved) => {
              if (saved) onClose()
              else setMoveFailed(true)
            })
          }}
        >
          <label className="od-admin-field">
            Destination game name
            <input
              className="od-admin-input"
              required
              maxLength={255}
              value={name}
              disabled={busy}
              onChange={(event) => {
                setSelected(null)
                setName(event.target.value)
              }}
            />
          </label>
          <p>
            {target
              ? `The update will move into the existing folder for ${target.name}.`
              : 'If there is no matching game, Oneirodex will use a folder with this name under the library root.'}
          </p>
          {moveFailed && (
            <PageStatus error="The update could not be moved. Check the page error before retrying." />
          )}
          <Button type="submit" variant="primary" disabled={busy || loading || !name.trim()}>
            Move update
          </Button>
          <Button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
        </form>
      </section>
    </Modal>
  )
}
