import { familyForPlatform } from '../../chrome/platformSkins'
import { roomStyle } from '../../chrome/playRooms'
import { SystemGlyph } from '../../components/systemMotifArt'
import { coverUrl } from '../../utils/coverUrl'
import type { BpRow } from './bpTypes'

export function gameDetailsUrl(uuid: string) {
  return `/game_details/${encodeURIComponent(uuid)}`
}

export function badgeBits(game: LooseProps) {
  const bits: string[] = []
  if (game.owned || game.store_owned) bits.push('OWNED')
  if (
    game.lifecycle_state === 'update_available' ||
    game.freshness_status === 'behind' ||
    game.freshness_status === 'heuristic_behind'
  ) {
    bits.push('UPDATE')
  }
  if (game.needs_translation) bits.push('LANG')
  if (game.has_translation_patch) bits.push('PATCH')
  if (game.client_connected) bits.push('CLIENT')
  return bits
}

function relativeDay(iso: string | null | undefined) {
  if (!iso) return ''
  const then = new Date(iso).getTime()
  if (!Number.isFinite(then)) return ''
  const days = Math.floor((Date.now() - then) / 86_400_000)
  if (days <= 0) return 'Played today'
  if (days === 1) return 'Played yesterday'
  if (days < 30) return `Played ${days} days ago`
  return 'Played a while ago'
}

interface ShelfProps {
  row: BpRow
  rowIndex: number
  /** Focused column in this row, or -1 when focus is elsewhere. */
  focusCol: number
  register: (key: string, element: HTMLElement | null) => void
  onFocusTile: (row: number, col: number) => void
  loadingMore?: boolean
}

/** One horizontal shelf. Tiles are real links so mouse, touch and Tab still work. */
export function BpShelf({
  row,
  rowIndex,
  focusCol,
  register,
  onFocusTile,
  loadingMore,
}: ShelfProps) {
  const headingId = `bp-row-${row.id}`
  if (row.kind === 'system') {
    return (
      <section className="od-bp__shelf od-bp__shelf--systems" aria-labelledby={headingId}>
        <h3 className="od-bp__shelf-title" id={headingId}>
          <span>{row.title}</span>
          {row.subtitle ? <small>{row.subtitle}</small> : null}
        </h3>
        <div className="od-bp__row" role="listbox" aria-labelledby={headingId}>
          {(row.systems || []).map((system, col) => (
            <button
              type="button"
              key={system.key}
              className={`od-bp__system${col === focusCol ? ' is-focused' : ''}`}
              ref={(element) => register(`${row.id}:${col}`, element)}
              role="option"
              aria-selected={col === focusCol}
              tabIndex={col === focusCol ? 0 : -1}
              data-platform={system.key}
              style={roomStyle(system.key)}
              onFocus={() => onFocusTile(rowIndex, col)}
              onClick={() => onFocusTile(rowIndex, col)}
            >
              <span className="od-bp__system-mark" aria-hidden="true">
                <SystemGlyph platformValue={system.key} family={familyForPlatform(system.key)} />
              </span>
              <span className="od-bp__system-name">{system.name}</span>
              <span className="od-bp__system-count">
                {system.count} {system.count === 1 ? 'game' : 'games'}
              </span>
            </button>
          ))}
        </div>
      </section>
    )
  }

  return (
    <section className={`od-bp__shelf od-bp__shelf--${row.kind}`} aria-labelledby={headingId}>
      <h3 className="od-bp__shelf-title" id={headingId}>
        <span>{row.title}</span>
        {row.subtitle ? <small>{row.subtitle}</small> : null}
      </h3>
      <div className="od-bp__row" role="listbox" aria-labelledby={headingId}>
        {row.games.map((game, col) => {
          const session = game.last_session as LooseProps | undefined
          return (
            <a
              key={`${game.uuid}-${col}`}
              ref={(element) => register(`${row.id}:${col}`, element)}
              className={`od-bp__tile${col === focusCol ? ' is-focused' : ''}`}
              role="option"
              aria-label={game.name || 'Untitled'}
              aria-selected={col === focusCol}
              tabIndex={col === focusCol ? 0 : -1}
              href={gameDetailsUrl(game.uuid)}
              data-index={col}
              onFocus={() => onFocusTile(rowIndex, col)}
            >
              {row.kind === 'large' ? (
                <img className="od-bp__tile-bg" src={coverUrl(game.cover_url)} alt="" />
              ) : null}
              <img
                className="od-bp__tile-art"
                src={coverUrl(game.cover_url)}
                alt=""
                loading="lazy"
                decoding="async"
              />
              <span className="od-bp__tile-badges">
                {badgeBits(game).map((bit) => (
                  <span key={bit} className="od-bp__badge">
                    {bit}
                  </span>
                ))}
              </span>
              <span className="od-bp__tile-label">
                {game.name || 'Untitled'}
                {session ? <small>{relativeDay(session.started_at)}</small> : null}
              </span>
            </a>
          )
        })}
        {loadingMore ? <span className="od-bp__tile od-bp__tile--loading">Loading…</span> : null}
      </div>
    </section>
  )
}
