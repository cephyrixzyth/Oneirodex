import { useState } from 'react'
import { captureUrl, type Capture } from '../api/captures'
import { CaptureViewer } from './CaptureViewer'
import './Captures.css'

/** Captures as tiles. Pressing one opens it large, with the rest a step away. */
export function CaptureGrid({
  captures,
  onChanged,
  showGame = true,
}: {
  captures: Capture[]
  onChanged: (capture: Capture) => void
  showGame?: boolean
}) {
  const [open, setOpen] = useState<number | null>(null)
  const at = captures.findIndex((capture) => capture.id === open)
  return (
    <>
      <ul className="od-captures__grid">
        {captures.map((capture) => (
          <li key={capture.id}>
            <button
              type="button"
              className="od-captures__tile"
              aria-label={`Open ${capture.name}`}
              onClick={() => setOpen(capture.id)}
            >
              {capture.kind === 'image' ? (
                <img src={captureUrl(capture, 'thumb')} alt="" loading="lazy" decoding="async" />
              ) : (
                <>
                  {/* The first frame stands in for a picture; nothing more is fetched. */}
                  <video
                    src={`${captureUrl(capture)}#t=0.5`}
                    preload="metadata"
                    muted
                    tabIndex={-1}
                  />
                  <span className="od-captures__clip">Clip</span>
                </>
              )}
              {showGame ? <strong>{capture.game?.name || 'No game yet'}</strong> : null}
              <small>{new Date(capture.taken_at).toLocaleString()}</small>
            </button>
          </li>
        ))}
      </ul>
      {at >= 0 ? (
        <CaptureViewer
          capture={captures[at]}
          position={`${at + 1} / ${captures.length}`}
          onStep={(step) => setOpen(captures[(at + step + captures.length) % captures.length].id)}
          onChanged={onChanged}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </>
  )
}
