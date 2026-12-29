import { useState } from 'react'
import { Button } from '@oneirodex/ui'
import { searchGames } from '../../api/collections'
import { EmptyNote } from '../../components/EmptyNote'
import { PageStatus } from '../../components/PageStatus'

export interface ChosenGame {
  uuid: string
  name: string
}

/** Find one game and keep it. Lives inside a bigger form, so Enter searches and nothing else. */
export function ChooseGame({
  value,
  onChange,
  label,
}: {
  value: ChosenGame | null
  onChange: (game: ChosenGame | null) => void
  label: string
}) {
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<ChosenGame[] | null>(null)
  const [error, setError] = useState<unknown>(null)

  async function search() {
    if (!query.trim()) return
    setError(null)
    try {
      setFound(await searchGames(query, { limit: 8 }))
    } catch (err) {
      setError(err)
    }
  }

  if (value)
    return (
      <div className="od-thing-form__wide od-thing-actions">
        <span>
          {label}: <strong>{value.name}</strong>
        </span>
        <Button type="button" size="sm" onClick={() => onChange(null)}>
          Change
        </Button>
      </div>
    )
  return (
    <div className="od-thing-form__wide">
      <div className="od-thing-actions">
        <input
          type="search"
          aria-label={label}
          placeholder={label}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            void search()
          }}
        />
        <Button type="button" disabled={!query.trim()} onClick={() => void search()}>
          Search
        </Button>
      </div>
      <PageStatus inline error={error} />
      {found && !found.length ? <EmptyNote>No game by that name here.</EmptyNote> : null}
      {found?.length ? (
        <ul className="od-household__results">
          {found.map((game) => (
            <li key={game.uuid}>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  onChange({ uuid: game.uuid, name: game.name })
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
