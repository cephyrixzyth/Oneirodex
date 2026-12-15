/**
 * Onei, chapter four: "Lamps That Grow" (docs/dev/onei-story.md).
 *
 * The tram now runs out to Moss Market, where lamps are grown from seed under
 * fern roofs. One bed is bare; Wick plants a seed there and it opens into a
 * lamp on night 14. The market gives Onei a seed of its own, which Onei
 * plants by the black-water stone on night 8. It sprouts the next night and
 * opens on night 21: the harbor's grown lamp stays for the rest of the story.
 */
import type { OneiChapter, Row } from './story'

const TRAMYARD: Row[] = [
  ['walk', 0.3, ['tram'], 'Dusk in the Tram Yard. The mended wire hums as the tram heads out.'],
  ['tend', 0.2, [], 'Onei lights the yard lamps, all four, before setting off.'],
  ['rest', 0.5, ['tram'], 'The Tram Keeper has painted a new stop on the line: Moss Market.'],
  ['walk', 0.55, ['wick'], 'Wick waits at the new stop with a basket.'],
  ['tend', 0.8, ['tram'], 'Onei tends the lamp by the shed while the tram fills up.'],
  ['rest', 0.6, ['note'], 'A note on the shed: “Ask at the market about the bare bed.”'],
  ['walk', 0.45, ['tram', 'wick'], 'Wick rides to the market; Onei walks beside the tram.'],
  ['tend', 0.55, [], 'Onei wipes moss from a pole. Things grow fast out here.'],
  ['rest', 0.5, ['moths'], 'The moths sleep on the wire until the tram bell wakes them.'],
  ['walk', 0.35, ['tram'], 'Rain on the yard. The tram steams under the warm wire.'],
  ['tend', 0.2, ['wick'], 'Wick shows Onei a seed in a cup of soil.'],
  ['rest', 0.55, [], 'Onei waits for the late tram, crest dimmed.'],
  ['walk', 0.6, ['tram'], 'The tram brings back market riders with ferns in their arms.'],
  ['tend', 0.45, ['moths'], 'Moths bring a green glow back from the market.'],
  ['rest', 0.5, ['tram', 'wick'], 'Wick tells the Tram Keeper the bare bed has bloomed.'],
  ['walk', 0.3, [], 'Onei is in a hurry tonight. It wants to see its seed.'],
  ['tend', 0.8, ['tram'], 'The yard lamps seem a little greener tonight.'],
  ['rest', 0.6, ['note'], 'A note on the stop: “Seeds for sale. Lamps not included.”'],
  ['walk', 0.5, ['tram'], 'The tram rings at the market stop twice: a busy night.'],
  ['tend', 0.25, ['wick'], 'Wick waters a pot of moss at the shed door.'],
  ['rest', 0.5, ['moths'], 'The moths wait for Onei on the shed roof.'],
  ['walk', 0.65, ['tram', 'wick'], 'Wick shouts from the tram: the harbor seed is glowing!'],
  ['tend', 0.2, [], 'Onei lights the yard lamps quickly. It wants to see the harbor.'],
  ['rest', 0.5, ['tram'], 'The Tram Keeper adds a stop for the harbor’s new lamp.'],
  ['walk', 0.4, ['tram', 'moths'], 'Tram, moths and Onei set out together at dusk.'],
]

const MARKET: Row[] = [
  ['walk', 0.3, [], 'The route reaches Moss Market, where the lamps are grown, not built.'],
  ['tend', 0.2, [], 'Onei tends a lamp that grew from a stalk. It is warm, like a fruit.'],
  ['rest', 0.5, [], 'One bed in the market is bare. Nothing grew there this year.'],
  ['walk', 0.55, ['wick'], 'Wick walks the stalls under the fern roofs, sniffing everything.'],
  ['tend', 0.3, [], 'Onei waters the bare bed from the tip of a claw.'],
  ['rest', 0.6, ['note'], 'A note on the bare bed: “Plant me something bright.”'],
  ['walk', 0.7, ['moths'], 'The moths circle the bare bed, waiting.'],
  ['tend', 0.3, ['wick'], 'Wick presses a seed into the bare bed. Onei pats the soil.'],
  ['rest', 0.55, [], 'Onei waits by the bed. Nothing yet.'],
  ['walk', 0.4, ['note'], 'A note in a seed packet: “One for the bed, one for Onei.”'],
  ['tend', 0.3, [], 'A tiny green shoot in the bare bed.'],
  ['rest', 0.62, ['wick'], 'Wick measures the shoot with a finger: taller than yesterday.'],
  ['walk', 0.3, [], 'Mist under the fern roofs. The grown lamps glow like moons.'],
  ['tend', 0.3, ['moths'], 'The shoot opens a bud, and the bud opens a light.'],
  ['rest', 0.55, ['wick'], 'Every bed in Moss Market is lit. Wick claps very quietly.'],
  ['walk', 0.6, [], 'Onei walks the market slowly. Nothing is bare tonight.'],
  ['tend', 0.8, [], 'Onei trims the fern roofs so the lamps can breathe.'],
  ['rest', 0.5, ['moths'], 'The moths sip the light from the newest lamp.'],
  ['walk', 0.35, ['wick'], 'Wick trades a note for a bag of glowing seeds.'],
  ['tend', 0.2, ['note'], 'A note on a stall: “Your harbor seed will need salt and patience.”'],
  ['rest', 0.55, [], 'Onei rests among the stalls. The lamps sway in the night air.'],
  [
    'walk',
    0.65,
    ['moths', 'wick'],
    'The market sends moths to the harbor with a little extra light.',
  ],
  ['tend', 0.45, [], 'Onei props up a fern roof that sagged under the dew.'],
  ['rest', 0.5, ['wick'], 'Wick falls asleep on a sack of moss. Onei keeps the rain off.'],
  ['rest', 0.6, ['moths'], 'Moss Market at midnight: every lamp grown, every lamp lit.'],
]

const HARBOR: Row[] = [
  ['rise', 0.5, [], 'Before dawn, the route ends where it began: the black-water stone.'],
  ['rest', 0.5, [], 'Onei sinks low by the stone and watches the quay lamps.'],
  ['tend', 0.2, [], 'The first harbor lamp is still lit from the very first night.'],
  ['walk', 0.45, ['boat'], 'A boat brings a crate of soil from the market.'],
  ['rest', 0.6, ['wick'], 'Wick sits on the quay, holding a seed up to the lamp light.'],
  ['rise', 0.55, [], 'Onei looks along the quay for a place to plant something.'],
  ['tend', 0.45, ['wick'], 'Wick digs a little hole beside the stone.'],
  ['rest', 0.5, ['wick'], 'Onei sets its seed in the soil, gently, with one claw tip.'],
  ['rise', 0.5, [], 'A tiny shoot beside the black-water stone.'],
  ['walk', 0.3, ['note'], 'A note pinned by the shoot: “Do not step here (Onei).”'],
  ['rest', 0.55, [], 'Onei waits by the shoot as the sky grays.'],
  ['tend', 0.75, ['boat'], 'Onei wipes salt from the last harbor lamp, and from the shoot.'],
  ['rise', 0.5, ['moths'], 'The moths keep the shoot warm through the cold hours.'],
  ['walk', 0.4, [], 'Fog on the water. The shoot is just tall enough to see.'],
  ['rest', 0.5, ['wick'], 'Wick measures the shoot against a boot: knee-high.'],
  ['rise', 0.6, ['boat'], 'Boats slow down to look at the new green thing on the quay.'],
  ['tend', 0.2, [], 'Onei tends the harbor lamps, then checks the shoot again.'],
  ['rest', 0.5, ['note'], 'A note: “Salt and patience,” in Wick’s best handwriting.'],
  ['rise', 0.45, ['moths'], 'A bud on the shoot, round as a pearl.'],
  ['walk', 0.35, ['wick'], 'Wick sleeps on the quay to see the bud open. Onei keeps watch.'],
  [
    'rest',
    0.5,
    ['moths', 'wick'],
    'The bud opens. A grown lamp glows beside the black-water stone.',
  ],
  ['rise', 0.55, ['boat'], 'Boats circle the new lamp, their lanterns raised in greeting.'],
  ['tend', 0.6, [], 'Onei checks the grown lamp first now, then tends the others.'],
  ['rest', 0.5, ['wick'], 'Wick names the new lamp. Onei’s crest glows in approval.'],
  ['rise', 0.5, ['moths'], 'Dawn at the harbor. Five lamps now, one of them grown.'],
]

export const CHAPTER_FOUR: OneiChapter = {
  number: 4,
  title: 'Lamps That Grow',
  places: ['tramyard', 'market', 'harbor'],
  rows: { tramyard: TRAMYARD, market: MARKET, harbor: HARBOR },
  dark: [{ place: 'market', index: 2, fromNight: 0, relitNight: 13 }],
  marks: [
    { mark: 'harbor-seedling', place: 'harbor', night: 8 },
    { mark: 'harbor-sprout', place: 'harbor', night: 20 },
  ],
}
