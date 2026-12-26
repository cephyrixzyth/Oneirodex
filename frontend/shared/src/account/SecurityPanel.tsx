import { useCallback, useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { copyText } from '../copyText.js'
import { passkeysUsable } from '../passkeys.js'
import {
  addPasskey,
  confirmTwoFactor,
  getSecurity,
  removePasskey,
  renewRecoveryCodes,
  startTwoFactor,
  turnOffTwoFactor,
  type SecurityState,
  type TwoFactorSetup,
} from '../securityApi.js'
import { formatWhen, messageOf } from './accountModalShared'
import { Note } from './AccountPanels'

/** What the password form is about to do. */
type Task = 'start' | 'off' | 'codes' | 'passkey'

const TASK_LABEL: Record<Task, string> = {
  start: 'Set up two-factor sign-in',
  off: 'Turn off two-factor sign-in',
  codes: 'Make new recovery codes',
  passkey: 'Add a passkey',
}

/** Authenticator app codes, recovery codes and passkeys for this account. */
export function SecurityPanel(): ReactNode {
  const [state, setState] = useState<SecurityState | null>(null)
  const [task, setTask] = useState<Task | null>(null)
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null)
  const [code, setCode] = useState('')
  const [codes, setCodes] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  const load = useCallback(
    () =>
      getSecurity()
        .then(setState)
        .catch((err) => setError(messageOf(err, 'Could not load your security settings.'))),
    [],
  )
  useEffect(() => {
    void load()
  }, [load])

  async function run(action: () => Promise<unknown>, message = '') {
    if (busy) return
    setBusy(true)
    setError('')
    setDone('')
    try {
      await action()
      setTask(null)
      setPassword('')
      setName('')
      setDone(message)
      await load()
    } catch (err) {
      setError(messageOf(err, 'That did not work. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  function handleTask(event: FormEvent) {
    event.preventDefault()
    if (task === 'start') void run(async () => setSetup(await startTwoFactor(password)))
    if (task === 'off') void run(() => turnOffTwoFactor(password), 'Two-factor sign-in is off.')
    if (task === 'codes') {
      void run(async () => setCodes((await renewRecoveryCodes(password)).recovery_codes))
    }
    if (task === 'passkey') void run(() => addPasskey(password, name), 'Passkey added.')
  }

  function handleConfirm(event: FormEvent) {
    event.preventDefault()
    void run(async () => {
      setCodes((await confirmTwoFactor(code)).recovery_codes)
      setSetup(null)
      setCode('')
    }, 'Two-factor sign-in is on.')
  }

  function choose(next: Task) {
    setTask(next)
    setPassword('')
    setError('')
    setDone('')
  }

  if (!state) {
    return error ? <Note tone="error">{error}</Note> : <p className="od-acct__empty">Loading…</p>
  }

  if (codes.length > 0) {
    return (
      <div className="od-acct__note od-acct__note--good" role="status">
        <p style={{ margin: 0 }}>
          Save these recovery codes somewhere other than your phone. Each one signs you in once if
          you lose the phone. They are not shown again, and any older ones have stopped working.
        </p>
        <pre className="od-acct__link">{codes.join('\n')}</pre>
        <div className="od-acct__actions">
          <button type="button" className="od-cbtn" onClick={() => copyText(codes.join('\n'))}>
            Copy codes
          </button>
          <button type="button" className="od-cbtn od-cbtn--primary" onClick={() => setCodes([])}>
            I saved them
          </button>
        </div>
      </div>
    )
  }

  if (setup) {
    return (
      <form onSubmit={handleConfirm}>
        <Note tone="error">{error}</Note>
        <p className="od-acct__hint">
          Scan this with an authenticator app, such as Aegis, 2FAS or the one in your password
          manager. Then enter the six-digit code it shows.
        </p>
        <img className="od-acct__qr" src={setup.qr} alt="Code to scan with an authenticator app" />
        <p className="od-acct__hint">Cannot scan it? Enter this key in the app instead:</p>
        <code className="od-acct__link">{setup.secret.match(/.{1,4}/g)?.join(' ')}</code>
        <label className="od-acct__field">
          <span className="od-acct__label od-acct__label--follow">Code from the app</span>
          <input
            className="od-acct__input"
            value={code}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={8}
            onChange={(event) => setCode(event.target.value)}
            required
          />
        </label>
        <div className="od-acct__actions">
          <button type="submit" className="od-cbtn od-cbtn--primary" disabled={busy || !code}>
            Turn on
          </button>
          <button type="button" className="od-cbtn" onClick={() => setSetup(null)}>
            Cancel
          </button>
        </div>
      </form>
    )
  }

  const usable = passkeysUsable()
  return (
    <>
      <Note tone="error">{error}</Note>
      <Note tone="good">{done}</Note>

      {task ? (
        <form onSubmit={handleTask}>
          <p className="od-acct__label">{TASK_LABEL[task]}</p>
          {task === 'passkey' ? (
            <label className="od-acct__field">
              <span className="od-acct__label">Name for this passkey</span>
              <input
                className="od-acct__input"
                value={name}
                maxLength={60}
                placeholder="My phone"
                onChange={(event) => setName(event.target.value)}
              />
            </label>
          ) : null}
          <label className="od-acct__field">
            <span className="od-acct__label">Current password</span>
            <input
              className="od-acct__input"
              type="password"
              value={password}
              autoComplete="current-password"
              autoFocus
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          <div className="od-acct__actions">
            <button type="submit" className="od-cbtn od-cbtn--primary" disabled={busy || !password}>
              Continue
            </button>
            <button type="button" className="od-cbtn" onClick={() => setTask(null)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className="od-acct__label">Two-factor sign-in</p>
          <p className="od-acct__hint">
            {state.two_factor
              ? `On. Signing in with your password also asks for a code. ${state.recovery_codes_left} recovery ${
                  state.recovery_codes_left === 1 ? 'code' : 'codes'
                } left.`
              : 'Off. Turn it on and signing in with your password also asks for a code from an app on your phone.'}
          </p>
          <div className="od-acct__actions">
            {state.two_factor ? (
              <>
                <button type="button" className="od-cbtn" onClick={() => choose('codes')}>
                  New recovery codes
                </button>
                <button type="button" className="od-cbtn" onClick={() => choose('off')}>
                  Turn off
                </button>
              </>
            ) : (
              <button
                type="button"
                className="od-cbtn od-cbtn--primary"
                onClick={() => choose('start')}
              >
                Set up
              </button>
            )}
          </div>

          <p className="od-acct__label od-acct__label--follow">Passkeys</p>
          <p className="od-acct__hint">
            {usable
              ? 'Sign in with your fingerprint, face or device PIN instead of a password. A passkey works at the address it was made for.'
              : 'Passkeys need an https:// address with a name. This page was opened over http or by IP address, so the browser does not offer them here.'}
          </p>
          <ul className="od-acct__list">
            {state.passkeys.map((row) => (
              <li key={row.id} className="od-acct__row">
                <div className="od-acct__row-main">
                  <p className="od-acct__row-title">{row.name}</p>
                  <p className="od-acct__row-sub">
                    {row.host} ·{' '}
                    {row.last_used_at
                      ? `last used ${formatWhen(row.last_used_at)}`
                      : 'not used yet'}
                  </p>
                </div>
                <button
                  type="button"
                  className="od-cbtn"
                  disabled={busy}
                  aria-label={`Remove ${row.name}`}
                  onClick={() => run(() => removePasskey(row.id), `Removed ${row.name}.`)}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          {usable ? (
            <div className="od-acct__actions">
              <button type="button" className="od-cbtn" onClick={() => choose('passkey')}>
                Add a passkey
              </button>
            </div>
          ) : null}
        </>
      )}
    </>
  )
}
