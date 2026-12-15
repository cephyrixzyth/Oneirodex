/**
 * Onei, chapter ten: "The Quiet Lighthouse" (docs/dev/onei-story.md).
 *
 * The last chapter. The long causeway out to the lighthouse has three dark
 * lamps, and the lighthouse itself is dark. Onei carries light-fruit from the
 * orchard and lights them one by one (nights 5, 10 and 15). Wick climbs the
 * stairs with the brightest fruit, and on night 20 Onei lifts it into the
 * lantern room: the lighthouse is lit, and its beam crosses every place of
 * the city from then on. Every lamp on the route is lit.
 */
import type { OneiChapter, Row } from './story'

const ORCHARD: Row[] = [
  ['walk', 0.3, [], 'Dusk on the Orchard Roofs. The trees are heavy with light again.'],
  ['tend', 0.2, [], 'Onei tends the fruit lamps, then fills a basket for the walk.'],
  ['rest', 0.5, ['wick'], 'Wick packs light-fruit in moss, one by one.'],
  [
    'walk',
    0.55,
    ['note'],
    'A note on a branch: “Three dark lamps on the causeway, and the lighthouse.”',
  ],
  ['tend', 0.62, [], 'Onei picks the ripest fruit from the highest branch.'],
  ['rest', 0.6, ['moths'], 'The moths ride along in the basket, warm and bright.'],
  ['walk', 0.4, ['wick'], 'Wick waves to the market on the way past: more fruit tomorrow.'],
  ['tend', 0.8, [], 'Onei tends the last tree on the roofs before setting out.'],
  ['rest', 0.5, [], 'From the roofs, the causeway is a dotted line of light, growing.'],
  ['walk', 0.35, ['note'], 'A note from the sea: “I can see your lamps coming closer.”'],
  ['tend', 0.3, ['wick'], 'Wick ties a ribbon on the basket for luck.'],
  ['rest', 0.55, [], 'Onei rests among the trees. Tomorrow, farther out.'],
  ['walk', 0.6, [], 'Rain on the roofs. The fruit lamps shine wet and bright.'],
  ['tend', 0.45, ['moths'], 'The moths carry a fruit each, as many as can fly.'],
  ['rest', 0.5, ['wick'], 'Wick counts the baskets: one for each lamp still dark.'],
  ['walk', 0.4, [], 'From the roofs, only the lighthouse is still dark.'],
  ['tend', 0.2, [], 'Onei picks the brightest fruit of all for the lighthouse.'],
  ['rest', 0.6, ['note'], 'A note on a branch: “Bring the tram bell, too.”'],
  [
    'walk',
    0.35,
    ['wick', 'moths'],
    'Everyone sets out early tonight. Even the trees lean seaward.',
  ],
  ['tend', 0.45, [], 'Onei tends the orchard with one eye on the sea.'],
  ['rest', 0.5, [], 'Far out at sea, a light turns. The lighthouse is lit.'],
  ['walk', 0.6, ['wick'], 'Wick dances across the rooftops in the lighthouse beam.'],
  ['tend', 0.2, ['moths'], 'The moths sleep in the trees, done with their longest flight.'],
  ['rest', 0.55, ['note'], 'A note from the sea: “Thank you. Every night, thank you.”'],
  [
    'rest',
    0.5,
    ['wick', 'moths'],
    'Dusk on the roofs. The beam passes over, and every fruit glows.',
  ],
]

const LIGHTHOUSE: Row[] = [
  ['walk', 0.25, [], 'The route runs out along the long causeway to the Quiet Lighthouse.'],
  ['rest', 0.5, [], 'Three causeway lamps are dark, and the lighthouse above them.'],
  ['walk', 0.2, [], 'Onei walks the causeway slowly. The water is calm on both sides.'],
  ['walk', 0.35, ['moths'], 'The moths fly ahead, carrying a fruit each.'],
  ['tend', 0.3, ['spark'], 'Onei sets light-fruit in a causeway lamp. It glows like dusk.'],
  ['rest', 0.4, ['wick'], 'Wick sits on the causeway, feet over the water, waiting.'],
  ['walk', 0.5, ['note'], 'A note in a bottle bumps the stones: “Not far now.”'],
  ['rest', 0.55, ['boat'], 'Paper boats line the causeway, lanterns in their folds.'],
  ['lift', 0.45, [], 'Onei steps over a gap in the old stones, lifting the basket high.'],
  ['tend', 0.4, ['moths', 'spark'], 'The next lamp takes its fruit and lights. Halfway.'],
  ['rest', 0.5, [], 'The lighthouse is close now: tall, quiet, and dark.'],
  ['walk', 0.6, ['wick'], 'Wick knocks on the lighthouse door. Someone small knocks back.'],
  ['rest', 0.55, ['note'], 'A note under the door: “The stairs are too long for me alone.”'],
  ['walk', 0.4, [], 'Fog on the causeway. The new lamps light the way through it.'],
  ['tend', 0.55, ['spark'], 'The last causeway lamp is lit. Only the lighthouse is dark.'],
  ['rest', 0.5, ['moths'], 'The moths climb the lighthouse stairs ahead of everyone.'],
  ['walk', 0.45, [], 'Far behind, the tram bell rings. The grove hums it all the way out.'],
  ['walk', 0.5, ['wick'], 'Wick climbs the lighthouse stairs with the brightest fruit.'],
  ['rest', 0.55, [], 'Onei waits at the foot of the tower, crest glowing for courage.'],
  [
    'tend',
    0.7,
    ['spark', 'moths'],
    'Onei lifts the fruit to the lantern room. The lighthouse is lit.',
  ],
  ['rest', 0.5, ['wick'], 'The far reader waves from the lantern room, small and very happy.'],
  ['walk', 0.45, ['boat'], 'Boats come out from the harbor to follow the beam.'],
  ['rest', 0.55, ['moths'], 'The moths settle on the warm glass of the lantern room.'],
  ['tend', 0.2, [], 'Onei tends every lamp on the causeway on the way back.'],
  [
    'rest',
    0.5,
    ['wick', 'moths'],
    'The whole route is lit, from the black-water stone to the lighthouse.',
  ],
]

const HARBOR: Row[] = [
  ['rise', 0.5, [], 'Before dawn the route ends where it began, at the black-water stone.'],
  ['tend', 0.2, [], 'Onei tends the harbor lamps. The grown lamp leans toward the sea.'],
  ['rest', 0.5, ['wick'], 'Wick falls asleep on the quay, basket empty.'],
  ['walk', 0.4, ['boat'], 'A boat brings back an empty basket from the causeway.'],
  ['rise', 0.55, [], 'Onei sinks low by the stone, tired and glad.'],
  ['tend', 0.75, [], 'Onei wipes salt from the last harbor lamp, as on the first night.'],
  ['rest', 0.5, ['moths'], 'The moths sleep on the grown lamp, wings folded.'],
  ['walk', 0.35, ['note'], 'A note on the post: “Two lamps and the lighthouse to go.”'],
  ['rise', 0.45, ['boat'], 'Paper boats come home empty, their lanterns spent.'],
  ['rest', 0.55, ['wick'], 'Wick counts the causeway lamps from the quay: three.'],
  ['tend', 0.2, [], 'Onei tends the first harbor lamp, the oldest on the route.'],
  ['rise', 0.6, [], 'The tide turns. Onei listens to the sea for a knock.'],
  ['rest', 0.5, ['note'], 'A note from the sea: “I heard you knock. I’m here.”'],
  ['walk', 0.3, [], 'Snow on the harbor. It melts on Onei’s warm shell.'],
  ['rise', 0.5, ['moths'], 'The moths come home from the causeway, wings dusted with salt.'],
  ['tend', 0.45, [], 'Onei looks out to sea. Only one light is missing now.'],
  ['rest', 0.55, ['wick'], 'Wick wraps the brightest fruit in moss for tomorrow.'],
  ['rise', 0.5, ['boat'], 'Boats are ready at dawn to carry everyone out to see.'],
  ['walk', 0.4, ['wick'], 'Wick can’t sleep. Onei can’t either.'],
  ['rise', 0.5, [], 'Far out, the lighthouse turns its first beam toward the harbor.'],
  [
    'rest',
    0.5,
    ['wick', 'moths'],
    'The beam crosses the harbor. Wick cheers. The boats ring their bells.',
  ],
  ['tend', 0.75, [], 'Onei tends the harbor lamps while the beam sweeps past.'],
  ['rise', 0.55, ['boat'], 'A boat brings a note from the lighthouse: “Every night now.”'],
  ['rest', 0.5, ['moths'], 'The moths sleep on the stone where Onei sleeps.'],
  [
    'rise',
    0.5,
    ['wick', 'moths'],
    'Dawn. Onei sinks beneath the black-water stone. Every lamp is lit.',
  ],
]

export const CHAPTER_TEN: OneiChapter = {
  number: 10,
  title: 'The Quiet Lighthouse',
  places: ['orchard', 'lighthouse', 'harbor'],
  rows: { orchard: ORCHARD, lighthouse: LIGHTHOUSE, harbor: HARBOR },
  dark: [
    { place: 'lighthouse', index: 1, fromNight: 0, relitNight: 4 },
    { place: 'lighthouse', index: 2, fromNight: 0, relitNight: 9 },
    { place: 'lighthouse', index: 3, fromNight: 0, relitNight: 14 },
    { place: 'lighthouse', index: 4, fromNight: 0, relitNight: 19 },
  ],
  marks: [{ mark: 'lighthouse-beam', place: 'everywhere', night: 19 }],
}
