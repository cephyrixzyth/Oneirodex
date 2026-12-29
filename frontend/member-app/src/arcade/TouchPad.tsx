import type { PointerEvent } from 'react'
import { PAD } from './pads'

const DIRECTIONS = [
  { label: 'Up', sign: '▲', button: PAD.UP, area: 'up' },
  { label: 'Left', sign: '◀', button: PAD.LEFT, area: 'left' },
  { label: 'Right', sign: '▶', button: PAD.RIGHT, area: 'right' },
  { label: 'Down', sign: '▼', button: PAD.DOWN, area: 'down' },
]
const BUTTONS = [
  { label: 'Button 1', sign: '1', button: PAD.B },
  { label: 'Button 2', sign: '2', button: PAD.A },
  { label: 'Button 3', sign: '3', button: PAD.Y },
  { label: 'Button 4', sign: '4', button: PAD.X },
]

/** Lever and buttons for phones and tablets. */
export function TouchPad({ onPress }: { onPress: (button: number, pressed: boolean) => void }) {
  const hold = (button: number) => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      event.currentTarget.setPointerCapture?.(event.pointerId)
      onPress(button, true)
    },
    onPointerUp: () => onPress(button, false),
    onPointerCancel: () => onPress(button, false),
    onLostPointerCapture: () => onPress(button, false),
  })
  return (
    <div className="od-arcade__touch" role="group" aria-label="Game controls">
      <div className="od-arcade__lever">
        {DIRECTIONS.map(({ label, sign, button, area }) => (
          <button
            key={label}
            type="button"
            className="od-cbtn"
            aria-label={label}
            style={{ gridArea: area }}
            {...hold(button)}
          >
            {sign}
          </button>
        ))}
      </div>
      <div className="od-arcade__buttons">
        {BUTTONS.map(({ label, sign, button }) => (
          <button
            key={label}
            type="button"
            className="od-cbtn"
            aria-label={label}
            {...hold(button)}
          >
            {sign}
          </button>
        ))}
      </div>
    </div>
  )
}
