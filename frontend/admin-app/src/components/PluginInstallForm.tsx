import { useState } from 'react'
import { Button, PageStatus } from '@oneirodex/ui'
import { send } from '../api/adminApi'

type PluginPackage = {
  slug: string
  name: string
  events: string[]
  command: string[]
  webhook: { host: string; signed: boolean } | null
  sha256: string
  files: Array<{ path: string; size: number }>
  replaces: boolean
  same: boolean
}

function sendPackage(source: File | string, install?: string) {
  const query = new URLSearchParams()
  if (typeof source !== 'string') query.set('name', source.name)
  if (install) query.set('install', install)
  return send(`/api/admin/plugin_package?${query}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: typeof source === 'string' ? JSON.stringify({ url: source }) : source,
    label: 'Plugin',
  }) as Promise<{ package: PluginPackage }>
}

/** Look into a plugin package first, then install it. It stays off until switched on in the list. */
export function PluginInstallForm({
  enabled,
  onInstalled,
}: {
  enabled: boolean
  onInstalled: () => void
}) {
  const [link, setLink] = useState('')
  const [source, setSource] = useState<File | string | null>(null)
  const [found, setFound] = useState<PluginPackage | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [done, setDone] = useState('')

  if (!enabled) {
    return (
      <p className="od-admin-lede">
        To install plugins from this page, set <code>ENABLE_PLUGIN_HOOKS=true</code> and{' '}
        <code>ENABLE_PLUGIN_INSTALL=true</code>. A plugin is code that runs on this server.
      </p>
    )
  }

  async function run(work: () => Promise<void>) {
    setBusy(true)
    setError(null)
    setDone('')
    try {
      await work()
    } catch (cause) {
      setError(cause)
    } finally {
      setBusy(false)
    }
  }

  const look = (next: File | string) =>
    run(async () => {
      setFound(null)
      setSource(next)
      setFound((await sendPackage(next)).package)
    })

  const install = () =>
    run(async () => {
      if (!found || !source) return
      await sendPackage(source, found.sha256)
      setDone(`${found.name} is installed and off. Turn it on in the list above.`)
      setFound(null)
      setLink('')
      onInstalled()
    })

  return (
    <div>
      <h4 className="od-admin-panel-title">Install a plugin</h4>
      <p className="od-admin-lede">
        A plugin is code that runs on this server. Install only from people you trust. You see what
        is inside first, and it stays off until you turn it on.
      </p>
      <form
        className="od-admin-actions-row od-admin-actions-row--end od-field-row"
        onSubmit={(event) => {
          event.preventDefault()
          if (link.trim()) void look(link.trim())
        }}
      >
        <label className="od-admin-field od-admin-field--grow od-admin-field--flush">
          Link to a zip
          <input
            className="od-admin-input"
            type="url"
            value={link}
            placeholder="https://"
            onChange={(event) => setLink(event.target.value)}
          />
        </label>
        <Button type="submit" variant="secondary" disabled={busy || !link.trim()}>
          Look inside
        </Button>
      </form>
      <label className="od-admin-field">
        Or a zip file{' '}
        <input
          type="file"
          accept=".zip"
          disabled={busy}
          onChange={(event) => {
            const picked = event.target.files?.[0]
            event.target.value = ''
            if (picked) void look(picked)
          }}
        />
      </label>
      <PageStatus error={error} errorMessage="That package cannot be used." />
      {done ? <PageStatus announcement="status">{done}</PageStatus> : null}
      {found ? (
        <div role="group" aria-label={`Package ${found.name}`}>
          <p>
            <strong>{found.name}</strong> <code>{found.slug}</code>
            {found.same
              ? ' · this exact version is already installed'
              : found.replaces
                ? ' · replaces the installed version and keeps its data folder'
                : ''}
          </p>
          <p>
            Wakes on: {found.events.join(', ')}.{' '}
            {found.webhook ? (
              <>Sends each event to {found.webhook.host}.</>
            ) : (
              <>
                Runs: <code>{found.command.join(' ')}</code>
              </>
            )}
          </p>
          <details>
            <summary>
              {found.files.length} {found.files.length === 1 ? 'file' : 'files'}
            </summary>
            <ul className="od-admin-list">
              {found.files.map((file) => (
                <li key={file.path}>
                  <code>{file.path}</code> {file.size.toLocaleString()} bytes
                </li>
              ))}
            </ul>
          </details>
          <p>
            SHA-256: <code style={{ overflowWrap: 'anywhere' }}>{found.sha256}</code>
          </p>
          <Button type="button" variant="primary" disabled={busy} onClick={() => void install()}>
            {busy ? 'Installing…' : `Install ${found.name}`}
          </Button>{' '}
          <Button type="button" variant="ghost" disabled={busy} onClick={() => setFound(null)}>
            Cancel
          </Button>
        </div>
      ) : null}
    </div>
  )
}
