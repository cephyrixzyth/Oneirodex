/**
 * Onei, chapter eight: "The Humming Wood" (docs/dev/onei-story.md).
 *
 * In Signal Grove the lamps hum on radio masts among the pines, and the moths
 * steer home by the hum. One mast fell silent in a storm, so its lamp is dark
 * and the moths get lost. Onei straightens it, the Tram Keeper brings the
 * tram bell, and on night 14 the mast hums in tune again. From then on the
 * grove sings with the bell, and from night 20 a small mast in the Tram Yard
 * sends the bell's tune out to sea, toward the dark lighthouse.
 */
import type { OneiChapter, Row } from './story'

const DOCKS: Row[] = [
  ['walk', 0.3, [], 'Dusk at the Paper Docks. The garland lights up lantern by lantern.'],
  ['tend', 0.2, [], 'Onei lights the dock lanterns, gently, so the paper does not tear.'],
  ['rest', 0.5, ['wick'], 'Wick waits for paper boats from the sea. None come tonight.'],
  ['walk', 0.55, ['note'], 'A note on the pier: “The moths keep getting lost in the grove.”'],
  ['tend', 0.75, [], 'Onei tends the end lantern, where the wind is strongest.'],
  ['rest', 0.5, [], 'No moths at the docks tonight. Onei looks inland, worried.'],
  ['walk', 0.4, ['wick'], 'Wick sets out for Signal Grove with a lantern and a whistle.'],
  ['tend', 0.45, ['boat'], 'A paper boat comes in from the sea, but its note is blank.'],
  ['rest', 0.6, [], 'Onei listens. Far inland, the grove hums, except for one gap.'],
  ['walk', 0.35, ['moths'], 'A few moths find their way to the docks, dizzy and late.'],
  ['tend', 0.3, ['note'], 'A note: “The silent mast is the one the moths steer by.”'],
  ['rest', 0.5, ['wick'], 'Wick hums the Tram Keeper’s tune. Onei hums along, very low.'],
  ['walk', 0.6, [], 'Rain on the docks. The garland drips but stays lit.'],
  ['tend', 0.2, [], 'Onei folds a paper boat with two claws. It is not very good.'],
  ['rest', 0.55, ['moths'], 'The moths come home on time tonight. The grove must be singing.'],
  ['walk', 0.4, ['boat'], 'Paper boats come in on a steady breeze.'],
  ['tend', 0.75, ['wick'], 'Wick ties a little bell to the end lantern.'],
  ['rest', 0.5, [], 'The docks hum faintly now, in tune with the grove.'],
  ['walk', 0.3, ['note'], 'A note from the sea: “We hear music. Is that you?”'],
  ['tend', 0.45, ['moths'], 'The moths carry the sea note to the grove.'],
  ['rest', 0.6, ['wick'], 'Wick hums back at the sea, just in case.'],
  ['walk', 0.55, ['boat'], 'A paper boat sets out with a drawing of a bell on its sail.'],
  ['tend', 0.2, [], 'Onei tends every lantern while the garland hums.'],
  ['rest', 0.5, ['moths'], 'The moths rest on the garland, humming too.'],
  ['walk', 0.4, ['wick', 'boat'], 'Dusk at the docks. Every paper boat points out to sea.'],
]

const GROVE: Row[] = [
  ['walk', 0.3, [], 'The route enters Signal Grove: radio masts among the pines.'],
  ['rest', 0.5, [], 'The grove’s lamps hum as they glow. One mast is silent and dark.'],
  ['tend', 0.2, [], 'Onei tends a humming lamp. The hum tickles its claw.'],
  ['walk', 0.55, ['moths'], 'The moths circle the silent mast, lost.'],
  ['tend', 0.3, [], 'Onei taps the silent mast. Nothing. Not even an echo.'],
  ['rest', 0.6, ['wick'], 'Wick arrives with a lantern and a whistle, ready to help.'],
  ['walk', 0.4, ['note'], 'A note on the mast: “Out of tune since the last storm.”'],
  ['tend', 0.3, ['wick'], 'Wick whistles a note. The mast shivers, then goes quiet.'],
  ['rest', 0.5, [], 'Onei listens to each mast in turn. Four sing. One does not.'],
  ['lift', 0.5, [], 'Onei straightens the silent mast with both claws. It was leaning.'],
  ['walk', 0.65, ['tram'], 'The Tram Keeper brings the tram bell up to the grove.'],
  ['rest', 0.55, ['tram', 'wick'], 'The bell rings. The masts answer, all but the last.'],
  ['walk', 0.3, [], 'Fog in the pines. The hum is the only way through.'],
  [
    'tend',
    0.3,
    ['tram', 'spark'],
    'The bell rings once more. The silent mast hums, and its lamp lights.',
  ],
  ['rest', 0.5, ['moths'], 'The moths stop circling and fly straight home.'],
  ['walk', 0.45, [], 'The whole grove hums together, in tune with the tram bell.'],
  ['tend', 0.8, [], 'Onei tends the farthest mast. The song carries out to sea.'],
  ['rest', 0.6, ['wick'], 'Wick lies on the pine needles, listening.'],
  ['walk', 0.35, ['note'], 'A note on a pine: “The sea is humming back.”'],
  ['rest', 0.5, [], 'A faint hum answers from far away. Onei’s crest glows.'],
  ['tend', 0.2, ['moths'], 'The moths fly a figure of eight through the masts.'],
  ['walk', 0.6, ['tram'], 'The Tram Keeper leaves a spare bell at the grove.'],
  ['rest', 0.55, ['wick'], 'Wick hums the grove’s new song on the way out.'],
  ['tend', 0.45, [], 'Onei checks each mast. All five sing.'],
  [
    'rest',
    0.5,
    ['moths', 'wick'],
    'Midnight in Signal Grove. The song reaches the dark lighthouse.',
  ],
]

const TRAMYARD: Row[] = [
  ['walk', 0.5, ['tram'], 'Before dawn the route comes home through the Tram Yard.'],
  ['tend', 0.2, [], 'Onei tends the yard lamps under the humming wire.'],
  ['rest', 0.5, ['tram'], 'The last tram sleeps warm in its shed.'],
  ['walk', 0.35, ['note'], 'A note on the shed: “Has anyone seen the moths?”'],
  ['tend', 0.8, [], 'Onei wipes dew from the shed lamp.'],
  ['rest', 0.6, ['wick'], 'Wick tells the Tram Keeper about the silent mast.'],
  ['walk', 0.45, ['tram'], 'The Tram Keeper polishes the tram bell, thinking.'],
  ['tend', 0.55, [], 'Onei checks the poles. The wire holds, just as it was mended.'],
  ['rest', 0.5, ['moths'], 'A lost moth sleeps on the wire. Onei leaves it be.'],
  ['walk', 0.3, ['tram'], 'The Tram Keeper unhooks the bell: “For the grove.”'],
  ['tend', 0.2, ['wick'], 'Wick helps carry the bell. It is heavier than it looks.'],
  ['rest', 0.55, [], 'The yard is quiet without its bell.'],
  ['walk', 0.6, [], 'Snow on the yard roofs, and on Onei’s shell.'],
  ['tend', 0.45, ['tram'], 'The bell comes home. The Tram Keeper hangs it back.'],
  ['rest', 0.5, ['moths'], 'The moths are back on the wire, every one.'],
  ['walk', 0.35, ['tram'], 'The first tram rings out, and far off the grove hums back.'],
  ['tend', 0.8, [], 'Onei tends the shed lamp. The yard sounds different now.'],
  ['rest', 0.6, ['wick'], 'Wick wants a mast for the yard, to send the bell out to sea.'],
  ['lift', 0.5, ['wick'], 'Onei raises a small mast beside the shed while Wick holds the plan.'],
  ['tend', 0.62, ['tram'], 'The yard’s new mast hums with the bell. It will stay.'],
  ['rest', 0.5, ['moths'], 'The moths sleep on the new mast, humming.'],
  ['walk', 0.4, ['tram'], 'The morning tram rings; the yard mast sends it out to sea.'],
  ['tend', 0.2, [], 'Onei tends the yard lamps one more time.'],
  ['rest', 0.55, ['note'], 'A note on the new mast: “For the far reader.”'],
  ['walk', 0.5, ['tram', 'wick'], 'Dawn in the yard. The bell, the wire and the mast all hum.'],
]

export const CHAPTER_EIGHT: OneiChapter = {
  number: 8,
  title: 'The Humming Wood',
  places: ['docks', 'grove', 'tramyard'],
  rows: { docks: DOCKS, grove: GROVE, tramyard: TRAMYARD },
  dark: [{ place: 'grove', index: 2, fromNight: 0, relitNight: 13 }],
  marks: [
    { mark: 'grove-song', place: 'grove', night: 13 },
    { mark: 'yard-mast', place: 'tramyard', night: 19 },
  ],
}
