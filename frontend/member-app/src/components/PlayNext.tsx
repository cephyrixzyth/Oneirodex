import { useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Modal, useResource } from '@oneirodex/ui'
import { fetchPlayNext, type TimeToPlay } from '../api/playtime'
import { coverUrl } from '../utils/coverUrl'
import { PageStatus } from './PageStatus'
import './PlayNext.css'

const TIMES: { key: TimeToPlay; label: string }[] = [
  { key: 'short', label: '15 minutes' },
  { key: 'evening', label: 'An hour or two' },
  { key: 'long', label: 'All day' },
]

const NOTHING: Record<TimeToPlay, string> = {
  short: 'Nothing here is known to suit a short break yet. Play a few games and this fills in.',
  evening: 'Nothing here is known to fit an evening yet. Mark a game as Unfinished to see it here.',
  long: 'No long stories with a known length are left to start or carry on.',
}

/** "What should I play?": say how long there is, get games that fit and why. */
export function PlayNext() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="od-cbtn" onClick={() => setOpen(true)}>
        What should I play?
      </button>
      {open ? <PlayNextDialog onClose={() => setOpen(false)} /> : null}
    </>
  )
}

function PlayNextDialog({ onClose }: { onClose: () => void }) {
  const titleId = useId()
  const [time, setTime] = useState<TimeToPlay>('evening')
  // What the last press showed, so "Show others" really shows others.
  const [seen, setSeen] = useState<string[]>([])
  const chosen = useRef<HTMLButtonElement>(null)
  const { data, loading, error, reload } = useResource(
    ['play-next', time, seen.join(',')],
    ({ signal }) => fetchPlayNext(time, { exclude: seen, signal }),
  )

  function choose(next: TimeToPlay) {
    setSeen([])
    setTime(next)
  }

  return (
    <Modal
      open
      onClose={onClose}
      labelledBy={titleId}
      panelClassName="od-modal-default__panel od-play-next"
      initialFocusRef={chosen}
      lockScroll
    >
      <h2 id={titleId} className="od-play-next__title">
        How long do you have?
      </h2>
      <div className="od-play-next__times" role="group" aria-labelledby={titleId}>
        {TIMES.map(({ key, label }) => (
          <button
            key={key}
            ref={key === time ? chosen : undefined}
            type="button"
            className="od-cbtn"
            aria-pressed={key === time}
            onClick={() => choose(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <PageStatus
        loading={loading}
        error={error}
        errorMessage="Couldn’t look right now."
        loadingMessage="Looking…"
        onRetry={reload}
        inline
      />
      {!loading && !error && data ? (
        data.length ? (
          <ul className="od-play-next__list">
            {data.map((game) => (
              <li key={game.uuid}>
                <Link to={`/game_details/${encodeURIComponent(game.uuid)}`} onClick={onClose}>
                  <img src={coverUrl(game.cover_url)} alt="" loading="lazy" />
                  <span>
                    <strong>{game.name}</strong>
                    <span className="od-play-next__reason">{game.reason}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="od-play-next__reason">
            {seen.length ? 'That was everything that fits.' : NOTHING[time]}
          </p>
        )
      ) : null}
      <div className="od-play-next__buttons">
        {data?.length ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => setSeen([...seen, ...data.map((game) => game.uuid)].slice(-50))}
          >
            Show others
          </Button>
        ) : seen.length ? (
          <Button type="button" variant="ghost" onClick={() => setSeen([])}>
            Start again
          </Button>
        ) : null}
        <Button type="button" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
    </Modal>
  )
}
