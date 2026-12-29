import { useState } from 'react'
import { Button } from '@oneirodex/ui'
import { checkCabinet, type ArcadeCabinet, type ArcadeCheck, type Shape } from '../api/arcade'
import { Choice, Field, FileChoice, TextField } from './ArcadeFields'
import { cabinetLook, USUAL_BUTTONS } from './cabinetLook'
import { CheckList } from './CheckList'
import { CORE_NAMES } from './engines'
import { GamePicker } from './GamePicker'
import {
  FINISH_LABELS,
  GLASS_LABELS,
  MARQUEE_LABELS,
  PANEL_LABELS,
  PICTURE_LABELS,
  SHAPE_LABELS,
  STYLE_LABELS,
} from './labels'
import { ModelParts } from './ModelParts'
import type { ArcadeBuilder } from './useArcadeBuilder'

const FROM_GAME = 'Follows the game'
/** What a cabinet button can press on the emulated pad. */
const BUTTON_NAMES: [number, string][] = [
  [0, 'B'],
  [8, 'A'],
  [1, 'Y'],
  [9, 'X'],
  [10, 'L'],
  [11, 'R'],
  [12, 'L2'],
  [13, 'R2'],
  [-1, 'Nothing'],
]
const MOST_GAMES = 12

function CheckGame({ uuid }: { uuid: string }) {
  const [checks, setChecks] = useState<ArcadeCheck[] | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <div>
      <Button
        disabled={busy}
        onClick={() => {
          setBusy(true)
          checkCabinet(uuid)
            .then(
              (answer) => setChecks(answer.checks),
              () =>
                setChecks([
                  { state: 'bad', title: 'The check did not work. Try again.', help: '' },
                ]),
            )
            .finally(() => setBusy(false))
        }}
      >
        Why does it not work?
      </Button>
      <div role="status">{checks ? <CheckList checks={checks} /> : null}</div>
    </div>
  )
}

/** Everything about one cabinet. `change` keeps each choice at once. */
export function CabinetEditor({
  cabinet,
  builder,
  moving,
  onMove,
  onChange,
  onRemove,
}: {
  cabinet: ArcadeCabinet
  builder: ArcadeBuilder
  moving: boolean
  onMove: () => void
  onChange: (change: Partial<ArcadeCabinet>) => void
  onRemove: () => void
}) {
  const look = cabinetLook(cabinet)
  const { games } = cabinet
  const [kept, setKept] = useState(false)
  const buttons = cabinet.buttons || USUAL_BUTTONS
  const swap = (index: number, other: number) => {
    const next = [...games]
    ;[next[index], next[other]] = [next[other], next[index]]
    onChange({ games: next })
  }
  return (
    <div className="od-arcade-build__cabinet">
      <div className="od-arcade__controls">
        <Button aria-pressed={moving} onClick={onMove}>
          {moving ? 'Leave it here' : 'Move it'}
        </Button>
        <Button variant="danger" onClick={onRemove}>
          Take it out
        </Button>
        <Button
          disabled={builder.saving}
          onClick={async () => {
            if (await builder.keepCabinet(cabinet.spot, games[0]?.name || 'Cabinet')) setKept(true)
          }}
        >
          Keep a copy
        </Button>
        {games[0] ? <CheckGame key={games[0].uuid} uuid={games[0].uuid} /> : null}
      </div>
      {kept ? (
        <p role="status">
          Kept. Put it on any free spot, or share it under Kept rooms and cabinets.
        </p>
      ) : null}
      {moving ? <p role="status">Choose a spot on the floor plan. A taken spot swaps.</p> : null}

      <fieldset>
        <legend>Games on it</legend>
        <ol className="od-arcade-build__on">
          {games.map((game, index) => (
            <li key={game.uuid}>
              <span>{game.name}</span>
              <label>
                <span className="od-arcade-build__hidden">Engine for {game.name}</span>
                <select
                  value={game.core || ''}
                  onChange={(event) =>
                    onChange({
                      games: games.map((item) =>
                        item === game ? { ...item, core: event.target.value } : item,
                      ),
                    })
                  }
                >
                  <option value="">Usual engine</option>
                  {game.platform.toUpperCase() === 'ARCADE'
                    ? Object.entries(CORE_NAMES).map(([core, name]) => (
                        <option key={core} value={core}>
                          {name}
                        </option>
                      ))
                    : null}
                </select>
              </label>
              <Button
                size="sm"
                disabled={index === 0}
                aria-label={`Put ${game.name} earlier`}
                onClick={() => swap(index, index - 1)}
              >
                Earlier
              </Button>
              <Button
                size="sm"
                disabled={games.length < 2}
                aria-label={`Take ${game.name} off this cabinet`}
                onClick={() => onChange({ games: games.filter((item) => item !== game) })}
              >
                Take off
              </Button>
            </li>
          ))}
        </ol>
        {games.length < MOST_GAMES ? (
          <details>
            <summary>Add another game to this cabinet</summary>
            <GamePicker
              label="Game"
              known={games.map(({ uuid }) => uuid)}
              onPick={(game) => onChange({ games: [...games, game] })}
            />
          </details>
        ) : null}
      </fieldset>

      <fieldset>
        <legend>The cabinet</legend>
        <div className="od-arcade-build__grid">
          <Choice<Shape>
            label="Shape"
            value={look.shape}
            options={SHAPE_LABELS}
            onChange={(shape) => onChange({ shape })}
          />
          <Choice
            label="Paint"
            value={cabinet.style}
            auto={FROM_GAME}
            options={STYLE_LABELS}
            onChange={(style) => onChange({ style })}
          />
          <Choice
            label="Finish"
            value={look.finish}
            options={FINISH_LABELS}
            onChange={(finish) => onChange({ finish })}
          />
          <Field label="Color">
            <input
              type="color"
              value={look.color}
              onChange={(event) => onChange({ color: event.target.value })}
            />
          </Field>
          <Field label="Second color">
            <input
              type="color"
              value={look.color2}
              onChange={(event) => onChange({ color2: event.target.value })}
            />
          </Field>
          <TextField
            label="Number"
            type="number"
            max={9999}
            value={cabinet.number ? String(cabinet.number) : ''}
            onKeep={(text) => onChange({ number: Number(text) || undefined })}
          />
          {cabinet.color || cabinet.color2 ? (
            <Button size="sm" onClick={() => onChange({ color: undefined, color2: undefined })}>
              Colors from the game
            </Button>
          ) : null}
        </div>
      </fieldset>

      <fieldset>
        <legend>Sign and screen</legend>
        <div className="od-arcade-build__grid">
          <Choice
            label="Sign"
            value={cabinet.marquee}
            auto={FROM_GAME}
            options={MARQUEE_LABELS}
            onChange={(marquee) => onChange({ marquee })}
          />
          <Choice
            label="Picture"
            value={cabinet.picture}
            auto={FROM_GAME}
            options={PICTURE_LABELS}
            onChange={(picture) => onChange({ picture })}
          />
          <Choice
            label="Glass"
            value={look.glass}
            options={GLASS_LABELS}
            onChange={(glass) => onChange({ glass })}
          />
        </div>
      </fieldset>

      <fieldset>
        <legend>Controls</legend>
        <div className="od-arcade-build__grid">
          <Choice
            label="Panel"
            value={cabinet.panel}
            auto={FROM_GAME}
            options={PANEL_LABELS}
            onChange={(panel) => onChange({ panel })}
          />
          {buttons.map((button, index) => (
            <Field key={index} label={`Button ${index + 1} presses`}>
              <select
                value={button}
                onChange={(event) =>
                  onChange({
                    buttons: buttons.map((item, at) =>
                      at === index ? Number(event.target.value) : item,
                    ),
                  })
                }
              >
                {BUTTON_NAMES.map(([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
          ))}
        </div>
        <label className="od-arcade__check">
          <input
            type="checkbox"
            checked={cabinet.four_way === true}
            onChange={(event) => onChange({ four_way: event.target.checked || undefined })}
          />
          The stick only goes up, down, left and right
        </label>
        {cabinet.buttons ? (
          <Button size="sm" onClick={() => onChange({ buttons: undefined })}>
            Usual buttons
          </Button>
        ) : null}
      </fieldset>

      <fieldset>
        <legend>Your own art and sound</legend>
        <div className="od-arcade-build__grid">
          {(
            [
              ['side', 'picture', 'Side art', 'Painted by the arcade'],
              ['marquee_art', 'picture', 'Sign art', 'Painted by the arcade'],
              ['bezel', 'picture', 'Frame around the screen', 'Painted by the arcade'],
              ['clip', 'clip', 'Clip while nobody plays', 'From the game'],
              ['sound', 'sound', 'Sound while nobody plays', 'From the clip'],
            ] as const
          ).map(([key, kind, label, none]) => (
            <FileChoice
              key={key}
              label={label}
              kind={kind}
              none={none}
              value={cabinet[key]}
              builder={builder}
              onChange={(id) => onChange({ [key]: id })}
            />
          ))}
          <FileChoice
            label="Own 3D model"
            kind="model"
            none="The drawn cabinet"
            value={cabinet.model}
            builder={builder}
            onChange={(model) => onChange({ model, parts: undefined })}
          />
        </div>
        <ModelParts cabinet={cabinet} builder={builder} onChange={onChange} />
      </fieldset>
    </div>
  )
}
