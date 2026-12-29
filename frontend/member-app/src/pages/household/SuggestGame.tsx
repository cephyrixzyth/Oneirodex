import { useState, type FormEvent } from 'react'
import { Button } from '@oneirodex/ui'
import { searchGames } from '../../api/collections'
import { EmptyNote } from '../../components/EmptyNote'
import { PageStatus } from '../../components/PageStatus'

interface Found {
  uuid: string
  name: string
}

/** Look a game up and put it on the night's list. */
export function SuggestGame({
  label = 'Suggest a game',
  listed,
  busy,
  onPick,
}: {
  label?: string
  listed: string[]
  busy: boolean
  onPick: (uuid: string) => void
}) {
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<Found[] | null>(null)
  const [error, setError] = useState<unknown>(null)

  async function search(event: FormEvent) {
    event.preventDefault()
    setError(null)
    try {
      setFound(await searchGames(query, { limit: 8 }))
    } catch (err) {
      setError(err)
    }
  }

  const shown = found?.filter((game) => !listed.includes(game.uuid))
  return (
    <div className="od-household__suggest">
      <form
        className="od-thing-actions od-field-row"
        role="search"
        onSubmit={(event) => void search(event)}
      >
        <input
          type="search"
          aria-label={label}
          placeholder={label}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <Button type="submit" disabled={!query.trim()}>
          Search
        </Button>
      </form>
      <PageStatus inline error={error} />
      {shown && !shown.length ? <EmptyNote>No other game by that name here.</EmptyNote> : null}
      {shown?.length ? (
        <ul className="od-household__results">
          {shown.map((game) => (
            <li key={game.uuid}>
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => {
                  onPick(game.uuid)
                  setFound(null)
                  setQuery('')
                }}
              >
                {game.name}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
