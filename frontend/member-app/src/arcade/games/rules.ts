/** The rules of the game room, without anything to look at. */

/** Points of a bowling game so far, frame by frame, from the pins of every roll. */
export function bowlingScore(rolls: number[]) {
  const frames: (number | null)[] = []
  let at = 0
  let total = 0
  for (let frame = 0; frame < 10; frame++) {
    const [a, b, c] = [rolls[at], rolls[at + 1], rolls[at + 2]]
    if (a === undefined) break
    const strike = a === 10
    const spare = !strike && b !== undefined && a + b === 10
    const needs = strike || spare ? c : b
    if (needs === undefined) {
      frames.push(null)
      if (!strike && b === undefined) break
    } else {
      total += strike ? 10 + b + c : spare ? 10 + c : a + b
      frames.push(total)
    }
    at += strike ? 1 : 2
  }
  return { frames, total }
}
/** Whose turn it is: the frame (0 to 9), the roll in it, the pins still up, and whether all is over. */
export function bowlingState(rolls: number[]) {
  let at = 0
  for (let frame = 0; frame < 9; frame++) {
    if (at >= rolls.length) return { frame, roll: 0, up: 10, over: false }
    if (rolls[at] === 10) at++
    else if (at + 1 >= rolls.length) return { frame, roll: 1, up: 10 - rolls[at], over: false }
    else at += 2
  }
  const last = rolls.slice(at)
  const [a = 0, b = 0] = last
  const more = a === 10 || a + b === 10
  if (last.length === 0) return { frame: 9, roll: 0, up: 10, over: false }
  if (last.length === 1) return { frame: 9, roll: 1, up: a === 10 ? 10 : 10 - a, over: false }
  if (last.length === 2 && more) {
    const fresh = a === 10 ? b === 10 : true
    return { frame: 9, roll: 2, up: fresh ? 10 : 10 - b, over: false }
  }
  return { frame: 9, roll: last.length, up: 0, over: true }
}
/** How the pins of a roll are written down. */
export function bowlingMarks(rolls: number[]) {
  const marks: string[][] = []
  let at = 0
  for (let frame = 0; frame < 10 && at < rolls.length; frame++) {
    const many = frame === 9 ? 3 : rolls[at] === 10 ? 1 : 2
    const mine = rolls.slice(at, at + many)
    at += many
    let before = 0
    marks.push(
      mine.map((pins, i) => {
        const spare = i > 0 && before !== 10 && before + pins === 10 && before >= 0
        const mark = pins === 10 && !spare ? 'X' : spare ? '/' : pins ? String(pins) : '-'
        before = pins === 10 || spare ? 0 : pins
        // After a strike or a spare in the last frame the next roll starts anew.
        if (pins === 10 || spare) before = -1
        return mark
      }),
    )
  }
  return marks
}

/** Dart board: 0,0 is the bull and the board has radius 1 up to the outer wire. */
const NUMBERS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5]
export const DART_RINGS = { bull: 0.037, outer: 0.094, triple: [0.582, 0.629], double: [0.953, 1] }
export function dartScore(x: number, y: number): { points: number; name: string } {
  const far = Math.hypot(x, y)
  if (far <= DART_RINGS.bull) return { points: 50, name: 'Bullseye' }
  if (far <= DART_RINGS.outer) return { points: 25, name: '25' }
  if (far > 1) return { points: 0, name: 'Beside the board' }
  // The 20 is on top, and the numbers go round with the clock.
  const turn = Math.atan2(x, y) / (Math.PI * 2)
  const number = NUMBERS[Math.round(turn * 20 + 20) % 20]
  if (far >= DART_RINGS.triple[0] && far <= DART_RINGS.triple[1])
    return { points: number * 3, name: `Triple ${number}` }
  if (far >= DART_RINGS.double[0]) return { points: number * 2, name: `Double ${number}` }
  return { points: number, name: String(number) }
}

/** The holes of the skeeball ramp: middle and size on the board, in metres from its lower middle. */
export const SKEE_HOLES = [
  { x: -0.27, y: 0.86, r: 0.065, points: 100 },
  { x: 0.27, y: 0.86, r: 0.065, points: 100 },
  { x: 0, y: 0.82, r: 0.07, points: 50 },
  { x: 0, y: 0.6, r: 0.075, points: 40 },
  { x: 0, y: 0.41, r: 0.085, points: 30 },
  { x: 0, y: 0.32, r: 0.2, points: 20 },
]
/** Points for a ball that comes down here; the rest of the board leads to the 10. */
export function skeeScore(x: number, y: number) {
  const hole = SKEE_HOLES.find((one) => Math.hypot(one.x - x, one.y - y) < one.r)
  return hole ? hole.points : y > 0.02 ? 10 : 0
}

/** How a fist becomes a number. Three metres a second is a tap, ten is a lot. */
export const punchScore = (speed: number) =>
  Math.round(Math.min(999, Math.max(0, ((speed - 0.6) / 9.4) ** 0.8 * 999 || 0)))

/** The speed a thing needs to fly from one point to another in this time. */
export function lob(from: number[], to: number[], seconds: number, gravity = 9.81) {
  return [
    (to[0] - from[0]) / seconds,
    (to[1] - from[1]) / seconds + (gravity * seconds) / 2,
    (to[2] - from[2]) / seconds,
  ] as [number, number, number]
}
/** A bar that goes up and down while a button is held. */
export const swing = (seconds: number) => {
  const part = (seconds / 0.9) % 2
  return part > 1 ? 2 - part : part
}
