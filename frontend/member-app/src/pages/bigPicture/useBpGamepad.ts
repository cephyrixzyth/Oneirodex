import { useEffect, useRef } from 'react'
import type { BpAction } from './bpTypes'

const DEADZONE = 0.5
const FIRST_REPEAT_MS = 380
const REPEAT_MS = 140

/**
 * Standard-mapping buttons to shell actions. Face buttons follow position, not
 * label, so an Xbox A and a DualSense Cross both confirm (W3C standard layout).
 */
const BUTTONS: Array<[number, BpAction]> = [
  [0, 'confirm'],
  [1, 'back'],
  [2, 'download'],
  [3, 'friends'],
  [4, 'prevTab'],
  [5, 'nextTab'],
  [6, 'prevLetter'],
  [7, 'nextLetter'],
  [8, 'controls'],
  [9, 'guide'],
  [10, 'filter'],
]

const REPEATING = new Set<BpAction>(['up', 'down', 'left', 'right', 'prevLetter', 'nextLetter'])

function directionOf(pad: Gamepad): BpAction | null {
  const x = pad.axes[0] || 0
  const y = pad.axes[1] || 0
  if (pad.buttons[12]?.pressed || y <= -DEADZONE) return 'up'
  if (pad.buttons[13]?.pressed || y >= DEADZONE) return 'down'
  if (pad.buttons[14]?.pressed || x <= -DEADZONE) return 'left'
  if (pad.buttons[15]?.pressed || x >= DEADZONE) return 'right'
  return null
}

/**
 * Polls the first connected pad each frame and reports each press once, with
 * key-style auto-repeat on directions and letter jumps. The handler is read
 * through a ref so the loop starts once and never captures stale state.
 */
export function useBpGamepad(onAction: (action: BpAction) => void) {
  const handler = useRef(onAction)
  handler.current = onAction

  useEffect(() => {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return undefined
    }
    let frame = 0
    let previousPad = -1
    const held = new Map<BpAction, number>()
    const repeats = new Map<BpAction, number>()

    const poll = () => {
      // A pad is shared with whatever game is running in another window: only
      // act on it while this page has the keyboard too.
      const focused = typeof document.hasFocus !== 'function' || document.hasFocus()
      const pad = focused
        ? Array.from(navigator.getGamepads() || []).find(
            (candidate) => candidate && candidate.connected !== false,
          )
        : undefined
      const padIndex = pad?.index ?? -1
      if (!pad || padIndex !== previousPad) {
        held.clear()
        repeats.clear()
        previousPad = padIndex
      }
      if (pad) {
        const now = performance.now()
        const down = new Set<BpAction>()
        const dir = directionOf(pad)
        if (dir) down.add(dir)
        for (const [button, action] of BUTTONS) {
          if (pad.buttons[button]?.pressed) down.add(action)
        }
        for (const action of down) {
          const since = held.get(action)
          if (since === undefined) {
            held.set(action, now)
            repeats.set(action, now + FIRST_REPEAT_MS)
            handler.current(action)
          } else if (REPEATING.has(action) && now >= (repeats.get(action) || 0)) {
            repeats.set(action, now + REPEAT_MS)
            handler.current(action)
          }
        }
        for (const action of [...held.keys()]) {
          if (!down.has(action)) {
            held.delete(action)
            repeats.delete(action)
          }
        }
      }
      frame = requestAnimationFrame(poll)
    }

    frame = requestAnimationFrame(poll)
    return () => cancelAnimationFrame(frame)
  }, [])
}

/** Keyboard parity for the same actions (PAD-CONSIST: one map for both). */
export function keyAction(event: { key: string }): BpAction | null {
  switch (event.key) {
    case 'ArrowUp':
      return 'up'
    case 'ArrowDown':
      return 'down'
    case 'ArrowLeft':
      return 'left'
    case 'ArrowRight':
      return 'right'
    case 'Enter':
      return 'confirm'
    case 'Escape':
    case 'Backspace':
      return 'back'
    case 'd':
    case 'D':
      return 'download'
    case 'f':
    case 'F':
      return 'friends'
    case 'g':
    case 'G':
      return 'guide'
    case 's':
    case 'S':
      return 'filter'
    case '?':
      return 'controls'
    case 'q':
    case 'Q':
      return 'prevTab'
    case 'e':
    case 'E':
      return 'nextTab'
    case 'PageUp':
      return 'prevLetter'
    case 'PageDown':
      return 'nextLetter'
    case 'Home':
      return 'first'
    case 'End':
      return 'last'
    default:
      return null
  }
}
