import { useEffect, useState, type FormEvent } from 'react'
import { Button, PageStatus } from '@oneirodex/ui'
import { getJson, putJson } from '../api/adminApi'
import { errorText } from '../utils/errorText'
import { CollapsibleAdminCard } from './CollapsibleAdminCard'

interface Rules {
  approve_members: number[]
  approve_systems: string[]
  weekly_limit: number | null
}

interface State {
  rules: Rules
  members: { id: number; name: string }[]
  systems: { id: string; name: string }[]
}

const URL = '/api/admin/request-rules'

/** Which game requests are approved at once, and how many a week each member may send. */
export function RequestRulesPanel() {
  const [state, setState] = useState<State | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    getJson(URL)
      .then((data: State) => setState(data))
      .catch((cause) => setError(errorText(cause) || 'Could not load the request rules.'))
  }, [])

  const rules = state?.rules
  const set = (change: Partial<Rules>) => {
    setMessage('')
    setState((current) => current && { ...current, rules: { ...current.rules, ...change } })
  }
  const toggled = <T,>(list: T[], item: T) =>
    list.includes(item) ? list.filter((entry) => entry !== item) : [...list, item]

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      setState((await putJson(URL, rules)) as State)
      setMessage('Saved.')
    } catch (cause) {
      setError(errorText(cause) || 'Could not save the request rules.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <CollapsibleAdminCard title="Request rules">
      <p className="od-admin-muted">
        Requests wait for a librarian unless a rule here approves them. A request is approved at
        once when its member or its system is ticked.
      </p>
      <PageStatus
        error={error || null}
        loading={!state && !error}
        loadingMessage="Loading request rules…"
      />
      {state && rules ? (
        <form className="od-admin-form" onSubmit={(event) => void save(event)}>
          <label className="od-admin-field">
            Requests per member in 7 days
            <input
              className="od-admin-input"
              type="number"
              min={1}
              max={1000}
              placeholder="No limit"
              value={rules.weekly_limit ?? ''}
              onChange={(event) =>
                set({ weekly_limit: event.target.value ? Number(event.target.value) : null })
              }
            />
          </label>
          <p className="od-admin-hint">Librarians and admins have no limit.</p>
          <fieldset className="od-admin-fieldset">
            <legend>Approve everything from</legend>
            {state.members.map((member) => (
              <label key={member.id} className="od-admin-check">
                <input
                  type="checkbox"
                  checked={rules.approve_members.includes(member.id)}
                  onChange={() =>
                    set({ approve_members: toggled(rules.approve_members, member.id) })
                  }
                />
                {member.name}
              </label>
            ))}
          </fieldset>
          <fieldset className="od-admin-fieldset">
            <legend>Approve everything for</legend>
            {rules.approve_systems.map((id) => {
              const name = state.systems.find((system) => system.id === id)?.name ?? id
              return (
                <label key={id} className="od-admin-check">
                  <input
                    type="checkbox"
                    checked
                    onChange={() => set({ approve_systems: toggled(rules.approve_systems, id) })}
                  />
                  {name}
                </label>
              )
            })}
            <select
              className="od-admin-input"
              aria-label="Add a system"
              value=""
              onChange={(event) =>
                set({ approve_systems: [...rules.approve_systems, event.target.value] })
              }
            >
              <option value="">Add a system…</option>
              {state.systems
                .filter((system) => !rules.approve_systems.includes(system.id))
                .map((system) => (
                  <option key={system.id} value={system.id}>
                    {system.name}
                  </option>
                ))}
            </select>
          </fieldset>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save request rules'}
          </Button>
        </form>
      ) : null}
      {message ? (
        <PageStatus announcement="status" className="od-admin-muted">
          {message}
        </PageStatus>
      ) : null}
    </CollapsibleAdminCard>
  )
}
