import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useResource, useShellConfig } from '@oneirodex/ui'
import { fetchYearReview, yearReviewCardUrl, type ReviewGame } from '../api/yearReview'
import { ContextBar } from '../chrome/ContextBar'
import { EmptyNote } from '../components/EmptyNote'
import { PageStatus } from '../components/PageStatus'
import { formatLocaleDate } from '../utils/formatLocaleDate'
import './YearReviewPage.css'

export function hoursText(seconds: number): string {
  const hours = seconds / 3600
  if (hours >= 10) return `${Math.round(hours)} h`
  if (hours >= 1) return `${hours.toFixed(1)} h`
  return `${Math.round(seconds / 60)} min`
}

function GameLine({ game, detail }: { game: ReviewGame; detail?: string }) {
  return (
    <Link to={`/game_details/${encodeURIComponent(game.uuid)}`} className="od-review__game">
      {game.cover_url ? (
        <img src={game.cover_url} alt="" loading="lazy" className="od-review__cover" />
      ) : (
        <span className="od-review__cover od-review__cover--blank" aria-hidden="true" />
      )}
      <span className="od-review__game-text">
        <span className="od-review__game-name">{game.name}</span>
        {detail ? <span className="od-review__muted">{detail}</span> : null}
      </span>
    </Link>
  )
}

/** Year in review: a member's year of play, worked out from play sessions. */
export function YearReviewPage() {
  const shellConfig = useShellConfig()
  const useNewChrome = Boolean(shellConfig.enableNewChrome)
  const [year, setYear] = useState<number | null>(null)
  const { data, loading, error, reload } = useResource(
    ['year-review', 'me', String(year ?? 'current')],
    ({ signal }) => fetchYearReview(year, { signal }),
  )

  const peak = data ? Math.max(1, ...data.months.map((row) => row.seconds)) : 1
  const summary = data ? `${data.year} · ${hoursText(data.total_seconds)}` : null

  return (
    <>
      {useNewChrome ? <ContextBar summary={summary} /> : null}
      <div className="od-more-page od-review">
        {useNewChrome ? null : (
          <div className="od-page-header">
            <div>
              <h1>Year in review</h1>
              <p className="od-more-page__lede">
                Your year of play, added up from your play sessions and synced store playtime.
              </p>
            </div>
          </div>
        )}

        <PageStatus
          loading={loading}
          error={error}
          errorMessage="Unable to load your year in review."
          loadingMessage="Adding up your year…"
          onRetry={reload}
        />

        {!error && data ? (
          <>
            <div className="od-review__bar">
              {data.years.length > 1 ? (
                <label className="od-review__year">
                  <span>Year</span>
                  <select
                    value={data.year}
                    onChange={(event) => setYear(Number(event.target.value))}
                  >
                    {data.years.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {data.total_seconds ? (
                <a
                  className="od-btn"
                  href={yearReviewCardUrl(data.year)}
                  download={`oneirodex-${data.year}.svg`}
                >
                  Download share card
                </a>
              ) : null}
            </div>

            {data.total_seconds ? (
              <>
                <section className="od-review__stats" aria-label={`${data.year} totals`}>
                  <div>
                    <strong>{hoursText(data.total_seconds)}</strong>
                    <span>played</span>
                  </div>
                  <div>
                    <strong>{data.games_played}</strong>
                    <span>{data.games_played === 1 ? 'game' : 'games'}</span>
                  </div>
                  <div>
                    <strong>{data.active_days}</strong>
                    <span>days with play</span>
                  </div>
                  <div>
                    <strong>{data.longest_streak}</strong>
                    <span>day longest streak</span>
                  </div>
                  <div>
                    <strong>{data.finished.length}</strong>
                    <span>finished</span>
                  </div>
                </section>

                <div className="od-review__columns">
                  <section aria-labelledby="od-review-top">
                    <h2 id="od-review-top">Most played</h2>
                    <ol className="od-review__top">
                      {data.top_games.map((game) => (
                        <li key={game.uuid}>
                          <GameLine
                            game={game}
                            detail={`${hoursText(game.seconds || 0)} · ${game.sessions} sessions`}
                          />
                        </li>
                      ))}
                    </ol>
                  </section>

                  <section aria-labelledby="od-review-months">
                    <h2 id="od-review-months">Month by month</h2>
                    <div className="od-review__months" role="list">
                      {data.months.map((row) => (
                        <div
                          key={row.month}
                          role="listitem"
                          className="od-review__month"
                          title={`${row.month}: ${hoursText(row.seconds)}`}
                        >
                          <span
                            className="od-review__month-bar"
                            style={{ height: `${Math.round((row.seconds / peak) * 100)}%` }}
                          />
                          <span className="od-review__month-label">{row.month.slice(0, 1)}</span>
                        </div>
                      ))}
                    </div>
                    <p className="od-review__muted">
                      {data.busiest_month ? `Busiest month: ${data.busiest_month}. ` : ''}
                      {data.favorite_weekday ? `You played most on ${data.favorite_weekday}s.` : ''}
                    </p>
                  </section>
                </div>

                <section className="od-review__facts" aria-label="Highlights">
                  {data.first_game ? (
                    <div>
                      <h3>First game of the year</h3>
                      <GameLine
                        game={data.first_game}
                        detail={formatLocaleDate(data.first_game.date, { fallback: null }) || ''}
                      />
                    </div>
                  ) : null}
                  {data.longest_session ? (
                    <div>
                      <h3>Longest sitting</h3>
                      <GameLine
                        game={data.longest_session}
                        detail={hoursText(data.longest_session.seconds || 0)}
                      />
                    </div>
                  ) : null}
                  {data.top_rated ? (
                    <div>
                      <h3>Your top rated</h3>
                      <GameLine
                        game={data.top_rated}
                        detail={`${(data.top_rated.rating || 0) / 2} out of 5 stars`}
                      />
                    </div>
                  ) : null}
                  {data.busiest_day ? (
                    <div>
                      <h3>Biggest day</h3>
                      <p>
                        {formatLocaleDate(data.busiest_day.date, { fallback: null })} ·{' '}
                        {hoursText(data.busiest_day.seconds)}
                      </p>
                    </div>
                  ) : null}
                </section>

                {data.platforms.length > 1 ? (
                  <section aria-labelledby="od-review-platforms">
                    <h2 id="od-review-platforms">By system</h2>
                    <ul className="od-review__platforms">
                      {data.platforms.map((row) => (
                        <li key={row.platform}>
                          <span>{row.platform}</span>
                          <span className="od-review__muted">{hoursText(row.seconds)}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}

                {data.finished.length ? (
                  <section aria-labelledby="od-review-finished">
                    <h2 id="od-review-finished">Finished this year</h2>
                    <div className="od-review__finished">
                      {data.finished.map((game) => (
                        <GameLine key={game.uuid} game={game} />
                      ))}
                    </div>
                  </section>
                ) : null}
              </>
            ) : (
              <EmptyNote>
                No play in {data.year} yet. Sessions from browser play, the companion and synced
                store playtime fill this page in by themselves.
              </EmptyNote>
            )}
          </>
        ) : null}
      </div>
    </>
  )
}
