import { Link } from 'react-router-dom'
import { VoiceLobby } from '../../components/VoiceLobby'
import { devicePlayHref } from '../../utils/deviceCores'
import { badgeBits, gameDetailsUrl } from './BpShelf'
import type { BpGame, BpSystem } from './bpTypes'

function yearOf(game: BpGame) {
  const raw = game.first_release_date || game.release_date
  if (!raw) return ''
  const year = new Date(String(raw)).getFullYear()
  return Number.isFinite(year) ? String(year) : ''
}

function genresOf(game: BpGame) {
  const list = Array.isArray(game.genres) ? game.genres : []
  return list
    .map((genre: unknown) =>
      typeof genre === 'string' ? genre : (genre as LooseProps)?.name || '',
    )
    .filter(Boolean)
    .slice(0, 2)
    .join(' · ')
}

interface HeroProps {
  game: BpGame | null
  system: BpSystem | null
  title: string
  /** Cover drawn beside the text, in looks that leave room for it. */
  art?: string
  thinSeat: boolean
  isChild: boolean
  onDownload: (uuid: string) => void
  onInstall: (uuid: string) => void
}

/** The top half of the screen: whatever has focus, large, with its actions. */
export function BpHero({
  game,
  system,
  title,
  art,
  thinSeat,
  isChild,
  onDownload,
  onInstall,
}: HeroProps) {
  if (system) {
    return (
      <section className="od-bp__hero" aria-live="polite">
        <div className="od-bp__hero-body">
          <h2 className="od-bp__hero-title">{system.name}</h2>
          <p className="od-bp__hero-meta">
            {system.count} {system.count === 1 ? 'game' : 'games'}
            {system.completion !== null ? ` · ${system.completion}% of the reference set` : ''}
          </p>
          <p className="od-bp__hero-summary">Press A to browse this system from A to Z.</p>
        </div>
      </section>
    )
  }

  const pills = game
    ? [game.library_platform_label, ...badgeBits(game)].filter(Boolean).map(String)
    : []
  const facts = game ? [genresOf(game), yearOf(game), game.size ? String(game.size) : ''] : []
  const playHref = game && !thinSeat ? devicePlayHref(game) : null
  const restrictionId = game ? `big-picture-child-restriction-${game.uuid}` : undefined

  return (
    <section className="od-bp__hero" aria-live="polite">
      {art ? <img className="od-bp__hero-art" src={art} alt="" /> : null}
      <div className="od-bp__hero-body">
        <h2 className="od-bp__hero-title">{title}</h2>
        {game ? (
          <p className="od-bp__hero-meta">
            {pills.map((pill) => (
              <span key={pill} className="od-bp__pill">
                {pill}
              </span>
            ))}
            <span>{facts.filter(Boolean).join(' · ')}</span>
          </p>
        ) : null}
        {game?.summary ? (
          <p className="od-bp__hero-summary">{String(game.summary).slice(0, 260)}</p>
        ) : null}
        {game ? (
          <div className="od-bp__hero-actions">
            {isChild ? (
              <span className="visually-hidden" id={restrictionId} role="status">
                Downloads and companion install actions are unavailable for child accounts.
              </span>
            ) : null}
            {playHref ? (
              <a className="od-bp__btn od-bp__btn--primary" href={playHref} tabIndex={-1}>
                ▶ Play here
              </a>
            ) : null}
            <Link
              className={`od-bp__btn${playHref ? '' : ' od-bp__btn--primary'}`}
              to={gameDetailsUrl(game.uuid)}
              tabIndex={-1}
            >
              Open
            </Link>
            {!thinSeat ? (
              <button
                type="button"
                className="od-bp__btn"
                tabIndex={-1}
                disabled={isChild}
                title={isChild ? 'Downloads are unavailable for child accounts' : undefined}
                aria-describedby={isChild ? restrictionId : undefined}
                onClick={() => onDownload(game.uuid)}
              >
                Download
              </button>
            ) : null}
            {!thinSeat && game.client_connected && game.lifecycle_state === 'downloaded' ? (
              <button
                type="button"
                className="od-bp__btn"
                tabIndex={-1}
                disabled={isChild}
                title={isChild ? 'Companion actions are unavailable for child accounts' : undefined}
                aria-describedby={isChild ? restrictionId : undefined}
                onClick={() => onInstall(game.uuid)}
              >
                Install
              </button>
            ) : null}
          </div>
        ) : null}
        {game?.uuid ? <VoiceLobby gameUuid={game.uuid} compact /> : null}
      </div>
    </section>
  )
}
