import { useEffect, useState } from 'react'
import { Button } from '@oneirodex/ui'
import {
  fetchSystems,
  THING_KINDS,
  type ArcadeGame,
  type ArcadeRoom,
  type ArcadeSystem,
  type ArcadeThing,
  type ThingKind,
} from '../api/arcade'
import { fetchGuides, type Guide } from '../api/guides'
import { fetchMusic, type Album } from '../api/music'
import { Choice, Field, FileChoice, TextField } from './ArcadeFields'
import { thingName } from './den/names'
import {
  footprint,
  hasPlug,
  isTv,
  newId,
  plays,
  restHeight,
  sizeOf,
  THINGS,
  tidy,
  yawOf,
  yawTurn,
} from './den/things'
import { GamePicker } from './GamePicker'
import { DEN_DEPTH, HALL } from './layout'
import type { ArcadeBuilder } from './useArcadeBuilder'

const HALF_X = HALL.width / 2
const HALF_Z = DEN_DEPTH / 2
const TURNS: Record<string, string> = {
  '0': 'To the door',
  '1': 'To the door and right',
  '2': 'To the right',
  '3': 'To the back and right',
  '4': 'To the back',
  '-3': 'To the back and left',
  '-2': 'To the left',
  '-1': 'To the door and left',
}
const SIZES: Record<string, string> = { '0.7': 'Small', '1.4': 'Large', '2': 'Very large' }
/** What only makes sense for one system. */
const needsSystem = (kind: ThingKind) => ['console', 'handheld', 'shelf'].includes(kind)
/** What only makes sense with a file of the member. */
const NEEDS_FILE: Partial<Record<ThingKind, { kind: 'clip' | 'sound' | 'model'; label: string }>> =
  {
    tape: { kind: 'clip', label: 'What is on the tape' },
    cassette: { kind: 'sound', label: 'What is on the cassette' },
    model: { kind: 'model', label: 'The model' },
  }
const RESIZABLE: ThingKind[] = ['poster', 'neon', 'window', 'model']
const needsGame = (kind: ThingKind) => ['media', 'book'].includes(kind)

/** A new thing, somewhere it does not lie in the way. */
export function newThing(
  things: ArcadeThing[],
  kind: ThingKind,
  more: Partial<ArcadeThing> = {},
): ArcadeThing {
  const id = newId(things)
  if (THINGS[kind].wall) {
    const height = THINGS[kind].size[1]
    const onWall = things.filter((thing) => thing.kind === kind).length
    const z = tidy(HALF_Z - 1.6 - (onWall % 5) * 1.1)
    return {
      id,
      kind,
      at: [tidy(-HALF_X + 0.03), Math.max(0.3, tidy(1.7 - height / 2)), z],
      turn: yawTurn(Math.PI / 2),
      ...more,
    }
  }
  const [x, z] = [tidy(-1.8 + (things.length % 7) * 0.6), 1.9]
  const thing = { id, kind, at: [x, 0, z] as ArcadeThing['at'], turn: yawTurn(0), ...more }
  return { ...thing, at: [x, restHeight([...things, thing], id, x, z), z] }
}

/** Puts a thing elsewhere: things come to lie on what stands there, posters hang on a wall. */
export function putAt(things: ArcadeThing[], id: string, x: number, z: number): ArcadeThing[] {
  return things.map((thing) => {
    if (thing.id !== id) return thing
    const [w, , d] = sizeOf(thing)
    if (THINGS[thing.kind].wall) {
      const sideways = Math.abs(x) / HALF_X > Math.abs(z) / HALF_Z
      const limit = (value: number, most: number) =>
        tidy(Math.max(-most + w / 2, Math.min(most - w / 2, value)))
      return sideways
        ? {
            ...thing,
            at: [tidy(Math.sign(x) * (HALF_X - 0.03)), thing.at[1], limit(z, HALF_Z)],
            turn: yawTurn((-Math.sign(x) * Math.PI) / 2),
          }
        : {
            ...thing,
            at: [limit(x, HALF_X), thing.at[1], tidy(Math.sign(z || -1) * (HALF_Z - 0.03))],
            turn: yawTurn(z > 0 ? Math.PI : 0),
          }
    }
    const edge = Math.min(w, d) / 2
    const [toX, toZ] = [
      tidy(Math.max(-HALF_X + edge, Math.min(HALF_X - edge, x))),
      tidy(Math.max(-HALF_Z + edge, Math.min(HALF_Z - edge, z))),
    ]
    return { ...thing, at: [toX, tidy(restHeight(things, id, toX, toZ)), toZ] }
  })
}

/** A place in metres that is kept once somebody lets go of the slider. */
function Slider({
  label,
  value,
  most,
  onKeep,
}: {
  label: string
  value: number
  most: number
  onKeep: (value: number) => void
}) {
  const [now, setNow] = useState(value)
  useEffect(() => setNow(value), [value])
  const keep = () => Math.abs(now - value) > 0.01 && onKeep(now)
  return (
    <Field label={label}>
      <input
        type="range"
        min={-most}
        max={most}
        step={0.05}
        value={now}
        aria-valuetext={`${now.toFixed(1)} metres from the middle`}
        onChange={(event) => setNow(Number(event.target.value))}
        onPointerUp={keep}
        onKeyUp={keep}
        onBlur={keep}
      />
    </Field>
  )
}

function Guides({
  thing,
  onChange,
}: {
  thing: ArcadeThing
  onChange: (body: Partial<ArcadeThing>) => void
}) {
  const [guides, setGuides] = useState<Guide[] | null>(null)
  const uuid = thing.game?.uuid
  useEffect(() => {
    if (!uuid) return undefined
    const controller = new AbortController()
    fetchGuides(uuid, { signal: controller.signal }).then(setGuides, () => {
      if (!controller.signal.aborted) setGuides([])
    })
    return () => controller.abort()
  }, [uuid])
  if (!guides) return null
  if (!guides.length)
    return <p>This game has no manual or walkthrough yet. Add one on the page of the game.</p>
  return (
    <Choice
      label="What it says"
      value={thing.guide ? String(thing.guide) : undefined}
      auto="Choose a manual"
      options={Object.fromEntries(guides.map(({ id, title }) => [String(id), title]))}
      onChange={(id) => onChange({ guide: id ? Number(id) : undefined })}
    />
  )
}

function Plan({
  things,
  chosen,
  onChoose,
  onPut,
}: {
  things: ArcadeThing[]
  chosen: string
  onChoose: (id: string) => void
  onPut: (x: number, z: number) => void
}) {
  // Large things first, so that what stands on them can be clicked.
  const shown = [...things].sort((a, b) => {
    const [aw, , ad] = sizeOf(a)
    const [bw, , bd] = sizeOf(b)
    return bw * bd - aw * ad || a.at[1] - b.at[1]
  })
  return (
    <div
      className="od-arcade-build__plan od-arcade-build__plan--den"
      role="group"
      aria-label="Floor plan"
      onClick={(event) => {
        if (event.target !== event.currentTarget || !chosen) return
        const box = event.currentTarget.getBoundingClientRect()
        onPut(
          ((event.clientX - box.left) / box.width - 0.5) * HALL.width,
          ((event.clientY - box.top) / box.height - 0.5) * DEN_DEPTH,
        )
      }}
    >
      {shown.map((thing) => {
        const { minX, maxX, minZ, maxZ } = footprint(thing)
        const name = thingName({
          ...thing,
          platform: thing.platform || '',
          game: thing.game || null,
        })
        return (
          <button
            key={thing.id}
            type="button"
            className="od-arcade-build__spot od-arcade-build__thing"
            data-taken=""
            aria-pressed={chosen === thing.id}
            aria-label={name}
            title={name}
            style={{
              left: `${((minX + maxX) / 2 / HALL.width + 0.5) * 100}%`,
              top: `${((minZ + maxZ) / 2 / DEN_DEPTH + 0.5) * 100}%`,
              width: `${(Math.max(0.3, maxX - minX) / HALL.width) * 100}%`,
              height: `${(Math.max(0.3, maxZ - minZ) / DEN_DEPTH) * 100}%`,
            }}
            onClick={() => onChoose(thing.id)}
          />
        )
      })}
      <span className="od-arcade-build__door">Way in</span>
    </div>
  )
}

/** A living room from above: what stands in it, where, and what is plugged into what. */
export function DenEditor({ room, builder }: { room: ArcadeRoom; builder: ArcadeBuilder }) {
  const [systems, setSystems] = useState<ArcadeSystem[]>([])
  const [chosen, setChosen] = useState('')
  const [kind, setKind] = useState<ThingKind>('console')
  const [platform, setPlatform] = useState('')
  const [file, setFile] = useState<number | undefined>()
  const [album, setAlbum] = useState('')
  const [albums, setAlbums] = useState<Album[]>([])
  const cassette = kind === 'cassette'
  useEffect(() => {
    if (!cassette) return undefined
    const controller = new AbortController()
    fetchMusic({ signal: controller.signal }).then(
      (music) => setAlbums(music.albums),
      () => {},
    )
    return () => controller.abort()
  }, [cassette])
  useEffect(() => {
    let gone = false
    fetchSystems().then(
      (answer) => !gone && setSystems(answer.systems),
      () => {},
    )
    return () => {
      gone = true
    }
  }, [])
  const { things } = room
  const needed = NEEDS_FILE[kind]
  const thing = things.find(({ id }) => id === chosen)
  const names = Object.fromEntries(systems.map((item) => [item.platform, item.name]))
  const fitting = systems.filter(
    ({ handheld }) => kind === 'shelf' || handheld === (kind === 'handheld'),
  )
  const system = fitting.find((item) => item.platform === platform) || fitting[0]
  const save = (change: (things: ArcadeThing[]) => ArcadeThing[]) =>
    builder.save((now) => ({ things: change(now.things) }))
  const change = (body: Partial<ArcadeThing>) =>
    save((all) => all.map((item) => (item.id === chosen ? { ...item, ...body } : item)))
  const add = (more: Partial<ArcadeThing> = {}) => {
    const tv = things.find(isTv)
    const made = newThing(things, kind, {
      ...(needsSystem(kind) ? { platform: system?.platform } : {}),
      ...(hasPlug({ kind }) && tv ? { tv: tv.id } : {}),
      ...(needed ? (cassette && album ? { album } : { file }) : {}),
      ...(kind === 'neon' ? { text: 'Open' } : {}),
      ...more,
    })
    setFile(undefined)
    setAlbum('')
    void save((all) => [...all, made])
    setChosen(made.id)
  }
  const nameOf = (item: ArcadeThing) =>
    thingName({ ...item, platform: item.platform || '', game: item.game || null }, names)
  return (
    <div className="od-arcade-build__floor">
      <Plan
        things={things}
        chosen={chosen}
        onChoose={setChosen}
        onPut={(x, z) => save((all) => putAt(all, chosen, x, z))}
      />
      <div>
        <fieldset>
          <legend>Add a thing</legend>
          <div className="od-arcade-build__grid">
            <Choice
              label="What"
              value={kind}
              options={
                Object.fromEntries(THING_KINDS.map((key) => [key, THINGS[key].label])) as Record<
                  ThingKind,
                  string
                >
              }
              onChange={(next) => {
                if (!next) return
                setKind(next)
                setFile(undefined)
                setAlbum('')
              }}
            />
            {needsSystem(kind) ? (
              <Choice
                label="System"
                value={system?.platform}
                options={Object.fromEntries(
                  fitting.map((item) => [
                    item.platform,
                    `${item.name} (${item.games} ${item.games === 1 ? 'game' : 'games'})`,
                  ]),
                )}
                onChange={(next) => setPlatform(next || '')}
              />
            ) : null}
            {needed ? (
              <FileChoice
                label={needed.label}
                kind={needed.kind}
                none={cassette && album ? 'The soundtrack' : 'Choose a file'}
                value={file}
                builder={builder}
                onChange={(id) => {
                  setFile(id)
                  setAlbum('')
                }}
              />
            ) : null}
            {cassette && albums.length ? (
              <Choice
                label="Or the soundtrack of"
                value={album}
                auto="No game"
                options={Object.fromEntries(albums.map(({ uuid, name }) => [uuid, name]))}
                onChange={(uuid) => setAlbum(uuid || '')}
              />
            ) : null}
            {needsGame(kind) ? null : (
              <Button
                disabled={(needsSystem(kind) && !system) || (needed && !file && !album)}
                onClick={() => add()}
              >
                Put it in the room
              </Button>
            )}
          </div>
          {needsGame(kind) ? (
            <GamePicker
              label={kind === 'book' ? 'The manual of' : 'A cartridge or disc of'}
              known={[]}
              onPick={(game: ArcadeGame) => add({ game })}
            />
          ) : null}
        </fieldset>
        <section aria-label="Chosen thing">
          <Choice
            label="In this room"
            value={chosen || undefined}
            auto="Choose a thing, here or on the plan"
            options={Object.fromEntries(
              things.map((item, index) => [item.id, `${index + 1}: ${nameOf(item)}`]),
            )}
            onChange={(id) => setChosen(id || '')}
          />
          {thing ? (
            <>
              <h2>{nameOf(thing)}</h2>
              <p>Click a free place on the plan to put it there, or use the sliders.</p>
              <div className="od-arcade-build__grid">
                <Slider
                  label="Left to right"
                  value={thing.at[0]}
                  most={5}
                  onKeep={(x) => save((all) => putAt(all, chosen, x, thing.at[2]))}
                />
                <Slider
                  label="Back to door"
                  value={thing.at[2]}
                  most={3.9}
                  onKeep={(z) => save((all) => putAt(all, chosen, thing.at[0], z))}
                />
                {THINGS[thing.kind].wall ? null : (
                  <Choice
                    label="Faces"
                    value={String(Math.round(yawOf(thing.turn) / (Math.PI / 4)) || 0).replace(
                      '-4',
                      '4',
                    )}
                    options={TURNS}
                    onChange={(step) => change({ turn: yawTurn((Number(step) * Math.PI) / 4) })}
                  />
                )}
                {hasPlug(thing) ? (
                  <Choice
                    label="Plugged into"
                    value={thing.tv}
                    auto="No TV"
                    options={Object.fromEntries(
                      things.flatMap((item, index) =>
                        isTv(item) ? [[item.id, `${index + 1}: ${THINGS[item.kind].label}`]] : [],
                      ),
                    )}
                    onChange={(tv) => change({ tv })}
                  />
                ) : null}
                {isTv(thing) || RESIZABLE.includes(thing.kind) ? (
                  <Choice
                    label="Size"
                    value={thing.size ? String(thing.size) : undefined}
                    auto="Usual"
                    options={SIZES}
                    onChange={(size) => change({ size: size ? Number(size) : undefined })}
                  />
                ) : null}
                {thing.kind === 'poster' || thing.kind === 'media' ? (
                  <FileChoice
                    label={thing.kind === 'poster' ? 'Picture' : 'Label'}
                    kind="picture"
                    none="The cover of the game"
                    value={thing.file}
                    builder={builder}
                    onChange={(file) => change({ file })}
                  />
                ) : null}
                {(thing.kind === 'tape' || thing.kind === 'vcr') && thing.file ? (
                  <FileChoice
                    label="Subtitles"
                    kind="words"
                    none="None"
                    value={thing.words}
                    builder={builder}
                    onChange={(words) => change({ words })}
                  />
                ) : null}
                {thing.kind === 'neon' ? (
                  <TextField
                    label="The sign says"
                    max={24}
                    value={thing.text || ''}
                    onKeep={(text) => text && change({ text })}
                  />
                ) : null}
                {thing.kind === 'book' ? <Guides thing={thing} onChange={change} /> : null}
                <Field label="Color">
                  <input
                    type="color"
                    defaultValue={thing.color || '#8a8f9c'}
                    key={thing.id}
                    onBlur={(event) =>
                      event.target.value !== (thing.color || '#8a8f9c') &&
                      change({ color: event.target.value })
                    }
                  />
                </Field>
              </div>
              {plays(thing) || thing.kind === 'poster' ? (
                <details>
                  <summary>
                    {thing.game ? `Another game than ${thing.game.name}` : 'Choose a game'}
                  </summary>
                  <GamePicker
                    label={thing.kind === 'poster' ? 'The cover of' : 'Put in'}
                    platform={thing.platform}
                    known={thing.game ? [thing.game.uuid] : []}
                    onPick={(game) => change({ game })}
                  />
                </details>
              ) : null}
              <div className="od-arcade__controls">
                {THINGS[thing.kind].mass ? (
                  <Button
                    aria-pressed={Boolean(thing.frozen)}
                    onClick={() => change({ frozen: !thing.frozen })}
                  >
                    {thing.frozen ? 'Let it move' : 'Hold it in place'}
                  </Button>
                ) : null}
                <Button
                  onClick={() => {
                    void save((all) => all.filter(({ id }) => id !== chosen))
                    setChosen('')
                  }}
                >
                  Take it out of the room
                </Button>
              </div>
            </>
          ) : null}
        </section>
      </div>
    </div>
  )
}
