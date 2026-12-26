import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react'
import { Link } from 'react-router-dom'
import { Modal } from '@oneirodex/ui'
import { useBpGamepad } from '../pages/bigPicture/useBpGamepad'
import type { BpAction } from '../pages/bigPicture/bpTypes'
import { coverUrl } from '../utils/coverUrl'
import type { CaseGame } from './GameCase'
import { TileHoverTrailer } from './TileHoverTrailer'
import './GameCarousel.css'

type CarouselGame = CaseGame & { trailer_embed_url?: string | null }

/** Covers drawn on each side of the middle one. */
const REACH = 5
/** Resting this long on a game starts its video. */
const SETTLE_MS = 1100
const WHEEL_MS = 160
const SWIPE_PX = 40

/**
 * The library as a full-screen carousel: covers on an arc over the current
 * game's blurred art, with its video once you stop. Runs on into the next page.
 */
export function GameCarousel({
  games,
  onLeave,
  onNextPage,
  onPreviousPage,
}: {
  games: CarouselGame[]
  onLeave: () => void
  onNextPage?: () => void
  onPreviousPage?: () => void
}) {
  const [index, setIndex] = useState(0)
  const [settled, setSettled] = useState(false)
  const link = useRef<HTMLAnchorElement>(null)
  const enterAtEnd = useRef(false)
  const lastWheel = useRef(0)
  const touchX = useRef<number | null>(null)
  const firstUuid = games[0]?.uuid
  const at = Math.min(index, games.length - 1)
  const current = games[at]

  // Another page arrived: start at the end it was entered from.
  useEffect(() => {
    setIndex(enterAtEnd.current ? Number.MAX_SAFE_INTEGER : 0)
    enterAtEnd.current = false
  }, [firstUuid])

  useEffect(() => {
    setSettled(false)
    const timer = window.setTimeout(() => setSettled(true), SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [current?.uuid])

  const move = useCallback(
    (step: number) => {
      const next = at + step
      if (next >= games.length) {
        if (at < games.length - 1) setIndex(games.length - 1)
        else onNextPage?.()
      } else if (next < 0) {
        if (at > 0) setIndex(0)
        else if (onPreviousPage) {
          enterAtEnd.current = true
          onPreviousPage()
        }
      } else setIndex(next)
    },
    [at, games.length, onNextPage, onPreviousPage],
  )

  useBpGamepad((action: BpAction) => {
    if (action === 'left') move(-1)
    else if (action === 'right') move(1)
    else if (action === 'prevTab') move(-REACH)
    else if (action === 'nextTab') move(REACH)
    else if (action === 'confirm') link.current?.click()
    else if (action === 'back') onLeave()
  })

  function onKeyDown(event: KeyboardEvent) {
    const step = {
      ArrowLeft: -1,
      ArrowRight: 1,
      PageUp: -REACH,
      PageDown: REACH,
      Home: -at,
      End: games.length - 1 - at,
    }[event.key]
    if (step === undefined) return
    event.preventDefault()
    if (step) move(step)
  }

  if (!current) return null
  const facts = [current.library_platform_label, current.first_release_date?.slice(0, 4)]

  return (
    <Modal
      open
      onClose={onLeave}
      label="Carousel"
      className="od-carousel"
      panelClassName="od-carousel__panel"
      initialFocusRef={link}
    >
      <div
        className="od-carousel__screen"
        role="presentation"
        onKeyDown={onKeyDown}
        onWheel={(event) => {
          const delta =
            Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
          if (!delta || event.timeStamp - lastWheel.current < WHEEL_MS) return
          lastWheel.current = event.timeStamp
          move(Math.sign(delta))
        }}
        onTouchStart={(event) => {
          touchX.current = event.touches[0].clientX
        }}
        onTouchEnd={(event) => {
          const dx = event.changedTouches[0].clientX - (touchX.current ?? 0)
          if (touchX.current !== null && Math.abs(dx) > SWIPE_PX) move(dx > 0 ? -1 : 1)
          touchX.current = null
        }}
      >
        <div className="od-carousel__art" aria-hidden="true">
          <img key={current.uuid} src={coverUrl(current.cover_url)} alt="" />
          <TileHoverTrailer
            key={`v:${current.uuid}`}
            src={current.trailer_embed_url}
            active={settled}
          />
        </div>
        <button type="button" className="od-cbtn od-carousel__leave" onClick={onLeave}>
          Leave carousel
        </button>
        <div className="od-carousel__arc">
          {games.map((game, i) => {
            const offset = i - at
            if (Math.abs(offset) > REACH) return null
            return (
              <button
                key={game.uuid}
                type="button"
                className="od-carousel__cover"
                tabIndex={-1}
                aria-label={game.name}
                aria-current={offset === 0 || undefined}
                style={{ '--offset': offset, '--away': Math.abs(offset) } as CSSProperties}
                onClick={() => (offset ? setIndex(i) : link.current?.click())}
              >
                <img src={coverUrl(game.cover_url)} alt="" draggable={false} />
              </button>
            )
          })}
        </div>
        <div className="od-carousel__caption" aria-live="polite">
          <h2>{current.name}</h2>
          <p>{facts.filter(Boolean).join(' · ')}</p>
          <div className="od-cbtn-group">
            <button
              type="button"
              className="od-cbtn"
              aria-label="Previous game"
              disabled={at === 0 && !onPreviousPage}
              onClick={() => move(-1)}
            >
              ‹
            </button>
            <Link ref={link} className="od-cbtn" to={`/game_details/${current.uuid}`}>
              Open game page
            </Link>
            <button
              type="button"
              className="od-cbtn"
              aria-label="Next game"
              disabled={at === games.length - 1 && !onNextPage}
              onClick={() => move(1)}
            >
              ›
            </button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
