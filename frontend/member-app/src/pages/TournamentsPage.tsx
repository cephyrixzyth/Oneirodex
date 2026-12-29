import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button, useResource, useShellConfig } from '@oneirodex/ui'
import { fetchCups, fetchRecentScores, type Cup } from '../api/evenings'
import { usesNewChrome } from '../chrome/usesNewChrome'
import { EmptyNote } from '../components/EmptyNote'
import { PageStatus } from '../components/PageStatus'
import { boardName, scoreText } from '../components/scores/scoreText'
import { formatLocaleDate } from '../utils/formatLocaleDate'
import { CUP_KINDS, CupForm } from './tournaments/CupForm'
import { CupView } from './tournaments/CupView'
import '../components/ThingFields.css'
import './HouseholdPages.css'
import './tournaments/Tournaments.css'

function CupList({ cups, label }: { cups: Cup[]; label: string }) {
  return (
    <ul className="od-thing-list" aria-label={label}>
      {cups.map((cup) => (
        <li key={cup.id} className="od-thing-row">
          <div>
            <Link to={`/tournaments/${cup.id}`}>
              <strong>{cup.title}</strong>
            </Link>
            <span className="od-household__quiet">
              {[CUP_KINDS[cup.kind].name, cup.game?.name, `${cup.entrants.length} playing`]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
          <span className="od-household__badge">
            {cup.champion
              ? `Won by ${cup.champion}`
              : cup.finished
                ? 'Finished'
                : `${cup.played} of ${cup.matches_total} played`}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** What everyone got lately, with the records marked. */
function LatestScores() {
  const { data } = useResource(['recent-scores'], fetchRecentScores)
  if (!data) return null
  return (
    <section aria-labelledby="od-latest-scores">
      <h2 id="od-latest-scores" className="od-household__heading">
        Latest scores and times
      </h2>
      {data.length ? (
        <ul className="od-thing-list">
          {data.map((row) => (
            <li key={row.id} className="od-thing-row">
              <div>
                <strong>
                  {row.name}: {scoreText(row.kind, row.value)}
                </strong>
                <span className="od-household__quiet">
                  <Link to={`/game_details/${row.game.uuid}#scores`}>{row.game.name}</Link>
                  {` · ${boardName(row)} · ${formatLocaleDate(row.achieved_on)}`}
                </span>
              </div>
              {row.record ? <span className="od-household__badge">House record</span> : null}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyNote>No scores yet. Add one from a game’s page, under Scores and runs.</EmptyNote>
      )}
    </section>
  )
}

/** Tournaments: brackets and leagues between the people here, and everyone's latest scores. */
export function TournamentsPage() {
  const useNewChrome = usesNewChrome(useShellConfig())
  const { cupId } = useParams()
  const navigate = useNavigate()
  const [making, setMaking] = useState(false)
  const { data, loading, error, reload } = useResource(['tournaments'], fetchCups, {
    enabled: !cupId,
  })
  const running = data?.filter((cup) => !cup.finished) ?? []
  const past = data?.filter((cup) => cup.finished) ?? []

  return (
    <div className="od-more-page od-household">
      {useNewChrome ? null : (
        <div className="od-page-header">
          <h1>Tournaments</h1>
        </div>
      )}
      {cupId ? (
        <CupView key={cupId} id={cupId} />
      ) : (
        <>
          <p className="od-more-page__lede">
            Put people or teams against each other, in a knockout or a league. Anyone who plays can
            fill in results, and the next matches follow by themselves.
          </p>
          {making ? (
            <CupForm
              onCancel={() => setMaking(false)}
              onMade={(cup) => navigate(`/tournaments/${cup.id}`)}
            />
          ) : (
            <Button type="button" variant="primary" onClick={() => setMaking(true)}>
              Start a tournament
            </Button>
          )}
          <PageStatus
            loading={loading}
            error={error}
            errorMessage="Unable to load tournaments."
            onRetry={reload}
          />
          {data ? (
            <>
              <h2 className="od-household__heading">Under way</h2>
              {running.length ? (
                <CupList cups={running} label="Under way" />
              ) : (
                <EmptyNote>No tournament under way.</EmptyNote>
              )}
              {past.length ? (
                <>
                  <h2 className="od-household__heading">Finished</h2>
                  <CupList cups={past} label="Finished" />
                </>
              ) : null}
            </>
          ) : null}
          <LatestScores />
        </>
      )}
    </div>
  )
}
