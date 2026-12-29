import { Link } from 'react-router-dom'
import { useResource } from '@oneirodex/ui'
import { fetchUpNext, UP_NEXT_KEY } from '../api/evenings'
import './ContinueStrip.css'
import './UpNextStrip.css'

/** Discover: the start of the member's own Up next list. */
export function UpNextStrip() {
  const { data } = useResource(UP_NEXT_KEY, fetchUpNext)
  if (!data?.length) return null
  return (
    <section className="od-continue od-up-next" aria-labelledby="od-up-next">
      <h2 id="od-up-next" className="od-continue__heading">
        <Link to="/up-next">Up next</Link>
      </h2>
      <ol className="od-continue__games">
        {data.slice(0, 12).map((game) => (
          <li key={game.uuid}>
            <Link className="od-continue__game" to={`/game_details/${game.uuid}`}>
              {game.cover_url ? (
                <img src={game.cover_url} alt="" loading="lazy" />
              ) : (
                <span className="od-continue__blank" aria-hidden="true" />
              )}
              <span className="od-continue__name">{game.name}</span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}
