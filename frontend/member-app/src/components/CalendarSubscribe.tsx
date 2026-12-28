import { useState } from 'react'
import { Button } from '@oneirodex/ui'
import { createFeed } from '../api/feeds'
import { showToast } from '../utils/toast'
import { PageStatus } from './PageStatus'

/** Makes a private calendar address a phone or desktop calendar can follow. */
export function CalendarSubscribe({ kind = 'releases' }: { kind?: 'releases' | 'nights' }) {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  async function make() {
    setBusy(true)
    setError(null)
    try {
      setUrl((await createFeed(kind)).ics_url || '')
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      showToast('Link copied', 'success')
    } catch {
      showToast('Could not copy. Select the link and copy it by hand.', 'error')
    }
  }

  return (
    <div className="od-calendar__subscribe">
      {url ? (
        <p role="status">
          Add this address to your calendar app as a subscription. It is shown once:{' '}
          <code>{url}</code>{' '}
          <Button type="button" size="sm" onClick={() => void copy()}>
            Copy link
          </Button>{' '}
          <a href={url.replace(/^https?:/, 'webcal:')}>Open in calendar app</a>. You can revoke it
          under Feeds on the Collections page.
        </p>
      ) : (
        <Button type="button" size="sm" disabled={busy} onClick={() => void make()}>
          Subscribe from my calendar app
        </Button>
      )}
      <PageStatus error={error} errorMessage="Could not make a calendar link." inline />
    </div>
  )
}
