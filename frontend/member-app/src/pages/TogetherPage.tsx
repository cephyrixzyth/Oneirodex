import { useNavigate, useParams } from 'react-router-dom'
import { useShellConfig } from '@oneirodex/ui'
import { usesNewChrome } from '../chrome/usesNewChrome'
import { TogetherDeck } from './household/TogetherDeck'
import { TogetherSetup } from './household/TogetherSetup'
import '../components/ThingFields.css'
import './HouseholdPages.css'

/** What can we play together? Say who is here, then answer yes or no until everyone agrees. */
export function TogetherPage() {
  const useNewChrome = usesNewChrome(useShellConfig())
  const { roundId } = useParams()
  const navigate = useNavigate()
  return (
    <div className="od-more-page od-household">
      {useNewChrome ? null : (
        <div className="od-page-header">
          <h1>Pick a game</h1>
        </div>
      )}
      {roundId ? (
        <TogetherDeck key={roundId} id={roundId} />
      ) : (
        <>
          <p className="od-more-page__lede">
            Say who is playing. You get games from the library that suit all of you and that
            everyone can open; each of you says yes or no until you agree.
          </p>
          <TogetherSetup onStarted={(round) => navigate(`/together/${round.id}`)} />
        </>
      )}
    </div>
  )
}
