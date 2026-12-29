import type { PartyList } from '../../api/arcadeParty'
import type { ArcadeBoard, ArcadeView } from '../arcadeScene'
import type { Person, PartyState } from './party'

export interface PartyBoardState {
  state: PartyState
  list: PartyList | null
}
const MOST = 12

const line = (person: Person) =>
  [
    `${person.name}${person.me ? ' (you)' : ''}${person.host ? ', host' : ''}`,
    person.line === 'on' ? '' : 'connecting…',
    person.silenced || person.muted ? 'muted' : '',
    person.playing?.game ? `plays ${person.playing.game.name}` : '',
  ]
    .filter(Boolean)
    .join(', ')

/** The friends page of the board in the arcade. */
export function partyBoard({ state, list }: PartyBoardState, view: ArcadeView): ArcadeBoard {
  const back = { label: 'Back', action: 'main' }
  if (state.status !== 'in') {
    const parties = list?.parties || []
    return {
      title: 'Friends',
      lines: [
        state.status === 'joining'
          ? 'Going in…'
          : state.problem ||
            (parties.length
              ? 'Friends are in the arcade right now.'
              : 'Nobody is in the arcade right now. Open yours, and friends can walk in.'),
      ],
      buttons: [
        back,
        { label: 'Open to my friends', action: 'party open', disabled: state.status !== 'off' },
        ...parties
          .filter(({ mine }) => !mine)
          .slice(0, MOST - 2)
          .map((party) => ({
            label: `Join ${party.host}`,
            action: `party join ${party.id}`,
            disabled: party.locked || state.status !== 'off',
          })),
      ],
    }
  }
  const others = state.people.filter(({ me }) => !me)
  const { friend } = view
  return {
    title: 'Friends',
    lines: [...(state.problem ? [state.problem] : []), ...state.people.map(line)].slice(0, 7),
    buttons: [
      back,
      {
        label: state.mic === 'on' ? 'My microphone: on' : 'My microphone: off',
        action: 'party mic',
        disabled: !state.voice,
      },
      ...others
        .filter(({ asks }) => asks !== null)
        .flatMap(({ name, seat }) => [
          { label: `${name} may play`, action: `party yes ${seat}` },
          { label: `Not now, ${name}`, action: `party no ${seat}` },
        ]),
      ...(friend
        ? friend.as !== null || state.with
          ? [{ label: 'Only watch', action: 'party stop' }]
          : [
              { label: 'Play as player two', action: `party ask ${friend.seat} 1` },
              { label: 'Ask for a turn', action: `party ask ${friend.seat} 0` },
            ]
        : []),
      ...others.map(({ name, seat, muted }) => ({
        label: muted ? `Hear ${name}` : `Mute ${name}`,
        action: `party mute ${seat}`,
      })),
      ...(state.host
        ? [
            { label: 'Call everybody to me', action: 'party come' },
            {
              label: state.party?.locked ? 'Door: locked' : 'Door: open',
              action: 'party lock',
            },
          ]
        : []),
      { label: state.host ? 'End for everybody' : 'Leave my friends', action: 'party leave' },
    ].slice(0, MOST + 2),
  }
}

/** Does what a button of that page says. */
export function partyAction(
  hook: import('./useParty').PartyHook,
  words: string[],
  place: import('../../api/arcadeParty').PartyPlace,
) {
  const { party, state } = hook
  const [what, first, second] = words
  const seat = Number(first)
  const muted = state.people.find((person) => person.seat === seat)?.muted
  if (what === 'open') void party.start(true, [], place)
  else if (what === 'join') void party.join(seat)
  else if (what === 'mic') void party.talk(state.mic !== 'on')
  else if (what === 'yes' || what === 'no') party.answer(seat, what === 'yes')
  else if (what === 'ask') party.ask(seat, second === '0' ? 0 : 1)
  else if (what === 'stop') party.stopAlong()
  else if (what === 'mute') party.mute(seat, !muted)
  else if (what === 'lock') void party.control({ locked: !state.party?.locked })
  else if (what === 'come') {
    const pose = hook.arcade.current?.pose()
    if (pose) party.come(pose)
  } else if (what === 'leave') void (state.host ? party.control({ end: true }) : party.leave())
}
