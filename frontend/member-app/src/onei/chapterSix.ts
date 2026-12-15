/**
 * Onei, chapter six: "High Tide" (docs/dev/onei-story.md).
 *
 * The Tidal Library floods at high tide. Its causeway is under water, so the
 * route bends out over the waves, and two floating shelf lamps have drifted
 * away. Onei lifts the first back on night 11; the moths find the second
 * caught in kelp on night 18, the same night Onei sets the last stone of a
 * higher causeway. The new causeway stays above the tide from then on.
 */
import type { OneiChapter, Row } from './story'

const OBSERVATORY: Row[] = [
  ['walk', 0.3, [], 'Dusk on Observatory Hill. The great lamp wakes before the stars do.'],
  ['tend', 0.2, [], 'Onei tends the hill path lamps on the way up.'],
  ['rest', 0.45, ['wick'], 'Wick watches the tide through the telescope. It is very high.'],
  ['walk', 0.4, ['note'], 'A note on the dome: “The library is under water again.”'],
  ['tend', 0.62, [], 'Onei turns the great lamp down toward the Tidal Library.'],
  ['rest', 0.5, ['moths'], 'The moths rest on the dome, out of the sea wind.'],
  ['walk', 0.35, ['wick'], 'Wick counts the library’s lamps from the hill: three, not five.'],
  ['tend', 0.6, [], 'Onei wipes sea spray from the great lamp’s glass.'],
  ['rest', 0.4, [], 'From up here the flooded causeway is a line of foam.'],
  ['walk', 0.45, ['note'], 'Wick’s note: “Two shelf lamps floated off. Can Onei swim?”'],
  ['tend', 0.2, ['wick'], 'Wick marks the drifting lamps on a map with chalk.'],
  ['rest', 0.5, [], 'Rain on the hill. The great lamp shines through it anyway.'],
  ['walk', 0.3, ['moths'], 'The moths fly out over the water to find the lost lamps.'],
  ['tend', 0.62, ['moths'], 'Onei aims the great lamp where the moths are circling.'],
  ['rest', 0.45, ['wick'], 'Wick spots something bobbing far out: a lamp!'],
  ['walk', 0.4, [], 'Onei goes down the hill early, toward the tide.'],
  ['tend', 0.2, [], 'Onei tends the path lamps quickly. The tide will not wait.'],
  ['rest', 0.5, ['note'], 'A note on the dome: “Bring stones. Big ones.”'],
  ['walk', 0.35, ['wick'], 'Wick reports from the telescope: the new causeway holds.'],
  ['rest', 0.45, ['moths'], 'The moths sleep on the dome, salt on their wings.'],
  ['tend', 0.62, [], 'The great lamp lights the new causeway all the way down.'],
  ['walk', 0.3, [], 'From the hill, the library’s lamps make a full row again.'],
  ['rest', 0.5, ['wick'], 'Wick and Onei watch the tide come in and stop below the stones.'],
  ['tend', 0.2, ['note'], 'A note on the path: “Dry feet at the library tonight.”'],
  [
    'rest',
    0.4,
    ['wick', 'moths'],
    'The hill at dusk. Below, five lamps float safely at the library.',
  ],
]

const TIDAL: Row[] = [
  ['rise', 0.3, [], 'The route reaches the Tidal Library. The tide is in.'],
  ['rise', 0.5, [], 'The causeway is under water. The route bends out over the waves.'],
  ['tend', 0.2, [], 'Onei lights the shelf lamps that still float by the doors.'],
  ['walk', 0.55, ['boat'], 'A small boat rows between the reading rooms, collecting wet books.'],
  ['rest', 0.5, [], 'Two floating shelves are gone, their lamps with them.'],
  ['rise', 0.6, ['moths'], 'The moths search the water for the lost lamps.'],
  ['tend', 0.8, [], 'Onei holds a shelf steady so it does not tip in the swell.'],
  ['walk', 0.4, ['note'], 'A note floats by in a bottle: “Lamp seen near the harbor wall.”'],
  ['rise', 0.35, ['boat'], 'Onei wades out past the reading rooms, slow and careful.'],
  ['rest', 0.5, [], 'Fog on the flooded library. Onei listens for a lamp bobbing.'],
  ['lift', 0.45, ['moths'], 'Onei lifts a lost shelf from the waves, its lamp still dry.'],
  ['tend', 0.45, ['spark'], 'The rescued lamp is lit again and tied to the doorpost.'],
  ['rise', 0.6, [], 'One shelf lamp is still lost somewhere at sea.'],
  ['walk', 0.3, ['boat'], 'Boats bring stones from the harbor for a higher causeway.'],
  ['lift', 0.5, [], 'Onei sets the first great stone where the old causeway sank.'],
  ['lift', 0.4, [], 'Another stone, and another. Onei builds slowly.'],
  ['rest', 0.55, ['moths'], 'The moths find the last lamp caught in kelp. Onei frees it.'],
  [
    'tend',
    0.62,
    ['spark', 'moths'],
    'The last shelf lamp is lit, and the new causeway rises above the tide.',
  ],
  ['walk', 0.5, [], 'The route runs straight across the new causeway, high and dry.'],
  ['rest', 0.5, ['boat'], 'Boats moor along the new causeway like beads.'],
  ['tend', 0.8, [], 'Onei ties every shelf lamp with a rope, just in case.'],
  ['rise', 0.35, ['note'], 'A note on the library door: “Reading rooms open at low tide.”'],
  ['walk', 0.6, ['moths'], 'The moths sleep among the dry top shelves.'],
  ['rest', 0.45, [], 'Waves break against the new stones and go no farther.'],
  [
    'rest',
    0.5,
    ['moths', 'boat'],
    'The Tidal Library at high tide: five lamps, all afloat, all lit.',
  ],
]

const HARBOR: Row[] = [
  ['rise', 0.5, [], 'Before dawn the route comes back to the harbor, wet to the shell.'],
  ['tend', 0.2, [], 'Onei tends the quay lamps. The water is higher than it should be.'],
  ['rest', 0.5, ['boat'], 'Boats ride high against the harbor wall.'],
  ['walk', 0.4, ['wick'], 'Wick checks the grown lamp. Its roots are fine.'],
  ['rise', 0.55, ['moths'], 'The moths dry their wings by the grown lamp.'],
  ['tend', 0.75, [], 'Onei wipes salt from the last harbor lamp again.'],
  ['rest', 0.5, ['note'], 'A note on the post: “Big tides this month.”'],
  ['rise', 0.45, ['boat'], 'A boat brings a wet book back from the library to dry.'],
  ['walk', 0.35, ['wick'], 'Wick lays out library pages to dry along the quay.'],
  ['rest', 0.55, [], 'Onei rests low by the stone, keeping the waves off the pages.'],
  ['tend', 0.2, ['wick'], 'Wick shows Onei the map of lost lamps. One cross is left.'],
  ['rise', 0.6, [], 'The tide turns. Onei feels it in its claws.'],
  ['rest', 0.5, ['moths'], 'The moths come home from the sea, empty-handed tonight.'],
  ['walk', 0.3, ['boat'], 'Onei loads stones into the boats for the causeway.'],
  ['tend', 0.45, [], 'Onei picks the smoothest stones from the harbor floor.'],
  ['rest', 0.5, ['wick'], 'Wick paints a number on each stone. They are very large numbers.'],
  ['rise', 0.5, ['boat'], 'The stone boats set out before the gulls wake.'],
  ['walk', 0.4, ['note'], 'A note on a stone: “Last one. Thank you, Onei.”'],
  ['rest', 0.55, ['moths', 'wick'], 'Wick tells the harbor: all five library lamps are home.'],
  ['rise', 0.5, [], 'The harbor water is calm again, and lower.'],
  ['tend', 0.75, [], 'Onei tends the harbor lamps without hurrying.'],
  ['rest', 0.5, ['boat'], 'Empty stone boats rock gently at their moorings.'],
  ['walk', 0.35, ['wick'], 'Wick sends the dry pages home on a boat bound for the library.'],
  ['rise', 0.55, ['moths'], 'The moths and the grown lamp keep each other company.'],
  ['rest', 0.5, ['wick'], 'Dawn at the harbor. Far out, the tide stops at the new stones.'],
]

export const CHAPTER_SIX: OneiChapter = {
  number: 6,
  title: 'High Tide',
  places: ['observatory', 'tidal', 'harbor'],
  rows: { observatory: OBSERVATORY, tidal: TIDAL, harbor: HARBOR },
  dark: [
    { place: 'tidal', index: 1, fromNight: 0, relitNight: 10 },
    { place: 'tidal', index: 3, fromNight: 0, relitNight: 17 },
  ],
  marks: [{ mark: 'tidal-causeway', place: 'tidal', night: 17 }],
}
