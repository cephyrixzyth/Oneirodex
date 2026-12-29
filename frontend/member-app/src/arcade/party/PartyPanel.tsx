import { useState } from 'react'
import { Button } from '@oneirodex/ui'
import { HATS, TINTS, type Hat, type PartyPlace, type Tint } from '../../api/arcadeParty'
import type { ArcadeView } from '../arcadeScene'
import { TINT } from './figure'
import type { Person } from './party'
import type { PartyHook } from './useParty'

const TINT_LABELS: Record<Tint, string> = {
  coral: 'Coral',
  amber: 'Amber',
  lime: 'Lime',
  mint: 'Mint',
  sky: 'Sky blue',
  indigo: 'Indigo',
  violet: 'Violet',
  rose: 'Rose',
}
const HAT_LABELS: Record<Hat, string> = {
  none: 'No hat',
  cap: 'Cap',
  beanie: 'Woolly hat',
  top: 'Top hat',
  crown: 'Crown',
  party: 'Party hat',
  headphones: 'Headphones',
  propeller: 'Propeller hat',
}

function FigureFields({ figure, setFigure }: Pick<PartyHook, 'figure' | 'setFigure'>) {
  return (
    <div className="od-arcade__controls">
      <label>
        My color{' '}
        <select
          value={figure.color}
          onChange={(event) => setFigure({ ...figure, color: event.target.value as Tint })}
        >
          {TINTS.map((tint) => (
            <option key={tint} value={tint}>
              {TINT_LABELS[tint]}
            </option>
          ))}
        </select>
      </label>
      <span className="od-arcade__tint" style={{ backgroundColor: TINT[figure.color] }} />
      <label>
        My hat{' '}
        <select
          value={figure.hat}
          onChange={(event) => setFigure({ ...figure, hat: event.target.value as Hat })}
        >
          {HATS.map((hat) => (
            <option key={hat} value={hat}>
              {HAT_LABELS[hat]}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

function Invite({ hook, onDone }: { hook: PartyHook; onDone: (ids: number[]) => void }) {
  const [chosen, setChosen] = useState<number[]>([])
  const here = new Set(hook.state.people.map(({ user }) => user))
  const friends = (hook.list?.friends || []).filter(({ id }) => !here.has(id))
  if (!friends.length)
    return (
      <p>
        {hook.list?.friends.length
          ? 'All your friends are here.'
          : 'You have no friends on this server yet. Add them under Friends first.'}
      </p>
    )
  return (
    <fieldset className="od-arcade__invite">
      <legend>Invite</legend>
      {friends.map(({ id, name }) => (
        <label key={id}>
          <input
            type="checkbox"
            checked={chosen.includes(id)}
            onChange={(event) =>
              setChosen((now) =>
                event.target.checked ? [...now, id] : now.filter((other) => other !== id),
              )
            }
          />{' '}
          {name}
        </label>
      ))}
      <Button
        disabled={!chosen.length}
        onClick={() => {
          onDone(chosen)
          setChosen([])
        }}
      >
        Send invitations
      </Button>
    </fieldset>
  )
}

function PersonRow({ hook, person }: { hook: PartyHook; person: Person }) {
  const { party, state, goTo } = hook
  const { seat, user, name, playing } = person
  const twice = state.people.filter((other) => other.user === user).length > 1
  const label = twice ? `${name} (${person.headset ? 'headset' : 'screen'})` : name
  const pose = () => party.friends().find((friend) => friend.seat === seat)?.pose
  return (
    <li>
      <div className="od-arcade__person">
        <span className="od-arcade__tint" style={{ backgroundColor: TINT[person.color] }} />
        <strong>{label}</strong>
        <span>
          {[
            person.me ? 'you' : '',
            person.host ? 'host' : '',
            person.headset && !twice ? 'in a headset' : '',
            person.line === 'connecting' ? 'connecting…' : '',
            person.line === 'lost' ? 'connection lost, trying again…' : '',
            person.silenced ? 'silenced by the host' : person.talks ? '' : 'no voice',
            playing ? `plays ${playing.game?.name || 'a game you cannot see'}` : '',
            person.along !== null ? 'plays in your game' : '',
          ]
            .filter(Boolean)
            .join(', ')}
        </span>
      </div>
      {person.me ? null : (
        <div className="od-arcade__controls">
          {person.asks !== null ? (
            <>
              <Button variant="primary" onClick={() => party.answer(seat, true)}>
                {person.asks ? `Let ${name} be player two` : `Let ${name} take over`}
              </Button>
              <Button onClick={() => party.answer(seat, false)}>Not now</Button>
            </>
          ) : null}
          {person.along !== null ? (
            <Button onClick={() => party.takeBack(seat)}>Take the buttons back</Button>
          ) : null}
          {playing?.game ? (
            <Button
              onClick={() => {
                const at = pose()
                if (at) goTo({ ...at, key: playing.key }, seat)
              }}
            >
              Watch
            </Button>
          ) : null}
          <Button
            disabled={person.line !== 'on'}
            onClick={() => {
              const at = pose()
              if (at) goTo(at)
            }}
          >
            Go to {name}
          </Button>
          <Button onClick={() => party.mute(seat, !person.muted)}>
            {person.muted ? 'Hear again' : 'Mute for me'}
          </Button>
          {state.host && !person.host ? (
            <>
              <Button
                onClick={() =>
                  void party.control(person.silenced ? { unsilence: user } : { silence: user })
                }
              >
                {person.silenced ? 'Let them talk' : 'Mute for everybody'}
              </Button>
              <Button variant="danger" onClick={() => void party.control({ remove: user })}>
                Remove
              </Button>
            </>
          ) : null}
        </div>
      )}
    </li>
  )
}

/** Friends in the arcade: open it, walk into somebody's, and everything about being there together. */
export function PartyPanel({
  hook,
  view,
  place,
  linked,
}: {
  hook: PartyHook
  view: ArcadeView
  place: PartyPlace
  /** The party of a link somebody sent. */
  linked: number
}) {
  const { party, state, list } = hook
  const [open, setOpen] = useState(true)
  const waiting = (list?.parties || []).filter(({ mine }) => !mine)
  const asks = state.people.filter((person) => person.asks !== null)
  const { friend } = view
  const inside = state.status === 'in'
  return (
    <section aria-labelledby="od-arcade-friends" className="od-arcade__party">
      <h2 id="od-arcade-friends">
        Friends{inside ? `, ${state.people.length} in this arcade` : ''}
      </h2>
      <p role="status">
        {state.problem ||
          (asks.length ? `${asks.map(({ name }) => name).join(' and ')} would like to play.` : '')}
      </p>
      {state.mic === 'refused' ? (
        <p role="alert">
          The microphone did not open. It needs your permission in the browser, and an address that
          starts with https.
        </p>
      ) : null}
      {friend && inside ? (
        <div
          className="od-arcade__controls"
          role="group"
          aria-label={`Playing with ${friend.name}`}
        >
          {state.with?.seat === friend.seat ? (
            <>
              <span role="status">
                {state.with.agreed
                  ? state.with.as
                    ? 'You are player two.'
                    : `You play in ${friend.name}'s place.`
                  : `Asked ${friend.name}…`}
              </span>
              <Button onClick={() => party.stopAlong()}>Only watch</Button>
            </>
          ) : view.game ? (
            <>
              {view.machine ? null : (
                <Button onClick={() => hook.arcade.current?.coin()}>Watch {friend.name}</Button>
              )}
              <Button
                variant="primary"
                onClick={() => {
                  if (!view.machine) hook.arcade.current?.coin()
                  party.ask(friend.seat, 1)
                }}
              >
                Play as player two
              </Button>
              <Button
                onClick={() => {
                  if (!view.machine) hook.arcade.current?.coin()
                  party.ask(friend.seat, 0)
                }}
              >
                Ask for a turn
              </Button>
            </>
          ) : null}
        </div>
      ) : null}
      {inside ? (
        <>
          <ul className="od-arcade__people">
            {state.people.map((person) => (
              <PersonRow key={person.seat} hook={hook} person={person} />
            ))}
          </ul>
          <div className="od-arcade__controls" role="group" aria-label="This party">
            <Button
              aria-pressed={state.mic === 'on'}
              disabled={!state.voice}
              onClick={() => void party.talk(state.mic !== 'on')}
            >
              {state.mic === 'on' ? 'Turn my microphone off' : 'Talk to the others'}
            </Button>
            {state.host ? (
              <>
                <Button
                  onClick={() => {
                    const pose = hook.arcade.current?.pose()
                    if (pose) party.come(pose)
                  }}
                >
                  Call everybody to me
                </Button>
                <Button onClick={() => void party.control({ resync: true })}>
                  Connect everybody again
                </Button>
                <Button variant="danger" onClick={() => void party.control({ end: true })}>
                  End for everybody
                </Button>
              </>
            ) : (
              <Button onClick={() => void party.leave()}>Leave</Button>
            )}
          </div>
          {state.voice ? null : <p>Voice is off for you here.</p>}
          {state.host && state.party ? (
            <details>
              <summary>Who may come in, and what they may do</summary>
              <div className="od-arcade__invite">
                {(
                  [
                    ['open_to_friends', 'All my friends may walk in'],
                    ['locked', 'Lock the door: nobody new comes in'],
                    ['guests_move', 'Guests may move things in my living rooms, and it stays so'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key}>
                    <input
                      type="checkbox"
                      checked={state.party![key]}
                      onChange={(event) => void party.control({ [key]: event.target.checked })}
                    />{' '}
                    {label}
                  </label>
                ))}
              </div>
              <Invite hook={hook} onDone={(invite) => void party.control({ invite })} />
            </details>
          ) : null}
        </>
      ) : (
        <>
          {waiting.length ? (
            <ul className="od-arcade__people">
              {waiting.map((card) => (
                <li key={card.id}>
                  <div className="od-arcade__person">
                    <strong>{card.host}&apos;s arcade</strong>
                    <span>
                      {card.people.join(', ')}
                      {card.locked ? ', the door is locked' : ''}
                    </span>
                  </div>
                  <Button
                    variant={card.id === linked || waiting.length === 1 ? 'primary' : undefined}
                    disabled={card.locked || state.status === 'joining'}
                    onClick={() => void party.join(card.id)}
                  >
                    Join {card.host}
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p>
              {linked
                ? 'The party you were invited to is over, or not yours to join.'
                : 'None of your friends is in the arcade right now. Open yours, and up to five others can be in it with you, in a headset or on a screen.'}
            </p>
          )}
          <div className="od-arcade__controls">
            <label>
              <input
                type="checkbox"
                checked={open}
                onChange={(event) => setOpen(event.target.checked)}
              />{' '}
              All my friends may walk in
            </label>
            <Button
              disabled={state.status === 'joining'}
              onClick={() => void party.start(open, [], place)}
            >
              Open my arcade to friends
            </Button>
          </div>
        </>
      )}
      <FigureFields figure={hook.figure} setFigure={hook.setFigure} />
    </section>
  )
}
