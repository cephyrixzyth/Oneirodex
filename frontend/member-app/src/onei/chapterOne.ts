/**
 * Onei, chapter one: "The Missing Lamp" (docs/dev/onei-story.md).
 *
 * Twenty-five nights; each night Onei walks the route through three places,
 * so the chapter is 75 authored scene records. A record is data, not a
 * picture: the renderer composes the place's plate, the lamps, Onei and the
 * residents from it. Lamps are the world's memory: the dark lamp on Archive
 * Steps stays dark until night 18, and once relit it stays lit.
 */

export type OneiPlace = 'harbor' | 'gate' | 'archive'
export type OneiPose = 'rise' | 'walk' | 'tend' | 'rest' | 'lift'
export type OneiProp = 'tram' | 'wick' | 'note' | 'moths' | 'boat' | 'spark'

export interface OneiScene {
  id: string
  chapter: 1
  night: number
  place: OneiPlace
  pose: OneiPose
  /** Onei's position across the plate, 0 (left) to 1 (right). */
  x: number
  props: OneiProp[]
  /** Lamps lit on this plate, by index along the route. */
  lit: number[]
  caption: string
}

export const PLACE_NAMES: Record<OneiPlace, string> = {
  harbor: 'Black-water Harbor',
  gate: 'Launch Gate',
  archive: 'Archive Steps',
}

/** Lamps per plate; the top lamp on the Archive Steps is the missing one. */
export const LAMP_COUNT: Record<OneiPlace, number> = { harbor: 4, gate: 4, archive: 5 }
export const MISSING_LAMP = { place: 'archive' as OneiPlace, index: 4, relitNight: 18 }

type Row = [pose: OneiPose, x: number, props: OneiProp[], caption: string]

// One row per night, in order. Captions are short on purpose: one line under
// the scene and one line for a screen reader.
const HARBOR: Row[] = [
  ['rise', 0.5, [], 'Onei rises from beneath the black-water stone.'],
  ['rise', 0.45, ['boat'], 'A night boat waits for Onei to pass.'],
  ['walk', 0.35, [], 'Onei steps onto the first causeway.'],
  ['tend', 0.2, [], 'The first harbor lamp takes its light from Onei’s claw.'],
  ['rise', 0.6, ['boat'], 'The tide is high; Onei waits for the water to settle.'],
  ['walk', 0.5, ['wick'], 'Wick waves from the quay. Onei lowers its crest in greeting.'],
  ['tend', 0.75, [], 'Salt has dimmed the last harbor lamp. Onei wipes the glass.'],
  ['rise', 0.4, [], 'Fog on the water. The lamps find Onei before the moon does.'],
  ['walk', 0.3, ['boat'], 'Onei carries a drifting boat back to its mooring.'],
  ['tend', 0.45, ['wick'], 'Wick holds the ladder steady while Onei tends a lamp.'],
  ['rise', 0.55, [], 'Onei surfaces slowly, careful of the moored boats.'],
  ['walk', 0.65, ['note'], 'A paper note is tied to the harbor post: “The steps are dark.”'],
  ['rest', 0.5, [], 'Onei reads the note for a long time.'],
  ['walk', 0.35, ['moths'], 'A cloud of moths gathers around the harbor lamps.'],
  ['tend', 0.2, ['moths'], 'Onei lets the moths take a little light from each lamp.'],
  ['rise', 0.5, ['boat', 'wick'], 'Wick rows out to watch Onei rise.'],
  ['walk', 0.45, ['moths'], 'The moths follow Onei inland, glowing.'],
  ['rest', 0.6, [], 'Onei pauses at the stone, listening to the city.'],
  ['rise', 0.5, ['spark'], 'Tonight the harbor lamps burn a little brighter.'],
  ['walk', 0.3, ['wick'], 'Wick runs ahead along the quay, laughing.'],
  ['tend', 0.75, [], 'Every harbor lamp is lit before the bells.'],
  ['rise', 0.55, ['boat'], 'Boats line up to see Onei off.'],
  ['walk', 0.4, ['note'], 'A new note on the post: “Thank you.”'],
  ['rest', 0.5, ['wick'], 'Onei and Wick watch the water before the walk begins.'],
  ['rise', 0.5, ['moths'], 'The moths have made the harbor their home.'],
]

const GATE: Row[] = [
  ['lift', 0.5, [], 'Onei lifts the launch gate with both claws. The city opens.'],
  ['lift', 0.5, ['tram'], 'The last tram waits for the gate, bell ringing.'],
  ['walk', 0.7, ['tram'], 'The Tram Keeper rings the bell as Onei passes.'],
  ['tend', 0.25, [], 'The gate lamps are lit from left to right.'],
  ['lift', 0.5, [], 'The gate sticks tonight. Onei lifts it gently, twice.'],
  ['walk', 0.35, ['wick'], 'Wick slips through the gate behind Onei.'],
  ['tend', 0.8, ['tram'], 'Onei lights the lamp above the tram stop.'],
  ['rest', 0.5, [], 'Onei rests its claws on the gate posts.'],
  ['lift', 0.5, ['tram'], 'The tram rolls through under Onei’s raised claws.'],
  ['walk', 0.6, ['note'], 'Wick’s note is pinned to the gate: “Follow the steps.”'],
  ['tend', 0.3, [], 'Onei checks every gate lamp twice.'],
  ['walk', 0.7, ['wick'], 'Wick points toward the dark steps beyond the gate.'],
  ['rest', 0.5, ['tram'], 'The Tram Keeper waits with Onei for the late riders.'],
  ['walk', 0.4, ['moths'], 'The moths pass through the gate in a bright ribbon.'],
  ['lift', 0.5, ['moths'], 'Onei holds the gate high so the moths can pass.'],
  ['walk', 0.65, ['tram', 'wick'], 'Wick rides the tram beside Onei.'],
  ['tend', 0.2, ['moths'], 'A moth lands on Onei’s claw, carrying a spark.'],
  ['walk', 0.5, ['spark'], 'Onei carries the spark carefully toward the steps.'],
  ['lift', 0.5, [], 'The gate opens wider tonight.'],
  ['walk', 0.3, ['tram'], 'The tram bell rings three times: good news.'],
  ['tend', 0.75, ['wick'], 'Wick hangs a ribbon on the lamp Onei just lit.'],
  ['rest', 0.5, ['tram'], 'The Tram Keeper offers Onei a cup far too small for it.'],
  ['lift', 0.5, ['moths'], 'Moths circle the open gate like a crown.'],
  ['walk', 0.55, ['note', 'wick'], 'Wick leaves a new note: “See you tomorrow night.”'],
  ['lift', 0.5, ['tram', 'wick'], 'The whole route is open. Onei lifts the gate.'],
]

const ARCHIVE: Row[] = [
  ['walk', 0.3, [], 'The route climbs the Archive Steps.'],
  ['tend', 0.2, [], 'Onei lights the lowest step lamp.'],
  ['walk', 0.5, [], 'One lamp on the steps is dark. The route bends around it.'],
  ['rest', 0.62, [], 'Onei looks at the dark lamp for a long moment.'],
  ['walk', 0.2, [], 'Onei takes the long way over the rooftops.'],
  ['tend', 0.45, ['wick'], 'Wick watches from the steps as Onei tends the middle lamps.'],
  ['walk', 0.45, ['note'], 'A note is tied to the dark lamp: “It used to be my favorite.”'],
  ['tend', 0.68, [], 'Onei tries to light the dark lamp. It will not take.'],
  ['rest', 0.5, ['wick'], 'Wick sits beside Onei on the steps.'],
  ['walk', 0.3, [], 'The detour is longer every night.'],
  ['tend', 0.2, ['note'], 'Wick leaves another note: “Maybe it needs a different light.”'],
  ['walk', 0.65, [], 'Onei searches the shelves for anything that glows.'],
  ['rest', 0.55, [], 'The steps are quiet. Onei waits.'],
  ['walk', 0.4, ['moths'], 'The moths arrive at the Archive Steps.'],
  ['tend', 0.62, ['moths'], 'The moths gather around the dark lamp.'],
  ['rest', 0.62, ['moths', 'wick'], 'Wick holds very still while the moths work.'],
  ['rest', 0.62, ['moths'], 'A faint glow inside the dark lamp.'],
  ['tend', 0.68, ['spark'], 'Onei brings the spark from the gate to the dark lamp.'],
  ['tend', 0.68, ['spark', 'wick'], 'The missing lamp is lit again.'],
  ['walk', 0.5, ['wick'], 'The route runs straight up the steps once more.'],
  ['tend', 0.85, [], 'Every lamp on the Archive Steps is lit.'],
  ['rest', 0.55, ['note'], 'A note on the relit lamp: “Welcome back.”'],
  ['walk', 0.3, ['moths'], 'The moths keep the relit lamp company.'],
  ['rest', 0.5, ['wick'], 'Wick reads aloud on the steps while Onei listens.'],
  ['rest', 0.55, ['moths', 'wick'], 'The lamp that was missing is the brightest on the steps.'],
]

function allLit(place: OneiPlace): number[] {
  return Array.from({ length: LAMP_COUNT[place] }, (_, i) => i)
}

function litFor(place: OneiPlace, night: number): number[] {
  const lamps = allLit(place)
  if (place === MISSING_LAMP.place && night < MISSING_LAMP.relitNight) {
    return lamps.filter((i) => i !== MISSING_LAMP.index)
  }
  return lamps
}

function build(place: OneiPlace, rows: Row[]): OneiScene[] {
  return rows.map(([pose, x, props, caption], night) => ({
    id: `c1-${place}-${String(night + 1).padStart(2, '0')}`,
    chapter: 1,
    night,
    place,
    pose,
    x,
    props,
    lit: litFor(place, night),
    caption,
  }))
}

export const CHAPTER_ONE_NIGHTS = 25

export const CHAPTER_ONE: OneiScene[] = [
  ...build('harbor', HARBOR),
  ...build('gate', GATE),
  ...build('archive', ARCHIVE),
]

/** The record for one night and place; nights past the chapter hold the last one. */
export function sceneFor(night: number, place: OneiPlace): OneiScene {
  const n = Math.max(0, Math.min(CHAPTER_ONE_NIGHTS - 1, Math.floor(night)))
  return CHAPTER_ONE.find((scene) => scene.place === place && scene.night === n)!
}
