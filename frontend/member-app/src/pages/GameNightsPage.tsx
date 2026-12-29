import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Button, useResource, useShellConfig, useViewer } from '@oneirodex/ui'
import { fetchNights, type GameNight } from '../api/household'
import { usesNewChrome } from '../chrome/usesNewChrome'
import { CalendarSubscribe } from '../components/CalendarSubscribe'
import { EmptyNote } from '../components/EmptyNote'
import { PageStatus } from '../components/PageStatus'
import { NightDetail } from './household/NightDetail'
import { NightForm } from './household/NightForm'
import { nightTime } from './household/nightTime'
import '../components/ThingFields.css'
import './HouseholdPages.css'

const SAID = { yes: 'You’re coming', maybe: 'You said maybe', no: 'You can’t come' }

function NightList({ nights, label }: { nights: GameNight[]; label: string }) {
  return (
    <ul className="od-thing-list" aria-label={label}>
      {nights.map((night) => {
        const coming = night.guests.filter((guest) => guest.answer === 'yes').length
        const playing = night.games.find((game) => game.chosen)
        return (
          <li key={night.id} className="od-thing-row">
            <div>
              <Link to={`/game-nights/${night.id}`}>
                <strong>{night.title}</strong>
              </Link>
              <span className="od-household__quiet">
                {[nightTime(night.starts_at), night.location, `${coming} coming`, playing?.name]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
            <span className="od-household__badge">
              {night.cancelled
                ? 'Cancelled'
                : night.my_answer
                  ? SAID[night.my_answer]
                  : 'Waiting for your answer'}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** Game nights: pick a date, ask people, vote on what to play. */
export function GameNightsPage() {
  const useNewChrome = usesNewChrome(useShellConfig())
  const { isChild } = useViewer()
  const { nightId } = useParams()
  const navigate = useNavigate()
  // "Pick a game" hands over what everyone agreed on.
  const plan = useLocation().state as { games?: string[]; people?: number[] } | null
  const [making, setMaking] = useState(Boolean(plan?.games))
  const { data, loading, error, reload } = useResource(['game-nights'], fetchNights, {
    enabled: !nightId,
  })

  return (
    <div className="od-more-page od-household">
      {useNewChrome ? null : (
        <div className="od-page-header">
          <h1>Game nights</h1>
        </div>
      )}
      {nightId ? (
        <NightDetail key={nightId} id={nightId} />
      ) : (
        <>
          <p className="od-more-page__lede">
            Pick a date, ask people along and vote on what to play. Everyone invited gets a notice,
            and a reminder before it starts.
          </p>
          <PageStatus
            loading={loading}
            error={error}
            errorMessage="Unable to load game nights."
            loadingMessage="Loading game nights…"
            onRetry={reload}
          />
          {!isChild && !making ? (
            <Button type="button" variant="primary" onClick={() => setMaking(true)}>
              Plan a game night
            </Button>
          ) : null}
          {making && !isChild ? (
            <NightForm
              games={plan?.games}
              people={plan?.people}
              onCancel={() => setMaking(false)}
              onSaved={(night) => navigate(`/game-nights/${night.id}`)}
            />
          ) : null}
          {data ? (
            <>
              <h2 className="od-household__heading">Coming up</h2>
              {data.coming.length ? (
                <NightList nights={data.coming} label="Coming up" />
              ) : (
                <EmptyNote>Nothing planned yet.</EmptyNote>
              )}
              {data.past.length ? (
                <>
                  <h2 className="od-household__heading">Past</h2>
                  <NightList nights={data.past} label="Past" />
                </>
              ) : null}
              {isChild ? null : <CalendarSubscribe kind="nights" />}
            </>
          ) : null}
        </>
      )}
    </div>
  )
}
