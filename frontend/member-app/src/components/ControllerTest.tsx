import { useEffect, useState } from 'react'
import { Button } from '@oneirodex/ui'
import './ControllerTest.css'

/** Names for the W3C "standard" layout; other layouts show plain numbers. */
const STANDARD_BUTTONS = [
  'A / Cross',
  'B / Circle',
  'X / Square',
  'Y / Triangle',
  'L1',
  'R1',
  'L2',
  'R2',
  'Select',
  'Start',
  'Left stick',
  'Right stick',
  'Up',
  'Down',
  'Left',
  'Right',
  'Home',
]

interface PadState {
  index: number
  id: string
  standard: boolean
  buttons: number[]
  axes: number[]
}

function readPads(): PadState[] {
  try {
    return Array.from(navigator.getGamepads?.() || [])
      .filter((pad): pad is Gamepad => Boolean(pad))
      .map((pad) => ({
        index: pad.index,
        id: pad.id,
        standard: pad.mapping === 'standard',
        buttons: pad.buttons.map((button) => (button.pressed ? Math.max(button.value, 0.01) : 0)),
        axes: pad.axes.map((value) => Math.round(value * 100) / 100),
      }))
  } catch {
    return []
  }
}

/** Shows each controller's buttons and sticks live, while the test is on. */
export function ControllerTest() {
  const [running, setRunning] = useState(false)
  const [pads, setPads] = useState<PadState[]>([])

  useEffect(() => {
    if (!running) return
    let frame = 0
    let last = ''
    const tick = () => {
      const next = readPads()
      const key = JSON.stringify(next)
      // Repaint only when something moved.
      if (key !== last) {
        last = key
        setPads(next)
      }
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [running])

  return (
    <div className="od-controller-test">
      <Button type="button" aria-pressed={running} onClick={() => setRunning((on) => !on)}>
        {running ? 'Stop controller test' : 'Test controller'}
      </Button>
      {running && !pads.length ? (
        <p role="status">Press any button on the controller to begin.</p>
      ) : null}
      {running
        ? pads.map((pad) => (
            <section key={pad.index} className="od-controller-test__pad" aria-label={pad.id}>
              <strong>{pad.id}</strong>
              <ul className="od-controller-test__buttons">
                {pad.buttons.map((value, index) => (
                  <li key={index} data-pressed={value > 0 ? 'true' : undefined}>
                    {(pad.standard && STANDARD_BUTTONS[index]) || `Button ${index + 1}`}
                    {value > 0 && value < 1 ? ` ${Math.round(value * 100)}%` : ''}
                  </li>
                ))}
              </ul>
              <div className="od-controller-test__sticks">
                {Array.from({ length: Math.floor(pad.axes.length / 2) }, (_, stick) => {
                  const x = pad.axes[stick * 2]
                  const y = pad.axes[stick * 2 + 1]
                  return (
                    <figure key={stick}>
                      <span className="od-controller-test__well" aria-hidden="true">
                        <span
                          style={{ left: `${50 + x * 40}%`, top: `${50 + y * 40}%` }}
                          className="od-controller-test__dot"
                        />
                      </span>
                      <figcaption>
                        Stick {stick + 1}: {x.toFixed(2)}, {y.toFixed(2)}
                      </figcaption>
                    </figure>
                  )
                })}
              </div>
              {pad.standard ? null : (
                <p>This controller uses its own layout, so its buttons are numbered.</p>
              )}
            </section>
          ))
        : null}
    </div>
  )
}
