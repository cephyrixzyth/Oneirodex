import { useState, type DragEvent } from 'react'
import { Link } from 'react-router-dom'
import { useResource, useShellConfig } from '@oneirodex/ui'
import { fetchTierList, saveRating, type RatedGame, type Tier } from '../api/ratings'
import { ContextBar } from '../chrome/ContextBar'
import { PageStatus } from '../components/PageStatus'
import { RatingStars, ratingLabel } from '../components/RatingStars'
import './TierListPage.css'

const TIER_ORDER: Tier[] = ['S', 'A', 'B', 'C', 'D']
const DRAG_TYPE = 'application/x-oneirodex-game'

function Cover({ game }: { game: RatedGame }) {
  return game.cover_url ? (
    <img src={game.cover_url} alt="" loading="lazy" className="od-tiers__cover" />
  ) : (
    <span className="od-tiers__cover od-tiers__cover--blank" aria-hidden="true" />
  )
}

function TierTile({ game, onMove }: { game: RatedGame; onMove: (tier: Tier) => void }) {
  return (
    <div
      className="od-tiers__tile"
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, game.uuid)
        event.dataTransfer.effectAllowed = 'move'
      }}
    >
      <Link
        to={`/game_details/${encodeURIComponent(game.uuid)}`}
        title={`${game.name}: ${ratingLabel(game.rating)}`}
        draggable={false}
      >
        <Cover game={game} />
        <span className="od-tiers__name">{game.name}</span>
      </Link>
      <label className="od-tiers__move">
        <span className="od-tiers__sr">Move {game.name} to tier</span>
        <select value={game.tier || ''} onChange={(event) => onMove(event.target.value as Tier)}>
          {TIER_ORDER.map((tier) => (
            <option key={tier} value={tier}>
              {tier}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

/**
 * Tier list: built from the member's own star ratings (S = 5 stars, A = 4 to
 * 4.5, B = 3 to 3.5, C = 2 to 2.5, D = up to 1.5). Dragging a game to another
 * row, or picking a tier from its menu, changes its rating to match.
 */
export function TierListPage() {
  const shellConfig = useShellConfig()
  const useNewChrome = Boolean(shellConfig.enableNewChrome)
  const { data, loading, error, reload } = useResource(['tier-list', 'me'], ({ signal }) =>
    fetchTierList({ signal }),
  )
  const [dropTarget, setDropTarget] = useState<Tier | null>(null)
  const [saveError, setSaveError] = useState('')

  async function move(gameUuid: string, tier: Tier) {
    setSaveError('')
    try {
      await saveRating(gameUuid, { tier })
      reload()
    } catch {
      setSaveError('Could not move that game.')
    }
  }

  function onDrop(event: DragEvent<HTMLElement>, tier: Tier) {
    event.preventDefault()
    setDropTarget(null)
    const uuid = event.dataTransfer.getData(DRAG_TYPE)
    if (uuid) void move(uuid, tier)
  }

  const summary = data ? `${data.rated_count} rated` : null
  const toRate = data?.to_rate || []

  return (
    <>
      {useNewChrome ? <ContextBar summary={summary} /> : null}
      <div className="od-more-page od-tiers">
        {useNewChrome ? null : (
          <div className="od-page-header">
            <div>
              <h1>Tier list</h1>
              <p className="od-more-page__lede">
                Your games ranked by your own star ratings. Rate a game anywhere and it lands in its
                tier; drag it to another row to change the rating.
              </p>
            </div>
          </div>
        )}

        <PageStatus
          loading={loading}
          error={error}
          errorMessage="Unable to load your tier list."
          loadingMessage="Loading your tier list…"
          onRetry={reload}
        />
        {saveError ? (
          <p className="od-tiers__error" role="alert">
            {saveError}
          </p>
        ) : null}

        {!error && data ? (
          <>
            <div className="od-tiers__rows">
              {data.tiers.map((row) => (
                <section
                  key={row.tier}
                  className={`od-tiers__row od-tiers__row--${row.tier.toLowerCase()}${
                    dropTarget === row.tier ? ' is-drop' : ''
                  }`}
                  aria-label={`Tier ${row.tier}`}
                  onDragOver={(event) => {
                    if (!event.dataTransfer.types.includes(DRAG_TYPE)) return
                    event.preventDefault()
                    setDropTarget(row.tier)
                  }}
                  onDragLeave={() => setDropTarget(null)}
                  onDrop={(event) => onDrop(event, row.tier)}
                >
                  <div className="od-tiers__label">
                    <strong>{row.tier}</strong>
                    <span>
                      {row.min === row.max ? `${row.max / 2}★` : `${row.min / 2}–${row.max / 2}★`}
                    </span>
                  </div>
                  <div className="od-tiers__games">
                    {row.games.length ? (
                      row.games.map((game) => (
                        <TierTile
                          key={game.uuid}
                          game={game}
                          onMove={(tier) => void move(game.uuid, tier)}
                        />
                      ))
                    ) : (
                      <span className="od-tiers__empty">Nothing here yet.</span>
                    )}
                  </div>
                </section>
              ))}
            </div>

            <section className="od-tiers__to-rate" aria-labelledby="od-tiers-to-rate">
              <h2 id="od-tiers-to-rate">Finished, waiting for a rating</h2>
              {toRate.length ? (
                <>
                  <p className="od-tiers__hint">
                    Games you beat or completed. One tap on the stars puts each one on the list.
                  </p>
                  <div className="od-tiers__rate-grid">
                    {toRate.map((game) => (
                      <div key={game.uuid} className="od-tiers__rate-card">
                        <Link to={`/game_details/${encodeURIComponent(game.uuid)}`}>
                          <Cover game={game} />
                          <span className="od-tiers__name">{game.name}</span>
                        </Link>
                        <RatingStars gameUuid={game.uuid} value={null} onChange={() => reload()} />
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <p className="od-tiers__hint">
                  Nothing waiting. Games you mark Beaten or Completed, or that Oneirodex marks
                  Completed from achievements, show up here to rate.
                </p>
              )}
            </section>
          </>
        ) : null}
      </div>
    </>
  )
}
