import { useEffect, useId, useState, type ReactNode } from 'react'
import type { ArcadeFile } from '../api/arcade'
import type { ArcadeBuilder } from './useArcadeBuilder'

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="od-arcade-build__field">
      <span>{label}</span>
      {children}
    </label>
  )
}

/** A choice from a list. The empty one follows from the game. */
export function Choice<T extends string>({
  label,
  value,
  options,
  auto,
  onChange,
}: {
  label: string
  value: T | undefined
  options: Record<T, string>
  auto?: string
  onChange: (value: T | undefined) => void
}) {
  return (
    <Field label={label}>
      <select
        value={value || ''}
        onChange={(event) => onChange((event.target.value || undefined) as T | undefined)}
      >
        {auto ? <option value="">{auto}</option> : null}
        {(Object.entries(options) as [T, string][]).map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
    </Field>
  )
}

/** Text that is kept when somebody leaves the field or presses Enter. */
export function TextField({
  label,
  value,
  type = 'text',
  max,
  onKeep,
}: {
  label: string
  value: string
  type?: 'text' | 'number'
  max?: number
  onKeep: (value: string) => void
}) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const keep = () => text.trim() !== value && onKeep(text.trim())
  return (
    <Field label={label}>
      <input
        type={type}
        value={text}
        {...(type === 'number' ? { min: 1, max } : { maxLength: max })}
        onChange={(event) => setText(event.target.value)}
        onBlur={keep}
        onKeyDown={(event) => event.key === 'Enter' && keep()}
      />
    </Field>
  )
}

const ACCEPT: Record<ArcadeFile['kind'], string> = {
  picture: 'image/png,image/jpeg,image/webp,image/gif',
  clip: 'video/mp4,video/webm',
  sound: 'audio/*',
  words: '.srt,.vtt',
  model: '.glb',
}

/** One of the member's own files, or a new one from this device. */
export function FileChoice({
  label,
  kind,
  value,
  none,
  builder,
  onChange,
}: {
  label: string
  kind: ArcadeFile['kind']
  value: number | null | undefined
  none: string
  builder: ArcadeBuilder
  onChange: (id: number | undefined) => void
}) {
  const id = useId()
  return (
    <div className="od-arcade-build__file">
      <Field label={label}>
        <select
          value={value || ''}
          onChange={(event) => onChange(Number(event.target.value) || undefined)}
        >
          <option value="">{none}</option>
          {builder.files
            .filter((file) => file.kind === kind)
            .map((file) => (
              <option key={file.id} value={file.id}>
                {file.title}
              </option>
            ))}
        </select>
      </Field>
      <label htmlFor={id} className="od-btn od-btn--sm">
        Add a file
        <span className="od-arcade-build__hidden"> for {label.toLowerCase()}</span>
      </label>
      <input
        id={id}
        className="od-arcade-build__hidden"
        type="file"
        accept={ACCEPT[kind]}
        onChange={async (event) => {
          const [file] = event.target.files || []
          event.target.value = ''
          if (!file) return
          const added = await builder.addFile(file)
          if (added && added.kind === kind) onChange(added.id)
        }}
      />
    </div>
  )
}
