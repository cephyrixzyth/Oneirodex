import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  createHandheldPassword,
  getHandheldApps,
  type HandheldAppsStatus,
} from '../handheldAppsApi.js'
import { messageOf } from './accountModalShared'
import { Note } from './AccountPanels'
import { CopyValue } from './CopyValue'

/** Ready-made apps on a handheld that know how to read a RomM server. Shown while the server allows them. */
export function HandheldApps(): ReactNode {
  const [status, setStatus] = useState<HandheldAppsStatus | null>(null)
  const [name, setName] = useState('')
  const [made, setMade] = useState<{ username: string; password: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    getHandheldApps(controller.signal)
      .then(setStatus)
      .catch(() => {})
    return () => controller.abort()
  }, [])

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !name.trim()) return
    setBusy(true)
    setError('')
    try {
      setMade(await createHandheldPassword(name.trim()))
      setName('')
    } catch (err) {
      setError(messageOf(err, 'Could not make a password.'))
    } finally {
      setBusy(false)
    }
  }

  if (!status?.enabled) return null

  return (
    <section aria-labelledby="od-acct-handhelds">
      <h3 id="od-acct-handhelds" className="od-acct__label od-acct__label--follow">
        Apps on a handheld
      </h3>
      <Note tone="error">{error}</Note>
      <p className="od-acct__hint">
        An app made for a RomM server can browse this library, download games and keep battery saves
        in step. Make a password for each device and enter these values in the app.
      </p>
      {made ? (
        <div className="od-acct__note od-acct__note--good" role="status">
          <p style={{ margin: 0 }}>Enter these now. The password is not shown again.</p>
          <CopyValue label="Server address" value={window.location.origin} />
          <CopyValue label="Username" value={made.username} />
          <CopyValue label="Password" value={made.password} />
          <div className="od-acct__actions">
            <button type="button" className="od-cbtn" onClick={() => setMade(null)}>
              Done
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleCreate}>
          <label className="od-acct__field">
            <span className="od-acct__label">Handheld name</span>
            <input
              className="od-acct__input"
              value={name}
              placeholder="Pocket handheld"
              maxLength={60}
              onChange={(event) => setName(event.target.value)}
              required
            />
          </label>
          <div className="od-acct__actions">
            <button
              type="submit"
              className="od-cbtn od-cbtn--primary"
              disabled={busy || !name.trim()}
            >
              {busy ? 'Creating…' : 'Create password'}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
