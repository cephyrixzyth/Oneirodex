import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button, PageStatus, tServer } from '@oneirodex/ui'
import { getJson, postJson, putJson } from '../api/adminApi'
import { errorText } from '../utils/errorText'

type Recipe = {
  key: string
  label: string
  kind: 'game' | 'download'
  sources: string[]
  output: string | null
  blueprint_id: string | null
}

type Settings = {
  enabled: boolean
  url: string
  token_configured: boolean
  path_map: string
  originals: 'keep' | 'delete'
  originals_dir: string
  forget_finished: boolean
  recipes: Record<string, string>
  recipe_catalog: Recipe[]
  ready: boolean
}

type Job = {
  uuid: string
  kind: string
  recipe: string
  status: string
  game_name: string | null
  source_path: string
  output_path: string | null
  bytes_before: number | null
  bytes_after: number | null
  message: string | null
  created_at: string
}

type Summary = { converted: number; bytes_saved: number; active: number; failed: number }

type Draft = {
  enabled: boolean
  url: string
  token: string
  path_map: string
  originals: 'keep' | 'delete'
  originals_dir: string
  forget_finished: boolean
  recipes: Record<string, string>
}

type TestResult = {
  blueprints: { id: string; name: string; kind: string; enabled: boolean }[]
  workers: { name: string; enabled: boolean }[]
  missing_recipes: string[]
}

type Download = {
  name: string
  content_path: string
  exists: boolean
  noctiflux_status: string | null
}

const ENDPOINT = '/api/admin/noctiflux'

function isSettings(value: unknown): value is Settings {
  const row = value as Settings | null
  return Boolean(row && typeof row.enabled === 'boolean' && Array.isArray(row.recipe_catalog))
}

function draftOf(settings: Settings): Draft {
  return {
    enabled: settings.enabled,
    url: settings.url,
    token: settings.token_configured ? '***' : '',
    path_map: settings.path_map,
    originals: settings.originals,
    originals_dir: settings.originals_dir,
    forget_finished: settings.forget_finished,
    recipes: { ...settings.recipes },
  }
}

export function formatBytes(value: number | null | undefined) {
  if (value === null || value === undefined) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let size = Math.abs(value)
  let unit = 0
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024
    unit += 1
  }
  return `${value < 0 ? '-' : ''}${size.toFixed(unit ? 1 : 0)} ${units[unit]}`
}

const STATUS_LABEL: Record<string, string> = {
  queued: 'Queued',
  sent: 'Waiting in Noctiflux',
  processing: 'Processing',
  finishing: 'Waiting to swap',
  done: 'Done',
  skipped: 'Skipped',
  failed: 'Failed',
  cancelled: 'Canceled',
}

/**
 * Noctiflux bridge: where the Noctiflux server is, how its paths map to ours,
 * what to do with originals, which blueprint runs each recipe, and the jobs
 * sent so far. Games are sent from the game page menu; finished downloads are
 * sent from the list at the bottom.
 */
export function NoctifluxPanel() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [summary, setSummary] = useState<Summary | null>(null)
  const [test, setTest] = useState<TestResult | null>(null)
  const [downloads, setDownloads] = useState<Download[] | null>(null)
  const [libraries, setLibraries] = useState<{ uuid: string; name: string }[]>([])
  const [targets, setTargets] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [reload, setReload] = useState(0)
  const pending = useRef(false)
  const dirtyRef = useRef(false)

  useEffect(() => {
    let live = true
    setLoading(true)
    getJson(ENDPOINT)
      .then((data) => {
        if (!live) return
        if (!isSettings(data.settings))
          throw new Error('Noctiflux settings returned an invalid response.')
        setSettings(data.settings)
        // A refresh or a job action reloads the panel; unsaved edits stay.
        if (!dirtyRef.current) setDraft(draftOf(data.settings))
        setJobs(Array.isArray(data.jobs) ? data.jobs : [])
        setSummary(data.summary ?? null)
        setError('')
      })
      .catch((cause) => {
        if (live) setError(errorText(cause))
      })
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
    }
  }, [reload])

  async function action(work: () => Promise<void>) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await work()
    } catch (cause) {
      setError(errorText(cause) || 'Could not complete the action.')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  function save(event: FormEvent) {
    event.preventDefault()
    if (!draft) return
    void action(async () => {
      const data = await putJson(ENDPOINT, draft)
      if (!isSettings(data.settings))
        throw new Error('Noctiflux settings returned an invalid response.')
      setSettings(data.settings)
      setDraft(draftOf(data.settings))
      setMessage('Noctiflux settings saved.')
    })
  }

  const dirty =
    Boolean(settings && draft) && JSON.stringify(draftOf(settings!)) !== JSON.stringify(draft)
  dirtyRef.current = dirty
  const disabled = loading || busy

  return (
    <section
      className="od-admin-panel od-admin-panel--stacked"
      aria-labelledby="od-noctiflux-title"
    >
      <h3 id="od-noctiflux-title" className="od-admin-panel-title">
        Noctiflux
      </h3>
      <p className="od-admin-lede">
        Noctiflux is a file-processing server. Oneirodex can hand it disc images to compress (CHD,
        RVZ), 7z and rar games to repack as zip, and finished downloads to unpack into a library.
        The result is checked before anything in the library changes.
      </p>
      <PageStatus
        loading={loading}
        loadingMessage="Loading Noctiflux settings…"
        error={error || null}
      />
      {message ? (
        <PageStatus announcement="status" className="od-admin-hint">
          {message}
        </PageStatus>
      ) : null}
      {draft && settings ? (
        <form onSubmit={save}>
          <fieldset className="od-admin-fieldset" disabled={disabled}>
            <legend className="visually-hidden">Noctiflux connection</legend>
            <label className="od-admin-field">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })}
              />{' '}
              Use Noctiflux
            </label>
            <label className="od-admin-field">
              Noctiflux URL
              <input
                className="od-admin-input"
                type="url"
                maxLength={2048}
                placeholder="http://noctiflux:8787"
                value={draft.url}
                onChange={(event) => setDraft({ ...draft, url: event.target.value })}
              />
            </label>
            <label className="od-admin-field">
              API token
              <input
                className="od-admin-input"
                type="password"
                autoComplete="off"
                maxLength={512}
                value={draft.token}
                onChange={(event) => setDraft({ ...draft, token: event.target.value })}
              />
            </label>
            <p className="od-admin-hint">
              Turn the API on in Noctiflux under API settings and copy its token here. Leave the
              field as it is to keep the saved token; clear it to remove the token.
            </p>
            <label className="od-admin-field">
              Path map
              <textarea
                className="od-admin-input"
                rows={3}
                maxLength={4000}
                placeholder="/storage/roms=>/media/roms"
                value={draft.path_map}
                onChange={(event) => setDraft({ ...draft, path_map: event.target.value })}
              />
            </label>
            <p className="od-admin-hint">
              One <code>this server=&gt;Noctiflux</code> pair per line, for when the two see the
              same folders under different paths. Leave empty when the paths are the same.
            </p>
            <fieldset className="od-admin-fieldset">
              <legend>After a verified swap, the original files are</legend>
              <label className="od-admin-field">
                <input
                  type="radio"
                  name="noctiflux-originals"
                  checked={draft.originals === 'keep'}
                  onChange={() => setDraft({ ...draft, originals: 'keep' })}
                />{' '}
                Moved to a folder outside the libraries
              </label>
              <label className="od-admin-field">
                <input
                  type="radio"
                  name="noctiflux-originals"
                  checked={draft.originals === 'delete'}
                  onChange={() => setDraft({ ...draft, originals: 'delete' })}
                />{' '}
                Deleted
              </label>
              {draft.originals === 'keep' ? (
                <label className="od-admin-field">
                  Originals folder
                  <input
                    className="od-admin-input"
                    maxLength={1024}
                    placeholder="/storage/originals"
                    value={draft.originals_dir}
                    onChange={(event) => setDraft({ ...draft, originals_dir: event.target.value })}
                  />
                </label>
              ) : null}
            </fieldset>
            <label className="od-admin-field">
              <input
                type="checkbox"
                checked={draft.forget_finished}
                onChange={(event) => setDraft({ ...draft, forget_finished: event.target.checked })}
              />{' '}
              Remove finished jobs from the Noctiflux queue
            </label>
            <div className="od-admin-table-wrap">
              <table className="od-admin-table">
                <caption>Blueprint for each recipe</caption>
                <thead>
                  <tr>
                    <th scope="col">Recipe</th>
                    <th scope="col">Works on</th>
                    <th scope="col">Noctiflux blueprint id</th>
                  </tr>
                </thead>
                <tbody>
                  {settings.recipe_catalog.map((recipe) => (
                    <tr key={recipe.key}>
                      <th scope="row">{tServer(recipe.label)}</th>
                      <td>
                        {recipe.kind === 'download'
                          ? 'Finished downloads'
                          : `${recipe.sources.join(', ')} → ${recipe.output}`}
                      </td>
                      <td>
                        <input
                          className="od-admin-input"
                          aria-label={`Blueprint id for ${tServer(recipe.label)}`}
                          maxLength={64}
                          value={draft.recipes[recipe.key] || ''}
                          onChange={(event) =>
                            setDraft({
                              ...draft,
                              recipes: { ...draft.recipes, [recipe.key]: event.target.value },
                            })
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </fieldset>
          <div className="od-admin-actions-row">
            <Button type="submit" variant="primary" disabled={disabled || !dirty}>
              Save Noctiflux settings
            </Button>
            <Button
              disabled={disabled || dirty || !settings.ready}
              onClick={() =>
                void action(async () => {
                  const data = (await postJson(`${ENDPOINT}/test`)) as TestResult
                  setTest(data)
                  setMessage(
                    `Connected. ${data.blueprints.length} blueprint(s), ${data.workers.length} worker(s).`,
                  )
                })
              }
            >
              Test connection
            </Button>
            <Button
              disabled={disabled || dirty || !settings.ready}
              onClick={() =>
                void action(async () => {
                  const data = await postJson(`${ENDPOINT}/install`, {})
                  const count = Object.keys(data.installed || {}).length
                  const failed = Object.entries(data.errors || {}) as [string, string][]
                  if (isSettings(data.settings)) {
                    setSettings(data.settings)
                    setDraft(draftOf(data.settings))
                  }
                  setMessage(`Added ${count} starter blueprint(s) to Noctiflux.`)
                  if (failed.length)
                    setError(failed.map(([key, text]) => `${key}: ${text}`).join(' · '))
                })
              }
            >
              Add starter blueprints to Noctiflux
            </Button>
            <a className="od-btn od-btn--secondary" href={`${ENDPOINT}/plugin.zip`} download>
              Download the Noctiflux plugin
            </a>
          </div>
          <p className="od-admin-hint">
            The starter blueprints use the Oneirodex elements in that plugin. Copy its{' '}
            <code>plugin/oneirodex</code> folder into the element plugin folder (
            <code>NOCTIFLUX_ELEMENT_PLUGINS</code>) on the Noctiflux server and every worker, and
            import <code>docker-mods/oneirodex-tools.sh</code> as a Docker Mod for chdman and 7z.
            For RVZ, import <code>docker-mods/oneirodex-dolphin.sh</code> too.
          </p>
          {test ? (
            <details>
              <summary>Noctiflux blueprints ({test.blueprints.length})</summary>
              <ul className="od-admin-list">
                {test.blueprints.map((row) => (
                  <li key={row.id}>
                    {row.name} <code>{row.id}</code> · {row.kind}
                    {row.enabled ? '' : ' · off'}
                  </li>
                ))}
              </ul>
              {test.missing_recipes.length ? (
                <p role="note">
                  Not found in Noctiflux: {test.missing_recipes.join(', ')}. Add the starter
                  blueprints again or fix the ids above.
                </p>
              ) : null}
            </details>
          ) : null}
        </form>
      ) : null}

      <h4 className="od-admin-panel-subtitle">Jobs</h4>
      {summary ? (
        <p>
          {summary.converted} converted · {formatBytes(summary.bytes_saved)} saved ·{' '}
          {summary.active} running · {summary.failed} failed
        </p>
      ) : null}
      <div className="od-admin-actions-row">
        <Button
          disabled={disabled}
          onClick={() =>
            void action(async () => {
              const data = await postJson(`${ENDPOINT}/poll`)
              setJobs(Array.isArray(data.jobs) ? data.jobs : [])
              setSummary(data.summary ?? null)
            })
          }
        >
          Check jobs now
        </Button>
        <Button disabled={disabled} onClick={() => setReload((value) => value + 1)}>
          Refresh
        </Button>
      </div>
      {jobs.length ? (
        <div className="od-admin-table-wrap">
          <table className="od-admin-table">
            <caption className="visually-hidden">Noctiflux jobs</caption>
            <thead>
              <tr>
                <th scope="col">File</th>
                <th scope="col">Recipe</th>
                <th scope="col">Status</th>
                <th scope="col">Size</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((job) => (
                <tr key={job.uuid}>
                  <th scope="row">
                    {job.game_name ? `${job.game_name} · ` : ''}
                    <code>{job.source_path.split(/[\\/]/).pop()}</code>
                  </th>
                  <td>
                    {settings?.recipe_catalog.find((r) => r.key === job.recipe)?.label ||
                      job.recipe}
                  </td>
                  <td>
                    {STATUS_LABEL[job.status] || job.status}
                    {job.message ? <div className="od-admin-hint">{job.message}</div> : null}
                  </td>
                  <td>
                    {formatBytes(job.bytes_before)}
                    {job.bytes_after !== null ? ` → ${formatBytes(job.bytes_after)}` : ''}
                  </td>
                  <td>
                    {['queued', 'sent', 'processing', 'finishing'].includes(job.status) ? (
                      <Button
                        variant="secondary"
                        disabled={disabled}
                        onClick={() =>
                          void action(async () => {
                            await postJson(`${ENDPOINT}/jobs/${job.uuid}/cancel`)
                            setReload((value) => value + 1)
                          })
                        }
                      >
                        Cancel
                      </Button>
                    ) : null}
                    {['failed', 'cancelled'].includes(job.status) ? (
                      <Button
                        variant="secondary"
                        disabled={disabled}
                        onClick={() =>
                          void action(async () => {
                            await postJson(`${ENDPOINT}/jobs/${job.uuid}/retry`)
                            setReload((value) => value + 1)
                          })
                        }
                      >
                        Send again
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="od-admin-lede">
          Nothing sent yet. Open a game and use Send to Noctiflux in its ☰ menu.
        </p>
      )}

      <h4 className="od-admin-panel-subtitle">Finished downloads</h4>
      <p className="od-admin-hint">
        Unpack a finished qBittorrent download into a library with Noctiflux. The download itself is
        left alone so it keeps seeding; the library is scanned when it arrives.
      </p>
      <Button
        disabled={disabled || !settings?.ready}
        onClick={() =>
          void action(async () => {
            const data = await getJson(`${ENDPOINT}/downloads`)
            setDownloads(Array.isArray(data.downloads) ? data.downloads : [])
            setLibraries(Array.isArray(data.libraries) ? data.libraries : [])
          })
        }
      >
        List finished downloads
      </Button>
      {downloads ? (
        downloads.length ? (
          <ul className="od-admin-list" aria-label="Finished downloads">
            {downloads.map((item) => (
              <li key={item.content_path}>
                <strong>{item.name}</strong>
                {item.noctiflux_status
                  ? ` · ${STATUS_LABEL[item.noctiflux_status] || item.noctiflux_status}`
                  : ''}
                {!item.exists ? ' · not visible on this server (check the arr path map)' : ''}{' '}
                <select
                  className="od-admin-input"
                  aria-label={`Library for ${item.name}`}
                  value={targets[item.content_path] || ''}
                  onChange={(event) =>
                    setTargets({ ...targets, [item.content_path]: event.target.value })
                  }
                >
                  <option value="">Choose a library…</option>
                  {libraries.map((library) => (
                    <option key={library.uuid} value={library.uuid}>
                      {library.name}
                    </option>
                  ))}
                </select>{' '}
                <Button
                  variant="secondary"
                  disabled={disabled || !item.exists || !targets[item.content_path]}
                  onClick={() =>
                    void action(async () => {
                      const data = await postJson(`${ENDPOINT}/downloads`, {
                        content_path: item.content_path,
                        library_uuid: targets[item.content_path],
                        name: item.name,
                      })
                      setMessage(
                        data.job?.status === 'failed'
                          ? `Not sent: ${data.job.message}`
                          : `${item.name} sent to Noctiflux.`,
                      )
                      setReload((value) => value + 1)
                    })
                  }
                >
                  Send to Noctiflux
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="od-admin-lede">No finished downloads.</p>
        )
      ) : null}
    </section>
  )
}
