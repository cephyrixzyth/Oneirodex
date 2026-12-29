import {
  FINISHES,
  MARQUEES,
  PICTURES,
  SHAPES,
  STYLES,
  type ArcadeCabinet,
  type ArcadeCheck,
  type ThingKind,
} from '../api/arcade'
import type { ArcadeBoard, ArcadePlan, ArcadeView } from './arcadeScene'
import { cabinetLook } from './cabinetLook'
import { FINISH_LABELS, MARQUEE_LABELS, PICTURE_LABELS, SHAPE_LABELS, STYLE_LABELS } from './labels'
import { extraButtons } from './den/extraButtons'
import { denLine, thingName } from './den/names'
import { hasPlug, isTv, plays, THINGS } from './den/things'
import { gunFor, GUNS } from './guns/kinds'
import { isHouse } from './houseGames'
import { partyBoard, type PartyBoardState } from './party/partyBoard'
import type { ArcadeSettings } from './settings'

export type BoardPage =
  'main' | 'rooms' | 'cabinet' | 'check' | 'thing' | 'guns' | 'party' | 'tools'
const ROOMS_PER_PAGE = 10
/** Things with a loudspeaker of their own, besides TVs. */
const LOUD: Partial<Record<ThingKind, true>> = {
  boombox: true,
  jukebox: true,
  guitar: true,
  drums: true,
}

interface BoardState {
  page: BoardPage
  roomsFrom: number
  view: ArcadeView
  settings: ArcadeSettings
  headset: boolean
  floors: ArcadePlan[]
  floor: number
  /** The cabinet at hand, when it is one of this member's own. */
  cabinet: ArcadeCabinet | null
  checks: ArcadeCheck[] | null
  problem: string
  party?: PartyBoardState
}

/** Every room of every floor, in the order of the lift. */
export function allRooms(floors: ArcadePlan[]) {
  return floors.flatMap((plan, floor) =>
    plan.rooms.map(({ name }, room) => ({ floor, room, name, floorName: plan.name })),
  )
}

/** What the board says: the page's own buttons, for people in a headset. */
export function boardFor(state: BoardState): ArcadeBoard {
  const { view, settings, floors, floor, cabinet } = state
  const back = { label: 'Back', action: 'main' }
  if (state.page === 'party' && state.party) return partyBoard(state.party, view)
  if (state.page === 'rooms') {
    const rooms = allRooms(floors)
    const shown = rooms.slice(state.roomsFrom, state.roomsFrom + ROOMS_PER_PAGE)
    return {
      title: 'Lift',
      lines: [`${rooms.length} rooms on ${floors.length} floors`],
      buttons: [
        { label: 'Lobby', action: `go ${floor} -1`, disabled: view.room < 0 },
        back,
        ...shown.map((room) => ({
          label: floors.length > 1 ? `${room.floorName}: ${room.name}` : room.name,
          action: `go ${room.floor} ${room.room}`,
          disabled: room.floor === floor && room.room === view.room,
        })),
        ...(rooms.length > ROOMS_PER_PAGE
          ? [
              { label: 'Earlier', action: 'rooms-back', disabled: state.roomsFrom === 0 },
              {
                label: 'More rooms',
                action: 'rooms-on',
                disabled: state.roomsFrom + ROOMS_PER_PAGE >= rooms.length,
              },
            ]
          : []),
      ],
    }
  }
  if (state.page === 'check')
    return {
      title: 'Cabinet check',
      lines: (state.checks || []).length
        ? state
            .checks!.flatMap(({ state: mark, title, help }) => [
              `${{ good: '✓', warn: '!', bad: '✕' }[mark]} ${title}`,
              ...(help && mark !== 'good' ? [`    ${help}`] : []),
            ])
            .slice(0, 14)
        : ['Looking…'],
      buttons: [{ label: 'Back', action: 'cabinet' }],
    }
  if (state.page === 'cabinet') {
    const look = cabinet ? cabinetLook(cabinet) : null
    const busy = view.machine !== null
    return {
      title: view.game?.name || 'No cabinet at hand',
      lines: [
        state.problem ||
          (view.game
            ? view.games > 1
              ? `Game ${view.choice + 1} of ${view.games} on this cabinet`
              : 'What this cabinet looks like, and whether it works'
            : 'Walk up to a cabinet first.'),
      ],
      buttons: [
        back,
        { label: 'Next game', action: 'next-game', disabled: view.games < 2 },
        { label: 'Why does it not work?', action: 'check', disabled: !view.game || view.room < 0 },
        ...(look
          ? [
              { label: 'Move it', action: 'move', disabled: busy },
              {
                label: `Shape: ${SHAPE_LABELS[look.shape]}`,
                action: 'set shape',
                disabled: busy,
              },
              { label: `Paint: ${STYLE_LABELS[look.style]}`, action: 'set style', disabled: busy },
              {
                label: `Finish: ${FINISH_LABELS[look.finish]}`,
                action: 'set finish',
                disabled: busy,
              },
              {
                label: `Sign: ${MARQUEE_LABELS[look.marquee]}`,
                action: 'set marquee',
                disabled: busy,
              },
              {
                label: `Picture: ${PICTURE_LABELS[look.picture]}`,
                action: 'set picture',
                disabled: busy,
              },
            ]
          : []),
      ],
    }
  }
  if (state.page === 'guns') {
    const { game } = view
    const kinds = (game && !isHouse(game.uuid) && GUNS[game.platform]) || []
    const kept = game ? gunFor(game) : ''
    const hands = { right: 'right hand', left: 'left hand', both: 'both hands' }
    return {
      title: 'Light guns',
      lines: [
        kinds.length
          ? 'Choose the gun the game was made for. The game starts again.'
          : 'Walk up to a game for a light gun to plug one in.',
        `The gun points ${settings.gunAim > 0 ? '+' : ''}${settings.gunAim}° from the controller.`,
      ],
      buttons: [
        back,
        { label: `Held in: ${hands[settings.gunHands]}`, action: 'gun-hands' },
        { label: 'Aim lower', action: 'gun-down', disabled: settings.gunAim <= -45 },
        { label: 'Aim higher', action: 'gun-up', disabled: settings.gunAim >= 45 },
        { label: settings.gunDot ? 'Dot: on' : 'Dot: off', action: 'gun-dot' },
        { label: settings.gunKick > 0 ? 'Recoil: on' : 'Recoil: off', action: 'gun-kick' },
        ...(kinds.length
          ? [{ label: kept ? 'Unplug the gun' : 'No gun', action: 'gun none', disabled: !kept }]
          : []),
        ...kinds.map(({ id, name }) => ({
          label: `Plug in: ${name}`,
          action: `gun ${id}`,
          disabled: kept === id,
        })),
      ],
    }
  }
  if (state.page === 'tools')
    return {
      title: 'Tools and guests',
      lines: [
        view.said || 'A photo hangs itself up in your own living rooms.',
        'F is the flashlight, on a keyboard.',
      ],
      buttons: [
        back,
        { label: view.light ? 'Flashlight: on' : 'Flashlight: off', action: 'torch' },
        { label: 'Take a photo', action: 'photo' },
        {
          label: `Guests: ${{ none: 'nobody', some: 'a few', many: 'many' }[settings.visitors]}`,
          action: 'visitors',
        },
        {
          label: settings.waitTurn ? 'Guests finish first' : 'Guests make room',
          action: 'wait-turn',
          disabled: settings.visitors === 'none',
        },
        {
          label: `Outside: ${{ clock: 'as it is', day: 'day', evening: 'evening', night: 'night' }[settings.outside]}`,
          action: 'outside',
        },
        { label: settings.festive ? 'Holidays: on' : 'Holidays: off', action: 'festive' },
      ],
    }
  if (state.page === 'thing' && view.den) {
    const { den } = view
    const thing = den.things.find(({ id }) => id === den.chosen)
    const loose = thing && THINGS[thing.kind].mass > 0
    return {
      title: thing ? thingName(thing) : 'Nothing chosen',
      lines: [den.note || (thing ? '' : 'Point at a thing in the room first, or take it.')],
      buttons: [
        back,
        { label: 'Bring back from the bin', action: 'den undo', disabled: !den.canUndo },
        ...(thing
          ? [
              ...(plays(thing)
                ? [
                    { label: 'Play', action: 'den use', disabled: !thing.game },
                    { label: thing.on ? 'Switch off' : 'Switch on', action: 'den power' },
                    { label: 'Take the game out', action: 'den eject', disabled: !thing.game },
                  ]
                : []),
              ...extraButtons(thing)
                .slice(0, 6)
                .map(({ label, action, extra, disabled }) => ({
                  label,
                  action: `den ${action}${extra === undefined ? '' : ` ${extra}`}`,
                  disabled,
                })),
              ...(hasPlug(thing) ? [{ label: 'Plug into another TV', action: 'den cable' }] : []),
              ...(isTv(thing) || thing.kind === 'handheld' || thing.kind in LOUD
                ? [
                    { label: 'Quieter', action: 'den quieter', disabled: thing.volume <= 0 },
                    { label: 'Louder', action: 'den louder', disabled: thing.volume >= 1 },
                  ]
                : []),
              ...(thing.pages > 1
                ? [
                    {
                      label: `More games (${thing.page} of ${thing.pages})`,
                      action: 'den shelf-on',
                    },
                  ]
                : []),
              ...(loose
                ? [
                    {
                      label: thing.frozen ? 'Let it move' : 'Hold it in place',
                      action: 'den freeze',
                    },
                  ]
                : []),
              { label: 'Move it', action: 'den move' },
              { label: 'Turn it', action: 'den turn' },
              { label: 'Throw it away', action: 'den bin' },
            ]
          : []),
      ],
    }
  }
  const room = floors[floor]?.rooms[view.room]
  const { play } = view
  return {
    title: play ? play.name : room ? room.name : 'Welcome to the arcade',
    lines: play
      ? [play.help, [play.note, play.best ? `Your best: ${play.best}.` : ''].join(' ').trim()]
      : view.den
        ? denLine(view.den, view.inVr)
        : room?.kind === 'games'
          ? view.inVr
            ? [
                'Walk up to a game and take a ball, a dart or a mallet with the grip.',
                'Or point at a game and pull the trigger.',
              ]
            : [
                'Click a game to walk up to it and start.',
                'Hold the mouse button and let go to throw. Esc leaves.',
              ]
          : view.inVr
            ? [
                'Squeeze the grip to take a coin. Drop it in the slot.',
                'Left stick click starts, right stick click leaves.',
              ]
            : [
                'Click a cabinet to walk up to it. Click again for a coin.',
                'Arrows and Z, X, A, S play. 5 is a coin, 1 starts, Esc leaves.',
              ],
    buttons: [
      { label: 'Rooms and floors', action: 'rooms' },
      view.den
        ? { label: 'What I chose', action: 'thing' }
        : { label: 'This cabinet', action: 'cabinet', disabled: !view.game },
      { label: 'Light guns', action: 'guns' },
      { label: 'Friends', action: 'party' },
      { label: 'Tools and guests', action: 'tools' },
      { label: settings.move === 'walk' ? 'Moving: walk' : 'Moving: teleport', action: 'moving' },
      { label: settings.turn === 'snap' ? 'Turning: steps' : 'Turning: smooth', action: 'turn' },
      { label: settings.seated ? 'Sitting' : 'Standing', action: 'seated' },
      {
        label: `Graphics: ${{ auto: 'automatic', low: 'low', standard: 'standard', high: 'high' }[settings.quality]}`,
        action: 'quality',
      },
      { label: 'Lower eyes', action: 'shorter', disabled: settings.height <= -0.5 },
      { label: 'Raise eyes', action: 'taller', disabled: settings.height >= 0.5 },
      { label: settings.ambience > 0 ? 'Room sound: on' : 'Room sound: off', action: 'ambience' },
      { label: settings.attract ? 'Demo pictures: on' : 'Demo pictures: off', action: 'attract' },
      ...(state.headset ? [{ label: view.inVr ? 'Leave VR' : 'Enter VR', action: 'vr' }] : []),
    ],
  }
}

/** The next choice after the one a cabinet has now. */
export function nextChoice(cabinet: ArcadeCabinet, what: string): Partial<ArcadeCabinet> {
  const choices = {
    shape: SHAPES,
    style: STYLES,
    finish: FINISHES,
    marquee: MARQUEES,
    picture: PICTURES,
  }
  if (!(what in choices)) return {}
  const key = what as keyof typeof choices
  const list: readonly string[] = choices[key]
  const now = list.indexOf(cabinetLook(cabinet)[key])
  return { [key]: list[(now + 1) % list.length] }
}

/** The settings buttons of the board. */
export function settingFor(
  action: string,
  settings: ArcadeSettings,
): Partial<ArcadeSettings> | null {
  const eyes = (step: number) =>
    Math.round(Math.min(0.5, Math.max(-0.5, settings.height + step)) * 100) / 100
  switch (action) {
    case 'moving':
      return { move: settings.move === 'walk' ? 'teleport' : 'walk' }
    case 'turn':
      return { turn: settings.turn === 'snap' ? 'smooth' : 'snap' }
    case 'taller':
      return { height: eyes(0.05) }
    case 'shorter':
      return { height: eyes(-0.05) }
    case 'seated':
      return { seated: !settings.seated }
    case 'ambience':
      return { ambience: settings.ambience > 0 ? 0 : 0.4 }
    case 'gun-hands':
      return {
        gunHands: ({ right: 'left', left: 'both', both: 'right' } as const)[settings.gunHands],
      }
    case 'gun-up':
      return { gunAim: Math.min(45, settings.gunAim + 3) }
    case 'gun-down':
      return { gunAim: Math.max(-45, settings.gunAim - 3) }
    case 'gun-dot':
      return { gunDot: !settings.gunDot }
    case 'gun-kick':
      return { gunKick: settings.gunKick > 0 ? 0 : 0.6 }
    case 'visitors':
      return {
        visitors: ({ none: 'some', some: 'many', many: 'none' } as const)[settings.visitors],
      }
    case 'wait-turn':
      return { waitTurn: !settings.waitTurn }
    case 'outside':
      return {
        outside: ({ clock: 'day', day: 'evening', evening: 'night', night: 'clock' } as const)[
          settings.outside
        ],
      }
    case 'festive':
      return { festive: !settings.festive }
    case 'attract':
      return { attract: !settings.attract }
    case 'quality': {
      const all = ['auto', 'low', 'standard', 'high'] as const
      return { quality: all[(all.indexOf(settings.quality) + 1) % all.length] }
    }
    default:
      return null
  }
}

/** Puts a cabinet on another spot; what stands there takes its old one. */
export function moveCabinet(cabinets: ArcadeCabinet[], from: number, to: number) {
  return cabinets.map((cabinet) =>
    cabinet.spot === from
      ? { ...cabinet, spot: to }
      : cabinet.spot === to
        ? { ...cabinet, spot: from }
        : cabinet,
  )
}
