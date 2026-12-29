import type { ArcadeGame } from '../api/arcade'
import type { CabinetPlayer } from './cabinetPlayer'
import { PAD } from './pads'

export const PRACTICE: ArcadeGame = {
  uuid: 'practice',
  name: 'Practice machine',
  platform: 'ARCADE',
  cover_url: null,
}

const STEPS: { ask: string; done: (held: Set<number>) => boolean }[] = [
  { ask: 'Push the stick left', done: (held) => held.has(PAD.LEFT) },
  { ask: 'Push the stick right', done: (held) => held.has(PAD.RIGHT) },
  { ask: 'Press any button', done: (held) => [0, 1, 8, 9].some((button) => held.has(button)) },
  { ask: 'Insert one more coin', done: (held) => held.has(PAD.COIN) },
  { ask: 'Press Start to play', done: (held) => held.has(PAD.START) },
]
const WIDTH = 320
const HEIGHT = 240
const BEST = 'od-arcade-practice-best'

/** The practice game on its own, without a screen: catch what falls, in a minute. */
export function createCatch(random: () => number = Math.random) {
  let x = WIDTH / 2
  let score = 0
  let left = 60 * 60
  const drops: { x: number; y: number; speed: number; bad: boolean }[] = []
  return {
    get x() {
      return x
    },
    get score() {
      return score
    },
    get seconds() {
      return Math.ceil(left / 60)
    },
    drops,
    get over() {
      return left <= 0
    },
    step(held: Set<number>) {
      if (left <= 0) return
      left--
      const fast = [0, 1, 8, 9].some((button) => held.has(button)) ? 2 : 1
      x += (Number(held.has(PAD.RIGHT)) - Number(held.has(PAD.LEFT))) * 3 * fast
      x = Math.min(WIDTH - 24, Math.max(24, x))
      if (left % 32 === 0)
        drops.push({
          x: 16 + random() * (WIDTH - 32),
          y: -8,
          speed: 1.1 + random() * 1.2 + score / 60,
          bad: random() < 0.22,
        })
      for (let i = drops.length - 1; i >= 0; i--) {
        const drop = drops[i]
        drop.y += drop.speed
        if (drop.y > HEIGHT - 36 && drop.y < HEIGHT - 20 && Math.abs(drop.x - x) < 26) {
          score = Math.max(0, score + (drop.bad ? -3 : 1))
          drops.splice(i, 1)
        } else if (drop.y > HEIGHT) drops.splice(i, 1)
      }
    },
  }
}

/** The machine in the lobby: it teaches the controls, then plays a small game. */
export function openPractice(): CabinetPlayer {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const context = canvas.getContext('2d')
  const held = new Set<number>()
  let step = 0
  let game: ReturnType<typeof createCatch> | null = null
  let paused = false
  let best = 0
  try {
    best = Number(localStorage.getItem(BEST)) || 0
  } catch {
    // A private window: the best score lasts as long as the visit.
  }

  function finish(score: number) {
    if (score <= best) return
    best = score
    try {
      localStorage.setItem(BEST, String(best))
    } catch {
      // As above.
    }
  }
  function text(words: string, y: number, color: string, size = 18) {
    if (!context) return
    context.fillStyle = color
    context.font = `700 ${size}px ui-monospace, monospace`
    context.textAlign = 'center'
    context.fillText(words, WIDTH / 2, y, WIDTH - 16)
  }
  function drawControls(y: number) {
    if (!context) return
    const lean = (positive: number, negative: number) =>
      Number(held.has(positive)) - Number(held.has(negative))
    context.fillStyle = '#26304f'
    context.beginPath()
    context.arc(90, y, 26, 0, 7)
    context.fill()
    context.fillStyle = '#ff5a5a'
    context.beginPath()
    context.arc(90 + lean(PAD.RIGHT, PAD.LEFT) * 14, y + lean(PAD.DOWN, PAD.UP) * 14, 12, 0, 7)
    context.fill()
    ;[PAD.B, PAD.A, PAD.Y, PAD.X].forEach((button, i) => {
      context.fillStyle = held.has(button) ? '#ffd84a' : '#26304f'
      context.beginPath()
      context.arc(190 + (i % 2) * 34, y - 16 + Math.floor(i / 2) * 34, 13, 0, 7)
      context.fill()
    })
  }
  function draw() {
    if (!context) return
    context.fillStyle = '#080b1a'
    context.fillRect(0, 0, WIDTH, HEIGHT)
    if (!game) {
      text('PRACTICE', 34, '#7fdcff', 24)
      text(STEPS[step].ask, 72, '#fff')
      text(`${step + 1} of ${STEPS.length}`, 94, '#8d98c0', 13)
      drawControls(152)
      text('Leave: Esc, or press the right stick', 222, '#8d98c0', 13)
      return
    }
    if (game.over) {
      text('TIME!', 70, '#7fdcff', 30)
      text(`You caught ${game.score}`, 114, '#fff')
      text(`Best ${best}`, 140, '#ffd84a')
      text('Press Start to play again', 190, '#fff', 16)
      return
    }
    for (const drop of game.drops) {
      context.fillStyle = drop.bad ? '#ff4f4f' : '#ffd84a'
      context.beginPath()
      if (drop.bad) context.rect(drop.x - 7, drop.y - 7, 14, 14)
      else context.arc(drop.x, drop.y, 7, 0, 7)
      context.fill()
    }
    context.fillStyle = '#7fdcff'
    context.fillRect(game.x - 22, HEIGHT - 26, 44, 9)
    text(`${game.score}   ${game.seconds}s   best ${best}`, 20, '#fff', 14)
  }

  draw()
  return {
    game: PRACTICE,
    state: () => 'running',
    message: () => '',
    core: () => '',
    cores: () => [],
    pump() {
      if (paused) return
      if (game && !game.over) {
        game.step(held)
        if (game.over) finish(game.score)
      } else if (!game && STEPS[step].done(held)) {
        // One press answers one question.
        held.clear()
        if (++step === STEPS.length) game = createCatch()
      } else if (game?.over && held.has(PAD.START)) {
        held.clear()
        game = createCatch()
      }
      draw()
    },
    canvas: () => canvas,
    press(_player, button, value) {
      if (value) held.add(button)
      else held.delete(button)
    },
    volume() {},
    pause(value) {
      paused = value
    },
    wake() {},
    close: async () => {},
  }
}
