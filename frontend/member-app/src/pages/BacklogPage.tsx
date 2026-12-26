import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, useResource, useShellConfig } from '@oneirodex/ui'
import { fetchBacklog, type BacklogGame } from '../api/backlog'
import { ContextBar } from '../chrome/ContextBar'
import { EmptyNote } from '../components/EmptyNote'
import { PageStatus } from '../components/PageStatus'
import { storeName } from '../utils/storeActivity'
import './BacklogPage.css'

type Length = 'all' | 'short' | 'medium' | 'long'

const LENGTHS: Array<{ id: Length; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'short', label: 'Under 10 h' },
  { id: 'medium', label: '10 to 30 h' },
  { id: 'long', label: 'Over 30 h' },
]

export function fitsLength(hours: number | null | undefined, length: Length): boolean {
  if (length === 'all') return true
  if (!hours) return false
  if (length === 'short') return hours < 10
  if (length === 'medium') return hours >= 10 && hours <= 30
  return hours > 30
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false
}

function BacklogTile({ game, highlight }: { game: BacklogGame; highlight?: boolean }) {
  return (
    <Link
      to={`/game_details/${encodeURIComponent(game.uuid)}`}
      className={`od-backlog__tile${highlight ? ' is-picked' : ''}`}
    >
      {game.cover_url ? (
        <img src={game.cover_url} alt="" loading="lazy" className="od-backlog__cover" />
      ) : (
        <span className="od-backlog__cover od-backlog__cover--blank" aria-hidden="true" />
      )}
      <span className="od-backlog__name">{game.name}</span>
      <span className="od-backlog__meta">
        {game.hltb_hours ? `${game.hltb_hours} h to beat` : 'Length unknown'}
      </span>
    </Link>
  )
}

export function BacklogPage() {
  const shellConfig = useShellConfig()
  const useNewChrome = Boolean(shellConfig.enableNewChrome)
  const { data, loading, error, reload } = useResource(['backlog', 'me'], ({ signal }) =>
    fetchBacklog({ signal }),
  )
  const [length, setLength] = useState<Length>('all')
  const [rolling, setRolling] = useState<BacklogGame | null>(null)
  const [picked, setPicked] = useState<BacklogGame | null>(null)
  const timer = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (timer.current != null) window.clearInterval(timer.current)
    },
    [],
  )

  const never = data?.never_started || []
  const shown = useMemo(
    () => never.filter((game) => fitsLength(game.hltb_hours, length)),
    [never, length],
  )
  const totals = data?.totals

  function spin() {
    const pool = shown.length ? shown : never
    if (!pool.length) return
    const choice = pool[Math.floor(Math.random() * pool.length)]
    if (timer.current != null) window.clearInterval(timer.current)
    setPicked(null)
    if (prefersReducedMotion() || pool.length === 1) {
      setRolling(null)
      setPicked(choice)
      return
    }
    let ticks = 0
    timer.current = window.setInterval(() => {
      ticks += 1
      if (ticks >= 14) {
        if (timer.current != null) window.clearInterval(timer.current)
        timer.current = null
        setRolling(null)
        setPicked(choice)
        return
      }
      setRolling(pool[Math.floor(Math.random() * pool.length)])
    }, 90)
  }

  const summary = totals
    ? `${totals.never_started} never started${
        totals.hours_to_clear ? ` · about ${Math.round(totals.hours_to_clear)} h to clear` : ''
      }`
    : null
  const current = rolling || picked

  return (
    <>
      {useNewChrome ? <ContextBar summary={summary} /> : null}
      <div className="od-more-page od-backlog">
        {useNewChrome ? null : (
          <div className="od-page-header">
            <div>
              <h1>Backlog</h1>
              <p className="od-more-page__lede">
                Games you own and never started, shortest first. Filled in from your play history
                and store links, nothing to type.
              </p>
            </div>
          </div>
        )}

        <PageStatus
          loading={loading}
          error={error}
          errorMessage="Unable to load your backlog."
          loadingMessage="Loading your backlog…"
          onRetry={reload}
        />

        {!error && data ? (
          <>
            {totals ? (
              <section className="od-backlog__stats" aria-label="Backlog summary">
                <div>
                  <strong>{totals.never_started}</strong>
                  <span>never started</span>
                </div>
                {totals.hours_to_clear ? (
                  <div>
                    <strong>{Math.round(totals.hours_to_clear)} h</strong>
                    <span>
                      to clear
                      {totals.hours_known_for < totals.never_started
                        ? ` (${totals.hours_known_for} with a known length)`
                        : ''}
                    </span>
                  </div>
                ) : null}
              </section>
            ) : null}

            {never.length ? (
              <section className="od-backlog__spin" aria-live="polite">
                <Button variant="primary" onClick={spin}>
                  Pick one for me
                </Button>
                <span className="od-backlog__hint">
                  {length === 'all'
                    ? 'Picks from the whole list.'
                    : 'Picks from the length you filtered.'}
                </span>
                {current ? (
                  <div className="od-backlog__pick">
                    <BacklogTile game={current} highlight={!rolling} />
                    {!rolling ? <p>Tonight: {current.name}</p> : null}
                  </div>
                ) : null}
              </section>
            ) : null}

            <div className="od-backlog__filters" role="group" aria-label="Length to beat">
              {LENGTHS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className="od-filter-chip"
                  aria-pressed={length === option.id}
                  onClick={() => setLength(option.id)}
                >
                  {option.label}
                </button>
              ))}
              <span className="od-backlog__count">{shown.length} games</span>
            </div>

            {shown.length ? (
              <div className="od-backlog__grid">
                {shown.map((game) => (
                  <BacklogTile key={game.uuid} game={game} />
                ))}
              </div>
            ) : (
              <EmptyNote className="od-backlog__empty">
                {never.length
                  ? 'Nothing that length. Try another filter.'
                  : 'Nothing waiting. Games show up here when you mark them Unplayed, or when a linked store says you own one and never launched it.'}
              </EmptyNote>
            )}

            {data.left_behind.length ? (
              <section className="od-backlog__section">
                <h2>Left behind</h2>
                <p className="od-backlog__hint">
                  Started, under two hours played, and not touched for 90 days.
                </p>
                <div className="od-backlog__grid">
                  {data.left_behind.map((game) => (
                    <BacklogTile key={game.uuid} game={game} />
                  ))}
                </div>
              </section>
            ) : null}

            {data.owned_elsewhere.length ? (
              <section className="od-backlog__section">
                <h2>Owned elsewhere, never played</h2>
                <p className="od-backlog__hint">
                  From your linked stores. These are not in the household library.
                </p>
                <ul className="od-backlog__list">
                  {data.owned_elsewhere.map((title) => (
                    <li key={`${title.store}-${title.external_app_id}`}>
                      <span>{title.name}</span>
                      <span className="od-backlog__store">{storeName(title.store)}</span>
                    </li>
                  ))}
                </ul>
                {data.owned_elsewhere_more ? (
                  <p className="od-backlog__hint">Showing the first 300.</p>
                ) : null}
              </section>
            ) : null}
          </>
        ) : null}
      </div>
    </>
  )
}
