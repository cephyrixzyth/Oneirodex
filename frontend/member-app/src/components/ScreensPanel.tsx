import { useState } from 'react'
import { Button, confirmAction, useResource, useViewer } from '@oneirodex/ui'
import { createScreen, fetchScreens, removeScreen, type ScreenKind } from '../api/screens'
import { PageStatus } from './PageStatus'
import { showToast } from '../utils/toast'
import './ThingFields.css'

const KINDS: { id: ScreenKind; label: string; use: string }[] = [
  {
    id: 'overlay',
    label: 'Stream overlay',
    use: 'Add it as a browser source in OBS. Everything around the card is see-through. Put /right, /top or /plain at the end to move the card or leave out the times; /right,top does both.',
  },
  {
    id: 'marquee',
    label: 'Cabinet sign',
    use: 'Open it full screen on the wide display above a cabinet.',
  },
  {
    id: 'panel',
    label: 'Small display',
    use: 'Open it on an old phone or tablet. A display without a browser can read the picture address: set its width and height, and add &ink=1 for electronic paper.',
  },
]

function addresses(kind: ScreenKind, token: string) {
  const origin = window.location.origin
  const page = { label: 'Address', url: `${origin}/static/screen.html#${kind}/${token}` }
  return kind === 'panel'
    ? [
        page,
        {
          label: 'Picture address',
          url: `${origin}/api/screens/${token}/picture.jpg?width=320&height=240`,
        },
      ]
    : [page]
}

/** Addresses for screens that show what this member is playing. */
export function ScreensPanel() {
  const { isChild, isGuest } = useViewer()
  const mine = !isChild && !isGuest
  const { data, reload } = useResource(['screens'], fetchScreens, { enabled: mine })
  const [kind, setKind] = useState<ScreenKind>('overlay')
  const [made, setMade] = useState<{ id: number; kind: ScreenKind; token: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  if (!mine) return null

  async function run(work: () => Promise<unknown>) {
    setBusy(true)
    setError(null)
    try {
      await work()
      void reload()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const make = () =>
    run(async () => {
      const { screen, token } = await createScreen(kind)
      setMade({ id: screen.id, kind, token })
    })

  async function remove(id: number) {
    const sure = await confirmAction({
      title: 'Take this address back?',
      body: 'The screen that uses it goes empty. You can make a new address after.',
      confirmLabel: 'Take it back',
    })
    if (!sure) return
    await run(async () => {
      await removeScreen(id)
      if (made?.id === id) setMade(null)
    })
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      showToast('Address copied', 'success')
    } catch {
      showToast('Could not copy. Select the address and copy it by hand.', 'error')
    }
  }

  const label = (id: ScreenKind) => KINDS.find((entry) => entry.id === id)?.label ?? id
  const picked = KINDS.find((entry) => entry.id === (made?.kind ?? kind))

  return (
    <section className="od-systems-group" aria-labelledby="screens-heading">
      <h2 id="screens-heading" className="od-systems-group__title">
        Show what you play
      </h2>
      <p>
        An address for a stream, a cabinet or a small display. It shows the game you play now and
        needs no sign-in, so anyone who has it can see that. Private games stay hidden.
      </p>
      <div className="od-thing-actions od-field-row">
        <label>
          For{' '}
          <select value={kind} onChange={(event) => setKind(event.target.value as ScreenKind)}>
            {KINDS.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>
        <Button type="button" disabled={busy} onClick={() => void make()}>
          Make an address
        </Button>
      </div>
      <PageStatus inline error={error} />
      {made ? (
        <div role="status">
          <p>Copy it now. It is not shown again. {picked?.use}</p>
          <ul className="od-thing-list">
            {addresses(made.kind, made.token).map((entry) => (
              <li key={entry.label} className="od-thing-row">
                <span>
                  {entry.label}: <code>{entry.url}</code>
                </span>
                <Button type="button" size="sm" onClick={() => void copy(entry.url)}>
                  Copy
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {data?.length ? (
        <ul className="od-thing-list">
          {data.map((screen) => (
            <li key={screen.id} className="od-thing-row">
              <span>
                {label(screen.kind)}, starting {screen.token_hint}…{' '}
                {screen.last_read_at
                  ? `Last used ${screen.last_read_at.slice(0, 10)}.`
                  : 'Not used yet.'}
              </span>
              <Button
                type="button"
                size="sm"
                disabled={busy}
                aria-label={`Take back ${label(screen.kind)} ${screen.token_hint}`}
                onClick={() => void remove(screen.id)}
              >
                Take back
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
