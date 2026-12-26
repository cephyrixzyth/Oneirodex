import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type Ref,
} from 'react'
import { Link } from 'react-router-dom'
import { fetchGameDetails } from '../api/gameDetails'
import { coverUrl } from '../utils/coverUrl'
import { caseFormat } from '../utils/caseFormat'
import { GameCase, type CaseGame } from './GameCase'
import { chunkGamesIntoRows } from './gameGridLayout'
import './SpineShelves.css'

const SPINE_GAP = 3
/** Shelf boards and side walls, from SpineShelves.css. */
const SHELF_PADDING = 24

/** The case off the shelf. Its scans and manual come with the game's details. */
function PulledCase({ game, onPutBack }: { game: CaseGame; onPutBack: () => void }) {
  const [details, setDetails] = useState<CaseGame | null>(null)
  const root = useRef<HTMLElement>(null)

  useEffect(() => root.current?.scrollIntoView?.({ block: 'nearest' }), [])

  useEffect(() => {
    const controller = new AbortController()
    fetchGameDetails(game.uuid, { signal: controller.signal })
      .then((body: CaseGame) => setDetails(body))
      .catch(() => {
        // The case still turns and opens with what the list knows.
      })
    return () => controller.abort()
  }, [game.uuid])

  const shown = { ...game, ...details }
  return (
    <section ref={root} className="od-spines__pulled" aria-label={`${game.name}, off the shelf`}>
      <GameCase game={shown} />
      <div className="od-spines__about">
        <h2>{game.name}</h2>
        <p className="od-spines__facts">
          {[shown.library_platform_label, shown.developer, shown.first_release_date?.slice(0, 4)]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {shown.summary ? <p className="od-spines__summary">{shown.summary}</p> : null}
        <div className="od-cbtn-group">
          <Link className="od-cbtn" to={`/game_details/${game.uuid}`}>
            Open game page
          </Link>
          <button type="button" className="od-cbtn" onClick={onPutBack}>
            Put back
          </button>
        </div>
      </div>
    </section>
  )
}

/** The library as cases on shelves, spine out. One case can be off the shelf. */
export function SpineShelves({
  games,
  listRef,
  tileMin,
  width,
}: {
  games: CaseGame[]
  listRef: Ref<HTMLDivElement>
  tileMin: number
  width: number
}) {
  const [pulled, setPulled] = useState<string | null>(null)
  const [focusIndex, setFocusIndex] = useState(0)
  const spine = Math.round(Math.max(26, Math.min(48, tileMin * 0.18)))
  const perShelf = Math.max(1, Math.floor((width - SHELF_PADDING) / (spine + SPINE_GAP)))
  const shelves = useMemo(() => chunkGamesIntoRows(games, perShelf), [games, perShelf])
  const tabStop = Math.min(focusIndex, games.length - 1)

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const at = (event.target as HTMLElement).closest<HTMLElement>('[data-spine-index]')
    if (!at) return
    const index = Number(at.dataset.spineIndex)
    const next = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      ArrowUp: index - perShelf,
      ArrowDown: index + perShelf,
      Home: 0,
      End: games.length - 1,
    }[event.key]
    if (event.key === 'Escape' && pulled) setPulled(null)
    if (next === undefined || next < 0 || next >= games.length) return
    event.preventDefault()
    event.currentTarget.querySelector<HTMLElement>(`[data-spine-index="${next}"]`)?.focus()
  }

  return (
    <div
      ref={listRef}
      className="game-library-container od-spines"
      data-library-grid
      data-library-virtual
      data-layout="spines"
      style={
        {
          '--od-spine-w': `${spine}px`,
          '--od-spine-h': `${Math.round(tileMin * 1.35)}px`,
        } as CSSProperties
      }
      onKeyDown={onKeyDown}
    >
      {shelves.map((shelf: CaseGame[], row: number) => {
        const out = shelf.find((game) => game.uuid === pulled)
        return (
          <div className="od-spines__bay" key={shelf[0].uuid}>
            <ul className="od-spines__shelf" aria-label={`Shelf ${row + 1}`}>
              {shelf.map((game, column) => {
                const index = row * perShelf + column
                return (
                  <li key={game.uuid}>
                    <button
                      type="button"
                      className="od-spine"
                      data-spine-index={index}
                      data-format={caseFormat(game.library_platform)}
                      aria-expanded={game.uuid === pulled}
                      title={game.name}
                      tabIndex={index === tabStop ? 0 : -1}
                      style={{ backgroundImage: `url("${coverUrl(game.cover_url)}")` }}
                      onFocus={() => setFocusIndex(index)}
                      onClick={() => setPulled(game.uuid === pulled ? null : game.uuid)}
                    >
                      <span className="od-spine__name">{game.name}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
            {out ? (
              <PulledCase key={out.uuid} game={out} onPutBack={() => setPulled(null)} />
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
