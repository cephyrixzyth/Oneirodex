import { useEffect, useId, useRef, useState } from 'react'
import { Button, Modal, PageStatus } from '@oneirodex/ui'
import { getJson, postJson } from '../api/adminApi'
import { errorText } from '../utils/errorText'
import './QuickMatchDialog.css'

/** One catalog title the dialog can apply. */
export type QuickMatchCandidate = {
  id: number
  name: string
  year?: string
  platforms?: string[]
  score?: number | null
  /** Where it came from: the scan's own guess or this search. */
  origin?: 'scan' | 'search'
}

/** What a pick changes: a folder that is not in the library yet, or a game. */
export type QuickMatchTarget =
  { kind: 'folder'; fullDiskPath: string; libraryUuid: string } | { kind: 'game'; gameUuid: string }

type SearchRow = {
  id?: number
  name?: string
  release_dates?: Array<{ date?: number }>
  first_release_date?: number
  platforms?: Array<{ name?: string } | string>
}

function releaseYear(row: SearchRow): string {
  const stamps = [
    row.first_release_date,
    ...(row.release_dates || []).map((entry) => entry?.date),
  ].filter((value): value is number => typeof value === 'number' && value > 0)
  if (!stamps.length) return ''
  return String(new Date(Math.min(...stamps) * 1000).getUTCFullYear())
}

export function searchRowToCandidate(row: SearchRow): QuickMatchCandidate | null {
  const id = Number(row.id)
  if (!Number.isInteger(id) || id < 1 || !row.name) return null
  return {
    id,
    name: row.name,
    year: releaseYear(row),
    platforms: (row.platforms || [])
      .map((entry) => (typeof entry === 'string' ? entry : entry?.name || ''))
      .filter(Boolean)
      .slice(0, 3),
    origin: 'search',
  }
}

/** Send one pick to the server; resolves with the title it now carries. */
export async function applyQuickMatch(
  target: QuickMatchTarget,
  igdbId: number,
): Promise<{ name: string; gameUuid: string }> {
  const result =
    target.kind === 'game'
      ? await postJson(`/api/admin/manual-identify/${encodeURIComponent(target.gameUuid)}/quick`, {
          igdb_id: igdbId,
        })
      : await postJson('/api/admin/manual-identify/quick', {
          igdb_id: igdbId,
          full_disk_path: target.fullDiskPath,
          library_uuid: target.libraryUuid,
        })
  return { name: String(result?.name || ''), gameUuid: String(result?.game_uuid || '') }
}

/**
 * Two-click fix for a wrong or missing match. The list opens already searched
 * (click one), and choosing a title applies it right away (click two). The
 * scan's own closest matches come first. A different search term or the full
 * Manual identify form are still here for the cases a pick can't settle.
 */
export function QuickMatchDialog({
  heading,
  subject,
  initialQuery,
  target,
  suggestions = [],
  manualHref,
  currentId,
  onApplied,
  onClose,
}: {
  heading: string
  /** The folder or file the fix is for, shown under the heading. */
  subject?: string
  initialQuery: string
  target: QuickMatchTarget
  suggestions?: QuickMatchCandidate[]
  manualHref?: string
  /** The game's present catalog ID, labelled and not offered as a fix. */
  currentId?: number | null
  onApplied: (message: string) => void
  onClose: () => void
}) {
  const titleId = useId()
  const [query, setQuery] = useState(initialQuery)
  const [hits, setHits] = useState<QuickMatchCandidate[]>([])
  const [searching, setSearching] = useState(false)
  const [searched, setSearched] = useState(false)
  const [applying, setApplying] = useState<number | null>(null)
  const [error, setError] = useState('')
  const searchSeq = useRef(0)

  async function search(term: string) {
    const clean = term.trim()
    if (!clean) return
    const seq = ++searchSeq.current
    setSearching(true)
    setError('')
    try {
      const data = await getJson(`/api/search_igdb_by_name?${new URLSearchParams({ name: clean })}`)
      if (seq !== searchSeq.current) return
      const rows: SearchRow[] = Array.isArray(data?.results) ? data.results : []
      setHits(
        rows
          .map(searchRowToCandidate)
          .filter((row): row is QuickMatchCandidate => row !== null)
          .slice(0, 8),
      )
    } catch (cause) {
      if (seq === searchSeq.current) {
        setHits([])
        setError(errorText(cause) || 'The catalog search failed.')
      }
    } finally {
      if (seq === searchSeq.current) {
        setSearching(false)
        setSearched(true)
      }
    }
  }

  useEffect(() => {
    void search(initialQuery)
    // Search once on open; later searches come from the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function pick(candidate: QuickMatchCandidate) {
    if (applying !== null) return
    setApplying(candidate.id)
    setError('')
    try {
      const result = await applyQuickMatch(target, candidate.id)
      const name = result.name || candidate.name
      onApplied(
        target.kind === 'game'
          ? `Changed the match to ${name}. Its images are refreshing.`
          : `Identified as ${name}. Its images are downloading.`,
      )
    } catch (cause) {
      setError(errorText(cause) || 'This title could not be applied.')
      setApplying(null)
    }
  }

  const seen = new Set<number>()
  const rows = [...suggestions.map((row) => ({ ...row, origin: 'scan' as const })), ...hits].filter(
    (row) => {
      if (seen.has(row.id)) return false
      seen.add(row.id)
      return true
    },
  )
  const busy = applying !== null

  return (
    <Modal
      open
      onClose={busy ? undefined : onClose}
      labelledBy={titleId}
      className="od-quick-match"
      panelClassName="od-quick-match__panel"
      closeOnEscape={!busy}
      closeOnBackdrop={!busy}
      lockScroll
    >
      <header className="od-quick-match__header">
        <h2 id={titleId}>{heading}</h2>
        {subject ? (
          <p className="od-quick-match__subject" title={subject}>
            {subject}
          </p>
        ) : null}
        <p className="od-admin-lede">Choose the right title. It is applied as soon as you click.</p>
      </header>
      <ul className="od-quick-match__list" aria-busy={searching} aria-label="Catalog titles">
        {rows.map((row) => (
          <li key={row.id}>
            <button
              type="button"
              className="od-quick-match__pick"
              disabled={busy || row.id === currentId}
              onClick={() => void pick(row)}
            >
              <span className="od-quick-match__name">{row.name}</span>
              <span className="od-quick-match__meta">
                {[
                  row.year,
                  row.platforms?.join(', '),
                  row.score != null && row.score > 0 ? `${Math.round(row.score * 100)}% fit` : '',
                  row.origin === 'scan' ? 'Scan’s pick' : '',
                  row.id === currentId ? 'Current match' : '',
                  `IGDB ${row.id}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <span className="od-quick-match__go" aria-hidden="true">
                {applying === row.id ? 'Applying…' : row.id === currentId ? 'Now' : 'Use'}
              </span>
            </button>
          </li>
        ))}
        {searching && !rows.length ? (
          <li className="od-quick-match__empty">Searching the catalog…</li>
        ) : null}
        {!searching && searched && !rows.length && !error ? (
          <li className="od-quick-match__empty">No catalog titles for “{query.trim()}”.</li>
        ) : null}
      </ul>
      {error ? <PageStatus error={error} errorMessage="This title could not be applied." /> : null}
      <form
        className="od-quick-match__search"
        onSubmit={(event) => {
          event.preventDefault()
          void search(query)
        }}
      >
        <label>
          <span className="visually-hidden">Search the catalog</span>
          <input
            className="od-admin-input"
            type="search"
            value={query}
            maxLength={200}
            disabled={busy}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <Button type="submit" disabled={busy || searching || !query.trim()}>
          {searching ? 'Searching…' : 'Search again'}
        </Button>
      </form>
      <footer className="od-quick-match__actions">
        {manualHref ? (
          <a className="od-quick-match__manual" href={manualHref}>
            Open Manual identify
          </a>
        ) : null}
        <Button type="button" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      </footer>
    </Modal>
  )
}
