import { useEffect, useId, useState, type FormEvent } from 'react'
import { Button, Modal } from '@oneirodex/ui'
import { changePlaylist, fetchMusic, makePlaylist, type PlaylistSummary } from '../api/music'
import { showToast } from '../utils/toast'
import { PageStatus } from './PageStatus'
import './AddToPlaylist.css'

/** Put tracks in one of your playlists, or in a new one. */
export function AddToPlaylist({
  trackIds,
  suggestedName,
  onClose,
}: {
  trackIds: number[]
  suggestedName: string
  onClose: () => void
}) {
  const titleId = useId()
  const [lists, setLists] = useState<PlaylistSummary[] | null>(null)
  const [choice, setChoice] = useState('new')
  const [name, setName] = useState(suggestedName)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    fetchMusic({ signal: controller.signal })
      .then(({ playlists }) => {
        setLists(playlists)
        if (playlists.length) setChoice(String(playlists[0].id))
      })
      .catch(() => {
        if (!controller.signal.aborted) setLists([])
      })
    return () => controller.abort()
  }, [])

  async function add(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const list =
        choice === 'new'
          ? await makePlaylist(name, trackIds)
          : await changePlaylist(Number(choice), { add: trackIds })
      showToast(`Added to ${list.name}`, 'success')
      onClose()
    } catch (err) {
      setError((err as Error)?.message || 'Couldn’t add to the playlist.')
      setBusy(false)
    }
  }

  return (
    <Modal open onClose={onClose} labelledBy={titleId} panelClassName="od-modal-default__panel">
      <form className="od-music-form" onSubmit={(event) => void add(event)}>
        <h2 id={titleId}>Add to a playlist</h2>
        <PageStatus loading={lists === null} loadingMessage="Reading your playlists…" inline />
        {lists?.length ? (
          <label>
            Playlist
            <select value={choice} onChange={(event) => setChoice(event.target.value)}>
              {lists.map((list) => (
                <option key={list.id} value={list.id}>
                  {list.name}
                </option>
              ))}
              <option value="new">A new playlist</option>
            </select>
          </label>
        ) : null}
        {choice === 'new' && lists ? (
          <label>
            Name
            <input
              type="text"
              value={name}
              maxLength={80}
              required
              onChange={(event) => setName(event.target.value)}
            />
          </label>
        ) : null}
        {error ? <p role="alert">{error}</p> : null}
        <div className="od-btn-bar">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy || !lists}>
            Add
          </Button>
        </div>
      </form>
    </Modal>
  )
}
