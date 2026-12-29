import { useResource } from '@oneirodex/ui'
import { fetchContinueGames, resumeHref, savePictureUrl } from '../api/saves'
import { formatRelativeTime } from '../utils/formatRelativeTime'
import './ContinueStrip.css'

/** Discover: browser games to carry on with, each showing the screen it stopped at. */
export function ContinueStrip() {
  const { data } = useResource(['continue-games'], fetchContinueGames)
  // Extra to the shelves below: nothing to say while it loads or when it fails.
  if (!data?.games?.length) return null
  return (
    <section className="od-continue" aria-labelledby="od-continue">
      <h2 id="od-continue" className="od-continue__heading">
        Continue in the browser
      </h2>
      <ul className="od-continue__games">
        {data.games.map(({ uuid, name, play_url, state }) => (
          <li key={uuid}>
            <a
              className="od-continue__game"
              href={resumeHref(play_url, state.slot_name) ?? play_url}
            >
              {state.has_picture ? (
                <img
                  src={savePictureUrl(uuid, state.slot_name, state.updated_at)}
                  alt=""
                  loading="lazy"
                />
              ) : (
                <span className="od-continue__blank" aria-hidden="true" />
              )}
              <span className="od-continue__name">{name}</span>
              <span className="od-continue__when">{formatRelativeTime(state.updated_at)}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
