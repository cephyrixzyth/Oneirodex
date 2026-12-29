/** Turns controllers, gamepads, arcade sticks and keys into presses the game engine knows. */

/** The engine's button numbers. */
export const PAD = {
  B: 0,
  Y: 1,
  COIN: 2,
  START: 3,
  UP: 4,
  DOWN: 5,
  LEFT: 6,
  RIGHT: 7,
  A: 8,
  X: 9,
  L: 10,
  R: 11,
  L2: 12,
  R2: 13,
} as const

export const PLAY_KEYS: Record<string, number> = {
  ArrowUp: PAD.UP,
  ArrowDown: PAD.DOWN,
  ArrowLeft: PAD.LEFT,
  ArrowRight: PAD.RIGHT,
  KeyZ: PAD.B,
  KeyX: PAD.A,
  KeyA: PAD.Y,
  KeyS: PAD.X,
  KeyQ: PAD.L,
  KeyW: PAD.R,
  Digit5: PAD.COIN,
  Digit1: PAD.START,
  Enter: PAD.START,
}

interface Buttonish {
  pressed: boolean
  value?: number
}
export interface PadLike {
  buttons: ReadonlyArray<Buttonish>
  axes: ReadonlyArray<number>
  mapping?: string
}

const TILT = 0.45

function stick(x = 0, y = 0, into: Set<number>) {
  if (x < -TILT) into.add(PAD.LEFT)
  if (x > TILT) into.add(PAD.RIGHT)
  if (y < -TILT) into.add(PAD.UP)
  if (y > TILT) into.add(PAD.DOWN)
}

const STANDARD: [number, number][] = [
  [0, PAD.B],
  [1, PAD.A],
  [2, PAD.Y],
  [3, PAD.X],
  [4, PAD.L],
  [5, PAD.R],
  [6, PAD.L2],
  [7, PAD.R2],
  [8, PAD.COIN],
  [9, PAD.START],
  [12, PAD.UP],
  [13, PAD.DOWN],
  [14, PAD.LEFT],
  [15, PAD.RIGHT],
]

/** Many arcade sticks report the lever as one "hat" axis, in eighths from up, clockwise. */
function hat(value: number | undefined, into: Set<number>) {
  if (value === undefined || value < -1.05 || value > 1.05) return
  const eighth = Math.round(((value + 1) * 7) / 2)
  if ([7, 0, 1].includes(eighth)) into.add(PAD.UP)
  if ([1, 2, 3].includes(eighth)) into.add(PAD.RIGHT)
  if ([3, 4, 5].includes(eighth)) into.add(PAD.DOWN)
  if ([5, 6, 7].includes(eighth)) into.add(PAD.LEFT)
}

export function readGamepad(pad: PadLike): Set<number> {
  const down = new Set<number>()
  for (const [from, to] of STANDARD) if (pad.buttons[from]?.pressed) down.add(to)
  stick(pad.axes[0], pad.axes[1], down)
  // Axis 9 at exactly 0 is a pad that has not reported yet, not a direction.
  if (pad.mapping !== 'standard' && pad.axes[9]) hat(pad.axes[9], down)
  return down
}

export interface HandLike {
  handedness: string
  gamepad?: PadLike | null
}

/**
 * Headset controllers: the left stick is the lever, A B X Y are the buttons,
 * and the triggers double the first two. The grips are left out: they take
 * coins. `ignoreTrigger` is the hand that is pointing at a sign right now.
 */
export function readHands(hands: Iterable<HandLike>, ignoreTrigger = ''): Set<number> {
  const down = new Set<number>()
  for (const { handedness, gamepad } of hands) {
    if (!gamepad) continue
    const left = handedness === 'left'
    const pressed = (index: number) => Boolean(gamepad.buttons[index]?.pressed)
    if (left) stick(gamepad.axes[2], gamepad.axes[3], down)
    if (pressed(0) && handedness !== ignoreTrigger) down.add(left ? PAD.A : PAD.B)
    if (pressed(4)) down.add(left ? PAD.Y : PAD.B)
    if (pressed(5)) down.add(left ? PAD.X : PAD.A)
    if (pressed(3) && left) down.add(PAD.START)
  }
  return down
}

const DIRECTIONS: number[] = [PAD.UP, PAD.DOWN, PAD.LEFT, PAD.RIGHT]

/**
 * A cabinet's own controls: what each of its buttons sends, and a stick that
 * only goes four ways, which old maze games want.
 */
export function createPanel(buttons?: number[], fourWay = false) {
  const usual: number[] = [PAD.B, PAD.A, PAD.Y, PAD.X, PAD.L, PAD.R]
  let before = new Set<number>()
  let going = -1
  return (held: Set<number>): Set<number> => {
    if (!buttons && !fourWay) return held
    const sent = new Set<number>()
    for (const button of held) {
      const at = buttons ? usual.indexOf(button) : -1
      const send = at < 0 ? button : buttons![at]
      if (send >= 0) sent.add(send)
    }
    if (fourWay) {
      const directions = DIRECTIONS.filter((direction) => sent.has(direction))
      const fresh = directions.find((direction) => !before.has(direction))
      if (fresh !== undefined) going = fresh
      else if (!directions.includes(going)) going = directions[0] ?? -1
      before = new Set(directions)
      for (const direction of directions) if (direction !== going) sent.delete(direction)
    }
    return sent
  }
}

type Press = (player: number, button: number, value: number) => void

/** Sends only what changed, so the game sees one press and one release. */
export function createPresses(press: Press) {
  const held = new Map<number, Set<number>>()
  const taps: { player: number; button: number; from: number; until: number }[] = []
  function update(player: number, wanted: Set<number>, now: number) {
    const next = new Set(wanted)
    for (const tap of taps)
      if (tap.player === player && now >= tap.from && now < tap.until) next.add(tap.button)
    const before = held.get(player) || new Set<number>()
    for (const button of before) if (!next.has(button)) press(player, button, 0)
    for (const button of next) if (!before.has(button)) press(player, button, 1)
    held.set(player, next)
    for (let i = taps.length - 1; i >= 0; i--) if (now >= taps[i].until) taps.splice(i, 1)
  }
  return {
    update,
    /** Presses a button for a moment: a coin, or Start. Coins in a row are counted one by one. */
    tap(button: number, now: number, wait = 0, player = 0) {
      const last = taps.filter((tap) => tap.button === button && tap.player === player).at(-1)
      const from = Math.max(now + wait, last ? last.until + 120 : 0)
      taps.push({ player, button, from, until: from + 120 })
    },
    release() {
      taps.length = 0
      for (const [player, buttons] of held) for (const button of buttons) press(player, button, 0)
      held.clear()
    },
  }
}

/** How many game frames are due. Headsets draw 72 to 120 a second; the games expect 60. */
export function createPacer(rate = 60) {
  const step = 1000 / rate
  let owed = 0
  return (elapsed: number) => {
    // After a pause the game carries on; it does not catch up.
    owed = Math.min(owed + Math.max(0, elapsed), step * 2)
    let frames = 0
    // A little early counts, so a 60 Hz screen that jitters does not skip.
    while (owed >= step * 0.9) {
      owed = Math.max(0, owed - step)
      frames++
    }
    return frames
  }
}
