/**
 * Onei, chapter nine: "Fruit of Light" (docs/dev/onei-story.md).
 *
 * On the Orchard Roofs the lamps grow like fruit on rooftop trees. Two are
 * still green; they ripen on nights 10 and 17, and between them Onei holds
 * the branches through a storm so no lamp falls. Wick gathers the fallen
 * light-fruit, and from night 20 Moss Market keeps it on a stall of its own,
 * saved for the long walk to the dark lighthouse.
 */
import type { OneiChapter, Row } from './story'

const GROVE: Row[] = [
  ['walk', 0.3, [], 'Dusk in Signal Grove. The masts hum the tram bell’s tune.'],
  ['tend', 0.2, [], 'Onei tends the grove lamps. Each one hums a little hello.'],
  ['rest', 0.5, ['wick'], 'Wick climbs a pine to see the rooftops beyond the grove.'],
  ['walk', 0.55, ['note'], 'A note on a mast: “The orchard fruit is ripening. Come see.”'],
  ['tend', 0.45, [], 'Onei tends the mast that was once silent. It sings the loudest now.'],
  ['rest', 0.6, ['moths'], 'The moths leave the grove early, smelling something sweet.'],
  ['walk', 0.4, [], 'Beyond the pines, the Orchard Roofs glow faintly.'],
  ['tend', 0.8, ['wick'], 'Wick weaves a basket from pine twigs as they walk.'],
  ['rest', 0.5, [], 'The hum carries a reply from the sea: short, then long.'],
  ['walk', 0.35, ['note'], 'A note from the sea, passed along the masts: “Still dark here.”'],
  ['tend', 0.3, [], 'Onei tends the grove lamps quickly. The orchard is waiting.'],
  ['rest', 0.55, ['wick'], 'Wick shows Onei the basket. It is nearly as big as Wick.'],
  ['walk', 0.6, [], 'Wind in the pines tonight. The masts sway and keep singing.'],
  ['tend', 0.2, ['moths'], 'The moths come back from the orchard, glowing like fruit.'],
  ['rest', 0.5, [], 'Onei listens to the wind. A storm is coming.'],
  ['walk', 0.45, [], 'Rain in the grove. The hum is soft and steady through it.'],
  ['tend', 0.8, [], 'Onei checks every mast after the storm. All stand.'],
  ['rest', 0.6, ['note'], 'A note on a pine: “The orchard held. The fruit is ripe.”'],
  ['walk', 0.35, ['wick'], 'Wick hurries ahead with the empty basket.'],
  ['tend', 0.45, ['moths'], 'The moths fly ahead to the orchard to light the way.'],
  ['rest', 0.5, [], 'The grove hums low, the way it does before good news.'],
  ['walk', 0.6, ['wick'], 'Wick comes back from the market grinning, basket empty again.'],
  ['tend', 0.2, [], 'Onei tends the grove lamps, then looks toward the sea.'],
  ['rest', 0.55, ['note'], 'A note on a mast: “Soon,” in Wick’s writing.'],
  ['walk', 0.4, ['moths', 'wick'], 'Dusk in the grove. The whole city seems to hum: soon.'],
]

const ORCHARD: Row[] = [
  ['walk', 0.3, [], 'The route crosses the Orchard Roofs, where lamps grow like fruit.'],
  ['rest', 0.5, [], 'Two fruit lamps are still green. They give no light yet.'],
  ['tend', 0.2, [], 'Onei tends a ripe lamp. It is warm as an apricot.'],
  ['walk', 0.55, ['wick'], 'Wick hops from roof to roof under the glowing branches.'],
  ['tend', 0.45, [], 'Onei turns a green lamp to face the moon.'],
  ['rest', 0.6, ['moths'], 'The moths sleep among the leaves, close to the green fruit.'],
  ['walk', 0.4, ['note'], 'A note on a branch: “Ripe light keeps for a long walk.”'],
  ['tend', 0.3, ['wick'], 'Wick polishes a green lamp with a sleeve. Still green.'],
  ['rest', 0.5, [], 'Onei waits under the trees. Ripening cannot be hurried.'],
  [
    'tend',
    0.55,
    ['moths', 'spark'],
    'A green lamp blushes and begins to glow. The first one is ripe.',
  ],
  ['walk', 0.65, [], 'Wind across the roofs. The fruit lamps swing on their branches.'],
  ['lift', 0.5, [], 'Onei holds two branches still with its claws so no lamp falls.'],
  ['rest', 0.55, ['wick'], 'Wick ties the last green lamp’s stem with string, just in case.'],
  ['walk', 0.3, [], 'Fog on the rooftops. The ripe lamps glow through it like embers.'],
  ['tend', 0.62, ['moths'], 'The moths keep the last green lamp warm.'],
  ['rest', 0.5, [], 'The storm passes. Not one lamp fell.'],
  ['tend', 0.62, ['spark', 'wick'], 'The last green lamp ripens. The whole orchard glows.'],
  ['walk', 0.45, ['wick'], 'Wick fills the pine basket with fallen light-fruit.'],
  ['rest', 0.55, ['moths'], 'The moths help: one fallen fruit each.'],
  ['tend', 0.8, [], 'Onei picks only the ripe fruit from the highest branches.'],
  ['walk', 0.35, ['wick'], 'Wick carries the full basket toward the market for safekeeping.'],
  ['rest', 0.5, ['note'], 'A note on a branch: “Thank you for holding on in the storm.”'],
  ['tend', 0.2, [], 'Onei tends the orchard. The trees are already budding again.'],
  ['walk', 0.6, ['moths'], 'The moths dance over the rooftops, full of fruit-light.'],
  ['rest', 0.5, ['wick', 'moths'], 'Midnight on the Orchard Roofs. Every branch hangs with light.'],
]

const MARKET: Row[] = [
  ['walk', 0.3, [], 'Before dawn the route comes home through Moss Market.'],
  ['tend', 0.3, [], 'The bed that was once bare is the brightest in the market.'],
  ['rest', 0.5, ['wick'], 'Wick asks at a stall how to keep light-fruit fresh.'],
  ['walk', 0.55, ['note'], 'A note on a stall: “Light-fruit keeps in moss and shade.”'],
  ['tend', 0.8, [], 'Onei trims a fern roof to make room for something new.'],
  ['rest', 0.6, ['moths'], 'The moths sleep on the stalls, dreaming of the orchard.'],
  ['walk', 0.4, [], 'The market is quiet before dawn. Onei walks softly.'],
  ['tend', 0.2, ['wick'], 'Wick clears an empty stall at the end of the row.'],
  ['rest', 0.5, [], 'Onei rests among the stalls, listening for the grove.'],
  ['walk', 0.35, ['moths'], 'The moths bring a single ripe fruit to the market. A start.'],
  ['tend', 0.45, [], 'Onei waters the grown lamps on the way through.'],
  ['rest', 0.55, ['note'], 'A note on the empty stall: “Reserved for the long walk.”'],
  ['walk', 0.6, [], 'Snow on the fern roofs. The grown lamps melt little circles in it.'],
  ['tend', 0.3, ['wick'], 'Wick lines the empty stall with soft moss.'],
  ['rest', 0.5, [], 'Onei watches the sky. The wind has dropped.'],
  ['walk', 0.45, ['moths'], 'The moths report: the orchard held through the storm.'],
  ['tend', 0.8, [], 'Onei tends the market lamps as the stalls open.'],
  ['rest', 0.6, ['wick'], 'Wick yawns over a handful of fallen fruit-light.'],
  ['walk', 0.35, ['wick'], 'Wick arrives with the full basket, staggering a little.'],
  ['tend', 0.45, ['wick'], 'Wick sets the light-fruit out on the mossy stall.'],
  ['rest', 0.5, ['moths'], 'The light-fruit stall glows at the end of the row. It will keep.'],
  ['walk', 0.55, ['note'], 'A note on the stall: “For the lighthouse. Take what you need.”'],
  ['tend', 0.2, [], 'Onei tends the fruit stall first now.'],
  ['rest', 0.55, ['wick'], 'Wick counts the fruit: enough to light a lighthouse.'],
  [
    'rest',
    0.5,
    ['moths', 'wick'],
    'Dawn at the market. The long walk to the lighthouse begins next.',
  ],
]

export const CHAPTER_NINE: OneiChapter = {
  number: 9,
  title: 'Fruit of Light',
  places: ['grove', 'orchard', 'market'],
  rows: { grove: GROVE, orchard: ORCHARD, market: MARKET },
  dark: [
    { place: 'orchard', index: 1, fromNight: 0, relitNight: 9 },
    { place: 'orchard', index: 3, fromNight: 0, relitNight: 16 },
  ],
  marks: [{ mark: 'market-fruit', place: 'market', night: 19 }],
}
