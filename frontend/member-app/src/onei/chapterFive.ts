/**
 * Onei, chapter five: "The View from the Hill" (docs/dev/onei-story.md).
 *
 * The route climbs Observatory Hill, the one thing taller than Onei. The
 * observatory's great lamp is dark behind a clouded lens. Wick brings a cloth,
 * the moths polish the edges, and on night 16 the great lamp lights. From then
 * on it shines over every place of the city, a small light on the far hill,
 * and from the top Onei sees the far lighthouse standing dark.
 */
import type { OneiChapter, Row } from './story'

const MARKET: Row[] = [
  ['walk', 0.3, [], 'Dusk in Moss Market. The newest lamp is the tallest now.'],
  ['tend', 0.3, [], 'Onei tends the lamp that grew from the bare bed.'],
  ['rest', 0.5, ['wick'], 'Wick has a spyglass from a market stall. It is mostly a toy.'],
  ['walk', 0.6, ['note'], 'A note on a stall: “The hill’s great lamp has gone cloudy.”'],
  ['tend', 0.8, [], 'Onei trims a fern roof, glancing up at the hill.'],
  ['rest', 0.55, ['moths'], 'The moths leave the market early, heading uphill.'],
  ['walk', 0.45, ['wick'], 'Wick buys a soft cloth “for something very big.”'],
  ['tend', 0.2, [], 'Onei waters the grown lamps from the fountain.'],
  ['rest', 0.5, [], 'From the market, the observatory dome is a dark shape on the stars.'],
  ['walk', 0.35, ['note'], 'Wick’s note: “The lens is too high for ladders.”'],
  ['tend', 0.55, ['wick'], 'Wick ties the cloth to Onei’s claw with a careful knot.'],
  ['rest', 0.6, [], 'Onei looks up at the hill for a long time.'],
  ['walk', 0.5, [], 'Rain in the market. The fern roofs drip like clocks.'],
  ['tend', 0.45, ['moths'], 'The moths come down from the hill dusted with glass powder.'],
  ['rest', 0.5, ['wick'], 'Wick practices polishing on a market lamp. It squeaks.'],
  ['walk', 0.65, [], 'Onei sets off for the hill early tonight.'],
  ['rest', 0.55, ['wick', 'moths'], 'Everyone in the market looks up: the hill is shining.'],
  ['tend', 0.2, [], 'A new light shines down from the hill onto the stalls.'],
  ['walk', 0.4, ['note'], 'A note on a stall: “You can see the sea from up there.”'],
  ['rest', 0.5, [], 'The market keeps one lamp turned toward the hill now.'],
  ['tend', 0.8, ['wick'], 'Wick draws the whole route on a fern leaf.'],
  ['walk', 0.3, ['moths'], 'The moths fly between the market and the hill all evening.'],
  ['rest', 0.6, ['note'], 'A note: “Far out on the water, one lamp is dark.”'],
  ['tend', 0.45, [], 'Onei tends the market lamps, but its eyes are on the sea.'],
  ['walk', 0.5, ['wick'], 'Wick and Onei leave the market together, toward the hill.'],
]

const OBSERVATORY: Row[] = [
  ['walk', 0.3, [], 'The route climbs Observatory Hill, the one thing taller than Onei.'],
  ['rest', 0.4, [], 'At the top, the great lamp is dark. Its lens is clouded.'],
  ['tend', 0.2, [], 'Onei lights the lamps along the hill path.'],
  ['walk', 0.45, ['wick'], 'Wick climbs the hill path, puffing.'],
  ['tend', 0.6, [], 'Onei reaches for the great lamp. Its glass is gray with dust.'],
  ['rest', 0.45, ['note'], 'A note on the dome door: “Closed until the lens is clear.”'],
  ['walk', 0.35, ['moths'], 'The moths try the great lamp, but the clouded glass keeps them out.'],
  ['tend', 0.62, ['wick'], 'Wick rides up on Onei’s claw with the soft cloth.'],
  ['rest', 0.5, [], 'The cloth is too small. The lens is too big. Onei waits.'],
  ['lift', 0.45, [], 'Onei lifts the dome’s shutter to let the night air in.'],
  ['tend', 0.6, ['wick'], 'Onei polishes with the cloth tied to its claw. Wick directs.'],
  ['rest', 0.4, ['wick'], 'One clear patch on the lens. Starlight comes through it.'],
  ['walk', 0.3, [], 'Fog on the hill. The dome floats above it like an island.'],
  ['tend', 0.62, ['moths'], 'The moths polish the edges, where Onei’s claw cannot fit.'],
  ['rest', 0.45, ['note'], 'A note on the lens: “Almost.”'],
  [
    'tend',
    0.62,
    ['spark', 'wick'],
    'The lens is clear. The great lamp on the hill lights at last.',
  ],
  ['walk', 0.4, [], 'From the hilltop, Onei can see the whole route at once.'],
  ['rest', 0.45, ['wick'], 'Wick looks through the telescope and names every lamp below.'],
  ['tend', 0.2, [], 'Onei tends the path lamps. They look small from up here.'],
  ['rest', 0.5, ['moths'], 'The moths sleep in the warm dome.'],
  ['walk', 0.35, ['wick'], 'Wick points out to sea. Onei follows the finger.'],
  ['rest', 0.45, [], 'Far out where the causeway ends, a lighthouse stands dark.'],
  ['tend', 0.62, [], 'Onei turns the great lamp a little, toward the far lighthouse.'],
  ['rest', 0.4, ['note', 'wick'], 'Wick writes on the dome: “Someday.”'],
  [
    'rest',
    0.5,
    ['moths', 'wick'],
    'Midnight on the hill. The great lamp shines out over the city.',
  ],
]

const ARCHIVE: Row[] = [
  ['walk', 0.5, [], 'Before dawn the route comes down past the Archive Steps.'],
  ['tend', 0.2, [], 'Onei lights the lowest step lamp on the way down.'],
  ['rest', 0.55, ['wick'], 'Wick reads about the observatory in an old box of maps.'],
  ['walk', 0.3, ['note'], 'A note on the steps: “The great lamp was built to guide the boats.”'],
  ['tend', 0.68, [], 'The step lamp that was once missing still shines brightest.'],
  ['rest', 0.62, ['moths'], 'Gray dust drifts off the moths’ wings onto the steps.'],
  ['walk', 0.65, [], 'Onei carries a box of star charts down from the top step.'],
  ['rest', 0.5, ['wick'], 'Wick finds a drawing of the hill’s lamp, lit, long ago.'],
  ['tend', 0.45, [], 'Onei polishes the middle lamps, practicing for the lens.'],
  ['walk', 0.4, ['wick'], 'Wick yawns on every step down. There are many steps.'],
  ['rest', 0.55, [], 'Onei rests on the steps, the cloth still tied to its claw.'],
  ['tend', 0.85, [], 'Every step lamp is lit as the sky begins to gray.'],
  ['walk', 0.35, [], 'Snow on the Archive Steps. Onei leaves no footprints on them.'],
  ['rest', 0.62, ['note'], 'A note on a box: “Lens cleaning, chapter seven.” It is a book.'],
  ['walk', 0.3, ['moths'], 'The moths come down from the hill, tired and glittering.'],
  ['tend', 0.2, ['wick'], 'Wick shines the lowest lamp until it squeaks.'],
  ['rest', 0.5, ['wick'], 'Behind them, the great lamp on the hill lights the steps.'],
  ['walk', 0.6, [], 'Onei walks down slowly. The hill light follows it home.'],
  ['rest', 0.55, ['note'], 'A note on the steps: “The hill can see the sea again.”'],
  ['tend', 0.68, [], 'Onei tends the brightest lamp, then looks back at the hill.'],
  ['rest', 0.5, ['moths'], 'The moths make a slow ring around the step lamps.'],
  ['walk', 0.4, ['wick'], 'Wick tells the steps about the dark lighthouse.'],
  ['rest', 0.62, [], 'Onei thinks about the far lamp all the way down.'],
  ['tend', 0.45, [], 'Onei tends the middle lamps one more time before day.'],
  [
    'rest',
    0.55,
    ['wick', 'moths'],
    'Dawn. Above the steps, the hill’s great lamp is the last to fade.',
  ],
]

export const CHAPTER_FIVE: OneiChapter = {
  number: 5,
  title: 'The View from the Hill',
  places: ['market', 'observatory', 'archive'],
  rows: { market: MARKET, observatory: OBSERVATORY, archive: ARCHIVE },
  dark: [{ place: 'observatory', index: 4, fromNight: 0, relitNight: 15 }],
  marks: [{ mark: 'far-beacon', place: 'everywhere', night: 15 }],
}
