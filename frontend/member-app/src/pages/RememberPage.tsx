import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button, useResource, useShellConfig } from '@oneirodex/ui'
import { findRemembered } from '../api/evenings'
import { usesNewChrome } from '../chrome/usesNewChrome'
import { EmptyNote } from '../components/EmptyNote'
import { PageStatus } from '../components/PageStatus'
import '../components/ThingFields.css'
import './HouseholdPages.css'

/** "Name that game": find one from what you still know about it. */
export function RememberPage() {
  const useNewChrome = usesNewChrome(useShellConfig())
  // In the address, so that going back from a game shows the answers again.
  const [params, setParams] = useSearchParams()
  const asked = params.get('q') ?? ''
  const [text, setText] = useState(asked)
  const { data, loading, error, reload } = useResource(
    ['remember', asked],
    ({ signal }) => findRemembered(asked, { signal }),
    { enabled: Boolean(asked) },
  )

  function find(event: FormEvent) {
    event.preventDefault()
    setParams({ q: text.trim() })
  }

  return (
    <div className="od-more-page od-household">
      {useNewChrome ? null : (
        <div className="od-page-header">
          <h1>Name that game</h1>
        </div>
      )}
      <p className="od-more-page__lede">
        Write down what you still remember, in your own words: when you played it, on what, what it
        looked like, what you did. The words are looked up in this library only.
      </p>
      <form className="od-thing-form od-household__card" role="search" onSubmit={find}>
        <label className="od-thing-form__wide">
          What you remember
          <textarea
            rows={3}
            maxLength={500}
            placeholder="A racing game from the nineties on PlayStation, seen from above, with boats"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        <div className="od-thing-form__wide od-thing-actions">
          <Button type="submit" variant="primary" disabled={!text.trim()}>
            Find it
          </Button>
        </div>
      </form>
      {asked ? (
        <PageStatus
          loading={loading}
          error={error}
          errorMessage="Unable to look that up."
          onRetry={reload}
        />
      ) : null}
      {data && !error ? (
        <>
          <p className="od-household__quiet" role="status">
            {data.understood.length
              ? `Looked for: ${data.understood.join(', ')}`
              : 'None of that says much about a game. Try a year, a system, a kind of game or something you saw in it.'}
          </p>
          {data.understood.length && !data.games.length ? (
            <EmptyNote>Nothing in the library fits. Try fewer or other words.</EmptyNote>
          ) : null}
          {data.games.length ? (
            <ul className="od-thing-list" aria-label="Games that fit">
              {data.games.map((game) => (
                <li key={game.uuid} className="od-thing-row">
                  <div className="od-household__game">
                    {game.cover_url ? <img src={game.cover_url} alt="" loading="lazy" /> : null}
                    <div>
                      <Link to={`/game_details/${game.uuid}`}>
                        <strong>{game.name}</strong>
                      </Link>
                      <span className="od-household__quiet">
                        {[game.year, game.system].filter(Boolean).join(' · ')}
                      </span>
                      {game.summary ? <span>{game.summary}</span> : null}
                      <span className="od-household__quiet">Fits: {game.why.join(', ')}</span>
                    </div>
                  </div>
                  <span className="od-household__badge">
                    {game.fits} of {game.of}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
    </div>
  )
}
