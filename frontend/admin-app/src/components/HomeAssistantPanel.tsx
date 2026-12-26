import { useEffect, useState, type FormEvent } from 'react'
import { Button, PageStatus } from '@oneirodex/ui'
import { getJson, postJson } from '../api/adminApi'
import { errorText } from '../utils/errorText'
import { CollapsibleAdminCard } from './CollapsibleAdminCard'

interface Settings {
  enabled: boolean
  host: string
  port: number | string
  tls: boolean
  username: string
  prefix: string
  names: boolean
  has_password: boolean
  last_error: string | null
}

/** System › Server: publish what the server is doing as Home Assistant sensors. */
export function HomeAssistantPanel() {
  const [draft, setDraft] = useState<Settings | null>(null)
  // null keeps the stored password; anything typed replaces it.
  const [password, setPassword] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    getJson('/api/admin/home-assistant')
      .then((data: { settings: Settings }) => setDraft(data.settings))
      .catch((cause) => setError(errorText(cause) || 'Could not load the Home Assistant settings.'))
  }, [])

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const data = (await postJson('/api/admin/home-assistant', { ...draft, password })) as {
        settings: Settings
      }
      setDraft(data.settings)
      setPassword(null)
      if (data.settings.last_error) {
        setError(`Saved, but the broker could not be reached: ${data.settings.last_error}`)
      } else {
        setMessage(
          data.settings.enabled
            ? 'Saved and sent. Home Assistant shows a device called Oneirodex.'
            : 'Saved.',
        )
      }
    } catch (cause) {
      setError(errorText(cause) || 'Could not save the Home Assistant settings.')
    } finally {
      setBusy(false)
    }
  }

  const set = (change: Partial<Settings>) =>
    setDraft((current) => current && { ...current, ...change })
  const text = (key: 'host' | 'port' | 'username' | 'prefix') => ({
    className: 'od-admin-input',
    value: draft?.[key] ?? '',
    onChange: (event: { target: { value: string } }) => set({ [key]: event.target.value }),
  })
  const check = (key: 'enabled' | 'tls' | 'names', label: string) => (
    <label className="od-admin-field">
      <input
        type="checkbox"
        checked={Boolean(draft?.[key])}
        onChange={(event) => set({ [key]: event.target.checked })}
      />{' '}
      {label}
    </label>
  )

  return (
    <CollapsibleAdminCard title="Home Assistant">
      <p className="od-admin-muted">
        Shows who is playing, whether a scan is running, and how many games and waiting requests
        there are as sensors in Home Assistant. It uses the MQTT broker Home Assistant is already
        connected to.
      </p>
      <PageStatus
        error={error || draft?.last_error || null}
        loading={!draft && !error}
        loadingMessage="Loading…"
      />
      {draft ? (
        <form className="od-admin-form" onSubmit={(event) => void save(event)}>
          {check('enabled', 'Send sensors to Home Assistant')}
          <label className="od-admin-field">
            Broker address
            <input type="text" placeholder="192.168.1.20" {...text('host')} />
          </label>
          <label className="od-admin-field">
            Port
            <input type="number" min={1} max={65535} {...text('port')} />
          </label>
          {check('tls', 'Encrypted connection (TLS)')}
          <label className="od-admin-field">
            Username
            <input type="text" autoComplete="off" {...text('username')} />
          </label>
          <label className="od-admin-field">
            Password
            <input
              className="od-admin-input"
              type="password"
              autoComplete="new-password"
              placeholder={draft.has_password ? 'Saved. Type to replace it.' : ''}
              value={password ?? ''}
              onChange={(event) => setPassword(event.target.value || null)}
            />
          </label>
          {draft.has_password ? (
            <Button
              type="button"
              size="sm"
              disabled={password === ''}
              onClick={() => setPassword('')}
            >
              {password === '' ? 'Password is removed when you save' : 'Remove the saved password'}
            </Button>
          ) : null}
          <label className="od-admin-field">
            Topic prefix
            <input type="text" {...text('prefix')} />
          </label>
          <p className="od-admin-hint">
            Leave it at homeassistant unless you changed the prefix in Home Assistant.
          </p>
          {check('names', 'Include who is playing which game')}
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save Home Assistant'}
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
