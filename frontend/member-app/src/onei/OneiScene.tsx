import { useMemo } from 'react'
import { LAMP_COUNT, PLACE_NAMES, type OneiPlace, type OneiScene } from './chapterOne'
import { currentScene, type OneiLight } from './oneiClock'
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
  const f = flip ? -1 : 1
  const arm = `M${x0 + px * w} ${y0 + py * w}L${x1 + px * 2.5} ${y1 + py * 2.5}L${x1 - px * 2.5} ${y1 - py * 2.5}L${x0 - px * w} ${y0 - py * w}Z`
  const tipA = [x1 + ux * 12 + px * 6 * f, y1 + uy * 12 + py * 6 * f]
  const tipB = [x1 + ux * 10 - px * 5 * f, y1 + uy * 10 - py * 5 * f]
  const fingers = `M${x1 + px * 4} ${y1 + py * 4}Q${x1 + ux * 8 + px * 9 * f} ${y1 + uy * 8 + py * 9 * f} ${tipA[0]} ${tipA[1]}L${x1 + ux * 4} ${y1 + uy * 4}Z M${x1 - px * 4} ${y1 - py * 4}Q${x1 + ux * 7 - px * 7 * f} ${y1 + uy * 7 - py * 7 * f} ${tipB[0]} ${tipB[1]}L${x1 + ux * 3} ${y1 + uy * 3}Z`
  return (
    <g className="od-onei__claw">
      <path d={arm} />
      <path d={fingers} />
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
        <path className="od-onei__shell" d="M13 90V36C13 24 21 17 32 17C43 17 51 24 51 36V90Z" />
        {pose === 'rest' ? (
          <path className="od-onei__eyes" d="M19 34Q23.5 38.5 28 34M36 34Q40.5 38.5 45 34" />
        ) : (
          <g className="od-onei__eyes-open">
            <circle cx="23.5" cy="34" r="2.2" />
            <circle cx="40.5" cy="34" r="2.2" />
          </g>
        )}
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

export function OneiSceneView({
  scene,
  light = 'night',
  className,
}: {
  scene: OneiScene
  light?: OneiLight
  className?: string
}) {
  const label = `${PLACE_NAMES[scene.place]}. ${scene.caption}`
  const titan = titanFor(scene)
  return (
    <figure
      className={['od-onei', `od-onei--${light}`, className].filter(Boolean).join(' ')}
      data-scene={scene.id}
    >
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} focusable="false">
        <rect className="od-onei__sky" width={W} height={H} />
        <Stars light={light} />
        <Backdrop place={scene.place} />
        <Onei pose={scene.pose} titan={titan} />
        <Foreground place={scene.place} />
        <Lamps place={scene.place} lit={scene.lit} />
        <Props scene={scene} titan={titan} />
        <rect className="od-onei__light" width={W} height={H} />
      </svg>
      <figcaption aria-hidden="true">{scene.caption}</figcaption>
    </figure>
  )
}

/** Tonight's scene for this browser (phase 1 pacing; see oneiClock.ts). */
export function OneiTonight({ className }: { className?: string }) {
  const { scene, light } = useMemo(() => currentScene(), [])
  return <OneiSceneView scene={scene} light={light} className={className} />
}
