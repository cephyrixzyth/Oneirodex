import type { ReactNode } from 'react'
import { LAMP_COUNT, type OneiMark, type OneiPlace, type OneiScene } from './story'

/**
 * The places of Onei's city, one plate each: a far skyline drawn behind
 * Onei, a foreground drawn over it (so Onei rises out of water or stands
 * behind the buildings), and where the route's lamps stand. Lasting changes
 * (marks) are drawn on the plate they belong to. Colors come from theme
 * tokens in OneiScene.css.
 */

export const W = 320
export const H = 150
export const GROUND = 122

/** Lamp x positions along each plate's route. */
export const LAMP_X: Record<OneiPlace, number[]> = {
  harbor: [40, 110, 210, 285],
  gate: [36, 92, 228, 284],
  archive: [52, 104, 156, 208, 260],
  arcade: [40, 100, 160, 220, 280],
  tramyard: [34, 104, 182, 262],
  market: [44, 112, 170, 236, 290],
  observatory: [30, 80, 130, 180, 257],
  tidal: [36, 96, 160, 224, 284],
  docks: [40, 100, 160, 220, 280],
  grove: [40, 100, 160, 220, 280],
  orchard: [44, 104, 164, 224, 284],
  lighthouse: [30, 90, 150, 210, 272],
}

/** Where a lamp's post meets the ground; archive lamps climb the steps. */
export function lampBase(place: OneiPlace, index: number): number {
  if (place === 'archive') return GROUND - 4 - index * 9
  // The hill path climbs; the last lamp is the great lamp on the dome.
  if (place === 'observatory') return [121, 117, 110, 100, 30][index]
  // The last lamp is the lighthouse's lantern room, the others line the causeway.
  if (place === 'lighthouse') return index === 4 ? 55 : GROUND - 3
  // Fruit lamps hang in rooftop trees.
  if (place === 'orchard') return ORCHARD_ROOF[index] + 4
  // Shelf lamps float just above the water.
  if (place === 'tidal') return GROUND - 3
  return GROUND
}

/** Roof heights under each orchard tree. */
const ORCHARD_ROOF = [GROUND - 12, GROUND - 20, GROUND - 8, GROUND - 22, GROUND - 14]

/** How much taller Onei stands on plates where the ground in front rises. */
export const STAND_TALLER: Partial<Record<OneiPlace, number>> = { archive: 18, observatory: 4 }

const FAR: Record<OneiPlace, string> = {
  harbor: 'M0 98h30v-14h18v8h22v-20h16v26h40v-12h20v12H320v24H0Z',
  gate: 'M0 100h20v-22h24v22h16v-34h22v34H238v-28h20v28h18v-18h20v18h24v22H0Z',
  archive: 'M0 96h40V70h30v26h170V64h34v32h46v26H0Z',
  arcade: 'M0 100h26v-18h30v18h20v-26h44v26h24v-14h40v14h22v-22h36v22h18v-12h60v34H0Z',
  tramyard: 'M0 102h36V84l18-9v9l18-9v9l18-9v27h52V86h26v16h44V76l22-8 22 8v26h64v20H0Z',
  market: 'M0 100q20-16 40 0q22-18 44 0h30q24-20 48 0h40q20-14 40 0q24-18 48 0h30v22H0Z',
  observatory: 'M0 104h28v-12h22v12h40v-18h24v18h50v18H0Z',
  tidal: 'M0 102h20V80h70v22h14V72l42-14 42 14v30h18V82h64v20h50v20H0Z',
  docks: 'M0 104h34v-10h26v10h30v-20l14-8 14 8v20h60v-12h34v12h50v-16h26v16h32v18H0Z',
  grove:
    'M0 106l14-30 14 30 10-22 12 22 16-36 16 36h30l14-28 14 28 12-20 12 20h40l16-34 16 34 10-24 12 24 14-30 14 30h20v16H0Z',
  orchard: 'M0 104h40v-14h30v14h24v-22h36v22h40v-10h30v10h36v-18h34v18h50v18H0Z',
  lighthouse: 'M0 106h26v-8h18v8h30v-12h22v12H320v16H0Z',
}

/** Far skyline, drawn behind Onei; once the hill's great lamp is lit it shows far off. */
export function Backdrop({ place, marks = [] }: { place: OneiPlace; marks?: OneiMark[] }) {
  const beacon = place !== 'observatory' && marks.includes('far-beacon')
  return (
    <>
      {beacon ? (
        <g className="od-onei__far-hill" data-mark="far-beacon">
          <path d="M262 104q26-40 58-46v46Z" />
          <rect x="290" y="47" width="14" height="10" rx="5" />
          <circle className="od-onei__glow" cx="297" cy="46" r="6" />
          <circle className="od-onei__far-light" cx="297" cy="46" r="1.8" />
        </g>
      ) : null}
      {place !== 'lighthouse' && marks.includes('lighthouse-beam') ? (
        <g className="od-onei__far-lighthouse" data-mark="lighthouse-beam">
          <path className="od-onei__beam" d="M16 80L170 50V68Z" />
          <path d="M12 104l2-24h4l2 24Z" />
          <circle className="od-onei__far-light" cx="16" cy="79" r="1.6" />
        </g>
      ) : null}
      <path className="od-onei__far" d={FAR[place]} />
      {place === 'docks' && marks.includes('docks-garland') ? (
        <g className="od-onei__garland" data-mark="docks-garland">
          <path className="od-onei__wire-line" d="M0 58Q80 76 160 62Q240 76 320 58" />
          {[20, 50, 80, 110, 140, 180, 210, 240, 270, 300].map((x, i) => (
            <rect
              key={x}
              data-hue={i % 5}
              x={x - 2}
              y={x < 160 ? 62 + ((x * 7) % 9) : 62 + (((320 - x) * 7) % 9)}
              width="4"
              height="5"
              rx="1.2"
            />
          ))}
        </g>
      ) : null}
    </>
  )
}

/** The lamp grown from the market's seed beside the stone (chapter four). */
function HarborSprout({ marks }: { marks: OneiMark[] }) {
  if (marks.includes('harbor-sprout')) {
    return (
      <g className="od-onei__grown" data-mark="harbor-sprout">
        <path className="od-onei__stalk" d="M250 118q-5-12 2-22t-1-14" />
        <path
          className="od-onei__leaf"
          d="M250 106q-10-2-12-10q9 1 12 10ZM252 100q8-4 13-1q-6 5-13 1Z"
        />
        <circle className="od-onei__glow" cx="251" cy="80" r="8" />
        <circle className="od-onei__grown-bulb" cx="251" cy="80" r="3.2" />
      </g>
    )
  }
  if (marks.includes('harbor-seedling')) {
    return (
      <g className="od-onei__grown" data-mark="harbor-seedling">
        <path className="od-onei__stalk" d="M250 118q-2-5 1-9" />
        <path className="od-onei__leaf" d="M251 111q-6-1-7-5q5 0 7 5ZM251 109q5-3 8-1q-4 3-8 1Z" />
      </g>
    )
  }
  return null
}

function Harbor({ scene }: { scene: OneiScene }) {
  return (
    <g className="od-onei__plate">
      <rect className="od-onei__water" x="0" y={GROUND} width={W} height={H - GROUND} />
      <path className="od-onei__stone" d="M128 123q30-10 64 0Z" />
      <HarborSprout marks={scene.marks} />
      <rect className="od-onei__ground" x="0" y={GROUND - 3} width="96" height="4" />
      <rect className="od-onei__ground" x="226" y={GROUND - 3} width="94" height="4" />
    </g>
  )
}

function Gate({ scene }: { scene: OneiScene }) {
  return (
    <g className="od-onei__plate">
      {scene.marks.includes('gate-wire') ? (
        <g className="od-onei__wire" data-mark="gate-wire">
          <path className="od-onei__pole" d="M20 122V78h2v44ZM298 122V78h2v44Z" />
          <path className="od-onei__wire-line" d="M21 80Q160 88 299 80" />
        </g>
      ) : null}
      <path className="od-onei__gate" d="M100 122V96h12v26ZM208 122V96h12v26ZM94 88h132v9H94Z" />
      <rect className="od-onei__ground" x="0" y={GROUND} width={W} height={H - GROUND} />
    </g>
  )
}

function Archive() {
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

/** Arcade Row: a cabinet beside each lamp; a dark lamp's cabinet is shuttered. */
function Arcade({ scene }: { scene: OneiScene }) {
  return (
    <g className="od-onei__plate">
      <rect className="od-onei__ground" x="0" y={GROUND} width={W} height={H - GROUND} />
      {LAMP_X.arcade.map((lx, i) => {
        const x = lx + 6
        const y = GROUND - 26
        const open = scene.lit.includes(i)
        return (
          <g key={i} className="od-onei__cabinet" data-cabinet={i}>
            <rect x={x} y={y} width="16" height="26" rx="2" />
            {open ? (
              <rect
                className="od-onei__screen"
                data-hue={i}
                x={x + 3}
                y={y + 4}
                width="10"
                height="8"
              />
            ) : (
              <path className="od-onei__shutter" d={`M${x + 2} ${y + 3}h12v11h-12Z`} />
            )}
            {open ? null : (
              <path
                className="od-onei__shutter-line"
                d={`M${x + 2} ${y + 6}h12M${x + 2} ${y + 9}h12M${x + 2} ${y + 12}h12`}
              />
            )}
          </g>
        )
      })}
    </g>
  )
}

/**
 * The Tram Yard: rails, the open shed on the right and the line's poles.
 * Until the wire is mended (mark tram-wire) its middle span hangs broken.
 */
function TramYard({ scene }: { scene: OneiScene }) {
  const mended = scene.marks.includes('tram-wire')
  const top = GROUND - 44
  return (
    <g className="od-onei__plate">
      <rect className="od-onei__ground" x="0" y={GROUND} width={W} height={H - GROUND} />
      <path className="od-onei__rail" d={`M0 ${GROUND + 6}H${W}M0 ${GROUND + 11}H${W}`} />
      <path className="od-onei__shed" d={`M238 ${GROUND}V${GROUND - 30}l26-8 26 8V${GROUND}`} />
      {scene.marks.includes('yard-mast') ? (
        <g className="od-onei__mast" data-mark="yard-mast">
          <path
            d={`M300 ${GROUND}L304 ${GROUND - 62}L308 ${GROUND}M301 ${GROUND - 24}h6M302 ${GROUND - 44}h4`}
          />
          <path
            className="od-onei__hum is-song"
            d={`M299 ${GROUND - 66}q5-5 10 0M296 ${GROUND - 69}q8-8 16 0`}
          />
        </g>
      ) : null}
      <path
        className="od-onei__pole"
        d={`M68 ${GROUND}V${top}h2V${GROUND}ZM146 ${GROUND}V${top}h2V${GROUND}ZM222 ${GROUND}V${top}h2V${GROUND}Z`}
      />
      {mended ? (
        <path
          className="od-onei__wire-line"
          data-mark="tram-wire"
          d={`M0 ${top + 2}Q34 ${top + 6} 69 ${top + 2}Q108 ${top + 6} 147 ${top + 2}Q185 ${top + 6} 223 ${top + 2}Q272 ${top + 6} ${W} ${top + 2}`}
        />
      ) : (
        <path
          className="od-onei__wire-line is-broken"
          d={`M0 ${top + 2}Q34 ${top + 6} 69 ${top + 2}Q108 ${top + 6} 147 ${top + 2}Q160 ${top + 14} 166 ${top + 30}M223 ${top + 2}Q206 ${top + 12} 200 ${top + 34}M223 ${top + 2}Q272 ${top + 6} ${W} ${top + 2}`}
        />
      )}
    </g>
  )
}

/**
 * Moss Market: stalls under fern roofs between the lamps. Its lamps are
 * grown, so their posts are stalks.
 */
function Market({ scene }: { scene: OneiScene }) {
  const stalls = [78, 141, 203, 263]
  return (
    <g className="od-onei__plate">
      <rect className="od-onei__ground" x="0" y={GROUND} width={W} height={H - GROUND} />
      {stalls.map((x) => (
        <g key={x} className="od-onei__stall">
          <rect x={x - 12} y={GROUND - 16} width="24" height="16" />
          <path
            className="od-onei__fern"
            d={`M${x - 17} ${GROUND - 15}q17-16 34 0q-8-4-17-4t-17 4Z`}
          />
        </g>
      ))}
      {scene.marks.includes('market-fruit') ? (
        <g className="od-onei__fruit-stall" data-mark="market-fruit">
          {[
            [256, 108],
            [262, 108],
            [268, 108],
            [259, 103],
            [265, 103],
          ].map(([cx, cy]) => (
            <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="2.6" />
          ))}
        </g>
      ) : null}
    </g>
  )
}

/**
 * Observatory Hill: a path climbing to the dome, the one thing taller than
 * Onei. The great lamp stands on the dome (lamp 4).
 */
function Observatory() {
  return (
    <g className="od-onei__plate">
      <path
        className="od-onei__hill"
        d={`M0 ${H}V122L80 118Q150 112 190 98Q215 88 230 84L${W} 80V${H}Z`}
      />
      <path className="od-onei__dome" d="M222 88V62h70v26ZM225 62a32 32 0 0 1 64 0Z" />
      <path className="od-onei__dome-slit" d="M254 32h6v30h-6Z" />
    </g>
  )
}

/**
 * The Tidal Library at high tide: water to the doors, a floating shelf under
 * each lamp, and the causeway: sunk under the waves until Onei raises a new
 * one (mark tidal-causeway).
 */
function Tidal({ scene }: { scene: OneiScene }) {
  const raised = scene.marks.includes('tidal-causeway')
  return (
    <g className="od-onei__plate">
      <rect className="od-onei__water" x="0" y={GROUND} width={W} height={H - GROUND} />
      {raised ? (
        <path
          className="od-onei__causeway"
          data-mark="tidal-causeway"
          d={`M0 ${GROUND + 2}h${W}v7h-14q-12-6-24 0h-40q-12-6-24 0h-40q-12-6-24 0h-40q-12-6-24 0h-40q-12-6-24 0H0Z`}
        />
      ) : (
        <path className="od-onei__sunk" d={`M0 ${GROUND + 9}h${W}`} />
      )}
      {LAMP_X.tidal.map((x, i) =>
        scene.lit.includes(i) ? (
          <rect
            key={x}
            className="od-onei__shelf"
            x={x - 10}
            y={GROUND - 4}
            width="20"
            height="5"
            rx="1"
          />
        ) : null,
      )}
    </g>
  )
}

/**
 * The Paper Docks: piers over the water. The garland (docks-garland) hangs
 * behind Onei, in the backdrop.
 */
function Docks() {
  return (
    <g className="od-onei__plate">
      <rect className="od-onei__water" x="0" y={GROUND} width={W} height={H - GROUND} />
      <path
        className="od-onei__pier"
        d={`M0 ${GROUND - 3}h${W}v4H0ZM30 ${GROUND}v10h3v-10ZM130 ${GROUND}v10h3v-10ZM190 ${GROUND}v10h3v-10ZM300 ${GROUND}v10h3v-10Z`}
      />
    </g>
  )
}

/**
 * Signal Grove: a radio mast beside each lamp, among pines. A mast hums (arcs
 * at its tip) while its lamp is lit; once the grove sings with the tram bell
 * (grove-song) the hum is wider.
 */
function Grove({ scene }: { scene: OneiScene }) {
  const song = scene.marks.includes('grove-song')
  return (
    <g className="od-onei__plate">
      <rect className="od-onei__ground" x="0" y={GROUND} width={W} height={H - GROUND} />
      {[70, 190, 250].map((x) => (
        <path key={x} className="od-onei__pine" d={`M${x} ${GROUND}l-9 0 9-26 9 26Z`} />
      ))}
      {LAMP_X.grove.map((lx, i) => {
        const x = lx + 12
        const top = GROUND - 58
        return (
          <g key={i} className="od-onei__mast" data-mast={i}>
            <path
              d={`M${x - 3} ${GROUND}L${x} ${top}L${x + 3} ${GROUND}M${x - 2} ${GROUND - 20}h4M${x - 1} ${GROUND - 40}h2`}
            />
            {scene.lit.includes(i) ? (
              <path
                className={song ? 'od-onei__hum is-song' : 'od-onei__hum'}
                d={
                  song
                    ? `M${x - 5} ${top - 3}q5-5 10 0M${x - 8} ${top - 6}q8-8 16 0M${x - 11} ${top - 9}q11-11 22 0`
                    : `M${x - 4} ${top - 3}q4-4 8 0M${x - 7} ${top - 6}q7-7 14 0`
                }
              />
            ) : null}
          </g>
        )
      })}
    </g>
  )
}

/**
 * The Orchard Roofs: flat roofs at different heights, a fruit tree on each,
 * and the lamps hang in the canopies like fruit (no posts).
 */
function Orchard() {
  return (
    <g className="od-onei__plate">
      <rect className="od-onei__ground" x="0" y={GROUND} width={W} height={H - GROUND} />
      {LAMP_X.orchard.map((x, i) => {
        const roof = ORCHARD_ROOF[i]
        return (
          <g key={x} className="od-onei__roof-tree">
            <rect className="od-onei__roof" x={x - 26} y={roof} width="52" height={H - roof} />
            <path className="od-onei__trunk" d={`M${x - 1} ${roof}v-10h2v10Z`} />
            <circle className="od-onei__canopy" cx={x} cy={roof - 20} r="13" />
          </g>
        )
      })}
    </g>
  )
}

/**
 * The Quiet Lighthouse: the long causeway over the water and the tower at its
 * end. Its lantern room is lamp 4; once lit (lighthouse-beam) a beam reaches
 * out from it.
 */
function Lighthouse({ scene }: { scene: OneiScene }) {
  const beam = scene.marks.includes('lighthouse-beam')
  return (
    <g className="od-onei__plate">
      {beam ? (
        <path className="od-onei__beam" data-mark="lighthouse-beam" d="M266 33L120 8V40Z" />
      ) : null}
      <rect className="od-onei__water" x="0" y={GROUND} width={W} height={H - GROUND} />
      <path
        className="od-onei__causeway"
        d={`M0 ${GROUND - 3}h${W}v6h-16q-10-5-20 0h-40q-10-5-20 0h-40q-10-5-20 0h-40q-10-5-20 0h-40q-10-5-20 0H0Z`}
      />
      <path className="od-onei__tower" d={`M260 ${GROUND - 3}L264 40h16l4 ${GROUND - 43}Z`} />
      <path className="od-onei__tower-band" d="M262 70h20v6h-20ZM263 96h18v6h-18Z" />
      <path className="od-onei__lantern-room" d="M263 40V28h18v12ZM261 28l11-7 11 7Z" />
    </g>
  )
}

const FRONT: Record<OneiPlace, (scene: OneiScene) => ReactNode> = {
  harbor: (scene) => <Harbor scene={scene} />,
  gate: (scene) => <Gate scene={scene} />,
  archive: () => <Archive />,
  arcade: (scene) => <Arcade scene={scene} />,
  tramyard: (scene) => <TramYard scene={scene} />,
  market: (scene) => <Market scene={scene} />,
  observatory: () => <Observatory />,
  tidal: (scene) => <Tidal scene={scene} />,
  docks: () => <Docks />,
  grove: (scene) => <Grove scene={scene} />,
  orchard: () => <Orchard />,
  lighthouse: (scene) => <Lighthouse scene={scene} />,
}

/** The place's foreground, drawn over Onei. */
export function Foreground({ scene }: { scene: OneiScene }) {
  return <>{FRONT[scene.place](scene)}</>
}

/**
 * A lamp's color, when it is not the plain warm light: the Row's lamps take
 * the colors of their cabinets, and Wick's glass colors one gate lamp.
 */
export function lampHue(scene: OneiScene, index: number): number | null {
  if (scene.place === 'arcade') return index
  if (scene.place === 'gate' && index === 3 && scene.marks.includes('gate-glass')) return 2
  return null
}

export function Lamps({ scene }: { scene: OneiScene }) {
  const { place, lit } = scene
  // Before the last shutter opens, the Row's lamps flicker.
  const flicker = place === 'arcade' && !scene.marks.includes('arcade-steady')
  return (
    <g className="od-onei__lamps">
      {Array.from({ length: LAMP_COUNT[place] }, (_, i) => {
        const x = LAMP_X[place][i]
        const base = lampBase(place, i)
        const on = lit.includes(i)
        // A shelf lamp that drifted away is simply not there.
        if (!on && place === 'tidal') return null
        const hue = on ? lampHue(scene, i) : null
        const classes = [
          'od-onei__lamp',
          on ? 'is-lit' : 'is-dark',
          on && flicker ? 'is-flicker' : '',
          place === 'market' ? 'is-grown' : '',
          place === 'orchard' ? 'is-fruit' : '',
        ]
        return (
          <g
            key={i}
            className={classes.filter(Boolean).join(' ')}
            data-lamp={i}
            data-hue={hue ?? undefined}
          >
            {on ? <circle className="od-onei__glow" cx={x} cy={base - 22} r="9" /> : null}
            {place === 'lighthouse' && i === 4 ? null : place === 'orchard' ? (
              <path className="od-onei__stem" d={`M${x} ${base - 25}v-4`} />
            ) : (
              <rect className="od-onei__post" x={x - 0.8} y={base - 20} width="1.6" height="20" />
            )}
            {place === 'docks' ? (
              // Paper lanterns on the docks.
              <rect className="od-onei__bulb" x={x - 3} y={base - 26} width="6" height="8" rx="2" />
            ) : (
              <circle className="od-onei__bulb" cx={x} cy={base - 22} r="2.6" />
            )}
          </g>
        )
      })}
    </g>
  )
}
