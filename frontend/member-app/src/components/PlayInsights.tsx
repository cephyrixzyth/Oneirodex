import type { ReactNode } from 'react'
import { useResource } from '@oneirodex/ui'
import {
  fetchPlayInsights,
  fetchRarestUnlock,
  type PlayedGame,
  type PlayInsights as Insights,
} from '../api/playtime'
import { formatLocaleDate } from '../utils/formatLocaleDate'
import { spell } from './PlayWeekLine'
import './PlayInsights.css'

const PARTS = [
  { name: 'in the morning', from: 5, to: 12 },
  { name: 'in the afternoon', from: 12, to: 17 },
  { name: 'in the evening', from: 17, to: 22 },
  { name: 'late at night', from: 22, to: 29 },
]

/** The part of the day that holds the most play, when one clearly does. */
export function favouriteTime(hours: number[]): string {
  const total = hours.reduce((sum, seconds) => sum + seconds, 0)
  if (!total) return ''
  const [best] = PARTS.map(({ name, from, to }) => {
    let seconds = 0
    for (let hour = from; hour < to; hour += 1) seconds += hours[hour % 24]
    return { name, share: seconds / total }
  }).sort((a, b) => b.share - a.share)
  return best.share >= 0.4
    ? `Mostly ${best.name}: ${Math.round(best.share * 100)}% of your play.`
    : 'Spread through the day.'
}

function clock(hour: number) {
  return new Date(2000, 0, 1, hour % 24).toLocaleTimeString([], { hour: 'numeric' })
}

function day(date: string) {
  return formatLocaleDate(`${date}T12:00:00`)
}

/** A share of players, in words when it rounds to nothing. */
export function percent(share: number) {
  return share < 0.01 ? 'under 1%' : `${Math.round(share * 100)}%`
}

function GameLink({ game }: { game: PlayedGame }) {
  return <a href={`/game_details/${encodeURIComponent(game.uuid)}`}>{game.name}</a>
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function Hours({ hours }: { hours: number[] }) {
  const most = Math.max(...hours)
  return (
    <figure className="od-insights__chart">
      <figcaption>
        <strong>Time of day</strong> {favouriteTime(hours)}
      </figcaption>
      <ol className="od-insights__hours">
        {hours.map((seconds, hour) => (
          <li
            key={clock(hour)}
            title={`${clock(hour)} to ${clock(hour + 1)}: ${seconds ? spell(seconds) : 'nothing'}`}
          >
            <span style={{ height: `${(seconds / most) * 100}%` }} />
            <span className="visually-hidden">
              {clock(hour)}: {seconds ? spell(seconds) : 'nothing'}
            </span>
          </li>
        ))}
      </ol>
      <div className="od-insights__axis" aria-hidden="true">
        {[0, 6, 12, 18].map((hour) => (
          <span key={hour}>{clock(hour)}</span>
        ))}
      </div>
    </figure>
  )
}

function Eras({ eras }: { eras: Insights['eras'] }) {
  const most = Math.max(...eras.map((era) => era.seconds))
  return (
    <figure className="od-insights__chart">
      <figcaption>
        <strong>When your games came out</strong>
      </figcaption>
      <ol className="od-insights__eras">
        {eras.map(({ decade, seconds }) => (
          <li key={decade}>
            <span>{decade}s</span>
            <span className="od-insights__track">
              <span style={{ width: `${(seconds / most) * 100}%` }} />
            </span>
            <span>{spell(seconds)}</span>
          </li>
        ))}
      </ol>
    </figure>
  )
}

/** When, how long and which years' games: what the play history adds up to. */
export function PlayInsights() {
  const { data } = useResource(['playtime', 'insights'], ({ signal }) =>
    fetchPlayInsights({ signal }),
  )
  const { data: rarest } = useResource(['playtime', 'rarest-unlock'], ({ signal }) =>
    fetchRarestUnlock({ signal }),
  )
  if (!data) return null
  const { longest_day: longestDay, longest_sitting: sitting, most_returned: returned } = data
  const timed = data.hours.some(Boolean)
  if (!timed && !longestDay && !data.eras.length && !rarest) return null

  return (
    <section className="od-insights" aria-labelledby="play-insights-heading">
      <div className="od-playtime__section-head">
        <h2 id="play-insights-heading">Your habits</h2>
      </div>
      <dl className="od-insights__facts">
        {longestDay ? (
          <Fact label="Longest day">
            {spell(longestDay.seconds)} on {day(longestDay.date)}, mostly{' '}
            <GameLink game={longestDay.top_game} />
          </Fact>
        ) : null}
        {sitting ? (
          <Fact label="Longest sitting">
            {spell(sitting.seconds)} of <GameLink game={sitting} /> on {day(sitting.date)}
          </Fact>
        ) : null}
        {data.usual_sitting ? (
          <Fact label="Usual sitting">{spell(data.usual_sitting)}</Fact>
        ) : null}
        {returned ? (
          <Fact label="Came back to most">
            <GameLink game={returned} />, {returned.sessions} times
          </Fact>
        ) : null}
        {rarest ? (
          <Fact label="Rarest achievement">
            {rarest.title} in <GameLink game={rarest.game} />, held by {percent(rarest.share)} of
            its players
          </Fact>
        ) : null}
      </dl>
      <div className="od-insights__charts">
        {timed ? <Hours hours={data.hours} /> : null}
        {data.eras.length > 1 ? <Eras eras={data.eras} /> : null}
      </div>
    </section>
  )
}
