import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { Button } from '@oneirodex/ui'
import { captureUrl, changeCapture, type Capture } from '../api/captures'
import { searchGames } from '../api/collections'
import { showToast } from '../utils/toast'
import './ScreenshotLightbox.css'
import './Captures.css'

const HOW: Record<string, string> = {
  steam: 'Found by its Steam folder',
  name: 'Found by its name',
  session: 'Found by what was being played',
  hand: 'Chosen by hand',
}

/** One capture, large, with its game and who may see it. */
export function CaptureViewer({
  capture,
  position,
  onStep,
  onChanged,
  onClose,
}: {
  capture: Capture
  position: string
  onStep: (step: number) => void
  onChanged: (capture: Capture) => void
  onClose: () => void
}) {
  const titleId = useId()
  const panel = useRef<HTMLDivElement | null>(null)
  const [picking, setPicking] = useState(false)
  const handlers = useRef({ onStep, onClose })
  handlers.current = { onStep, onClose }

  useEffect(() => setPicking(false), [capture.id])

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panel.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      const typing = (event.target as HTMLElement | null)?.closest?.('input, video')
      if (event.key === 'Escape') handlers.current.onClose()
      else if (typing) return
      else if (event.key === 'ArrowRight') handlers.current.onStep(1)
      else if (event.key === 'ArrowLeft') handlers.current.onStep(-1)
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      before?.focus?.()
    }
  }, [])

  async function save(change: Parameters<typeof changeCapture>[1]) {
    try {
      onChanged(await changeCapture(capture.id, change))
      setPicking(false)
    } catch (err) {
      showToast((err as Error)?.message || 'That didn’t work. Try again.', 'error')
    }
  }

  const url = captureUrl(capture)
  return createPortal(
    <div className="od-lightbox" onClick={onClose}>
      <div
        ref={panel}
        className="od-lightbox__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="od-lightbox__toolbar">
          <h2 id={titleId} className="od-lightbox__title">
            {capture.name} · {position}
          </h2>
          <div className="od-lightbox__toolbar-actions">
            <a className="od-captures__save" href={url} download={capture.name}>
              Save a copy
            </a>
            <button
              type="button"
              className="od-lightbox__close"
              onClick={onClose}
              aria-label="Close"
            >
              ×
            </button>
          </div>
        </div>
        <div className="od-lightbox__stage">
          <button
            type="button"
            className="od-lightbox__nav"
            onClick={() => onStep(-1)}
            aria-label="Previous"
          >
            ‹
          </button>
          {capture.kind === 'image' ? (
            <img key={capture.id} src={url} alt="" className="od-captures__large" />
          ) : (
            <video key={capture.id} src={url} className="od-captures__large" controls autoPlay />
          )}
          <button
            type="button"
            className="od-lightbox__nav"
            onClick={() => onStep(1)}
            aria-label="Next"
          >
            ›
          </button>
        </div>
        <div className="od-captures__about">
          <p>
            {capture.game ? (
              <Link to={`/game_details/${encodeURIComponent(capture.game.uuid)}`}>
                {capture.game.name}
              </Link>
            ) : (
              'No game yet'
            )}
            {' · '}
            {new Date(capture.taken_at).toLocaleString()}
            {capture.in_session ? ' · taken during a play session' : ''}
            {!capture.mine && capture.owner?.name ? ` · from ${capture.owner.name}` : ''}
            {!capture.owner ? ' · in no member’s folder' : ''}
          </p>
          {capture.matched_by && capture.game ? <small>{HOW[capture.matched_by]}</small> : null}
          {capture.can_change ? (
            <div className="od-btn-bar">
              <Button
                size="sm"
                aria-pressed={capture.shared}
                onClick={() => void save({ shared: !capture.shared })}
              >
                {capture.shared ? 'Shared with everyone' : 'Share with everyone'}
              </Button>
              <Button size="sm" aria-expanded={picking} onClick={() => setPicking(!picking)}>
                {capture.game ? 'Change the game' : 'Choose the game'}
              </Button>
              {capture.game ? (
                <Button size="sm" variant="ghost" onClick={() => void save({ game_uuid: null })}>
                  Not this game
                </Button>
              ) : null}
            </div>
          ) : null}
          {picking ? <GameFinder onPick={(uuid) => void save({ game_uuid: uuid })} /> : null}
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** Type a name, press a game. */
function GameFinder({ onPick }: { onPick: (uuid: string) => void }) {
  const [text, setText] = useState('')
  const [found, setFound] = useState<Array<{ uuid: string; name: string }> | null>(null)

  useEffect(() => {
    if (!text.trim()) {
      setFound(null)
      return undefined
    }
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      searchGames(text, { signal: controller.signal, limit: 8 }).then(setFound, () => {})
    }, 250)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [text])

  return (
    <div className="od-captures__finder">
      <label>
        Game name
        <input
          type="search"
          value={text}
          autoFocus
          autoComplete="off"
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      {found && !found.length ? <p>No game by that name.</p> : null}
      {found?.length ? (
        <ul>
          {found.map((game) => (
            <li key={game.uuid}>
              <button type="button" className="od-captures__pick" onClick={() => onPick(game.uuid)}>
                {game.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
