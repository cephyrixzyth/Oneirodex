import { useState } from 'react'
import { Button, PageStatus } from '@oneirodex/ui'
import { getJson } from '../api/adminApi'
import { errorText } from '../utils/errorText'

type Channel = 'stable' | 'prerelease'
type ReleaseRow = {
  project: 'retroarch' | 'emulatorjs'
  upstream_url: string
  tag: string | null
  observed_at: string | null
  checked_at: string
  status: 'available' | 'none' | 'rate_limited' | 'unavailable'
}

const projectNames = { retroarch: 'RetroArch', emulatorjs: 'EmulatorJS' }
const checkLabels = {
  available: 'Release found',
  none: 'No release found in this channel',
  rate_limited: 'Upstream rate limit reached',
  unavailable: 'Upstream check unavailable',
}

export function EmulatorReleaseWatch() {
  const [channel, setChannel] = useState<Channel>('stable')
  const [projects, setProjects] = useState<ReleaseRow[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function check() {
    setBusy(true)
    setError('')
    try {
      const result = await getJson(`/api/admin/emulator-releases?channel=${channel}`)
      setProjects(result.projects)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="od-admin-panel" aria-labelledby="od-emulator-release-heading">
      <h2 className="od-admin-panel-title" id="od-emulator-release-heading">
        Emulator release watch
      </h2>
      <p className="od-admin-lede">Check upstream releases. Installed versions are unknown here.</p>
      <label className="od-admin-field">
        Release channel
        <select
          className="od-admin-input"
          value={channel}
          disabled={busy}
          onChange={(event) => {
            setChannel(event.target.value as Channel)
            setProjects([])
            setError('')
          }}
        >
          <option value="stable">Stable</option>
          <option value="prerelease">Prerelease</option>
        </select>
      </label>
      <Button type="button" disabled={busy} onClick={() => void check()}>
        Check releases
      </Button>
      <PageStatus
        loading={busy}
        loadingMessage="Checking upstream releases…"
        error={error}
        inline
      />
      {projects.length > 0 && (
        <ul>
          {projects.map((row) => (
            <li key={row.project}>
              <a href={row.upstream_url} target="_blank" rel="noreferrer">
                {projectNames[row.project]}
              </a>
              {' · '}
              {row.tag || 'Unknown version'}
              {' · '}
              {checkLabels[row.status]}
              {row.observed_at && (
                <small> · Observed {new Date(row.observed_at).toLocaleString()}</small>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
