import { useState, type ReactNode } from 'react'
import { oneiIdleEnabled, oneiIdlePreview, setOneiIdleEnabled } from './oneiIdle.js'

/** The idle screen's switch, kept per device, and a way to watch it now. */
export function OneiIdleFields(): ReactNode {
  const [enabled, setEnabled] = useState(oneiIdleEnabled)
  return (
    <>
      <label className="od-preferences__check">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => {
            setEnabled(event.target.checked)
            setOneiIdleEnabled(event.target.checked)
          }}
        />
        Show Onei&rsquo;s night city when this device sits idle
      </label>
      {oneiIdlePreview() && (
        <button
          type="button"
          className="od-preferences__secondary"
          onClick={() => oneiIdlePreview()?.()}
        >
          Play it now
        </button>
      )}
    </>
  )
}
