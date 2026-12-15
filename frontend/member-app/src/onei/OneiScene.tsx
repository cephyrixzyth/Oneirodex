import { useId, useMemo } from 'react'
import { LAMP_COUNT, PLACE_NAMES, type OneiPlace, type OneiScene } from './chapterOne'
import { currentScene, type OneiLight, type OneiWeather } from './oneiClock'
import { useOneiNight } from './oneiWorld'
import './OneiScene.css'

/**
 * One Onei scene, drawn in code from layers: sky, the place's plate, the
 * route lamps, Onei, residents, then the light. Colors come from the theme
 * tokens, so every theme recolors it. Decoration only: no controls, no
 * motion beyond a twinkle that reduced motion turns off.
 */

const W = 320
const H = 150
const GROUND = 122

/** Lamp x positions along each plate's route. */
const LAMP_X: Record<OneiPlace, number[]> = {
  harbor: [40, 110, 210, 285],
  gate: [36, 92, 228, 284],
  archive: [52, 104, 156, 208, 260],
}

/** Archive lamps climb the steps. */
function lampBase(place: OneiPlace, index: number): number {
  return place === 'archive' ? GROUND - 4 - index * 9 : GROUND
}

function Stars({ light }: { light: OneiLight }) {
  const stars = light === 'dusk' ? 6 : 14
  return (
    <g className="od-onei__stars">
      {Array.from({ length: stars }, (_, i) => (
        <circle
          key={i}
          cx={(i * 73 + 17) % W}
          cy={8 + ((i * 37) % 46)}
          r={i % 3 === 0 ? 1.1 : 0.7}
        />
      ))}
    </g>
  )
}

/** Far skyline, drawn behind Onei. */
function Backdrop({ place }: { place: OneiPlace }) {
  const d =
    place === 'harbor'
      ? 'M0 98h30v-14h18v8h22v-20h16v26h40v-12h20v12H320v24H0Z'
      : place === 'gate'
        ? 'M0 100h20v-22h24v22h16v-34h22v34H238v-28h20v28h18v-18h20v18h24v22H0Z'
        : 'M0 96h40V70h30v26h170V64h34v32h46v26H0Z'
  return <path className="od-onei__far" d={d} />
}

/** The place's foreground, drawn over Onei so it rises out of water or stands behind the steps. */
function Foreground({ place }: { place: OneiPlace }) {
  if (place === 'harbor') {
    return (
      <g className="od-onei__plate">
        <rect className="od-onei__water" x="0" y={GROUND} width={W} height={H - GROUND} />
        <path className="od-onei__stone" d="M128 123q30-10 64 0Z" />
        <rect className="od-onei__ground" x="0" y={GROUND - 3} width="96" height="4" />
        <rect className="od-onei__ground" x="226" y={GROUND - 3} width="94" height="4" />
      </g>
    )
  }
  if (place === 'gate') {
    return (
      <g className="od-onei__plate">
        <path className="od-onei__gate" d="M100 122V96h12v26ZM208 122V96h12v26ZM94 88h132v9H94Z" />
        <rect className="od-onei__ground" x="0" y={GROUND} width={W} height={H - GROUND} />
      </g>
    )
  }
  return (
    <g className="od-onei__plate">
      <path
        className="od-onei__steps"
        d={`M0 ${GROUND}h${W}v${H - GROUND}H0Z M30 ${GROUND}v-4h50v-9h52v-9h52v-9h52v-9h52v40Z`}
      />
      {[0, 1, 2, 3].map((i) => (
        <rect
          key={i}
          className="od-onei__box"
          x={116 + i * 52}
          y={GROUND - 22 - i * 9}
          width="14"
          height="9"
        />
      ))}
    </g>
  )
}

function Lamps({ place, lit }: { place: OneiPlace; lit: number[] }) {
  return (
    <g className="od-onei__lamps">
      {Array.from({ length: LAMP_COUNT[place] }, (_, i) => {
        const x = LAMP_X[place][i]
        const base = lampBase(place, i)
        const on = lit.includes(i)
        return (
          <g
            key={i}
            className={on ? 'od-onei__lamp is-lit' : 'od-onei__lamp is-dark'}
            data-lamp={i}
          >
            {on ? <circle className="od-onei__glow" cx={x} cy={base - 22} r="9" /> : null}
            <rect className="od-onei__post" x={x - 0.8} y={base - 20} width="1.6" height="20" />
            <circle className="od-onei__bulb" cx={x} cy={base - 22} r="2.6" />
          </g>
        )
      })}
    </g>
  )
}

interface Titan {
  cx: number
  top: number
  s: number
  /** Where each claw ends, for a spark or a lamp. */
  left: [number, number]
  right: [number, number]
}

function titanFor(scene: OneiScene): Titan {
  const s = 1.7
  const cx = 30 + scene.x * (W - 60)
  // Head height above the ground line: sunk in the water when rising, low at
  // rest. Behind the Archive Steps Onei stands taller so its face clears the lamps.
  const lift =
    (scene.pose === 'rise' ? 34 : scene.pose === 'rest' ? 44 : 62) +
    (scene.place === 'archive' ? 18 : 0)
  const top = GROUND - lift - 14 * s
  const restLeft: [number, number] = [cx - 46, GROUND - 6]
  const restRight: [number, number] = [cx + 46, GROUND - 6]
  if (scene.pose === 'lift') {
    return { cx, top, s, left: [cx - 38, top + 4], right: [cx + 38, top + 4] }
  }
  if (scene.pose === 'tend') {
    // Reach for the nearest lamp beside the head, at its bulb.
    const lamps = LAMP_X[scene.place]
      .map((x, i) => ({ x, y: lampBase(scene.place, i) - 22, dx: x - cx }))
      .map((lamp, i) => ({ ...lamp, dark: !scene.lit.includes(i) }))
      .filter((lamp) => Math.abs(lamp.dx) >= 26 && Math.abs(lamp.dx) <= 90)
      // A dark lamp in reach is the one Onei is trying to light.
      .sort((a, b) => Number(b.dark) - Number(a.dark) || Math.abs(a.dx) - Math.abs(b.dx))
    const lamp = lamps[0]
    if (lamp) {
      const tip: [number, number] = [lamp.x - Math.sign(lamp.dx) * 7, lamp.y + 6]
      return lamp.dx < 0
        ? { cx, top, s, left: tip, right: restRight }
        : { cx, top, s, left: restLeft, right: tip }
    }
    return { cx, top, s, left: restLeft, right: [cx + 38, top + 4] }
  }
  return { cx, top, s, left: restLeft, right: restRight }
}

/** A pincer: an arm from the shoulder and two curved fingers at the end. */
function Claw({ from, to, flip }: { from: [number, number]; to: [number, number]; flip: boolean }) {
  const [x0, y0] = from
  const [x1, y1] = to
  const dx = x1 - x0
  const dy = y1 - y0
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len
  const uy = dy / len
  // Perpendicular, for the arm's thickness and the fingers' spread.
  const px = -uy
  const py = ux
  const w = 4
  const arm = `M${x0 + px * w} ${y0 + py * w}L${x1 + px * 5} ${y1 + py * 5}L${x1 - px * 5} ${y1 - py * 5}L${x0 - px * w} ${y0 - py * w}Z`
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI
  return (
    <g className="od-onei__claw">
      <path d={arm} />
      <g transform={`translate(${x1} ${y1}) rotate(${angle}) scale(1 ${flip ? -1 : 1})`}>
        <path d="M-9 0C-9-11 5-16 15-10L21-3Q13-6 6 0Q12 5 19 2C16 11 4 14-5 8Q-9 5-9 0Z" />
        <path className="od-onei__armor-line" d="M-5-2Q-3-9 6-10" />
      </g>
    </g>
  )
}

/**
 * Onei: the mark's domed head and crest, with two great claws. Always the same
 * size, taller than the houses, never shown whole: the ground or the water
 * covers the rest.
 */
function Onei({ pose, titan }: { pose: OneiScene['pose']; titan: Titan }) {
  const { cx, top, s } = titan
  const head = `translate(${cx - 32 * s} ${top - 14 * s}) scale(${s})`
  const shoulderY = top + 26 * s
  return (
    <g className="od-onei__titan" data-pose={pose}>
      <Claw from={[cx - 14 * s, shoulderY]} to={titan.left} flip={false} />
      <Claw from={[cx + 14 * s, shoulderY]} to={titan.right} flip />
      <g transform={head}>
        <path
          className="od-onei__crest"
          d="M21 22L22.5 9L29 18.5ZM28.5 18L33 5.5L37.5 18ZM35 18.5L41.5 9L43 22Z"
        />
        <path
          className="od-onei__shell"
          d="M3 42C5 36 8 29 13 25Q20 17 32 17Q44 17 51 25C56 29 59 36 61 42L55 50 46 55Q32 62 18 55L9 50Z"
        />
        <path className="od-onei__face" d="M12 32Q19 27 32 27Q45 27 52 32L48 45Q32 55 16 45Z" />
        <path className="od-onei__armor-line" d="M8 41L14 46M56 41L50 46M15 27Q22 20 31 20" />
        {pose === 'rest' ? (
          <path className="od-onei__eyes" d="M19 34Q23.5 38.5 28 34M36 34Q40.5 38.5 45 34" />
        ) : (
          <g className="od-onei__eyes-open">
            <path d="M19 32Q23.5 29 28 33Q25 38 21 35ZM45 32Q40.5 29 36 33Q39 38 43 35Z" />
          </g>
        )}
        <path className="od-onei__grin" d="M22 40Q32 43 42 40L39 46 36 43 32 47 28 43 25 46Z" />
      </g>
    </g>
  )
}

function Props({ scene, titan }: { scene: OneiScene; titan: Titan }) {
  const { props } = scene
  // The spark rides on whichever claw is raised.
  const raised = titan.left[1] < titan.right[1] ? titan.left : titan.right
  const sparkAt: [number, number] =
    scene.pose === 'tend' || scene.pose === 'lift'
      ? [raised[0], raised[1] - 6]
      : [titan.cx, titan.top - 30]
  // Moths gather at the dark lamp while there is one, else near Onei.
  const dark = Array.from({ length: LAMP_COUNT[scene.place] }, (_, i) => i).find(
    (i) => !scene.lit.includes(i),
  )
  const mothAt: [number, number] =
    dark !== undefined
      ? [LAMP_X[scene.place][dark] - 12, lampBase(scene.place, dark) - 34]
      : [titan.cx - 20, titan.top - 20]
  return (
    <g className="od-onei__props">
      {props.includes('boat') ? (
        <path
          className="od-onei__prop"
          data-prop="boat"
          d="M250 128h26l-4 5h-18Z M262 128v-10l8 8Z"
        />
      ) : null}
      {props.includes('tram') ? (
        <g className="od-onei__prop" data-prop="tram">
          <rect x="246" y={GROUND - 14} width="34" height="12" rx="2" />
          <rect className="od-onei__window" x="250" y={GROUND - 11} width="6" height="5" />
          <rect className="od-onei__window" x="260" y={GROUND - 11} width="6" height="5" />
          <rect className="od-onei__window" x="270" y={GROUND - 11} width="6" height="5" />
        </g>
      ) : null}
      {props.includes('wick') ? (
        <g className="od-onei__prop" data-prop="wick">
          <circle cx="66" cy={GROUND - 13} r="2.4" />
          <path d={`M63.5 ${GROUND - 10}h5l1.5 10h-8Z`} />
        </g>
      ) : null}
      {props.includes('note') ? (
        <rect
          className="od-onei__note"
          data-prop="note"
          x="112"
          y={GROUND - 15}
          width="5"
          height="6"
        />
      ) : null}
      {props.includes('moths') ? (
        <g className="od-onei__moths" data-prop="moths">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <circle
              key={i}
              cx={mothAt[0] + ((i * 11) % 26)}
              cy={mothAt[1] + ((i * 7) % 16)}
              r="1"
            />
          ))}
        </g>
      ) : null}
      {props.includes('spark') ? (
        <circle
          className="od-onei__spark"
          data-prop="spark"
          cx={sparkAt[0]}
          cy={sparkAt[1]}
          r="2.6"
        />
      ) : null}
    </g>
  )
}

const WEATHER_WORDS: Record<OneiWeather, string> = {
  clear: '',
  rain: ' Rain is falling.',
  fog: ' Fog lies over the route.',
  snow: ' Snow is falling.',
}

/** Rain streaks, fog banks or snowflakes over the plate; positions are fixed, not random. */
function Weather({ weather, blurId }: { weather: OneiWeather; blurId: string }) {
  if (weather === 'rain') {
    return (
      <g className="od-onei__weather od-onei__rain" data-weather="rain">
        {Array.from({ length: 34 }, (_, i) => {
          const x = (i * 47 + 11) % (W + 20)
          const y = (i * 29) % (H - 20)
          return <path key={i} d={`M${x} ${y}l-3 9`} />
        })}
      </g>
    )
  }
  if (weather === 'snow') {
    return (
      <g className="od-onei__weather od-onei__snow" data-weather="snow">
        {Array.from({ length: 40 }, (_, i) => (
          <circle
            key={i}
            cx={(i * 53 + 7) % W}
            cy={(i * 31 + 5) % (H - 8)}
            r={i % 4 === 0 ? 1.4 : 0.9}
          />
        ))}
      </g>
    )
  }
  if (weather === 'fog') {
    return (
      <g className="od-onei__weather od-onei__fog" data-weather="fog" filter={`url(#${blurId})`}>
        <rect x="-20" y={GROUND - 26} width={W + 40} height="16" rx="8" />
        <rect x="40" y={GROUND - 8} width={W - 60} height="12" rx="6" />
        <rect x="-30" y={GROUND - 52} width="200" height="10" rx="5" />
      </g>
    )
  }
  return null
}

/** Dusk and before-dawn light: a low glow on the horizon under the overall tint. */
function Horizon({ light, gradientId }: { light: OneiLight; gradientId: string }) {
  if (light === 'night') return null
  return (
    <rect
      className="od-onei__horizon"
      x="0"
      y="40"
      width={W}
      height="82"
      fill={`url(#${gradientId})`}
    />
  )
}

export function OneiSceneView({
  scene,
  light = 'night',
  weather = 'clear',
  className,
}: {
  scene: OneiScene
  light?: OneiLight
  weather?: OneiWeather
  className?: string
}) {
  const label = `${PLACE_NAMES[scene.place]}. ${scene.caption}${WEATHER_WORDS[weather]}`
  const titan = titanFor(scene)
  const uid = useId().replace(/[^A-Za-z0-9_-]/g, '')
  const gradientId = `od-onei-horizon-${uid}`
  const blurId = `od-onei-blur-${uid}`
  return (
    <figure
      className={['od-onei', `od-onei--${light}`, `od-onei--${weather}`, className]
        .filter(Boolean)
        .join(' ')}
      data-scene={scene.id}
    >
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} focusable="false">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop className="od-onei__horizon-top" offset="0" />
            <stop className="od-onei__horizon-low" offset="1" />
          </linearGradient>
          <filter id={blurId} x="-10%" y="-50%" width="120%" height="200%">
            <feGaussianBlur stdDeviation="3" />
          </filter>
        </defs>
        <rect className="od-onei__sky" width={W} height={H} />
        <Horizon light={light} gradientId={gradientId} />
        {weather === 'clear' ? <Stars light={light} /> : null}
        <Backdrop place={scene.place} />
        <Onei pose={scene.pose} titan={titan} />
        <Foreground place={scene.place} />
        <Lamps place={scene.place} lit={scene.lit} />
        <Props scene={scene} titan={titan} />
        <Weather weather={weather} blurId={blurId} />
        <rect className="od-onei__light" width={W} height={H} />
      </svg>
      <figcaption aria-hidden="true">{scene.caption}</figcaption>
    </figure>
  )
}

/** Tonight's scene for the household (see oneiClock.ts and oneiWorld.ts). */
export function OneiTonight({ className }: { className?: string }) {
  const night = useOneiNight()
  const { scene, light, weather } = useMemo(
    () => currentScene(new Date(), undefined, night),
    [night],
  )
  return <OneiSceneView scene={scene} light={light} weather={weather} className={className} />
}
