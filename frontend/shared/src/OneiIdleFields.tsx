import { useState, type ReactNode } from 'react'
import { idleShow, oneiIdlePreview, setIdleShow, type IdleShow } from './oneiIdle.js'

/** What this device shows when it sits idle, and a way to watch it now. */
export function OneiIdleFields(): ReactNode {
  const [show, setShow] = useState(idleShow)
  return (
    <>
      <label className="od-preferences__field">
        <span>When this device sits idle</span>
        <select
          className="od-preferences__select"
          value={show}
          onChange={(event) => {
            const next = event.target.value as IdleShow
            setShow(next)
            setIdleShow(next)
          }}
        >
          <option value="on">Show Onei&rsquo;s night city</option>
          <option value="art">Show pictures of my games, also in Big Picture</option>
          <option value="off">Leave the page as it is</option>
        </select>
      </label>
      {show !== 'off' && oneiIdlePreview() && (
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
