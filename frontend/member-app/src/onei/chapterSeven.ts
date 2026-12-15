/**
 * Onei, chapter seven: "Paper Boats" (docs/dev/onei-story.md).
 *
 * Folded paper boats carry notes across the water to the Paper Docks, where
 * two paper lanterns were torn in the wind. Wick folds new ones and Onei hangs
 * them (nights 9 and 16). Meanwhile wet notes drift in from far out at sea:
 * someone at the dark lighthouse is asking for light. On night 21 Wick and
 * Onei hang a garland of lanterns across the docks, one for every message,
 * and it stays.
 */
import type { OneiChapter, Row } from './story'

const TIDAL: Row[] = [
  ['rise', 0.3, [], 'Dusk at the Tidal Library. The tide stops at the new causeway.'],
  ['tend', 0.2, [], 'Onei lights the shelf lamps along the causeway.'],
  ['walk', 0.5, ['boat'], 'A paper boat drifts in from the docks, a note folded inside.'],
  ['rest', 0.45, [], 'The library keeps the notes that float in. There are many.'],
  ['tend', 0.8, ['note'], 'A note on a shelf: “The Paper Docks lost two lanterns in the wind.”'],
  ['walk', 0.6, ['moths'], 'The moths flutter over the paper boats, reading.'],
  ['rise', 0.35, ['boat'], 'Onei nudges a stranded paper boat back into the current.'],
  ['rest', 0.5, [], 'Onei rests on the causeway, which holds its weight.'],
  ['tend', 0.45, [], 'Onei dries a soaked note against a warm lamp.'],
  ['walk', 0.3, ['note'], 'A wet note, barely readable: “…anyone… light…”'],
  ['rest', 0.55, ['moths'], 'The moths circle the wet note as if they know its sender.'],
  ['rise', 0.5, ['boat'], 'More paper boats tonight, all from the same far direction.'],
  ['tend', 0.62, [], 'Onei tends the shelf lamp that was once lost in the kelp.'],
  ['walk', 0.4, [], 'Rain on the library roof. The paper boats huddle under the eaves.'],
  ['rest', 0.45, ['note'], 'Another note: “Is anyone there? The light here is out.”'],
  ['rise', 0.6, [], 'Onei looks out to sea, toward the far dark lighthouse.'],
  ['tend', 0.2, ['moths'], 'The moths carry the strange notes to the docks for Wick.'],
  ['walk', 0.5, ['boat'], 'Onei sends a paper boat out to sea with a lamp-shaped fold.'],
  ['rest', 0.5, [], 'The tide goes out. Onei waits for an answer.'],
  ['tend', 0.8, [], 'Onei tends every shelf lamp twice tonight.'],
  ['rise', 0.35, ['boat', 'note'], 'A paper boat comes back: “We saw your light. Thank you.”'],
  ['walk', 0.45, ['moths'], 'The moths dance over the causeway.'],
  ['rest', 0.55, [], 'Onei rests its claws on the causeway stones and listens to the sea.'],
  ['tend', 0.62, [], 'Onei lights the library early so the far reader can see it.'],
  ['rise', 0.5, ['boat'], 'Dusk at the library. A paper fleet sets out for the lighthouse.'],
]

const DOCKS: Row[] = [
  ['walk', 0.3, [], 'The route reaches the Paper Docks, where folded boats come in.'],
  ['rest', 0.5, [], 'Two paper lanterns on the docks are torn and dark.'],
  ['tend', 0.2, [], 'Onei lights the paper lanterns that are still whole.'],
  ['walk', 0.55, ['wick'], 'Wick works at the docks, sorting notes into baskets.'],
  ['tend', 0.45, [], 'Onei lifts a torn lantern down. The paper falls apart.'],
  ['rest', 0.6, ['note'], 'A note on the pier: “Lantern paper wanted. Any color.”'],
  ['walk', 0.4, ['boat'], 'A paper boat brings a sheet of good thick paper.'],
  ['rest', 0.5, ['wick'], 'Wick folds a new lantern, tongue out, very serious.'],
  ['tend', 0.3, ['wick'], 'Onei hangs Wick’s new lantern. It glows through the folds.'],
  ['walk', 0.65, ['moths'], 'The moths try the new lantern and approve.'],
  ['rest', 0.55, [], 'One torn lantern left, at the end of the pier.'],
  ['tend', 0.75, [], 'Wind on the docks. Onei shields the end lantern with a claw.'],
  ['walk', 0.35, ['note'], 'The strange notes from the sea are pinned up for all to read.'],
  ['rest', 0.5, ['wick'], 'Wick reads the sea notes aloud. Onei’s crest dims, thinking.'],
  ['walk', 0.3, [], 'Fog on the docks. Paper boats appear out of it one by one.'],
  [
    'tend',
    0.75,
    ['wick', 'spark'],
    'The last lantern is folded and hung. The docks are lit end to end.',
  ],
  ['rest', 0.5, ['moths'], 'The moths sleep in the folds of the new lanterns.'],
  [
    'walk',
    0.5,
    ['boat'],
    'A paper fleet leaves for the lighthouse, each boat with a little light.',
  ],
  ['rest', 0.6, ['wick'], 'Wick starts a string of tiny lanterns, one for each note.'],
  ['lift', 0.5, ['wick'], 'Onei holds up the long string while Wick ties the ends.'],
  ['tend', 0.5, [], 'A garland of paper lanterns hangs across the docks.'],
  ['rest', 0.55, ['note'], 'A note under the garland: “One lantern for every message home.”'],
  ['walk', 0.4, ['moths'], 'The moths ride the garland like a tram line.'],
  ['rest', 0.5, ['boat', 'wick'], 'Wick waves off another paper boat toward the far light.'],
  ['rest', 0.6, ['moths', 'wick'], 'Midnight at the docks. The garland sways, every lantern lit.'],
]

const GATE: Row[] = [
  ['lift', 0.5, [], 'Before dawn the route comes home through the Launch Gate.'],
  ['tend', 0.8, [], 'The colored glass in the gate lamp still glows.'],
  ['rest', 0.5, ['tram'], 'The first tram of the morning waits under the wire.'],
  ['walk', 0.4, ['note'], 'A note on the gate: “Wick is busy at the docks. Back soon.”'],
  ['tend', 0.25, [], 'Onei tends the gate lamps while the sky grays.'],
  ['lift', 0.5, ['moths'], 'The moths fly home through the gate, paper dust on their wings.'],
  ['rest', 0.5, ['tram'], 'The Tram Keeper asks about the docks. Onei holds up two claws.'],
  ['walk', 0.6, ['wick'], 'Wick runs to catch the first tram, fingers inky.'],
  ['tend', 0.2, ['tram'], 'The Tram Keeper rings for the new lantern on the docks.'],
  ['lift', 0.5, [], 'Onei lowers the gate gently. Another night done.'],
  ['rest', 0.5, [], 'Onei rests its claws on the gate posts, listening to the wire hum.'],
  ['walk', 0.35, ['note'], 'A note from the sea, passed hand to hand: “The light here is out.”'],
  [
    'tend',
    0.8,
    ['tram'],
    'Onei shows the sea note to the Tram Keeper, who has never seen the sea.',
  ],
  ['rest', 0.5, ['wick'], 'Wick sleeps on the tram bench with a basket of paper.'],
  ['lift', 0.5, ['moths'], 'Snow at the gate. The moths shelter in Onei’s raised claws.'],
  ['walk', 0.65, ['tram'], 'The tram carries paper to the docks before dawn.'],
  ['tend', 0.25, ['wick'], 'Wick pins a sea note to the gate so the whole city can read it.'],
  ['rest', 0.5, [], 'Onei looks back toward the sea before closing the gate.'],
  ['lift', 0.5, ['tram', 'wick'], 'The morning tram passes under the gate, full of paper boats.'],
  ['walk', 0.4, ['moths'], 'The moths have hung a tiny paper lantern on the gate post.'],
  ['tend', 0.8, [], 'Onei tends the colored lamp and the wire above it.'],
  ['rest', 0.5, ['note'], 'A note on the gate: “Someone at the lighthouse wrote back.”'],
  ['walk', 0.6, ['tram'], 'The tram bell rings for the far reader too, just in case.'],
  ['lift', 0.5, [], 'Onei lifts the gate one last time before the sun.'],
  [
    'rest',
    0.5,
    ['tram', 'wick'],
    'Dawn at the gate. Somewhere far out, someone is waiting for light.',
  ],
]

export const CHAPTER_SEVEN: OneiChapter = {
  number: 7,
  title: 'Paper Boats',
  places: ['tidal', 'docks', 'gate'],
  rows: { tidal: TIDAL, docks: DOCKS, gate: GATE },
  dark: [
    { place: 'docks', index: 2, fromNight: 0, relitNight: 8 },
    { place: 'docks', index: 4, fromNight: 0, relitNight: 15 },
  ],
  marks: [{ mark: 'docks-garland', place: 'docks', night: 20 }],
}
