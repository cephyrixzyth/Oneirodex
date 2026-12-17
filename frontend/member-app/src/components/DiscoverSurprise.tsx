import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { fetchSurprise } from '../api/discover'
import './DiscoverSurprise.css'

/** How many recent picks a press asks the server not to repeat. */
const RECENT_LIMIT = 20
const RECENT_KEY = 'od.discover.surpriseRecent'

function readRecent(): string[] {
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(RECENT_KEY) || '[]')
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : []
  } catch {
    return []
  }
}

function rememberPick(uuid: string) {
  try {
    const next = [uuid, ...readRecent().filter((id) => id !== uuid)].slice(0, RECENT_LIMIT)
    window.sessionStorage.setItem(RECENT_KEY, JSON.stringify(next))
  } catch {
    /* Private mode: repeats are possible, the button still works. */
  }
}

/**
 * *Surprise me* (INSP-4b): one press, one game.
 *
 * It used to open a panel with genre chips, a "Pick something" button and a
 * result card, which was three presses and a scroll to reach a game (human,
 * 2026-12-17: "really it should just work pushing surprise me"). Now the bar
 * button draws a title from the top of the member's own ranking and opens its
 * page. Pressing it again after coming back skips the last picks of this
 * session, so it never hands back the same game twice in a row.
 */
export function DiscoverSurprise() {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')

  const surprise = useCallback(() => {
    setBusy(true)
    setNote('')
    fetchSurprise({ exclude: readRecent() })
      .then((pick) => {
        const uuid = typeof pick.game?.uuid === 'string' ? pick.game.uuid : ''
        if (!uuid) {
          setNote(pick.reason || 'Nothing to pick yet.')
          return
        }
        rememberPick(uuid)
        navigate(`/game_details/${encodeURIComponent(uuid)}`)
      })
      .catch(() => setNote('Couldn’t pick right now. Try again.'))
      .finally(() => setBusy(false))
  }, [navigate])

  return (
    <span className="od-surprise">
      <button
        type="button"
        className="od-cbtn"
        onClick={surprise}
        disabled={busy}
        aria-busy={busy}
        title="Open a game picked from what you play"
      >
        {busy ? 'Picking…' : 'Surprise me'}
      </button>
      <span className="od-surprise__note" role="status">
        {note}
      </span>
    </span>
  )
}
