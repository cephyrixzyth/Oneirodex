import { useCallback, useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { copyText } from '../copyText.js'
import {
  cardSaveHref,
  createDevicePassword,
  getMemoryCards,
  getRetroarchStatus,
  type MemoryCard,
  type RetroarchStatus,
} from '../retroarchApi.js'
import { formatWhen, messageOf } from './accountModalShared'
import { Note } from './AccountPanels'

function Value({ label, value }: { label: string; value: string }): ReactNode {
  return (
    <div className="od-acct__row">
      <div className="od-acct__row-main">
        <p className="od-acct__row-sub">{label}</p>
        <code className="od-acct__link">{value}</code>
      </div>
      <button
        type="button"
        className="od-cbtn"
        aria-label={`Copy ${label.toLowerCase()}`}
        onClick={() => copyText(value)}
      >
        Copy
      </button>
    </div>
  )
}

/** RetroArch Cloud Sync: a password per device, what is synced, memory cards. */
export function SaveSyncPanel(): ReactNode {
  const [status, setStatus] = useState<RetroarchStatus | null>(null)
  const [cards, setCards] = useState<MemoryCard[]>([])
  const [name, setName] = useState('')
  const [made, setMade] = useState<{ username: string; password: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const [nextStatus, nextCards] = await Promise.all([
        getRetroarchStatus(signal),
        getMemoryCards(signal),
      ])
      if (signal?.aborted) return
      setStatus(nextStatus)
      setCards(nextCards)
    } catch (err) {
      if (!signal?.aborted) setError(messageOf(err, 'Could not load save sync.'))
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !name.trim()) return
    setBusy(true)
    setError('')
    try {
      setMade(await createDevicePassword(name.trim()))
      setName('')
    } catch (err) {
      setError(messageOf(err, 'Could not make a device password.'))
    } finally {
      setBusy(false)
    }
  }

  if (!status) {
    return error ? <Note tone="error">{error}</Note> : <p className="od-acct__empty">Loading…</p>
  }
  if (!status.enabled) {
    return <p className="od-acct__empty">Save sync is off on this server.</p>
  }

  return (
    <>
      <Note tone="error">{error}</Note>
      <p className="od-acct__hint">
        Play on any device with RetroArch and carry on in the browser, or the other way round. Make
        a password for each device, then enter these values in RetroArch under Settings, Saving,
        Cloud Sync.
      </p>

      {made ? (
        <div className="od-acct__note od-acct__note--good" role="status">
          <p style={{ margin: 0 }}>Enter these now. The password is not shown again.</p>
          <Value label="Server address" value={`${window.location.origin}${status.path}`} />
          <Value label="Username" value={made.username} />
          <Value label="Password" value={made.password} />
          <p className="od-acct__hint">
            Turn on Cloud Sync, choose webdav as the backend, and turn on Sync Saves.
          </p>
          <div className="od-acct__actions">
            <button type="button" className="od-cbtn" onClick={() => setMade(null)}>
              Done
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleCreate}>
          <label className="od-acct__field">
            <span className="od-acct__label">Device name</span>
            <input
              className="od-acct__input"
              value={name}
              placeholder="Steam Deck"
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
              {busy ? 'Creating…' : 'Create device password'}
            </button>
          </div>
          <p className="od-acct__hint">To cut a device off, revoke it under API tokens.</p>
        </form>
      )}

      <p className="od-acct__label od-acct__label--follow">Synced</p>
      <p className="od-acct__row-sub">
        {status.files === 0
          ? 'Nothing yet. Files appear after the first sync.'
          : `${status.files} ${status.files === 1 ? 'file' : 'files'}, ${status.games} matched to ${
              status.games === 1 ? 'a game' : 'games'
            } in the library. Last change ${formatWhen(status.last_sync)}.`}
      </p>

      {status.waiting.length > 0 ? (
        <>
          <p className="od-acct__label od-acct__label--follow">Waiting for you to pick a save</p>
          <ul className="od-acct__list">
            {status.waiting.map((item) => (
              <li key={item.path} className="od-acct__row">
                <div className="od-acct__row-main">
                  <p className="od-acct__row-title">{item.game_name}</p>
                  <p className="od-acct__row-sub">{item.path}</p>
                </div>
                <a className="od-cbtn" href={`/game_details/${item.game_uuid}`}>
                  Open game
                </a>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {cards.map((card) => (
        <div key={card.id}>
          <p className="od-acct__label od-acct__label--follow">
            {card.system === 'ps1' ? 'PlayStation' : 'PlayStation 2'} memory card
          </p>
          <p className="od-acct__row-sub">{card.path}</p>
          <ul className="od-acct__list">
            {card.saves.map((save) => (
              <li key={save.index} className="od-acct__row">
                <div className="od-acct__row-main">
                  <p className="od-acct__row-title">{save.game?.name || save.title || save.name}</p>
                  <p className="od-acct__row-sub">
                    {[
                      save.game ? save.title : '',
                      save.code,
                      `${Math.ceil(save.size_bytes / 1024)} KB`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <a
                  className="od-cbtn"
                  href={cardSaveHref(card, save)}
                  aria-label={`Download ${save.title || save.name}`}
                >
                  Download
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  )
}
