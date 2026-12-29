import { useId, useState } from 'react'
import type { ArcadeCabinet } from '../api/arcade'
import { Field } from './ArcadeFields'
import { GamePicker } from './GamePicker'
import type { ArcadeBuilder } from './useArcadeBuilder'

type Look = Omit<ArcadeCabinet, 'spot'>

/** A cabinet for a free spot: for a game, like one that was kept, or out of a pack. */
export function NewCabinet({
  known,
  builder,
  onPut,
}: {
  known: string[]
  builder: ArcadeBuilder
  onPut: (cabinet: Look) => void
}) {
  const id = useId()
  /** A cabinet that still needs a game. */
  const [waiting, setWaiting] = useState<{ name: string; look: Look } | null>(null)
  const kept = builder.layouts.filter(({ kind }) => kind === 'cabinet')
  const put = (name: string, look: Look) => {
    if (look.games.length) onPut(look)
    else setWaiting({ name, look })
  }
  return (
    <>
      {waiting ? (
        <p role="status">{waiting.name} is ready. Choose the game that should run on it.</p>
      ) : null}
      <GamePicker
        label="Put a cabinet here with"
        known={known}
        onPick={(game) => onPut({ ...waiting?.look, games: [game] })}
      />
      <div className="od-arcade-build__grid">
        {kept.length ? (
          <Field label="Or one you kept">
            <select
              value=""
              onChange={(event) => {
                const chosen = kept.find((layout) => String(layout.id) === event.target.value)
                if (chosen?.cabinet) put(chosen.name, chosen.cabinet)
              }}
            >
              <option value="">Choose a cabinet</option>
              {kept.map((layout) => (
                <option key={layout.id} value={layout.id}>
                  {layout.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <div className="od-arcade-build__file">
          <span>Or from a cabinet pack, a ZIP with a description.yaml</span>
          <label htmlFor={id} className="od-btn od-btn--sm">
            Open a pack
          </label>
          <input
            id={id}
            className="od-arcade-build__hidden"
            type="file"
            accept=".zip"
            onChange={async (event) => {
              const [file] = event.target.files || []
              event.target.value = ''
              if (!file) return
              const pack = await builder.addPack(file)
              if (pack) put(pack.name, pack.cabinet)
            }}
          />
        </div>
      </div>
    </>
  )
}
