import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Button } from '@oneirodex/ui'
import { caseFormat } from '../utils/caseFormat'
import { coverUrl } from '../utils/coverUrl'
import './GameCase.css'

export interface CaseGame {
  uuid: string
  name: string
  cover_url?: string | null
  summary?: string | null
  developer?: string | null
  publisher?: string | null
  first_release_date?: string | null
  library_platform?: string | null
  library_platform_label?: string | null
  screenshots?: string[] | null
  case_art?: { box?: string; disc?: string; cart?: string; logo?: string } | null
  extras?: Array<Record<string, unknown>> | null
}

const FRONT = { x: -4, y: 24 }
const SIDES = [
  { id: 'front', label: 'Front', x: 0, y: 0 },
  { id: 'spine', label: 'Spine', x: 0, y: 78 },
  { id: 'back', label: 'Back', x: 0, y: 180 },
]
const KEY_STEP = 15
/** Less movement than this is a click on the case, not a drag. */
const DRAG_PX = 5

const clampTilt = (x: number) => Math.max(-50, Math.min(50, x))

/** The scanned manual among a game's extras, when it can be downloaded. */
function manualOf(game: CaseGame) {
  const row = game.extras?.find(
    (extra) => (extra.extra_kind || extra.type || extra.kind) === 'manual' && extra.download_url,
  )
  return row ? String(row.download_url) : null
}

/**
 * A game's box, drawn in CSS 3D: drag or use the arrow keys to turn it, click
 * it to open it on the manual and the disc or cartridge.
 */
export function GameCase({ game, defaultOpen = false }: { game: CaseGame; defaultOpen?: boolean }) {
  const [turn, setTurn] = useState(FRONT)
  const [open, setOpen] = useState(defaultOpen)
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{ x: number; y: number; from: typeof FRONT; moved: boolean } | null>(null)
  const format = caseFormat(game.library_platform)
  const art = game.case_art ?? {}
  const front = art.box || coverUrl(game.cover_url)
  const year = game.first_release_date?.slice(0, 4)
  const manual = manualOf(game)
  const label = format === 'cart' ? art.cart : art.disc

  function toggle() {
    setTurn(open ? FRONT : { x: 0, y: 0 })
    setOpen(!open)
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || (event.target as Element).closest('a')) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    drag.current = { x: event.clientX, y: event.clientY, from: turn, moved: false }
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current
    if (!start) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (!start.moved && Math.hypot(dx, dy) < DRAG_PX) return
    start.moved = true
    setDragging(true)
    setTurn({ x: clampTilt(start.from.x - dy * 0.4), y: start.from.y + dx * 0.6 })
  }

  function onPointerUp() {
    const wasClick = drag.current && !drag.current.moved
    drag.current = null
    setDragging(false)
    if (wasClick) toggle()
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return
    const step = {
      ArrowLeft: [0, -KEY_STEP],
      ArrowRight: [0, KEY_STEP],
      ArrowUp: [KEY_STEP, 0],
      ArrowDown: [-KEY_STEP, 0],
    }[event.key]
    if (step) setTurn({ x: clampTilt(turn.x + step[0]), y: turn.y + step[1] })
    else if (event.key === 'Enter' || event.key === ' ') toggle()
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <div className="od-case" data-format={format} data-open={open || undefined}>
      <div
        className={`od-case__stage${dragging ? ' is-dragging' : ''}`}
        role="button"
        aria-pressed={open}
        aria-label={`${game.name} box. Drag or use the arrow keys to turn it, press Enter to ${open ? 'close' : 'open'} it.`}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          drag.current = null
          setDragging(false)
        }}
        onKeyDown={onKeyDown}
      >
        <div
          className="od-case__body"
          style={{ transform: `rotateX(${turn.x}deg) rotateY(${turn.y}deg)` }}
          aria-hidden="true"
        >
          <div className="od-case__face od-case__back">
            <p className="od-case__back-name">{game.name}</p>
            <div className="od-case__shots">
              {(game.screenshots ?? []).slice(0, 2).map((src) => (
                <img key={src} src={src} alt="" draggable={false} />
              ))}
            </div>
            <p className="od-case__blurb">{game.summary}</p>
            <p className="od-case__small">
              {[game.publisher || game.developer, year].filter(Boolean).join(' · ')}
            </p>
          </div>
          <div className="od-case__face od-case__edge od-case__edge--right" />
          <div className="od-case__face od-case__edge od-case__edge--top" />
          <div className="od-case__face od-case__edge od-case__edge--bottom" />
          <div className="od-case__face od-case__tray">
            <div className="od-case__medium">
              {label ? <img src={label} alt="" draggable={false} /> : <span>{game.name}</span>}
            </div>
          </div>
          <div
            className="od-case__face od-case__edge od-case__edge--spine"
            style={{ backgroundImage: `url("${front}")` }}
          >
            <span>{game.name}</span>
          </div>
          <div className="od-case__door">
            <img className="od-case__face od-case__front" src={front} alt="" draggable={false} />
            <div className="od-case__face od-case__lid">
              <div className="od-case__manual">
                <p className="od-case__manual-kicker">Instruction manual</p>
                {art.logo ? (
                  <img src={art.logo} alt="" draggable={false} />
                ) : (
                  <p className="od-case__manual-name">{game.name}</p>
                )}
                <p className="od-case__small">{game.library_platform_label}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="od-case__controls od-cbtn-group">
        {SIDES.map((side) => (
          <Button
            key={side.id}
            type="button"
            onClick={() => {
              setOpen(false)
              setTurn({ x: side.x, y: side.y })
            }}
          >
            {side.label}
          </Button>
        ))}
        <Button type="button" onClick={toggle}>
          {open ? 'Close case' : 'Open case'}
        </Button>
        {open && manual ? (
          <a className="od-cbtn" href={manual}>
            Get the manual
          </a>
        ) : null}
      </div>
    </div>
  )
}
