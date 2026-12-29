import { HEIGHT, WIDTH, type Shot, type Stage } from './shooter'

type Kind = 'can' | 'moon' | 'star' | 'balloon' | 'pot'
interface Target {
  kind: Kind
  x: number
  y: number
  dx: number
  dy: number
  size: number
  /** Counts up after it was hit. */
  gone: number
  age: number
}
const POINTS: Record<Kind, number> = { can: 100, moon: 150, balloon: 200, star: 500, pot: -300 }
const COLORS: Record<Kind, string> = {
  can: '#d9dde6',
  moon: '#ffd84a',
  balloon: '#ff6f91',
  star: '#7df3ff',
  pot: '#c9713a',
}
const ROUND = 25 * 60
export const goalOf = (round: number) => 10 + round * 4

/** The shooting stall: cans on shelves, moons, balloons, a rare star, and flower pots to leave alone. */
export function createGallery(random: () => number): Stage {
  const targets: Target[] = []
  let left = ROUND
  let pause = 90
  let hits = 0
  let pops: { x: number; y: number; words: string; age: number }[] = []
  const stage: Stage = {
    over: false,
    banner: 'Round 1',
    round: 1,
    bonus: 0,
    step() {
      pops = pops.filter((pop) => ++pop.age < 40)
      for (let i = targets.length - 1; i >= 0; i--) {
        const one = targets[i]
        one.age++
        one.x += one.dx
        one.y += one.dy
        if (one.kind === 'star') one.dy += 0.045
        if (one.gone) one.gone++
        if (
          one.gone > 14 ||
          one.x < -40 ||
          one.x > WIDTH + 40 ||
          one.y < -50 ||
          one.y > HEIGHT + 30
        )
          targets.splice(i, 1)
      }
      if (pause) {
        if (--pause === 0) stage.banner = ''
        return { hurt: 0 }
      }
      left--
      const pace = Math.max(16, 44 - stage.round * 4)
      if (left % pace === 0) targets.push(next())
      if (left > 0) return { hurt: 0 }
      if (hits < goalOf(stage.round)) {
        stage.over = true
        return { hurt: 0 }
      }
      stage.bonus = 1000 * stage.round
      stage.round++
      stage.banner = `Round ${stage.round}`
      pause = 110
      left = ROUND
      hits = 0
      targets.length = 0
      return { hurt: 0 }
    },
    shoot(x, y): Shot {
      // The nearest one to the middle of the shot, the newest first.
      for (let i = targets.length - 1; i >= 0; i--) {
        const one = targets[i]
        if (one.gone || Math.hypot(one.x - x, one.y - y) > one.size + 4) continue
        one.gone = 1
        const points = POINTS[one.kind]
        if (points > 0) hits++
        else hits = Math.max(0, hits - 2)
        pops.push({ x: one.x, y: one.y, words: points > 0 ? `+${points}` : String(points), age: 0 })
        return { points, hit: points > 0 }
      }
      return { points: 0, hit: false }
    },
    draw(context) {
      backdrop(context)
      for (const one of targets) drawTarget(context, one)
      // The counter in front hides where balloons and stars come from.
      context.fillStyle = '#6b2f1c'
      context.fillRect(0, HEIGHT - 40, WIDTH, 40)
      context.fillStyle = '#8f4527'
      context.fillRect(0, HEIGHT - 44, WIDTH, 8)
      context.textAlign = 'center'
      context.font = '800 17px ui-rounded, system-ui, sans-serif'
      context.fillStyle = hits >= goalOf(stage.round) ? '#8dffa0' : '#fff'
      context.fillText(
        `${hits} of ${goalOf(stage.round)}     ${Math.ceil(left / 60)} s`,
        WIDTH / 2,
        HEIGHT - 14,
      )
      for (const pop of pops) {
        context.globalAlpha = 1 - pop.age / 40
        context.fillStyle = pop.words[0] === '+' ? '#fff6c2' : '#ff8f8f'
        context.fillText(pop.words, pop.x, pop.y - pop.age * 0.7)
      }
      context.globalAlpha = 1
    },
  }
  function next(): Target {
    const speed = 1 + stage.round * 0.22
    const chance = random()
    const row = Math.floor(random() * 3)
    const way = row % 2 ? -1 : 1
    const base = { gone: 0, age: 0, dy: 0 }
    if (chance < 0.05)
      return {
        ...base,
        kind: 'star',
        x: 60 + random() * (WIDTH - 120),
        y: HEIGHT - 30,
        dx: (random() - 0.5) * 2,
        dy: -5.2,
        size: 13,
      }
    if (chance < 0.25)
      return {
        ...base,
        kind: 'balloon',
        x: 40 + random() * (WIDTH - 80),
        y: HEIGHT - 20,
        dx: 0,
        dy: -speed * 0.9,
        size: 17,
      }
    const kind = chance < 0.42 ? 'pot' : chance < 0.62 ? 'moon' : 'can'
    return {
      ...base,
      kind,
      x: way > 0 ? -20 : WIDTH + 20,
      y: 112 + row * 72,
      dx: way * speed * (kind === 'moon' ? 1.5 : 1),
      size: kind === 'moon' ? 14 : 18,
    }
  }
  return stage
}

function backdrop(context: CanvasRenderingContext2D) {
  const sky = context.createLinearGradient(0, 0, 0, HEIGHT)
  sky.addColorStop(0, '#2c1650')
  sky.addColorStop(1, '#6a2a5e')
  context.fillStyle = sky
  context.fillRect(0, 0, WIDTH, HEIGHT)
  for (let i = 0; i < 10; i++) {
    context.fillStyle = i % 2 ? '#f3efe4' : '#e2483d'
    context.beginPath()
    context.moveTo((i * WIDTH) / 10, 0)
    context.lineTo(((i + 1) * WIDTH) / 10, 0)
    context.lineTo(((i + 1) * WIDTH) / 10, 34)
    context.arc(((i + 0.5) * WIDTH) / 10, 34, WIDTH / 20, 0, Math.PI)
    context.fill()
  }
  for (let row = 0; row < 3; row++) {
    const y = 131 + row * 72
    context.fillStyle = 'rgb(0 0 0 / 0.25)'
    context.fillRect(0, y + 8, WIDTH, 8)
    context.fillStyle = '#a8612f'
    context.fillRect(0, y, WIDTH, 9)
    context.fillStyle = '#d18b4b'
    context.fillRect(0, y, WIDTH, 3)
  }
}
function drawTarget(context: CanvasRenderingContext2D, one: Target) {
  context.save()
  context.translate(one.x, one.y)
  if (one.gone) {
    context.globalAlpha = 1 - one.gone / 15
    context.rotate(one.gone * 0.22)
    context.scale(1 + one.gone * 0.05, 1 + one.gone * 0.05)
  }
  const { size } = one
  context.fillStyle = COLORS[one.kind]
  context.strokeStyle = 'rgb(20 10 30 / 0.7)'
  context.lineWidth = 2.5
  context.beginPath()
  if (one.kind === 'can') {
    context.roundRect(-12, -18, 24, 36, 4)
    context.fill()
    context.stroke()
    context.fillStyle = '#e2483d'
    context.fillRect(-11, -8, 22, 16)
    context.fillStyle = '#fff'
    context.fillRect(-11, -2, 22, 4)
  } else if (one.kind === 'moon') {
    context.arc(0, 0, size, 0.7, 5.6)
    context.quadraticCurveTo(-2, 0, Math.cos(0.7) * size, Math.sin(0.7) * size)
    context.fill()
    context.stroke()
  } else if (one.kind === 'balloon') {
    context.ellipse(0, 0, size * 0.85, size, 0, 0, 7)
    context.fill()
    context.stroke()
    context.beginPath()
    context.moveTo(0, size)
    context.quadraticCurveTo(Math.sin(one.age / 9) * 6, size + 12, 0, size + 24)
    context.stroke()
    context.fillStyle = 'rgb(255 255 255 / 0.55)'
    context.beginPath()
    context.ellipse(-5, -7, 3, 5, 0.5, 0, 7)
    context.fill()
  } else if (one.kind === 'star') {
    for (let i = 0; i < 10; i++) {
      const far = i % 2 ? size * 0.5 : size * 1.15
      const at = (i / 10) * Math.PI * 2 - Math.PI / 2 + one.age * 0.06
      context.lineTo(Math.cos(at) * far, Math.sin(at) * far)
    }
    context.closePath()
    context.fill()
    context.stroke()
  } else {
    context.moveTo(-14, -2)
    context.lineTo(14, -2)
    context.lineTo(10, 18)
    context.lineTo(-10, 18)
    context.closePath()
    context.fill()
    context.stroke()
    context.fillStyle = '#58b368'
    context.fillRect(-1.5, -14, 3, 12)
    context.fillStyle = '#ffb3e0'
    for (let i = 0; i < 5; i++) {
      context.beginPath()
      context.arc(Math.cos(i * 1.257) * 6, -17 + Math.sin(i * 1.257) * 6, 4.5, 0, 7)
      context.fill()
    }
  }
  context.restore()
}
