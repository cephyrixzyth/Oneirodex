import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '@oneirodex/ui'
import { approvePairing, lookupPairing, type PendingPairing } from '../api/pairing'
import { PageStatus } from '../components/PageStatus'
import './PairDevicePage.css'

const KIND: Record<string, string> = {
  companion: 'desktop companion',
  thin: 'thin client',
  handheld: 'handheld',
}

/** Approve a device that shows a pairing code or QR (INSP-12). */
export function PairDevicePage() {
  const [params] = useSearchParams()
  const [code, setCode] = useState(() => params.get('code') || '')
  const [pending, setPending] = useState<PendingPairing | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)

  async function lookup(value: string) {
    setBusy(true)
    setError(null)
    setPending(null)
    try {
      setPending(await lookupPairing(value))
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    const initial = params.get('code')
    if (initial) void lookup(initial)
    // Only the code the page opened with; later edits use the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function approve() {
    if (!pending) return
    setBusy(true)
    setError(null)
    try {
      const result = await approvePairing(pending.code)
      setDone(result.device_name)
      setPending(null)
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void lookup(code)
  }

  return (
    <div className="od-more-page od-pair-device">
      <div className="od-page-header">
        <div>
          <h1>Pair a device</h1>
          <p className="od-more-page__lede">
            Enter the code your companion or thin client shows, or scan its QR code with this phone.
            The device signs in as you.
          </p>
        </div>
      </div>
      <PageStatus error={error} errorMessage="That code did not work." />
      {done ? (
        <p className="od-pair-device__done">
          {done} is paired. It finishes signing in by itself in a few seconds. You can revoke it any
          time on <Link to="/tokens">API tokens</Link>.
        </p>
      ) : pending ? (
        <div className="od-pair-device__confirm">
          <p>
            Pair <strong>{pending.device_name}</strong> ({KIND[pending.preset] || pending.preset})
            with code <code>{pending.code}</code>?
          </p>
          <div className="od-pair-device__actions">
            <Button type="button" disabled={busy} onClick={() => void approve()}>
              Pair this device
            </Button>
            <Button type="button" disabled={busy} onClick={() => setPending(null)}>
              Not mine
            </Button>
          </div>
        </div>
      ) : (
        <form className="od-pair-device__form od-field-row" onSubmit={submit}>
          <label>
            Pairing code
            <input
              value={code}
              autoComplete="one-time-code"
              autoCapitalize="characters"
              placeholder="ABCD-2345"
              maxLength={12}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          <Button type="submit" disabled={busy || code.trim().length < 8}>
            Continue
          </Button>
        </form>
      )}
    </div>
  )
}
