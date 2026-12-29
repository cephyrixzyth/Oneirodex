import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button, confirmAction } from '@oneirodex/ui'
import type { ArcadeCabinet, ArcadeKind, ArcadeRoom, DenStyle, Look } from '../api/arcade'
import { Choice, FileChoice, TextField } from '../arcade/ArcadeFields'
import { moveCabinet } from '../arcade/arcadeBoard'
import { CabinetEditor } from '../arcade/CabinetEditor'
import { DenEditor } from '../arcade/DenEditor'
import { FloorPlan } from '../arcade/FloorPlan'
import { KeptRooms } from '../arcade/KeptRooms'
import { NewCabinet } from '../arcade/NewCabinet'
import { RulesEditor } from '../arcade/RulesEditor'
import { SharedRooms } from '../arcade/SharedRooms'
import { ROOM_LOOKS } from '../arcade/looks'
import { useArcadeBuilder, type ArcadeBuilder } from '../arcade/useArcadeBuilder'
import { floorName } from '../arcade/useArcadeFloors'
import { EmptyNote } from '../components/EmptyNote'
import { PageStatus } from '../components/PageStatus'
import './ArcadePage.css'
import './ArcadeBuildPage.css'

const LOOK_LABELS = Object.fromEntries(
  Object.entries(ROOM_LOOKS).map(([key, { label }]) => [key, label]),
) as Record<Look, string>
const FLOORS = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String(i), floorName(i)]))
const FILLS: Record<ArcadeKind, string> = {
  all: 'With every new game',
  arcade: 'With new arcade games',
  console: 'With new console games',
}
const PAPERS = { wall: 'Wallpaper', floor: 'Floor covering', ceiling: 'Ceiling' }
const FILE_KINDS = {
  picture: 'Picture',
  clip: 'Clip',
  sound: 'Sound',
  words: 'Subtitles',
  model: '3D model',
}

function RoomSettings({
  room,
  builder,
  onGone,
}: {
  room: ArcadeRoom
  builder: ArcadeBuilder
  onGone: () => void
}) {
  const same = (builder.rooms || []).filter(({ floor }) => floor === room.floor)
  const at = same.findIndex(({ id }) => id === room.id)
  return (
    <fieldset>
      <legend>The room</legend>
      <div className="od-arcade-build__grid">
        <TextField
          label="Name"
          value={room.name}
          max={40}
          onKeep={(name) => name && builder.save({ name })}
        />
        <Choice
          label="Floor"
          value={String(room.floor)}
          options={FLOORS}
          onChange={(floor) => builder.save({ floor: Number(floor || 0) })}
        />
        <Choice
          label="Look"
          value={room.look}
          options={LOOK_LABELS}
          onChange={(look) => look && builder.save({ look })}
        />
        {room.kind === 'den' ? null : (
          <Choice
            label="Fill free spots"
            value={room.fill || undefined}
            auto="I choose every game"
            options={FILLS}
            onChange={(fill) => builder.save({ fill: fill || '' })}
          />
        )}
        <FileChoice
          label="Music"
          kind="sound"
          none="The arcade’s own music"
          value={room.music_id}
          builder={builder}
          onChange={(id) => builder.save({ music_id: id || null })}
        />
        {(Object.entries(PAPERS) as [keyof typeof PAPERS, string][]).map(([side, label]) => (
          <FileChoice
            key={side}
            label={label}
            kind="picture"
            none="As the look has it"
            value={room.paper[side]}
            builder={builder}
            onChange={(id) =>
              builder.save((now) => {
                const paper = { ...now.paper }
                if (id) paper[side] = id
                else delete paper[side]
                return { paper }
              })
            }
          />
        ))}
      </div>
      <label className="od-arcade__check">
        <input
          type="checkbox"
          checked={room.flicker}
          onChange={(event) => builder.save({ flicker: event.target.checked })}
        />
        One lamp flickers now and then
      </label>
      <div className="od-arcade__controls">
        <Button disabled={at <= 0} onClick={() => builder.move(room.id, -1)}>
          Closer to the lobby
        </Button>
        <Button disabled={at < 0 || at >= same.length - 1} onClick={() => builder.move(room.id, 1)}>
          Further back
        </Button>
        <Button
          variant="danger"
          onClick={async () => {
            const sure = await confirmAction({
              title: `Take down ${room.name}?`,
              body: 'The room and the way its cabinets are set up go away. Your games and files stay.',
              confirmLabel: 'Take down the room',
              tone: 'danger',
            })
            if (!sure) return
            await builder.remove(room.id)
            onGone()
          }}
        >
          Take down the room
        </Button>
      </div>
    </fieldset>
  )
}

function MyFiles({ builder }: { builder: ArcadeBuilder }) {
  if (!builder.files.length) return null
  return (
    <details>
      <summary>My art, clips, sounds and models ({builder.files.length})</summary>
      <ul className="od-arcade-build__files">
        {builder.files.map((file) => (
          <li key={file.id}>
            {file.kind === 'picture' ? <img src={file.url} alt="" loading="lazy" /> : null}
            <span>
              {FILE_KINDS[file.kind]}: {file.title} (
              {Math.max(0.1, file.size_bytes / 1048576).toFixed(1)} MB)
            </span>
            <Button
              size="sm"
              aria-label={`Remove ${file.title}`}
              onClick={async () => {
                const sure = await confirmAction({
                  title: `Remove ${file.title}?`,
                  body: 'It is deleted from the server and leaves every cabinet and room that uses it.',
                  confirmLabel: 'Remove the file',
                  tone: 'danger',
                })
                if (sure) await builder.removeFile(file.id)
              }}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
    </details>
  )
}

/** The member's own arcade from above: rooms, where the cabinets stand, and how each one looks. */
export function ArcadeBuildPage() {
  const [query, setQuery] = useSearchParams()
  const builder = useArcadeBuilder(Number(query.get('room')) || 0)
  const { rooms, room } = builder
  const [spot, setSpot] = useState(-1)
  const [moving, setMoving] = useState(false)
  const open = (id: number) => {
    setSpot(-1)
    setMoving(false)
    setQuery(id ? { room: String(id) } : {}, { replace: true })
  }
  const add = async (body: {
    fill?: ArcadeKind
    kind?: 'den'
    look?: Look
    style?: DenStyle
    name?: string
  }) => {
    const id = await builder.add({ ...body, floor: room?.floor || 0 })
    if (id) open(id)
  }
  const cabinet = room?.cabinets.find((item) => item.spot === spot)
  const change = (body: Partial<ArcadeCabinet>) =>
    builder.cabinets((cabinets) =>
      cabinets.map((item) => (item.spot === spot ? { ...item, ...body } : item)),
    )
  const full = (rooms?.length || 0) >= builder.most
  return (
    <div className="od-more-page od-arcade-build">
      <header className="od-arcade__controls">
        <h1>Build my arcade</h1>
        <Link className="od-btn od-btn--primary" to={room ? `/arcade?room=${room.id}` : '/arcade'}>
          {room ? 'Walk into this room' : 'Go to the arcade'}
        </Link>
        <span role="status">
          {builder.sent !== null
            ? `Sending the file… ${Math.round(builder.sent * 100)}%`
            : builder.saving
              ? 'Saving…'
              : room
                ? 'Saved'
                : ''}
        </span>
      </header>
      <PageStatus
        loading={rooms === null && !builder.error}
        error={builder.error}
        errorMessage="Unable to load your arcade."
        loadingMessage="Opening your arcade…"
        onRetry={builder.retry}
      />
      {builder.problem ? <p role="alert">{builder.problem}</p> : null}
      {builder.notes.length ? (
        <section aria-label="About the pack">
          <p>Some of the pack was left out:</p>
          <ul>
            {builder.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
          <Button size="sm" onClick={builder.forgetNotes}>
            Got it
          </Button>
        </section>
      ) : null}
      {rooms && !rooms.length ? (
        <EmptyNote>
          Your arcade starts with a room. An empty one is yours to fill, or let a room fill itself
          with the games you have, and with every new one.
        </EmptyNote>
      ) : null}
      {rooms ? (
        <nav className="od-arcade-build__rooms" aria-label="Rooms">
          {rooms.map((item) => (
            <button
              key={item.id}
              type="button"
              className="od-cbtn"
              aria-pressed={item.id === builder.id}
              onClick={() => open(item.id)}
            >
              {item.name}
              <small>
                {floorName(item.floor)},{' '}
                {item.kind === 'den' ? `${item.things} things` : `${item.cabinets} of 24`}
              </small>
            </button>
          ))}
          <Button disabled={full || builder.saving} onClick={() => add({})}>
            Add an empty room
          </Button>
          <Button disabled={full || builder.saving} onClick={() => add({ fill: 'all' })}>
            Add a room that fills itself
          </Button>
          <Button
            disabled={full || builder.saving}
            onClick={() => add({ kind: 'den', look: 'home' })}
          >
            Add a living room with consoles
          </Button>
          <Button
            disabled={full || builder.saving}
            onClick={() => add({ kind: 'den', style: 'cinema', name: 'Cinema' })}
          >
            Add a cinema
          </Button>
          <Button
            disabled={full || builder.saving}
            onClick={() => add({ kind: 'den', style: 'bar', name: 'Bar' })}
          >
            Add a bar
          </Button>
          <Button
            disabled={full || builder.saving}
            onClick={() => add({ kind: 'den', style: 'vip', name: 'VIP room' })}
          >
            Add a VIP room
          </Button>
        </nav>
      ) : null}
      {room ? (
        <>
          <RoomSettings
            key={`room ${room.id}`}
            room={room}
            builder={builder}
            onGone={() => open(0)}
          />
          <RulesEditor key={`rules ${room.id}`} room={room} builder={builder} />
          {room.kind === 'den' ? (
            <DenEditor key={room.id} room={room} builder={builder} />
          ) : (
            <div className="od-arcade-build__floor">
              <FloorPlan
                cabinets={room.cabinets}
                chosen={spot}
                moving={moving}
                onChoose={(next) => {
                  if (moving && spot >= 0 && next !== spot)
                    builder.cabinets((cabinets) => moveCabinet(cabinets, spot, next))
                  setMoving(false)
                  setSpot(next)
                }}
              />
              <section aria-label="Chosen spot">
                {spot < 0 ? (
                  <p>Choose a spot on the floor plan to put a cabinet there or change it.</p>
                ) : cabinet ? (
                  <>
                    <h2>
                      {cabinet.games[0]?.name || 'A game you cannot see'}
                      {cabinet.games.length > 1 ? ` and ${cabinet.games.length - 1} more` : ''}
                    </h2>
                    <CabinetEditor
                      key={`${room.id} ${spot}`}
                      cabinet={cabinet}
                      builder={builder}
                      moving={moving}
                      onMove={() => setMoving((now) => !now)}
                      onChange={change}
                      onRemove={() =>
                        builder.cabinets((cabinets) =>
                          cabinets.filter((item) => item.spot !== spot),
                        )
                      }
                    />
                  </>
                ) : (
                  <>
                    <h2>Spot {spot + 1} is free</h2>
                    <NewCabinet
                      key={`${room.id} ${spot}`}
                      builder={builder}
                      known={room.cabinets.flatMap(({ games }) => games.map(({ uuid }) => uuid))}
                      onPut={(look) =>
                        builder.cabinets((cabinets) => [...cabinets, { ...look, spot }])
                      }
                    />
                  </>
                )}
              </section>
            </div>
          )}
        </>
      ) : null}
      {rooms ? (
        <KeptRooms key={`kept ${room?.id}`} room={room} builder={builder} onOpen={open} />
      ) : null}
      {rooms ? <SharedRooms builder={builder} /> : null}
      <MyFiles builder={builder} />
    </div>
  )
}
