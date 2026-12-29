import { money } from '../thingLabels'

export interface ValuePoint {
  on: string
  value: string
}

const WIDTH = 240
const HEIGHT = 48

/** What something was worth over time. The words say the same as the line. */
export function ValueLine({ points, currency }: { points: ValuePoint[]; currency: string | null }) {
  if (points.length < 2) return null
  const days = points.map((point) => Date.parse(point.on))
  const values = points.map((point) => Number(point.value))
  const [first, last] = [points[0], points[points.length - 1]]
  const span = days[days.length - 1] - days[0] || 1
  const low = Math.min(...values)
  const range = Math.max(...values) - low || 1
  const line = points
    .map((_point, index) => {
      const x = ((days[index] - days[0]) / span) * WIDTH
      const y = HEIGHT - 3 - ((values[index] - low) / range) * (HEIGHT - 6)
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
  const from = `${money(first.value, currency)} on ${first.on}`
  const to = `${money(last.value, currency)} on ${last.on}`
  return (
    <figure className="od-value-line">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
        <polyline points={line} />
      </svg>
      <figcaption>
        From {from} to {to}
      </figcaption>
    </figure>
  )
}
