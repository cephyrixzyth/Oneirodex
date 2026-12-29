import { useState } from 'react'
import { Button } from '@oneirodex/ui'
import type { ArcadeRoom, ArcadeRule } from '../api/arcade'
import { Choice, Field, FileChoice } from './ArcadeFields'
import type { ArcadeBuilder } from './useArcadeBuilder'

const WHEN: Record<ArcadeRule['when'], string> = {
  enter: 'I come in',
  coin: 'a coin drops',
  play: 'a game starts',
  leave: 'I leave a game',
  visitor: 'a guest starts to play',
  time: 'it is this time',
}
const DO: Record<ArcadeRule['do'], string> = {
  lights: 'the lights change color',
  flash: 'the lights blink slowly',
  dark: 'it gets dark',
  sound: 'a sound plays',
  music: 'the music changes',
  say: 'the arcade says something',
}
const AT_CABINET = ['coin', 'play', 'leave']
const LIGHTS = ['lights', 'flash', 'dark']
const MOST = 24
const [FIRST_COLOR] = ['#ff3355']

/** A rule as a sentence. */
export function ruleText(rule: ArcadeRule, nameOf: (file: number) => string) {
  const when =
    rule.when === 'time'
      ? `At ${rule.at}`
      : `When ${WHEN[rule.when]}${rule.spot === undefined ? '' : ` at spot ${rule.spot + 1}`}`
  const what =
    rule.do === 'say'
      ? `the arcade says “${rule.text}”`
      : rule.file
        ? `${DO[rule.do]}: ${nameOf(rule.file)}`
        : DO[rule.do]
  const long = !LIGHTS.includes(rule.do)
    ? ''
    : rule.seconds
      ? ` for ${rule.seconds} seconds`
      : ' until I leave the room'
  return `${when}, ${what}${long}.`
}

/** What a room does when something happens in it. */
export function RulesEditor({ room, builder }: { room: ArcadeRoom; builder: ArcadeBuilder }) {
  const [rule, setRule] = useState<ArcadeRule>({
    when: room.kind === 'den' ? 'enter' : 'coin',
    do: 'lights',
    color: FIRST_COLOR,
    seconds: 5,
    at: '18:30',
  })
  const change = (next: Partial<ArcadeRule>) => setRule((now) => ({ ...now, ...next }))
  const light = LIGHTS.includes(rule.do)
  const plays = rule.do === 'sound' || rule.do === 'music'
  const ready = plays ? Boolean(rule.file) : rule.do !== 'say' || Boolean(rule.text?.trim())
  const den = room.kind === 'den'
  /** Only what belongs to this kind of rule. */
  const whole = (): ArcadeRule => ({
    when: rule.when,
    do: rule.do,
    ...(rule.when === 'time' ? { at: rule.at } : {}),
    ...(AT_CABINET.includes(rule.when) && rule.spot !== undefined ? { spot: rule.spot } : {}),
    ...(light ? { seconds: rule.seconds } : {}),
    ...(light && rule.do !== 'dark' ? { color: rule.color } : {}),
    ...(plays ? { file: rule.file } : {}),
    ...(rule.do === 'say' ? { text: rule.text } : {}),
  })
  const nameOf = (file: number) => builder.files.find(({ id }) => id === file)?.title || 'a sound'
  return (
    <details>
      <summary>What happens in this room ({room.rules.length})</summary>
      <ul className="od-arcade-build__files">
        {room.rules.map((item, index) => {
          const text = ruleText(item, nameOf)
          return (
            <li key={`${index} ${text}`}>
              <span>{text}</span>
              <Button
                size="sm"
                aria-label={`Remove: ${text}`}
                onClick={() =>
                  builder.save((now) => ({ rules: now.rules.filter((_rule, at) => at !== index) }))
                }
              >
                Remove
              </Button>
            </li>
          )
        })}
      </ul>
      <fieldset>
        <legend>Add a rule</legend>
        <div className="od-arcade-build__grid">
          <Choice
            label="When"
            value={rule.when}
            options={
              Object.fromEntries(
                Object.entries(WHEN).filter(([key]) => !den || key === 'enter' || key === 'time'),
              ) as Record<ArcadeRule['when'], string>
            }
            onChange={(when) => when && change({ when })}
          />
          {rule.when === 'time' ? (
            <Field label="Time">
              <input
                type="time"
                required
                value={rule.at}
                onChange={(event) => event.target.value && change({ at: event.target.value })}
              />
            </Field>
          ) : null}
          {AT_CABINET.includes(rule.when) && room.cabinets.length ? (
            <Choice
              label="Where"
              value={rule.spot === undefined ? undefined : String(rule.spot)}
              auto="At any cabinet"
              options={Object.fromEntries(
                room.cabinets.map(({ spot, games }) => [
                  String(spot),
                  `Spot ${spot + 1}: ${games[0]?.name || 'a game you cannot see'}`,
                ]),
              )}
              onChange={(spot) => change({ spot: spot === undefined ? undefined : Number(spot) })}
            />
          ) : null}
          <Choice
            label="Then"
            value={rule.do}
            options={DO}
            onChange={(what) => what && change({ do: what })}
          />
          {light && rule.do !== 'dark' ? (
            <Field label="Color of the lights">
              <input
                type="color"
                value={rule.color}
                onChange={(event) => change({ color: event.target.value })}
              />
            </Field>
          ) : null}
          {light ? (
            <Choice
              label="For"
              value={String(rule.seconds)}
              options={{
                '2': '2 seconds',
                '5': '5 seconds',
                '15': '15 seconds',
                '60': '1 minute',
                '0': 'Until I leave the room',
              }}
              onChange={(seconds) => change({ seconds: Number(seconds) })}
            />
          ) : null}
          {plays ? (
            <FileChoice
              label="Sound"
              kind="sound"
              none="Choose a sound"
              value={rule.file}
              builder={builder}
              onChange={(file) => change({ file })}
            />
          ) : null}
          {rule.do === 'say' ? (
            <Field label="Words">
              <input
                maxLength={120}
                value={rule.text || ''}
                onChange={(event) => change({ text: event.target.value })}
              />
            </Field>
          ) : null}
          <Button
            disabled={!ready || room.rules.length >= MOST}
            onClick={() => builder.save((now) => ({ rules: [...now.rules, whole()] }))}
          >
            Add this rule
          </Button>
        </div>
      </fieldset>
    </details>
  )
}
