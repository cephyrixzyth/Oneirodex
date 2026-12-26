import { useEffect, useId, useState } from 'react'
import { Button } from '@oneirodex/ui'
import { logPlay } from '../api/playtime'
import {
  clearPlayTimer,
  elapsedMinutes,
  readPlayTimer,
  startPlayTimer,
  type PlayTimer,
} from '../utils/playTimer'
import { showToast } from '../utils/toast'
import './PlayLogPanel.css'

const MAX_MINUTES = 24 * 60

/** `YYYY-MM-DDTHH:MM` in local time, the value a datetime-local input wants. */
function localInputValue(date: Date) {
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return shifted.toISOString().slice(0, 16)
}

function clock(minutes: number) {
  const hours = Math.floor(minutes / 60)
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`
}

/**
 * Time play the server cannot see: a stopwatch to run beside a real console,
 * or a session typed in afterwards. The stopwatch keeps only its start time in
 * this browser, so closing the page does not stop it.
 */
export function PlayLogPanel({
  gameUuid,
  gameName,
  onLogged,
}: {
  gameUuid: string
  gameName: string
  onLogged?: () => void
}) {
  const formId = useId()
  const [timer, setTimer] = useState<PlayTimer | null>(() => readPlayTimer())
  const [now, setNow] = useState(() => Date.now())
  const [open, setOpen] = useState(false)
  const [minutes, setMinutes] = useState('60')
  const [startedAt, setStartedAt] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!timer) return
    const id = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(id)
  }, [timer])

  const mine = timer?.gameUuid === gameUuid
  const running = timer ? elapsedMinutes(timer, now) : 0

  async function save(entry: { minutes: number; startedAt?: string; note?: string }) {
    setBusy(true)
    setError('')
    try {
      await logPlay(gameUuid, entry)
      showToast(`Logged ${clock(entry.minutes)} of ${gameName}`, 'success')
      onLogged?.()
      return true
    } catch (err) {
      setError((err as Error)?.message || 'Could not log that session.')
      return false
    } finally {
      setBusy(false)
    }
  }

  async function stopTimer() {
    if (!timer) return
    const length = Math.max(1, elapsedMinutes(timer, Date.now()))
    if (length > MAX_MINUTES) {
      // Left running overnight or longer: ask for the real length instead of guessing.
      setStartedAt(localInputValue(new Date(timer.startedAt)))
      setMinutes('')
      setOpen(true)
      setError('This timer ran for more than a day. Enter how long you really played.')
      clearPlayTimer()
      setTimer(null)
      return
    }
    if (await save({ minutes: length, startedAt: new Date(timer.startedAt).toISOString() })) {
      clearPlayTimer()
      setTimer(null)
    }
  }

  async function submit() {
    const length = Number(minutes)
    if (!Number.isFinite(length) || length < 1 || length > MAX_MINUTES) {
      setError('Enter between 1 minute and 24 hours.')
      return
    }
    const saved = await save({
      minutes: length,
      startedAt: startedAt ? new Date(startedAt).toISOString() : undefined,
      note: note.trim() || undefined,
    })
    if (saved) {
      setOpen(false)
      setNote('')
      setStartedAt('')
    }
  }

  return (
    <section id="log-play" className="od-play-log" aria-label="Log play">
      <div className="od-play-log__bar">
        {mine ? (
          <>
            <span role="timer">Playing for {clock(running)}</span>
            <Button
              type="button"
              variant="primary"
              disabled={busy}
              onClick={() => void stopTimer()}
            >
              Stop and log
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                clearPlayTimer()
                setTimer(null)
              }}
            >
              Discard timer
            </Button>
          </>
        ) : timer ? (
          <span>
            The timer is running for{' '}
            <a href={`/game_details/${timer.gameUuid}#log-play`}>{timer.gameName}</a>.
          </span>
        ) : (
          <Button
            type="button"
            onClick={() => {
              setNow(Date.now())
              setTimer(startPlayTimer(gameUuid, gameName))
            }}
          >
            Start play timer
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          aria-expanded={open}
          aria-controls={formId}
          onClick={() => setOpen((shown) => !shown)}
        >
          Log a past session
        </Button>
      </div>
      <form
        id={formId}
        hidden={!open}
        className="od-play-log__form"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <label>
          Minutes played
          <input
            type="number"
            min={1}
            max={MAX_MINUTES}
            required
            value={minutes}
            onChange={(event) => setMinutes(event.target.value)}
          />
        </label>
        <label>
          Started (empty means it just ended)
          <input
            type="datetime-local"
            value={startedAt}
            max={localInputValue(new Date(now))}
            onChange={(event) => setStartedAt(event.target.value)}
          />
        </label>
        <label>
          Note
          <input value={note} maxLength={1000} onChange={(event) => setNote(event.target.value)} />
        </label>
        <Button type="submit" variant="primary" disabled={busy}>
          Log session
        </Button>
      </form>
      {error ? (
        <p className="od-play-log__error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  )
}
