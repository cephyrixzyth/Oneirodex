import { CollapsibleAdminCard } from '../../components/CollapsibleAdminCard'
import type { GameHit } from './imagesModel'
import { ArtworkPicker } from '../../components/ArtworkPicker'
import { Button } from '@oneirodex/ui'

import { AdminLink } from '../../components/AdminLink'

/** Pick one title by search and manage its images. */
export function ImagesSingleTitlePanel({
  gameHits,
  gameName,
  gameQuery,
  gameUuid,
  loadMissing,
  loadQueue,
  searchGames,
  setGameHits,
  setGameQuery,
  syncGameParam,
}: {
  gameHits: GameHit[]
  gameName: string
  gameQuery: string
  gameUuid: string
  loadMissing: () => Promise<void>
  loadQueue: () => Promise<void>
  searchGames: () => Promise<void>
  setGameHits: (hits: GameHit[]) => void
  setGameQuery: (value: string) => void
  syncGameParam: (uuid: string, name: string) => void
}) {
  return (
    <CollapsibleAdminCard title="Single title">
      <div className="od-images-game-search od-field-row">
        <label className="od-images-game-search__field">
          Find game in library
          <input
            type="search"
            value={gameQuery}
            onChange={(e) => setGameQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                searchGames()
              }
            }}
            placeholder="Type a title…"
          />
        </label>
        <Button onClick={searchGames}>Find</Button>
        {gameUuid ? <Button onClick={() => syncGameParam('', '')}>Clear target</Button> : null}
        {gameUuid ? (
          <AdminLink className="od-btn" to={`/edit_game_images/${encodeURIComponent(gameUuid)}`}>
            Edit all artwork
          </AdminLink>
        ) : null}
      </div>
      {gameHits.length ? (
        <ul className="od-images-game-hits">
          {gameHits.map((g) => (
            <li key={g.uuid}>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  syncGameParam(g.uuid, g.name || '')
                  setGameHits([])
                  setGameQuery(g.name || '')
                }}
              >
                {g.name}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      <ArtworkPicker
        gameUuid={gameUuid}
        gameName={gameName}
        autoSearch
        onApplied={() => {
          loadQueue()
          loadMissing()
        }}
      />
    </CollapsibleAdminCard>
  )
}
