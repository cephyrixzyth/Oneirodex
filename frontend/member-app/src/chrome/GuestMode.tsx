import { useId, useState, type FormEvent } from 'react'
import { ActionMenuIcon, Button, Modal } from '@oneirodex/ui'
import { leaveGuestMode, startGuestMode } from '../api/evenings'
import { PageStatus } from '../components/PageStatus'
import '../components/ThingFields.css'
import './GuestMode.css'

const PIN = { inputMode: 'numeric', pattern: '[0-9]{4,8}', minLength: 4, maxLength: 8 } as const

/** Every page is built for whoever holds the browser, so start again from the first one. */
const openAgain = () => window.location.assign('/discover')

/** Choose a PIN and hand the browser over, or give the PIN and take it back. */
export function GuestModeDialog({
  isGuest,
  onClose,
  onDone = openAgain,
}: {
  isGuest: boolean
  onClose: () => void
  onDone?: () => void
}) {
  const titleId = useId()
  const [secret, setSecret] = useState('')
  const [again, setAgain] = useState('')
  const [withPassword, setWithPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const differs = !isGuest && again !== '' && again !== secret

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (!isGuest) await startGuestMode(secret)
      else await leaveGuestMode(withPassword ? { password: secret } : { pin: secret })
      onDone()
    } catch (err) {
      setError(err)
      setSecret('')
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      labelledBy={titleId}
      panelClassName="od-modal-default__panel od-guest"
    >
      <h2 id={titleId} className="od-guest__title">
        {isGuest ? 'Leave guest mode' : 'Guest mode'}
      </h2>
      {isGuest ? null : (
        <>
          <p>
            Hand this browser to somebody else. They can look through the games and play them in the
            browser. They cannot change anything, download, open your messages or settings, or sign
            you out.
          </p>
          <p className="od-guest__quiet">
            What they play does not count as your play time and leaves your saves alone. It holds
            for this browser until you give the PIN or your password.
          </p>
        </>
      )}
      <form className="od-thing-form" onSubmit={(event) => void save(event)}>
        <label>
          {withPassword ? 'Your password' : isGuest ? 'PIN' : 'Choose a PIN'}
          <input
            key={String(withPassword)}
            type="password"
            required
            autoFocus
            autoComplete={withPassword ? 'current-password' : 'off'}
            {...(withPassword ? {} : PIN)}
            value={secret}
            onChange={(event) => setSecret(event.target.value)}
          />
        </label>
        {isGuest ? null : (
          <label>
            The PIN again
            <input
              type="password"
              required
              autoComplete="off"
              {...PIN}
              value={again}
              aria-invalid={differs}
              onChange={(event) => setAgain(event.target.value)}
            />
            {differs ? <span className="od-guest__quiet">The two are not the same</span> : null}
          </label>
        )}
        <div className="od-thing-form__wide od-thing-actions">
          <PageStatus inline error={error} />
          <Button
            type="submit"
            variant="primary"
            disabled={busy || !secret || (!isGuest && again !== secret)}
          >
            {isGuest ? 'Leave guest mode' : 'Start guest mode'}
          </Button>
          {isGuest ? (
            <Button
              type="button"
              onClick={() => {
                setSecret('')
                setError(null)
                setWithPassword(!withPassword)
              }}
            >
              {withPassword ? 'Use the PIN' : 'Use my password'}
            </Button>
          ) : null}
          <Button type="button" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** In guest mode this stands where the account menu was. */
export function LeaveGuestButton() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="od-cbtn" onClick={() => setOpen(true)}>
        <ActionMenuIcon name="lock" />
        Guest mode
      </button>
      {open ? <GuestModeDialog isGuest onClose={() => setOpen(false)} /> : null}
    </>
  )
}
