import { useEffect, useState } from 'react'
import { Button, PageStatus } from '@oneirodex/ui'
import { getJson, postJson } from '../api/adminApi'
import { errorText } from '../utils/errorText'
import { CollapsibleAdminCard } from './CollapsibleAdminCard'

interface Summary {
  set_up: boolean
  folder: string
  captures: number
  unmatched: number
  admins_only: number
}

/** System › Server: the folder screenshots and clips are read from. */
export function CapturesFolderPanel() {
  const [data, setData] = useState<Summary | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    getJson('/api/admin/captures')
      .then((body: Summary) => setData(body))
      .catch((cause) => setError(errorText(cause) || 'Could not load the captures folder.'))
  }, [])

  async function look() {
    setBusy(true)
    setError('')
    setStatus('Looking through the folder…')
    try {
      const body = await postJson('/api/admin/captures', {})
      setData(body)
      setStatus(`Done. ${body.looked.added} new, ${body.looked.removed} gone.`)
    } catch (cause) {
      setStatus('')
      setError(errorText(cause) || 'Could not look through the folder.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <CollapsibleAdminCard title="Screenshots and clips">
      <PageStatus error={error || null} loading={!data && !error} loadingMessage="Loading…" />
      {data ? (
        <p className="od-admin-muted">
          Give the Oneirodex container a folder of screenshots and clips at{' '}
          <code>{data.folder}</code>. Read-only is enough to show them; with write access, members
          can also keep clips they record in the browser player. A folder inside it with a member’s
          sign-in name is that member’s own, and one called <code>shared</code> is for everyone.
          Only admins see the rest. Files already in the folder are never changed.
        </p>
      ) : null}
      {data?.set_up ? (
        <>
          <p>
            {data.captures} found, {data.unmatched} without a game, {data.admins_only} that only
            admins see.
          </p>
          <Button disabled={busy} onClick={() => void look()}>
            Look through it now
          </Button>
          {status ? <PageStatus announcement="status">{status}</PageStatus> : null}
        </>
      ) : null}
    </CollapsibleAdminCard>
  )
}
