/**
 * Onei, chapter three: "The Last Tram" (docs/dev/onei-story.md).
 *
 * No bell rings at the gate: a wire has fallen in the Tram Yard, the last
 * tram sleeps dark in its shed, and two yard lamps that ran on the same wire
 * are out. It takes two claws to hold both ends together while the Tram
 * Keeper mends it, on night 15. From then on the yard is lit, the tram runs,
 * and from night 21 a new wire hums over the gate for good.
 */
import type { OneiChapter, Row } from './story'

const GATE: Row[] = [
  ['lift', 0.5, [], 'The gate opens, but no bell rings tonight. The tram has not come.'],
  ['walk', 0.6, [], 'Onei waits at the tram stop. The rails are cold.'],
  ['tend', 0.25, [], 'Onei lights the gate lamps anyway, one by one.'],
  ['walk', 0.4, ['note'], 'A note on the stop: “The last tram is stuck in the yard.”'],
  ['rest', 0.5, ['wick'], 'Wick sits on the empty platform, swinging both feet.'],
  ['lift', 0.5, ['moths'], 'Moths fly ahead toward the Tram Yard to look.'],
  ['tend', 0.8, [], 'The colored lamp on the gate is the only bright thing at the stop.'],
  ['walk', 0.6, ['wick'], 'Wick walks the rails toward the yard, counting sleepers.'],
  ['rest', 0.5, [], 'Onei listens for a bell that does not come.'],
  ['walk', 0.35, ['note'], 'Wick’s note: “A wire fell in the yard. The Keeper can’t reach it.”'],
  ['lift', 0.5, [], 'Onei lifts the gate high, as if to make room for a tram.'],
  ['tend', 0.2, ['wick'], 'Wick polishes the tram stop sign with a sleeve.'],
  ['walk', 0.5, [], 'Rain fills the empty rails with silver lines.'],
  ['rest', 0.5, ['moths'], 'The moths come back and settle on the stop, waiting too.'],
  ['walk', 0.65, [], 'Onei leaves early tonight, straight for the yard.'],
  ['walk', 0.4, ['wick'], 'Wick runs to the gate: the wire in the yard is mended.'],
  ['lift', 0.5, ['tram'], 'A bell! The last tram rolls up to the gate again.'],
  ['walk', 0.7, ['tram'], 'The Tram Keeper rings and rings. Onei lowers its crest, pleased.'],
  ['tend', 0.8, ['tram'], 'Onei lights the stop lamp as riders climb aboard.'],
  ['rest', 0.5, ['tram', 'wick'], 'Wick rides at the front window, waving.'],
  ['walk', 0.4, [], 'A new wire hums above the gate, all the way to the yard.'],
  ['lift', 0.5, ['tram'], 'The tram passes under Onei’s raised claws and the new wire.'],
  ['tend', 0.25, ['moths'], 'Moths ride the wire like beads on a string.'],
  ['rest', 0.5, ['tram'], 'The Tram Keeper hangs a little bell on the gate post for Onei.'],
  [
    'lift',
    0.5,
    ['tram', 'wick'],
    'The tram runs the whole route again. Onei lifts the gate for it.',
  ],
]

const TRAMYARD: Row[] = [
  ['walk', 0.3, [], 'The route runs on to the Tram Yard, where the last tram sleeps.'],
  ['rest', 0.5, ['tram'], 'The tram sits in its shed, dark. A wire hangs broken overhead.'],
  ['tend', 0.2, [], 'Two of the yard lamps are out. They ran on the same wire.'],
  ['walk', 0.55, ['tram'], 'The Tram Keeper waves a lantern from the shed door.'],
  ['tend', 0.45, [], 'Onei reaches for the broken wire. It is slick and heavy.'],
  ['rest', 0.6, ['wick', 'tram'], 'Wick and the Tram Keeper share a pot of tea on the rails.'],
  ['lift', 0.5, [], 'Onei lifts one end of the wire. The other end slips away.'],
  ['walk', 0.4, ['note'], 'A note on the shed: “It needs two hands. Or two claws.”'],
  ['rest', 0.55, ['moths'], 'The moths circle the broken ends, lighting them for Onei.'],
  ['lift', 0.5, ['moths'], 'Both claws up: Onei holds both ends of the wire together.'],
  ['tend', 0.55, ['tram'], 'The Tram Keeper climbs Onei’s arm with a bag of tools.'],
  ['rest', 0.5, ['tram'], 'Onei holds very still while the Keeper works.'],
  ['walk', 0.3, [], 'Fog in the yard. The rails disappear into gray.'],
  ['lift', 0.5, ['spark'], 'A spark jumps between the two ends. Almost.'],
  ['tend', 0.6, ['spark', 'tram'], 'The wire is whole again. The dark yard lamps flicker on.'],
  ['walk', 0.5, ['tram'], 'The tram hums awake. Its windows glow.'],
  ['rest', 0.5, ['tram', 'wick'], 'Wick gets the first ride out of the shed.'],
  ['tend', 0.8, [], 'Onei checks every pole along the line.'],
  ['walk', 0.65, ['tram'], 'The tram rolls out of the yard and down the line.'],
  ['rest', 0.5, ['note'], 'A note on the shed door: “Thank you, from the Tram Keeper.”'],
  ['walk', 0.35, ['moths'], 'The moths have taken to sleeping on the warm wire.'],
  ['tend', 0.2, ['tram'], 'Onei wipes the tram’s windows with the side of its claw.'],
  ['rest', 0.6, ['wick'], 'Wick paints a little crab on the side of the shed.'],
  ['walk', 0.45, ['tram'], 'Snow on the yard roofs. The tram leaves dark tracks behind it.'],
  ['rest', 0.5, ['tram', 'moths'], 'Every yard lamp is lit, and the last tram sleeps warm.'],
]

const ARCADE: Row[] = [
  ['walk', 0.5, [], 'Before dawn, the route comes home along Arcade Row.'],
  ['tend', 0.2, [], 'The Row’s colors are steady, just as they were left.'],
  ['rest', 0.55, ['wick'], 'Wick naps against a warm cabinet.'],
  ['walk', 0.3, ['note'], 'A note on a cabinet: “No tram tonight either.”'],
  ['tend', 0.8, [], 'Onei dusts the last cabinet before the sky grays.'],
  ['rest', 0.5, ['moths'], 'The moths fold their wings in the cabinet glow.'],
  ['walk', 0.65, [], 'Onei walks the Row slowly, thinking about the wire.'],
  ['tend', 0.45, [], 'Onei tries its claw on a cabinet latch. Careful. Gentle.'],
  ['rest', 0.6, ['wick'], 'Wick asks if crabs can fix wires. Onei clicks its claws twice.'],
  ['walk', 0.4, ['moths'], 'Moths drift back from the yard, tired.'],
  ['rest', 0.55, [], 'The Row hums quietly. Onei hums back, very low.'],
  ['tend', 0.2, ['note'], 'A note under a lamp: “Two claws, two ends.”'],
  ['walk', 0.3, [], 'Rain on the Row again, colors running in the gutters.'],
  ['rest', 0.5, ['wick'], 'Wick draws the yard wire in chalk on the Row’s street.'],
  ['walk', 0.5, ['spark'], 'A spark from the yard rides home on Onei’s crest.'],
  ['tend', 0.55, [], 'The Row seems brighter now that the yard is lit.'],
  ['rest', 0.5, ['wick'], 'Wick hums the Tram Keeper’s tune all the way home.'],
  ['walk', 0.35, ['moths'], 'The moths ride home on the first tram of the morning.'],
  ['tend', 0.85, [], 'Onei lights the end of the Row as the sky turns pale.'],
  ['rest', 0.55, ['note'], 'A note on the Row: “Tram at dawn, every day now.”'],
  ['walk', 0.6, ['wick'], 'Wick waves at the tram from the Row, and the bell answers.'],
  ['tend', 0.45, [], 'Onei steadies a cabinet rocked by the passing tram.'],
  ['rest', 0.5, ['moths'], 'Moths and colored light: the Row at its quietest.'],
  ['walk', 0.3, [], 'Onei listens to the tram bell fade toward the yard.'],
  ['rest', 0.55, ['wick', 'moths'], 'Dawn on Arcade Row. Far off, a bell rings good morning.'],
]

export const CHAPTER_THREE: OneiChapter = {
  number: 3,
  title: 'The Last Tram',
  places: ['gate', 'tramyard', 'arcade'],
  rows: { gate: GATE, tramyard: TRAMYARD, arcade: ARCADE },
  dark: [
    { place: 'tramyard', index: 2, fromNight: 0, relitNight: 14 },
    { place: 'tramyard', index: 3, fromNight: 0, relitNight: 14 },
  ],
  marks: [
    { mark: 'tram-wire', place: 'tramyard', night: 14 },
    { mark: 'gate-wire', place: 'gate', night: 20 },
  ],
}
