import { apiFetch } from '@oneirodex/ui'
import { useEffect, useState, type ReactNode } from 'react'
import { LoadingTrivia, PageStatus, SessionEndedNotice, errorFromResponse } from '@oneirodex/ui'
import { requirePrivateVrControl } from './api/vr'

type Phase = 'checking' | 'ready' | 'ended' | 'unreachable'

/** An old HTML response must not bootstrap a different live browser account. */
export function VerifiedMemberBootstrap({
  accountId,
  children,
}: {
  accountId?: string
  children: ReactNode
}) {
  const [verification, setVerification] = useState<{ accountId?: string; phase: Phase }>({
    accountId,
    phase: 'checking',
  })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let timeout: number | undefined
    setVerification({ accountId, phase: 'checking' })
    const finish = (phase: Phase) => {
      if (!signal.aborted) setVerification({ accountId, phase })
    }
    async function verify() {
      if (!accountId || accountId !== accountId.trim() || accountId.length > 128) {
        finish('ended')
        return
      }
      const worker = navigator.serviceWorker?.controller
      if (worker && new URL(worker.scriptURL, location.href).pathname === '/vr/sw.js') {
        await requirePrivateVrControl(signal)
      }
      if (signal.aborted) return
      timeout = window.setTimeout(() => {
        finish('unreachable')
        controller.abort()
      }, 10_000)
      const response = await apiFetch('/api/client/identity', {
        credentials: 'same-origin',
        cache: 'no-store',
        // A signed-out session answers with a redirect to the sign-in page.
        // It is never followed; seeing it is what tells this apart from an outage.
        redirect: 'manual',
        headers: { Accept: 'application/json' },
        signal,
      })
      // Only the server saying "not signed in" ends the session. A busy or
      // restarting server is a reason to try again, not to sign the member out.
      if (
        response.type === 'opaqueredirect' ||
        (response.status >= 300 && response.status < 400) ||
        response.status === 401 ||
        response.status === 403
      ) {
        finish('ended')
        return
      }
      if (!response.ok) throw await errorFromResponse(response, 'Check sign-in')
      const payload: unknown = await response.json()
      const matches =
        payload !== null &&
        typeof payload === 'object' &&
        !Array.isArray(payload) &&
        'account_id' in payload &&
        payload.account_id === accountId
      finish(matches ? 'ready' : 'ended')
    }
    void verify()
      .catch(() => finish('unreachable'))
      .finally(() => {
        if (timeout !== undefined) window.clearTimeout(timeout)
      })
    return () => {
      controller.abort()
      if (timeout !== undefined) window.clearTimeout(timeout)
    }
  }, [accountId, attempt])

  const phase = verification.accountId === accountId ? verification.phase : 'checking'
  if (phase === 'ready') return children
  if (phase === 'ended') return <SessionEndedNotice />
  if (phase === 'unreachable') {
    return (
      <main className="od-session-ended">
        <div className="od-session-ended__loading">
          <PageStatus
            error={new Error('The server did not answer.')}
            errorMessage="Could not reach the server to check your sign-in."
            onRetry={() => setAttempt((count) => count + 1)}
          />
        </div>
      </main>
    )
  }
  return (
    <main className="od-session-ended" aria-busy="true">
      <div className="od-session-ended__loading">
        <PageStatus loading inline loadingMessage="Checking your sign-in…" />
        <LoadingTrivia />
      </div>
    </main>
  )
}
