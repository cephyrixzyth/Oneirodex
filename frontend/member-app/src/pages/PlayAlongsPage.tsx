import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button, useResource, useShellConfig } from '@oneirodex/ui'
import { fetchAlongs } from '../api/evenings'
import { usesNewChrome } from '../chrome/usesNewChrome'
import { EmptyNote } from '../components/EmptyNote'
import { PageStatus } from '../components/PageStatus'
import { formatLocaleDate } from '../utils/formatLocaleDate'
import { AlongForm } from './playAlongs/AlongForm'
import { AlongView } from './playAlongs/AlongView'
import '../components/ThingFields.css'
import './HouseholdPages.css'
import './playAlongs/PlayAlongs.css'

/** Play-alongs: a game at the same time, talked about without spoilers. */
export function PlayAlongsPage() {
  const useNewChrome = usesNewChrome(useShellConfig())
  const { alongId } = useParams()
  const navigate = useNavigate()
  const [making, setMaking] = useState(false)
  const { data, loading, error, reload } = useResource(['play-alongs'], fetchAlongs, {
    enabled: !alongId,
  })
  return (
    <div className="od-more-page od-household">
      {useNewChrome ? null : (
        <div className="od-page-header">
          <h1>Play-alongs</h1>
        </div>
      )}
      {alongId ? (
        <AlongView key={alongId} id={alongId} />
      ) : (
        <>
          <p className="od-more-page__lede">
            Play the same game at the same time, like a book club. What people write about a part
            stays hidden until you have finished that part too.
          </p>
          {making ? (
            <AlongForm
              onCancel={() => setMaking(false)}
              onMade={(along) => navigate(`/play-alongs/${along.id}`)}
            />
          ) : (
            <Button type="button" variant="primary" onClick={() => setMaking(true)}>
              Start a play-along
            </Button>
          )}
          <PageStatus
            loading={loading}
            error={error}
            errorMessage="Unable to load play-alongs."
            onRetry={reload}
          />
          {data && !data.length ? <EmptyNote>No play-alongs yet.</EmptyNote> : null}
          {data?.length ? (
            <ul className="od-thing-list">
              {data.map((along) => (
                <li key={along.id} className="od-thing-row">
                  <div className="od-household__game">
                    {along.game.cover_url ? (
                      <img src={along.game.cover_url} alt="" loading="lazy" />
                    ) : null}
                    <div>
                      <Link to={`/play-alongs/${along.id}`}>
                        <strong>{along.title}</strong>
                      </Link>
                      <span className="od-household__quiet">
                        {[
                          along.game.name,
                          `${along.members.length} ${along.members.length === 1 ? 'player' : 'players'}`,
                          along.ends_on ? `until ${formatLocaleDate(along.ends_on)}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </div>
                  </div>
                  <span className="od-household__badge">
                    {along.joined
                      ? `${along.reached} of ${along.parts.length} finished`
                      : 'Not joined'}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </div>
  )
}
