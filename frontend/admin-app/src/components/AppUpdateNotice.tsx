import { useEffect, useState } from 'react'
import { Button } from '@oneirodex/ui'
import { getJson } from '../api/adminApi'

interface AppUpdate {
  enabled: boolean
  current: string
  latest: string | null
  newer: boolean
  url: string | null
  update_command: string
}

const DISMISS_KEY = 'od-admin-update-dismissed'

/** "Oneirodex X is out" on the dashboard, for admins only. Silent when current. */
export function AppUpdateNotice() {
  const [update, setUpdate] = useState<AppUpdate | null>(null)
  const [dismissed, setDismissed] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(DISMISS_KEY)
    } catch {
      return null
    }
  })

  useEffect(() => {
    const controller = new AbortController()
    getJson('/api/admin/app-update', { signal: controller.signal })
      .then((data) => setUpdate(data as AppUpdate))
      .catch(() => setUpdate(null))
    return () => controller.abort()
  }, [])

  if (!update?.newer || !update.latest || dismissed === update.latest) return null

  function dismiss() {
    if (!update?.latest) return
    try {
      window.localStorage.setItem(DISMISS_KEY, update.latest)
    } catch {
      /* private mode: dismiss for this visit only */
    }
    setDismissed(update.latest)
  }

  return (
    <section className="od-app-update" role="status" aria-label="New version">
      <p>
        <strong>Oneirodex {update.latest.replace(/^v/, '')} is out.</strong> You run{' '}
        {update.current}. Update with <code>{update.update_command}</code>, or the Unraid Docker
        tab&apos;s update button.
      </p>
      <div className="od-app-update__actions">
        {update.url ? (
          <a
            className="od-btn od-btn--secondary"
            href={update.url}
            target="_blank"
            rel="noreferrer"
          >
            What&apos;s new
          </a>
        ) : null}
        <Button variant="ghost" onClick={dismiss}>
          Dismiss
        </Button>
      </div>
    </section>
  )
}
