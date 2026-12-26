import { useEffect, useState } from 'react'
import { Button, PageStatus } from '@oneirodex/ui'
import { getJson, postJson } from '../api/adminApi'

type Hook = {
  slug: string
  name: string
  events: string[]
  command: string[]
  timeout_s: number
  webhook?: { host: string; signed: boolean } | null
  error: string | null
}

type HookRun = {
  slug: string
  event: string
  started_at: number
  duration_ms: number
  exit_code: number | null
  status: string
  output: string
}

type HookStatus = {
  enabled: boolean
  dir: string
  events: string[]
  hooks: Hook[]
  runs: HookRun[]
}

const ENDPOINT = '/api/admin/plugin_hooks'

function isStatus(data: unknown): data is HookStatus {
  const value = data as HookStatus | null
  return Boolean(
    value && Array.isArray(value.hooks) && Array.isArray(value.runs) && Array.isArray(value.events),
  )
}

/**
 * Operator event hooks: commands the server runs when a scan, download,
 * play session or notification happens. Configured on disk, listed here.
 */
export function PluginHooksPanel() {
  const [status, setStatus] = useState<HookStatus | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [lastTest, setLastTest] = useState<HookRun | null>(null)

  useEffect(() => {
    let live = true
    getJson(ENDPOINT)
      .then((data) => {
        if (!live) return
        if (!isStatus(data)) throw new Error('Hook status returned an invalid response.')
        setStatus(data)
      })
      .catch((cause) => {
        if (live) setError(cause)
      })
    return () => {
      live = false
    }
  }, [reloadKey])

  async function testRun(slug: string) {
    if (busy) return
    setBusy(slug)
    setError(null)
    try {
      const data = (await postJson(ENDPOINT, { slug })) as { run?: HookRun } | null
      setLastTest(data?.run ?? null)
      setReloadKey((key) => key + 1)
    } catch (cause) {
      setError(cause)
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="od-admin-panel od-admin-panel--stacked" aria-labelledby="od-plugin-hooks">
      <h3 id="od-plugin-hooks" className="od-admin-panel-title">
        Event hooks
      </h3>
      <p className="od-admin-lede">
        A hook is a folder with a <code>plugin.json</code> that names the events it wants and the
        command to run or the web address to call. The event arrives as JSON. Server secrets are not
        passed on.
      </p>
      <PageStatus error={error} errorMessage="Could not load event hooks." />
      {status ? (
        <>
          <p>
            {status.enabled ? 'Hooks are on.' : 'Hooks are off. Set ENABLE_PLUGIN_HOOKS=true.'}{' '}
            Folder: <code>{status.dir}</code> · Events: {status.events.join(', ')}
          </p>
          {status.hooks.length === 0 ? (
            <p className="od-admin-lede">No hooks found in that folder.</p>
          ) : (
            <ul className="od-admin-list" aria-label="Installed hooks">
              {status.hooks.map((hook) => (
                <li key={hook.slug}>
                  <strong>{hook.name}</strong> <code>{hook.slug}</code>
                  {hook.error ? (
                    <span role="note"> · Not loaded: {hook.error}</span>
                  ) : (
                    <span>
                      {' '}
                      · on {hook.events.join(', ')}
                      {hook.webhook
                        ? ` · sends to ${hook.webhook.host}${hook.webhook.signed ? ', signed' : ', not signed'}`
                        : ''}
                    </span>
                  )}{' '}
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={!status.enabled || Boolean(hook.error) || busy !== null}
                    onClick={() => void testRun(hook.slug)}
                  >
                    {busy === hook.slug ? 'Running…' : `Test ${hook.name}`}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {lastTest ? (
            <PageStatus announcement="status">
              <p>
                Test of <code>{lastTest.slug}</code>:{' '}
                {lastTest.status === 'ok' ? 'finished' : lastTest.status}
                {lastTest.exit_code ? ` (exit code ${lastTest.exit_code})` : ''} in{' '}
                {lastTest.duration_ms} ms
              </p>
              {lastTest.output ? <pre>{lastTest.output}</pre> : null}
            </PageStatus>
          ) : null}
          {status.runs.length ? (
            <details>
              <summary>Recent runs ({status.runs.length})</summary>
              <ul className="od-admin-list">
                {status.runs.map((run) => (
                  <li key={`${run.slug}-${run.started_at}`}>
                    <code>{run.slug}</code> on {run.event}: {run.status} in {run.duration_ms} ms
                    {run.output ? <pre>{run.output}</pre> : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      ) : null}
    </section>
  )
}
