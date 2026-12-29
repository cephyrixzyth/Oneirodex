import { useEffect, useState } from 'react'
import { Button } from '@oneirodex/ui'
import type { ArcadeCabinet } from '../api/arcade'
import { Choice, Field, FileChoice } from './ArcadeFields'
import type { ArcadeBuilder } from './useArcadeBuilder'

/** The named parts of an own model, each with a picture or a color. */
export function ModelParts({
  cabinet,
  builder,
  onChange,
}: {
  cabinet: ArcadeCabinet
  builder: ArcadeBuilder
  onChange: (change: Partial<ArcadeCabinet>) => void
}) {
  const [names, setNames] = useState<string[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [chosen, setChosen] = useState('')
  const { model, parts = [] } = cabinet
  useEffect(() => {
    if (!model) return undefined
    let gone = false
    setNames(null)
    setFailed(false)
    import('./modelFiles')
      .then(({ partNames }) => partNames(model))
      .then(
        (found) => !gone && setNames(found),
        () => !gone && setFailed(true),
      )
    return () => {
      gone = true
    }
  }, [model])
  if (!model) return null
  if (failed) return <p role="alert">This model could not be opened. The drawn cabinet stays.</p>
  if (!names) return <p role="status">Opening the model…</p>
  const name = names.includes(chosen) ? chosen : names[0]
  if (!name) return null
  const part = parts.find((item) => item.name === name)
  const set = (change: { file?: number; color?: string }) => {
    const next = { ...part, name, ...change }
    const others = parts.filter((item) => item.name !== name)
    onChange({ parts: next.file || next.color ? [...others, next] : others })
  }
  return (
    <div className="od-arcade-build__grid">
      <Choice
        label="Part of the model"
        value={name}
        options={Object.fromEntries(names.map((item) => [item, item]))}
        onChange={(next) => setChosen(next || '')}
      />
      <FileChoice
        label={`Picture on ${name}`}
        kind="picture"
        none="As the model has it"
        value={part?.file}
        builder={builder}
        onChange={(file) => set({ file })}
      />
      <Field label={`Color of ${name}`}>
        <input
          type="color"
          key={name}
          defaultValue={part?.color || '#808080'}
          onBlur={(event) =>
            event.target.value !== (part?.color || '#808080') && set({ color: event.target.value })
          }
        />
      </Field>
      {part ? (
        <Button size="sm" onClick={() => set({ file: undefined, color: undefined })}>
          As the model has it
        </Button>
      ) : null}
    </div>
  )
}
