/**
 * Onei, chapter two: "Colors on Arcade Row" (docs/dev/onei-story.md).
 *
 * The route runs on past the Archive Steps to Arcade Row, where the lamps
 * drink the glow of the cabinets and flicker in colors. Two cabinets are
 * shuttered, so two lamps are dark. Onei lifts the first shutter on night 10;
 * the last one is rusted shut until the Tram Keeper's oil and the moths help
 * on night 17. From then on the Row's lamps burn steady, and on night 21 Wick
 * sets colored glass into a gate lamp: the first lamp in a new color.
 */
import type { OneiChapter, Row } from './story'

const GATE: Row[] = [
  ['lift', 0.5, [], 'A new season. Onei lifts the gate, and the route runs farther tonight.'],
  ['walk', 0.6, ['tram'], 'The Tram Keeper rings twice: the line runs on past the steps now.'],
  ['tend', 0.25, [], 'Onei lights the gate lamps before the long walk to Arcade Row.'],
  ['rest', 0.5, ['wick'], 'Wick waits at the gate with a pocket full of chalk.'],
  ['walk', 0.4, ['note'], 'A note on the gate post: “The arcade lamps keep blinking out.”'],
  ['lift', 0.5, ['tram'], 'The tram rolls through, carrying riders to Arcade Row.'],
  ['tend', 0.8, [], 'Onei tends the lamp above the tram stop, slowly, carefully.'],
  ['walk', 0.7, ['wick'], 'Wick draws a map of the new route on the gate stones.'],
  ['rest', 0.5, ['tram'], 'The Tram Keeper hums an old tune while they wait for riders.'],
  ['lift', 0.5, ['moths'], 'Moths pour through the gate, bound for the colored lights.'],
  ['walk', 0.35, ['note'], 'Wick’s next note: “One shutter on the Row will not open.”'],
  ['tend', 0.2, ['tram'], 'The Tram Keeper hands up a can of oil for the rusted shutter.'],
  ['walk', 0.5, ['tram'], 'Rain on the gate. Onei shelters the tram with one great claw.'],
  ['rest', 0.5, ['wick'], 'Wick asks Onei which lamp it likes best. Onei thinks about it.'],
  ['lift', 0.5, [], 'The gate swings easier tonight. Onei has learned its weight.'],
  ['walk', 0.65, ['moths'], 'The moths come back from the Row tinted every color.'],
  ['tend', 0.75, ['moths'], 'A tinted moth rests on a gate lamp, and the glass takes its color.'],
  [
    'rest',
    0.5,
    ['tram', 'wick'],
    'The tram bell rings three times. Word travels: the Row is bright.',
  ],
  ['walk', 0.3, ['note'], 'A note in Wick’s hand: “I found colored glass in the arcade.”'],
  ['lift', 0.5, ['wick'], 'Wick rides up on Onei’s claw, holding a square of colored glass.'],
  ['tend', 0.8, ['wick'], 'Wick sets the glass into a gate lamp. It glows a new color.'],
  ['rest', 0.5, [], 'Onei stays by the colored lamp a little longer than the others.'],
  ['walk', 0.6, ['tram'], 'Riders point at the new color on the gate as the tram goes by.'],
  ['lift', 0.5, ['moths'], 'Moths circle the open gate in every color.'],
  ['lift', 0.5, ['tram', 'wick'], 'The gate opens on a longer route. Onei walks it gladly.'],
]

const ARCADE: Row[] = [
  ['walk', 0.3, [], 'Past the steps lies Arcade Row: cabinets shuttered, lamps flickering.'],
  ['rest', 0.5, [], 'Two of the Row’s lamps are dark. Their cabinets are shut tight.'],
  ['tend', 0.2, [], 'Onei steadies a flickering lamp. It blinks one color, then another.'],
  ['walk', 0.55, ['wick'], 'Wick follows the colors down the Row, delighted.'],
  ['tend', 0.45, [], 'Onei tries the first dark lamp. The light slides off the glass.'],
  ['rest', 0.6, ['note'], 'A note on a shutter: “The lamps here drink the cabinets’ glow.”'],
  ['lift', 0.4, [], 'Onei hooks a claw under a shutter and lifts. It groans, then holds.'],
  ['lift', 0.4, ['wick'], 'The shutter is up halfway. Wick peeks at the quiet screen inside.'],
  ['lift', 0.4, ['moths'], 'The moths fly into the cabinet and wake its glow.'],
  ['tend', 0.45, ['moths'], 'The first dark lamp blinks on in a color all its own.'],
  ['walk', 0.7, [], 'One shutter still holds. Rust has sealed it fast.'],
  ['tend', 0.55, [], 'Onei pulls at the rusted shutter. It will not move tonight.'],
  ['rest', 0.55, ['wick'], 'Wick sits on Onei’s claw and counts the colors: four of five.'],
  ['walk', 0.3, [], 'Rain drums on the shutters. The colored lamps blur in the puddles.'],
  ['tend', 0.55, ['note'], 'A note tied to the rusted shutter: “Oil, from the Tram Keeper.”'],
  ['lift', 0.6, ['moths'], 'Oil in the hinges, moths in the gap. Onei lifts once more.'],
  [
    'tend',
    0.55,
    ['moths', 'wick'],
    'The last shutter rises, and the last dark lamp on the Row lights.',
  ],
  ['walk', 0.5, [], 'Every lamp on Arcade Row is lit, and none of them flicker now.'],
  ['rest', 0.5, ['wick'], 'Wick dances from color to color along the Row.'],
  ['tend', 0.8, [], 'Onei dusts the screens with the flat of its claw.'],
  ['walk', 0.4, ['moths'], 'The moths sleep in the warm cabinets until dawn.'],
  ['rest', 0.55, ['note'], 'A note on the Row’s last lamp: “Same time tomorrow?”'],
  ['walk', 0.65, ['wick'], 'Wick races Onei to the end of the Row and wins, as always.'],
  ['tend', 0.2, [], 'Onei checks the colors one by one. They hold steady.'],
  ['rest', 0.5, ['moths', 'wick'], 'Arcade Row glows like a jar of sweets. Onei rests its claws.'],
]

const ARCHIVE: Row[] = [
  ['walk', 0.5, [], 'Before dawn, the route comes back down the Archive Steps.'],
  ['tend', 0.68, [], 'The lamp that was once missing still burns brightest.'],
  ['rest', 0.55, ['wick'], 'Wick dozes on a box of old games while Onei keeps watch.'],
  ['walk', 0.3, ['note'], 'A note on the steps: “Where does the route go next?”'],
  ['tend', 0.2, [], 'Onei trims the lowest step lamp before the sky turns gray.'],
  ['rest', 0.5, ['moths'], 'The moths rest on the relit lamp, wings folded.'],
  ['walk', 0.65, [], 'Onei carries a fallen box back to its shelf.'],
  ['rest', 0.62, ['wick'], 'Wick tells Onei about the half-open shutter on the Row.'],
  ['tend', 0.45, [], 'Onei polishes the middle lamps on the way home.'],
  ['walk', 0.4, ['moths'], 'Colored moth dust glitters on the steps.'],
  ['rest', 0.55, [], 'Onei waits on the steps while the stars go out one by one.'],
  ['walk', 0.3, ['wick'], 'Wick asks if the rusted shutter will ever open. Onei nods slowly.'],
  ['tend', 0.68, ['note'], 'A note on the brightest lamp: “Don’t give up on the Row.”'],
  ['walk', 0.5, [], 'Mist on the Archive Steps. Onei feels for each stair.'],
  ['rest', 0.62, [], 'Onei rests, an oil can hooked on one claw.'],
  ['walk', 0.35, ['moths'], 'The moths fly home from the Row trailing a little rust.'],
  ['tend', 0.2, ['wick'], 'Wick hangs a strip of colored paper from a step lamp.'],
  ['rest', 0.5, ['wick'], 'Wick yawns: “Five colors now.” Onei’s crest glows in answer.'],
  ['walk', 0.6, [], 'The route home is short and straight tonight.'],
  ['tend', 0.85, [], 'Every lamp on the steps is lit as the sky pales.'],
  ['rest', 0.55, ['note'], 'A note on the steps: “Wick found glass for the gate.”'],
  ['walk', 0.3, ['moths'], 'Moths dust the steps in arcade colors on their way home.'],
  ['rest', 0.5, ['wick'], 'Wick sleeps against Onei’s claw. Onei does not move for an hour.'],
  ['tend', 0.45, [], 'Onei tends the middle lamps one last time before day.'],
  [
    'rest',
    0.55,
    ['moths', 'wick'],
    'Dawn on the steps. Behind them, the Row still glows in colors.',
  ],
]

export const CHAPTER_TWO: OneiChapter = {
  number: 2,
  title: 'Colors on Arcade Row',
  places: ['gate', 'arcade', 'archive'],
  rows: { gate: GATE, arcade: ARCADE, archive: ARCHIVE },
  dark: [
    { place: 'arcade', index: 1, fromNight: 0, relitNight: 9 },
    { place: 'arcade', index: 3, fromNight: 0, relitNight: 16 },
  ],
  marks: [
    { mark: 'arcade-steady', place: 'arcade', night: 16 },
    { mark: 'gate-glass', place: 'gate', night: 20 },
  ],
}
