import { canvasTexture, dice } from './cabinetArt'
import type { Feast, Season } from './festive'

export interface Weather {
  /** Hours since midnight. */
  hour: number
  season: Season | null
  feast: Feast | null
  /** Now and then a shooting star. */
  wishes: boolean
  calm: boolean
}

type Ink = [number, number, number]
const HOURS: [number, Ink, Ink][] = [
  [0, [6, 9, 30], [22, 26, 62]],
  [5, [14, 18, 52], [62, 48, 96]],
  [6.5, [62, 84, 150], [255, 168, 120]],
  [8.5, [88, 152, 226], [196, 224, 246]],
  [16.5, [84, 146, 222], [206, 226, 240]],
  [18.5, [70, 66, 140], [255, 142, 92]],
  [20.5, [22, 24, 66], [94, 58, 104]],
  [22, [8, 11, 36], [28, 30, 70]],
  [24, [6, 9, 30], [22, 26, 62]],
]
/** The colours over the roofs at an hour: up high, and at the horizon. */
export function skyAt(hour: number): { high: Ink; low: Ink; dark: number } {
  const next = Math.max(
    1,
    HOURS.findIndex(([at]) => at >= hour),
  )
  const [from, high, low] = HOURS[next - 1]
  const [to, high2, low2] = HOURS[next]
  const part = (hour - from) / (to - from)
  const mix = (a: Ink, b: Ink) => a.map((value, i) => value + (b[i] - value) * part) as Ink
  const top = mix(high, high2)
  return { high: top, low: mix(low, low2), dark: Math.max(0, Math.min(1, 1 - top[2] / 150)) }
}
const css = (ink: Ink) => `rgb(${ink.map(Math.round).join(' ')})`

const FALLING: Partial<
  Record<Season, { inks: string[]; size: number; speed: number; sway: number }>
> = {
  winter: { inks: ['#ffffff', '#e6f0ff'], size: 3.2, speed: 26, sway: 10 },
  spring: { inks: ['#ffd0e0', '#fff0f5'], size: 3.6, speed: 20, sway: 26 },
  autumn: { inks: ['#d9772b', '#b8472a', '#e0b13c'], size: 4.4, speed: 34, sway: 34 },
}

/** What is outside: one picture for every window, painted a few times a second. */
export function createSky() {
  const { canvas, context, texture } = canvasTexture(512, 384)
  const { width, height } = canvas
  const next = dice(77)
  const stars = Array.from({ length: 70 }, () => [next() * width, next() * height * 0.6, next()])
  const roofs = Array.from({ length: 15 }, (_, i) => ({
    x: i * 36 - 10,
    w: 30 + next() * 26,
    h: 46 + next() * 96,
    lit: Array.from({ length: 24 }, () => next()),
  }))
  const flakes = Array.from({ length: 60 }, () => [next(), next(), next()])
  const bursts: { x: number; y: number; from: number; ink: string }[] = []
  let painted = -Infinity
  let wish = 0
  function paint(now: number, { hour, season, feast, wishes, calm }: Weather) {
    if (!context) return
    const { high, low, dark } = skyAt(hour)
    const air = context.createLinearGradient(0, 0, 0, height * 0.85)
    air.addColorStop(0, css(high))
    air.addColorStop(1, css(low))
    context.globalAlpha = 1
    context.fillStyle = air
    context.fillRect(0, 0, width, height)
    if (dark > 0.45) {
      context.fillStyle = '#fff'
      for (const [x, y, size] of stars) {
        context.globalAlpha =
          (dark - 0.4) * (0.5 + size * 0.5) * (calm ? 1 : 0.75 + 0.25 * Math.sin(now / 600 + x))
        context.fillRect(x, y, 1 + size * 1.6, 1 + size * 1.6)
      }
    }
    context.globalAlpha = 1
    // The sun from six to eight in the evening, the moon the rest of the time.
    const day = hour >= 6 && hour < 20
    const way = day ? (hour - 6) / 14 : ((hour + 4) % 24) / 10
    const [x, y] = [width * (0.1 + way * 0.8), height * (0.62 - Math.sin(way * Math.PI) * 0.5)]
    context.fillStyle = day ? '#fff3c4' : '#eef2ff'
    context.beginPath()
    context.arc(x, y, day ? 20 : 15, 0, Math.PI * 2)
    context.fill()
    if (!day) {
      context.fillStyle = css(high)
      context.beginPath()
      context.arc(x + 7, y - 4, 13, 0, Math.PI * 2)
      context.fill()
    }
    if (wishes && dark > 0.6 && !calm) {
      if (now > wish + 900) {
        // One a minute or two, for whoever looks.
        if (Math.random() < 0.0016) wish = now
      } else {
        const part = (now - wish) / 900
        const [sx, sy] = [width * (0.2 + part * 0.5), height * (0.08 + part * 0.2)]
        const tail = context.createLinearGradient(sx - 70, sy - 28, sx, sy)
        tail.addColorStop(0, 'rgb(255 255 255 / 0)')
        tail.addColorStop(1, 'rgb(255 255 255 / 0.95)')
        context.strokeStyle = tail
        context.lineWidth = 2.4
        context.beginPath()
        context.moveTo(sx - 70, sy - 28)
        context.lineTo(sx, sy)
        context.stroke()
      }
    }
    if (feast === 'newyear' && dark > 0.5 && !calm) {
      if (bursts.length < 4 && Math.random() < 0.09)
        bursts.push({
          x: width * (0.15 + Math.random() * 0.7),
          y: height * (0.12 + Math.random() * 0.3),
          from: now,
          ink: ['#ffd257', '#ff7dbb', '#7fdcff', '#b6e04a'][Math.floor(Math.random() * 4)],
        })
      for (let i = bursts.length - 1; i >= 0; i--) {
        const { x: bx, y: by, from, ink } = bursts[i]
        const part = (now - from) / 1500
        if (part > 1) {
          bursts.splice(i, 1)
          continue
        }
        context.fillStyle = ink
        context.globalAlpha = 1 - part
        for (let spark = 0; spark < 26; spark++) {
          const turn = (spark / 26) * Math.PI * 2
          const far = Math.sqrt(part) * (34 + (spark % 3) * 14)
          context.fillRect(
            bx + Math.cos(turn) * far,
            by + Math.sin(turn) * far + part * part * 26,
            3,
            3,
          )
        }
      }
      context.globalAlpha = 1
    }
    const snow = season === 'winter'
    for (const roof of roofs) {
      const top = height - roof.h
      context.fillStyle = css(
        low.map((value, i) => value * (0.2 + 0.32 * (1 - dark)) + [8, 9, 18][i]) as Ink,
      )
      context.fillRect(roof.x, top, roof.w, roof.h)
      if (snow) {
        context.fillStyle = dark > 0.5 ? '#9aa6c4' : '#f4f8ff'
        context.fillRect(roof.x, top, roof.w, 5)
      }
      if (dark < 0.35) continue
      context.fillStyle = '#ffd58a'
      roof.lit.forEach((chance, i) => {
        if (chance > 0.52) return
        const wx = roof.x + 5 + (i % 3) * 9
        const wy = top + 12 + Math.floor(i / 3) * 13
        if (wx + 5 < roof.x + roof.w && wy < height - 6) context.fillRect(wx, wy, 5, 7)
      })
    }
    const fall = season && FALLING[season]
    const seconds = calm ? 0 : now / 1000
    if (fall)
      flakes.forEach(([a, b, c], i) => {
        const size = fall.size * (0.6 + c * 0.8)
        const fy = (b * height + seconds * fall.speed * (0.6 + c)) % (height + 10)
        const fx = (a * width + Math.sin(seconds * 0.8 + a * 20) * fall.sway + width) % width
        context.fillStyle = fall.inks[i % fall.inks.length]
        context.fillRect(fx, fy - 5, size, size)
      })
    else if (season === 'summer' && dark > 0.5)
      flakes.slice(0, 14).forEach(([a, b, c]) => {
        // Fireflies.
        context.globalAlpha = calm ? 0.8 : Math.max(0, Math.sin(seconds * 1.4 + c * 30))
        context.fillStyle = '#e6ff8a'
        context.fillRect(
          a * width + Math.sin(seconds * 0.5 + c * 9) * 20,
          height * (0.7 + b * 0.28),
          3.4,
          3.4,
        )
      })
    context.globalAlpha = 1
    texture.needsUpdate = true
  }
  return {
    texture,
    /** `seen` says whether a window is near. */
    tick(now: number, weather: Weather, seen: boolean) {
      if (!seen || now - painted < (weather.calm ? 5000 : 90)) return
      painted = now
      paint(now, weather)
    },
    dispose: () => texture.dispose(),
  }
}
export type Sky = ReturnType<typeof createSky>
