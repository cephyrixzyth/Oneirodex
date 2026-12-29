import { HEIGHT, WIDTH, type Shot, type Stage } from './shooter'

export interface Walker {
  /** Across the street, -1 to 1. */
  side: number
  /** 1 is at the far end, 0 is in your face. */
  far: number
  speed: number
  /** Shots it still takes. */
  life: number
  most: number
  tall: number
  kind: 'walker' | 'runner' | 'giant'
  gone: number
  age: number
  hue: number
  hurt: number
}
const HORIZON = 132

/** Where a walker stands on the screen, and how big it is. */
export function placeOf({ side, far, tall }: Pick<Walker, 'side' | 'far' | 'tall'>) {
  const near = 1 / (0.22 + far * 1.5)
  const size = 27 * near * tall
  return { x: WIDTH / 2 + side * 62 * near, foot: HORIZON + 48 * near, size }
}

/** A quiet street at night, and those who come up it. The head takes one shot, the rest two. */
export function createNightShift(random: () => number): Stage {
  const walkers: Walker[] = []
  let pause = 120
  let waiting = 6
  let nextIn = 0
  let kits: { x: number; y: number; dy: number; age: number }[] = []
  let time = 0
  const stage: Stage = {
    over: false,
    banner: 'Night 1',
    round: 1,
    bonus: 0,
    step() {
      time++
      let hurt = 0
      kits = kits.filter((one) => {
        one.age++
        one.y += one.dy
        one.dy += 0.12
        return one.y < HEIGHT + 20
      })
      for (let i = walkers.length - 1; i >= 0; i--) {
        const one = walkers[i]
        one.age++
        if (one.hurt) one.hurt--
        if (one.gone) {
          if (++one.gone > 26) walkers.splice(i, 1)
          continue
        }
        one.far -= one.speed * (one.hurt ? 0.25 : 1)
        // They come together in front of you.
        one.side *= 0.9985
        if (one.far > 0) continue
        hurt++
        walkers.splice(i, 1)
      }
      if (pause) {
        if (--pause === 0) stage.banner = ''
        return { hurt }
      }
      if (waiting && --nextIn <= 0) {
        waiting--
        walkers.unshift(next())
        nextIn = Math.max(18, 74 - stage.round * 6) * (0.6 + random() * 0.8)
      }
      if (!waiting && !walkers.length) {
        stage.bonus = 500 * stage.round
        stage.round++
        stage.banner = `Night ${stage.round}`
        pause = 130
        waiting = 5 + stage.round * 2
        if (stage.round % 2 === 0) kits.push({ x: 80 + random() * 320, y: 60, dy: -2, age: 0 })
      }
      return { hurt }
    },
    shoot(x, y): Shot {
      for (const kit of kits)
        if (Math.hypot(kit.x - x, kit.y - y) < 20) {
          kits = kits.filter((one) => one !== kit)
          return { points: 1000, hit: true }
        }
      // The nearest stands in front.
      const near = [...walkers].sort((a, b) => a.far - b.far)
      for (const one of near) {
        if (one.gone) continue
        const { x: at, foot, size } = placeOf(one)
        const across = Math.abs(x - at)
        const up = (foot - y) / size
        const head = up > 1.5 && up < 2.1 && across < size * 0.3
        const body = up > 0 && up <= 1.5 && across < size * 0.36
        if (!head && !body) continue
        one.life -= head ? 2 : 1
        one.hurt = 14
        if (one.life > 0) return { points: 20, hit: true }
        one.gone = 1
        const worth = { walker: 100, runner: 150, giant: 800 }[one.kind]
        // Closer is easier, so far away counts more.
        return {
          points: Math.round((worth * (head ? 1.5 : 1) * (1 + one.far)) / 10) * 10,
          hit: true,
        }
      }
      return { points: 0, hit: false }
    },
    draw(context) {
      street(context, time)
      for (const one of [...walkers].sort((a, b) => b.far - a.far)) drawWalker(context, one)
      for (const kit of kits) {
        context.fillStyle = '#ffd84a'
        context.beginPath()
        context.arc(kit.x, kit.y, 14, 0, 7)
        context.fill()
        context.fillStyle = '#7a4b00'
        context.font = '800 13px system-ui, sans-serif'
        context.textAlign = 'center'
        context.fillText('+1K', kit.x, kit.y + 5)
      }
    },
  }
  function next(): Walker {
    const giant = stage.round % 3 === 0 && waiting === 0
    const runner = !giant && stage.round > 1 && random() < Math.min(0.45, stage.round * 0.08)
    const life = giant ? 6 + stage.round : 2
    return {
      side: (random() - 0.5) * 2.1,
      far: 1,
      speed: (giant ? 0.0016 : runner ? 0.0046 : 0.0022) * (1 + stage.round * 0.07),
      life,
      most: life,
      tall: giant ? 1.55 : 0.92 + random() * 0.18,
      kind: giant ? 'giant' : runner ? 'runner' : 'walker',
      gone: 0,
      age: Math.floor(random() * 60),
      hue: Math.floor(random() * 360),
      hurt: 0,
    }
  }
  return stage
}

function street(context: CanvasRenderingContext2D, time: number) {
  const sky = context.createLinearGradient(0, 0, 0, HORIZON)
  sky.addColorStop(0, '#0b1030')
  sky.addColorStop(1, '#3b2f63')
  context.fillStyle = sky
  context.fillRect(0, 0, WIDTH, HORIZON + 2)
  context.fillStyle = '#f4edc9'
  context.beginPath()
  context.arc(372, 46, 22, 0, 7)
  context.fill()
  context.fillStyle = '#e2d9ac'
  for (const [x, y, r] of [
    [366, 40, 5],
    [380, 52, 4],
    [377, 36, 2.5],
  ]) {
    context.beginPath()
    context.arc(x, y, r, 0, 7)
    context.fill()
  }
  const ground = context.createLinearGradient(0, HORIZON, 0, HEIGHT)
  ground.addColorStop(0, '#28294a')
  ground.addColorStop(1, '#15162c')
  context.fillStyle = ground
  context.fillRect(0, HORIZON, WIDTH, HEIGHT - HORIZON)
  // Houses on both sides, smaller towards the end of the street.
  for (let i = 5; i >= 0; i--) {
    const near = 1 / (0.35 + i * 0.42)
    for (const way of [-1, 1]) {
      const inner = WIDTH / 2 + way * 92 * near
      const width = 92 * near
      const height = (46 + ((i * 37 + (way > 0 ? 13 : 0)) % 24)) * near
      const foot = HORIZON + 14 * near
      const x = way < 0 ? inner - width : inner
      context.fillStyle = `hsl(${238 + i * 6} 26% ${11 + i * 2}%)`
      context.fillRect(x, foot - height, width, height)
      context.beginPath()
      context.moveTo(x - 4 * near, foot - height)
      context.lineTo(x + width / 2, foot - height - 22 * near)
      context.lineTo(x + width + 4 * near, foot - height)
      context.fill()
      const lit = (i + (way > 0 ? 1 : 0)) % 3 !== 0
      context.fillStyle = lit ? (Math.sin(time / 50 + i) > -0.9 ? '#ffcf6b' : '#8a6a35') : '#1b1d3a'
      context.fillRect(x + width * 0.25, foot - height * 0.68, width * 0.17, height * 0.22)
      context.fillRect(x + width * 0.6, foot - height * 0.68, width * 0.17, height * 0.22)
    }
  }
  context.strokeStyle = 'rgb(230 220 160 / 0.28)'
  for (let i = 0; i < 6; i++) {
    const a = 1 / (0.24 + i * 0.3)
    const b = 1 / (0.36 + i * 0.3)
    context.lineWidth = 2.4 * a
    context.beginPath()
    context.moveTo(WIDTH / 2, HORIZON + 48 * a)
    context.lineTo(WIDTH / 2, HORIZON + 48 * b)
    context.stroke()
  }
}
function drawWalker(context: CanvasRenderingContext2D, one: Walker) {
  const { x, foot, size } = placeOf(one)
  const beat = one.age * (one.kind === 'runner' ? 0.3 : 0.12)
  context.save()
  context.translate(x, foot)
  if (one.gone) {
    context.globalAlpha = Math.max(0, 1 - one.gone / 26)
    context.rotate((one.side < 0 ? -1 : 1) * one.gone * 0.055)
  }
  context.scale(size, size)
  context.rotate(Math.sin(beat) * 0.07)
  const haze = Math.max(0, one.far - 0.3) * 24
  const skin = one.hurt > 9 ? '#ffffff' : `hsl(96 ${34 - haze}% ${54 - haze}%)`
  const cloth = one.hurt > 9 ? '#ffffff' : `hsl(${one.hue} ${34 - haze / 2}% ${36 - haze / 2}%)`
  context.lineCap = 'round'
  context.strokeStyle = `hsl(230 22% ${20 - haze / 4}%)`
  context.lineWidth = 0.19
  for (const way of [-1, 1]) {
    context.beginPath()
    context.moveTo(way * 0.13, -0.72)
    context.lineTo(way * 0.15 + Math.sin(beat * way) * 0.12, -0.06)
    context.stroke()
  }
  context.fillStyle = cloth
  context.beginPath()
  context.roundRect(-0.31, -1.5, 0.62, 0.88, 0.14)
  context.fill()
  // Arms held out in front, as one does.
  context.strokeStyle = skin
  context.lineWidth = 0.15
  for (const way of [-1, 1]) {
    context.beginPath()
    context.moveTo(way * 0.3, -1.33)
    context.lineTo(
      way * (0.36 + Math.sin(beat + way) * 0.05),
      -1.02 + Math.cos(beat * 1.3 + way) * 0.08,
    )
    context.stroke()
  }
  context.fillStyle = skin
  context.beginPath()
  context.ellipse(0, -1.79, 0.25, 0.28, 0, 0, 7)
  context.fill()
  context.fillStyle = '#fff7b0'
  for (const way of [-1, 1]) {
    context.beginPath()
    context.arc(way * 0.095, -1.83, 0.062, 0, 7)
    context.fill()
  }
  context.fillStyle = '#23122b'
  for (const way of [-1, 1]) {
    context.beginPath()
    context.arc(way * 0.095, -1.825, 0.026, 0, 7)
    context.fill()
  }
  context.beginPath()
  context.ellipse(0, -1.66, 0.09, 0.03 + 0.03 * Math.abs(Math.sin(beat)), 0, 0, 7)
  context.fill()
  context.fillStyle = `hsl(${(one.hue + 40) % 360} 24% 22%)`
  context.beginPath()
  context.arc(0, -1.9, 0.25, Math.PI * 1.05, Math.PI * 1.95)
  context.fill()
  if (one.kind === 'giant' && !one.gone) {
    context.fillStyle = 'rgb(0 0 0 / 0.5)'
    context.fillRect(-0.4, -2.3, 0.8, 0.07)
    context.fillStyle = '#ff5a6e'
    context.fillRect(-0.4, -2.3, (0.8 * Math.max(0, one.life)) / one.most, 0.07)
  }
  context.restore()
}
