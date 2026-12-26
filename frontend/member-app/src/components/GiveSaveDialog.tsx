import { useEffect, useId, useState } from 'react'
import { Button, Modal } from '@oneirodex/ui'
import { giveSave, slotLabel, type GameSave } from '../api/saves'
import { fetchFriends } from '../api/social'
import { showToast } from '../utils/toast'
import { PageStatus } from './PageStatus'

type Friend = { id: number; name: string }
type FriendRow = { status?: string; user?: Friend | null }

/** Pick a friend and send them a copy of one save state. */
export function GiveSaveDialog({
  gameUuid,
  save,
  onClose,
}: {
  gameUuid: string
  save: GameSave
  onClose: () => void
}) {
  const titleId = useId()
  const label = slotLabel(save.slot_name)
  const [friends, setFriends] = useState<Friend[] | null>(null)
  const [choice, setChoice] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    fetchFriends({ signal: controller.signal })
      .then((body: { friends?: FriendRow[] } | null) => {
        const rows = (body?.friends ?? []).flatMap(({ status, user }) =>
          status === 'accepted' && user ? [{ id: user.id, name: user.name }] : [],
        )
        setFriends(rows)
        setChoice(rows.length ? String(rows[0].id) : '')
      })
      .catch(() => {
        if (!controller.signal.aborted) setFriends([])
      })
    return () => controller.abort()
  }, [])

  async function give() {
    const friend = friends?.find((row) => String(row.id) === choice)
    if (!friend || busy) return
    setBusy(true)
    setError('')
    try {
      await giveSave(gameUuid, save.slot_name, friend.id)
      showToast(`${friend.name} now has a copy of ${label}`, 'success')
      onClose()
    } catch (err) {
      setError((err as Error)?.message || 'Could not give that save.')
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      labelledBy={titleId}
      panelClassName="od-modal-default__panel od-save-history"
    >
      <h2 id={titleId} className="od-save-history__title">
        Give {label} to a friend
      </h2>
      <PageStatus loading={friends === null} loadingMessage="Reading your friends…" inline />
      {friends && !friends.length ? (
        <p className="od-save-history__note">
          You have no friends here yet. Add one from Activity first.
        </p>
      ) : null}
      {friends?.length ? (
        <>
          <p className="od-save-history__note">
            They get their own copy as a new save. Yours stays as it is, and none of theirs are
            replaced.
          </p>
          <label>
            Friend{' '}
            <select value={choice} onChange={(event) => setChoice(event.target.value)}>
              {friends.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </label>
        </>
      ) : null}
      {error ? (
        <p className="od-save-history__error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="od-save-history__buttons">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        {friends?.length ? (
          <Button type="button" variant="primary" disabled={busy} onClick={() => void give()}>
            {busy ? 'Giving…' : 'Give a copy'}
          </Button>
        ) : null}
      </div>
    </Modal>
  )
}
