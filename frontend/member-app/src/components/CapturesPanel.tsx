import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchCaptures, type Capture } from '../api/captures'
import { CaptureGrid } from './CaptureGrid'

/** The member's screenshots and clips of one game. Nothing shows when there are none. */
export function CapturesPanel({ gameUuid }: { gameUuid: string }) {
  const [captures, setCaptures] = useState<Capture[]>([])
  const [more, setMore] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    setCaptures([])
    fetchCaptures({ game: gameUuid }, 1, { signal: controller.signal }).then(
      (page) => {
        setCaptures(page.captures)
        setMore(page.more)
      },
      () => {},
    )
    return () => controller.abort()
  }, [gameUuid])

  if (!captures.length) return null
  return (
    <section className="od-details-page__section" id="captures">
      <h2>Captures</h2>
      <CaptureGrid
        captures={captures}
        showGame={false}
        onChanged={(changed) =>
          setCaptures((all) =>
            changed.game?.uuid === gameUuid
              ? all.map((one) => (one.id === changed.id ? changed : one))
              : all.filter((one) => one.id !== changed.id),
          )
        }
      />
      {more ? (
        <p>
          <Link to={`/captures?game=${encodeURIComponent(gameUuid)}`}>See them all</Link>
        </p>
      ) : null}
    </section>
  )
}
