import type { ArcadeScores } from '../api/arcade'
import { BADGES, SCORED } from './games/badges'
import type { GameId } from './games/types'

const SHOOTERS = ['gallery', 'night']

/** The game room on the page: every game, the scores, and what there is to achieve. */
export function GameRoomPanel({
  scores,
  news,
  onPlay,
  onShooter,
}: {
  scores: ArcadeScores | null
  news: string
  onPlay: (id: GameId) => void
  onShooter: (spot: number) => void
}) {
  const earned = new Set(scores?.badges.map(({ id }) => id))
  return (
    <div className="od-arcade__room">
      <p role="status">{news}</p>
      <div className="od-arcade__scores">
        <table>
          <caption>Games and scores</caption>
          <thead>
            <tr>
              <th scope="col">Game</th>
              <th scope="col">Your best</th>
              <th scope="col">Best of the house</th>
            </tr>
          </thead>
          <tbody>
            {SCORED.map(({ id, name }) => {
              const game = scores?.games.find((one) => one.id === id)
              const top = game?.top[0]
              return (
                <tr key={id}>
                  <th scope="row">
                    <button
                      type="button"
                      className="od-cbtn"
                      onClick={() =>
                        SHOOTERS.includes(id)
                          ? onShooter(SHOOTERS.indexOf(id))
                          : onPlay(id as GameId)
                      }
                    >
                      {name}
                    </button>
                  </th>
                  <td>{game?.plays ? game.best : 'Not played'}</td>
                  <td>{top ? `${top.score}, ${top.name}` : 'Nobody yet'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <h3>
        Achievements, {earned.size} of {BADGES.length}
      </h3>
      <ul className="od-arcade__badges">
        {BADGES.map(({ id, name, how }) => (
          <li key={id} data-earned={earned.has(id)}>
            <strong>
              {name}
              {earned.has(id) ? ', done' : ''}
            </strong>
            <span>{how}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
