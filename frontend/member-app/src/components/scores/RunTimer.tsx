import { useEffect, useRef, useState } from 'react'
import { Button } from '@oneirodex/ui'
import type { Split } from '../../api/evenings'
import { timeText } from './scoreText'

/**
 * A stopwatch with splits. `best` are the splits of the member's own best run:
 * every split shows how far ahead or behind that one this run is.
 */
export function RunTimer({
  best,
  onDone,
}: {
  best: Split[]
  onDone: (total: number, splits: Split[]) => void
}) {
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [now, setNow] = useState(0)
  const [splits, setSplits] = useState<number[]>([])
  const frame = useRef(0)
  const running = startedAt !== null

  useEffect(() => {
    if (startedAt === null) return undefined
    const tick = () => {
      setNow(performance.now() - startedAt)
      frame.current = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame.current)
  }, [startedAt])

  const elapsed = () => Math.round(performance.now() - (startedAt ?? 0))
  const nameOf = (index: number) => best[index]?.name ?? `Split ${index + 1}`

  function stop() {
    const total = elapsed()
    setStartedAt(null)
    setNow(total)
    onDone(
      total,
      splits.map((ms, index) => ({ name: nameOf(index), ms })),
    )
  }

  return (
    <div className="od-run-timer">
      <output className="od-run-timer__clock" aria-live="off">
        {timeText(Math.round(now), 1)}
      </output>
      <div className="od-thing-actions">
        {running ? (
          <>
            <Button
              type="button"
              variant="primary"
              disabled={splits.length >= 60}
              onClick={() => setSplits([...splits, elapsed()])}
            >
              Split
            </Button>
            <Button type="button" onClick={stop}>
              Finish
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setStartedAt(null)
                setNow(0)
                setSplits([])
              }}
            >
              Reset
            </Button>
          </>
        ) : (
          <Button
            type="button"
            variant="primary"
            onClick={() => {
              setSplits([])
              setStartedAt(performance.now())
            }}
          >
            Start the timer
          </Button>
        )}
      </div>
      {splits.length ? (
        <ol className="od-run-timer__splits">
          {splits.map((ms, index) => {
            const before = best[index]?.ms
            const apart = before === undefined ? null : ms - before
            return (
              <li key={index}>
                <span>{nameOf(index)}</span>
                <span>{timeText(ms, 1)}</span>
                {apart === null ? null : (
                  <span data-ahead={apart <= 0}>
                    {apart <= 0 ? '−' : '+'}
                    {timeText(Math.abs(apart), 1)}
                    <span className="visually-hidden">{apart <= 0 ? ' ahead' : ' behind'}</span>
                  </span>
                )}
              </li>
            )
          })}
        </ol>
      ) : null}
    </div>
  )
}
