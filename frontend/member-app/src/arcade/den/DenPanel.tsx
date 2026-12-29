import { useEffect, useState } from 'react'
import { Button } from '@oneirodex/ui'
import { fetchSystems, type ArcadeGame } from '../../api/arcade'
import { GamePicker } from '../GamePicker'
import type { Arcade } from '../arcadeScene'
import type { DenThingView, DenView } from './den'
import { Deck, ExtraControls } from './DenExtras'
import { thingName } from './names'
import { isTv, LOADS, plays, THINGS } from './things'

type Do = Arcade['den']
const isDeck = ({ kind }: DenThingView) => kind in LOADS || kind === 'jukebox'

function Player({
  thing,
  den,
  systems,
  act,
}: {
  thing: DenThingView
  den: DenView
  systems: Record<string, string>
  act: Do
}) {
  const [choosing, setChoosing] = useState(false)
  const name = systems[thing.platform] || thing.platform
  const tv = den.things.find(({ id }) => id === thing.tv)
  const sound = thing.kind === 'handheld' ? thing : tv
  return (
    <li>
      <strong>{name}</strong>{' '}
      <span>
        {thing.game ? thing.game.name : 'No game in it'}
        {thing.on ? ', on' : ''}
      </span>
      <div className="od-arcade__controls">
        <Button
          disabled={!thing.game || den.focus === thing.id}
          onClick={() => act('use', thing.id)}
        >
          Play
        </Button>
        <Button disabled={!thing.game} onClick={() => act('power', thing.id)}>
          {thing.on ? 'Switch off' : 'Switch on'}
        </Button>
        <Button disabled={!thing.game} onClick={() => act('eject', thing.id)}>
          Take the game out
        </Button>
        <Button aria-expanded={choosing} onClick={() => setChoosing((now) => !now)}>
          Put in a game
        </Button>
        {thing.kind === 'console' ? (
          <label>
            TV{' '}
            <select
              value={thing.tv}
              onChange={(event) => act('plug', thing.id, event.target.value)}
            >
              {thing.tv ? null : <option value="">Not plugged in</option>}
              {den.things.filter(isTv).map(({ id, kind }, index) => (
                <option key={id} value={id}>
                  {index + 1}: {THINGS[kind].label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {sound ? (
          <label>
            Volume{' '}
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={sound.volume}
              onChange={(event) => act('volume', sound.id, Number(event.target.value))}
            />
          </label>
        ) : null}
      </div>
      {choosing ? (
        <GamePicker
          label={`A game for ${name}`}
          platform={thing.platform}
          known={thing.game ? [thing.game.uuid] : []}
          onPick={(game: ArcadeGame) => {
            act('insert', thing.id, game)
            setChoosing(false)
          }}
        />
      ) : null}
    </li>
  )
}

/** Everything a living room can do, as buttons: for keyboards, and for people who cannot aim. */
export function DenPanel({
  den,
  act,
  onProblem,
}: {
  den: DenView
  act: Do
  onProblem: (text: string) => void
}) {
  const [systems, setSystems] = useState<Record<string, string>>({})
  const [chosen, setChosen] = useState('')
  useEffect(() => {
    let gone = false
    fetchSystems().then(
      (answer) =>
        !gone &&
        setSystems(
          Object.fromEntries(answer.systems.map(({ platform, name }) => [platform, name])),
        ),
      () => {},
    )
    return () => {
      gone = true
    }
  }, [])
  // What was clicked in the room is what the buttons are about.
  useEffect(() => {
    if (den.chosen) setChosen(den.chosen)
  }, [den.chosen])
  const thing = den.things.find(({ id }) => id === chosen) || den.things[0]
  const machines = den.things.filter(plays)
  const decks = den.things.filter(isDeck)
  const loose = thing && THINGS[thing.kind].mass > 0
  return (
    <section className="od-arcade__den" aria-label="Things in this room">
      {den.held ? (
        <div className="od-arcade__controls" role="group" aria-label="In your hand">
          {den.book ? (
            <>
              <span>
                {den.book.title}, page {den.book.page} of {den.book.pages}
              </span>
              <Button disabled={den.book.page <= 1} onClick={() => act('last-page')}>
                Page back
              </Button>
              <Button disabled={den.book.page >= den.book.pages} onClick={() => act('next-page')}>
                Next page
              </Button>
            </>
          ) : null}
          <Button onClick={() => act('drop')}>Put it down</Button>
          <Button onClick={() => act('throw')}>Throw it</Button>
        </div>
      ) : null}
      {machines.length || decks.length ? (
        <ul className="od-arcade__machines">
          {machines.map((item) => (
            <Player key={item.id} thing={item} den={den} systems={systems} act={act} />
          ))}
          {decks.map((item) => (
            <Deck key={item.id} thing={item} den={den} act={act} onProblem={onProblem} />
          ))}
        </ul>
      ) : null}
      {thing ? (
        <div className="od-arcade__controls" role="group" aria-label="One thing">
          <label>
            Thing{' '}
            <select value={thing.id} onChange={(event) => setChosen(event.target.value)}>
              {den.things.map((item, index) => (
                <option key={item.id} value={item.id}>
                  {index + 1}: {thingName(item, systems)}
                </option>
              ))}
            </select>
          </label>
          {isDeck(thing) ? null : (
            <ExtraControls thing={thing} den={den} act={act} onProblem={onProblem} />
          )}
          {loose ? (
            <>
              <Button disabled={thing.frozen} onClick={() => act('hold', thing.id)}>
                {thing.kind === 'book' ? 'Read it' : 'Pick it up'}
              </Button>
              <Button aria-pressed={thing.frozen} onClick={() => act('freeze', thing.id)}>
                {thing.frozen ? 'Let it move' : 'Hold it in place'}
              </Button>
            </>
          ) : null}
          {thing.kind === 'lamp' ? (
            <Button onClick={() => act('use', thing.id)}>
              {thing.on ? 'Lamp off' : 'Lamp on'}
            </Button>
          ) : null}
          {thing.pages > 1 ? (
            <Button onClick={() => act('shelf-on', thing.id)}>
              More games ({thing.page} of {thing.pages})
            </Button>
          ) : null}
          <Button onClick={() => act('move', thing.id)}>Move it</Button>
          <Button onClick={() => act('turn', thing.id)}>Turn it</Button>
          <Button onClick={() => act('bin', thing.id)}>Throw it away</Button>
          <Button disabled={!den.canUndo} onClick={() => act('undo')}>
            Bring back from the bin
          </Button>
        </div>
      ) : null}
    </section>
  )
}
