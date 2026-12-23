import { useEffect, useState } from 'react'
import { Button, PageStatus, confirmAction } from '@oneirodex/ui'
import { getJson, postJson } from '../api/adminApi'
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
export type UpdateMoveRow = {
  id: string
  library_uuid: string
  game_name?: string | null
  folder_name: string
  source_relative: string
  destination_relative: string
  state: 'moving' | 'moved' | 'failed' | 'undone'
  error?: string | null
  created_at?: string | null
}
type MoveSummary = {
  moved: unknown[]
  failed: { id: string; reason: string }[]
  skipped: { id: string; reason: string }[]
  stopped?: string | null
}

type OrganizeMode = 'off' | 'plan' | 'move'
type ModeState = { mode: OrganizeMode; reviewed_run: boolean }

const MODE_LABEL: Record<OrganizeMode, string> = {
  off: 'Do nothing',
  plan: 'Write the plan to Activity',
  move: 'Move ready updates automatically',
}

const STATE_LABEL: Record<UpdateMoveRow['state'], string> = {
  moving: 'In progress',
  moved: 'Moved',
  failed: 'Failed',
  undone: 'Undone',
}

function isReady(item: UpdatePlanItem) {
  return item.class !== 'ambiguous' && !item.blocked && !!item.destination_relative
}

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
 * Organize updates (docs/dev/update-organization.md): shows where each update
 * folder in Unmatched would move and why some are skipped or blocked, moves
 * the ready ones a person selects, and lists recent moves with Undo.
 */
export function OrganizeUpdatesPage() {
  const [libraries, setLibraries] = useState<LibraryOption[]>([])
  const [library, setLibrary] = useState('')
  const [plans, setPlans] = useState<UpdatePlanLibrary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [moves, setMoves] = useState<UpdateMoveRow[]>([])
  const [busy, setBusy] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [modeState, setModeState] = useState<ModeState | null>(null)

  useEffect(() => {
    let live = true
    setModeState(null)
    if (!library) return
    getJson(`/api/unmatched_folders/update_plan/mode?library_uuid=${encodeURIComponent(library)}`)
      .then((data) => {
        if (live) setModeState({ mode: data.mode, reviewed_run: !!data.reviewed_run })
      })
      .catch(() => {
        if (live) setModeState(null)
      })
    return () => {
      live = false
    }
  }, [library, reloadKey])

  async function changeMode(mode: OrganizeMode) {
    setBusy(true)
    try {
      const data = await postJson('/api/unmatched_folders/update_plan/mode', {
        library_uuid: library,
        mode,
      })
      setModeState({ mode: data.mode, reviewed_run: !!data.reviewed_run })
      setStatus(`After each scan: ${MODE_LABEL[data.mode as OrganizeMode] ?? data.mode}.`)
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save the setting.')
    } finally {
      setBusy(false)
    }
  }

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
        const next: UpdatePlanLibrary[] = Array.isArray(data.libraries) ? data.libraries : []
        setPlans(next)
        setSelected(new Set(next.flatMap((plan) => plan.items.filter(isReady).map((i) => i.id))))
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
  }, [library, reloadKey])

  useEffect(() => {
    let live = true
    const query = library ? `?library_uuid=${encodeURIComponent(library)}` : ''
    getJson(`/api/unmatched_folders/update_moves${query}`)
      .then((data) => {
        if (live) setMoves(Array.isArray(data.moves) ? data.moves : [])
      })
      .catch(() => {
        if (live) setMoves([])
      })
    return () => {
      live = false
    }
  }, [library, reloadKey])

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function moveSelected(plan: UpdatePlanLibrary) {
    const items = plan.items.filter((item) => isReady(item) && selected.has(item.id))
    if (items.length === 0) return
    const noun = items.length === 1 ? 'update folder' : 'update folders'
    if (
      !(await confirmAction({
        title: `Move ${items.length} ${noun} in ${plan.library_name}?`,
        body: 'Each move is a rename inside the library and can be undone.',
        confirmLabel: 'Move',
      }))
    )
      return
    setBusy(true)
    setStatus('')
    try {
      const result = (await postJson('/api/unmatched_folders/update_plan/move', {
        library_uuid: plan.library_uuid,
        items: items.map((item) => ({
          id: item.id,
          destination_relative: item.destination_relative,
        })),
      })) as MoveSummary
      const parts = [`Moved ${result.moved.length}`]
      if (result.failed.length) parts.push(`${result.failed.length} failed`)
      if (result.skipped.length) parts.push(`${result.skipped.length} skipped`)
      let message = `${parts.join(', ')}.`
      if (result.stopped) message += ` Stopped: ${result.stopped}.`
      const firstProblem = result.failed[0] || result.skipped[0]
      if (firstProblem) message += ` First problem: ${firstProblem.reason}.`
      setStatus(`${message} Scan the library to register new game folders.`)
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to move the updates.')
    } finally {
      setBusy(false)
      setReloadKey((value) => value + 1)
    }
  }

  async function undo(row: UpdateMoveRow) {
    if (
      !(await confirmAction({
        title: `Move ${row.folder_name} back to ${row.source_relative}?`,
        confirmLabel: 'Move back',
      }))
    )
      return
    setBusy(true)
    try {
      await postJson(`/api/unmatched_folders/update_moves/${encodeURIComponent(row.id)}/undo`)
      setStatus(`Moved ${row.folder_name} back. It is listed in Unmatched again.`)
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to undo this move.')
    } finally {
      setBusy(false)
      setReloadKey((value) => value + 1)
    }
  }

  return (
    <Page
      title="Organize updates"
      lede="Where each update folder in Unmatched would go, and why some are skipped. Select the ready ones and move them; every move is a rename inside the library and can be undone below."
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
        {library && modeState ? (
          <label className="od-admin-field">
            After each scan of this library
            <select
              className="od-admin-input"
              value={modeState.mode}
              disabled={busy}
              onChange={(event) => void changeMode(event.target.value as OrganizeMode)}
            >
              {(Object.keys(MODE_LABEL) as OrganizeMode[]).map((mode) => (
                <option key={mode} value={mode}>
                  {MODE_LABEL[mode]}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {library && modeState?.mode === 'move' && !modeState.reviewed_run ? (
          <p role="note">
            Automatic moves start after you have moved updates in this library yourself once. Until
            then each scan only writes the plan to Activity.
          </p>
        ) : null}
        {library && modeState?.mode === 'move' && modeState.reviewed_run ? (
          <p role="note">
            Each scan moves the ready updates on its own. Skipped and blocked ones wait here, and
            every automatic move shows in Recent moves with Undo.
          </p>
        ) : null}
      </section>
      {loading ? <PageStatus announcement="status">Building the plan…</PageStatus> : null}
      {status ? <PageStatus announcement="status">{status}</PageStatus> : null}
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
          {(plan.counts.ready ?? 0) > 0 ? (
            <div className="od-admin-actions-row">
              <Button
                type="button"
                className="od-organize-updates__move"
                disabled={
                  busy || !plan.items.some((item) => isReady(item) && selected.has(item.id))
                }
                onClick={() => void moveSelected(plan)}
              >
                Move selected ({plan.items.filter((i) => isReady(i) && selected.has(i.id)).length})
              </Button>
            </div>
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
                      {group.key === 'ambiguous' ? null : <th scope="col">Move</th>}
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
                        {group.key === 'ambiguous' ? null : (
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Move ${item.folder_name}`}
                              disabled={!isReady(item) || busy}
                              checked={isReady(item) && selected.has(item.id)}
                              onChange={() => toggle(item.id)}
                            />
                          </td>
                        )}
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
                        <td colSpan={group.key === 'ambiguous' ? 3 : 5}>{group.empty}</td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            )
          })}
        </section>
      ))}
      <section className="od-admin-panel" aria-label="Recent update moves">
        <div className="od-admin-table-wrap">
          <table className="od-data-table">
            <caption>Recent moves ({moves.length})</caption>
            <thead>
              <tr>
                <th scope="col">Update folder</th>
                <th scope="col">From</th>
                <th scope="col">To</th>
                <th scope="col">State</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {moves.map((row) => (
                <tr key={row.id}>
                  <td>{row.folder_name}</td>
                  <td>{row.source_relative}</td>
                  <td>{row.destination_relative}</td>
                  <td>
                    {STATE_LABEL[row.state] ?? row.state}
                    {row.error ? <small> · {row.error}</small> : null}
                  </td>
                  <td>
                    {row.state === 'moved' ? (
                      <Button
                        type="button"
                        className="od-organize-updates__undo"
                        disabled={busy}
                        onClick={() => void undo(row)}
                      >
                        Undo
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
              {moves.length === 0 ? (
                <tr>
                  <td colSpan={5}>No updates have been moved yet.</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </Page>
  )
}
