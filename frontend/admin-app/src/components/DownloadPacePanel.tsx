import { useEffect, useState, type FormEvent } from 'react'
import { Button, PageStatus } from '@oneirodex/ui'
import { getJson, postJson } from '../api/adminApi'
import { errorText } from '../utils/errorText'
import { CollapsibleAdminCard } from './CollapsibleAdminCard'

interface Pace {
  limit_mb: number
  hours_from: string
  hours_to: string
  hours_limit_mb: number
  while_playing: 'off' | 'slow' | 'pause'
  playing_limit_mb: number
}

const PLAYING: { value: Pace['while_playing']; label: string }[] = [
  { value: 'off', label: 'Leave downloads alone' },
  { value: 'slow', label: 'Slow downloads down' },
  { value: 'pause', label: 'Pause downloads' },
]

type Draft = Record<keyof Pace, string>

function asDraft(pace: Pace): Draft {
  return Object.fromEntries(
    Object.entries(pace).map(([key, value]) => [key, value === 0 ? '' : String(value)]),
  ) as Draft
}

/** System › Server: how fast game downloads may go, and when. */
export function DownloadPacePanel() {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    getJson('/api/admin/download-pace')
      .then((data: { settings: Pace }) => setDraft(asDraft(data.settings)))
      .catch((cause) => setError(errorText(cause) || 'Could not load the download limit.'))
  }, [])

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const data = (await postJson('/api/admin/download-pace', draft)) as { settings: Pace }
      setDraft(asDraft(data.settings))
      setMessage('Saved. Downloads already running follow it within a few seconds.')
    } catch (cause) {
      setError(errorText(cause) || 'Could not save the download limit.')
    } finally {
      setBusy(false)
    }
  }

  function field(key: keyof Pace) {
    return {
      value: draft?.[key] ?? '',
      onChange: (event: { target: { value: string } }) =>
        setDraft((current) => current && { ...current, [key]: event.target.value }),
    }
  }

  const speed = { type: 'number', min: 0, step: 'any', placeholder: 'No limit' }
  return (
    <CollapsibleAdminCard title="Download speed">
      <p className="od-admin-muted">
        Limits are for all game downloads together, in megabytes a second. Playing in the browser is
        never slowed down.
      </p>
      <PageStatus error={error || null} loading={!draft && !error} loadingMessage="Loading…" />
      {draft ? (
        <form className="od-admin-form" onSubmit={(event) => void save(event)}>
          <label className="od-admin-field">
            Limit (MB a second)
            <input className="od-admin-input" {...speed} {...field('limit_mb')} />
          </label>
          <fieldset className="od-admin-fieldset">
            <legend>A different limit at certain hours</legend>
            <label className="od-admin-field">
              From
              <input className="od-admin-input" type="time" {...field('hours_from')} />
            </label>
            <label className="od-admin-field">
              To
              <input className="od-admin-input" type="time" {...field('hours_to')} />
            </label>
            <label className="od-admin-field">
              Limit in those hours (MB a second)
              <input className="od-admin-input" {...speed} {...field('hours_limit_mb')} />
            </label>
            <p className="od-admin-hint">In the server’s own time zone.</p>
          </fieldset>
          <label className="od-admin-field">
            While someone is playing
            <select className="od-admin-input" {...field('while_playing')}>
              {PLAYING.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {draft.while_playing === 'slow' ? (
            <label className="od-admin-field">
              Limit while someone is playing (MB a second)
              <input
                className="od-admin-input"
                {...speed}
                placeholder="2"
                {...field('playing_limit_mb')}
              />
            </label>
          ) : null}
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save download speed'}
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
