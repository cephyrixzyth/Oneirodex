import type { InputHTMLAttributes } from 'react'
import { CONDITIONS } from './thingLabels'
import './ThingFields.css'

/** What a copy and a piece of hardware have in common. */
export interface Thing {
  condition?: string | null
  price_paid?: string | null
  value_now?: string | null
  currency?: string | null
  acquired_on?: string | null
  location?: string | null
  lent_to?: string | null
  lent_on?: string | null
  notes?: string | null
}

type SetField = (key: keyof Thing, value: string) => void

export function OptionSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: Record<string, string>
  onChange: (value: string) => void
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Not recorded</option>
        {Object.entries(options).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
}

export function ConditionField({ draft, onField }: { draft: Thing; onField: SetField }) {
  return (
    <OptionSelect
      label="Condition"
      value={draft.condition ?? ''}
      options={CONDITIONS}
      onChange={(value) => onField('condition', value)}
    />
  )
}

/** Money, dates, place, lending and notes: the second half of both forms. */
export function ThingFields({ draft, onField }: { draft: Thing; onField: SetField }) {
  const input = (
    key: keyof Thing,
    label: string,
    extra: InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <label>
      {label}
      <input
        type="text"
        {...extra}
        value={draft[key] ?? ''}
        onChange={(event) => onField(key, event.target.value)}
      />
    </label>
  )
  return (
    <>
      {input('price_paid', 'Price paid', { inputMode: 'decimal' })}
      {input('value_now', 'Worth today', { inputMode: 'decimal' })}
      {input('currency', 'Currency', { maxLength: 3, placeholder: 'USD' })}
      {input('acquired_on', 'Acquired on', { type: 'date' })}
      {input('location', 'Where it lives', { maxLength: 120 })}
      {input('lent_to', 'Lent to', { maxLength: 120 })}
      {input('lent_on', 'Lent on', { type: 'date' })}
      <label className="od-thing-form__wide">
        Notes
        <textarea
          value={draft.notes ?? ''}
          maxLength={2000}
          onChange={(event) => onField('notes', event.target.value)}
        />
      </label>
    </>
  )
}
