import { useState, type FormEvent } from 'react'
import { Button, passkeysUsable, signInWithCode, signInWithPasskey } from '@oneirodex/ui'

const messageOf = (cause: unknown) =>
  cause instanceof Error ? cause.message : 'The request could not be completed.'

/** The step after the password, for an account with an authenticator app. */
export function SecondFactorForm({
  next,
  onSignedIn,
  onError,
  onBack,
}: {
  next?: string
  onSignedIn: (url: string) => void
  onError: (message: string) => void
  onBack: () => void
}) {
  const [code, setCode] = useState('')
  const [recovery, setRecovery] = useState(false)
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy || !code.trim()) return
    setBusy(true)
    onError('')
    try {
      const result = await signInWithCode(code, next)
      onSignedIn(result.next_url || '/')
    } catch (cause) {
      onError(messageOf(cause))
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <h1 className="auth-pilot__title">Enter your code</h1>
      <p className="auth-pilot__lede">
        {recovery
          ? 'Enter one of the recovery codes you saved. Each one works once.'
          : 'Open your authenticator app and enter the six-digit code for Oneirodex.'}
      </p>
      <form className="auth-pilot__form auth-pilot__form--login" onSubmit={handleSubmit}>
        <label className="auth-pilot__field">
          <span>{recovery ? 'Recovery code' : 'Code'}</span>
          <input
            key={String(recovery)}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            inputMode={recovery ? 'text' : 'numeric'}
            autoComplete={recovery ? 'off' : 'one-time-code'}
            maxLength={24}
            autoFocus
            required
          />
        </label>
        <Button
          variant="primary"
          size="lg"
          className="auth-pilot__submit"
          disabled={busy || !code.trim()}
          type="submit"
        >
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <nav className="auth-pilot__links auth-pilot__links--login" aria-label="Other ways">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setRecovery((on) => !on)
            setCode('')
          }}
        >
          {recovery ? 'Use the app instead' : 'Use a recovery code'}
        </Button>
        <Button variant="ghost" size="sm" onClick={onBack}>
          Back
        </Button>
      </nav>
    </>
  )
}

/** Shown where the browser can use passkeys at all. */
export function PasskeyButton({
  next,
  onSignedIn,
  onError,
}: {
  next?: string
  onSignedIn: (url: string) => void
  onError: (message: string) => void
}) {
  const [busy, setBusy] = useState(false)
  if (!passkeysUsable()) return null

  async function handleClick() {
    setBusy(true)
    onError('')
    try {
      const result = await signInWithPasskey(next)
      onSignedIn(result.next_url || '/')
    } catch (cause) {
      onError(messageOf(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Button size="lg" className="auth-pilot__passkey" disabled={busy} onClick={handleClick}>
      Sign in with a passkey
    </Button>
  )
}
