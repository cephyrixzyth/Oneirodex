import { useEffect, useState } from 'react'
import { PageStatus } from '@oneirodex/ui'
import { getJson } from '../api/adminApi'
import { Page } from '../components/Page'

export type UpdatePlanItem = {
  id: string
  folder_name: string
  source_relative: string
  title: string
  class: 'unambiguous' | 'new_game' | 'ambiguous'
  reason?: string | null
  game_uuid?: string | null
  game_name?: string | null
  destination_relative?: string | null
  creates_game_folder?: boolean
  new_game_relative?: string
  blocked?: string | null
}
export type UpdatePlanLibrary = {
  library_uuid: string
  library_name: string
  available: boolean
  read_only: boolean
  note?: string | null
  counts: Record<string, number>
  items: UpdatePlanItem[]
}
type LibraryOption = { uuid: string; name: string }

const GROUPS: { key: UpdatePlanItem['class']; title: string; empty: string }[] = [
  { key: 'unambiguous', title: 'Matches one game', empty: 'No update matches exactly one game.' },
  {
    key: 'new_game',
    title: 'New game folder',
    empty: 'No update needs a new game folder.',
  },
  {
    key: 'ambiguous',
    title: 'Needs a person (skipped)',
    empty: 'Nothing was skipped.',
  },
]

/**
 * Read-only plan for organizing standalone update folders (phase 1 of
 * docs/dev/update-organization.md). Shows where each update in Unmatched
 * would move and why some are skipped or blocked. Nothing moves from here.
 */
export function OrganizeUpdatesPage() {
  const [libraries, setLibraries] = useState<LibraryOption[]>([])
  const [library, setLibrary] = useState('')
  const [plans, setPlans] = useState<UpdatePlanLibrary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    getJson('/api/get_libraries')
      .then((rows) => setLibraries(Array.isArray(rows) ? (rows as LibraryOption[]) : []))
      .catch(() => setLibraries([]))
  }, [])

  useEffect(() => {
    let live = true
    setLoading(true)
    const params = new URLSearchParams()
    if (library) params.set('library_uuid', library)
    const query = params.toString()
    getJson(`/api/unmatched_folders/update_plan${query ? `?${query}` : ''}`)
      .then((data) => {
        if (!live) return
        setPlans(Array.isArray(data.libraries) ? data.libraries : [])
        setError('')
      })
      .catch((err) => {
        if (live) setError(err instanceof Error ? err.message : 'Unable to build the update plan.')
      })
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
    }
  }, [library])

  return (
    <Page
      title="Organize updates"
      lede="Where each update folder in Unmatched would go, and why some are skipped. This page only shows the plan; nothing is moved. Use Place update in Unmatched to move one now."
      className="od-organize-updates"
    >
      <section className="od-admin-panel" aria-label="Organize updates filters">
        <label className="od-admin-field">
          Library
          <select
            className="od-admin-input"
            value={library}
            onChange={(event) => setLibrary(event.target.value)}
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
      {loading ? <PageStatus announcement="status">Building the plan…</PageStatus> : null}
      {error ? <PageStatus announcement="alert">{error}</PageStatus> : null}
      {!loading && !error && plans.length === 0 ? (
        <PageStatus announcement="status">No update folders are waiting in Unmatched.</PageStatus>
      ) : null}
      {plans.map((plan) => (
        <section
          key={plan.library_uuid}
          className="od-admin-panel od-organize-updates__library"
          aria-label={plan.library_name}
        >
          <h2>{plan.library_name}</h2>
          <p>
            {plan.counts.ready ?? 0} ready · {plan.counts.blocked ?? 0} blocked ·{' '}
            {plan.counts.ambiguous ?? 0} skipped
          </p>
          {!plan.available ? (
            <p role="note">{plan.note || 'This library is unavailable.'}</p>
          ) : null}
          {plan.read_only ? (
            <p role="note">This library is mounted read-only, so nothing in it can be moved.</p>
          ) : null}
          {GROUPS.map((group) => {
            const rows = plan.items.filter((item) => item.class === group.key)
            return (
              <div key={group.key} className="od-admin-table-wrap">
                <table className="od-data-table">
                  <caption>
                    {group.title} ({rows.length})
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Update folder</th>
                      <th scope="col">Game</th>
                      <th scope="col">
                        {group.key === 'ambiguous' ? 'Why skipped' : 'Would move to'}
                      </th>
                      {group.key === 'ambiguous' ? null : <th scope="col">Check</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((item) => (
                      <tr key={item.id}>
                        <td>
                          {item.folder_name}
                          {item.source_relative !== item.folder_name ? (
                            <small> · in {item.source_relative}</small>
                          ) : null}
                        </td>
                        <td>
                          {item.game_uuid ? (
                            <a
                              href={`/game_details/${encodeURIComponent(item.game_uuid)}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {item.game_name}
                            </a>
                          ) : (
                            <span>{item.title || 'Unknown'} (new)</span>
                          )}
                        </td>
                        {group.key === 'ambiguous' ? (
                          <td>
                            {item.reason}{' '}
                            <a href="/scan_management?active_tab=unmatched">Place update</a>
                          </td>
                        ) : (
                          <>
                            <td>
                              {item.destination_relative || '—'}
                              {item.creates_game_folder && item.new_game_relative ? (
                                <small> · creates {item.new_game_relative}</small>
                              ) : null}
                            </td>
                            <td>{item.blocked ? `Blocked: ${item.blocked}` : 'Ready'}</td>
                          </>
                        )}
                      </tr>
                    ))}
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={group.key === 'ambiguous' ? 3 : 4}>{group.empty}</td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            )
          })}
        </section>
      ))}
    </Page>
  )
}
