import type { ArcadeGame } from '../../api/arcade'
import type { CabinetPlayer } from '../cabinetPlayer'
import { PAD } from '../pads'
import { GUN_COLORS } from './gunModel'

export const WIDTH = 480
export const HEIGHT = 360
export const SHOTS = 6

export interface Shot {
  /** Points for the player; below 0 for something that should not be shot. */
  points: number
  /** Something was in the way, even when it still stands. */
  hit: boolean
}
/** What makes one shooter different from another. The rules do not know about the screen. */
export interface Stage {
  /** One sixtieth of a second. Says when somebody got hurt. */
  step(): { hurt: number }
  shoot(x: number, y: number): Shot
  /** Set once there is nothing more to do. */
  over: boolean
  /** What to show in the middle for a moment, like the name of a round. */
  banner: string
  /** The round or night, from 1. */
  round: number
  /** Added at the end of a round. */
  bonus: number
  draw(context: CanvasRenderingContext2D): void
}
interface Shooter {
  game: ArcadeGame
  title: string
  help: string[]
  color: string
  lives: number
  open(random: () => number): Stage
}
interface Seat {
  x: number
  y: number
  down: number
  playing: boolean
  shots: number
  score: number
  hits: number
  fired: number
  /** Frames the flash and the warning are still drawn. */
  flash: number
  empty: number
}

const BEST = 'od-arcade-best-'

/** A shooter as a machine: two guns, magazines, lives, a score, and everything it draws around the stage. */
export function openShooter(
  shooter: Shooter,
  onScore: (score: number, round: number, players: number) => void,
  random: () => number = Math.random,
): CabinetPlayer {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const context = canvas.getContext('2d')
  const key = BEST + shooter.game.uuid
  let best = 0
  try {
    best = Number(localStorage.getItem(key)) || 0
  } catch {
    // A private window: the best score lasts as long as the visit.
  }
  const seat = (): Seat => ({
    x: 0.5,
    y: 0.5,
    down: 0,
    playing: false,
    shots: SHOTS,
    score: 0,
    hits: 0,
    fired: 0,
    flash: 0,
    empty: 0,
  })
  let seats = [seat(), seat()]
  let stage: Stage | null = null
  let show = shooter.open(random)
  let lives = 0
  let ended = 0
  let count = 0
  let paused = false
  let hurt = 0

  const total = () => seats[0].score + seats[1].score
  function begin(first: number) {
    seats = seats.map((old) => ({ ...seat(), x: old.x, y: old.y, down: old.down }))
    seats[first].playing = true
    stage = shooter.open(random)
    lives = shooter.lives
    ended = hurt = 0
  }
  function finish() {
    ended = count
    onScore(total(), stage?.round || 1, seats.filter(({ playing }) => playing).length)
    if (total() <= best) return
    best = total()
    try {
      localStorage.setItem(key, String(best))
    } catch {
      // As above.
    }
  }
  function pull(index: number, down: number) {
    const mine = seats[index]
    if (!stage || ended) {
      // Nobody starts a new game with the shot that ended the last one.
      if (!ended || count - ended > 60) begin(index)
      return
    }
    if (!mine.playing) {
      mine.playing = true
      return
    }
    const away = mine.x < 0 || mine.x > 1 || mine.y < 0 || mine.y > 1
    if (down === 3) return
    if (down === 2 || away) {
      mine.shots = SHOTS
      mine.empty = 0
      return
    }
    if (!mine.shots) {
      mine.empty = 40
      return
    }
    mine.shots--
    mine.fired++
    mine.flash = 5
    const shot = stage.shoot(mine.x * WIDTH, mine.y * HEIGHT)
    if (shot.hit) mine.hits++
    mine.score = Math.max(0, mine.score + shot.points)
  }
  function press(index: number, down: number) {
    const mine = seats[index]
    if (!mine) return
    const fresh = down && !mine.down
    mine.down = down
    if (fresh) pull(index, down)
  }
  function step() {
    count++
    for (const one of seats) {
      if (one.flash) one.flash--
      if (one.empty) one.empty--
    }
    if (hurt) hurt--
    if (!stage) {
      show.step()
      if (show.over || count % 1500 === 0) show = shooter.open(random)
      return
    }
    if (ended) return
    const { hurt: bites } = stage.step()
    if (stage.bonus) {
      for (const one of seats) if (one.playing) one.score += stage.bonus
      stage.bonus = 0
    }
    if (bites) {
      lives = Math.max(0, lives - bites)
      hurt = 20
    }
    if (stage.over || (shooter.lives && !lives)) finish()
  }

  // -- drawing ----------------------------------------------------------------
  function text(
    words: string,
    x: number,
    y: number,
    size: number,
    color: string,
    align: CanvasTextAlign = 'center',
  ) {
    if (!context) return
    context.font = `800 ${size}px ui-rounded, system-ui, sans-serif`
    context.textAlign = align
    context.lineWidth = Math.max(3, size / 6)
    context.strokeStyle = 'rgb(0 0 0 / 0.7)'
    context.strokeText(words, x, y, WIDTH - 20)
    context.fillStyle = color
    context.fillText(words, x, y, WIDTH - 20)
  }
  function drawSeat(one: Seat, index: number) {
    if (!context || !one.playing) return
    const color = GUN_COLORS[index]
    const left = index === 0
    const x = left ? 12 : WIDTH - 12
    text(String(one.score), x, 26, 20, color, left ? 'left' : 'right')
    for (let i = 0; i < SHOTS; i++) {
      context.fillStyle = i < one.shots ? '#ffd84a' : 'rgb(255 255 255 / 0.18)'
      const at = left ? 12 + i * 11 : WIDTH - 19 - i * 11
      context.fillRect(at, HEIGHT - 26, 7, 14)
    }
    if (one.shots === 0 || one.empty)
      text(
        one.empty % 10 < 6 ? 'RELOAD' : '',
        left ? 84 : WIDTH - 84,
        HEIGHT - 13,
        15,
        '#fff',
        left ? 'left' : 'right',
      )
    if (one.x < 0 || one.x > 1 || one.y < 0 || one.y > 1) return
    const [cx, cy] = [one.x * WIDTH, one.y * HEIGHT]
    if (one.flash) {
      context.fillStyle = `rgb(255 240 170 / ${one.flash / 8})`
      context.beginPath()
      context.arc(cx, cy, 20 - one.flash * 2, 0, 7)
      context.fill()
    }
    context.strokeStyle = color
    context.lineWidth = 2.5
    context.beginPath()
    context.arc(cx, cy, 9, 0, 7)
    for (const [ax, ay] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      context.moveTo(cx + ax * 5, cy + ay * 5)
      context.lineTo(cx + ax * 14, cy + ay * 14)
    }
    context.stroke()
  }
  function draw() {
    if (!context) return
    const now = stage || show
    context.save()
    if (hurt) context.translate(Math.sin(count * 1.9) * hurt * 0.3, 0)
    now.draw(context)
    context.restore()
    if (hurt) {
      context.fillStyle = `rgb(190 20 40 / ${hurt / 45})`
      context.fillRect(0, 0, WIDTH, HEIGHT)
    }
    if (!stage) {
      context.fillStyle = 'rgb(6 6 16 / 0.45)'
      context.fillRect(0, 0, WIDTH, HEIGHT)
      text(shooter.title, WIDTH / 2, 92, 46, shooter.color)
      shooter.help.forEach((line, i) => text(line, WIDTH / 2, 140 + i * 24, 16, '#fff'))
      if (count % 60 < 42) text('SHOOT TO START', WIDTH / 2, 268, 24, '#ffd84a')
      text(`Best ${best}`, WIDTH / 2, 312, 17, '#cfd6ff')
      return
    }
    if (shooter.lives)
      for (let i = 0; i < lives; i++) {
        context.fillStyle = '#ff5a6e'
        const x = WIDTH / 2 + (i - (lives - 1) / 2) * 20
        context.beginPath()
        context.moveTo(x, 26)
        context.bezierCurveTo(x - 13, 16, x - 7, 6, x, 13)
        context.bezierCurveTo(x + 7, 6, x + 13, 16, x, 26)
        context.fill()
      }
    if (ended) {
      context.fillStyle = 'rgb(6 6 16 / 0.6)'
      context.fillRect(0, 0, WIDTH, HEIGHT)
      text('GAME OVER', WIDTH / 2, 96, 42, shooter.color)
      seats.forEach((one, i) => {
        if (!one.playing) return
        const part = one.fired ? Math.round((one.hits / one.fired) * 100) : 0
        text(`${one.score} points, ${part}% hit`, WIDTH / 2, 146 + i * 30, 20, GUN_COLORS[i])
      })
      text(
        total() >= best && total() ? 'Your best yet!' : `Best ${best}`,
        WIDTH / 2,
        226,
        19,
        '#ffd84a',
      )
      if (count - ended > 60 && count % 60 < 42)
        text('Shoot to play again', WIDTH / 2, 278, 21, '#fff')
    } else if (stage.banner) text(stage.banner, WIDTH / 2, HEIGHT / 2 - 40, 34, shooter.color)
    seats.forEach(drawSeat)
  }

  draw()
  return {
    game: shooter.game,
    state: () => 'running',
    message: () => '',
    core: () => '',
    cores: () => [],
    guns: 2,
    pump() {
      if (paused) return
      step()
      draw()
    },
    canvas: () => canvas,
    aim(player, x, y, down) {
      const mine = seats[player]
      if (!mine) return
      mine.x = x
      mine.y = y
      press(player, down)
    },
    press(player, button, value) {
      if (!player && value && button === PAD.START) pull(0, 1)
    },
    volume() {},
    pause(value) {
      paused = value
    },
    wake() {},
    close: async () => {},
  }
}
