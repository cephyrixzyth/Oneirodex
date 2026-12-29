import { useEffect, useState } from 'react'
import { Button, PageStatus } from '@oneirodex/ui'
import { getJson, postJson } from '../api/adminApi'
import { errorText } from '../utils/errorText'
import { CollapsibleAdminCard } from './CollapsibleAdminCard'

interface Shelf {
  enabled: boolean
  libraries: string[]
  folder: string
  set_up: boolean
  games: number
  choices: { uuid: string; name: string }[]
  wrote?: { games: number; written: number; removed: number }
}

const URL = '/api/admin/media-shelf'

/** System › Server: show the library as a shelf in Jellyfin, Emby or Kodi. */
export function MediaShelfPanel() {
  const [shelf, setShelf] = useState<Shelf | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    getJson(URL)
      .then((data: Shelf) => setShelf(data))
      .catch((cause) => setError(errorText(cause) || 'Could not load the shelf.'))
  }, [])

  async function send(path: string, body: object, done: (answer: Shelf) => string) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const answer = (await postJson(path, body)) as Shelf
      setShelf(answer)
      setMessage(done(answer))
    } catch (cause) {
      setError(errorText(cause) || 'That did not work.')
    } finally {
      setBusy(false)
    }
  }

  const save = (change: Partial<Pick<Shelf, 'enabled' | 'libraries'>>) =>
    shelf &&
    void send(
      URL,
      { enabled: shelf.enabled, libraries: shelf.libraries, ...change },
      () => 'Saved.',
    )

  return (
    <CollapsibleAdminCard title="Shelf in a media server">
      <p className="od-admin-muted">
        Writes one film folder per game, with its cover, description and a short clip that says
        where to play it. Point a film library of Jellyfin, Emby or Kodi at the same folder.
      </p>
      <PageStatus error={error || null} loading={!shelf && !error} loadingMessage="Loading…" />
      {shelf && !shelf.set_up ? (
        <p className="od-admin-hint">
          Mount an empty folder at <code>{shelf.folder}</code> in the container, writable, to use
          this.
        </p>
      ) : null}
      {shelf?.set_up ? (
        <div className="od-admin-form">
          <label className="od-admin-field">
            <input
              type="checkbox"
              checked={shelf.enabled}
              disabled={busy}
              onChange={(event) => save({ enabled: event.target.checked })}
            />{' '}
            Keep the shelf up to date every hour
          </label>
          <fieldset>
            <legend>Libraries on the shelf. With none ticked, all of them are.</legend>
            {shelf.choices.map((library) => (
              <label key={library.uuid} className="od-admin-field">
                <input
                  type="checkbox"
                  checked={shelf.libraries.includes(library.uuid)}
                  disabled={busy}
                  onChange={(event) =>
                    save({
                      libraries: event.target.checked
                        ? [...shelf.libraries, library.uuid]
                        : shelf.libraries.filter((uuid) => uuid !== library.uuid),
                    })
                  }
                />{' '}
                {library.name}
              </label>
            ))}
          </fieldset>
          <p className="od-admin-hint">
            Everyone who can open that library in the media server sees these titles. Library access
            and age limits set here do not apply there; the age rating is passed on, so the media
            server’s own parental control can use it.
          </p>
          <Button
            type="button"
            disabled={busy}
            onClick={() =>
              void send(`${URL}/write`, {}, ({ wrote }) =>
                wrote
                  ? `${wrote.games} games on the shelf, ${wrote.written} written, ${wrote.removed} removed.`
                  : 'Done.',
              )
            }
          >
            {busy ? 'Working…' : 'Write the shelf now'}
          </Button>
          <p className="od-admin-muted">{shelf.games} games on the shelf</p>
        </div>
      ) : null}
      {message ? (
        <PageStatus announcement="status" className="od-admin-muted">
          {message}
        </PageStatus>
      ) : null}
    </CollapsibleAdminCard>
  )
}
