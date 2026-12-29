import { useEffect, useState } from 'react'
import { Button, tServer } from '@oneirodex/ui'
import type { Arcade } from '../arcadeScene'
import type { DenThingView, DenView } from './den'
import { extraButtons } from './extraButtons'
import { DRUMS, hasStep, STEPS, withStep } from './instruments'
import { hasPlug, isTv, THINGS } from './things'

type Do = Arcade['den']

/** A window of this computer on a TV. The browser asks which one, every time. */
async function lendWindow(id: string, act: Do, onProblem: (text: string) => void) {
  try {
    act('window', id, await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }))
  } catch (error) {
    // Closing the list of windows is not a problem.
    if ((error as Error).name !== 'NotAllowedError') onProblem('That window could not be shown.')
  }
}

function Words({ thing, act }: { thing: DenThingView; act: Do }) {
  const [text, setText] = useState(thing.text)
  useEffect(() => setText(thing.text), [thing.id, thing.text])
  const keep = () => text.trim() && text !== thing.text && act('write', thing.id, text.trim())
  return (
    <label>
      The sign says{' '}
      <input
        value={text}
        maxLength={24}
        onChange={(event) => setText(event.target.value)}
        onBlur={keep}
        onKeyDown={(event) => event.key === 'Enter' && keep()}
      />
    </label>
  )
}

function Drums({ thing, act }: { thing: DenThingView; act: Do }) {
  return (
    <>
      <label>
        Tempo{' '}
        <input
          type="range"
          min={40}
          max={240}
          step={5}
          value={thing.tempo}
          aria-valuetext={`${thing.tempo} beats a minute`}
          onChange={(event) => act('tempo', thing.id, Number(event.target.value))}
        />
      </label>
      <div className="od-arcade__beat">
        {DRUMS.map((name, drum) => (
          <div key={name} role="group" aria-label={tServer(name)}>
            <Button size="sm" onClick={() => act('hit', thing.id, drum)}>
              {tServer(name)}
            </Button>
            {Array.from({ length: STEPS }, (_, step) => (
              <button
                key={step}
                type="button"
                className="od-arcade__step"
                aria-label={`${name}, step ${step + 1}`}
                aria-pressed={hasStep(thing.notes, drum, step)}
                onClick={() => act('beat', thing.id, withStep(thing.notes, drum, step))}
              />
            ))}
          </div>
        ))}
      </div>
    </>
  )
}

/** Tapes, music, channels, signs and instruments, as buttons. */
export function ExtraControls({
  thing,
  den,
  act,
  onProblem,
}: {
  thing: DenThingView
  den: DenView
  act: Do
  onProblem: (text: string) => void
}) {
  const tv = isTv(thing)
  const speaker = hasPlug(thing) ? den.things.find(({ id }) => id === thing.tv) : thing
  const loud = tv || ['vcr', 'boombox', 'jukebox', 'guitar', 'drums'].includes(thing.kind)
  // A TV that shows a console is that console's.
  const used = tv && den.things.some(({ tv: to, on }) => on && to === thing.id)
  return (
    <>
      {extraButtons(thing).map(({ label, action, extra, disabled }) => (
        <Button
          key={label}
          disabled={disabled || used}
          onClick={() => act(action, thing.id, extra)}
        >
          {label}
        </Button>
      ))}
      {tv && den.channels.length > 1 ? (
        <label>
          Channel{' '}
          <select
            value={thing.channel || 1}
            disabled={used}
            onChange={(event) => act('channel', thing.id, Number(event.target.value))}
          >
            {den.channels.map((name, index) => (
              <option key={name} value={index + 1}>
                {index + 1}: {name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {tv && typeof navigator.mediaDevices?.getDisplayMedia === 'function' ? (
        <Button disabled={used} onClick={() => void lendWindow(thing.id, act, onProblem)}>
          Show a window of this computer
        </Button>
      ) : null}
      {thing.kind === 'jukebox' && thing.on && den.songs.length ? (
        <label>
          Song{' '}
          <select value="" onChange={(event) => act('song', thing.id, Number(event.target.value))}>
            <option value="">Choose a song</option>
            {den.songs.slice(0, 500).map((title, index) => (
              <option key={`${index} ${title}`} value={index}>
                {title}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {thing.kind === 'vcr' ? (
        <label>
          TV{' '}
          <select value={thing.tv} onChange={(event) => act('plug', thing.id, event.target.value)}>
            {thing.tv ? null : <option value="">Not plugged in</option>}
            {den.things.filter(isTv).map(({ id, kind }, index) => (
              <option key={id} value={id}>
                {index + 1}: {THINGS[kind].label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {thing.kind === 'neon' ? <Words thing={thing} act={act} /> : null}
      {thing.kind === 'drums' ? <Drums thing={thing} act={act} /> : null}
      {loud && speaker ? (
        <label>
          Volume{' '}
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={speaker.volume}
            onChange={(event) => act('volume', speaker.id, Number(event.target.value))}
          />
        </label>
      ) : null}
    </>
  )
}

/** A tape player, a boom box or a jukebox. */
export function Deck({
  thing,
  den,
  act,
  onProblem,
}: {
  thing: DenThingView
  den: DenView
  act: Do
  onProblem: (text: string) => void
}) {
  return (
    <li>
      <strong>{THINGS[thing.kind].label}</strong>{' '}
      <span>
        {thing.title || (thing.loaded ? 'Ready' : 'Nothing in it')}
        {thing.on ? ', on' : ''}
      </span>
      <div className="od-arcade__controls">
        <ExtraControls thing={thing} den={den} act={act} onProblem={onProblem} />
      </div>
    </li>
  )
}
