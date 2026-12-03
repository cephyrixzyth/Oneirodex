import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button, PageStatus } from '@oneirodex/ui'
import { getJson, putJson, postJson } from '../api/adminApi'
import { errorText } from '../utils/errorText'
import { stackedPanelId } from './Page'

type Solver = { enabled: boolean; url: string; provider: string; max_tier: number }
type SolverConfig = { db_enabled?: unknown; url?: unknown; provider?: unknown; max_tier?: unknown }

function solverDraft(config: SolverConfig): Solver {
  if (
    !config ||
    typeof config.db_enabled !== 'boolean' ||
    typeof config.url !== 'string' ||
    typeof config.max_tier !== 'number' ||
    typeof config.provider !== 'string'
  )
    throw new Error('Solver settings returned an invalid response.')
  return {
    enabled: config.db_enabled,
    url: config.url,
    provider: config.provider,
    max_tier: config.max_tier,
  }
}

/**
 * The challenge-solver sidecar for indexers that answer with a browser
 * challenge. It used to sit on the Features page (later System › Modules),
 * away from the indexers it serves; it now renders with them under
 * Connections › Downloads.
 */
export function ChallengeSolverPanel() {
  const [solver, setSolver] = useState<Solver | null>(null)
  const [savedSolver, setSavedSolver] = useState<Solver | null>(null)
  const [effectiveSolver, setEffectiveSolver] = useState(false)
  const [envSolver, setEnvSolver] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadFailed(false)
    setError('')
    getJson('/api/admin/features/settings')
      .then((data) => {
        if (cancelled) return
        const challenge = solverDraft(data.challenge)
        setSolver(challenge)
        setSavedSolver(challenge)
        setEffectiveSolver(Boolean(data.challenge.enabled))
        setEnvSolver(Boolean(data.challenge.env_enabled))
      })
      .catch((err) => {
        if (!cancelled) {
          setError(errorText(err))
          setLoadFailed(true)
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reload])

  async function action(work: () => Promise<void>) {
    if (loading || loadFailed || pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await work()
    } catch (err) {
      setError(errorText(err) || 'Could not complete the action.')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  function saveSolver(event: FormEvent) {
    event.preventDefault()
    void action(async () => {
      const data = await putJson('/api/admin/features/challenge', solver)
      const accepted = solverDraft(data.challenge)
      setSolver(accepted)
      setSavedSolver(accepted)
      setEffectiveSolver(Boolean(data.challenge.enabled))
      setEnvSolver(Boolean(data.challenge.env_enabled))
      setMessage('Solver settings saved. Use Test solver to check the connection.')
    })
  }

  const dirtySolver = JSON.stringify(solver) !== JSON.stringify(savedSolver)
  const disabled = loading || loadFailed || busy

  return (
    <section
      id={stackedPanelId('challenge-solver')}
      className="od-admin-panel"
      aria-labelledby="challenge-solver-title"
    >
      <h2 id="challenge-solver-title" className="od-admin-panel-title">
        Challenge solver
      </h2>
      <PageStatus
        loading={loading}
        loadingMessage="Loading solver settings…"
        error={error || null}
      />
      {loadFailed ? (
        <Button onClick={() => setReload((value) => value + 1)}>Retry loading solver</Button>
      ) : null}
      {message ? (
        <PageStatus announcement="status" className="od-admin-hint">
          {message}
        </PageStatus>
      ) : null}
      {solver ? (
        <form onSubmit={saveSolver}>
          <fieldset className="od-admin-fieldset" disabled={disabled}>
            <legend className="visually-hidden">Challenge solver settings</legend>
            <p className="od-admin-hint">
              Optional sidecar for indexers that return browser challenges. Keep solver ports
              private. Saving does not contact the solver; testing uses the saved connection.
            </p>
            <label className="od-admin-field">
              <input
                type="checkbox"
                checked={solver.enabled}
                onChange={(event) => {
                  setSolver({ ...solver, enabled: event.target.checked })
                  setMessage('')
                }}
              />{' '}
              Enable challenge solver preference
            </label>
            <label className="od-admin-field">
              Solver URL
              <input
                className="od-admin-input"
                type="url"
                maxLength={2048}
                value={solver.url}
                onChange={(event) => setSolver({ ...solver, url: event.target.value })}
              />
            </label>
            <label className="od-admin-field">
              Solver provider
              <select
                className="od-admin-input"
                aria-label="Solver provider"
                value={solver.provider}
                onChange={(event) => setSolver({ ...solver, provider: event.target.value })}
              >
                <option value="flaresolverr_compat">FlareSolverr compatible</option>
                <option value="trawl">TRAWL</option>
                <option value="token_api">Token API</option>
              </select>
            </label>
            <label className="od-admin-field">
              Maximum solver tier
              <input
                className="od-admin-input"
                type="number"
                required
                min={1}
                step={1}
                value={solver.max_tier}
                onChange={(event) => setSolver({ ...solver, max_tier: Number(event.target.value) })}
              />
            </label>
            <p className="od-admin-hint">
              Effective state: {effectiveSolver ? 'Enabled' : 'Disabled'}. Process override:{' '}
              {envSolver ? 'On' : 'Off'}. Save changes before testing.
            </p>
          </fieldset>
          <div className="od-admin-actions-row">
            <Button type="submit" variant="primary" disabled={disabled}>
              Save solver settings
            </Button>
            <Button
              disabled={disabled || dirtySolver || !effectiveSolver || !savedSolver?.url}
              onClick={() =>
                void action(async () => {
                  const data = await postJson('/api/admin/features/challenge/test')
                  if (data.result?.probe_ok) setMessage('Solver connection successful.')
                  else
                    setError(
                      data.result?.error ||
                        'Solver test failed. Check the saved connection settings.',
                    )
                })
              }
            >
              Test solver
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  )
}
